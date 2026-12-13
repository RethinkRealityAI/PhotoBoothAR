/**
 * The homepage FAQ (BeamyPage, `#faq`): what hosts ask before they make an
 * event, answered from how the product actually works.
 *
 * Every number comes from plans.ts (ENTITLEMENTS / PLAN_LABEL / FAIR_USE),
 * and the keepsake answer quotes KEEPSAKE_PROMISE, so a plan change or a
 * keepsake change re-words this page instead of leaving a stale promise.
 * Pure data: no React. The copy rules (no em dashes, no emoji, "digital"
 * beside any card or album, nothing on-site) run over faqCopy() in
 * brandLanding.test.ts with the rest of the page.
 *
 * Deliberately NOT promised here (not shipped or not switched on):
 * removal-reminder emails before media expires (the retention job is off),
 * the Party Guarantee refund, AI frames (AI_IN_PLANS is false), printing.
 */
import { ENTITLEMENTS, FAIR_USE_DAILY_POSTS, PLAN_LABEL } from './plans';
import { KEEPSAKE_PROMISE } from './brandLanding';

export type FaqTopicId = 'guests' | 'photos' | 'after' | 'plans';

export interface FaqTopic {
  id: FaqTopicId;
  label: string;
}

export interface FaqItem {
  /** Stable anchor id (`#faq-<id>` opens it). */
  id: string;
  topic: FaqTopicId;
  q: string;
  /** The answer, one or two short paragraphs. */
  a: string[];
  /** What Beamy says in his bubble when this question is opened: the answer in a breath. */
  beamy: string;
}

export const FAQ_TOPICS: FaqTopic[] = [
  { id: 'guests', label: 'Guests' },
  { id: 'photos', label: 'Photos & videos' },
  { id: 'after', label: 'After the party' },
  { id: 'plans', label: 'Plans & setup' },
];

export const FAQ_COPY = {
  eyebrow: 'Questions',
  heading: 'Good questions',
  intro: 'The things hosts ask us most. Tap one and Beamy will give you the short version.',
  /** Phones: Beamy has no speech bubble there, so he makes no promise. */
  introShort: 'The things hosts ask us most, answered.',
  all: 'All',
  more: 'Still wondering about something?',
  ask: 'Ask us',
  beamy: 'Ask away. I know this place inside out.',
} as const;

/** "30 days", "a year", "2 years" for a retention in days. */
export function keptFor(days: number | null): string {
  if (days === null) return 'forever';
  if (days >= 365 && days % 365 === 0) {
    const y = days / 365;
    return y === 1 ? 'a year' : `${y} years`;
  }
  return `${days} days`;
}

