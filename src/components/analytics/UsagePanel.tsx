/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The slower-moving half of /admin/analytics, from the admin-usage function.
 *   capacity: what we use against what we pay for (live connections, database
 *             connections, storage, bandwidth) and when to act, plus traffic.
 *   growth:   hosts by plan, purchases and Stripe.
 *
 * The thresholds and advice live in the pure lib/capacity.ts. A source whose
 * secret is missing says which secret and where to add it, never a zero.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, CircleHelp, ExternalLink, ShieldCheck, TriangleAlert } from 'lucide-react';
import { AdminNotice } from '../../pages/admin/AdminChrome';
import { formatCents, formatCount } from '../../lib/adminFormat';
import { adminPlanLabel } from '../../lib/plans';
import {
  capacitySignals, deadlineActions, formatPercent, formatStorage, monthlyUploadBytes, nightEstimate,
  paidConversion, paidPlanHosts, PLAN_LIMITS, POSTHOG_DASHBOARD_URL, POSTHOG_KEYS_URL, NETLIFY_TOKENS_URL,
  severityFor, STRIPE_DASHBOARD_URL, SUPABASE_SECRETS_URL, worstSeverity,
  type CapacitySignal, type Severity, type UsageReport,
} from '../../lib/capacity';
import { useAnalytics } from './store';

const TONE: Record<Severity, { ring: string; text: string; bar: string; Icon: typeof AlertTriangle; word: string }> = {
  critical: { ring: 'border-red-400/40 bg-red-500/[0.07]', text: 'text-red-300', bar: 'bg-red-400', Icon: TriangleAlert, word: 'Act now' },
  warning: { ring: 'border-amber-400/40 bg-amber-500/[0.06]', text: 'text-amber-300', bar: 'bg-amber-400', Icon: AlertTriangle, word: 'Plan it' },
  unknown: { ring: 'border-white/15 bg-white/[0.03]', text: 'text-brand-muted/70', bar: 'bg-white/30', Icon: CircleHelp, word: 'Not measured' },
  calm: { ring: 'border-white/10 bg-white/[0.02]', text: 'text-emerald-300/80', bar: 'bg-emerald-400/80', Icon: ShieldCheck, word: 'Fine' },
};

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline decoration-white/25 underline-offset-2 hover:text-brand-fg">
      {children}<ExternalLink className="w-3 h-3" aria-hidden />
    </a>
  );
}

