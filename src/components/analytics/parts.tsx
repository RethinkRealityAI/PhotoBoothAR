/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The analytics page's building blocks: a chart with its title and tools, the
 * strip of headline numbers, and the honest states (loading, nothing, could
 * not read, not connected).
 */
import { useId, useState, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, ExternalLink, Pin as PinIcon, Table2, Trash2 } from 'lucide-react';
import { METRICS, naturalForm, type ChartSpec, type Dim, type Form, type MetricId, type QueryResult } from '../../lib/analytics/catalog';
import { changeOf, formatValue, rowsOf, specOf, specScope, totalOf, type Ask } from '../../lib/analytics/model';
import { POSTHOG_KEYS_URL, SUPABASE_SECRETS_URL } from '../../lib/capacity';
import { Journey, RankList, RowsTable, TimeChart, WeekGrid } from './charts';
import { useAnalytics, useAsks, type Results } from './store';

export function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="an-link">{children}<ExternalLink aria-hidden /></a>;
}

/** Why an answer is missing, and what to do about it. */
export function Missing({ result }: { result: QueryResult | undefined }) {
  const { refresh } = useAnalytics();
  if (result !== undefined && 'error' in result && result.error === 'not_configured') {
    return (
      <p className="an-quiet">
        This comes from PostHog, which is not connected here yet. <OutLink href={POSTHOG_KEYS_URL}>Create a key with Query read</OutLink> and
        save it as {result.needs?.join(', ')} in <OutLink href={SUPABASE_SECRETS_URL}>Supabase secrets</OutLink>.
      </p>
    );
  }
  return <p className="an-quiet">This did not load. <button type="button" className="an-link" onClick={refresh}>Try again</button></p>;
}

const Ghost = ({ tall }: { tall?: boolean }) => <div className={`an-ghost ${tall ? 'is-tall' : ''}`} aria-label="Loading" />;

export function Block({ title, note, tools, children, className = '' }: { title: ReactNode; note?: ReactNode; tools?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section className={`an-block ${className}`} aria-labelledby={id}>
      <header>
        <div><h2 id={id}>{title}</h2>{note && <p>{note}</p>}</div>
        {tools && <div className="an-tools">{tools}</div>}
      </header>
      {children}
    </section>
  );
}

/** Which slice of the page's filters a chart uses; a kept chart has its own. */
type Scope = { days: number; event: string | null; tests: boolean };

export function Chart({ ask, form, result, ready, stale, scope, title, onPick, take, height, table }: {
  ask: Ask; form: Form; result: QueryResult | undefined; ready: boolean; stale: boolean; scope: Scope; title: string;
  onPick?: (key: string) => void; take?: number; height?: number; table: boolean;
}) {
  const { now, tz, names } = useAnalytics();
  const rows = rowsOf(result);
  if (!ready) return <Ghost tall={form === 'bars' && ask.dim === 'day'} />;
  if (rows === null) return <Missing result={result} />;
  const body = (() => {
    if (table && ask.dim !== 'total') return <RowsTable rows={rows} metric={ask.metric} dim={ask.dim} split={ask.split} names={names} caption={title} />;
    if (ask.metric === 'guest_funnel') return <Journey rows={rows} />;
    if (form === 'number') return <p className="an-big">{formatValue(totalOf(result, ask.metric), METRICS[ask.metric].unit)}</p>;
    if (form === 'heatmap') return <WeekGrid rows={rows} metric={ask.metric} />;
    if (ask.dim === 'day' || ask.dim === 'hour') {
      return (
        <TimeChart rows={rows} metric={ask.metric} days={ask.dim === 'hour' ? 1 : scope.days} now={now} tz={tz} form={form === 'line' ? 'line' : 'bars'}
          split={ask.split} names={names} height={height} label={title} />
      );
    }
    return <RankList rows={rows} metric={ask.metric} dim={ask.dim} names={names} onPick={onPick} take={take} />;
  })();
  return <div className="an-fade" data-stale={stale ? '' : undefined}>{body}</div>;
}

