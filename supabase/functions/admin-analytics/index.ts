/**
 * admin-analytics — the numbers and the agent behind /admin/analytics.
 *
 * POST { op, ... }   (deploy with verify_jwt ON)
 *   op 'start'  { }                 → events, the shared board, which sources are connected
 *   op 'query'  { queries, tz }     → { [id]: { rows } | { error, needs? } }
 *   op 'ask'    { turns, view, tz } → { answer, charts, change, lookups }
 *   op 'pin'    { spec }            → { pin }
 *   op 'unpin'  { id }              → { ok }
 *
 * Gated like admin-usage, BEFORE anything is read: no session → 401, not in
 * platform_admins → 403.
 *
 * Read-only on business data. The only rows it writes are the shared board
 * (analytics_pins) and its own AI usage (ai_calls), neither of which holds
 * what anyone typed.
 *
 * Secrets: GEMINI_API_KEY (the agent) · GEMINI_MODEL_ANALYTICS (optional) ·
 * POSTHOG_PERSONAL_API_KEY with query:read (visits, the guest journey) ·
 * POSTHOG_PROJECT_ID, POSTHOG_HOST (optional). A missing one turns off its
 * own numbers and says so; the rest of the page still works.
 */
import { createClient } from '@supabase/supabase-js';
import {
  METRICS, readQuery, readSpec, safeTimeZone,
  type Query, type QueryResult, type Row,
} from './catalog.ts';
import {
  contextNote, describeLookup, MAX_ROUNDS, planLookups, readChart, readTurns, readView, readViewChange, rowsForModel, SYSTEM_PROMPT, TOOLS,
  type AgentChart, type ChatTurn, type Lookup, type ViewChange,
} from './agent.ts';
import { buildHogQL, readHogQL } from './posthog.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const MAX_QUERIES = 40;
const MAX_PINS = 24;
const ASKS_PER_HOUR = 60;
const POSTHOG_TIMEOUT_MS = 12_000;
const MODEL_TIMEOUT_MS = 30_000;
/** The whole answer, all rounds together. */
const ASK_BUDGET_MS = 75_000;
const FEATURE = 'analytics_agent';
const MODEL_DEFAULT = 'gemini-3.6-flash';
/** Already serving the place finder with this key, so it is known to answer. */
const MODEL_FALLBACK = 'gemini-3.5-flash-lite';

