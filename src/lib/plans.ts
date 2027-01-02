/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Plan tiers, entitlements and the copy that describes them — the pure half of
 * the plan model.
 *
 * Kept free of React and of the Supabase client on purpose: the pricing table,
 * the in-app upgrade card and the tests all need these values, and importing
 * them used to drag in supabase.ts, whose createClient throws without env vars.
 * The hook that resolves entitlements for the *current* event lives in
 * entitlements.ts, which re-exports everything here.
 *
 * The webhook edge function keeps a mirrored snapshot of this table
 * (supabase/functions/stripe-webhook/index.ts — keep the two in sync) so each
 * purchased event_plans row records the features it bought.
 */
export type PlanTier = 'free' | 'essentials' | 'premium' | 'deluxe';

export interface Entitlements {
  /** Max posts per event; null = unlimited. */
  maxPosts: number | null;
  videoEnabled: boolean;
  /**
   * Longest single video clip a guest may record, in seconds. Only meaningful
   * when videoEnabled. Clip length is the plan lever that actually moves cost
   * (videos are ~20% of posts but ~85% of stored bytes), which is why the
   * paid tiers stay "unlimited" on COUNT and differ on length instead.
   * submit-post derives its per-plan byte ceiling from this value.
   */
  videoMaxSec: number;
  /** true → the platform watermark/signature is baked into captures. */
  watermark: boolean;
  aiStudio: boolean;
  cardsStandard: boolean;
  cardsPremiumRender: boolean;
  projectionMode: boolean;
  /** Media retention in days; null = unlimited. */
  retentionDays: number | null;
  /**
   * The creative Studio (and its Assets tab) — an ADD-ON for teams and large
   * organisations, granted per org by override, never by plan. false on every
   * tier here; the live value comes from the DB resolver (migration 039), and
   * a resolver answer WITHOUT this key means "not rolled out yet" = true (see
   * features.ts normalizeResolvedFeatures). Not the same thing as `aiStudio`,
   * which gates AI generation and is unchanged.
   */
  studio: boolean;
}

export const ENTITLEMENTS: Record<PlanTier, Entitlements> = {
  // Holiday 2026 plans (owner decision 2026-12-01): every host gets every
  // feature; plans differ on how much media, how long it is kept and the
  // badge. Free = one event per account, up to 500 photos & videos, kept 30
  // days, with the Beamwall badge (the watermark) as the free tier's marketing.
  free: {
    maxPosts: 500,
    videoEnabled: true,
    videoMaxSec: 30,
    watermark: true,
    aiStudio: true, // AI frames: 3 free per event, then credits
    // Keepsake cards stay a paid capability: they email and render, which
    // costs per send. The post-event recap page (/r/:slug) is free for all.
    cardsStandard: false,
    cardsPremiumRender: false,
    projectionMode: true,
    retentionDays: 30,
    studio: false,
  },
  essentials: {
    maxPosts: 500,
    videoEnabled: true,
    videoMaxSec: 30,
    watermark: false,
    aiStudio: true, // basic
    cardsStandard: false,
    cardsPremiumRender: false,
    projectionMode: true,
    retentionDays: 90,
    studio: false,
  },
  // Sold as the "Event Pass" ($29 one-time) since 2026-12-01.
  premium: {
    maxPosts: null,
    videoEnabled: true,
    videoMaxSec: 90,
    watermark: false,
    aiStudio: true,
    cardsStandard: true,
    cardsPremiumRender: false,
    projectionMode: true,
    retentionDays: 365,
    studio: false,
  },
  deluxe: {
    maxPosts: null,
    videoEnabled: true,
    videoMaxSec: 90,
    watermark: false,
    aiStudio: true,
    cardsStandard: true,
    cardsPremiumRender: true,
    projectionMode: true,
    retentionDays: 730,
    studio: false,
  },
};

/**
 * Legacy coded events (hope-gala, jenna-jake, detola-wuyi — and every
 * VITE_EVENT build) are not billed: nothing is gated, and the event signature
 * watermark is ALWAYS drawn, exactly as before the billing system existed.
 */
export const LEGACY_ENTITLEMENTS: Entitlements = {
  ...ENTITLEMENTS.deluxe,
  watermark: true,
  // The frozen sites have always recorded 30-second clips; deluxe's 90 must
  // not reach them, and their media is never purged (retention stays at the
  // pre-2026-11-19 deluxe value they were built against).
  videoMaxSec: 30,
  retentionDays: 365,
  // The frozen sites have always had the full studio; never gated.
  studio: true,
};

const TIERS: PlanTier[] = ['free', 'essentials', 'premium', 'deluxe'];

