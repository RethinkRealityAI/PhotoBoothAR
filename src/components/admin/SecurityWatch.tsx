/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /admin: the security watch. What the last hour looks like next to the limits
 * that set off an alert, the alerts so far, and a test alert that travels the
 * whole way to the inbox.
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { formatCount } from '../../lib/adminFormat';
import {
  alertCopy, alertPath, byPressure, emailLine, readSecurityStatus, watchHeadline, watchState, type SecurityStatus,
} from '../../lib/securityWatch';
import { useToast } from '../ui/Toast';

type State = { phase: 'loading' } | { phase: 'error' } | { phase: 'ready'; status: SecurityStatus; at: number };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function SecurityWatch() {
  const toast = useToast();
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('security_status');
    const status = error ? null : readSecurityStatus(data);
    if (status === null) {
      console.error('[SecurityWatch] read', error ?? 'unexpected answer');
      setState({ phase: 'error' });
      return;
    }
    setState({ phase: 'ready', status, at: Date.now() });
  }, []);
  useEffect(() => { void load(); }, [load]);

  const test = async () => {
    setTesting(true);
    const { error } = await supabase.rpc('security_test_alert');
    setTesting(false);
    if (error) {
      toast.push(/already/.test(error.message)
        ? 'A test alert is already on its way.'
        : 'Couldn’t start the test alert. Try again in a minute.', 'error');
      return;
    }
    toast.push('Test alert started. The email should arrive within five minutes.', 'success');
    void load();
  };

  if (state.phase === 'loading') return <div className="mt-8 h-40 glass rounded-3xl motion-safe:animate-pulse" />;

  if (state.phase === 'error') {
    return (
      <section className="liquid-glass mt-8 flex flex-wrap items-center gap-4 rounded-3xl p-5" aria-label="Security watch">
        <p className="min-w-[14rem] flex-1 font-sans text-sm text-brand-fg">Couldn’t load the security watch, so this page can’t say whether anything is wrong.</p>
        <button type="button" onClick={() => void load()} className="pressable liquid-glass min-h-11 rounded-full px-5 font-sans text-sm text-brand-fg">Try again</button>
      </section>
    );
  }

  const { status, at } = state;
  const calm = watchState(status, at) === 'calm';
  const Icon = calm ? ShieldCheck : ShieldAlert;

  return (
    <section className="liquid-glass mt-8 rounded-3xl p-5 sm:p-6" aria-labelledby="security-watch">
      <div className="flex flex-wrap items-center gap-4">
        <Icon aria-hidden className={`h-6 w-6 shrink-0 ${calm ? 'text-emerald-300/80' : 'text-amber-300'}`} />
        <div className="min-w-[14rem] flex-1">
          <h2 id="security-watch" className="font-serif text-lg font-semibold text-brand-fg">Security watch</h2>
          <p className="font-sans text-[13px] text-brand-muted/80">{watchHeadline(status, at)}</p>
        </div>
        <button
          type="button" onClick={() => void test()} disabled={testing}
          className="pressable liquid-glass inline-flex min-h-11 items-center gap-2 rounded-full px-5 font-sans text-sm text-brand-fg disabled:opacity-60"
        >
          {testing && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
          Send a test alert
        </button>
      </div>

      <dl className="mt-5 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {byPressure(status.readings).map((r) => {
          const over = r.reading >= r.limit;
          return (
            <div key={r.kind} className="flex items-baseline justify-between gap-3 border-t border-white/10 py-2.5">
              <dt className="min-w-0 font-sans text-[13px] text-brand-muted/85">{alertCopy(r.kind).label}</dt>
              <dd className={`shrink-0 font-sans text-[13px] tabular-nums ${over ? 'font-semibold text-amber-300' : 'text-brand-fg'}`}>
                {formatCount(r.reading)} <span className="font-normal text-brand-muted/70">of {formatCount(r.limit)}</span>
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-2 font-sans text-[12px] text-brand-muted/70">The last hour, next to the number that sends you an email.</p>

      {status.alerts.length > 0 && (
        <>
          <h3 className="mt-6 font-sans text-sm font-semibold text-brand-fg">Alerts</h3>
          <ul className="mt-1">
            {status.alerts.slice(0, 6).map((a) => (
              <li key={a.id} className="border-t border-white/10">
                <Link to={alertPath(a.kind)} className="flex min-h-11 flex-wrap items-baseline justify-between gap-x-4 py-2.5 font-sans text-[13px] text-brand-fg hover:text-[color:var(--color-accent)]">
                  <span>{alertCopy(a.kind).title}</span>
                  <span className="text-brand-muted/75">{when(a.createdAt)}. {emailLine(a)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
