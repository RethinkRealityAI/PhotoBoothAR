import { describe, it, expect } from 'vitest';
import {
  ENTITLEMENTS, LEGACY_ENTITLEMENTS, VIDEO_CLIP_BYTE_BUDGET, FAIR_USE_LINE,
  formatPostCap, formatRetention, formatVideoLength, videoBitsPerSecondFor,
  isFreeEventUsedError, FREE_EVENT_USED_MESSAGE,
  EVENT_PASS, PLUS, formatUsd, eventPassPrice, PLAN_LABEL, planCards, saleCountdown,
  AI_IN_PLANS, adminPlanLabel, plusStorageState,
} from './plans';
import { readFileSync } from 'node:fs';

describe('plan copy formatters', () => {
  it('describes an unlimited cap without a number', () => {
    expect(formatPostCap(null)).toBe('Unlimited photos & videos');
  });

  it('describes a finite cap', () => {
    expect(formatPostCap(500)).toBe('Up to 500 photos & videos');
  });

  it('omits video on a tier that does not include it', () => {
    // The cap counts posts, but saying "& videos" on a tier without video
    // would advertise something it does not grant.
    expect(formatPostCap(25, false)).toBe('Up to 25 photos');
  });

  it('names video on Free, which records it since 2026-11-19', () => {
    expect(ENTITLEMENTS.free.videoEnabled).toBe(true);
    expect(formatPostCap(ENTITLEMENTS.free.maxPosts, ENTITLEMENTS.free.videoEnabled)).toBe(
      'Up to 500 photos & videos',
    );
  });

  it('names video on the paid tiers, whose cap covers both', () => {
    expect(
      formatPostCap(ENTITLEMENTS.essentials.maxPosts, ENTITLEMENTS.essentials.videoEnabled),
    ).toBe('Up to 500 photos & videos');
  });

  it('describes indefinite retention', () => {
    expect(formatRetention(null)).toBe('Photos kept forever');
  });

  it('describes finite retention', () => {
    expect(formatRetention(90)).toBe('Photos kept for 90 days');
    expect(formatRetention(7)).toBe('Photos kept for 7 days');
  });

  it('reads whole years as years', () => {
    expect(formatRetention(365)).toBe('Photos kept for 1 year');
    expect(formatRetention(730)).toBe('Photos kept for 2 years');
    expect(formatRetention(400)).toBe('Photos kept for 400 days');
  });

  it('describes clip length', () => {
    expect(formatVideoLength(60)).toBe('60-second video clips');
  });

  it('states the fair-use line with the real backstop number', () => {
    expect(FAIR_USE_LINE).toContain('2,000 new shots a day per event');
  });
});

describe('video clip length tiers (owner decision 2026-11-19)', () => {
  it('steps 30 → 30 → 90 → 90 seconds (Event Pass = premium gets 90 s since 2026-12-01)', () => {
    expect(ENTITLEMENTS.free.videoMaxSec).toBe(30);
    expect(ENTITLEMENTS.essentials.videoMaxSec).toBe(30);
    expect(ENTITLEMENTS.premium.videoMaxSec).toBe(90);
    expect(ENTITLEMENTS.deluxe.videoMaxSec).toBe(90);
  });

  it('keeps Deluxe media for 2 years and legacy sites unchanged', () => {
    expect(ENTITLEMENTS.deluxe.retentionDays).toBe(730);
    expect(LEGACY_ENTITLEMENTS.videoMaxSec).toBe(30);
    expect(LEGACY_ENTITLEMENTS.retentionDays).toBe(365);
  });

  it('records a 30 s clip at the old 5 Mbps (legacy byte-identical)', () => {
    expect(videoBitsPerSecondFor(30)).toBe(5_000_000);
  });

  it('fits every tier\'s longest clip inside the posts-bucket limit AND the project upload limit', () => {
    // posts bucket = 60 MB (migration 053); project-wide default = 50 MB. The lower wins.
    const BUCKET_LIMIT = Math.min(60 * 1024 * 1024, 50 * 1024 * 1024);
    for (const e of Object.values(ENTITLEMENTS)) {
      const bytes = ((videoBitsPerSecondFor(e.videoMaxSec) + 128_000) * e.videoMaxSec) / 8;
      expect(bytes).toBeLessThanOrEqual(VIDEO_CLIP_BYTE_BUDGET);
      expect(VIDEO_CLIP_BYTE_BUDGET).toBeLessThan(BUCKET_LIMIT);
    }
    expect(videoBitsPerSecondFor(60)).toBe(5_000_000); // full quality up to a minute
    expect(videoBitsPerSecondFor(90)).toBeGreaterThan(4_000_000); // close to full at 90 s
  });

  it('falls back to 30 s on a nonsense length instead of dividing by zero', () => {
    expect(videoBitsPerSecondFor(0)).toBe(5_000_000);
    expect(videoBitsPerSecondFor(Number.NaN)).toBe(5_000_000);
  });
});