export function normalizeTier(tier: string | null | undefined): PlanTier {
  return TIERS.includes(tier as PlanTier) ? (tier as PlanTier) : 'free';
}

/**
 * Effective entitlements for an event tier. A Pro subscription raises the
 * floor to premium-level: each capability is the better of the event tier's
 * and premium's (so deluxe-only extras like the MP4 render stay per-event).
 */
export function entitlementsFor(tier: PlanTier, hasProSubscription = false): Entitlements {
  const base = ENTITLEMENTS[tier] ?? ENTITLEMENTS.free;
  if (!hasProSubscription) return base;
  const pro = ENTITLEMENTS.premium;
  const maxN = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(a, b));
  return {
    maxPosts: maxN(base.maxPosts, pro.maxPosts),
    videoEnabled: base.videoEnabled || pro.videoEnabled,
    videoMaxSec: Math.max(base.videoMaxSec, pro.videoMaxSec),
    watermark: base.watermark && pro.watermark,
    aiStudio: base.aiStudio || pro.aiStudio,
    cardsStandard: base.cardsStandard || pro.cardsStandard,
    cardsPremiumRender: base.cardsPremiumRender || pro.cardsPremiumRender,
    projectionMode: base.projectionMode || pro.projectionMode,
    retentionDays: maxN(base.retentionDays, pro.retentionDays),
    // Pro does not include the Studio add-on (premium's value is false, so an
    // OR keeps the event's own value) — written out like every other field.
    studio: base.studio || pro.studio,
  };
}

/* ------------------------------------------------------------------ */
/* Plan-copy formatters                                                */
/* ------------------------------------------------------------------ */
/* The marketing pricing table and the in-app upgrade card described the
 * same plans in different words, and the landing table left retention out
 * entirely — so a prospect could sign up on Free without learning their
 * photos expire in 7 days, then meet "7-day storage" as a headline bullet
 * only after they were inside. Both surfaces now format the same values
 * through these, so the two cannot drift apart again. */

/**
 * "Up to 500 photos & videos" / "Up to 25 photos" / "Unlimited photos & videos".
 *
 * The cap counts POSTS, not photos, so on a tier with video it has to say so —
 * calling it a photo allowance understates what the tier grants. A tier with
 * videoEnabled: false must NOT say "& videos"; hence the second argument
 * rather than one blanket wording. (Free gained video on 2026-11-19.)
 */
export function formatPostCap(maxPosts: number | null, videoEnabled = true): string {
  const what = videoEnabled ? 'photos & videos' : 'photos';
  return maxPosts === null ? `Unlimited ${what}` : `Up to ${maxPosts} ${what}`;
}

/**
 * "Photos kept forever" / "Photos kept for 90 days" / "Photos kept for 1 year".
 * Whole years read as years: "730 days" makes a host do arithmetic before they
 * can see the value.
 */
export function formatRetention(retentionDays: number | null): string {
  if (retentionDays === null) return 'Photos kept forever';
  if (retentionDays >= 365 && retentionDays % 365 === 0) {
    const years = retentionDays / 365;
    return `Photos kept for ${years} year${years === 1 ? '' : 's'}`;
  }
  return `Photos kept for ${retentionDays} days`;
}

/**
 * Every clip must fit BOTH upload ceilings, with headroom for container
 * overhead and MediaRecorder overshooting its target:
 *  - the `posts` bucket's per-file limit (60 MB since migration 053), and
 *  - the Supabase project's global upload limit (dashboard: Storage → Settings),
 *    50 MB by default. Uploads go straight to storage via a signed URL, so the
 *    LOWER of the two wins.
 * 48 MB sits under both. Clips of up to 60 s record at the full 5 Mbps; a 90 s
 * clip records at ~4.3 Mbps. Once the project limit is raised past 60 MB this
 * can grow to 56 MB, and 90 s clips reach 5 Mbps too. (Before 053 the budget
 * was 24 MB, which pushed a 90 s clip down to ~2.1 Mbps.)
 */
export const VIDEO_CLIP_BYTE_BUDGET = 48 * 1024 * 1024;
const VIDEO_MAX_BPS = 5_000_000;
/** Sound of a recording (bits/s). It is encoded once more after its clean-up, so it starts with room to spare. */
export const VIDEO_AUDIO_BPS = 192_000;

/** Video bitrate (bits/s) for a clip of up to `videoMaxSec` seconds. */
export function videoBitsPerSecondFor(videoMaxSec: number): number {
  const sec = Number.isFinite(videoMaxSec) && videoMaxSec > 0 ? videoMaxSec : 30;
  const budget = Math.floor((VIDEO_CLIP_BYTE_BUDGET * 8) / sec) - VIDEO_AUDIO_BPS;
  return Math.min(VIDEO_MAX_BPS, budget);
}

