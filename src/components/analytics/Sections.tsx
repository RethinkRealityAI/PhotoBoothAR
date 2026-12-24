/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The sections of /admin/analytics. Each opens with one sentence that says
 * what happened, then a strip of numbers over one large chart, then what
 * explains it.
 */
import { useState, type ReactNode } from 'react';
import { METRICS, type Dim, type MetricId } from '../../lib/analytics/catalog';
import { formatValue, funnelSteps, keyName, periodLabel, pulseSentence, rowsOf, totalOf, type Ask } from '../../lib/analytics/model';
import LivelyBeamy from '../magic/LivelyBeamy';
import { UsagePanel } from './UsagePanel';
import { Block, Chart, ChartBlock, Missing, SpecChart, Strip, stripAsks } from './parts';
import { useAnalytics, useAsks, type Results } from './store';

function Lead({ lead, rest }: { lead: ReactNode; rest?: ReactNode }) {
  return <p className="an-lead"><strong>{lead}</strong>{rest ? <>{' '}<span>{rest}</span></> : null}</p>;
}
const LeadGhost = () => <div className="an-lead-ghost" aria-label="Loading"><i /><i /></div>;

/** Strip + the chosen number over time, in one panel. */
function Hero({ metrics, chosen, onChoose, split, results, ready, stale, labels }: {
  metrics: readonly MetricId[]; chosen: MetricId; onChoose: (m: MetricId) => void; split?: Dim; results: Results; ready: boolean; stale: boolean;
  labels?: Partial<Record<MetricId, string>>;
}) {
  const { view } = useAnalytics();
  const ask = stripAsks(metrics, chosen, view.days, split).over;
  return (
    <div className="an-panel an-hero">
      <Strip metrics={metrics} results={results} ready={ready} value={chosen} onChange={onChoose} labels={labels} />
      <ChartBlock id="over" title={METRICS[chosen].label} note={METRICS[chosen].about} ask={ask} results={results} ready={ready} stale={stale} height={260} />
    </div>
  );
}

const PULSE = ['posts', 'posters', 'booth_visits', 'ai_cost', 'error_sessions'] as const;

export function Pulse() {
  const { view, setView, names } = useAnalytics();
  const chosen = view.metric;
  const strip = (PULSE as readonly MetricId[]).includes(chosen) ? PULSE : [chosen, ...PULSE.slice(0, 4)];
  const { results, ready, stale, failed } = useAsks({
    ...stripAsks(strip, chosen, view.days, chosen === 'posts' ? 'media' : undefined),
    events: { metric: 'posts', dim: 'event' },
    journey: { metric: 'guest_funnel', dim: 'step' },
  });
  const top = rowsOf(results.events)?.[0];
  const say = pulseSentence({
    days: view.days, posts: failed ? null : totalOf(results.posts, 'posts'), before: totalOf(results['posts.before'], 'posts'), posters: totalOf(results.posters, 'posters'),
    top: view.event === null && top ? { name: keyName('event', top.k, names), v: top.v ?? 0 } : null,
    eventName: view.event === null ? null : names.get(view.event) ?? view.event,
  });
  return (
    <>
      {ready ? <Lead {...say} /> : <LeadGhost />}
      <Hero metrics={strip} chosen={chosen} onChoose={(metric) => setView({ metric })} split={chosen === 'posts' ? 'media' : undefined} results={results} ready={ready} stale={stale}
        labels={{ posts: 'Posted', posters: 'Phones that posted' }} />
      <div className="an-panel an-pair">
        <ChartBlock id="events" title="Where they came from" note={view.event === null ? 'Choose an event to see only that one.' : undefined}
          ask={{ metric: 'posts', dim: 'event' }} results={results} ready={ready} stale={stale} onPick={view.event === null ? (event) => setView({ event }) : undefined} />
        <ChartBlock id="journey" title="From opening the booth to posting" note="Visits that reached each step, counted since Dec 10."
          ask={{ metric: 'guest_funnel', dim: 'step' }} results={results} ready={ready} stale={stale} />
      </div>
    </>
  );
}

const POSTING = ['posts', 'posters', 'clip_seconds', 'waiting_posts', 'send_failed'] as const;