function Tool({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="an-tool" aria-label={label} title={label} aria-pressed={on} onClick={onClick}>{children}</button>;
}

/** A chart with its title, a table switch and a pin. The usual way to show one. */
export function ChartBlock({ title, note, ask, results, id, ready, stale, form, onPick, take, height, className }: {
  title: string; note?: ReactNode; ask: Ask; results: Results; id: string; ready: boolean; stale: boolean; form?: Form;
  onPick?: (key: string) => void; take?: number; height?: number; className?: string;
}) {
  const { view, pin } = useAnalytics();
  const [table, setTable] = useState(false);
  const drawn = form ?? naturalForm(ask.metric, ask.dim);
  return (
    <Block
      title={title} note={note} className={className}
      tools={(
        <>
          <Tool label={table ? 'Show the chart' : 'Show as a table'} on={table} onClick={() => setTable((v) => !v)}><Table2 aria-hidden /></Tool>
          <Tool label="Keep on the board" onClick={() => void pin(specOf(ask, title, view, drawn))}><PinIcon aria-hidden /></Tool>
        </>
      )}
    >
      <Chart ask={ask} form={drawn} result={results[id]} ready={ready} stale={stale} scope={view} title={title} onPick={onPick} take={take} height={height} table={table} />
    </Block>
  );
}

/** A chart that stands on its own spec: kept on the board, or drawn by Beamy. */
export function SpecChart({ spec, onRemove, onKeep, height = 200 }: { spec: ChartSpec; onRemove?: () => void; onKeep?: () => void; height?: number }) {
  const { names } = useAnalytics();
  const [table, setTable] = useState(false);
  const hourly = spec.dim === 'day' && spec.days === 1;
  const ask: Ask = { metric: spec.metric, dim: hourly ? 'hour' : spec.dim, ...(spec.split && !hourly ? { split: spec.split } : {}), days: spec.days };
  const scope: Scope = { days: spec.days, event: spec.event ?? null, tests: spec.tests === true };
  const { results, ready, stale } = useAsks({ c: ask }, scope);
  return (
    <Block
      title={spec.title} note={specScope(spec, names)}
      tools={(
        <>
          {spec.dim !== 'total' && <Tool label={table ? 'Show the chart' : 'Show as a table'} on={table} onClick={() => setTable((v) => !v)}><Table2 aria-hidden /></Tool>}
          {onKeep && <Tool label="Keep on the board" onClick={onKeep}><PinIcon aria-hidden /></Tool>}
          {onRemove && <Tool label={`Remove ${spec.title}`} onClick={onRemove}><Trash2 aria-hidden /></Tool>}
        </>
      )}
    >
      <Chart ask={ask} form={hourly ? 'bars' : spec.form} result={results.c} ready={ready} stale={stale} scope={scope} title={spec.title} table={table} height={height} />
    </Block>
  );
}

function Moved({ now, before, metric }: { now: number | null; before: number | null; metric: MetricId }) {
  const c = changeOf(now, before, metric);
  if (c === null) return <span className="an-moved">&nbsp;</span>;
  const unit = METRICS[metric].unit;
  if (c.way === 'same') return <span className="an-moved">same as before</span>;
  const Icon = c.way === 'down' ? ArrowDownRight : ArrowUpRight;
  return (
    <span className="an-moved" data-tone={c.tone}>
      <Icon aria-hidden />
      <span className="sr-only">{c.way === 'down' ? 'Down' : 'Up'}{c.tone === 'bad' ? ', worse' : c.tone === 'good' ? ', better' : ''} </span>
      {c.size !== '' && <b>{c.size}</b>} from {formatValue(before, unit, true)}
    </span>
  );
}

/**
 * The headline numbers in one divided strip. Each is a tab: it changes the
 * large chart underneath, so a number is never far from its history.
 */
export function Strip({ metrics, results, ready, value, onChange, labels = {} }: {
  metrics: readonly MetricId[]; results: Results; ready: boolean; value: MetricId; onChange: (m: MetricId) => void; labels?: Partial<Record<MetricId, string>>;
}) {
  return (
    <div className="an-strip" role="group" aria-label="Headline numbers. Choose one to see it over time.">
      {metrics.map((m) => {
        const r = results[m];
        const unconnected = r !== undefined && 'error' in r;
        const now = totalOf(r, m);
        return (
          <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)} title={METRICS[m].about}>
            <span className="an-strip-label">{labels[m] ?? METRICS[m].label}</span>
            <span className="an-strip-v">{!ready ? <i className="an-ghost-v" /> : unconnected ? '–' : formatValue(now, METRICS[m].unit, true)}</span>
            {!ready ? <span className="an-moved">&nbsp;</span>
              : unconnected ? <span className="an-moved">{'error' in r && r.error === 'not_configured' ? 'not connected' : 'did not load'}</span>
                : <Moved now={now} before={totalOf(results[`${m}.before`], m)} metric={m} />}
          </button>
        );
      })}
    </div>
  );
}

/** The asks behind a strip and its chart. */
export function stripAsks(metrics: readonly MetricId[], chosen: MetricId, days: number, split?: Dim): Record<string, Ask> {
  const asks: Record<string, Ask> = {};
  for (const m of metrics) {
    asks[m] = { metric: m, dim: 'total' };
    asks[`${m}.before`] = { metric: m, dim: 'total', before: true };
  }
  asks.over = { metric: chosen, dim: days === 1 ? 'hour' : 'day', ...(split && days !== 1 && (METRICS[chosen].dims as readonly Dim[]).includes(split) ? { split } : {}) };
  return asks;
}