/** "30-second video clips". */
export function formatVideoLength(videoMaxSec: number): string {
  return `${videoMaxSec}-second video clips`;
}

/**
 * What "unlimited" means, in one plain sentence. The number is submit-post's
 * EVENT_DAILY_MAX abuse backstop, which applies to every tier already — so the
 * fair-use line promises nothing the server does not do today.
 */
export const FAIR_USE_DAILY_POSTS = 2000;
export const FAIR_USE_LINE =
  `Unlimited means no cap on photos or videos. Fair use is up to ${FAIR_USE_DAILY_POSTS.toLocaleString('en-US')} new shots a day per event.`;

/* ── One free event per account (migration 058) ─────────────────────── */

/** What a go-live attempt came to. */
export type GoLiveResult = 'ok' | 'free_event_used' | 'failed';

/**
 * true when a failed go-live was refused because the account already used its
 * one free event (events_free_slot_trg raises 'free_event_used'). PostgREST
 * puts the exception text in `message`; matched exactly so an unrelated error
 * mentioning the words is never mistaken for it.
 */
export function isFreeEventUsedError(err: { message?: unknown } | null | undefined): boolean {
  return typeof err?.message === 'string' && err.message.trim() === 'free_event_used';
}

/** The line every go-live button shows when the free event is used up. */
export const FREE_EVENT_USED_MESSAGE =
  'Your free event is used up. Get an Event Pass for this event, or Beamwall Plus for unlimited events, to go live.';

/* ── Holiday 2026 prices (migration 058) ─────────────────────────────── */
/*
 * Display copy for the pricing page, the upgrade modal and Billing. The
 * billing_catalog rows are what Stripe actually charges; plans.test.ts reads
 * supabase/migrations/058_holiday_plans.sql and fails if these drift from it.
 */

/** The one-time Event Pass = the 'premium' event package. */
export const EVENT_PASS = {
  tier: 'premium' as const,
  priceCents: 2900,
  saleCents: 1900,
  /** End of Jan 6 2027, US Eastern. */
  saleEndsAt: '2027-01-07T05:00:00Z',
  credits: 50,
};

/** Beamwall Plus = the Pro subscription. Personal use. */
export const PLUS = {
  monthlyCents: 1000,
  yearlyCents: 7900,
  monthlyCredits: 60,
  yearlyCredits: 720,
  storageGb: 15,
};

/** Billing's Plus storage bar: share used, a short label and how loud to be.
 *  'near' from 90%, 'full' at the limit (guest uploads stop: submit-post's
 *  storage_full). Decimal-free GB under 10 reads as "3.2 GB". */
export function plusStorageState(usedBytes: number, limitBytes: number): {
  pct: number; label: string; level: 'ok' | 'near' | 'full';
} {
  const GB = 1024 ** 3;
  const safeLimit = limitBytes > 0 ? limitBytes : 1;
  const used = Math.max(0, usedBytes);
  const pct = Math.min(100, (used / safeLimit) * 100);
  const gb = used / GB;
  const usedLabel = gb === 0 ? '0' : gb < 0.1 ? '<0.1' : gb < 10 ? gb.toFixed(1) : String(Math.round(gb));
  const level = used >= limitBytes ? 'full' : pct >= 90 ? 'near' : 'ok';
  return { pct, label: `${usedLabel} GB of ${Math.round(limitBytes / GB)} GB used`, level };
}

