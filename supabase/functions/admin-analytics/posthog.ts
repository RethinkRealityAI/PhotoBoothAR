/**
 * admin-analytics, the PostHog half: a checked Query → HogQL. Pure. Every
 * value travels as a {placeholder}; only fragments written here reach the text.
 */
import { FUNNEL_SINCE, FUNNEL_STEPS, type Dim, type MetricId, type Query, type Row } from './catalog.ts';

const MEDIA = "if(properties.media in ('video', 'clip'), 'clip', 'photo')";

const DIM_SQL: Partial<Record<Dim, string>> = {
  total: "'all'",
  day: "formatDateTime(toTimeZone(timestamp, {tz}), '%Y-%m-%d')",
  hour: "formatDateTime(toTimeZone(timestamp, {tz}), '%H')",
  weekhour: "concat(toString(toDayOfWeek(toTimeZone(timestamp, {tz}))), '-', formatDateTime(toTimeZone(timestamp, {tz}), '%H'))",
  event: 'properties.event_slug',
  browser: 'properties.$browser',
  os: 'properties.$os',
  country: 'properties.$geoip_country_name',
  media: MEDIA,
  code: "coalesce(nullIf(toString(properties.code), ''), nullIf(toString(properties.reason), ''), nullIf(toString(properties.kind), ''), event)",
};

const METRIC_SQL: Partial<Record<MetricId, { events: string[]; agg: string }>> = {
  visitors: { events: ['$pageview'], agg: 'count(distinct person_id)' },
  booth_visits: { events: ['booth_opened'], agg: 'count(distinct properties.$session_id)' },
  shots: { events: ['photo_captured'], agg: 'count()' },
  kept: { events: ['capture_shared'], agg: 'count()' },
  send_failed: { events: ['post_send_failed'], agg: 'count()' },
  camera_trouble: { events: ['camera_error', 'camera_stuck', 'camera_flapping'], agg: 'count()' },
  tracker_failed: { events: ['tracker_failed'], agg: 'count()' },
};

/** The same names migration 069's analytics.is_test_event calls rehearsals. */
export const TEST_EVENT_RE = '(^|-)(test|tester|retest|probe|e2e|demo)(-|$)|^(zz-|beta-|pricing-|test|dapstesting|library-workshop-|cap-test)';

export interface HogQL { query: string; values: Record<string, unknown> }

export function buildHogQL(q: Query, tz: string): HogQL {
  const values: Record<string, unknown> = { tz, from: q.from, to: q.to };
  const where = [
    // previews and localhost send events too; only the live site counts
    "properties.$host in ('beamwall.app', 'www.beamwall.app')",
    'timestamp >= parseDateTimeBestEffort({from})',
    'timestamp < parseDateTimeBestEffort({to})',
  ];
  if (q.event) { where.push('properties.event_slug = {event}'); values.event = q.event; }
  else if (!q.tests) { where.push("not match(coalesce(toString(properties.event_slug), ''), {tests})"); values.tests = TEST_EVENT_RE; }

  if (q.metric === 'guest_funnel') {
    // the later steps did not exist before this day: counting earlier visits
    // would show everybody dropping out
    if (Date.parse(q.from) < Date.parse(FUNNEL_SINCE)) values.from = new Date(FUNNEL_SINCE).toISOString();
    const cols = FUNNEL_STEPS.map((s) => `max(event = '${s.event}') as ${s.id}`).join(', ');
    // a step counts only when every step before it happened in the same visit
    const reached = FUNNEL_STEPS.map((_, i) => `countIf(${FUNNEL_STEPS.slice(0, i + 1).map((s) => `${s.id} = 1`).join(' and ')})`);
    values.steps = FUNNEL_STEPS.map((s) => s.event);
    return {
      query: `select ${reached.join(', ')} from (select properties.$session_id as visit, ${cols} from events where event in {steps} and ${where.join(' and ')} group by visit)`,
      values,
    };
  }

  const m = METRIC_SQL[q.metric];
  const k = DIM_SQL[q.dim];
  const s = q.split ? DIM_SQL[q.split] : 'null';
  if (!m || !k || !s) throw new Error('unsupported_query');
  values.events = m.events;
  where.unshift('event in {events}');
  if (q.filter) {
    const f = DIM_SQL[q.filter.dim];
    if (!f) throw new Error('unsupported_query');
    where.push(`${f} = {fvalue}`);
    values.fvalue = q.filter.value;
  }
  return {
    query: `select ${k} as k, ${s} as s, ${m.agg} as v from events where ${where.join(' and ')} group by k, s order by v desc limit ${q.limit ?? 400}`,
    values,
  };
}

export function readHogQL(q: Query, results: unknown): Row[] {
  if (!Array.isArray(results)) return [];
  if (q.metric === 'guest_funnel') {
    const row = Array.isArray(results[0]) ? results[0] as unknown[] : [];
    return FUNNEL_STEPS.map((s, i) => ({ k: s.id, s: null, v: Number(row[i] ?? 0) }));
  }
  return results.flatMap((r) => (Array.isArray(r) && r[0] !== null && r[0] !== undefined && r[0] !== ''
    ? [{ k: String(r[0]), s: r[1] === null || r[1] === undefined ? null : String(r[1]), v: r[2] === null ? null : Number(r[2]) }] : []));
}
