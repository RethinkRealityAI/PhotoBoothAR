/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What every part of the analytics page shares: the view (the filters, which
 * live in the address bar), where numbers come from, and the kept charts.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ChartSpec, Pin, Query, QueryResult, View } from '../../lib/analytics/catalog';
import type { EventRow, Source } from '../../lib/analytics/client';
import { queryFor, type Ask } from '../../lib/analytics/model';
import { useToast } from '../ui/Toast';

export type Results = Record<string, QueryResult | undefined>;

interface Store {
  view: View;
  setView: (change: Partial<View>) => void;
  source: Source;
  tz: string;
  /** Fixed until Refresh, so every number on the page covers the same moment. */
  now: Date;
  refresh: () => void;
  loading: boolean;
  /** For the page's own spinner: how many reads are out. */
  busy: (by: 1 | -1) => void;
  load: (queries: Query[]) => Promise<Record<string, QueryResult> | null>;
  events: EventRow[];
  names: ReadonlyMap<string, string>;
  sources: { posthog: boolean; ai: boolean } | null;
  pins: Pin[];
  pin: (spec: ChartSpec) => Promise<void>;
  unpin: (id: string) => Promise<void>;
  /** After the agent kept a chart: read the board again. */
  reloadPins: () => void;
}

const Ctx = createContext<Store | null>(null);

export function useAnalytics(): Store {
  const v = useContext(Ctx);
  if (v === null) throw new Error('useAnalytics outside AnalyticsStore');
  return v;
}

const PIN_ERRORS: Record<string, string> = { board_full: 'The board is full. Remove a chart first.' };

export function AnalyticsStore({ view, setView, source, children }: { view: View; setView: (change: Partial<View>) => void; source: Source; children: ReactNode }) {
  const { push } = useToast();
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const [now, setNow] = useState(() => new Date());
  const [out, setOut] = useState(0);
  const [start, setStart] = useState<{ events: EventRow[]; sources: Store['sources'] }>({ events: [], sources: null });
  const [pins, setPins] = useState<Pin[]>([]);
  /** Answers already read for this `now`: going back to a tab is instant. */
  const kept = useRef(new Map<string, QueryResult>());

  const readStart = useCallback(async () => {
    const res = await source.start();
    if (res.data === null) return;
    setStart({ events: res.data.events, sources: res.data.sources });
    setPins(res.data.pins);
  }, [source]);
  useEffect(() => { void readStart(); }, [readStart]);

  const busy = useCallback((by: 1 | -1) => setOut((n) => Math.max(0, n + by)), []);

  const load = useCallback(async (queries: Query[]) => {
    const keyOf = ({ id: _id, ...q }: Query) => JSON.stringify(q);
    const missing = queries.filter((q) => !kept.current.has(keyOf(q)));
    if (missing.length > 0) {
      const res = await source.query(missing, tz);
      if (res.data === null) return null;
      // a failed source is not kept, so the next look asks again
      for (const q of missing) { const r = res.data[q.id]; if (r !== undefined && 'rows' in r) kept.current.set(keyOf(q), r); }
      return Object.fromEntries(queries.map((q) => [q.id, kept.current.get(keyOf(q)) ?? res.data![q.id]]));
    }
    return Object.fromEntries(queries.map((q) => [q.id, kept.current.get(keyOf(q))!]));
  }, [source, tz]);

  const refresh = useCallback(() => { kept.current.clear(); setNow(new Date()); void readStart(); }, [readStart]);

  const pin = useCallback(async (spec: ChartSpec) => {
    const res = await source.pin(spec);
    if (res.data === null) { push(PIN_ERRORS[res.error ?? ''] ?? 'That chart was not kept. Try again.', 'error'); return; }
    const added = res.data.pin;
    setPins((p) => [...p, added]);
    push('Kept on the board', 'success');
  }, [source, push]);

  const unpin = useCallback(async (id: string) => {
    const res = await source.unpin(id);
    if (res.data === null) { push('That chart was not removed. Try again.', 'error'); return; }
    setPins((p) => p.filter((x) => x.id !== id));
  }, [source, push]);

  const names = useMemo(() => new Map(start.events.map((e) => [e.slug, e.name])), [start.events]);
  const reloadPins = useCallback(() => { void readStart(); }, [readStart]);

  const value = useMemo<Store>(() => ({
    view, setView, source, tz, now, refresh, loading: out > 0, busy, load, events: start.events, names, sources: start.sources, pins, pin, unpin, reloadPins,
  }), [view, setView, source, tz, now, refresh, out, busy, load, start, names, pins, pin, unpin, reloadPins]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * Read a set of asks with the page's filters on. `results` holds the last
 * answer while a new one loads (`stale`), so the page never blinks empty.
 */
export function useAsks(asks: Record<string, Ask>, scope?: Pick<View, 'days' | 'event' | 'tests'>): { results: Results; ready: boolean; stale: boolean; failed: boolean } {
  const { view, now, tz, load, busy } = useAnalytics();
  const at = scope ?? view;
  const key = JSON.stringify([asks, at.days, at.event, at.tests, now.getTime()]);
  const [state, setState] = useState<{ key: string; results: Results; failed: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    const queries = Object.entries(asks).flatMap(([id, a]) => { const q = queryFor(id, a, at, now, tz); return q === null ? [] : [q]; });
    busy(1);
    void (async () => {
      const res = queries.length === 0 ? {} : await load(queries);
      busy(-1);
      if (alive) setState((old) => ({ key, results: res ?? old?.results ?? {}, failed: res === null }));
    })();
    return () => { alive = false; };
    // `key` is the asks, the filters and the moment in one string
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load, busy]);

  return { results: state?.results ?? {}, ready: state !== null, stale: state !== null && state.key !== key, failed: state?.failed ?? false };
}