function Panel({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="an-panel min-w-0 p-[18px] sm:p-6">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-sans text-sm font-semibold text-brand-fg">{title}</h2>
        {aside && <div className="font-sans text-[12px] text-brand-muted/70">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** One limit: label, status word + icon (never colour alone), bar, advice. */
function Fact({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="font-sans text-[12.5px] text-brand-muted/80">{label}</p>
      <p className="mt-1 break-words font-serif text-2xl font-semibold leading-none tabular-nums text-brand-fg">{value}</p>
      {sub && <p className="mt-1.5 font-sans text-[12px] text-brand-muted/75">{sub}</p>}
    </div>
  );
}

function Meter({ s }: { s: CapacitySignal }) {
  const tone = TONE[s.severity];
  const pct = s.ratio === null ? 0 : Math.min(100, Math.max(s.ratio > 0 ? 2 : 0, s.ratio * 100));
  return (
    <li className="border-t border-white/10 pt-4">
      <div className="flex items-start justify-between gap-3">
        <p className="font-sans text-[13px] font-medium text-brand-fg">{s.label}</p>
        <span className={`inline-flex shrink-0 items-center gap-1 font-sans text-[12px] ${tone.text}`}>
          <tone.Icon className="w-3.5 h-3.5" aria-hidden />{tone.word}
        </span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <div className="h-1.5 flex-1 rounded-full bg-white/10 overflow-hidden" role="meter" aria-label={s.label}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.ratio === null ? undefined : Math.round(s.ratio * 100)}>
          <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${pct}%` }} />
        </div>
        <p className="shrink-0 font-sans text-[12px] tabular-nums text-brand-fg">{formatPercent(s.ratio)}</p>
      </div>
      <p className="mt-1.5 font-sans text-[12px] text-brand-fg/90 tabular-nums">{s.value}</p>
      <p className="mt-1 font-sans text-[12px] leading-snug text-brand-muted/75">
        {s.advice}{s.href && <> <ExtLink href={s.href}>Open</ExtLink></>}
      </p>
    </li>
  );
}

/** Single-series daily columns. The title names the series; hover shows the day. */
function DailyBars({ days, label, format = formatCount, summary = 'total' }: {
  days: { day: string; value: number | null }[];
  label: string;
  format?: (n: number) => string;
  /** Counts add up across days; a daily peak does not, so it shows the highest. */
  summary?: 'total' | 'peak';
}) {
  const max = Math.max(1, ...days.map((d) => d.value ?? 0));
  const measured = days.filter((d) => d.value !== null);
  const total = summary === 'peak'
    ? Math.max(0, ...measured.map((d) => d.value ?? 0))
    : measured.reduce((s, d) => s + (d.value ?? 0), 0);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex items-baseline justify-between font-sans text-[12px] text-brand-muted/75">
        <span>{label}</span><span className="tabular-nums text-brand-fg/90">
          {measured.length === 0 ? 'not measured yet' : `${format(total)} ${summary === 'peak' ? 'highest' : 'total'}`}
        </span>
      </figcaption>
      <div className="flex h-24 items-end gap-[2px]" role="img" aria-label={`${label}: ${days.map((d) => `${d.day} ${d.value ?? 'not measured'}`).join(', ')}`}>
        {days.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end" title={`${d.day}: ${d.value === null ? 'not measured' : format(d.value)}`}>
            <div
              className={`w-full rounded-t-[4px] ${d.value === null ? 'bg-white/[0.06]' : 'bg-[color:var(--color-accent)]/80 group-hover:bg-[color:var(--color-accent)]'}`}
              style={{ height: d.value === null ? '100%' : `${Math.max(d.value > 0 ? 3 : 1, (d.value / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between font-sans text-[11.5px] text-brand-muted/60 tabular-nums">
        <span>{days[0]?.day.slice(5)}</span><span>{days[days.length - 1]?.day.slice(5)}</span>
      </div>
    </figure>
  );
}

function SetupNote({ needs, why, links }: { needs: string[]; why: string; links: { href: string; label: string }[] }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/15 p-4 font-sans text-[12px] text-brand-muted/80 leading-relaxed">
      <p className="text-brand-fg">Not connected yet</p>
      <p className="mt-1">{why}</p>
      <p className="mt-1">Add <code className="text-brand-fg">{needs.join(', ')}</code> to the Supabase function secrets, then refresh.</p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <ExtLink href={SUPABASE_SECRETS_URL}>Supabase secrets</ExtLink>
        {links.map((l) => <ExtLink key={l.href} href={l.href}>{l.label}</ExtLink>)}
      </p>
    </div>
  );
}

function sourceError(code: string): string {
  if (code.endsWith('_401') || code.endsWith('_403')) return 'The key was refused. It may be wrong, revoked, or missing a permission.';
  if (code === 'timeout') return 'It took too long to answer.';
  return 'It did not answer.';
}

function money(map: Record<string, number>): string {
  const entries = Object.entries(map).filter(([, v]) => v !== 0);
  if (entries.length === 0) return formatCents(0);
  return entries.map(([c, v]) => formatCents(v, c)).join(' · ');
}

function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// ── Tabs ──────────────────────────────────────────────────────────────────

function CapacityTab({ r, signals }: { r: UsageReport; signals: CapacitySignal[] }) {
  const [parties, setParties] = useState(15);
  const [guests, setGuests] = useState(30);
  const need = nightEstimate(parties, guests);
  const cap = PLAN_LIMITS.supabase.realtimeConnections;
  const needSeverity = severityFor(need / cap);
  const sampledSince = r.db.peaks.firstSampleAt;
  const days = r.db.daily;

  return (
    <div className="grid gap-4">
      <Panel title="Limits we pay for" aside={`Supabase ${PLAN_LIMITS.supabase.plan}, ${PLAN_LIMITS.supabase.compute} compute`}>
        <ul className="grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
          {signals.filter((s) => s.tab === 'capacity').map((s) => <Meter key={s.id} s={s} />)}
        </ul>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Busy-night planner" aside="for New Year’s Eve">
          <div className="grid grid-cols-2 gap-3">
            <label className="font-sans text-[12px] text-brand-muted/75">
              Parties at once
              <input type="number" min={0} max={2000} value={parties} onChange={(e) => setParties(Number(e.target.value) || 0)}
                className="mt-1 w-full min-h-11 rounded-xl border border-white/10 bg-white/[0.05] px-3 font-sans text-sm text-brand-fg tabular-nums" />
            </label>
            <label className="font-sans text-[12px] text-brand-muted/75">
              Guests online per party
              <input type="number" min={0} max={2000} value={guests} onChange={(e) => setGuests(Number(e.target.value) || 0)}
                className="mt-1 w-full min-h-11 rounded-xl border border-white/10 bg-white/[0.05] px-3 font-sans text-sm text-brand-fg tabular-nums" />
            </label>
          </div>
          <p className={`mt-3 font-sans text-sm ${TONE[needSeverity].text}`}>
            About {formatCount(need)} live connections ({formatPercent(need / cap)} of today’s {cap}).
          </p>
          <p className="mt-1 font-sans text-[12px] text-brand-muted/70 leading-snug">
            Counts each guest phone with the event open plus one big screen per party. Over {cap} with the spend cap on, the next guest cannot connect.
          </p>
        </Panel>
        <Panel title="Busiest" aside={sampledSince ? `sampled each minute since ${when(sampledSince)}` : 'sampling starts within a minute'}>
          <dl className="grid grid-cols-3 gap-3 font-sans">
            <div><dt className="text-[12px] text-brand-muted/70">Live channels</dt><dd className="text-lg text-brand-fg tabular-nums">{r.db.peaks.realtime?.value ?? '—'}</dd><dd className="text-[11.5px] text-brand-muted/60">{when(r.db.peaks.realtime?.at)}</dd></div>
            <div><dt className="text-[12px] text-brand-muted/70">DB connections</dt><dd className="text-lg text-brand-fg tabular-nums">{r.db.peaks.connections?.value ?? '—'}</dd><dd className="text-[11.5px] text-brand-muted/60">{when(r.db.peaks.connections?.at)}</dd></div>
            <div><dt className="text-[12px] text-brand-muted/70">Live events</dt><dd className="text-lg text-brand-fg tabular-nums">{r.db.peaks.liveEvents?.value ?? '—'}</dd><dd className="text-[11.5px] text-brand-muted/60">{when(r.db.peaks.liveEvents?.at)}</dd></div>
          </dl>
          <div className="mt-4">
            <DailyBars label="Peak live channels per day" summary="peak" days={days.map((d) => ({ day: d.day, value: d.peakRealtime }))} />
          </div>
        </Panel>
        <Panel title="Storage by bucket">
          <ul className="grid gap-1.5 font-sans text-[12px]">
            {r.db.buckets.map((b) => (
              <li key={b.bucket} className="flex justify-between gap-3">
                <span className="text-brand-fg">{b.bucket} <span className="text-brand-muted/60">· {formatCount(b.objects)} files</span></span>
                <span className="tabular-nums text-brand-fg/90">{formatStorage(b.bytes)}</span>
              </li>
            ))}
            <li className="mt-1 flex justify-between gap-3 border-t border-white/10 pt-1.5 text-brand-muted/75">
              <span>Guest uploads at this pace, per month</span>
              <span className="tabular-nums">{formatStorage(monthlyUploadBytes(r.db))}</span>
            </li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function HostsTab({ r }: { r: UsageReport }) {
  const h = r.db.hosts;
  const plans = Object.entries(h.byPlan).sort((a, b) => b[1] - a[1]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Hosts by plan" aside={`${paidPlanHosts(h.byPlan)} on a paid plan now`}>
        <ul className="grid gap-1.5 font-sans text-[12px]">
          {plans.map(([tier, n]) => (
            <li key={tier} className="flex justify-between"><span className="text-brand-fg">{adminPlanLabel(tier)}</span><span className="tabular-nums text-brand-fg/90">{formatCount(n)}</span></li>
          ))}
          <li className="mt-1 flex justify-between gap-3 border-t border-white/10 pt-1.5 text-brand-muted/75">
            <span>Hosts with an event who have paid</span><span className="tabular-nums">{h.paidOrgs} of {h.withEvent} ({formatPercent(paidConversion(h))})</span>
          </li>
        </ul>
      </Panel>
      <Panel title="Purchases" aside="from our own orders table">
        <ul className="grid gap-1.5 font-sans text-[12px]">
          <li className="flex justify-between"><span className="text-brand-fg">Event plans bought</span><span className="tabular-nums">{formatCount(h.eventPlansPurchased)}</span></li>
          <li className="flex justify-between"><span className="text-brand-fg">Subscriptions running</span><span className="tabular-nums">{formatCount(h.activeSubscriptions)}</span></li>
          <li className="flex justify-between"><span className="text-brand-fg">Hosts who paid this period</span><span className="tabular-nums">{formatCount(h.paidOrgsInPeriod)}</span></li>
          <li className="flex justify-between text-brand-muted/75"><span>All events, all time</span><span className="tabular-nums">{formatCount(r.db.totals.events)} · {formatCount(r.db.totals.posts)} posts</span></li>
        </ul>
      </Panel>
    </div>
  );
}

function MoneyTab({ r }: { r: UsageReport }) {
  const o = r.db.orders;
  const s = r.stripe;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Paid orders" aside="recorded by our Stripe webhook">
        {o.paidCount === 0 ? (
          <p className="font-sans text-[12px] text-brand-muted/80 leading-relaxed">No paid orders yet. Every Event Pass, Plus renewal and credit pack lands here as soon as a customer pays with live keys.</p>
        ) : (
          <div className="grid gap-3 grid-cols-2">
            <Fact label={`Last ${r.db.days} days`} value={money(o.byCurrencyInPeriod)} sub={`${o.paidCountInPeriod} orders`} />
            <Fact label="All time" value={money(o.byCurrency)} sub={`${o.paidCount} orders, refunds excluded`} />
          </div>
        )}
      </Panel>
      <Panel title="Stripe" aside={<ExtLink href={STRIPE_DASHBOARD_URL}>Open Stripe</ExtLink>}>
        {s.status === 'not_configured' ? (
          <SetupNote needs={s.needs} why="Stripe shows the balance, monthly recurring revenue and recent charges." links={[]} />
        ) : s.status === 'error' ? (
          <p className="font-sans text-[12px] text-amber-300">Couldn’t read Stripe. {sourceError(s.code)}</p>
        ) : (
          <>
            {s.mode !== 'live' && (
              <p className="mb-3 rounded-xl border border-amber-400/40 bg-amber-500/[0.06] px-3 py-2 font-sans text-[12px] text-amber-200">
                <AlertTriangle className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden />
                Test mode: these are sandbox numbers, not real money. Live keys are still the launch gate.
              </p>
            )}
            <div className="grid gap-3 grid-cols-2">
              <Fact label="Recurring per month" value={money(s.mrrByCurrency)} sub={`${s.activeSubscriptions}${s.subscriptionsCapped ? '+' : ''} active subscriptions`} />
              <Fact label={`Charges, last ${r.db.days} days`} value={money(s.chargesInPeriod.netByCurrency)} sub={`${s.chargesInPeriod.count}${s.chargesInPeriod.capped ? '+' : ''} paid, after refunds`} />
              <Fact label="Available to pay out" value={money(Object.fromEntries(s.balance.available.map((b) => [b.currency, b.amount])))} />
              <Fact label="Pending" value={money(Object.fromEntries(s.balance.pending.map((b) => [b.currency, b.amount])))} />
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

function TrafficTab({ r, signals }: { r: UsageReport; signals: CapacitySignal[] }) {
  const p = r.posthog;
  const n = r.netlify;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Panel title="Visitors (PostHog)" aside={<ExtLink href={POSTHOG_DASHBOARD_URL}>Booth health dashboard</ExtLink>}>
        {p.status === 'not_configured' ? (
          <SetupNote needs={p.needs} why="PostHog gives visitors per day and the busiest 5 minutes, the best early signal for live-connection load. Create a personal API key with the Query read scope."
            links={[{ href: POSTHOG_KEYS_URL, label: 'Create a PostHog key' }]} />
        ) : p.status === 'error' ? (
          <p className="font-sans text-[12px] text-amber-300">Couldn’t read PostHog. {sourceError(p.code)}</p>
        ) : (
          <>
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 mb-4">
              <Fact label="People" value={formatCount(p.visitorsInPeriod)} sub={`last ${r.db.days} days`} />
              <Fact label="Busiest 5 minutes" value={formatCount(p.peakSessions5m)} sub={p.peakAt ? when(p.peakAt) : 'sessions'} />
              <Fact label="Online now" value={formatCount(p.sessionsNow)} sub="sessions, last 5 min" />
              <Fact label="Booths opened" value={formatCount(p.daily.reduce((s, d) => s + d.booths, 0))} />
            </div>
            <DailyBars label="People per day" days={p.daily.map((d) => ({ day: d.day, value: d.visitors }))} />
          </>
        )}
      </Panel>
      <div className="grid gap-4 content-start">
        <Panel title="Bandwidth and analytics limits">
          {n.status === 'not_configured' && (
            <div className="mb-3">
              <SetupNote needs={n.needs} why="Netlify reports bandwidth used this billing period. Its free-standing token is read-only enough for this."
                links={[{ href: NETLIFY_TOKENS_URL, label: 'Create a Netlify token' }]} />
            </div>
          )}
          {n.status === 'error' && <p className="mb-3 font-sans text-[12px] text-amber-300">Couldn’t read Netlify. {sourceError(n.code)}</p>}
          <ul className="grid gap-2.5">
            {signals.filter((s) => s.tab === 'traffic').map((s) => <Meter key={s.id} s={s} />)}
          </ul>
          {n.status === 'ok' && n.periodEnd && (
            <p className="mt-2 font-sans text-[12px] text-brand-muted/65">Netlify period ends {when(n.periodEnd)}.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}

// ── The panel ─────────────────────────────────────────────────────────────

/** What needs doing before the numbers underneath are worth reading. */
function ActOn({ signals }: { signals: CapacitySignal[] }) {
  const actions = useMemo(() => deadlineActions(new Date()), []);
  const urgent = signals.filter((s) => s.severity === 'critical' || s.severity === 'warning');
  const n = urgent.length + actions.length;
  return (
    <section aria-label="Act on">
      <p className="an-lead">
        <strong>{n === 0 ? 'Nothing needs action.' : `${n} ${n === 1 ? 'thing needs' : 'things need'} attention.`}</strong>
        {worstSeverity([...urgent, ...actions]) === 'calm' && <> <span>Every measured limit is under 60%.</span></>}
      </p>
      {n > 0 && (
        <ul className="mt-4 grid gap-2.5 md:grid-cols-2">
          {actions.map((a) => {
            const tone = TONE[a.severity];
            return (
              <li key={a.id} className={`rounded-2xl border p-3.5 ${tone.ring}`}>
                <p className={`flex items-center gap-1.5 font-sans text-[13px] font-medium ${tone.text}`}>
                  <tone.Icon className="w-4 h-4 shrink-0" aria-hidden />{a.title}
                </p>
                <p className="mt-1 font-sans text-[12px] leading-snug text-brand-muted/80">
                  {a.detail} <ExtLink href={a.href}>Supabase billing</ExtLink>
                </p>
              </li>
            );
          })}
          {urgent.map((s) => {
            const tone = TONE[s.severity];
            return (
              <li key={s.id} className={`rounded-2xl border p-3.5 ${tone.ring}`}>
                <p className={`flex items-center gap-1.5 font-sans text-[13px] font-medium ${tone.text}`}>
                  <tone.Icon className="w-4 h-4 shrink-0" aria-hidden />{s.label}: {s.value}
                </p>
                <p className="mt-1 font-sans text-[12px] leading-snug text-brand-muted/80">{s.advice}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function UsagePanel({ part }: { part: 'capacity' | 'growth' }) {
  const { view, source, now, busy, refresh } = useAnalytics();
  // the usage function answers for 7 to 90 days
  const days = Math.max(7, Math.min(90, view.days));
  const [state, setState] = useState<{ report: UsageReport | null; failed: boolean }>({ report: null, failed: false });

  useEffect(() => {
    let alive = true;
    busy(1);
    void source.usage(days).then((res) => {
      busy(-1);
      if (alive) setState((old) => ({ report: res.data ?? old.report, failed: res.data === null }));
    });
    return () => { alive = false; };
  }, [source, days, now, busy]);

  const { report, failed } = state;
  const signals = useMemo(() => (report ? capacitySignals(report) : []), [report]);

  if (failed && !report) {
    return (
      <AdminNotice title="Couldn’t load usage" action={{ label: 'Try again', onClick: refresh }}>
        The usage service didn’t answer. Nothing here means nothing is wrong; it means we couldn’t ask.
      </AdminNotice>
    );
  }
  if (!report) return <div className="an-ghost is-tall" aria-label="Loading" />;
  return part === 'growth' ? (
    <><HostsTab r={report} /><MoneyTab r={report} /></>
  ) : (
    <><ActOn signals={signals} /><CapacityTab r={report} signals={signals} /><TrafficTab r={report} signals={signals} /></>
  );
}
