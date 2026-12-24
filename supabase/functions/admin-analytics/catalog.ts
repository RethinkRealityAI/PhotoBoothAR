/**
 * admin-analytics, the shared half: which numbers exist, how each may be cut,
 * and what a chart is. No Deno, no DOM, no network. The browser imports this
 * file too (src/lib/analytics), so the page, the agent and the server can
 * never disagree about what a metric is called or which cuts it allows.
 *
 * The SQL behind a `db` metric is in migration 069 (admin_analytics); the
 * HogQL behind a `posthog` one is in posthog.ts. Adding a metric = a row here
 * plus its row there.
 */

export type Unit = 'count' | 'usd' | 'percent' | 'ms' | 'seconds';

export const DIMS = {
  total: 'in total',
  day: 'by day',
  hour: 'by hour of the day',
  weekhour: 'by weekday and hour',
  event: 'by event',
  media: 'by photo or clip',
  look: 'by Look',
  feature: 'by AI feature',
  model: 'by AI model',
  provider: 'by AI provider',
  code: 'by error',
  browser: 'by browser',
  os: 'by phone system',
  surface: 'by page',
  country: 'by country',
  city: 'by city',
  kind: 'by event type',
  status: 'by status',
  plan: 'by plan',
  template: 'by card design',
  step: 'by step',
} as const;
export type Dim = keyof typeof DIMS;

export interface Metric {
  label: string;
  /** One plain sentence: what is counted. */
  about: string;
  unit: Unit;
  source: 'db' | 'posthog';
  dims: readonly Dim[];
  /** Which direction is good news; null when neither is. */
  good: 'up' | 'down' | null;
}

const TIME = ['total', 'day', 'hour', 'weekhour'] as const;
const POSTS: readonly Dim[] = [...TIME, 'event', 'media', 'look'];
const AI: readonly Dim[] = [...TIME, 'event', 'feature', 'model', 'provider', 'code'];
const ERRORS: readonly Dim[] = [...TIME, 'event', 'browser', 'os', 'surface', 'code'];
const WEB: readonly Dim[] = [...TIME, 'event', 'browser', 'os', 'country'];

const m = (label: string, about: string, unit: Unit, source: 'db' | 'posthog', dims: readonly Dim[], good: Metric['good'] = 'up'): Metric =>
  ({ label, about, unit, source, dims, good });