// Imported from ./plans, not ./entitlements: the latter pulls in the Supabase
// client, whose createClient throws when env vars are absent — which is exactly
// how CI runs.
describe('entitlements the pricing page relies on', () => {
  it('does not include greeting cards on essentials', () => {
    // The landing page advertised a "Video guestbook" on Essentials; cards are
    // a premium-and-up feature, so that copy was selling something the tier
    // does not grant.
    expect(ENTITLEMENTS.essentials.cardsStandard).toBe(false);
    expect(ENTITLEMENTS.premium.cardsStandard).toBe(true);
  });

  it('expires free-tier photos after 30 days', () => {
    // The number the landing table has to disclose (holiday 2026 plans).
    expect(ENTITLEMENTS.free.retentionDays).toBe(30);
  });
});

describe('one free event per account (migration 058)', () => {
  it('recognises the trigger error exactly', () => {
    expect(isFreeEventUsedError({ message: 'free_event_used' })).toBe(true);
    expect(isFreeEventUsedError({ message: ' free_event_used ' })).toBe(true);
    expect(isFreeEventUsedError({ message: 'events_plan_tier_locked' })).toBe(false);
    expect(isFreeEventUsedError({ message: 'not free_event_used at all' })).toBe(false);
    expect(isFreeEventUsedError(null)).toBe(false);
    expect(isFreeEventUsedError({})).toBe(false);
  });

  it('tells the host what to buy, not to retry', () => {
    expect(FREE_EVENT_USED_MESSAGE).toContain('Event Pass');
    expect(FREE_EVENT_USED_MESSAGE).toContain('Beamwall Plus');
    expect(FREE_EVENT_USED_MESSAGE).not.toMatch(/connection|try again/i);
  });
});

describe('holiday 2026 prices (migration 058)', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/058_holiday_plans.sql', import.meta.url), 'utf8');

  it('match the catalogue rows Stripe charges', () => {
    expect(sql).toContain(`amount_cents = ${EVENT_PASS.priceCents},`);
    expect(sql).toContain(`sale_amount_cents = ${EVENT_PASS.saleCents},`);
    expect(sql).toContain(`credits_granted = ${EVENT_PASS.credits},`);
    expect(sql).toContain(`amount_cents = ${PLUS.monthlyCents},`);
    expect(sql).toContain(`credits_granted = ${PLUS.monthlyCredits},`);
    expect(sql).toContain(`${PLUS.yearlyCents}, 'year', ${PLUS.yearlyCredits}`);
    const ends = sql.match(/sale_ends_at = '([^']+)'/)?.[1] ?? '';
    expect(new Date(ends.replace(' ', 'T').replace('+00', 'Z')).toISOString())
      .toBe(new Date(EVENT_PASS.saleEndsAt).toISOString());
  });

  it('match the plan defaults the resolver reads', () => {
    expect(sql).toContain(`set value = '${ENTITLEMENTS.free.maxPosts}'::jsonb\n where tier = 'free' and flag_key = 'maxPosts'`);
    expect(sql).toContain(`set value = '${ENTITLEMENTS.free.retentionDays}'::jsonb\n where tier = 'free' and flag_key = 'retentionDays'`);
    expect(sql).toContain(`set value = '${ENTITLEMENTS.premium.videoMaxSec}'::jsonb\n where tier = 'premium' and flag_key = 'videoMaxSec'`);
  });

  it('shows the $19 holiday price until the end of Jan 6, then $29', () => {
    const during = eventPassPrice(new Date('2026-12-24T12:00:00Z'));
    expect(formatUsd(during.cents)).toBe('$19');
    expect(during.wasCents).toBe(2900);
    expect(eventPassPrice(new Date('2027-01-07T04:59:59Z')).cents).toBe(1900);
    const after = eventPassPrice(new Date('2027-01-07T05:00:00Z'));
    expect(formatUsd(after.cents)).toBe('$29');
    expect(after.wasCents).toBeNull();
    expect(after.saleEnds).toBeNull();
  });

  it('formats prices and names plans for customers', () => {
    expect(formatUsd(1000)).toBe('$10');
    expect(formatUsd(950)).toBe('$9.50');
    expect(PLAN_LABEL.premium).toBe('Event Pass');
    expect(PLAN_LABEL.free).toBe('Free');
  });
});