/** Whole dollars when exact ("$19"), else two decimals ("$9.50"). */
export function formatUsd(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** What the Event Pass costs right now; `wasCents` is set only during the sale. */
export function eventPassPrice(now: Date = new Date()): { cents: number; wasCents: number | null; saleEnds: Date | null } {
  const ends = new Date(EVENT_PASS.saleEndsAt);
  return now.getTime() < ends.getTime()
    ? { cents: EVENT_PASS.saleCents, wasCents: EVENT_PASS.priceCents, saleEnds: ends }
    : { cents: EVENT_PASS.priceCents, wasCents: null, saleEnds: null };
}

/** Customer-facing plan names (the tier keys are internal). */
export const PLAN_LABEL: Record<PlanTier, string> = {
  free: 'Free',
  essentials: 'Essentials',
  premium: 'Event Pass',
  deluxe: 'Deluxe',
};

/**
 * Plan keys as admin screens should show them: the customer-facing name, and
 * the internal key where it differs, so "premium" never reads as a plan we
 * still sell under that name. Covers event tiers, orders.tier values ('pro' =
 * Plus monthly, 'yearly') and the usage report's host buckets.
 */
export function adminPlanLabel(key: string | null | undefined): string {
  switch (key) {
    case 'free': return 'Free';
    case 'premium': return 'Event Pass (premium)';
    case 'event_pass': return 'Event Pass';
    case 'essentials': return 'Essentials (retired)';
    case 'deluxe': return 'Deluxe (retired)';
    case 'plus': return 'Beamwall Plus';
    case 'pro': return 'Plus monthly';
    case 'monthly': return 'Plus monthly';
    case 'yearly': return 'Plus yearly';
    default: return key ?? '';
  }
}

/* ── The plan cards (landing pricing + /beamy) ───────────────────────── */

/** A time-boxed deal on a card: the struck-through price and when it ends. */
export interface PlanDeal { label: string; wasPrice: string; savePct: number; endsAt: string; }

export interface PlanCard { name: string; price: string; unit: string; blurb: string; features: string[]; popular?: boolean; deal?: PlanDeal; }

/**
 * Whole days / hours / minutes left until `ends`, floored, never negative —
 * for the "ends in 36d 4h 12m" countdown on the holiday deal. null once over,
 * so the page drops the countdown instead of showing 0d 0h 0m.
 */
export function saleCountdown(now: Date, ends: Date): { days: number; hours: number; minutes: number } | null {
  const ms = ends.getTime() - now.getTime();
  if (!(ms > 0)) return null;
  const totalMin = Math.floor(ms / 60000);
  return { days: Math.floor(totalMin / 1440), hours: Math.floor((totalMin % 1440) / 60), minutes: totalMin % 60 };
}

/**
 * Whether the plans may promise AI (AI frames, AI credits). OFF while host AI
 * is admin-only (owner, 2026-11-30: "I don't want AI features at this present
 * moment, maybe later on"; platform_settings.ai_for_hosts = false). Selling
 * credits a host cannot spend invites refunds. The webhook still grants the
 * credits, so they are waiting when AI opens up: flip this to true then, and
 * every plan card, upgrade window and Billing line brings the AI copy back.
 */
export const AI_IN_PLANS = false;

/** The plan's AI line, or nothing while AI_IN_PLANS is off. */
function aiLine(line: string): string[] {
  return AI_IN_PLANS ? [line] : [];
}

/** The line under the cards that points businesses at the sales-led plans. */
export const PLANS_BUSINESS_LINE = 'Hosting events for clients? Ask us about planner and agency plans.';

/**
 * The three consumer plans (holiday 2026, migration 058), written once for
 * every pricing surface so they cannot drift. Limits are formatted from
 * ENTITLEMENTS; prices come from EVENT_PASS / PLUS, which plans.test.ts pins
 * to the catalogue rows Stripe charges.
 */
export function planCards(now: Date = new Date()): PlanCard[] {
  const E = ENTITLEMENTS;
  const pass = eventPassPrice(now);
  return [
    {
      name: 'Free', price: '$0', unit: 'your first party', blurb: 'Your first party is on us. Every feature included.',
      features: [
        '1 event per account', AI_IN_PLANS ? 'Every Look, the live wall and AI frames' : 'Every Look and the live wall',
        formatPostCap(E.free.maxPosts, E.free.videoEnabled),
        formatVideoLength(E.free.videoMaxSec), formatRetention(E.free.retentionDays), 'Small Beamwall badge on photos',
      ],
    },
    {
      name: PLAN_LABEL.premium, price: formatUsd(pass.cents),
      unit: 'per event, one payment',
      ...(pass.wasCents !== null && pass.saleEnds !== null ? {
        deal: {
          label: 'New Year deal',
          wasPrice: formatUsd(pass.wasCents),
          savePct: Math.round((1 - pass.cents / pass.wasCents) * 100),
          endsAt: pass.saleEnds.toISOString(),
        },
      } : {}),
      blurb: 'One party, one payment, no subscription.',
      features: [
        formatPostCap(E.premium.maxPosts, E.premium.videoEnabled), 'No badge', formatVideoLength(E.premium.videoMaxSec),
        'Keepsake cards', formatRetention(E.premium.retentionDays), ...aiLine(`+${EVENT_PASS.credits} AI credits`),
      ],
      popular: true,
    },
    {
      name: 'Beamwall Plus', price: formatUsd(PLUS.monthlyCents), unit: `a month, or ${formatUsd(PLUS.yearlyCents)} a year`,
      blurb: 'For hosts with more than one party a year.',
      features: [
        'Unlimited events', `Everything in the ${PLAN_LABEL.premium}`, `${PLUS.storageGb} GB of photos & videos`,
        ...aiLine(`+${PLUS.monthlyCredits} AI credits a month`), 'Cancel anytime',
      ],
    },
  ];
}

