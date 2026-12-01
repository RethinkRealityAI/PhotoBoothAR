import { describe, expect, it } from 'vitest';
import {
  capacitySignals, deadlineActions, formatPercent, formatStorage, monthlyUploadBytes,
  nightEstimate, paidConversion, paidPlanHosts, peakRealtimeEstimate, PLAN_LIMITS,
  ratio, severityFor, storageBytes, worstSeverity,
  type DbSnapshot, type UsageReport,
} from './capacity';

const GB = 1024 ** 3;

function snapshot(over: Partial<DbSnapshot> = {}): DbSnapshot {
  return {
    generatedAt: '2026-12-01T02:00:00Z',
    days: 3,
    db: { bytes: 37_000_000, connectionsNow: 5, maxConnections: 60 },
    realtimeNow: { subscriptions: 0, channels: 0 },
    buckets: [
      { bucket: 'assets', objects: 246, bytes: 593_323_311 },
      { bucket: 'posts', objects: 162, bytes: 453_909_871 },
    ],
    daily: [
      { day: '2026-11-29', events: 1, photos: 1, videos: 0, uploadBytes: 3_000_000, peakConnections: null, peakRealtime: null },
      { day: '2026-11-30', events: 9, photos: 1, videos: 2, uploadBytes: 0, peakConnections: null, peakRealtime: null },
      { day: '2026-12-01', events: 0, photos: 0, videos: 0, uploadBytes: 0, peakConnections: 5, peakRealtime: 0 },
    ],
    peaks: { firstSampleAt: null, lastSampleAt: null, connections: null, realtime: null, liveEvents: null },
    hosts: {
      orgs: 8, newOrgs: 1, byPlan: { free: 8 }, withEvent: 8, paidOrgs: 0, paidOrgsInPeriod: 0,
      eventsByPlan: { free: 32 }, eventPlansPurchased: 1, activeSubscriptions: 0,
    },
    orders: { paidCount: 0, paidCountInPeriod: 0, byCurrency: {}, byCurrencyInPeriod: {}, byKind: {} },
    totals: { events: 58, liveEvents: 51, posts: 173, videos: 24 },
    ...over,
  };
}

function report(over: Partial<UsageReport> = {}): UsageReport {
  return {
    db: snapshot(),
    stripe: { status: 'not_configured', needs: ['STRIPE_SECRET_KEY'] },
    posthog: { status: 'not_configured', needs: ['POSTHOG_PERSONAL_API_KEY'] },
    netlify: { status: 'not_configured', needs: ['NETLIFY_API_TOKEN'] },
    ...over,
  };
}

const posthogOk = (peak: number) => ({
  status: 'ok' as const, project: '767934', sessionsNow: 0, peakSessions5m: peak, peakAt: null,
  eventsThisMonth: 21, visitorsInPeriod: 10, daily: [],
});

describe('thresholds', () => {
  it('splits at 60% and 80%, inclusive', () => {
    expect(severityFor(0.59)).toBe('calm');
    expect(severityFor(0.6)).toBe('warning');
    expect(severityFor(0.8)).toBe('critical');
    expect(severityFor(null)).toBe('unknown');
  });

  it('treats a zero or missing limit as unknown, and zero use as data', () => {
    expect(ratio(10, 0)).toBeNull();
    expect(ratio(null, 10)).toBeNull();
    expect(ratio(0, 10)).toBe(0);
    expect(severityFor(ratio(0, 10))).toBe('calm');
  });

  it('reports the worst signal', () => {
    expect(worstSeverity([{ severity: 'calm' }, { severity: 'unknown' }])).toBe('unknown');
    expect(worstSeverity([{ severity: 'warning' }, { severity: 'critical' }])).toBe('critical');
    expect(worstSeverity([])).toBe('calm');
  });
});

describe('realtime estimate', () => {
  it('is unknown until either source has a number', () => {
    expect(peakRealtimeEstimate(report())).toBeNull();
  });

  it('takes the larger of sampled channels and PostHog sessions', () => {
    const db = snapshot({ peaks: { ...snapshot().peaks, realtime: { value: 12, subscriptions: 30, at: 'x' } } });
    expect(peakRealtimeEstimate(report({ db }))).toBe(12);
    expect(peakRealtimeEstimate(report({ db, posthog: posthogOk(30) }))).toBe(30);
  });

  it('keeps a measured zero as zero, not unknown', () => {
    const db = snapshot({ peaks: { ...snapshot().peaks, realtime: { value: 0, subscriptions: 0, at: 'x' } } });
    expect(peakRealtimeEstimate(report({ db }))).toBe(0);
  });

  it('goes critical at 400 of the spend-capped 500', () => {
    const sig = capacitySignals(report({ posthog: posthogOk(400) })).find((s) => s.id === 'realtime');
    expect(sig?.severity).toBe('critical');
    expect(sig?.value).toBe('400 of 500');
  });
});

