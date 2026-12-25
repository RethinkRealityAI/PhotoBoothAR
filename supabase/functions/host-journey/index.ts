/**
 * host-journey — sends the new-host emails (rules and words: journey.ts).
 *
 * POST {op:'run'}  + x-cron-token   the pg_cron job (070), every half hour.
 *                                   Does nothing while the setting is off.
 * POST {op:'test', step}            platform admin JWT: one email, with sample
 *                                   content, to the caller's OWN address only.
 * POST {op:'next'}                  platform admin JWT: who is due what now.
 * POST {op:'unsub', token, undo?}   the /email-preferences page.
 * POST ?op=unsub&t=<token>          one-click unsubscribe from a mail app.
 * GET  ?op=unsub&t=<token>          redirects to /email-preferences. It changes
 *                                   nothing: mail scanners open every link.
 *
 * DEPLOY WITH verify_jwt OFF (cron and mail apps carry no JWT; every op checks
 * its own caller). DEPLOY FILES: index.ts + journey.ts + deno.json.
 * NEEDS migration 070 and the RESEND_API_KEY secret.
 */
import { createClient } from '@supabase/supabase-js';
import {
  buildEmail, dueEmail, isStepId, normalizeSettings, REPLY_TO, sampleEvent, SITE,
  type JourneyHost, type JourneySettings,
} from './journey.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FN_URL = `${Deno.env.get('SUPABASE_URL')}/functions/v1/host-journey`;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

function service() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
}
type Client = ReturnType<typeof service>;

const site = (): string => Deno.env.get('PUBLIC_SITE_URL')?.replace(/\/$/, '') || SITE;

async function readSettings(sb: Client): Promise<JourneySettings> {
  const { data, error } = await sb.from('platform_settings').select('value').eq('key', 'host_journey').maybeSingle();
  if (error) throw error;
  return normalizeSettings(data?.value);
}

