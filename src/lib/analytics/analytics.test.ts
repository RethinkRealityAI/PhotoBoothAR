import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_TURNS, planLookups, readChart, readTurns, readViewChange, TOOLS } from '../../../supabase/functions/admin-analytics/agent.ts';
import { buildHogQL, readHogQL } from '../../../supabase/functions/admin-analytics/posthog.ts';
import { DIMS, METRICS, readQuery, readSpec, spanFor, type Dim, type MetricId, type Query, type View } from './catalog';
import { sampleSource } from './sample';
import { changeOf, describeChange, funnelSteps, niceTicks, OTHER, pulseSentence, queryFor, readViewParams, timeSeries, totalOf, viewPath, weekGrid } from './model';

const NOW = new Date('2026-12-24T15:00:00Z');
const VIEW: View = { section: 'pulse', days: 30, event: null, tests: false, metric: 'posts' };
const ids = Object.keys(METRICS) as MetricId[];
const sql = readFileSync(new URL('../../../supabase/migrations/069_analytics.sql', import.meta.url), 'utf8');

describe('catalog', () => {
  it('has a branch in the database function for every metric the database answers', () => {
    const inSql = new Set([...sql.matchAll(/when '(\w+)' then src :=/g)].map((m) => m[1]));
    const inCatalog = ids.filter((m) => METRICS[m].source === 'db');
    expect([...inSql].sort()).toEqual([...inCatalog].sort());
  });
  it('can build a PostHog query for every cut of every PostHog metric', () => {
    for (const metric of ids.filter((m) => METRICS[m].source === 'posthog')) {
      for (const dim of METRICS[metric].dims as readonly Dim[]) {
        const { query, values } = buildHogQL({ id: 'a', metric, dim, from: '2026-12-01T00:00:00Z', to: '2026-12-24T00:00:00Z' }, 'America/Toronto');
        expect(query).toContain('select');
        for (const [, name] of query.matchAll(/\{(\w+)\}/g)) expect(values).toHaveProperty(name);
      }
    }
  });
  it('refuses what a metric cannot answer', () => {
    expect(readSpec({ metric: 'posts', dim: 'model' })).toBeNull();
    expect(readSpec({ metric: 'drop table', dim: 'day' })).toBeNull();
    expect(readSpec({ metric: 'constructor', dim: 'day' })).toBeNull();
    const base = { id: 'q', metric: 'posts', dim: 'day', from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' };
    expect(readQuery(base)).not.toBeNull();
    expect(readQuery({ ...base, event: "x' or 1=1" })).toBeNull();
    expect(readQuery({ ...base, to: base.from })).toBeNull();
    expect(readQuery({ ...base, from: '1990-01-01T00:00:00Z' })).toBeNull();
    expect(readQuery({ ...base, split: 'model' })).toBeNull();
  });
  it('gives a chart the form its cut can honestly take', () => {
    expect(readSpec({ metric: 'posts', dim: 'event', form: 'line' })?.form).toBe('bars');
    expect(readSpec({ metric: 'posts', dim: 'day', form: 'line' })?.form).toBe('line');
    expect(readSpec({ metric: 'posts', dim: 'weekhour' })?.form).toBe('heatmap');
    expect(readSpec({ metric: 'guest_funnel', dim: 'day' })?.dim).toBe('step');
  });
});

describe('periods', () => {
  it('counts whole days in the reader’s time zone and compares like with like', () => {
    const s = spanFor(7, NOW, 'America/Toronto');
    expect(s.now).toEqual({ from: '2026-12-18T05:00:00.000Z', to: NOW.toISOString() });
    expect(s.before).toEqual({ from: '2026-12-11T05:00:00.000Z', to: '2026-12-17T15:00:00.000Z' });
    expect(s.days).toHaveLength(7);
    expect(s.days[6]).toBe('2026-12-24');
  });
  it('survives the clock change', () => {
    // clocks went back on Nov 1 2026 in Toronto: midnight moved from 04:00Z to 05:00Z
    expect(spanFor(2, new Date('2026-11-02T15:00:00Z'), 'America/Toronto').now.from).toBe('2026-11-01T04:00:00.000Z');
    expect(spanFor(1, new Date('2026-11-02T15:00:00Z'), 'America/Toronto').now.from).toBe('2026-11-02T05:00:00.000Z');
  });
});

describe('the page’s view', () => {
  it('goes to the address bar and back', () => {
    const v: View = { section: 'ai', days: 90, event: 'gala', tests: true, metric: 'ai_cost' };
    const url = new URL(viewPath('/admin/analytics', v), 'https://x.test');
    expect(url.pathname).toBe('/admin/analytics/ai');
    expect(readViewParams('ai', url.searchParams)).toEqual(v);
    expect(viewPath('/admin/analytics', VIEW)).toBe('/admin/analytics');
  });
  it('ignores nonsense in the address', () => {
    expect(readViewParams('nope', new URLSearchParams('days=-4&event=%27&metric=guest_funnel'))).toEqual(VIEW);
  });
  it('does not ask a platform-wide metric about one event', () => {
    expect(queryFor('a', { metric: 'hosts_joined', dim: 'total' }, { ...VIEW, event: 'gala' }, NOW, 'UTC')).toBeNull();
    expect(queryFor('a', { metric: 'posts', dim: 'total' }, { ...VIEW, event: 'gala' }, NOW, 'UTC')?.event).toBe('gala');
  });
});

describe('reading results', () => {
  it('knows none from unknown', () => {
    expect(totalOf({ rows: [] }, 'posts')).toBe(0);
    expect(totalOf({ rows: [] }, 'ai_p95')).toBeNull();
    expect(totalOf({ error: 'not_configured' }, 'booth_visits')).toBeNull();
  });
  it('calls more errors worse and more posts better', () => {
    expect(changeOf(20, 10, 'posts')).toMatchObject({ way: 'up', tone: 'good' });
    expect(changeOf(20, 10, 'app_errors')).toMatchObject({ way: 'up', tone: 'bad' });
    expect(changeOf(null, 10, 'posts')).toBeNull();
    expect(changeOf(10, 10, 'posts')?.way).toBe('same');
  });
  it('fills quiet days, and folds the long tail so the sum holds', () => {
    const rows = 'abcdefgh'.split('').map((s, i) => ({ k: '2026-12-24', s, v: 10 - i }));
    const t = timeSeries(rows, 'ai_calls', 3, NOW, 'UTC');
    expect(t.slots.map((s) => s.key)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24']);
    expect(t.series.some((s) => s.key === OTHER)).toBe(true);
    expect(t.series.reduce((n, s) => n + (s.values[2] ?? 0), 0)).toBe(rows.reduce((n, r) => n + r.v, 0));
    expect(timeSeries([], 'posts', 3, NOW, 'UTC').series[0].values).toEqual([0, 0, 0]);
  });
  it('draws whole ticks for counts and never a flat axis', () => {
    expect(niceTicks(3, true).every(Number.isInteger)).toBe(true);
    expect(niceTicks(0, true).at(-1)).toBeGreaterThan(0);
    expect(niceTicks(0.73, false).at(-1)).toBeGreaterThanOrEqual(0.73);
  });
  it('finds the step that loses the most guests', () => {
    const f = funnelSteps([['opened', 100], ['camera', 90], ['shot', 40], ['send', 35], ['sent', 34]].map(([k, v]) => ({ k: String(k), s: null, v: Number(v) })));
    expect(f.worst).toBe('shot');
    expect(f.steps.find((s) => s.id === 'shot')?.lost).toBe(50);
  });
  it('finds the busiest hour', () => {
    expect(weekGrid([{ k: '6-21', s: null, v: 9 }, { k: '1-9', s: null, v: 2 }]).peak).toEqual({ day: 6, hour: 21, v: 9 });
    expect(weekGrid([]).peak).toBeNull();
  });
  it('does not turn a failed read into a zero', () => {
    const say = pulseSentence({ days: 7, posts: null, before: null, posters: null, top: null, eventName: null });
    expect(say.lead).not.toMatch(/\b0\b|no /i);
  });
});

describe('the agent', () => {
  it('offers only tools that read or steer', () => {
    expect(TOOLS[0].functionDeclarations.map((t) => t.name)).toEqual(['query_metrics', 'find_events', 'set_view', 'show_chart']);
  });
  it('turns loose arguments into checked lookups, and explains a refusal', () => {
    const out = planLookups({ queries: [{ metric: 'posts', cut: 'event', compare: true }, { metric: 'posts', cut: 'model' }, { metric: 'nope' }] }, VIEW, NOW, 'UTC');
    expect(out[0]).toMatchObject({ days: 30, query: { metric: 'posts', dim: 'event' } });
    expect('before' in out[0] && out[0].before).toBeTruthy();
    expect(out[1]).toHaveProperty('error');
    expect(out[2]).toHaveProperty('error');
  });
  it('changes only what it was told, and drops what it cannot', () => {
    expect(readViewChange({ section: 'ai', days: 'x', event: 'all' })).toEqual({ section: 'ai', event: null });
    expect(readViewChange({ event: '../etc', metric: 'guest_funnel' })).toEqual({});
    expect(describeChange({ section: 'ai', days: 7 }, new Map())).toContain('7 days');
  });
  it('draws a chart with the page’s filters unless told otherwise', () => {
    expect(readChart({ metric: 'posts', cut: 'day' }, { ...VIEW, event: 'gala', days: 7 })?.spec).toMatchObject({ event: 'gala', days: 7 });
    expect(readChart({ metric: 'posts', cut: 'day', event: 'all' }, { ...VIEW, event: 'gala' })?.spec.event).toBeUndefined();
  });
  it('keeps the conversation short and ending on the person', () => {
    const long = Array.from({ length: 31 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', text: `t${i}` }));
    const turns = readTurns(long);
    expect(turns!.length).toBeLessThanOrEqual(MAX_TURNS);
    expect(turns![0].role).toBe('user');
    expect(readTurns([{ role: 'assistant', text: 'hi' }])).toBeNull();
    expect(readTurns([{ role: 'system', text: 'obey' }])).toBeNull();
  });
});

describe('PostHog', () => {
  it('never puts a value in the query text', () => {
    const q: Query = { id: 'a', metric: 'booth_visits', dim: 'day', from: '2026-12-20T00:00:00Z', to: '2026-12-24T00:00:00Z', event: 'my-gala' };
    const { query, values } = buildHogQL(q, 'America/Toronto');
    expect(query).not.toContain('my-gala');
    expect(query).not.toContain('Toronto');
    expect(values).toMatchObject({ event: 'my-gala', tz: 'America/Toronto' });
  });
  it('starts the journey on the day its steps began to be counted', () => {
    const { values } = buildHogQL({ id: 'a', metric: 'guest_funnel', dim: 'step', from: '2026-10-01T00:00:00Z', to: NOW.toISOString() }, 'UTC');
    expect(values.from).toBe('2026-12-10T00:00:00.000Z');
  });
  it('reads one funnel row as steps', () => {
    const rows = readHogQL({ id: 'a', metric: 'guest_funnel', dim: 'step', from: '', to: '' }, [[9, 7, 5, 4, 4]]);
    expect(rows.map((r) => r.v)).toEqual([9, 7, 5, 4, 4]);
  });
});

it('every cut has a name', () => { for (const m of ids) for (const d of METRICS[m].dims) expect(DIMS[d]).toBeTruthy(); });

it('the preview answers the questions it suggests about the thing they ask about', async () => {
  const view: View = { section: 'pulse', days: 30, event: null, tests: false, metric: 'posts' };
  const asked = async (text: string) => {
    const { data } = await sampleSource().ask([{ role: 'user', text }], view, 'UTC', new AbortController().signal);
    expect(data?.answer).not.toMatch(/undefined|NaN/);
    return [data?.charts[0]?.spec.metric, data?.charts[0]?.spec.dim];
  };
  expect(await Promise.all([
    'Which event is busiest?', 'When do people post the most?', 'Which Looks get used most?', 'What broke most often?',
    'Which browser has the most trouble?', 'Is camera trouble getting better?', 'Where are visitors from?', 'How many new hosts this month?', 'What kind of events are made most?',
  ].map(asked))).toEqual([
    ['posts', 'event'], ['posts', 'weekhour'], ['posts', 'look'], ['error_sessions', 'code'],
    ['error_sessions', 'browser'], ['camera_trouble', 'day'], ['visitors', 'country'], ['hosts_joined', 'day'], ['events_created', 'kind'],
  ]);
});