describe('capacity signals', () => {
  it('measures storage across every bucket against 100 GB', () => {
    expect(storageBytes(snapshot())).toBe(593_323_311 + 453_909_871);
    const sig = capacitySignals(report()).find((s) => s.id === 'storage');
    expect(sig?.severity).toBe('calm');
    expect(sig?.ratio).toBeCloseTo((593_323_311 + 453_909_871) / PLAN_LIMITS.supabase.storageBytes);
  });

  it('falls back to connections-now before any sample exists', () => {
    const sig = capacitySignals(report()).find((s) => s.id === 'db-connections');
    expect(sig?.value).toBe('5 of 60');
  });

  it('says which secret is missing instead of showing a zero', () => {
    const sigs = capacitySignals(report());
    expect(sigs.find((s) => s.id === 'netlify')?.value).toContain('NETLIFY_API_TOKEN');
    expect(sigs.find((s) => s.id === 'netlify')?.severity).toBe('unknown');
    expect(sigs.find((s) => s.id === 'posthog')?.value).toContain('POSTHOG_PERSONAL_API_KEY');
  });

  it('marks egress unknown with a link, since no API reports it', () => {
    const sig = capacitySignals(report()).find((s) => s.id === 'egress');
    expect(sig?.severity).toBe('unknown');
    expect(sig?.href).toContain('supabase.com/dashboard/org');
  });

  it('measures Netlify bandwidth against what Netlify says is included', () => {
    const sig = capacitySignals(report({
      netlify: {
        status: 'ok', account: 'x', usedBytes: 700 * GB, includedBytes: 1000 * GB, additionalBytes: 0,
        periodStart: null, periodEnd: null, updatedAt: null,
      },
    })).find((s) => s.id === 'netlify');
    expect(sig?.severity).toBe('warning');
  });
});

describe('deadlines', () => {
  it('asks to act before Dec 24 while the cap is 500', () => {
    const [a] = deadlineActions(new Date('2026-12-01T02:00:00Z'));
    expect(a.id).toBe('nye');
    expect(a.severity).toBe('warning');
    expect(a.daysLeft).toBe(23);
    expect(a.title).toContain('Dec 24');
  });

  it('turns critical inside the last week', () => {
    expect(deadlineActions(new Date('2026-12-18T12:00:00Z'))[0].severity).toBe('critical');
  });

  it('keeps nagging after the act-by date until the night itself', () => {
    const [a] = deadlineActions(new Date('2026-12-27T12:00:00Z'));
    expect(a.severity).toBe('critical');
    expect(a.title).toContain('now');
  });

  it('disappears once the night has passed, or once the cap is raised', () => {
    expect(deadlineActions(new Date('2027-01-02T12:00:00Z'))).toEqual([]);
    expect(deadlineActions(new Date('2026-12-01T00:00:00Z'), 10_000)).toEqual([]);
  });
});

describe('growth and money', () => {
  it('projects a month of uploads from the period average', () => {
    expect(monthlyUploadBytes(snapshot())).toBe((3_000_000 / 3) * 30);
    expect(monthlyUploadBytes(snapshot({ daily: [] }))).toBe(0);
  });

  it('measures conversion over hosts who made an event', () => {
    expect(paidConversion(snapshot().hosts)).toBe(0);
    expect(paidConversion({ ...snapshot().hosts, withEvent: 0 })).toBeNull();
    expect(paidConversion({ ...snapshot().hosts, paidOrgs: 2, withEvent: 8 })).toBe(0.25);
  });

  it('counts every non-free plan as paid', () => {
    expect(paidPlanHosts({ free: 8, plus: 2, pro: 1 })).toBe(3);
    expect(paidPlanHosts({ free: 8 })).toBe(0);
  });

  it('estimates a busy night from parties and guests', () => {
    expect(nightEstimate(20, 30)).toBe(620);
    expect(nightEstimate(0, 30)).toBe(0);
    expect(nightEstimate(10, 40, 2)).toBe(420);
  });
});

describe('formatting', () => {
  it('formats bytes in plan units', () => {
    expect(formatStorage(453_909_871)).toBe('433 MB');
    expect(formatStorage(8 * GB)).toBe('8.00 GB');
    expect(formatStorage(100 * GB)).toBe('100.0 GB');
    expect(formatStorage(null)).toBe('—');
  });

  it('never rounds a small use down to 0%', () => {
    expect(formatPercent(0.004)).toBe('<1%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.62)).toBe('62%');
    expect(formatPercent(null)).toBe('—');
  });
});