/** Dashboard secrets sometimes arrive quoted or with a line break. */
const secret = (name: string) => Deno.env.get(name)?.trim().replace(/^["']|["']$/g, '') || null;

function serviceClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}
type Client = ReturnType<typeof serviceClient>;

// ── Reading ───────────────────────────────────────────────────────────────

async function askPostHog(q: Query, tz: string): Promise<QueryResult> {
  const key = secret('POSTHOG_PERSONAL_API_KEY');
  if (key === null) return { error: 'not_configured', needs: ['POSTHOG_PERSONAL_API_KEY'] };
  const host = secret('POSTHOG_HOST') ?? 'https://us.posthog.com';
  const project = secret('POSTHOG_PROJECT_ID') ?? '767934';
  try {
    const { query, values } = buildHogQL(q, tz);
    const res = await fetch(`${host}/api/projects/${project}/query/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query, values } }),
      signal: AbortSignal.timeout(POSTHOG_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('[admin-analytics] posthog', res.status, (await res.text().catch(() => '')).slice(0, 300));
      return { error: `posthog_${res.status}` };
    }
    return { rows: readHogQL(q, ((await res.json()) as { results?: unknown }).results) };
  } catch (err) {
    console.error('[admin-analytics] posthog', err);
    return { error: err instanceof DOMException ? 'timeout' : 'unreachable' };
  }
}

/** Each source fails on its own: PostHog being down never blanks our numbers. */
async function runQueries(sb: Client, queries: Query[], tz: string): Promise<Record<string, QueryResult>> {
  const out: Record<string, QueryResult> = {};
  const own = queries.filter((q) => METRICS[q.metric].source === 'db');
  const web = queries.filter((q) => METRICS[q.metric].source === 'posthog');

  const db = async () => {
    if (own.length === 0) return;
    const { data, error } = await sb.rpc('admin_analytics', { p_queries: own, p_tz: tz });
    if (error) console.error('[admin-analytics] rpc', error);
    const rows = (data ?? {}) as Record<string, Row[]>;
    for (const q of own) out[q.id] = error || !rows[q.id] ? { error: 'database' } : { rows: rows[q.id].map((r) => ({ ...r, v: r.v === null ? null : Number(r.v) })) };
  };
  // three at a time: a personal key may not run more side by side
  const queue = [...web];
  const worker = async () => { for (let q = queue.shift(); q; q = queue.shift()) out[q.id] = await askPostHog(q, tz); };
  await Promise.all([db(), worker(), worker(), worker()]);
  return out;
}

async function listEvents(sb: Client): Promise<{ slug: string; name: string; status: string; at: string }[]> {
  const { data, error } = await sb.from('events').select('slug, name, status, created_at').order('created_at', { ascending: false }).limit(1000);
  if (error) throw error;
  return (data ?? []).map((e) => ({ slug: e.slug as string, name: (e.name as string | null) ?? (e.slug as string), status: e.status as string, at: e.created_at as string }));
}

async function listPins(sb: Client) {
  const { data, error } = await sb.from('analytics_pins').select('id, spec').order('created_at', { ascending: true }).limit(MAX_PINS);
  if (error) throw error;
  return (data ?? []).flatMap((p) => { const spec = readSpec(p.spec); return spec ? [{ id: p.id as string, spec }] : []; });
}

async function addPin(sb: Client, userId: string, raw: unknown): Promise<{ pin: unknown } | { error: string }> {
  const spec = readSpec(raw);
  if (spec === null) return { error: 'invalid_spec' };
  const { count, error: countErr } = await sb.from('analytics_pins').select('id', { count: 'exact', head: true });
  if (countErr) throw countErr;
  if ((count ?? 0) >= MAX_PINS) return { error: 'board_full' };
  const { data, error } = await sb.from('analytics_pins').insert({ created_by: userId, title: spec.title, spec }).select('id').single();
  if (error) throw error;
  return { pin: { id: data.id, spec } };
}

// ── The agent ─────────────────────────────────────────────────────────────

interface Part { text?: string; thought?: boolean; functionCall?: { id?: string; name?: string; args?: unknown }; [k: string]: unknown }
interface Content { role: string; parts: Part[] }
interface Usage { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }

class ModelError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function callModel(key: string, model: string, contents: Content[], mustAnswer: boolean, signal: AbortSignal): Promise<{ content: Content; usage: Usage }> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      tools: TOOLS,
      toolConfig: { functionCallingConfig: { mode: mustAnswer ? 'NONE' : 'AUTO' } },
      generationConfig: { maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: 'low' } },
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(MODEL_TIMEOUT_MS)]),
  });
  if (!res.ok) throw new ModelError(res.status, (await res.text().catch(() => '')).slice(0, 300));
  const body = (await res.json()) as { candidates?: { content?: Content }[]; usageMetadata?: Usage };
  const content = body.candidates?.[0]?.content;
  // Kept exactly as it came: the parts carry signatures the model needs back.
  return { content: { role: 'model', parts: content?.parts ?? [] }, usage: body.usageMetadata ?? {} };
}

interface Answer { answer: string; charts: AgentChart[]; change: ViewChange; lookups: string[] }

async function ask(sb: Client, userId: string, turns: ChatTurn[], rawView: unknown, tz: string): Promise<Response> {
  const key = secret('GEMINI_API_KEY');
  if (key === null) return json(503, { error: 'ai_not_configured' });

  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count, error: capErr } = await sb.from('ai_calls').select('id', { count: 'exact', head: true }).eq('feature', FEATURE).gt('created_at', since);
  if (capErr) throw capErr;
  if ((count ?? 0) >= ASKS_PER_HOUR) return json(429, { error: 'rate_limited' });

  const view = readView(rawView);
  const now = new Date();
  const started = Date.now();
  const budget = AbortSignal.timeout(ASK_BUDGET_MS);
  const notes = secret('POSTHOG_PERSONAL_API_KEY') === null
    ? ['PostHog is not connected, so visitors, booth visits, shots taken, saves, failed sends, camera trouble, tracking failures and the guest journey cannot be read right now.'] : [];
  const contents: Content[] = turns.map((t) => ({ role: t.role === 'user' ? 'user' : 'model', parts: [{ text: t.text }] }));
  contents[contents.length - 1].parts.unshift({ text: `<page>\n${contextNote(view, now, tz, notes)}\n</page>` });

  const out: Answer = { answer: '', charts: [], change: {}, lookups: [] };
  const wanted = secret('GEMINI_MODEL_ANALYTICS');
  let model = wanted !== null && /^[a-z0-9.-]+$/i.test(wanted) ? wanted : MODEL_DEFAULT;
  const used = { input: 0, output: 0, thought: 0 };
  let failure: string | null = null;
  let events: Awaited<ReturnType<typeof listEvents>> | null = null;

  const runTool = async (name: string | undefined, args: unknown): Promise<unknown> => {
    if (name === 'query_metrics') {
      const plans = planLookups(args, view, now, tz);
      const ready = plans.filter((p): p is Lookup => 'query' in p);
      const results = await runQueries(sb, ready.flatMap((p) => (p.before ? [p.query, p.before] : [p.query])), tz);
      const say = (q: Query) => { const r = results[q.id]; return 'rows' in r ? rowsForModel(q, r.rows) : { error: r.error }; };
      return {
        results: plans.map((p) => {
          if (!('query' in p)) return p;
          const line = describeLookup(p);
          if (!out.lookups.includes(line)) out.lookups.push(line);
          return { metric: p.query.metric, cut: p.query.dim, days: p.days, value: say(p.query), ...(p.before ? { before: say(p.before) } : {}) };
        }),
      };
    }
    if (name === 'find_events') {
      events ??= await listEvents(sb);
      const words = String((args as { search?: unknown } | null)?.search ?? '').toLowerCase().split(/[\s-]+/).filter(Boolean);
      return { events: events.filter((e) => words.every((w) => `${e.name} ${e.slug}`.toLowerCase().includes(w))).slice(0, 12).map(({ slug, name: n, status }) => ({ slug, name: n, status })) };
    }
    if (name === 'set_view') {
      const change = readViewChange(args);
      if (change.event) {
        events ??= await listEvents(sb);
        if (!events.some((e) => e.slug === change.event)) return { error: 'no event with that slug, use find_events' };
      }
      Object.assign(out.change, change);
      return Object.keys(change).length > 0 ? { ok: true } : { error: 'nothing to change' };
    }
    if (name === 'show_chart') {
      if (out.charts.length >= 3) return { error: 'three charts are enough' };
      const chart = readChart(args, { ...view, ...out.change });
      if (chart === null) return { error: 'that metric cannot be cut that way' };
      if (chart.pin) {
        const pinned = await addPin(sb, userId, chart.spec);
        if ('error' in pinned) { out.charts.push({ ...chart, pin: false }); return { shown: true, pinned: false, reason: pinned.error }; }
      }
      out.charts.push(chart);
      return { shown: true, pinned: chart.pin };
    }
    return { error: 'unknown tool' };
  };

  try {
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      let turn: Awaited<ReturnType<typeof callModel>>;
      try {
        turn = await callModel(key, model, contents, round === MAX_ROUNDS, budget);
      } catch (err) {
        // A model this key cannot use is refused at once; anything else is a real failure.
        if (round > 1 || model === MODEL_FALLBACK || !(err instanceof ModelError) || err.status === 429 || err.status >= 500) throw err;
        console.warn('[admin-analytics] model declined, using the fallback', model, err.status, err.message);
        model = MODEL_FALLBACK;
        turn = await callModel(key, model, contents, false, budget);
      }
      used.input += turn.usage.promptTokenCount ?? 0;
      used.output += turn.usage.candidatesTokenCount ?? 0;
      used.thought += turn.usage.thoughtsTokenCount ?? 0;
      contents.push(turn.content);

      const calls = turn.content.parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []));
      if (calls.length === 0) {
        out.answer = turn.content.parts.filter((p) => p.thought !== true && typeof p.text === 'string').map((p) => p.text).join('').trim();
        break;
      }
      const parts: Part[] = [];
      // one after another: a chart may depend on the view change before it
      for (const c of calls) {
        parts.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name: c.name, response: { result: await runTool(c.name, c.args) } } });
      }
      contents.push({ role: 'user', parts });
    }
    if (out.answer === '') failure = 'empty_answer';
  } catch (err) {
    console.error('[admin-analytics] ask', err);
    failure = err instanceof ModelError ? `gemini_http_${err.status}` : err instanceof DOMException ? 'timeout' : 'internal';
  }

  const { error: logErr } = await sb.from('ai_calls').insert({
    feature: FEATURE, model, ok: failure === null, error_code: failure, latency_ms: Date.now() - started,
    input_tokens: used.input, output_tokens: used.output, thought_tokens: used.thought,
    meta: { lookups: out.lookups.length, charts: out.charts.length },
  });
  if (logErr) console.error('[admin-analytics] log', logErr);

  if (failure !== null) return json(failure === 'gemini_http_429' ? 429 : 502, { error: failure === 'gemini_http_429' ? 'ai_busy' : 'ai_failed' });
  return json(200, { data: out });
}

// ── Door ──────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  let body: Record<string, unknown>;
  try {
    const raw = await req.json();
    if (!raw || typeof raw !== 'object') throw new Error('not an object');
    body = raw as Record<string, unknown>;
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json(401, { error: 'unauthorized' });
    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } }, auth: { persistSession: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    const user = userData?.user;
    if (userErr || !user) return json(401, { error: 'unauthorized' });

    const sb = serviceClient();
    const { data: adm, error: admErr } = await sb.from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle();
    if (admErr) throw admErr;
    if (!adm) return json(403, { error: 'forbidden' });

    const tz = safeTimeZone(body.tz);
    switch (body.op) {
      case 'start': {
        const [events, pins] = await Promise.all([listEvents(sb), listPins(sb)]);
        return json(200, { data: { events, pins, sources: { posthog: secret('POSTHOG_PERSONAL_API_KEY') !== null, ai: secret('GEMINI_API_KEY') !== null } } });
      }
      case 'query': {
        const list = Array.isArray(body.queries) ? body.queries.map(readQuery) : [];
        if (list.length === 0 || list.length > MAX_QUERIES || list.includes(null)) return json(400, { error: 'invalid_queries' });
        return json(200, { data: await runQueries(sb, list as Query[], tz) });
      }
      case 'ask': {
        const turns = readTurns(body.turns);
        if (turns === null) return json(400, { error: 'invalid_turns' });
        return await ask(sb, user.id, turns, body.view, tz);
      }
      case 'pin': {
        const res = await addPin(sb, user.id, body.spec);
        return 'error' in res ? json(res.error === 'board_full' ? 409 : 400, res) : json(200, { data: res });
      }
      case 'unpin': {
        if (typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) return json(400, { error: 'invalid_id' });
        const { error } = await sb.from('analytics_pins').delete().eq('id', body.id);
        if (error) throw error;
        return json(200, { data: { ok: true } });
      }
      default: return json(400, { error: 'unknown_op' });
    }
  } catch (err) {
    console.error('[admin-analytics]', err);
    return json(500, { error: 'internal' });
  }
});