describe('holiday deal on the plan cards', () => {
  it('the Event Pass card carries the deal while the sale runs, and drops it after', () => {
    const during = planCards(new Date('2026-12-10T12:00:00Z')).find((c) => c.name === 'Event Pass');
    expect(during?.price).toBe('$19');
    expect(during?.deal).toEqual({ label: 'New Year deal', wasPrice: '$29', savePct: 34, endsAt: '2027-01-07T05:00:00.000Z' });
    const after = planCards(new Date('2027-01-07T05:00:00Z')).find((c) => c.name === 'Event Pass');
    expect(after?.price).toBe('$29');
    expect(after?.deal).toBeUndefined();
    expect(planCards(new Date('2026-12-10T12:00:00Z')).filter((c) => c.deal).length).toBe(1);
  });

  it('counts down in whole days, hours and minutes, and is null once over', () => {
    const ends = new Date('2027-01-07T05:00:00Z');
    expect(saleCountdown(new Date('2027-01-06T03:58:30Z'), ends)).toEqual({ days: 1, hours: 1, minutes: 1 });
    expect(saleCountdown(new Date('2027-01-07T04:59:30Z'), ends)).toEqual({ days: 0, hours: 0, minutes: 0 });
    expect(saleCountdown(ends, ends)).toBeNull();
    expect(saleCountdown(new Date('2027-02-01T00:00:00Z'), ends)).toBeNull();
    expect(saleCountdown(new Date('invalid'), ends)).toBeNull();
  });
});

describe('pricing gates audit (059)', () => {
  it('plan cards promise no AI while AI_IN_PLANS is off', () => {
    if (AI_IN_PLANS) return;
    for (const card of planCards(new Date('2026-12-15T00:00:00Z'))) {
      for (const f of card.features) expect(f).not.toMatch(/\bAI\b|credit/i);
    }
  });

  it('admin labels never show a retired name as if it were on sale', () => {
    expect(adminPlanLabel('premium')).toBe('Event Pass (premium)');
    expect(adminPlanLabel('plus')).toBe('Beamwall Plus');
    expect(adminPlanLabel('event_pass')).toBe('Event Pass');
    expect(adminPlanLabel('pro')).toBe('Plus monthly');
    expect(adminPlanLabel('yearly')).toBe('Plus yearly');
    expect(adminPlanLabel('essentials')).toMatch(/retired/);
    expect(adminPlanLabel('deluxe')).toMatch(/retired/);
    expect(adminPlanLabel('something')).toBe('something');
    expect(adminPlanLabel(null)).toBe('');
  });

  it('059 guards a browser INSERT of an already-live event', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/059_pricing_gates.sql', import.meta.url), 'utf8');
    expect(sql).toMatch(/create trigger events_free_slot_ins_trg\s+before insert on public\.events/);
    expect(sql).toContain("if tg_op = 'INSERT' then");
    // the usage report counts what hosts bought, not orgs.plan_tier alone
    expect(sql).toContain("then 'plus'");
    expect(sql).toContain("then 'event_pass'");
    const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    expect(code).not.toMatch(/\bdrop\s+(table|trigger|function|policy)\b/i);
  });
});

describe('Plus storage (060)', () => {
  const GB = 1024 ** 3;
  it('the SQL limit and the sold number agree', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/060_plus_storage.sql', import.meta.url), 'utf8');
    expect(sql).toContain(`'limitBytes', ${PLUS.storageGb}::bigint * 1024 * 1024 * 1024`);
    // the raw sum is never callable from a browser
    expect(sql).toMatch(/revoke all on function public\.org_plus_storage_raw\(uuid\) from anon, authenticated/);
    // an event with its own Event Pass never counts against Plus
    expect(sql).toContain("coalesce(e.plan_tier, 'free') = 'free'");
  });

  it('submit-post stops guest uploads with storage_full only on Plus, failing open', () => {
    const fn = readFileSync(new URL('../../supabase/functions/submit-post/index.ts', import.meta.url), 'utf8');
    expect(fn).toContain("rpc('org_plus_storage_raw'");
    expect(fn).toMatch(/s\.plus === true[\s\S]{0,200}storage_full/);
    expect(fn).toContain('failing open');
  });

  it('reads usage honestly', () => {
    const lim = 15 * GB;
    expect(plusStorageState(0, lim)).toEqual({ pct: 0, label: '0 GB of 15 GB used', level: 'ok' });
    expect(plusStorageState(0.05 * GB, lim).label).toBe('<0.1 GB of 15 GB used');
    expect(plusStorageState(3.24 * GB, lim).label).toBe('3.2 GB of 15 GB used');
    expect(plusStorageState(12.6 * GB, lim).label).toBe('13 GB of 15 GB used');
    expect(plusStorageState(13.5 * GB, lim).level).toBe('near');
    expect(plusStorageState(15 * GB, lim).level).toBe('full');
    expect(plusStorageState(20 * GB, lim).pct).toBe(100);
    expect(plusStorageState(-5, lim).pct).toBe(0);
  });
});
