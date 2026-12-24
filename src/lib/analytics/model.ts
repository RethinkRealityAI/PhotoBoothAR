/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /admin/analytics, the thinking half: how a number is written, what a rise
 * or fall means, turning rows into a chart's columns, and the sentence on top
 * of the page. Pure, so vitest runs it.
 */
import {
  cleanDays, DIMS, FAULTS, FEATURES, FUNNEL_STEPS, isAdditive, isMetric, isSection, METRICS, SECTIONS, shiftDay, SLUG_RE, spanFor, allows,
  type ChartSpec, type Dim, type MetricId, type Query, type QueryResult, type Row, type Unit, type View,
} from './catalog';

// ── Numbers in words ─────────────────────────────────────────────────────

const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function formatValue(v: number | null | undefined, unit: Unit, short = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '–';
  switch (unit) {
    case 'usd':
      if (v === 0) return '$0';
      if (v < 0.01) return 'under 1¢';
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);
    case 'percent': return `${v >= 10 || Number.isInteger(v) ? Math.round(v) : v.toFixed(1)}%`;
    case 'ms': return v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(v < 10_000 ? 1 : 0)} s`;
    case 'seconds': return `${v < 10 ? v.toFixed(1) : Math.round(v)} s`;
    default: return (short && Math.abs(v) >= 10_000 ? compact : int).format(v);
  }
}

export interface Change {
  /** 'up' | 'down' | 'same', or 'new' when there was nothing before. */
  way: 'up' | 'down' | 'same' | 'new';
  /** Good news, bad news, or neither. */
  tone: 'good' | 'bad' | 'plain';
  /** "40%", "3×", "1.2 points"; empty for same / new. */
  size: string;
}

/** How a number moved. Null when either side was not measured. */
export function changeOf(now: number | null, before: number | null, metric: MetricId): Change | null {
  if (now === null || before === null) return null;
  if (now === before) return { way: 'same', tone: 'plain', size: '' };
  const way = now > before ? 'up' : 'down';
  const good = METRICS[metric].good;
  const tone = good === null ? 'plain' : good === way ? 'good' : 'bad';
  if (METRICS[metric].unit === 'percent') {
    const points = Math.abs(now - before);
    return { way, tone, size: `${points < 10 ? points.toFixed(1) : Math.round(points)} points` };
  }
  if (before === 0) return { way: 'new', tone, size: '' };
  const ratio = now / before;
  return { way, tone, size: ratio >= 3 ? `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1).replace(/\.0$/, '')}×` : `${Math.max(1, Math.round(Math.abs(ratio - 1) * 100))}%` };
}

export function periodLabel(days: number): string {
  if (days === 1) return 'today';
  if (days === 365) return 'the last year';
  return `the last ${days} days`;
}
export const beforeLabel = (days: number): string => (days === 1 ? 'yesterday by now' : days === 365 ? 'the year before' : `the ${days} days before`);

// ── Names ────────────────────────────────────────────────────────────────

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const weekdayName = (iso: number): string => WEEKDAYS[iso - 1] ?? '';
export const hourName = (h: number): string => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;

/** YYYY-MM-DD → "Dec 24". Read as a calendar day, never as an instant. */
export function dayName(key: string, withYear = false): string {
  const at = new Date(`${key}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return key;
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) }).format(at);
}

