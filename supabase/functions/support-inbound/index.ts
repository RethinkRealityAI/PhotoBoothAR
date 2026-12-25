/**
 * support-inbound — an email written to support@, hello@, photos@ or
 * cards@beamwall.app becomes a message in /admin/support.
 *
 * Called by Resend's `email.received` webhook. That webhook covers the whole
 * Resend account, which other businesses share, so anything not addressed to
 * us is answered 200 and neither fetched, stored nor logged.
 *
 *  - subject carries BW-XXXXXX, and the sender opened that ticket
 *      → a customer message on it (it reopens)
 *  - the operator answers their own notification email
 *      → a private note; customers are only ever answered from /admin/support
 *  - anything else from a person → a new ticket
 *
 * DEPLOY WITH verify_jwt OFF (Resend signs; there is no JWT). Every request
 * must carry a valid signature for RESEND_WEBHOOK_SECRET.
 * DEPLOY FILES: index.ts + inbound.ts + deno.json. NEEDS migration 070 and
 * secrets RESEND_WEBHOOK_SECRET + RESEND_API_KEY (a key that may READ emails;
 * a sending-only key answers 401 and the message cannot be fetched).
 */
import { createClient } from '@supabase/supabase-js';
import {
  addressOf, cleanSubject, htmlToText, isAutomatic, isForUs, nameOf, ownWords, refIn, senderForged, senderProven,
} from './inbound.ts';

const MAX_BODY = 7500;
const TOLERANCE_S = 5 * 60;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const siteBase = (): string => Deno.env.get('PUBLIC_SITE_URL')?.replace(/\/$/, '') || 'https://beamwall.app';
const operatorEmail = (): string => (Deno.env.get('SUPPORT_NOTIFY_EMAIL') || 'dapo@rethinkreality.ai').toLowerCase();

