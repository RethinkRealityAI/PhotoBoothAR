/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The four pictures the analytics pages use: columns or a line over time, a
 * ranked list, a week-by-hour grid and the guest journey. Plain SVG and HTML,
 * no charting library.
 *
 * Rules they keep: one scale per chart; thin columns with only the outer end
 * rounded; a colour belongs to a series, never to its rank; text is always in
 * text ink with a colour mark beside it; everything the pointer can read the
 * keyboard can too, and a table of the same numbers is one press away.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { METRICS, type Dim, type MetricId, type Row } from '../../lib/analytics/catalog';
import { formatValue, funnelSteps, hourName, keyName, niceTicks, OTHER, timeSeries, weekdayName, weekGrid } from '../../lib/analytics/model';

/** Fixed order, checked for colour-blind separation on the night surface. */
export const SERIES_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'] as const;
/** One series alone wears the brand's own light. */
const SOLO = 'var(--color-accent)';

/** A split's series keep their colour whatever the filters hide. */
const FIXED: Record<string, number> = {
  photo: 0, clip: 1,
  image: 0, photo_check: 1, copilot: 2, event_designer: 3, event_copy: 4, find_place: 5,
};

export function seriesColors(keys: string[]): string[] {
  if (keys.length === 1) return [SOLO];
  const taken = new Set(keys.flatMap((k) => (k in FIXED ? [FIXED[k]] : [])));
  const free = SERIES_COLORS.map((_, i) => i).filter((i) => !taken.has(i));
  // the rest by name, not by size, so a new leader does not repaint the others
  const rest = keys.filter((k) => k !== OTHER && !(k in FIXED)).sort();
  return keys.map((k) => (k === OTHER ? '#8f92bd' : SERIES_COLORS[k in FIXED ? FIXED[k] : free[rest.indexOf(k)] ?? 0]));
}

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** A column with only its far end rounded, so it still stands on the line. */
function column(x: number, y: number, w: number, h: number, r: number): string {
  const c = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + c}Q${x},${y} ${x + c},${y}H${x + w - c}Q${x + w},${y} ${x + w},${y + c}V${y + h}Z`;
}

export interface TimeChartProps {
  rows: Row[];
  metric: MetricId;
  days: number;
  now: Date;
  tz: string;
  form: 'bars' | 'line';
  split?: Dim;
  names: ReadonlyMap<string, string>;
  height?: number;
  label: string;
}

const PAD = { top: 10, right: 4, bottom: 24 };

export function TimeChart({ rows, metric, days, now, tz, form, split, names, height = 240, label }: TimeChartProps) {
  const [ref, width] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const tipId = useId();
  const unit = METRICS[metric].unit;
  const { slots, series } = useMemo(() => timeSeries(rows, metric, days, now, tz), [rows, metric, days, now, tz]);
  const keys = series.map((s) => s.key);
  const colors = seriesColors(keys);
  const nameOf = (k: string) => (k === OTHER ? 'Everything else' : k === '' ? METRICS[metric].label : keyName(split ?? 'total', k, names));

  const stacked = form === 'bars';
  const totals = slots.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const max = Math.max(0, ...(stacked ? totals : series.flatMap((s) => s.values.map((v) => v ?? 0))));
  const ticks = niceTicks(max, unit === 'count', height > 200 ? 4 : 3);
  const top = ticks[ticks.length - 1];
  const left = Math.max(...ticks.map((t) => formatValue(t, unit, true).length)) * 7 + 10;
  const plotW = Math.max(0, width - left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const band = slots.length > 0 ? plotW / slots.length : 0;
  const x = (i: number) => left + band * (i + 0.5);
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const colW = Math.max(1, Math.min(24, band > 6 ? band * 0.62 : band - 1));

  // as many dates as fit without touching, the newest always among them
  const every = Math.max(1, Math.ceil(slots.length / Math.max(2, Math.floor(plotW / 76))));
  const shown = slots.map((_, i) => (slots.length - 1 - i) % every === 0);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - box.left - left) / band);
    setAt(i >= 0 && i < slots.length ? i : null);
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (e.key === 'Escape') { setAt(null); return; }
    if (e.key === 'Home') { e.preventDefault(); setAt(0); return; }
    if (e.key === 'End') { e.preventDefault(); setAt(slots.length - 1); return; }
    if (step === undefined) return;
    e.preventDefault();
    setAt((i) => Math.max(0, Math.min(slots.length - 1, (i ?? slots.length) + step)));
  };

  const tip = at !== null && at < slots.length ? {
    left: Math.max(84, Math.min(width - 84, x(at))),
    lines: series.map((s, i) => ({ key: s.key, v: s.values[at], color: colors[i] })).filter((l) => series.length === 1 || (l.v !== null && l.v > 0)),
  } : null;

  return (
    <figure className="an-chart">
      {series.length > 1 && (
        <ul className="an-legend">
          {keys.map((k, i) => <li key={k}><i style={{ background: colors[i] }} aria-hidden />{nameOf(k)}</li>)}
        </ul>
      )}
      <div ref={ref} className="an-plot" style={{ height }}>
        {width > 0 && (
          <svg
            width={width} height={height} role="group" tabIndex={0} aria-label={`${label}. Use the arrow keys to read it.`} aria-describedby={tip ? tipId : undefined}
            onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'an-base' : 'an-grid'} />
                <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="an-tick">{formatValue(t, unit, true)}</text>
              </g>
            ))}
            {slots.map((s, i) => shown[i] && (
              <text key={s.key} x={Math.min(x(i), width - PAD.right - 18)} y={height - 6} textAnchor="middle" className="an-tick">{s.label}</text>
            ))}
            {at !== null && !stacked && <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={PAD.top + plotH} className="an-cross" />}
            {stacked ? slots.map((s, i) => {
              let base = 0;
              const parts = series.map((r, n) => ({ v: r.values[i] ?? 0, n })).filter((p) => p.v > 0);
              return (
                <g key={s.key} className="an-col" data-dim={at !== null && at !== i ? '' : undefined} style={{ transformOrigin: `0 ${PAD.top + plotH}px`, animationDelay: `${Math.min(i * 8, 320)}ms` }}>
                  {parts.map((p, n) => {
                    const y1 = y(base + p.v);
                    const gap = n > 0 && colW > 3 ? 2 : 0;
                    const h = Math.max(1.5, y(base) - y1 - gap);
                    base += p.v;
                    return <path key={p.n} d={column(x(i) - colW / 2, y1, colW, h, n === parts.length - 1 ? 4 : 0)} fill={colors[p.n]} />;
                  })}
                </g>
              );
            }) : series.map((s, n) => {
              // a gap in the data is a gap in the line
              let d = '';
              s.values.forEach((v, i) => { if (v !== null) d += `${i > 0 && s.values[i - 1] !== null && s.values[i - 1] !== undefined ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
              return (
                <g key={s.key}>
                  <path d={d} className="an-line" stroke={colors[n]} pathLength={1} />
                  {s.values.map((v, i) => v !== null && (at === i || (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null)
                    && <circle key={slots[i].key} cx={x(i)} cy={y(v)} r={4} fill={colors[n]} className="an-dot" />)}
                </g>
              );
            })}
          </svg>
        )}
        {tip !== null && at !== null && (
          <div id={tipId} role="status" className="an-tip" style={{ left: tip.left }}>
            <p>{slots[at].long}</p>
            {tip.lines.length === 0 && <p className="an-tip-v">None</p>}
            {tip.lines.map((l) => (
              <p key={l.key} className="an-tip-v">
                {series.length > 1 && <i style={{ background: l.color }} aria-hidden />}
                <b>{formatValue(l.v, unit)}</b>{series.length > 1 && <span>{nameOf(l.key)}</span>}
              </p>
            ))}
            {stacked && tip.lines.length > 1 && <p className="an-tip-v an-tip-sum"><b>{formatValue(totals[at], unit)}</b><span>in all</span></p>}
          </div>
        )}
      </div>
    </figure>
  );
}

