/**
 * The new-host emails, as a pure module: which email a host is due, and what
 * it says. No Deno globals and no imports, so src/lib/hostJourney re-exports
 * it for the admin page and vitest runs it (same pattern as
 * admin-analytics/catalog.ts).
 *
 * DEPLOY FILES: index.ts + journey.ts + deno.json. A deploy without journey.ts
 * fails at boot.
 *
 * Rules that keep this welcome instead of spam:
 *  - one email, one thing to do;
 *  - at most one email per host per run, and MIN_GAP_HOURS between two;
 *  - every step goes out once (per event where the step is about an event);
 *  - each step has a closing time, so switching this on, or an outage, never
 *    releases a backlog of stale advice;
 *  - a host who already did the thing never gets told to do it.
 */

export const STEP_IDS = [
  'welcome', 'first_event', 'go_live', 'first_photo', 'big_day', 'after_event', 'next_event',
] as const;
export type StepId = typeof STEP_IDS[number];

export function isStepId(v: unknown): v is StepId {
  return typeof v === 'string' && (STEP_IDS as readonly string[]).includes(v);
}

export interface JourneyEvent {
  id: string;
  slug: string;
  name: string;
  status: string;
  createdAt: string;
  startsAt: string | null;
  endsAt: string | null;
  posts: number;
  lastPostAt: string | null;
}

export interface JourneyHost {
  userId: string;
  email: string;
  name: string | null;
  confirmedAt: string;
  /** Emails already sent, newest first or not; order does not matter. */
  sent: { step: string; eventId: string | null; at: string }[];
  events: JourneyEvent[];
}

export interface DueEmail {
  step: StepId;
  event: JourneyEvent | null;
}

/** What each step is for, in words the admin page shows. */
export const STEP_INFO: Record<StepId, { title: string; when: string; goal: string }> = {
  welcome: { title: 'Welcome', when: 'Minutes after they confirm their email', goal: 'Take the first photo, or create the first event' },
  first_event: { title: 'No event yet', when: '2 days after sign-up, if they have no event', goal: 'Create an event from a name' },
  go_live: { title: 'Not live yet', when: '2 days after creating an event that is still a draft', goal: 'Press Go live' },
  first_photo: { title: 'No photos yet', when: 'The day after going live, if the booth has no photos', goal: 'Take one test photo on a phone' },
  big_day: { title: 'The big day is close', when: 'Up to 3 days before the event date', goal: 'QR signs, wall screen and a test shot' },
  after_event: { title: 'The day after', when: 'After the event date, or once a busy booth goes quiet', goal: 'Share the album, save the photos, tell us how it went' },
  next_event: { title: 'The next one', when: '3 weeks after the party, if nothing new is planned', goal: 'Start the next event' },
};

/* ------------------------------------------------------------------ */
/* Settings (platform_settings.host_journey)                           */
/* ------------------------------------------------------------------ */

export interface JourneySettings {
  on: boolean;
  /** Only hosts and events newer than this are written to. Set on switch-on. */
  since: string | null;
  /** Business mailing address. Commercial email must carry one (CASL, CAN-SPAM). */
  address: string;
  /** Resend's free plan sends 100 emails a day in total, sign-in emails included. */
  dailyMax: number;
}

export const DEFAULT_DAILY_MAX = 40;

/** TOTAL: anything unreadable is OFF. */
export function normalizeSettings(raw: unknown): JourneySettings {
  const o = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const since = typeof o.since === 'string' && Number.isFinite(Date.parse(o.since)) ? o.since : null;
  const max = typeof o.dailyMax === 'number' && Number.isFinite(o.dailyMax)
    ? Math.min(5000, Math.max(0, Math.round(o.dailyMax))) : DEFAULT_DAILY_MAX;
  const address = typeof o.address === 'string' ? o.address.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  // On without a start date would write to every host we ever had, and without
  // an address the emails are not allowed to go out at all.
  return { on: o.on === true && since !== null && address !== '', since, address, dailyMax: max };
}

/* ------------------------------------------------------------------ */
/* Who is due what                                                     */
/* ------------------------------------------------------------------ */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const MIN_GAP_HOURS = 20;
/** A party, not a handful of test shots. */
export const PARTY_POSTS = 10;

const t = (iso: string | null): number => (iso === null ? NaN : Date.parse(iso));

