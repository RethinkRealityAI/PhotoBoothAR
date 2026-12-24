/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The rules behind /admin/analytics/capacity, kept pure so the warnings can be tested
 * without rendering: what each plan allows, how close we are, and what to
 * do about it. The numbers come from the admin-usage edge function
 * (supabase/functions/admin-usage), which reads the database snapshot
 * (migration 057) plus Stripe, PostHog and Netlify when their secrets exist.
 *
 * WHEN A PLAN CHANGES (spend cap turned off, compute upgraded, PostHog paid),
 * update PLAN_LIMITS below. That one object is what every bar and warning on
 * the page is measured against.
 */

const GB = 1024 ** 3;

/** What we pay for today (checked 2026-12-01). */
export const PLAN_LIMITS = {
  supabase: {
    plan: 'Pro, spend cap on',
    compute: 'Micro',
    /** Database disk included on Pro. */
    dbBytes: 8 * GB,
    /** File storage included on Pro. */
    storageBytes: 100 * GB,
    /** Uncached egress included on Pro per month. No API reports it. */
    egressBytes: 250 * GB,
    /** Realtime concurrent connections: a HARD cap while the spend cap is on. */
    realtimeConnections: 500,
    /** The same cap with the spend cap off (billed per extra 1,000 peak). */
    realtimeConnectionsNoSpendCap: 10_000,
  },
  posthog: {
    plan: 'Free',
    eventsPerMonth: 1_000_000,
  },
} as const;

/** Dates that need action before them. */
export const CAPACITY_DEADLINES = [
  { id: 'nye', label: 'New Year’s Eve', date: '2026-12-31', actBy: '2026-12-24' },
] as const;

export const SUPABASE_USAGE_URL = 'https://supabase.com/dashboard/org/sbkbwpsqhwdygbpyjehb/usage';
export const SUPABASE_BILLING_URL = 'https://supabase.com/dashboard/org/sbkbwpsqhwdygbpyjehb/billing';
export const SUPABASE_COMPUTE_URL = 'https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/settings/compute-and-disk';
export const SUPABASE_SECRETS_URL = 'https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/functions/secrets';
export const POSTHOG_DASHBOARD_URL = 'https://us.posthog.com/project/767934/dashboard/2419060';
export const POSTHOG_KEYS_URL = 'https://us.posthog.com/settings/user-api-keys';
export const POSTHOG_BILLING_URL = 'https://us.posthog.com/organization/billing';
export const NETLIFY_USAGE_URL = 'https://app.netlify.com/teams/rethinkrealityai/billing/usage';
export const NETLIFY_TOKENS_URL = 'https://app.netlify.com/user/applications#personal-access-tokens';
export const STRIPE_DASHBOARD_URL = 'https://dashboard.stripe.com/dashboard';

// ── Response shape (admin-usage) ──────────────────────────────────────────

export interface UsageDay {
  day: string;
  events: number;
  photos: number;
  videos: number;
  uploadBytes: number;
  /** Highest sampled value that day; null before sampling began. */
  peakConnections: number | null;
  peakRealtime: number | null;
}

export interface PeakAt { value: number; at: string }

export interface DbSnapshot {
  generatedAt: string;
  days: number;
  db: { bytes: number; connectionsNow: number; maxConnections: number };
  realtimeNow: { subscriptions: number; channels: number };
  buckets: { bucket: string; objects: number; bytes: number }[];
  daily: UsageDay[];
  peaks: {
    firstSampleAt: string | null;
    lastSampleAt: string | null;
    connections: PeakAt | null;
    realtime: (PeakAt & { subscriptions: number }) | null;
    liveEvents: PeakAt | null;
  };
  hosts: {
    orgs: number;
    newOrgs: number;
    byPlan: Record<string, number>;
    withEvent: number;
    paidOrgs: number;
    paidOrgsInPeriod: number;
    eventsByPlan: Record<string, number>;
    eventPlansPurchased: number;
    activeSubscriptions: number;
  };
  orders: {
    paidCount: number;
    paidCountInPeriod: number;
    byCurrency: Record<string, number>;
    byCurrencyInPeriod: Record<string, number>;
    byKind: Record<string, number>;
  };
  totals: { events: number; liveEvents: number; posts: number; videos: number };
}