/** Svix signature: base64 HMAC-SHA256 over "id.timestamp.body". */
async function signed(req: Request, raw: string, secret: string): Promise<boolean> {
  const id = req.headers.get('svix-id') ?? '';
  const ts = req.headers.get('svix-timestamp') ?? '';
  const sigs = (req.headers.get('svix-signature') ?? '').split(' ');
  if (id === '' || !/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey(
    'raw', Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (c) => c.charCodeAt(0)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'],
  );
  const data = new TextEncoder().encode(`${id}.${ts}.${raw}`);
  for (const s of sigs) {
    const [version, value] = s.split(',');
    if (version !== 'v1' || !value) continue;
    try {
      // crypto.subtle.verify compares in constant time.
      if (await crypto.subtle.verify('HMAC', key, Uint8Array.from(atob(value), (c) => c.charCodeAt(0)), data)) return true;
    } catch { /* not base64: not a match */ }
  }
  return false;
}

interface Received {
  from?: string; subject?: string; text?: string | null; html?: string | null;
  headers?: unknown; authentication?: unknown; attachments?: unknown[];
}

async function notify(ref: string, subject: string, body: string, from: string, ticketId: string): Promise<void> {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const link = `${siteBase()}/admin/support?t=${ticketId}`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}` },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: Deno.env.get('SUPPORT_FROM_EMAIL') || 'Beamwall Support <support@beamwall.app>',
        to: operatorEmail(),
        subject: `[${ref}] email: ${subject}`,
        text: `${from} wrote:\n\n${body}\n\nAnswer here: ${link}\n(Replying to this email only adds a private note.)`,
        html: `<div style="font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:25px;color:#1A1740;max-width:560px;">
<p style="margin:0 0 12px;"><strong>${esc(from)}</strong> wrote:</p>
<p style="margin:0 0 20px;padding-left:14px;border-left:3px solid #6F6CD0;">${esc(body).replace(/\n/g, '<br>')}</p>
<p style="margin:0 0 12px;"><a href="${esc(link)}" style="display:inline-block;padding:13px 24px;border-radius:999px;background:#33318A;color:#fff;text-decoration:none;font-weight:600;">Answer in Support</a></p>
<p style="margin:0;font-size:13px;color:#5D5A86;">Replying to this email only adds a private note.</p></div>`,
      }),
    });
    if (!res.ok) console.error('[support-inbound] notify failed', res.status);
  } catch (err) {
    console.error('[support-inbound] notify failed', err);
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
  const key = Deno.env.get('RESEND_API_KEY');
  if (!secret || !key) return json(503, { error: 'not_configured' });

  try {
    const raw = await req.text();
    if (!(await signed(req, raw, secret))) return json(401, { error: 'bad_signature' });

    const event = JSON.parse(raw) as { type?: string; data?: Record<string, unknown> };
    const d = event.data ?? {};
    const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
    if (event.type !== 'email.received' || !isForUs([...list(d.received_for), ...list(d.to), ...list(d.cc)])) {
      return json(200, { ignored: true });
    }
    const emailId = String(d.email_id ?? '');
    if (!/^[\w-]{8,80}$/.test(emailId)) return json(400, { error: 'invalid_body' });

    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    // Resend repeats a delivery it is unsure about.
    const { data: seen, error: seenErr } = await sb.from('support_messages').select('id').eq('inbound_email_id', emailId).maybeSingle();
    if (seenErr) throw seenErr;
    if (seen) return json(200, { duplicate: true });

    const res = await fetch(`https://api.resend.com/emails/receiving/${emailId}`, {
      headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000),
    });
    // A 5xx makes Resend try again later, so a real message is never dropped.
    if (!res.ok) {
      console.error('[support-inbound] could not fetch the message', res.status);
      return json(502, { error: 'fetch_failed' });
    }
    const mail = await res.json() as Received;
    const from = addressOf(mail.from ?? d.from);
    const subject = String(mail.subject ?? d.subject ?? '');
    if (from === '' || isAutomatic(from, mail.headers, subject)) return json(200, { ignored: true });

    const text = typeof mail.text === 'string' && mail.text.trim() !== '' ? mail.text : htmlToText(mail.html ?? '');
    const files = Array.isArray(mail.attachments) ? mail.attachments.length : 0;
    const body = [
      ownWords(text).slice(0, MAX_BODY) || '(No text in this email.)',
      ...(files > 0 ? [`[${files} attached file${files === 1 ? '' : 's'}: open the email in Resend to see ${files === 1 ? 'it' : 'them'}]`] : []),
    ].join('\n\n');
    const proven = senderProven(mail.authentication);
    const now = new Date().toISOString();

    const ref = refIn(subject);
    if (ref !== null && !senderForged(mail.authentication)) {
      const { data: ticket, error } = await sb.from('support_tickets')
        .select('id, public_ref, subject, status, reporter_email, created_by').eq('public_ref', ref).maybeSingle();
      if (error) throw error;
      const isOperator = proven && from === operatorEmail();
      const isReporter = ticket !== null && (ticket.reporter_email ?? '').toLowerCase() === from;
      if (ticket !== null && (isReporter || isOperator)) {
        const note = isOperator && !isReporter;
        const { error: mErr } = await sb.from('support_messages').insert({
          ticket_id: ticket.id, author_kind: note ? 'admin' : 'customer',
          author_user_id: note ? null : ticket.created_by, author_email: from,
          body, internal: note, inbound_email_id: emailId,
        });
        if (mErr?.code === '23505') return json(200, { duplicate: true });
        if (mErr) throw mErr;
        if (!note) {
          const { error: uErr } = await sb.from('support_tickets').update({
            status: ticket.status === 'closed' ? 'closed' : 'waiting_on_us', last_message_at: now, customer_last_read_at: now,
          }).eq('id', ticket.id);
          if (uErr) throw uErr;
          await notify(ref, ticket.subject as string, body, from, ticket.id as string);
        }
        return json(200, { threaded: true });
      }
    }

    // A new conversation. A proven sender with an account sees it in their own
    // Support page too; an unproven one is never tied to an account.
    let userId: string | null = null;
    let orgId: string | null = null;
    if (proven) {
      const { data: who, error } = await sb.rpc('host_by_email', { p_email: from });
      if (error) throw error;
      const hit = (who as { user_id: string; org_id: string | null }[] | null)?.[0];
      userId = hit?.user_id ?? null;
      orgId = hit?.org_id ?? null;
    }
    const { data: ticket, error: tErr } = await sb.from('support_tickets').insert({
      org_id: orgId, created_by: userId, reporter_email: from, reporter_name: nameOf(mail.from),
      source: userId === null ? 'landing' : 'host_rail', category: 'other', subject: cleanSubject(subject),
      diagnostics: { via: 'email', senderProven: proven }, status: 'new',
      // The rate guard (024) counts by session: three new threads an hour each.
      session_id: `email:${from}`.slice(0, 200), last_message_at: now, customer_last_read_at: now,
    }).select('id, public_ref').single();
    if (tErr) {
      // Too many from one address: tell Resend it was handled, or it would
      // keep bringing the flood back for a day.
      if ((tErr.message ?? '').includes('support_rate_limited')) return json(200, { rateLimited: true });
      throw tErr;
    }
    const { error: mErr } = await sb.from('support_messages').insert({
      ticket_id: ticket.id, author_kind: 'customer', author_user_id: userId, author_email: from,
      body, internal: false, inbound_email_id: emailId,
    });
    if (mErr) {
      // Another delivery of the same email won the race, or the write failed
      // and will be retried. Either way an empty ticket must not stay behind.
      await sb.from('support_tickets').delete().eq('id', ticket.id);
      if (mErr.code === '23505') return json(200, { duplicate: true });
      throw mErr;
    }
    await notify(ticket.public_ref as string, cleanSubject(subject), body, from, ticket.id as string);
    return json(200, { opened: true });
  } catch (err) {
    console.error('[support-inbound] failed', err);
    return json(500, { error: 'internal' });
  }
});