/** When the party was over, or null while it is not (or cannot be told). */
export function partyOverAt(ev: JourneyEvent, now: number): number | null {
  const start = t(ev.startsAt);
  const end = t(ev.endsAt);
  if (Number.isFinite(end) || Number.isFinite(start)) {
    // A date is stored as the start of that day, and parties run past midnight.
    const over = Number.isFinite(end) ? end + 12 * HOUR : start + 36 * HOUR;
    return over <= now ? over : null;
  }
  // Most events are made from a name alone and have no date: a busy booth that
  // has been quiet for a day and a half is a finished party.
  const last = t(ev.lastPostAt);
  if (ev.posts < PARTY_POSTS || !Number.isFinite(last)) return null;
  const over = last + 36 * HOUR;
  return over <= now ? over : null;
}

/** Everything except the welcome waits for a decent hour (Americas morning to Lagos evening). */
export function inSendingHours(now: number): boolean {
  const h = new Date(now).getUTCHours();
  return h >= 13 && h < 21;
}

/** The one email this host should get now, or null. Most time-critical first. */
export function dueEmail(host: JourneyHost, now: number, since: string): DueEmail | null {
  const from = Date.parse(since);
  if (!Number.isFinite(from)) return null;
  const had = (step: StepId, eventId: string | null = null) =>
    host.sent.some((s) => s.step === step && (eventId === null || s.eventId === eventId));
  const lastSent = Math.max(-Infinity, ...host.sent.map((s) => t(s.at)).filter(Number.isFinite));
  if (now - lastSent < MIN_GAP_HOURS * HOUR) return null;

  const age = now - t(host.confirmedAt);
  const isNew = t(host.confirmedAt) >= from;
  // Archived events are put away: never written about, but they still count as
  // "has made an event".
  const active = host.events.filter((e) => e.status !== 'archived');
  const fresh = active.filter((e) => t(e.createdAt) >= from);
  const live = host.events.filter((e) => e.status === 'live');
  const everPosted = host.events.some((e) => e.posts > 0);

  if (inSendingHours(now)) {
    for (const event of fresh) {
      const until = t(event.startsAt) - now;
      if (event.status !== 'ended' && until > 0 && until <= 3 * DAY && !had('big_day', event.id)) {
        return { step: 'big_day', event };
      }
    }
    for (const event of fresh) {
      const over = partyOverAt(event, now);
      if (over !== null && now - over <= 5 * DAY && event.posts > 0 && !had('after_event', event.id)) {
        return { step: 'after_event', event };
      }
    }
  }

  if (isNew && age >= 5 * 60_000 && age <= 2 * DAY && !had('welcome')) {
    return { step: 'welcome', event: live[0] ?? active[0] ?? null };
  }
  if (!inSendingHours(now)) return null;

  // The nudges are for somebody's FIRST event only. Nobody who has run a booth
  // needs to be told how to press Go live.
  if (!everPosted) {
    if (isNew && host.events.length === 0 && age >= 2 * DAY && age <= 10 * DAY && !had('first_event')) {
      return { step: 'first_event', event: null };
    }
    const one = live[0] ?? active[0];
    if (one && t(one.createdAt) >= from) {
      const old = now - t(one.createdAt);
      const past = Number.isFinite(t(one.startsAt)) && t(one.startsAt) + DAY < now;
      if (!past && live.length === 0 && one.status === 'draft' && old >= 2 * DAY && old <= 21 * DAY && !had('go_live')) {
        return { step: 'go_live', event: one };
      }
      if (!past && one.status === 'live' && old >= DAY && old <= 14 * DAY && !had('first_photo')) {
        return { step: 'first_photo', event: one };
      }
    }
    return null;
  }

  for (const event of fresh) {
    const over = partyOverAt(event, now);
    if (over === null || event.posts < PARTY_POSTS) continue;
    const newer = host.events.some((e) => e.id !== event.id && t(e.createdAt) > t(event.createdAt));
    if (now - over >= 21 * DAY && now - over <= 45 * DAY && !newer && !had('next_event')) {
      return { step: 'next_event', event };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* What it says                                                        */
/* ------------------------------------------------------------------ */

export interface EmailCopy {
  subject: string;
  preheader: string;
  headline: string;
  body: string[];
  /** Short numbered list, at most four. */
  steps: string[];
  cta: { label: string; href: string };
  /** A quieter second link. */
  also: { label: string; href: string } | null;
  art: ArtId;
}

export const ART_IDS = ['welcome', 'looks', 'send', 'wall', 'prints'] as const;
export type ArtId = typeof ART_IDS[number];
export const ART = { version: 'v1', w: 560, h: 320 } as const;
const ART_ALT: Record<ArtId, string> = {
  welcome: 'Beamy waving beside a phone showing an event’s welcome page',
  looks: 'Three phones showing a crown, a Frame and a Scene in the booth',
  send: 'Beamy beside a finished photo on a phone',
  wall: 'Beamy in front of a live wall full of guest photos',
  prints: 'Beamy beside every photo from the night',
};

export const SITE = 'https://beamwall.app';
export const REPLY_TO = 'support@beamwall.app';

/** First word of a name, when it looks like one. */
export function firstName(name: string | null): string | null {
  const w = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return /^[\p{L}][\p{L}'’-]{1,23}$/u.test(w) ? w : null;
}

function clip(s: string, max: number): string {
  const c = Array.from(s.replace(/\s+/g, ' ').trim());
  return c.length <= max ? c.join('') : `${c.slice(0, max - 1).join('').trimEnd()}…`;
}

export function emailCopy(step: StepId, name: string | null, event: JourneyEvent | null, site = SITE): EmailCopy {
  const hi = firstName(name);
  const ev = event ? clip(event.name, 48) || 'your event' : 'your event';
  const studio = event ? `${site}/host/events/${event.id}` : `${site}/host`;
  const guest = event ? `${site}/e/${encodeURIComponent(event.slug)}` : site;

  switch (step) {
    case 'welcome':
      if (event && event.status === 'live') {
        return {
          subject: `${ev} is live. Take the first photo`,
          preheader: 'Open it on your phone. It takes about a minute.',
          headline: `${hi ? `${hi}, your` : 'Your'} booth is open`,
          body: [
            `Welcome to Beamwall. ${ev} is ready for guests right now, with nothing for them to install.`,
            'The best way to see what they will see is to be the first one in.',
          ],
          steps: [
            'Open this email on your phone and tap the button.',
            'Pick a Look and take a photo.',
            'Send it, and watch it land on your live wall.',
          ],
          cta: { label: 'Take the first photo', href: `${guest}/booth` },
          also: { label: 'Open your event dashboard', href: studio },
          art: 'welcome',
        };
      }
      return {
        subject: 'Welcome to Beamwall. Your booth is one name away',
        preheader: 'Type a name and you get a live booth, a link and a QR code.',
        headline: `${hi ? `Welcome, ${hi}` : 'Welcome to Beamwall'}`,
        body: event
          ? [`${ev} is saved and waiting for you. When it looks right, press Go live and guests can start taking photos.`]
          : [
            'Tell us what you are celebrating and we make the rest: a photo booth that opens in the browser, a live wall, a link and a QR code.',
            'It is live straight away, and you can change anything later.',
          ],
        steps: [],
        cta: event ? { label: 'Finish setting up', href: studio } : { label: 'Name your event', href: `${site}/host/new` },
        also: { label: 'See how it works', href: `${site}/guides/first-event` },
        art: 'welcome',
      };

    case 'first_event':
      return {
        subject: 'What are you celebrating?',
        preheader: 'A name is all we need to build your booth.',
        headline: 'All we need is a name',
        body: [
          'A birthday, a wedding, Friday drinks. Type the name and your booth is ready, with Frames, 3D Props, face Paint and Effects already in it.',
          'Not planning anything yet? Make one just to play with. The first event is free.',
        ],
        steps: [],
        cta: { label: 'Create my event', href: `${site}/host/new` },
        also: { label: 'Read the first-event guide', href: `${site}/guides/first-event` },
        art: 'looks',
      };

    case 'go_live':
      return {
        subject: `${ev} is saved, but guests can’t get in yet`,
        preheader: 'One switch opens the booth. You can still change everything after.',
        headline: 'One switch to go',
        body: [
          `${ev} is still a draft, so anyone who opens the link sees a “not yet” page.`,
          'Going live does not lock anything. You can keep changing the Looks, the colours and the wall while it is open.',
        ],
        steps: [],
        cta: { label: 'Open it and go live', href: studio },
        also: { label: 'Stuck on something? Ask us', href: `${site}/host/support` },
        art: 'wall',
      };

    case 'first_photo':
      return {
        subject: `${ev} is waiting for its first photo`,
        preheader: 'One test shot now saves a surprise on the night.',
        headline: 'Try it before your guests do',
        body: [
          `The booth for ${ev} is open, and nobody has been in yet. One photo on your own phone shows you exactly what guests get.`,
        ],
        steps: [
          'Open the booth on your phone and allow the camera.',
          'Swipe through the Looks and take one photo.',
          'Send it to the wall. You can delete it afterwards.',
        ],
        cta: { label: 'Open the booth', href: `${guest}/booth` },
        also: { label: 'Something not working? Tell us', href: `${site}/host/support` },
        art: 'send',
      };

    case 'big_day':
      return {
        subject: `${ev} is nearly here. Your quick checklist`,
        preheader: 'Signs, screen, test shot. Ten minutes, then enjoy the party.',
        headline: 'Nearly time',
        body: [`A few minutes now and ${ev} runs itself on the day.`],
        steps: [
          ...(event && event.status !== 'live' ? ['Press Go live, so the guest link opens.'] : []),
          'Print the QR signs. Put one by the door and one at the bar.',
          'Open the live wall on the TV or projector you will use, on the venue’s wifi.',
          'Take one photo on your phone and see it land.',
        ],
        cta: { label: 'Get the QR signs', href: `${studio}/share` },
        also: { label: 'Read “Run the night like a pro”', href: `${site}/guides/run-the-night` },
        art: 'wall',
      };

    case 'after_event': {
      const n = event?.posts ?? 0;
      return {
        subject: `The photos from ${ev} are ready to share`,
        preheader: n > 1 ? `${n} photos and clips, in one album link.` : 'All in one album link.',
        headline: 'What a night',
        body: [
          n > 1
            ? `Your guests left ${n} photos and clips. They are together in one album, and the link works for everyone, even after the event ends.`
            : 'Your photos are together in one album, and the link works for everyone, even after the event ends.',
          'Save your own copies soon. Your dashboard shows how long your plan keeps them.',
          'How did it go? Reply and tell us one thing you loved and one thing that got in the way. A person reads every reply.',
        ],
        steps: [],
        cta: { label: 'Open the album', href: `${site}/r/${encodeURIComponent(event?.slug ?? '')}` },
        also: { label: 'Save photos from your dashboard', href: studio },
        art: 'prints',
      };
    }

    case 'next_event':
      return {
        subject: 'What’s next on the calendar?',
        preheader: 'Your next booth takes a minute. You already know how.',
        headline: 'Got another one coming up?',
        body: [
          `${ev} gave your guests something to keep. The next booth takes about a minute, and you already know your way around.`,
          'Planning something bigger, or want Frames designed for you? Reply and tell us about it.',
        ],
        steps: [],
        cta: { label: 'Start the next event', href: `${site}/host/new` },
        also: { label: 'Compare plans', href: `${site}/host/billing` },
        art: 'looks',
      };
  }
}

/* ------------------------------------------------------------------ */
/* HTML                                                                */
/* ------------------------------------------------------------------ */

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const SANS = "'Geist','Helvetica Neue',Helvetica,Arial,sans-serif";
const DISPLAY = "'Bricolage Grotesque','Helvetica Neue',Helvetica,Arial,sans-serif";
/** Brand v2 dusk, as solid colours a mail client can paint. */
const C = { bg: '#2B2977', panel: '#3B38A0', rim: '#6F6CD0', fg: '#FFFFFF', soft: '#E3E2FA', quiet: '#BDBBEB', button: '#FFFFFF', ink: '#1A1740', warm: '#FFC56B' } as const;

export interface BuiltEmail { subject: string; html: string; text: string }

export function buildEmail(
  step: StepId,
  opts: { name: string | null; event: JourneyEvent | null; unsubUrl: string; address?: string; site?: string; assetBase?: string },
): BuiltEmail {
  const site = opts.site ?? SITE;
  const c = emailCopy(step, opts.name, opts.event, site);
  const art = `${opts.assetBase ?? site}/email/journey/${ART.version}/${c.art}.jpg`;
  const e = escapeHtml;
  const from = ['Beamwall by Rethink Reality', opts.address ?? ''].filter((x) => x !== '').join(', ');

  const body = c.body.map((p, i) =>
    `<tr><td class="hj-body" style="padding:${i === 0 ? 14 : 12}px 0 0;font-family:${SANS};font-size:17px;line-height:26px;color:${C.soft};">${e(p)}</td></tr>`).join('\n');
  const steps = c.steps.length === 0 ? '' : `<tr><td style="padding:20px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${c.steps.map((s, i) => `<tr>
  <td width="40" valign="top" style="width:40px;padding:0 0 12px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="28" height="28" align="center" valign="middle" bgcolor="${C.warm}" style="width:28px;height:28px;border-radius:14px;background-color:${C.warm};font-family:${SANS};font-size:14px;line-height:28px;font-weight:700;color:${C.ink};">${i + 1}</td></tr></table></td>
  <td valign="top" style="padding:2px 0 12px;font-family:${SANS};font-size:16px;line-height:24px;color:${C.fg};">${e(s)}</td>
</tr>`).join('\n')}
</table></td></tr>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${e(c.subject)}</title>
<style>
@media (max-width:520px){.hj-pad{padding-left:10px!important;padding-right:10px!important}.hj-in{padding:24px 20px 30px!important}.hj-title{font-size:29px!important;line-height:34px!important}.hj-body{font-size:16px!important;line-height:25px!important}}
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${e(c.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background-color:${C.bg};"><tr><td align="center" class="hj-pad" style="padding:32px 20px 40px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td align="center" style="padding:0 0 20px;"><a href="${e(site)}" style="font-family:${DISPLAY};font-size:22px;line-height:28px;font-weight:700;letter-spacing:-0.01em;color:${C.fg};text-decoration:none;">Beamwall</a></td></tr>
<tr><td bgcolor="${C.panel}" style="background-color:${C.panel};border:1px solid ${C.rim};border-radius:26px;overflow:hidden;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="font-size:0;line-height:0;"><a href="${e(c.cta.href)}" style="text-decoration:none;"><img src="${e(art)}" width="${ART.w}" height="${ART.h}" alt="${e(ART_ALT[c.art])}" style="display:block;width:100%;max-width:${ART.w}px;height:auto;border:0;border-radius:25px 25px 0 0;"></a></td></tr>
<tr><td class="hj-in" style="padding:30px 36px 38px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td><h1 class="hj-title" style="margin:0;font-family:${DISPLAY};font-size:34px;line-height:40px;font-weight:700;letter-spacing:-0.02em;color:${C.fg};">${e(c.headline)}</h1></td></tr>
${body}
${steps}
<tr><td style="padding:${c.steps.length === 0 ? 26 : 12}px 0 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${C.button}" style="border-radius:999px;background-color:${C.button};"><a href="${e(c.cta.href)}" style="display:inline-block;padding:16px 32px;font-family:${SANS};font-size:17px;line-height:20px;font-weight:600;color:${C.ink};text-decoration:none;border-radius:999px;">${e(c.cta.label)}</a></td></tr></table></td></tr>
${c.also ? `<tr><td style="padding:18px 0 0;font-family:${SANS};font-size:15px;line-height:22px;"><a href="${e(c.also.href)}" style="color:${C.fg};text-decoration:underline;">${e(c.also.label)}</a></td></tr>` : ''}
</table>
</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:24px 20px 0;font-family:${SANS};font-size:15px;line-height:23px;color:${C.soft};">Need a hand? Just reply to this email. A person will answer.</td></tr>
<tr><td align="center" style="padding:14px 20px 0;font-family:${SANS};font-size:12px;line-height:19px;color:${C.quiet};">You are getting this because you have a Beamwall host account.<br><a href="${e(opts.unsubUrl)}" style="color:${C.quiet};text-decoration:underline;">Stop these tips</a><br>${e(from)}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;

  const text = [
    c.headline, '', ...c.body.flatMap((p) => [p, '']),
    ...c.steps.map((s, i) => `${i + 1}. ${s}`), ...(c.steps.length > 0 ? [''] : []),
    `${c.cta.label}: ${c.cta.href}`, ...(c.also ? [`${c.also.label}: ${c.also.href}`] : []), '',
    'Need a hand? Just reply to this email. A person will answer.', '',
    `Stop these tips: ${opts.unsubUrl}`, from,
  ].join('\n');

  return { subject: c.subject, html, text };
}

/** Made-up event for previews and tests to yourself. */
export function sampleEvent(step: StepId, now: number): JourneyEvent {
  const iso = (d: number) => new Date(now + d * DAY).toISOString();
  return {
    id: 'sample', slug: 'the-winter-gala', name: 'Ada & Tolu’s Wedding',
    status: step === 'go_live' ? 'draft' : 'live',
    createdAt: iso(-9), startsAt: step === 'big_day' ? iso(2) : null, endsAt: null,
    posts: step === 'after_event' || step === 'next_event' ? 214 : 0,
    lastPostAt: step === 'after_event' ? iso(-2) : null,
  };
}