const sentence = (s: string) => { const t = s.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

const CODES: Record<string, string> = {
  gemini_bad_json: 'The answer could not be read',
  gemini_http_401: 'The key was refused (401)',
  gemini_http_404: 'The model no longer exists (404)',
  gemini_http_429: 'Too many calls at once (429)',
  gemini_timeout: 'It took too long to answer',
};

/** A row's key as a person would say it. */
export function keyName(dim: Dim, key: string, events: ReadonlyMap<string, string>): string {
  switch (dim) {
    case 'event': return events.get(key) ?? key;
    case 'feature': return FEATURES[key] ?? sentence(key);
    case 'media': return key === 'clip' ? 'Clips' : 'Photos';
    case 'day': return dayName(key);
    case 'hour': return hourName(Number(key));
    case 'step': return FUNNEL_STEPS.find((s) => s.id === key)?.label ?? key;
    case 'code': return CODES[key] ?? FAULTS[key] ?? key;
    case 'provider': return key === 'google' ? 'Google' : key === 'meshy' ? 'Meshy' : sentence(key);
    case 'kind': case 'status': case 'plan': case 'surface': case 'template': return sentence(key);
    default: return key;
  }
}

// ── Asking ───────────────────────────────────────────────────────────────

export interface Ask { metric: MetricId; dim: Dim; split?: Dim; days?: number; before?: boolean; limit?: number }

/** One ask with the page's filters put on, or null when the event filter
 *  makes it meaningless (a new host belongs to no event). */
export function queryFor(id: string, a: Ask, view: Pick<View, 'days' | 'event' | 'tests'>, now: Date, tz: string): Query | null {
  if (view.event !== null && !allows(a.metric, 'event') && a.metric !== 'guest_funnel') return null;
  const span = spanFor(a.days ?? view.days, now, tz);
  return {
    id, metric: a.metric, dim: a.dim, ...(a.before ? span.before : span.now),
    ...(a.split ? { split: a.split } : {}),
    ...(view.event !== null ? { event: view.event } : {}),
    ...(view.tests ? { tests: true } : {}),
    limit: a.limit ?? (a.dim === 'day' ? 2000 : 200),
  };
}

export const rowsOf = (r: QueryResult | undefined): Row[] | null => (r !== undefined && 'rows' in r ? r.rows : null);

/** The single number of a 'total' answer. Nothing counted is zero; nothing to average is null. */
export function totalOf(r: QueryResult | undefined, metric: MetricId): number | null {
  const rows = rowsOf(r);
  if (rows === null) return null;
  if (rows.length === 0 || rows[0].v === null) {
    // a sum of unknown prices is unknown, not free
    return METRICS[metric].unit === 'count' || (METRICS[metric].unit === 'usd' && rows.length === 0) ? 0 : null;
  }
  return rows[0].v;
}

// ── Columns over time ────────────────────────────────────────────────────

export const MAX_SERIES = 5;
export const OTHER = '__other';

export interface TimeSeries {
  /** One per column: its key and how the axis and tooltip say it. */
  slots: { key: string; label: string; long: string }[];
  series: { key: string; values: (number | null)[] }[];
  /** What one column covers. */
  step: 'hour' | 'day' | 'week';
}

/**
 * Rows by day (or hour, for a single day) → full columns with no gaps. A day
 * without a row had none, so it is zero for things that count and unknown for
 * averages. Long spans of countable things fold into weeks.
 * Series keep a fixed order (biggest first); past MAX_SERIES they fold into one.
 */
export function timeSeries(rows: Row[], metric: MetricId, days: number, now: Date, tz: string): TimeSeries {
  const unit = METRICS[metric].unit;
  const empty = unit === 'count' || unit === 'usd' ? 0 : null;
  const hourly = days === 1;
  const keys = hourly ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')) : spanFor(days, now, tz).days;
  const weekly = !hourly && days > 92 && isAdditive(metric);
  const slotOf = new Map<string, number>();
  const slots: TimeSeries['slots'] = [];
  if (weekly) {
    // counted back from today, so the newest column is always a whole week
    const weeks = Math.ceil(keys.length / 7);
    keys.forEach((k, i) => slotOf.set(k, weeks - 1 - Math.floor((keys.length - 1 - i) / 7)));
    for (let w = 0; w < weeks; w += 1) {
      const end = keys[keys.length - 1 - (weeks - 1 - w) * 7];
      const start = w === 0 ? keys[0] : shiftDay(end, -6);
      slots.push({ key: start, label: dayName(start), long: `${dayName(start)} to ${dayName(end)}` });
    }
  } else {
    keys.forEach((k, i) => {
      slotOf.set(k, i);
      slots.push(hourly
        ? { key: k, label: hourName(Number(k)), long: `${hourName(Number(k))} to ${hourName((Number(k) + 1) % 24)}` }
        : { key: k, label: dayName(k), long: new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${k}T00:00:00Z`)) });
    });
  }

  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.s ?? '', (totals.get(r.s ?? '') ?? 0) + (r.v ?? 0));
  const order = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  if (order.length === 0) order.push('');
  // only things that add up can be folded into "everything else"
  const kept = order.length > MAX_SERIES + 1 ? order.slice(0, MAX_SERIES) : order;
  const folds = order.length > kept.length && isAdditive(metric);
  const names = folds ? [...kept, OTHER] : kept;
  const series = names.map((key) => ({ key, values: slots.map(() => empty as number | null) }));
  for (const r of rows) {
    const slot = slotOf.get(r.k);
    const at = kept.indexOf(r.s ?? '');
    const target = at >= 0 ? series[at] : folds ? series[series.length - 1] : undefined;
    if (slot === undefined || target === undefined || r.v === null) continue;
    target.values[slot] = (target.values[slot] ?? 0) + r.v;
  }
  return { slots, series, step: hourly ? 'hour' : weekly ? 'week' : 'day' };
}

/** Round axis values from 0 up to at least `max`: 1, 2, 2.5 or 5 times a power of ten. */
export function niceTicks(max: number, whole: boolean, want = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / want;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough && (!whole || Number.isInteger(s))) ?? Math.max(1, 10 * power);
  const safe = whole ? Math.max(1, Math.round(step)) : step;
  const count = Math.ceil(max / safe - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => Number((i * safe).toPrecision(12)));
}

/** Weekday × hour cells, Monday first. */
export function weekGrid(rows: Row[]): { cells: number[][]; max: number; peak: { day: number; hour: number; v: number } | null } {
  const cells = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  let peak: { day: number; hour: number; v: number } | null = null;
  for (const r of rows) {
    const hit = /^([1-7])-(\d{2})$/.exec(r.k);
    if (!hit || r.v === null) continue;
    const day = Number(hit[1]);
    const hour = Number(hit[2]);
    if (hour > 23) continue;
    cells[day - 1][hour] += r.v;
    if (peak === null || cells[day - 1][hour] > peak.v) peak = { day, hour, v: cells[day - 1][hour] };
  }
  return { cells, max: peak?.v ?? 0, peak };
}

export interface FunnelStep { id: string; label: string; v: number; ofFirst: number; lost: number }
export function funnelSteps(rows: Row[]): { steps: FunnelStep[]; worst: string | null } {
  const at = new Map(rows.map((r) => [r.k, r.v ?? 0]));
  const first = at.get(FUNNEL_STEPS[0].id) ?? 0;
  let previous = first;
  const steps = FUNNEL_STEPS.map((s) => {
    const v = at.get(s.id) ?? 0;
    const step = { id: s.id, label: s.label, v, ofFirst: first > 0 ? v / first : 0, lost: Math.max(0, previous - v) };
    previous = v;
    return step;
  });
  const worst = steps.slice(1).reduce<FunnelStep | null>((w, s) => (s.lost > (w?.lost ?? 0) ? s : w), null);
  return { steps, worst: worst?.id ?? null };
}

// ── The sentence on top ──────────────────────────────────────────────────

export interface PulseFacts {
  days: number;
  posts: number | null;
  before: number | null;
  posters: number | null;
  /** The event with the most posts, unless the page is already on one event. */
  top: { name: string; v: number } | null;
  eventName: string | null;
}

/** What happened, said the way a colleague would. */
export function pulseSentence(f: PulseFacts): { lead: string; rest: string } {
  const when = periodLabel(f.days);
  const where = f.eventName !== null ? ` at ${f.eventName}` : '';
  if (f.posts === null) return { lead: 'The numbers did not load.', rest: 'Refresh to try again.' };
  if (f.posts === 0) {
    return {
      lead: `Nothing posted${where} ${f.days === 1 ? 'yet today' : `in ${when}`}.`,
      rest: f.before !== null && f.before > 0 ? `There were ${int.format(f.before)} in ${beforeLabel(f.days)}.` : 'Pick a longer period to see earlier events.',
    };
  }
  const n = `${int.format(f.posts)} ${f.posts === 1 ? 'photo or clip' : 'photos and clips'}`;
  const lead = `${n}${where} ${f.days === 1 ? 'today' : `in ${when}`}.`;
  const parts: string[] = [];
  if (f.before !== null) {
    parts.push(f.before === 0 ? `There were none in ${beforeLabel(f.days)}.`
      : f.posts === f.before ? `The same as ${beforeLabel(f.days)}.`
        : `${f.posts > f.before ? 'Up' : 'Down'} from ${int.format(f.before)} ${f.days === 1 ? beforeLabel(1) : `in ${beforeLabel(f.days)}`}.`);
  }
  if (f.top !== null && f.top.v > 0) {
    const share = f.top.v / f.posts;
    parts.push(share >= 0.995 ? `All of them came from ${f.top.name}.`
      : share >= 0.5 ? `Most came from ${f.top.name}.` : `${f.top.name} led with ${int.format(f.top.v)}.`);
  } else if (f.posters !== null && f.posters > 0) {
    parts.push(`They came from ${int.format(f.posters)} ${f.posters === 1 ? 'phone' : 'phones'}.`);
  }
  return { lead, rest: parts.join(' ') };
}

// ── The page's address ───────────────────────────────────────────────────

export const DEFAULT_VIEW: View = { section: 'pulse', days: 30, event: null, tests: false, metric: 'posts' };

export function readViewParams(section: string | undefined, params: URLSearchParams): View {
  const event = params.get('event');
  const metric = params.get('metric');
  return {
    section: isSection(section) ? section : DEFAULT_VIEW.section,
    days: cleanDays(params.get('days') ?? undefined, DEFAULT_VIEW.days),
    event: event !== null && SLUG_RE.test(event) ? event : null,
    tests: params.get('tests') === '1',
    metric: isMetric(metric) && allows(metric, 'day') ? metric : DEFAULT_VIEW.metric,
  };
}

/** The address of a view: only what differs from the default is written. */
export function viewPath(base: string, v: View): string {
  const p = new URLSearchParams();
  if (v.days !== DEFAULT_VIEW.days) p.set('days', String(v.days));
  if (v.event !== null) p.set('event', v.event);
  if (v.tests) p.set('tests', '1');
  if (v.metric !== DEFAULT_VIEW.metric) p.set('metric', v.metric);
  const q = p.toString();
  return `${base}${v.section === 'pulse' ? '' : `/${v.section}`}${q === '' ? '' : `?${q}`}`;
}

/** "Posting, last 7 days, The Gala": what the agent just switched to. */
export function describeChange(change: Partial<View>, events: ReadonlyMap<string, string>): string {
  const parts: string[] = [];
  if (change.section !== undefined) parts.push(SECTIONS[change.section]);
  if (change.metric !== undefined) parts.push(METRICS[change.metric].label);
  if (change.days !== undefined) parts.push(change.days === 1 ? 'today' : change.days === 365 ? 'last year' : `last ${change.days} days`);
  if (change.event !== undefined) parts.push(change.event === null ? 'all events' : events.get(change.event) ?? change.event);
  if (change.tests !== undefined) parts.push(change.tests ? 'test events shown' : 'test events hidden');
  return parts.join(', ');
}

/** The spec a chart on the page would be pinned as. */
export function specOf(a: Ask, title: string, view: Pick<View, 'days' | 'event' | 'tests'>, form: ChartSpec['form']): ChartSpec {
  return {
    title, metric: a.metric, dim: a.dim, days: a.days ?? view.days, form,
    ...(a.split ? { split: a.split } : {}),
    ...(view.event !== null ? { event: view.event } : {}),
    ...(view.tests ? { tests: true } : {}),
  };
}

/** "Last 30 days, The Gala" under a kept chart, which has its own filters. */
export function specScope(s: ChartSpec, events: ReadonlyMap<string, string>): string {
  const when = s.days === 1 ? 'Today' : s.days === 365 ? 'Last year' : `Last ${s.days} days`;
  return [when, s.event ? events.get(s.event) ?? s.event : 'all events', s.tests ? 'with test events' : ''].filter(Boolean).join(', ');
}

export const cutLabel = (dim: Dim): string => DIMS[dim];
