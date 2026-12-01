/**
 * admin-usage — the numbers behind /admin/usage (capacity, growth, money).
 *
 * POST { days?: 7..90 }   (deploy with verify_jwt ON)
 *
 * Gated exactly like admin-api, BEFORE any source is read:
 *   1. resolve the caller from their JWT          → 401
 *   2. assert the caller is in platform_admins    → 403
 *
 * Answers { data: { db, stripe, posthog, netlify } }. `db` is required (the
 * service-role read of admin_capacity_snapshot, migration 057); the other
 * three are INDEPENDENT and each answers one of:
 *   { status: 'ok', ... }
 *   { status: 'not_configured', needs: ['SECRET_NAME', ...] }
 *   { status: 'error', code }
 * so a PostHog outage or a missing Netlify token never blanks the page, and
 * the page can say exactly which secret to add instead of showing a zero.
 *
 * Secrets (all optional, set in Supabase → Edge Functions → Secrets):
 *   STRIPE_SECRET_KEY          already set for checkout; read-only calls here
 *   POSTHOG_PERSONAL_API_KEY   phx_… with the query:read scope
 *   POSTHOG_PROJECT_ID         default 767934
 *   POSTHOG_HOST               default https://us.posthog.com
 *   NETLIFY_API_TOKEN          a Netlify personal access token
 *   NETLIFY_ACCOUNT_SLUG       default rethinkrealityai
 * No secret value is ever returned to the browser.
 */
import { createClient } from '@supabase/supabase-js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const TIMEOUT_MS = 8000;

type Source = Record<string, unknown> & { status: 'ok' | 'not_configured' | 'error' };

function notConfigured(...needs: string[]): Source {
  return { status: 'not_configured', needs };
}

function failed(code: string): Source {
  return { status: 'error', code };
}

/** Never let one upstream's failure (or its message) leak further than a code. */
async function guarded(name: string, fn: () => Promise<Source>): Promise<Source> {
  try {
    return await fn();
  } catch (err) {
    const timedOut = err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError');
    console.error(`[admin-usage] ${name}`, err);
    return failed(timedOut ? 'timeout' : 'unreachable');
  }
}

// ── Stripe ────────────────────────────────────────────────────────────────
interface StripeList<T> { data: T[]; has_more: boolean }
interface StripeMoney { amount: number; currency: string }
interface StripeSub {
  items: { data: { quantity?: number; price: { unit_amount: number | null; currency: string; recurring: { interval: string; interval_count: number } | null } }[] };
}
interface StripeCharge { amount: number; amount_refunded: number; currency: string; paid: boolean; status: string }

async function stripeGet<T>(key: string, path: string): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`stripe_${res.status}`);
  return await res.json() as T;
}

function addTo(map: Record<string, number>, currency: string, cents: number) {
  const c = currency.toLowerCase();
  map[c] = (map[c] ?? 0) + cents;
}

/** Monthly value of one subscription item, in the price's minor units. */
function monthlyCents(item: StripeSub['items']['data'][number]): number {
  const p = item.price;
  if (!p.recurring || p.unit_amount === null) return 0;
  const qty = item.quantity ?? 1;
  const n = Math.max(1, p.recurring.interval_count);
  const perInterval = p.unit_amount * qty;
  switch (p.recurring.interval) {
    case 'year': return perInterval / (12 * n);
    case 'month': return perInterval / n;
    case 'week': return (perInterval * 52) / (12 * n);
    case 'day': return (perInterval * 365) / (12 * n);
    default: return 0;
  }
}

async function stripeSource(days: number): Promise<Source> {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return notConfigured('STRIPE_SECRET_KEY');
  const mode = key.includes('_live_') ? 'live' : key.includes('_test_') ? 'test' : 'unknown';
  const since = Math.floor(Date.now() / 1000) - days * 86400;
  try {
    const [balance, subs, charges] = await Promise.all([
      stripeGet<{ available: StripeMoney[]; pending: StripeMoney[] }>(key, 'balance'),
      stripeGet<StripeList<StripeSub>>(key, 'subscriptions?status=active&limit=100'),
      stripeGet<StripeList<StripeCharge>>(key, `charges?limit=100&created[gte]=${since}`),
    ]);
    const mrr: Record<string, number> = {};
    for (const s of subs.data) for (const it of s.items.data) addTo(mrr, it.price.currency, monthlyCents(it));
    const net: Record<string, number> = {};
    let chargeCount = 0;
    for (const c of charges.data) {
      if (!c.paid || c.status !== 'succeeded') continue;
      chargeCount += 1;
      addTo(net, c.currency, c.amount - c.amount_refunded);
    }
    for (const k of Object.keys(mrr)) mrr[k] = Math.round(mrr[k]);
    return {
      status: 'ok',
      mode,
      balance: { available: balance.available, pending: balance.pending },
      activeSubscriptions: subs.data.length,
      subscriptionsCapped: subs.has_more,
      mrrByCurrency: mrr,
      chargesInPeriod: { count: chargeCount, netByCurrency: net, capped: charges.has_more },
    };
  } catch (err) {
    const code = err instanceof Error && err.message.startsWith('stripe_') ? err.message : 'unreachable';
    if (code === 'unreachable') throw err;
    return failed(code);
  }
}