export const METRICS = {
  posts: m('Photos and clips posted', 'Every photo or clip a guest sent.', 'count', 'db', POSTS),
  photos: m('Photos posted', 'Photos guests sent.', 'count', 'db', POSTS),
  clips: m('Clips posted', 'Video clips guests sent.', 'count', 'db', POSTS),
  posters: m('Phones that posted', 'Different phones or browsers that sent at least one photo or clip.', 'count', 'db', POSTS),
  active_events: m('Events with posts', 'Events that received at least one photo or clip.', 'count', 'db', TIME),
  hidden_posts: m('Hidden posts', 'Posts a host or guest took off the wall.', 'count', 'db', POSTS, null),
  waiting_posts: m('Waiting for approval', 'Posts a host has not approved yet.', 'count', 'db', POSTS, 'down'),
  clip_seconds: m('Average clip length', 'Average length of a clip.', 'seconds', 'db', POSTS, null),

  ai_calls: m('AI calls', 'Times a feature asked an AI model for something.', 'count', 'db', AI, null),
  ai_cost: m('AI cost', 'Estimated from list prices. Calls whose price is unknown are left out, see "Calls without a price".', 'usd', 'db', AI, 'down'),
  ai_unpriced: m('Calls without a price', 'Successful AI calls whose cost is not in the estimate.', 'count', 'db', AI, null),
  ai_errors: m('Failed AI calls', 'AI calls that ended in an error.', 'count', 'db', AI, 'down'),
  ai_error_rate: m('AI failure rate', 'Failed AI calls out of all finished ones.', 'percent', 'db', AI, 'down'),
  ai_p50: m('Typical AI wait', 'Half of AI calls answered faster than this.', 'ms', 'db', AI, 'down'),
  ai_p95: m('Slowest AI waits', '95 of 100 AI calls answered faster than this.', 'ms', 'db', AI, 'down'),
  ai_tokens: m('AI tokens', 'Words in and out of the text models, in tokens.', 'count', 'db', AI, null),

  app_errors: m('App errors', 'Errors reported by real browsers on the live site, without the ones the booth repaired.', 'count', 'db', ERRORS, 'down'),
  error_sessions: m('Visits with an error', 'Different visits that met at least one error the booth did not repair.', 'count', 'db', ERRORS, 'down'),
  recoveries: m('Recovered by itself', 'Visits where the booth noticed a camera or tracking fault and repaired it.', 'count', 'db', ERRORS, null),

  events_created: m('Events created', 'New events hosts made.', 'count', 'db', [...TIME, 'kind', 'status']),
  hosts_joined: m('New hosts', 'New host accounts.', 'count', 'db', [...TIME, 'plan']),
  album_emails: m('Album sign-ups', 'Guests who left an email for the album.', 'count', 'db', [...TIME, 'event']),
  map_pins: m('Photos on the map', 'Photos pinned to the Wanderwall.', 'count', 'db', [...TIME, 'event', 'country', 'city']),
  cards: m('Greeting cards', 'Greeting cards started.', 'count', 'db', [...TIME, 'event', 'template']),

  visitors: m('Visitors', 'Different people who opened any page of the live site.', 'count', 'posthog', WEB),
  booth_visits: m('Booth visits', 'Visits that opened a booth.', 'count', 'posthog', WEB),
  shots: m('Photos and clips taken', 'Every press of the shutter, sent or not.', 'count', 'posthog', [...WEB, 'media']),
  kept: m('Saved or shared', 'Times a guest downloaded or shared a shot.', 'count', 'posthog', [...WEB, 'media']),
  send_failed: m('Failed sends', 'Posts that did not go through.', 'count', 'posthog', [...WEB, 'media', 'code'], 'down'),
  camera_trouble: m('Camera trouble', 'Times a camera would not open, froze or kept restarting.', 'count', 'posthog', [...WEB, 'code'], 'down'),
  tracker_failed: m('Face tracking failures', 'Times face tracking could not start.', 'count', 'posthog', [...WEB, 'code'], 'down'),
  guest_funnel: m('Guest journey', 'Visits that reached each step, from opening the booth to posting.', 'count', 'posthog', ['step'], null),
} as const satisfies Record<string, Metric>;
export type MetricId = keyof typeof METRICS;

export const FUNNEL_STEPS = [
  { id: 'opened', label: 'Opened the booth', event: 'booth_opened' },
  { id: 'camera', label: 'Camera on', event: 'camera_started' },
  { id: 'shot', label: 'Took a photo or clip', event: 'photo_captured' },
  { id: 'send', label: 'Pressed send', event: 'post_send_started' },
  { id: 'sent', label: 'Posted', event: 'post_sent' },
] as const;
/** The booth has reported these steps since this day; before it they read zero. */
export const FUNNEL_SINCE = '2026-12-10';

export const FEATURES: Record<string, string> = {
  event_designer: 'Event designer',
  copilot: 'Host copilot',
  scene_director: 'Scene director',
  event_copy: 'Event wording',
  image: 'Frame pictures',
  model_3d: '3D Props',
  challenge_check: 'Challenge check',
  photo_check: 'Photo check',
  caption: 'Captions',
  trip_story: 'Trip story',
  find_place: 'Place finder',
  place_art: 'Map landmark pictures',
  place_3d: 'Map landmark models',
  analytics_agent: 'Ask Beamy (this page)',
};

/** The faults we know by name; the short codes come from migration 069 and the
 *  booth's own events. Anything else shows as it was reported. */