/** Ranked rows. With `onPick` each row is a button (an event filters the page). */
export function RankList({ rows, metric, dim, names, onPick, take = 6, empty = 'Nothing in this period.' }: {
  rows: Row[]; metric: MetricId; dim: Dim; names: ReadonlyMap<string, string>; onPick?: (key: string) => void; take?: number; empty?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const unit = METRICS[metric].unit;
  const list = rows.filter((r) => r.v !== null && r.v > 0);
  if (list.length === 0) return <p className="an-quiet">{empty}</p>;
  const max = Math.max(...list.map((r) => r.v ?? 0));
  const shown = all ? list : list.slice(0, take);
  return (
    <>
      <ol className="an-rank">
        {shown.map((r) => {
          const inner = (
            <>
              <span className="an-rank-name">{keyName(dim, r.k, names)}</span>
              <span className="an-rank-v">{formatValue(r.v, unit)}</span>
              <span className="an-rank-bar" aria-hidden><i style={{ width: `${Math.max(1.5, ((r.v ?? 0) / max) * 100)}%` }} /></span>
            </>
          );
          return <li key={r.k}>{onPick ? <button type="button" onClick={() => onPick(r.k)}>{inner}</button> : <div>{inner}</div>}</li>;
        })}
      </ol>
      {list.length > take && <button type="button" className="an-more" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </>
  );
}

/** When things happen: one hue, more light = more. */
export function WeekGrid({ rows, metric }: { rows: Row[]; metric: MetricId }) {
  const [at, setAt] = useState<{ d: number; h: number } | null>(null);
  const { cells, max, peak } = useMemo(() => weekGrid(rows), [rows]);
  if (peak === null) return <p className="an-quiet">Nothing in this period.</p>;
  const say = at ?? { d: peak.day - 1, h: peak.hour };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    setAt({ d: (say.d + by[0] + 7) % 7, h: (say.h + by[1] + 24) % 24 });
  };
  return (
    <div className="an-week">
      <p className="an-week-say" aria-live="polite">
        <b>{weekdayName(say.d + 1)} {hourName(say.h)}</b> {formatValue(cells[say.d][say.h], METRICS[metric].unit)}{at === null ? ', the busiest hour' : ''}
      </p>
      <div className="an-week-grid" role="group" tabIndex={0} aria-label="By weekday and hour. Use the arrow keys to read it." onKeyDown={key} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)}>
        {cells.map((row, d) => (
          <div key={d} className="an-week-row">
            <span aria-hidden>{weekdayName(d + 1)}</span>
            {row.map((v, h) => (
              <i key={h} data-on={say.d === d && say.h === h ? '' : undefined} onPointerEnter={() => setAt({ d, h })} onPointerDown={() => setAt({ d, h })}
                style={{ '--v': v === 0 ? 0 : 0.16 + 0.84 * (v / max) } as React.CSSProperties} />
            ))}
          </div>
        ))}
        <div className="an-week-row an-week-hours" aria-hidden><span />{[0, 6, 12, 18].map((h) => <b key={h}>{hourName(h)}</b>)}</div>
      </div>
    </div>
  );
}