export function Posting() {
  const { view, setView } = useAnalytics();
  const [chosen, setChosen] = useState<MetricId>('posts');
  const split = chosen === 'posts' ? 'media' : undefined;
  const { results, ready, stale } = useAsks({
    ...stripAsks(POSTING, chosen, view.days, split),
    journey: { metric: 'guest_funnel', dim: 'step' },
    events: { metric: 'posts', dim: 'event' },
    looks: { metric: 'posts', dim: 'look' },
    week: { metric: 'posts', dim: 'weekhour' },
  });
  const rows = rowsOf(results.journey);
  const f = rows === null ? null : funnelSteps(rows);
  const posts = totalOf(results.posts, 'posts');
  const posters = totalOf(results.posters, 'posters');
  const lost = f?.steps.find((s) => s.id === f.worst);
  const before = f && lost ? f.steps[f.steps.indexOf(lost) - 1] : undefined;
  return (
    <>
      {!ready ? <LeadGhost /> : f !== null && f.steps[0].v > 0 ? (
        <Lead
          lead={`${Math.round(f.steps[f.steps.length - 1].ofFirst * 100)} of 100 booth visits end in a post.`}
          rest={lost && before ? `The biggest loss is between “${before.label.toLowerCase()}” and “${lost.label.toLowerCase()}”: ${formatValue(lost.lost, 'count')} visits.` : undefined}
        />
      ) : (
        <Lead lead={`${formatValue(posts, 'count')} posted in ${periodLabel(view.days)}.`}
          rest={posts !== null && posters !== null && posters > 0 ? `About ${formatValue(Math.round(posts / posters), 'count')} from each phone.` : undefined} />
      )}
      <Hero metrics={POSTING} chosen={chosen} onChoose={setChosen} split={split} results={results} ready={ready} stale={stale} labels={{ posts: 'Posted' }} />
      <div className="an-panel">
        <ChartBlock id="journey" title="Where guests stop" note="Visits that reached each step, counted since Dec 10." ask={{ metric: 'guest_funnel', dim: 'step' }} results={results} ready={ready} stale={stale} />
      </div>
      <div className="an-panel an-pair">
        <ChartBlock id="week" title="When they post" note="In your own time zone." ask={{ metric: 'posts', dim: 'weekhour' }} results={results} ready={ready} stale={stale} />
        <ChartBlock id="looks" title="Looks in the shots" ask={{ metric: 'posts', dim: 'look' }} results={results} ready={ready} stale={stale} />
      </div>
      {view.event === null && (
        <div className="an-panel">
          <ChartBlock id="events" title="By event" note="Choose an event to see only that one." ask={{ metric: 'posts', dim: 'event' }} results={results} ready={ready} stale={stale} onPick={(event) => setView({ event })} take={8} />
        </div>
      )}
    </>
  );
}

const AI = ['ai_calls', 'ai_cost', 'ai_p95', 'ai_error_rate'] as const;
const PER_FEATURE = ['ai_calls', 'ai_cost', 'ai_p50', 'ai_errors'] as const;