export function faqItems(): FaqItem[] {
  const free = ENTITLEMENTS.free;
  const pass = ENTITLEMENTS.premium;
  const passName = PLAN_LABEL.premium;
  const freeCap = free.maxPosts === null ? 'unlimited photos and videos' : `up to ${free.maxPosts} photos and videos`;
  const passCap = pass.maxPosts === null ? 'unlimited' : `up to ${pass.maxPosts}`;
  const fairUse = FAIR_USE_DAILY_POSTS.toLocaleString('en-US');

  return [
    /* ── Guests ─────────────────────────────────────────────────────── */
    {
      id: 'app',
      topic: 'guests',
      q: 'Do guests need to download an app or sign up?',
      a: [
        'No. Guests scan your QR code or tap your link, and the booth opens right in their phone’s browser. No app, no account, no password.',
      ],
      beamy: 'No app, no sign-up. Scan and snap!',
    },
    {
      id: 'virtual',
      topic: 'guests',
      q: 'Is Beamwall a real photo booth?',
      a: [
        'It’s a virtual photo booth. Every guest’s own phone becomes the booth, with Frames, 3D Props, face Paint and Effects that move with their face, and every shot beams onto your live wall.',
        'There is nothing to rent, ship or plug in.',
      ],
      beamy: 'Every phone in the room is the booth. That’s me!',
    },
    {
      id: 'phones',
      topic: 'guests',
      q: 'Which phones does it work on?',
      a: [
        'Any recent iPhone or Android phone with a camera, in Safari, Chrome or Samsung Internet. Laptops with a webcam work too.',
        'If your link opens inside Instagram or WhatsApp and the camera won’t start, open it in Safari or Chrome and it’s ready to go.',
      ],
      beamy: 'iPhone or Android, just a browser and a camera.',
    },
    {
      id: 'remote',
      topic: 'guests',
      q: 'Can people who can’t make it join in?',
      a: [
        'Yes. Your link works from anywhere, so family across the world can try on your Looks and post to the wall. Guests can also add photos from their camera roll.',
      ],
      beamy: 'Your link works from anywhere in the world.',
    },

    /* ── Photos & videos ────────────────────────────────────────────── */
    {
      id: 'download',
      topic: 'photos',
      q: 'Can guests download their photos?',
      a: [
        'Yes. Right after each shot, guests tap Download to save it to their phone, or Share to send it straight to their friends and socials.',
        'Anyone at your event can also save photos from the live wall, a few at a time or all at once.',
      ],
      beamy: 'Yes! Tap Download, and it’s in your camera roll.',
    },
    {
      id: 'host-download',
      topic: 'photos',
      q: 'Can I download every photo from my event?',
      a: [
        'Yes. Your event dashboard has a one-tap Download everything, photos and videos included. The copies you download are yours to keep forever.',
      ],
      beamy: 'Every photo and video, in one tap.',
    },
    {
      id: 'video',
      topic: 'photos',
      q: 'Can guests record videos too?',
      a: [
        `Yes. Guests can snap photos or record clips with their Looks on: up to ${free.videoMaxSec} seconds on Free and ${pass.videoMaxSec} seconds with the ${passName}.`,
      ],
      beamy: `Clips up to ${pass.videoMaxSec} seconds. Lights, camera, Beamy!`,
    },
    {
      id: 'moderation',
      topic: 'photos',
      q: 'Can I keep a photo off the wall?',
      a: [
        'Yes. Hide any photo in one tap, or switch on Approve-first so nothing shows until you, or a helper you send a link to, lets it through.',
        'Guests can remove their own photos too.',
      ],
      beamy: 'You decide what goes up on the wall.',
    },

    /* ── After the party ────────────────────────────────────────────── */
    {
      id: 'over',
      topic: 'after',
      q: 'What happens when my event is over?',
      a: [
        'When you press End event, the booth closes. Anyone who opens your link sees a thank-you and a link to your event’s digital album, which keeps working after the party.',
        'Every photo and video stays in your dashboard, and if the party isn’t quite over, you can re-open the event.',
      ],
      beamy: 'The booth closes. The memories stay.',
    },
    {
      id: 'keepsake',
      topic: 'after',
      q: 'Do guests get anything after the event?',
      a: [
        `Yes, a digital keepsake. Guests who leave their email get a digital album the morning after, and paid events add a short film of the night.`,
        'Everyone can open the digital event album too, and save what you choose to share: a collage, every photo or the film.',
      ],
      beamy: KEEPSAKE_PROMISE.step,
    },
    {
      id: 'kept',
      topic: 'after',
      q: 'How long are the photos kept?',
      a: [
        `Free events keep photos and videos for ${keptFor(free.retentionDays)}, and the ${passName} keeps them for ${keptFor(pass.retentionDays)}. Download everything any time to keep a copy forever.`,
      ],
      beamy: `${keptFor(free.retentionDays)} on Free, ${keptFor(pass.retentionDays)} with the ${passName}.`,
    },

    /* ── Plans & setup ──────────────────────────────────────────────── */
    {
      id: 'free',
      topic: 'plans',
      q: 'Is it really free?',
      a: [
        `Yes. Your first event is free, with every Look, the live wall and ${freeCap}. Free photos carry a small Beamwall badge. Nothing to pay to start.`,
        `Need more? The ${passName} upgrades a single event, and Beamwall Plus covers every party you host.`,
      ],
      beamy: 'Your first party is on me!',
    },
    {
      id: 'setup',
      topic: 'plans',
      q: 'How long does it take to set up?',
      a: [
        'Type your event’s name and your booth is ready, with Looks to match. Add your colours, a welcome photo and your own words whenever you like, then share the QR code.',
      ],
      beamy: 'Name your party. That’s the hard part done.',
    },
    {
      id: 'tv',
      topic: 'plans',
      q: 'How do I show the live wall on a TV or projector?',
      a: [
        'Open your wall’s link in the browser on whatever drives the screen, a laptop or a smart TV, go full screen and leave it. New photos beam in as guests take them.',
      ],
      beamy: 'One link, full screen, and the wall runs itself.',
    },
    {
      id: 'how-many',
      topic: 'plans',
      q: 'How many guests can join?',
      a: [
        `There’s no limit on guests. Free events hold ${freeCap}, and the ${passName} is ${passCap}, with fair use up to ${fairUse} new shots a day.`,
      ],
      beamy: 'Bring everyone. The more the merrier!',
    },
  ];
}

/** Every string the FAQ renders, for the page's copy-rule tests. */
export function faqCopy(): string[] {
  return [
    ...Object.values(FAQ_COPY),
    ...FAQ_TOPICS.map((t) => t.label),
    ...faqItems().flatMap((f) => [f.q, ...f.a, f.beamy]),
  ];
}

/**
 * schema.org FAQPage for search engines: the same questions and answers the
 * page shows, as plain text.
 */
export function faqJsonLd(): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqItems().map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a.join(' ') },
    })),
  };
  // Safe inside <script>: no "</script>" can close it early.
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