export const FAULTS: Record<string, string> = {
  camera_error: 'Camera would not open',
  camera_denied: 'Camera permission refused',
  camera_stuck: 'Camera stopped and stayed off',
  camera_flapping: 'Camera kept restarting',
  camera_restarted: 'Camera stopped and was restarted',
  frame_lock_black: 'Black picture while tracking worked',
  tracker_failed: 'Face tracking could not start',
  tracking_switched: 'Switched to the backup face tracking',
  old_page: 'Page left open across an update',
  connection: 'Connection dropped',
  graphics: 'Browser graphics failed',
  track_muted: 'The phone paused the camera',
  frozen: 'The picture froze',
  denied: 'Camera permission refused',
};

export const SECTIONS = {
  pulse: 'Pulse',
  posting: 'Posting',
  ai: 'AI',
  health: 'Booth health',
  growth: 'Growth',
  capacity: 'Capacity',
  board: 'Board',
} as const;
export type SectionId = keyof typeof SECTIONS;

export const PERIODS = [1, 7, 30, 90, 365] as const;
export const MAX_DAYS = 730;

export const FORMS = ['line', 'bars', 'number', 'heatmap'] as const;
export type Form = (typeof FORMS)[number];

export interface Filter { dim: Dim; value: string }

/** One question for the server. `from`/`to` are ISO instants, [from, to). */
export interface Query {
  id: string;
  metric: MetricId;
  dim: Dim;
  split?: Dim;
  from: string;
  to: string;
  event?: string;
  tests?: boolean;
  filter?: Filter;
  limit?: number;
}
export interface Row { k: string; s: string | null; v: number | null }
export type QueryResult = { rows: Row[] } | { error: string; needs?: string[] };

/** A chart an admin can keep: the question, not the numbers, so it stays live. */
export interface ChartSpec {
  title: string;
  metric: MetricId;
  dim: Dim;
  split?: Dim;
  days: number;
  event?: string;
  tests?: boolean;
  form: Form;
}
export interface Pin { id: string; spec: ChartSpec }

/** What the page is showing, and the only things the agent may change. */
export interface View {
  section: SectionId;
  days: number;
  event: string | null;
  tests: boolean;
  /** The metric drawn large on the Pulse page. */
  metric: MetricId;
}

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;

export const isMetric = (v: unknown): v is MetricId => typeof v === 'string' && Object.hasOwn(METRICS, v);
export const isDim = (v: unknown): v is Dim => typeof v === 'string' && Object.hasOwn(DIMS, v);
export const isSection = (v: unknown): v is SectionId => typeof v === 'string' && Object.hasOwn(SECTIONS, v);
export const allows = (metric: MetricId, dim: Dim): boolean => (METRICS[metric].dims as readonly Dim[]).includes(dim);

export function cleanDays(v: unknown, fallback = 30): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return n >= 1 ? Math.min(MAX_DAYS, Math.round(n)) : fallback;
}

/** Distinct people and averages: a week is not the sum of its days. */
const NOT_ADDITIVE: readonly MetricId[] = ['posters', 'active_events', 'visitors', 'booth_visits', 'error_sessions', 'recoveries'];
export const isAdditive = (metric: MetricId): boolean =>
  (METRICS[metric].unit === 'count' || METRICS[metric].unit === 'usd') && !NOT_ADDITIVE.includes(metric);

/** The chart that suits a cut when nobody said: things that pile up are
 *  columns, rates and waits are a line. */
export function naturalForm(metric: MetricId, dim: Dim): Form {
  if (dim === 'total') return 'number';
  if (dim === 'day') return METRICS[metric].unit === 'count' || METRICS[metric].unit === 'usd' ? 'bars' : 'line';
  if (dim === 'weekhour') return 'heatmap';
  return 'bars';
}