async function send(opts: {
  to: string; subject: string; html: string; text: string; idempotencyKey: string; unsubToken: string | null;
}): Promise<{ id: string | null; status: number; error: string | null }> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return { id: null, status: 503, error: 'not_configured' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'Idempotency-Key': opts.idempotencyKey },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: Deno.env.get('JOURNEY_FROM_EMAIL') || 'Beamwall <hello@beamwall.app>',
        to: opts.to,
        reply_to: REPLY_TO,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
        ...(opts.unsubToken === null ? {} : {
          headers: {
            'List-Unsubscribe': `<${FN_URL}?op=unsub&t=${opts.unsubToken}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }),
      }),
    });
    const body = await res.json().catch(() => null) as { id?: string; name?: string } | null;
    if (!res.ok) return { id: null, status: res.status, error: `resend_${res.status}_${body?.name ?? 'error'}`.slice(0, 120) };
    return { id: body?.id ?? null, status: 200, error: null };
  } catch (err) {
    console.error('[host-journey] resend unreachable', err);
    return { id: null, status: 0, error: 'resend_unreachable' };
  }
}

async function candidates(sb: Client, since: string): Promise<JourneyHost[]> {
  const { data, error } = await sb.rpc('host_journey_candidates', { p_since: since });
  if (error) throw error;
  return (data ?? []) as JourneyHost[];
}

async function run(req: Request, sb: Client): Promise<Response> {
  const token = req.headers.get('x-cron-token') ?? '';
  if (token.length < 32) return json(401, { error: 'unauthorized' });
  const { data: ok, error: tokErr } = await sb.rpc('host_journey_token_ok', { p_token: token });
  if (tokErr) throw tokErr;
  if (ok !== true) return json(401, { error: 'unauthorized' });

  const settings = await readSettings(sb);
  if (!settings.on || settings.since === null) return json(200, { off: true });

  const now = Date.now();
  const { count, error: cErr } = await sb.from('host_emails')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', new Date(now - 24 * 3_600_000).toISOString());
  if (cErr) throw cErr;
  let room = settings.dailyMax - (count ?? settings.dailyMax);

  let sent = 0;
  let failed = 0;
  for (const host of await candidates(sb, settings.since)) {
    // A run stays inside the cron call's 55 s; the next one carries on.
    if (room <= 0 || Date.now() - now > 40_000) break;
    const due = dueEmail(host, now, settings.since);
    if (!due) continue;
    // Taking the email re-checks the unsubscribe and that no other run has it.
    const { data: claim, error: clErr } = await sb.rpc('claim_host_email', {
      p_user: host.userId, p_step: due.step, p_event: due.event?.id ?? null, p_email: host.email,
    });
    if (clErr) throw clErr;
    const mine = (claim as { id: string; token: string }[] | null)?.[0];
    if (!mine) continue;
    room -= 1;

    const mail = buildEmail(due.step, {
      name: host.name, event: due.event, address: settings.address, site: site(),
      unsubUrl: `${site()}/email-preferences?t=${mine.token}`,
    });
    const out = await send({ to: host.email, ...mail, idempotencyKey: `host-journey/${mine.id}`, unsubToken: mine.token });
    if (out.error === null) sent += 1; else failed += 1;
    // Resend's daily limit or a bad key hits everyone after this too, and it is
    // not this host's fault: the try does not count and the run stops.
    const blocked = [401, 403, 429, 503].includes(out.status);
    const { error: upErr } = await sb.from('host_emails').update(out.error === null
      ? { status: 'sent', sent_at: new Date().toISOString(), resend_id: out.id }
      : { status: 'failed', error: out.error, ...(blocked ? { attempts: 0 } : {}) }).eq('id', mine.id);
    if (upErr) console.error('[host-journey] could not record the send', mine.id, upErr);
    if (blocked) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  return json(200, { sent, failed });
}

async function admin(req: Request, sb: Client): Promise<{ id: string; email: string } | null> {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (jwt === '') return null;
  const { data, error } = await sb.auth.getUser(jwt);
  if (error || !data.user?.email) return null;
  const { data: ok, error: aErr } = await sb.rpc('is_platform_admin', { p_user: data.user.id });
  if (aErr) throw aErr;
  return ok === true ? { id: data.user.id, email: data.user.email } : null;
}

async function unsubscribe(sb: Client, token: string, undo: boolean): Promise<Response> {
  if (!UUID_RE.test(token)) return json(400, { error: 'bad_link' });
  const { data, error } = await sb.from('host_email_prefs')
    .update({ unsubscribed_at: undo ? null : new Date().toISOString() })
    .eq('token', token).select('user_id');
  if (error) throw error;
  if ((data ?? []).length === 0) return json(404, { error: 'bad_link' });
  return json(200, { subscribed: undo });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = new URL(req.url);
    const sb = service();
    if (url.searchParams.get('op') === 'unsub') {
      const t = url.searchParams.get('t') ?? '';
      if (req.method === 'POST') return await unsubscribe(sb, t, false);
      return new Response(null, { status: 302, headers: { ...cors, Location: `${site()}/email-preferences?t=${encodeURIComponent(t)}` } });
    }
    if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (body === null || typeof body !== 'object') return json(400, { error: 'invalid_body' });

    if (body.op === 'run') return await run(req, sb);
    if (body.op === 'unsub') return await unsubscribe(sb, String(body.token ?? ''), body.undo === true);

    const me = await admin(req, sb);
    if (me === null) return json(401, { error: 'unauthorized' });
    if (body.op === 'next') {
      const settings = await readSettings(sb);
      if (!settings.on || settings.since === null) return json(200, { next: [] });
      const since = settings.since;
      const now = Date.now();
      const next = (await candidates(sb, since)).flatMap((h) => {
        const due = dueEmail(h, now, since);
        return due ? [{ email: h.email, step: due.step, event: due.event?.name ?? null }] : [];
      });
      return json(200, { next: next.slice(0, 50) });
    }
    if (body.op === 'test') {
      if (!isStepId(body.step)) return json(400, { error: 'invalid_step' });
      const settings = await readSettings(sb);
      const mail = buildEmail(body.step, {
        name: null, event: sampleEvent(body.step, Date.now()), address: settings.address, site: site(),
        unsubUrl: `${site()}/email-preferences`,
      });
      const out = await send({ to: me.email, ...mail, idempotencyKey: `host-journey-test/${crypto.randomUUID()}`, unsubToken: null });
      return out.error === null ? json(200, { sentTo: me.email }) : json(502, { error: out.error });
    }
    return json(400, { error: 'unknown_op' });
  } catch (err) {
    console.error('[host-journey] failed', err);
    return json(500, { error: 'internal' });
  }
});