/** Visits that got as far as each step, with the biggest loss pointed out. */
export function Journey({ rows }: { rows: Row[] }) {
  const { steps, worst } = funnelSteps(rows);
  if (steps[0].v === 0) return <p className="an-quiet">Nobody opened a booth in this period.</p>;
  return (
    <ol className="an-journey">
      {steps.map((s, i) => (
        <li key={s.id} data-worst={s.id === worst ? '' : undefined}>
          <div className="an-journey-bar" aria-hidden><i style={{ height: `${Math.max(1.5, s.ofFirst * 100)}%` }} /></div>
          <p className="an-journey-v">{formatValue(s.v, 'count')}</p>
          <p className="an-journey-name">{s.label}</p>
          <p className="an-journey-lost">{i === 0 ? 'visits' : s.lost === 0 ? 'nobody left' : `${formatValue(s.lost, 'count')} left${s.id === worst ? ', the most' : ''}`}</p>
        </li>
      ))}
    </ol>
  );
}

/** The same numbers as a table, for reading, copying and screen readers. */
export function RowsTable({ rows, metric, dim, split, names, caption }: { rows: Row[]; metric: MetricId; dim: Dim; split?: Dim; names: ReadonlyMap<string, string>; caption: string }) {
  const unit = METRICS[metric].unit;
  const list = dim === 'day' ? [...rows].sort((a, b) => b.k.localeCompare(a.k)) : rows;
  const nameOf = (k: string) => (dim === 'weekhour' ? `${weekdayName(Number(k[0]))} ${hourName(Number(k.slice(2)))}` : keyName(dim, k, names));
  return (
    <div className="an-table" tabIndex={0} role="region" aria-label={caption}>
      <table>
        <thead><tr><th scope="col">{dim === 'day' ? 'Day' : 'Name'}</th>{split && <th scope="col">Split</th>}<th scope="col">{METRICS[metric].label}</th></tr></thead>
        <tbody>
          {list.map((r) => (
            <tr key={`${r.k}|${r.s}`}><th scope="row">{nameOf(r.k)}</th>{split && <td>{r.s === null ? '–' : keyName(split, r.s, names)}</td>}<td>{formatValue(r.v, unit)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