/** A chart spec from anywhere (a saved row, the model, a URL), or null. */
export function readSpec(raw: unknown): ChartSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isMetric(r.metric)) return null;
  const metric = r.metric;
  const dim: Dim = metric === 'guest_funnel' ? 'step' : isDim(r.dim) ? r.dim : 'day';
  if (!allows(metric, dim)) return null;
  const split = isDim(r.split) && r.split !== dim && dim === 'day' && allows(metric, r.split)
    && !['total', 'day', 'hour', 'weekhour'].includes(r.split) ? r.split : undefined;
  const natural = naturalForm(metric, dim);
  const wanted = FORMS.find((f) => f === r.form);
  // a day series may be columns or a line; every other cut has one honest form
  const form = dim === 'day' && (wanted === 'bars' || wanted === 'line') ? wanted : natural;
  const title = typeof r.title === 'string' ? r.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  return {
    title: title === '' ? `${METRICS[metric].label} ${DIMS[dim]}` : title,
    metric, dim, days: cleanDays(r.days), form,
    ...(split ? { split } : {}),
    ...(typeof r.event === 'string' && SLUG_RE.test(r.event) ? { event: r.event } : {}),
    ...(r.tests === true ? { tests: true } : {}),
  };
}

/** A query from the browser, checked, or null. */
export function readQuery(raw: unknown): Query | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !/^[\w.:-]{1,60}$/.test(r.id) || !isMetric(r.metric) || !isDim(r.dim) || !allows(r.metric, r.dim)) return null;
  const from = Date.parse(String(r.from));
  const to = Date.parse(String(r.to));
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > (MAX_DAYS + 2) * 86_400_000) return null;
  const q: Query = { id: r.id, metric: r.metric, dim: r.dim, from: new Date(from).toISOString(), to: new Date(to).toISOString() };
  if (r.split !== undefined) {
    if (!isDim(r.split) || !allows(r.metric, r.split)) return null;
    q.split = r.split;
  }
  if (r.event !== undefined && r.event !== null) {
    if (typeof r.event !== 'string' || !SLUG_RE.test(r.event)) return null;
    q.event = r.event;
  }
  if (r.tests === true) q.tests = true;
  if (r.filter !== undefined) {
    const f = r.filter as Record<string, unknown> | null;
    if (!f || !isDim(f.dim) || !allows(r.metric, f.dim) || typeof f.value !== 'string' || f.value.length > 200) return null;
    q.filter = { dim: f.dim, value: f.value };
  }
  if (typeof r.limit === 'number' && Number.isFinite(r.limit)) q.limit = Math.max(1, Math.min(2000, Math.round(r.limit)));
  return q;
}

// ── Days in the reader's own time zone ───────────────────────────────────

export function safeTimeZone(tz: unknown): string {
  if (typeof tz !== 'string' || !/^[A-Za-z0-9_+\-/]{1,64}$/.test(tz)) return 'UTC';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return 'UTC'; }
}

/** The calendar day an instant falls on, as YYYY-MM-DD. */
export function dayKey(at: Date, tz: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** YYYY-MM-DD moved by whole calendar days (no clock involved, so no DST). */
export function shiftDay(key: string, by: number): string {
  const [y, mo, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d + by)).toISOString().slice(0, 10);
}

/** The instant a calendar day begins in a time zone. */
export function dayStart(key: string, tz: string): Date {
  const utcMs = Date.parse(`${key}T00:00:00Z`);
  const offsetMs = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
  };
  // the offset is asked twice: the first guess can land on the other side of a clock change
  const first = utcMs - offsetMs(utcMs);
  return new Date(utcMs - offsetMs(first));
}

export interface Span { from: string; to: string }
/** The last `days` calendar days up to now, and the same stretch just before. */
export function spanFor(days: number, now: Date, tz: string): { now: Span; before: Span; days: string[] } {
  const today = dayKey(now, tz);
  const firstDay = shiftDay(today, 1 - days);
  const from = dayStart(firstDay, tz);
  const before = dayStart(shiftDay(firstDay, -days), tz);
  return {
    now: { from: from.toISOString(), to: now.toISOString() },
    // ends at the same time of day, so half a day today is compared with half a day then
    before: { from: before.toISOString(), to: new Date(before.getTime() + (now.getTime() - from.getTime())).toISOString() },
    days: Array.from({ length: days }, (_, i) => shiftDay(firstDay, i)),
  };
}
