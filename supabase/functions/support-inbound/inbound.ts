/**
 * Reading an email that arrived at a Beamwall address: is it ours, is it a
 * person, which conversation is it, and what did they actually write. Pure (no
 * Deno, no imports) so src/lib/supportInbound.test.ts covers it.
 */

export const OUR_ADDRESSES = ['support@beamwall.app', 'hello@beamwall.app', 'photos@beamwall.app', 'cards@beamwall.app'] as const;

/** 'Ada <ada@x.com>' → 'ada@x.com'; '' when there is none. */
export function addressOf(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const angled = /<([^<>\s]+@[^<>\s]+)>\s*$/.exec(raw);
  const a = (angled ? angled[1] : raw).trim().toLowerCase();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(a) ? a : '';
}

export function nameOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = /^\s*"?([^"<]+?)"?\s*</.exec(raw);
  return m && !m[1].includes('@') ? m[1].slice(0, 200) : null;
}

/** The Resend webhook is for the whole account (other businesses share it), so
 *  everything not written to one of our own addresses is left alone. */
export function isForUs(recipients: readonly unknown[]): boolean {
  return recipients.some((r) => (OUR_ADDRESSES as readonly string[]).includes(addressOf(r)));
}

/** Header names arrive in any case, as an object. */
function header(headers: unknown, name: string): string {
  if (headers === null || typeof headers !== 'object') return '';
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === name) return Array.isArray(v) ? v.join(' ') : String(v ?? '');
  }
  return '';
}

/** Out-of-office notes, bounces and lists. Answering or filing these makes loops. */
export function isAutomatic(from: string, headers: unknown, subject: string): boolean {
  const auto = header(headers, 'auto-submitted').toLowerCase();
  if (auto !== '' && auto !== 'no') return true;
  if (/bulk|junk|list|auto_reply/i.test(header(headers, 'precedence'))) return true;
  if (header(headers, 'x-autoreply') !== '' || header(headers, 'list-id') !== '') return true;
  if (/^(mailer-daemon|postmaster|no-?reply|donotreply|bounces?)([+@-]|$)/i.test(from)) return true;
  if (from.endsWith('@beamwall.app')) return true;
  return /^(automatic reply|out of office|auto(matic)?[- ]?reply|undeliverable|delivery status notification)/i.test(subject.trim());
}

/** 'Re: Wall is blank (BW-7K3QD2)' → 'BW-7K3QD2'. */
export function refIn(subject: string): string | null {
  const m = /\bBW-([23456789A-HJKMNP-Z]{6})\b/i.exec(subject);
  return m ? `BW-${m[1].toUpperCase()}` : null;
}

/** 'Re: Fwd: hello' → 'hello'. */
export function cleanSubject(subject: string): string {
  const s = subject.replace(/^(\s*(re|fwd?|aw|sv|tr)\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim();
  return (s === '' ? 'Email from a host' : s).slice(0, 180);
}

/** Plain text of an HTML-only email. Never rendered as HTML anywhere. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, '')
    .replace(/<blockquote[\s\S]*$/i, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

const QUOTE_START = [
  /^\s*On .{4,200}\bwrote:\s*$/i,
  /^\s*Le .{4,200}\ba écrit\s*:\s*$/i,
  /^\s*-{2,}\s*(Original Message|Forwarded message)\s*-{2,}/i,
  /^\s*_{10,}\s*$/,
  /^\s*From:\s.+@.+/i,
  /^--\s?$/,
];

/** What the person wrote, without the quoted email under it. If nothing is left
 *  (someone answered inside the quote), the whole message is kept. */
export function ownWords(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let end = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    // Gmail wraps "On … wrote:" over two lines.
    const two = `${lines[i]} ${lines[i + 1] ?? ''}`;
    if (QUOTE_START.some((q) => q.test(lines[i])) || (/^\s*(On|Le) /.test(lines[i]) && (QUOTE_START[0].test(two) || QUOTE_START[1].test(two)))) {
      end = i;
      break;
    }
  }
  const own = lines.slice(0, end).filter((l) => !/^\s*>/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return own === '' ? text.trim() : own;
}

function dmarc(authentication: unknown): string {
  if (authentication === null || typeof authentication !== 'object') return '';
  return String((authentication as Record<string, unknown>).dmarc ?? '').toLowerCase();
}

/** The sender's domain vouches for the message. Without this the From line is
 *  only a claim, and a claim must not be tied to somebody's account. */
export function senderProven(authentication: unknown): boolean {
  return dmarc(authentication) === 'pass';
}

/** The domain says this was NOT them. Many small domains publish no policy at
 *  all ('gray'), so "not proven" and "forged" are different answers. */
export function senderForged(authentication: unknown): boolean {
  return dmarc(authentication) === 'fail';
}