export function Ai() {
  const { view, names } = useAnalytics();
  const [chosen, setChosen] = useState<MetricId>('ai_calls');
  const split: Dim | undefined = chosen === 'ai_calls' || chosen === 'ai_cost' ? 'feature' : undefined;
  const { results, ready, stale } = useAsks({
    ...stripAsks(AI, chosen, view.days, split),
    ...Object.fromEntries(PER_FEATURE.map((m) => [`f.${m}`, { metric: m, dim: 'feature' } satisfies Ask])),
    models: { metric: 'ai_calls', dim: 'model' },
    codes: { metric: 'ai_errors', dim: 'code' },
    unpriced: { metric: 'ai_unpriced', dim: 'total' },
    failures: { metric: 'ai_errors', dim: 'total' },
  });
  const calls = totalOf(results.ai_calls, 'ai_calls');
  const cost = totalOf(results.ai_cost, 'ai_cost');
  const failures = totalOf(results.failures, 'ai_errors');
  const unpriced = totalOf(results.unpriced, 'ai_unpriced');
  const byFeature = rowsOf(results['f.ai_calls']);
  const priciest = rowsOf(results['f.ai_cost'])?.find((r) => r.v !== null && r.v > 0);
  const cell = (m: MetricId, key: string) => formatValue(rowsOf(results[`f.${m}`])?.find((r) => r.k === key)?.v ?? (m === 'ai_errors' ? 0 : null), METRICS[m].unit);
  return (
    <>
      {!ready ? <LeadGhost /> : calls === null ? <Lead lead="The AI numbers did not load." /> : calls === 0 ? <Lead lead={`No AI calls in ${periodLabel(view.days)}.`} /> : (
        <Lead
          lead={cost === null ? `${formatValue(calls, 'count')} AI calls in ${periodLabel(view.days)}.` : `AI cost about ${formatValue(cost, 'usd')} in ${periodLabel(view.days)}.`}
          rest={[
            priciest && cost !== null && cost > 0 ? `${keyName('feature', priciest.k, names)} were ${Math.round(((priciest.v ?? 0) / cost) * 100)}% of it.` : '',
            failures === 0 ? 'Nothing failed.' : failures !== null ? `${formatValue(failures, 'count')} of ${formatValue(calls, 'count')} calls failed.` : '',
          ].filter(Boolean).join(' ')}
        />
      )}
      <Hero metrics={AI} chosen={chosen} onChoose={setChosen} split={split} results={results} ready={ready} stale={stale} labels={{ ai_calls: 'Calls', ai_cost: 'Cost, estimated', ai_p95: 'Slowest waits', ai_error_rate: 'Failed' }} />
      <div className="an-panel">
        <Block title="Feature by feature">
          {!ready ? <div className="an-ghost" /> : byFeature === null ? <Missing result={results['f.ai_calls']} /> : byFeature.length === 0 ? <p className="an-quiet">Nothing in this period.</p> : (
            <div className="an-table is-wide" tabIndex={0} role="region" aria-label="AI use by feature">
              <table>
                <thead><tr><th scope="col">Feature</th><th scope="col">Calls</th><th scope="col">Cost</th><th scope="col">Typical wait</th><th scope="col">Failed</th></tr></thead>
                <tbody>{byFeature.map((r) => (
                  <tr key={r.k}>
                    <th scope="row">{keyName('feature', r.k, names)}</th>
                    <td data-label="Calls">{formatValue(r.v, 'count')}</td><td data-label="Cost">{cell('ai_cost', r.k)}</td>
                    <td data-label="Typical wait">{cell('ai_p50', r.k)}</td><td data-label="Failed">{cell('ai_errors', r.k)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <p className="an-foot">
            Cost is worked out from Google’s list prices, not from a bill.
            {unpriced !== null && unpriced > 0 && ` ${formatValue(unpriced, 'count')} ${unpriced === 1 ? 'call has' : 'calls have'} no known price and ${unpriced === 1 ? 'is' : 'are'} left out, mostly 3D Props from Meshy.`}
            {' '}The library helpers in admin do not report their AI use yet.
          </p>
        </Block>
      </div>
      <div className="an-panel an-pair">
        <ChartBlock id="models" title="Models" ask={{ metric: 'ai_calls', dim: 'model' }} results={results} ready={ready} stale={stale} />
        <ChartBlock id="codes" title="What went wrong" ask={{ metric: 'ai_errors', dim: 'code' }} results={results} ready={ready} stale={stale} />
      </div>
    </>
  );
}

const HEALTH = ['error_sessions', 'recoveries', 'camera_trouble', 'tracker_failed', 'send_failed'] as const;

export function Health() {
  const { view, names } = useAnalytics();
  const [chosen, setChosen] = useState<MetricId>('error_sessions');
  const { results, ready, stale } = useAsks({
    ...stripAsks(HEALTH, chosen, view.days),
    visits: { metric: 'booth_visits', dim: 'total' },
    codes: { metric: 'error_sessions', dim: 'code' },
    browsers: { metric: 'error_sessions', dim: 'browser' },
    camera: { metric: 'camera_trouble', dim: 'code' },
    surfaces: { metric: 'error_sessions', dim: 'surface' },
  });
  const hit = totalOf(results.error_sessions, 'error_sessions');
  const visits = totalOf(results.visits, 'booth_visits');
  const worst = rowsOf(results.browsers)?.[0];
  return (
    <>
      {!ready ? <LeadGhost /> : (
        <Lead
          lead={hit === null ? 'The error reports did not load.' : hit === 0 ? `No visit met an error in ${periodLabel(view.days)}.` : `${formatValue(hit, 'count')} ${hit === 1 ? 'visit' : 'visits'} met an error in ${periodLabel(view.days)}.`}
          rest={hit ? [visits ? `Booths were opened ${formatValue(visits, 'count')} times.` : '', worst ? `${keyName('browser', worst.k, names)} had the most.` : ''].filter(Boolean).join(' ') : undefined}
        />
      )}
      <Hero metrics={HEALTH} chosen={chosen} onChoose={setChosen} results={results} ready={ready} stale={stale}
        labels={{ error_sessions: 'Visits with an error', tracker_failed: 'Tracking failures' }} />
      <div className="an-panel">
        <ChartBlock id="codes" title="What broke" note="By visits affected. Faults the booth repaired by itself are not in here." ask={{ metric: 'error_sessions', dim: 'code' }} results={results} ready={ready} stale={stale} take={8} />
      </div>
      <div className="an-panel an-pair is-three">
        <ChartBlock id="camera" title="Camera trouble" ask={{ metric: 'camera_trouble', dim: 'code' }} results={results} ready={ready} stale={stale} />
        <ChartBlock id="browsers" title="Browsers" ask={{ metric: 'error_sessions', dim: 'browser' }} results={results} ready={ready} stale={stale} />
        <ChartBlock id="surfaces" title="Pages" ask={{ metric: 'error_sessions', dim: 'surface' }} results={results} ready={ready} stale={stale} />
      </div>
    </>
  );
}

const GROWTH = ['events_created', 'hosts_joined', 'visitors', 'album_emails', 'cards'] as const;

export function Growth() {
  const { view } = useAnalytics();
  const [chosen, setChosen] = useState<MetricId>('events_created');
  const { results, ready, stale } = useAsks({
    ...stripAsks(GROWTH, chosen, view.days),
    kinds: { metric: 'events_created', dim: 'kind' },
    countries: { metric: 'visitors', dim: 'country' },
  });
  const made = totalOf(results.events_created, 'events_created');
  const hosts = totalOf(results.hosts_joined, 'hosts_joined');
  return (
    <>
      {!ready ? <LeadGhost /> : view.event !== null ? <Lead lead="Growth is about the whole platform." rest="Clear the event filter to see events and hosts." /> : (
        <Lead lead={made === null ? 'The growth numbers did not load.' : `${formatValue(made, 'count')} new ${made === 1 ? 'event' : 'events'} in ${periodLabel(view.days)}.`}
          rest={hosts !== null ? `${hosts === 0 ? 'No' : formatValue(hosts, 'count')} new ${hosts === 1 ? 'host' : 'hosts'} joined.` : undefined} />
      )}
      {view.event === null && (
        <>
          <Hero metrics={GROWTH} chosen={chosen} onChoose={setChosen} results={results} ready={ready} stale={stale} />
          <div className="an-panel an-pair">
            <ChartBlock id="kinds" title="Kinds of event" ask={{ metric: 'events_created', dim: 'kind' }} results={results} ready={ready} stale={stale} />
            <ChartBlock id="countries" title="Where visitors are" ask={{ metric: 'visitors', dim: 'country' }} results={results} ready={ready} stale={stale} />
          </div>
        </>
      )}
      <UsagePanel part="growth" />
    </>
  );
}

export function Capacity() {
  return <UsagePanel part="capacity" />;
}

export function Board() {
  const { pins, unpin } = useAnalytics();
  if (pins.length === 0) {
    return (
      <div className="an-panel an-empty">
        <LivelyBeamy><img src="/mascot/beamy-greet.webp" alt="" width={112} height={112} /></LivelyBeamy>
        <h2>Your own dashboard starts here</h2>
        <p>Press the pin on any chart, or ask Beamy for one: “Pin posts by hour for the last 30 days.” Everyone in admin sees this board.</p>
      </div>
    );
  }
  return (
    <>
      <Lead lead={`${pins.length} kept ${pins.length === 1 ? 'chart' : 'charts'}.`} rest="Each keeps its own dates and event, and always shows today’s numbers." />
      <div className="an-board">{pins.map((p) => <div key={p.id} className="an-panel"><SpecChart spec={p.spec} onRemove={() => void unpin(p.id)} /></div>)}</div>
    </>
  );
}
