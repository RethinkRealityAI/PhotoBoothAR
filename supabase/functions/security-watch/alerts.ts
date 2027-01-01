/**
 * What each security reading means, in words (migration 073).
 *
 * Pure and Deno-free: the edge function writes the email with it and the admin
 * page (src/lib/securityWatch.ts re-exports it) labels its rows with it.
 */
export interface AlertCopy {
  /** The reading's name on /admin. */
  label: string;
  /** What is happening, as the alert's headline. */
  title: string;
  /** The first thing to do. */
  first: string;
}

export const ALERT_COPY: Record<string, AlertCopy> = {
  signups: {
    label: 'New accounts',
    title: 'Many new accounts in one hour',
    first: 'Look at the newest accounts. If they look made up, turn off new sign-ups while you check.',
  },
  events: {
    label: 'New events',
    title: 'Many new events in one hour',
    first: 'Open Events and see whether one account made them all.',
  },
  photos: {
    label: 'Photos and clips posted',
    title: 'Far more photos than a busy party',
    first: 'Open the busiest wall. If the photos are junk, set the event to ended, which stops new ones.',
  },
  upload_mb: {
    label: 'Uploaded (MB)',
    title: 'Very large uploads in one hour',
    first: 'Check which event the files belong to. Storage is billed, so stop that event first.',
  },
  stray_files: {
    label: 'Files that became no photo',
    title: 'Files are being uploaded that never become photos',
    first: 'This is what filling our storage looks like. Find the event in the file names and end it.',
  },
  heavy_senders: {
    label: 'Phones at a limit',
    title: 'Many phones are reaching the hourly limits',
    first: 'If a big party is on, this is normal. If not, someone is running a script.',
  },
  new_phones: {
    label: 'New phones',
    title: 'Far more new phones than a busy party',
    first: 'If no big event is on, someone is pretending to be many phones. End the event they are using.',
  },
  ai_calls: {
    label: 'AI requests',
    title: 'Many paid AI requests in one hour',
    first: 'Turn off Photo AI, and AI tools for hosts, until you know who is asking.',
  },
  errors: {
    label: 'Error reports',
    title: 'Many error reports in one hour',
    first: 'Either a release broke something or someone is filling the log. Check what shipped last.',
  },
  support: {
    label: 'Support messages',
    title: 'Many support messages in one hour',
    first: 'Open the inbox. If they are spam, leave them: each new one is limited already.',
  },
  guest_emails: {
    label: 'Guest emails left',
    title: 'Many guest email addresses in one hour',
    first: 'Do not send keepsakes for that event until you have looked at the addresses.',
  },
  connections_pct: {
    label: 'Database connections (%)',
    title: 'The database is almost out of connections',
    first: 'If a big event is on, move to the next compute size in Supabase. If not, look for a flood of requests.',
  },
  new_admins: {
    label: 'New platform admins',
    title: 'Someone was made a platform admin',
    first: 'If this was not you, remove them at once and change your password.',
  },
  test: {
    label: 'Test',
    title: 'Test alert: this is working',
    first: 'Nothing to do. You asked for this from the admin page.',
  },
};

export function alertCopy(kind: string): AlertCopy {
  return ALERT_COPY[kind] ?? { label: kind, title: `Unusual reading: ${kind}`, first: 'Open the admin page and look.' };
}

/** Where to look first, per kind. */
const PAGE: Record<string, string> = {
  signups: '/admin/users', events: '/admin/events', photos: '/admin/events', upload_mb: '/admin/events',
  stray_files: '/admin/events', heavy_senders: '/admin/events', new_phones: '/admin/events',
  ai_calls: '/admin/analytics/ai', errors: '/admin/analytics/health', support: '/admin/support',
  guest_emails: '/admin/events', connections_pct: '/admin/analytics/capacity', new_admins: '/admin/admins',
};
export function alertPath(kind: string): string {
  return PAGE[kind] ?? '/admin';
}

export interface DueAlert { kind: string; reading: number; limit: number }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n: number) => Math.round(n).toLocaleString('en-US');

/** One email for everything that is due. */
export function alertEmail(alerts: readonly DueAlert[], origin = 'https://beamwall.app'): { subject: string; html: string } {
  const first = alertCopy(alerts[0]?.kind ?? 'test');
  const subject = alerts.length > 1 ? `Beamwall: ${first.title} (and ${alerts.length - 1} more)` : `Beamwall: ${first.title}`;
  const rows = alerts.map((a) => {
    const c = alertCopy(a.kind);
    const numbers = a.kind === 'test' ? '' : `<p style="margin:0 0 6px;color:#444">${esc(c.label)}: <b>${num(a.reading)}</b> in the last hour. The alert is set at ${num(a.limit)}.</p>`;
    return `<div style="margin:0 0 22px"><h2 style="margin:0 0 6px;font-size:18px">${esc(c.title)}</h2>${numbers}`
      + `<p style="margin:0 0 8px">${esc(c.first)}</p><p style="margin:0"><a href="${origin}${alertPath(a.kind)}">Open it in the admin</a></p></div>`;
  }).join('');
  return {
    subject,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px">${rows}`
      + '<p style="color:#777;font-size:13px">You get at most one of each kind in six hours, unless it gets much worse. The numbers are on the admin home page.</p></div>',
  };
}