// ── PostHog ───────────────────────────────────────────────────────────────
async function hogql(host: string, project: string, key: string, query: string): Promise<unknown[][]> {
  const res = await fetch(`${host}/api/projects/${project}/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`posthog_${res.status}`);
  const body = await res.json() as { results?: unknown[][] };
  return Array.isArray(body.results) ? body.results : [];
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function posthogSource(days: number): Promise<Source> {
  const key = Deno.env.get('POSTHOG_PERSONAL_API_KEY');
  if (!key) return notConfigured('POSTHOG_PERSONAL_API_KEY');
  const host = (Deno.env.get('POSTHOG_HOST') ?? 'https://us.posthog.com').replace(/\/+$/, '');
  const project = Deno.env.get('POSTHOG_PROJECT_ID') ?? '767934';
  const d = Math.trunc(days);
  // A 5-minute window of distinct sessions is the closest thing PostHog has to
  // "people with the app open at once" — the number the realtime cap counts.
  const fiveMin = `select toStartOfFiveMinute(timestamp) b, count(distinct $session_id) c from events where timestamp > now() - interval ${d} day group by b`;
  try {
    const [stats, daily] = await Promise.all([
      hogql(host, project, key, `select
        (select count(distinct $session_id) from events where timestamp > now() - interval 5 minute) as now_sessions,
        (select max(c) from (${fiveMin})) as peak,
        (select argMax(b, c) from (${fiveMin})) as peak_at,
        (select count() from events where timestamp >= toStartOfMonth(now())) as month_events,
        (select count(distinct person_id) from events where timestamp > now() - interval ${d} day) as visitors`),
      hogql(host, project, key, `select toString(toDate(timestamp)) d, count(distinct person_id) visitors,
        count(distinct $session_id) sessions,
        countIf(event = 'booth_opened') booths
        from events where timestamp > now() - interval ${d} day group by d order by d`),
    ]);
    const row = stats[0] ?? [];
    return {
      status: 'ok',
      project,
      sessionsNow: num(row[0]),
      peakSessions5m: num(row[1]),
      peakAt: typeof row[2] === 'string' ? row[2] : null,
      eventsThisMonth: num(row[3]),
      visitorsInPeriod: num(row[4]),
      daily: daily.map((r) => ({ day: String(r[0]), visitors: num(r[1]), sessions: num(r[2]), booths: num(r[3]) })),
    };
  } catch (err) {
    const code = err instanceof Error && err.message.startsWith('posthog_') ? err.message : 'unreachable';
    if (code === 'unreachable') throw err;
    return failed(code);
  }
}

// ── Netlify ───────────────────────────────────────────────────────────────
async function netlifySource(): Promise<Source> {
  const token = Deno.env.get('NETLIFY_API_TOKEN');
  if (!token) return notConfigured('NETLIFY_API_TOKEN');
  const slug = Deno.env.get('NETLIFY_ACCOUNT_SLUG') ?? 'rethinkrealityai';
  const res = await fetch(`https://api.netlify.com/api/v1/accounts/${encodeURIComponent(slug)}/bandwidth`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return failed(`netlify_${res.status}`);
  const b = await res.json() as {
    used?: number; included?: number; additional?: number;
    period_start_date?: string; period_end_date?: string; last_updated_at?: string;
  };
  return {
    status: 'ok',
    account: slug,
    usedBytes: num(b.used),
    includedBytes: num(b.included),
    additionalBytes: num(b.additional),
    periodStart: b.period_start_date ?? null,
    periodEnd: b.period_end_date ?? null,
    updatedAt: b.last_updated_at ?? null,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  let body: Record<string, unknown> = {};
  try {
    const text = await req.text();
    if (text) body = JSON.parse(text);
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json(401, { error: 'unauthorized' });
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } },
    );
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    const user = userData?.user;
    if (userErr || !user) return json(401, { error: 'unauthorized' });

    const sb = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } },
    );
    const { data: adm, error: admErr } = await sb
      .from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle();
    if (admErr) throw admErr;
    if (!adm) return json(403, { error: 'forbidden' });

    const raw = Number(body.days);
    const days = Number.isFinite(raw) ? Math.min(90, Math.max(7, Math.trunc(raw))) : 30;

    const [db, stripe, posthog, netlify] = await Promise.all([
      sb.rpc('admin_capacity_snapshot', { p_days: days }),
      guarded('stripe', () => stripeSource(days)),
      guarded('posthog', () => posthogSource(days)),
      guarded('netlify', () => netlifySource()),
    ]);
    if (db.error) {
      console.error('[admin-usage] snapshot', db.error);
      return json(500, { error: 'snapshot_failed' });
    }
    return json(200, { data: { db: db.data, stripe, posthog, netlify } });
  } catch (err) {
    console.error('[admin-usage]', err);
    return json(500, { error: 'internal' });
  }
});
