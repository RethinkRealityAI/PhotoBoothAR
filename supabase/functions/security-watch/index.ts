/**
 * security-watch: emails the security alerts that are due (migration 073).
 *
 * The database does the watching (security_watch_run, every five minutes) and
 * calls this only when there is something to send. Open on purpose, with
 * verify_jwt OFF and no secret: it takes no input, and claim_security_alerts()
 * hands each alert out once per attempt, so a stranger calling it can only
 * send our own alert to our own inbox a little sooner.
 *
 * Secrets: RESEND_API_KEY; optional SUPPORT_NOTIFY_EMAIL, SUPPORT_FROM_EMAIL
 * (the same ones the support desk uses).
 */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from '@supabase/supabase-js';
import { alertEmail } from './alerts.ts';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data, error } = await sb.rpc('claim_security_alerts');
  if (error) {
    console.error('[security-watch] claim failed', error.message);
    return json(500, { error: 'internal' });
  }
  const due = (data ?? []) as { id: string; kind: string; reading: number; limit_value: number }[];
  if (due.length === 0) return json(200, { ok: true });

  const ids = due.map((a) => a.id);
  const mail = alertEmail(due.map((a) => ({ kind: a.kind, reading: Number(a.reading), limit: Number(a.limit_value) })));
  let problem: string | null = null;
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) problem = 'not_configured';
  else {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          from: Deno.env.get('SUPPORT_FROM_EMAIL') || 'Beamwall Support <support@beamwall.app>',
          to: Deno.env.get('SUPPORT_NOTIFY_EMAIL') || 'dapo@rethinkreality.ai',
          subject: mail.subject,
          html: mail.html,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        problem = `resend_${res.status}`;
        console.error('[security-watch] resend', res.status, (await res.text().catch(() => '')).slice(0, 300));
      }
    } catch (e) {
      problem = 'resend_unreachable';
      console.error('[security-watch] resend unreachable', e);
    }
  }

  const { error: markErr } = await sb.from('security_alerts')
    .update(problem === null ? { emailed_at: new Date().toISOString(), email_error: null } : { email_error: problem })
    .in('id', ids);
  if (markErr) console.error('[security-watch] mark failed', markErr.message);
  return json(200, { ok: problem === null });
});
