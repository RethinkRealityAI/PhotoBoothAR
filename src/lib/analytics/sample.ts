/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Made-up numbers for /analytics-preview, so the design can be reviewed from a
 * link without signing in and without showing anybody's real figures. The
 * page says "Sample numbers" for as long as this is the source. The same query
 * always gets the same answer.
 */
import type { UsageReport } from '../capacity';
import type { AgentAnswer, EventRow, Source, Turn } from './client';
import { dayKey, dayStart, DIMS, FAULTS, METRICS, shiftDay, type ChartSpec, type Dim, type MetricId, type Pin, type Query, type QueryResult, type Row, type View } from './catalog';

/** 0..1, the same for the same words. */
function chance(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const EVENTS: EventRow[] = [
  { slug: 'sample-harbour-lights', name: 'Harbour Lights Gala', status: 'live', at: '' },
  { slug: 'sample-ada-and-femi', name: 'Ada & Femi', status: 'live', at: '' },
  { slug: 'sample-winter-ball', name: 'Northside Winter Ball', status: 'live', at: '' },
  { slug: 'sample-studio-party', name: 'Studio Nine Holiday Party', status: 'ended', at: '' },
  { slug: 'sample-lola-40', name: 'Lola’s 40th', status: 'ended', at: '' },
];

const PARTS: Partial<Record<Dim, Record<string, number>>> = {
  media: { photo: 0.78, clip: 0.22 },
  event: { 'sample-harbour-lights': 0.44, 'sample-ada-and-femi': 0.27, 'sample-winter-ball': 0.15, 'sample-studio-party': 0.09, 'sample-lola-40': 0.05 },
  look: { 'Golden Hour Arch': 0.27, 'No Look': 0.2, 'Harbour Skyline': 0.17, 'Velvet Mask': 0.13, 'Snowfall': 0.1, 'Star Specs': 0.07, 'Confetti Pop': 0.06 },
  feature: { image: 0.34, photo_check: 0.29, copilot: 0.16, event_copy: 0.08, find_place: 0.07, event_designer: 0.06 },
  model: { 'gemini-3.5-flash-lite': 0.55, 'gemini-2.5-flash-image': 0.34, 'gemini-3.6-flash': 0.11 },
  provider: { google: 0.96, meshy: 0.04 },
  code: { camera_error: 0.5, track_muted: 0.3, frozen: 0.2 },
  browser: { 'Mobile Safari': 0.52, Chrome: 0.29, 'Samsung Internet': 0.14, Edge: 0.05 },
  os: { iOS: 0.54, Android: 0.36, Windows: 0.06, 'Mac OS X': 0.04 },
  country: { Canada: 0.46, Nigeria: 0.22, 'United States': 0.18, Jamaica: 0.09, 'United Kingdom': 0.05 },
  surface: { booth: 0.7, wall: 0.2, host: 0.1 },
  kind: { wedding: 0.4, birthday: 0.35, corporate: 0.25 },
  plan: { free: 0.7, event_pass: 0.3 },
};
const AI_ERRORS = { gemini_timeout: 0.6, gemini_bad_json: 0.4 };
const COST_PARTS = { image: 0.81, photo_check: 0.08, copilot: 0.07, event_designer: 0.02, find_place: 0.015, event_copy: 0.005 };

/** Roughly how much of a metric a busy day brings. */
const DAILY: Partial<Record<MetricId, number>> = {
  posts: 26, photos: 20, clips: 6, posters: 9, active_events: 1.6, hidden_posts: 0.4, waiting_posts: 0.2, ai_calls: 19, ai_cost: 0.31, ai_unpriced: 0.6,
  ai_errors: 0.5, ai_tokens: 21000, app_errors: 1.8, error_sessions: 0.9, recoveries: 2.2, events_created: 0.8, hosts_joined: 0.4, album_emails: 1.9, map_pins: 3.1,
  cards: 0.3, visitors: 31, booth_visits: 17, shots: 41, kept: 12, send_failed: 0.3, camera_trouble: 0.8, tracker_failed: 0.5,
};
const STEADY: Partial<Record<MetricId, number>> = { clip_seconds: 7.4, ai_error_rate: 2.6, ai_p50: 1150, ai_p95: 6300 };

const HOURS = [2, 1, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 6, 6, 7, 9, 13, 19, 27, 33, 31, 20, 9];

function dayWeight(day: string): number {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const party = weekday === 6 ? 2.7 : weekday === 5 ? 1.7 : weekday === 0 ? 1.1 : 0.45;
  return party * (0.55 + chance(`d${day}`) * 0.9);
}

function answer(q: Query, tz: string): QueryResult {
  const m = METRICS[q.metric];
  if (q.metric === 'guest_funnel') {
    const n = Math.max(1, Math.round((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000));
    const first = Math.round(17 * Math.min(n, 60) * (q.event ? 0.4 : 1));
    return { rows: [['opened', 1], ['camera', 0.86], ['shot', 0.68], ['send', 0.55], ['sent', 0.54]].map(([k, f]) => ({ k: String(k), s: null, v: Math.round(first * Number(f)) })) };
  }
  const days: string[] = [];
  for (let d = dayKey(new Date(q.from), tz); dayStart(d, tz).getTime() < Date.parse(q.to) && days.length < 800; d = shiftDay(d, 1)) days.push(d);
  const share = q.event ? PARTS.event?.[q.event] ?? 0.1 : 1;
  const steady = STEADY[q.metric];
  const onDay = (d: string) => (DAILY[q.metric] ?? 1) * dayWeight(d) * share * (0.7 + chance(`${q.metric}${d}`) * 0.6);
  const round = (v: number) => (m.unit === 'count' ? Math.round(v) : Math.round(v * 1000) / 1000);
  const partsOf = (dim: Dim): Record<string, number> => (dim === 'code' && q.metric.startsWith('ai') ? AI_ERRORS
    : dim === 'feature' && q.metric === 'ai_cost' ? COST_PARTS : PARTS[dim] ?? { all: 1 });

  if (steady !== undefined) {
    const at = (seed: string) => round(steady * (0.75 + chance(`${q.metric}${seed}`) * 0.5));
    if (q.dim === 'total') return { rows: [{ k: 'all', s: null, v: at(q.from.slice(0, 10)) }] };
    if (q.dim === 'day') return { rows: days.map((d) => ({ k: d, s: null, v: at(d) })) };
    return { rows: Object.keys(partsOf(q.dim)).map((k) => ({ k, s: null, v: q.metric === 'ai_p50' && k === 'image' ? 7200 : at(k) })).sort((a, b) => b.v - a.v) };
  }
  if (q.dim === 'day') {
    const split: Record<string, number> = q.split ? partsOf(q.split) : { '': 1 };
    const rows: Row[] = days.flatMap((d) => Object.entries(split).map(([s, f]) => ({
      k: d, s: s === '' ? null : s, v: round(onDay(d) * f * (s === '' ? 1 : 0.6 + chance(`${s}${d}`) * 0.8)),
    })));
    return { rows: rows.filter((r) => r.v !== 0) };
  }
  const total = days.reduce((sum, d) => sum + onDay(d), 0);
  if (q.dim === 'total') return { rows: [{ k: 'all', s: null, v: round(total) }] };
  if (q.dim === 'hour') return { rows: HOURS.map((h, i) => ({ k: String(i).padStart(2, '0'), s: null, v: round((total * h) / 204) })) };
  if (q.dim === 'weekhour') {
    return { rows: [0.4, 0.4, 0.5, 0.6, 1.5, 2.6, 1].flatMap((w, day) => HOURS.map((h, i) => ({
      k: `${day + 1}-${String(i).padStart(2, '0')}`, s: null, v: Math.round((total * h * w * (0.5 + chance(`${day}${i}`))) / 1428),
    }))) };
  }
  const f = q.filter;
  return { rows: Object.entries(partsOf(q.dim)).filter(([k]) => !f || f.dim !== q.dim || f.value === k)
    .map(([k, p]) => ({ k, s: null, v: round(total * p) })).filter((r) => r.v > 0).sort((a, b) => b.v - a.v) };
}

const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

const TOPICS: { ask: RegExp; metric: MetricId; dim: Dim }[] = [
  { ask: /camera/, metric: 'camera_trouble', dim: 'day' },
  { ask: /browser/, metric: 'error_sessions', dim: 'browser' },
  { ask: /broke|error|trouble|wrong/, metric: 'error_sessions', dim: 'code' },
  { ask: /visitors|country/, metric: 'visitors', dim: 'country' },
  { ask: /kind of event|type of event/, metric: 'events_created', dim: 'kind' },
  { ask: /host/, metric: 'hosts_joined', dim: 'day' },
  { ask: /\blooks?\b/, metric: 'posts', dim: 'look' },
  { ask: /event/, metric: 'posts', dim: 'event' },
];

/** A handful of scripted answers: enough to show what the agent does. */
function reply(turns: Turn[], view: View, tz: string): AgentAnswer {
  const asked = turns[turns.length - 1].text.toLowerCase();
  const span = { from: dayStart(shiftDay(dayKey(new Date(), tz), -6), tz).toISOString(), to: new Date().toISOString() };
  const total = (metric: MetricId) => { const r = answer({ id: 'x', metric, dim: 'total', ...span }, tz); return 'rows' in r ? r.rows[0].v ?? 0 : 0; };
  const chart = (title: string, metric: MetricId, dim: Dim, split?: Dim): AgentAnswer['charts'][number] =>
    ({ spec: { title, metric, dim, days: 30, form: dim === 'day' ? 'bars' : dim === 'weekhour' ? 'heatmap' : 'bars', ...(split ? { split } : {}) } satisfies ChartSpec, pin: /pin|keep|save/.test(asked) });
  if (/cost|spend|expens|\bai\b/.test(asked)) {
    return {
      answer: `AI cost about **$${total('ai_cost').toFixed(2)}** in the last 7 days.\n- Frame pictures are most of it, at roughly 4¢ each.\n- The photo check runs often but costs almost nothing.`,
      charts: [chart('AI cost by feature', 'ai_cost', 'day', 'feature')], change: { section: 'ai', days: 7 }, lookups: ['AI cost by AI feature · 7 days', 'AI calls by AI feature · 7 days'],
    };
  }
  if (/drop|leave|lose|journey|stop/.test(asked)) {
    return {
      answer: 'Most guests are lost **between the camera and the first photo**: about 1 in 5 visits stop there.\n- Sending works. Nearly everyone who presses send ends up posted.\n- Camera permission is the likeliest cause, so check the first screen on iPhone.',
      charts: [], change: { section: 'posting' }, lookups: ['Guest journey · 30 days', 'Camera trouble by error · 30 days'],
    };
  }
  if (/when|\btime|hour/.test(asked)) {
    return { answer: 'Saturday between **7 and 10 pm** is the busiest time by far. Friday evening is second.', charts: [chart('When guests post', 'posts', 'weekhour')], change: {}, lookups: ['Photos and clips posted by weekday and hour · 30 days'] };
  }
  const topic = TOPICS.find((t) => t.ask.test(asked));
  if (topic) {
    const month = { from: dayStart(shiftDay(dayKey(new Date(), tz), -29), tz).toISOString(), to: span.to };
    const r = answer({ id: 'x', metric: topic.metric, dim: topic.dim === 'day' ? 'total' : topic.dim, ...month }, tz);
    const [first, second] = 'rows' in r ? r.rows : [];
    const name = (k: string) => (topic.dim === 'code' ? FAULTS[k] : topic.dim === 'event' ? EVENTS.find((e) => e.slug === k)?.name : undefined) ?? k;
    return {
      answer: topic.dim === 'day' ? `${METRICS[topic.metric].label}: **${first.v}** in the last 30 days.` : `**${name(first.k)}** comes first with ${first.v}, then ${name(second.k)} with ${second.v}.`,
      charts: [chart(`${METRICS[topic.metric].label} ${DIMS[topic.dim]}`, topic.metric, topic.dim)], change: {},
      lookups: [`${METRICS[topic.metric].label} ${DIMS[topic.dim]} · 30 days`],
    };
  }
  return {
    answer: `Guests posted **${total('posts')}** photos and clips in the last 7 days, most of them at Harbour Lights Gala.\n- This preview answers a few sample questions. The real page reads your live numbers.`,
    charts: [chart('Photos and clips by event', 'posts', 'event')], change: view.days === 7 ? {} : { days: 7 }, lookups: ['Photos and clips posted by event · 7 days'],
  };
}

function usage(days: number): UsageReport {
  const now = new Date();
  const GB = 1024 ** 3;
  return {
    db: {
      generatedAt: now.toISOString(), days,
      db: { bytes: 0.06 * GB, connectionsNow: 9, maxConnections: 60 },
      realtimeNow: { subscriptions: 24, channels: 11 },
      buckets: [{ bucket: 'posts', objects: 912, bytes: 1.4 * GB }, { bucket: 'assets', objects: 418, bytes: 0.7 * GB }],
      daily: Array.from({ length: days }, (_, i) => {
        const day = shiftDay(now.toISOString().slice(0, 10), i + 1 - days);
        const n = Math.round(20 * dayWeight(day));
        return { day, events: Math.round(chance(day) * 2), photos: n, videos: Math.round(n / 4), uploadBytes: n * 1.6e6, peakConnections: 9 + Math.round(chance(`c${day}`) * 14), peakRealtime: Math.round(n * 0.6) };
      }),
      peaks: { firstSampleAt: now.toISOString(), lastSampleAt: now.toISOString(), connections: { value: 23, at: now.toISOString() }, realtime: { value: 41, at: now.toISOString(), subscriptions: 96 }, liveEvents: { value: 6, at: now.toISOString() } },
      hosts: { orgs: 42, newOrgs: 9, byPlan: { free: 33, pro: 9 }, withEvent: 28, paidOrgs: 6, paidOrgsInPeriod: 3, eventsByPlan: { free: 51 }, eventPlansPurchased: 7, activeSubscriptions: 9 },
      orders: { paidCount: 16, paidCountInPeriod: 5, byCurrency: { usd: 38400 }, byCurrencyInPeriod: { usd: 11900 }, byKind: {} },
      totals: { events: 71, liveEvents: 6, posts: 1984, videos: 402 },
    },
    stripe: { status: 'not_configured', needs: ['STRIPE_SECRET_KEY'] },
    posthog: { status: 'not_configured', needs: ['POSTHOG_PERSONAL_API_KEY'] },
    netlify: { status: 'not_configured', needs: ['NETLIFY_API_TOKEN'] },
  };
}

export function sampleSource(): Source {
  let pins: Pin[] = [
    { id: 'sample-1', spec: { title: 'When guests post', metric: 'posts', dim: 'weekhour', days: 30, form: 'heatmap' } },
    { id: 'sample-2', spec: { title: 'AI cost by feature', metric: 'ai_cost', dim: 'day', split: 'feature', days: 30, form: 'bars' } },
    { id: 'sample-3', spec: { title: 'New hosts', metric: 'hosts_joined', dim: 'day', days: 90, form: 'bars' } },
  ];
  let next = 4;
  const ok = <T,>(data: T) => ({ data, error: null });
  const keep = (spec: ChartSpec): Pin => { const pin = { id: `sample-${next}`, spec }; next += 1; pins = [...pins, pin]; return pin; };
  return {
    start: async () => { await wait(150); return ok({ events: EVENTS, pins, sources: { posthog: true, ai: true } }); },
    query: async (queries, tz) => { await wait(250); return ok(Object.fromEntries(queries.map((q) => [q.id, answer(q, tz)]))); },
    ask: async (turns, view, tz, signal) => {
      await wait(1400);
      if (signal.aborted) return { data: null, error: 'network' };
      const a = reply(turns, view, tz);
      for (const c of a.charts) if (c.pin) keep(c.spec);
      return ok(a);
    },
    pin: async (spec) => ok({ pin: keep(spec) }),
    unpin: async (id) => { pins = pins.filter((p) => p.id !== id); return ok({ ok: true as const }); },
    usage: async (days) => { await wait(200); return ok(usage(days)); },
  };
}