export type SourceState<T> =
  | ({ status: 'ok' } & T)
  | { status: 'not_configured'; needs: string[] }
  | { status: 'error'; code: string };

export interface StripeMoney { amount: number; currency: string }
export type StripeUsage = SourceState<{
  mode: 'live' | 'test' | 'unknown';
  balance: { available: StripeMoney[]; pending: StripeMoney[] };
  activeSubscriptions: number;
  subscriptionsCapped: boolean;
  mrrByCurrency: Record<string, number>;
  chargesInPeriod: { count: number; netByCurrency: Record<string, number>; capped: boolean };
}>;

export type PosthogUsage = SourceState<{
  project: string;
  sessionsNow: number;
  peakSessions5m: number;
  peakAt: string | null;
  eventsThisMonth: number;
  visitorsInPeriod: number;
  daily: { day: string; visitors: number; sessions: number; booths: number }[];
}>;

export type NetlifyUsage = SourceState<{
  account: string;
  usedBytes: number;
  includedBytes: number;
  additionalBytes: number;
  periodStart: string | null;
  periodEnd: string | null;
  updatedAt: string | null;
}>;

export interface UsageReport {
  db: DbSnapshot;
  stripe: StripeUsage;
  posthog: PosthogUsage;
  netlify: NetlifyUsage;
}

// ── Formatting ────────────────────────────────────────────────────────────

/** Bytes as the unit a plan quotes them in (MB under 1 GB, else GB). */
export function formatStorage(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < GB) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / GB).toFixed(bytes < 10 * GB ? 2 : 1)} GB`;
}

export function formatPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—';
  const pct = ratio * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}

// ── Thresholds ────────────────────────────────────────────────────────────

export type Severity = 'critical' | 'warning' | 'calm' | 'unknown';

/** 60% used = plan the change; 80% = make it now. */
export const WARN_AT = 0.6;
export const CRITICAL_AT = 0.8;

export function severityFor(ratio: number | null): Severity {
  if (ratio === null || !Number.isFinite(ratio)) return 'unknown';
  if (ratio >= CRITICAL_AT) return 'critical';
  if (ratio >= WARN_AT) return 'warning';
  return 'calm';
}

export function ratio(used: number | null | undefined, limit: number | null | undefined): number | null {
  if (used === null || used === undefined || limit === null || limit === undefined) return null;
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return null;
  return used / limit;
}

export type UsageTab = 'capacity' | 'growth' | 'money' | 'traffic';

export interface CapacitySignal {
  id: 'realtime' | 'db-connections' | 'storage' | 'db-size' | 'netlify' | 'posthog' | 'egress';
  label: string;
  /** Formatted "used of limit". */
  value: string;
  ratio: number | null;
  severity: Severity;
  /** One plain sentence: what happens at the limit and what to do. */
  advice: string;
  tab: UsageTab;
  href?: string;
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 3, warning: 2, unknown: 1, calm: 0 };

/**
 * The busiest-moment estimate of live realtime connections: the larger of the
 * sampled postgres_changes channels (counted in the database every minute)
 * and PostHog's busiest 5-minute window of sessions. Every guest page and
 * wall holds one socket, so sessions over-count a little (a session can end
 * inside the window) and channels under-count broadcast-only screens; the
 * larger of the two is the safe number to plan with. null = neither known.
 */
export function peakRealtimeEstimate(report: Pick<UsageReport, 'db' | 'posthog'>): number | null {
  const sampled = report.db.peaks.realtime?.value ?? null;
  const sessions = report.posthog.status === 'ok' ? report.posthog.peakSessions5m : null;
  if (sampled === null && sessions === null) return null;
  return Math.max(sampled ?? 0, sessions ?? 0);
}

export function storageBytes(db: DbSnapshot): number {
  return db.buckets.reduce((sum, b) => sum + b.bytes, 0);
}

/** Uploads per day averaged over the period, projected to a 30-day month. */
export function monthlyUploadBytes(db: DbSnapshot): number {
  if (db.daily.length === 0) return 0;
  const total = db.daily.reduce((sum, d) => sum + d.uploadBytes, 0);
  return (total / db.daily.length) * 30;
}

export function capacitySignals(report: UsageReport): CapacitySignal[] {
  const L = PLAN_LIMITS.supabase;
  const { db } = report;
  const out: CapacitySignal[] = [];

  const rt = peakRealtimeEstimate(report);
  const rtRatio = ratio(rt, L.realtimeConnections);
  out.push({
    id: 'realtime',
    label: 'Live connections at the busiest moment',
    value: rt === null ? 'Not measured yet' : `${rt.toLocaleString('en-US')} of ${L.realtimeConnections}`,
    ratio: rtRatio,
    severity: severityFor(rtRatio),
    advice: 'Every guest page and big screen holds one. At 500 new guests cannot connect while the spend cap is on; turning the cap off raises it to 10,000.',
    tab: 'capacity',
    href: SUPABASE_BILLING_URL,
  });

  const conns = db.peaks.connections?.value ?? db.db.connectionsNow;
  const connRatio = ratio(conns, db.db.maxConnections);
  out.push({
    id: 'db-connections',
    label: 'Database connections at peak',
    value: `${conns} of ${db.db.maxConnections}`,
    ratio: connRatio,
    severity: severityFor(connRatio),
    advice: `On ${L.compute} compute the database takes ${db.db.maxConnections} connections. Near the limit, upgrade compute one size; it takes a minute of downtime, so do it before a busy night.`,
    tab: 'capacity',
    href: SUPABASE_COMPUTE_URL,
  });

  const stored = storageBytes(db);
  const storeRatio = ratio(stored, L.storageBytes);
  out.push({
    id: 'storage',
    label: 'Photos, videos and files stored',
    value: `${formatStorage(stored)} of ${formatStorage(L.storageBytes)}`,
    ratio: storeRatio,
    severity: severityFor(storeRatio),
    advice: 'Past 100 GB Supabase bills about $0.02 per GB a month. Cheap; move media to Cloudflare R2 only when the media bill passes about $150 a month.',
    tab: 'capacity',
    href: SUPABASE_USAGE_URL,
  });

  const dbRatio = ratio(db.db.bytes, L.dbBytes);
  out.push({
    id: 'db-size',
    label: 'Database size',
    value: `${formatStorage(db.db.bytes)} of ${formatStorage(L.dbBytes)}`,
    ratio: dbRatio,
    severity: severityFor(dbRatio),
    advice: 'Rows only (photos live in storage). Disk grows automatically past 8 GB at a small cost.',
    tab: 'capacity',
    href: SUPABASE_USAGE_URL,
  });

  out.push({
    id: 'egress',
    label: 'Supabase egress (downloads)',
    value: `Check in Supabase · ${formatStorage(L.egressBytes)} included`,
    ratio: null,
    severity: 'unknown',
    advice: 'Guests viewing and saving photos is the real cost. Supabase does not report egress through an API, so this opens its usage page.',
    tab: 'capacity',
    href: SUPABASE_USAGE_URL,
  });

  const n = report.netlify;
  const nRatio = n.status === 'ok' ? ratio(n.usedBytes, n.includedBytes) : null;
  out.push({
    id: 'netlify',
    label: 'Netlify bandwidth this billing period',
    value: n.status === 'ok'
      ? `${formatStorage(n.usedBytes)} of ${n.includedBytes > 0 ? formatStorage(n.includedBytes) : 'plan'}`
      : n.status === 'not_configured' ? 'Add NETLIFY_API_TOKEN to see it' : 'Couldn’t reach Netlify',
    ratio: nRatio,
    severity: severityFor(nRatio),
    advice: 'The app download (camera engine, 3D) is the bulk of it. Over the allowance Netlify bills extra bandwidth.',
    tab: 'traffic',
    href: NETLIFY_USAGE_URL,
  });

  const p = report.posthog;
  const pRatio = p.status === 'ok' ? ratio(p.eventsThisMonth, PLAN_LIMITS.posthog.eventsPerMonth) : null;
  out.push({
    id: 'posthog',
    label: 'PostHog events this month',
    value: p.status === 'ok'
      ? `${p.eventsThisMonth.toLocaleString('en-US')} of 1M free`
      : p.status === 'not_configured' ? 'Add POSTHOG_PERSONAL_API_KEY to see it' : 'Couldn’t reach PostHog',
    ratio: pRatio,
    severity: severityFor(pRatio),
    advice: 'Analytics only. Past the free million PostHog stops counting unless billing is on; the app keeps working.',
    tab: 'traffic',
    href: POSTHOG_BILLING_URL,
  });

  return out;
}

export function worstSeverity(signals: { severity: Severity }[]): Severity {
  let worst: Severity = 'calm';
  for (const s of signals) if (SEVERITY_RANK[s.severity] > SEVERITY_RANK[worst]) worst = s.severity;
  return worst;
}

// ── Deadlines ─────────────────────────────────────────────────────────────

export interface DeadlineAction {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  href: string;
  daysLeft: number;
}

function daysBetween(fromIso: string, to: Date): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  return Math.ceil((from - to.getTime()) / 86_400_000);
}

/**
 * The dated to-do: while the realtime cap is the spend-capped 500, every
 * deadline ahead of us gets an "act by" line. Critical inside a week of the
 * act-by date, a warning before that, gone once the date has passed.
 */
export function deadlineActions(now: Date, realtimeLimit: number = PLAN_LIMITS.supabase.realtimeConnections): DeadlineAction[] {
  if (realtimeLimit > 500) return [];
  const out: DeadlineAction[] = [];
  for (const d of CAPACITY_DEADLINES) {
    const daysLeft = daysBetween(d.actBy, now);
    if (daysBetween(d.date, now) < 0) continue;
    out.push({
      id: d.id,
      severity: daysLeft <= 7 ? 'critical' : 'warning',
      title: daysLeft >= 0
        ? `Raise the live-connection cap before ${formatDay(d.actBy)} (${d.label})`
        : `Raise the live-connection cap now (${d.label} is ${formatDay(d.date)})`,
      detail: 'Supabase Pro with the spend cap on refuses connection 501. Turn the spend cap off (cap becomes 10,000, billed $10 per extra 1,000 at the peak) and check database connections below.',
      href: SUPABASE_BILLING_URL,
      daysLeft,
    });
  }
  return out;
}

function formatDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// ── What-if ───────────────────────────────────────────────────────────────

/**
 * Connections a busy night needs: each party has its guests' phones open at
 * once plus its big screens. Deliberately simple; the inputs are the guess.
 */
export function nightEstimate(parties: number, guestsOnlineEach: number, screensEach = 1): number {
  const p = Math.max(0, Math.floor(parties));
  const g = Math.max(0, Math.floor(guestsOnlineEach));
  const s = Math.max(0, Math.floor(screensEach));
  return p * (g + s);
}

// ── Growth ────────────────────────────────────────────────────────────────

export function sumDaily(days: UsageDay[], key: 'events' | 'photos' | 'videos' | 'uploadBytes'): number {
  return days.reduce((sum, d) => sum + d[key], 0);
}

/** Paid hosts over hosts who made at least one event. null when nobody has. */
export function paidConversion(hosts: DbSnapshot['hosts']): number | null {
  return hosts.withEvent > 0 ? hosts.paidOrgs / hosts.withEvent : null;
}

/** Hosts on anything other than the free plan right now. */
export function paidPlanHosts(byPlan: Record<string, number>): number {
  return Object.entries(byPlan).reduce((sum, [tier, n]) => (tier === 'free' ? sum : sum + n), 0);
}
