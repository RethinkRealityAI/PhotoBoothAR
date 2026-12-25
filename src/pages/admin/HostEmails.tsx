/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /admin/host-emails: every email a new host can get, exactly as it will look,
 * the one switch that starts them, and what has gone out. The words and rules
 * live in supabase/functions/host-journey/journey.ts, shared with the sender.
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Loader2, Monitor, Send, Smartphone } from 'lucide-react';
import { AdminHeader, AdminNotice, AdminPage, RefreshButton } from './AdminChrome';
import Modal from '../../components/ui/Modal';
import Switch from '../../components/photoAi/Switch';
import { BeamyNote } from '../../components/magic/Magic';
import { useToast } from '../../components/ui/Toast';
import { buildEmail, sampleEvent, STEP_IDS, STEP_INFO, isStepId, type JourneySettings, type StepId } from '../../lib/hostJourney';
import { liveSource, type HostEmailSource, type NextEmail, type SentEmail } from '../../lib/hostJourney/client';

const CARD = 'glass-strong rounded-2xl p-4 sm:p-5 min-w-0';
const PILL = 'pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-4 font-sans text-[13px] font-medium text-brand-fg transition-colors hover:bg-white/[0.13] disabled:opacity-50';
const MAIN = 'pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-foil px-6 font-sans text-sm font-semibold text-[color:var(--on-accent)] glow-accent disabled:opacity-50';
const FIELD = 'min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.06] px-3.5 font-sans text-sm text-brand-fg outline-none placeholder:text-brand-muted/60 focus:border-[color:var(--color-accent)]/60 focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)]/30';

const title = (step: string): string => (isStepId(step) ? STEP_INFO[step].title : step);

function Preview({ step, address }: { step: StepId; address: string }) {
  const [wide, setWide] = useState(false);
  const mail = useMemo(() => buildEmail(step, {
    name: 'Ada', event: step === 'first_event' ? null : sampleEvent(step, Date.now()), address,
    unsubUrl: `${window.location.origin}/email-preferences`, assetBase: window.location.origin,
  }), [step, address]);
  return (
    <section className={`${CARD} flex min-h-0 flex-col`} aria-label="Email preview">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-sans text-[13px] text-brand-muted">{STEP_INFO[step].when}</p>
          <h2 className="mt-0.5 font-sans text-[15px] font-semibold leading-snug text-brand-fg">{mail.subject}</h2>
        </div>
        <button type="button" className={`${PILL} shrink-0 max-sm:hidden`} onClick={() => setWide((w) => !w)}>
          {wide ? <Smartphone className="h-4 w-4" aria-hidden /> : <Monitor className="h-4 w-4" aria-hidden />}
          {wide ? 'Phone' : 'Computer'}
        </button>
      </div>
      <iframe
        title={`${title(step)} email`}
        srcDoc={mail.html.replace('<head>', '<head><base target="_blank">')}
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        className={`mx-auto mt-4 h-[70vh] min-h-[440px] w-full rounded-2xl border border-white/10 bg-[#2B2977] transition-[max-width] duration-300 ${wide ? 'max-w-[760px]' : 'max-w-[400px]'}`}
      />
    </section>
  );
}

function StartDialog({ settings, onClose, onStart }: {
  settings: JourneySettings; onClose: () => void; onStart: (address: string) => Promise<boolean>;
}) {
  const [address, setAddress] = useState(settings.address);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const start = async () => {
    setBusy(true);
    const ok = await onStart(address.trim());
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title="Start the host emails?" onClose={onClose}>
      <p className="font-sans text-sm leading-relaxed text-brand-muted">
        {settings.since === null
          ? 'Only people who sign up, or create an event, from now on will get them. Nobody already here is written to.'
          : 'They carry on for everyone who joined since they were first switched on.'}
      </p>
      <label htmlFor={id} className="mt-4 block font-sans text-[13px] font-medium text-brand-fg">Business mailing address</label>
      <input id={id} className={`${FIELD} mt-1.5`} value={address} maxLength={200} autoComplete="street-address" placeholder="Street, city, postcode, country" onChange={(e) => setAddress(e.target.value)} />
      <p className="mt-1.5 font-sans text-[13px] leading-snug text-brand-muted">Shown at the bottom of each email. Anti-spam law in Canada and the US asks for one, and a PO box counts.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className={PILL} onClick={onClose}>Not yet</button>
        <button type="button" className={MAIN} disabled={busy || address.trim() === ''} onClick={() => void start()}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Start sending
        </button>
      </div>
    </Modal>
  );
}

function Activity({ sent, next, on }: { sent: SentEmail[] | null; next: NextEmail[] | null; on: boolean }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className={CARD}>
        <h2 className="font-sans text-[15px] font-semibold text-brand-fg">Going out next</h2>
        {next === null && <p role="alert" className="mt-3 font-sans text-sm text-amber-300">This list did not load. Refresh to try again.</p>}
        {next !== null && next.length === 0 && (
          <BeamyNote size="sm" className="py-6" title={on ? 'Nobody is due an email' : 'The emails are off'} body={on ? 'The next check is within half an hour.' : 'Switch them on and this shows who is next.'} />
        )}
        <ul className="mt-3 grid gap-2">
          {(next ?? []).map((n) => (
            <li key={`${n.email}-${n.step}`} className="rounded-xl bg-white/[0.05] px-3 py-2.5">
              <p className="truncate font-sans text-sm text-brand-fg">{n.email}</p>
              <p className="truncate font-sans text-[13px] text-brand-muted">{title(n.step)}{n.event ? `, ${n.event}` : ''}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className={CARD}>
        <h2 className="font-sans text-[15px] font-semibold text-brand-fg">Sent</h2>
        {sent === null && <p role="alert" className="mt-3 font-sans text-sm text-amber-300">This list did not load. Refresh to try again.</p>}
        {sent !== null && sent.length === 0 && <BeamyNote size="sm" className="py-6" title="Nothing sent yet" body="Every email a host gets is listed here." />}
        <ul className="mt-3 grid max-h-[60vh] gap-2 overflow-y-auto">
          {(sent ?? []).map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-xl bg-white/[0.05] px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-sans text-sm text-brand-fg">{s.to}</p>
                <p className="truncate font-sans text-[13px] text-brand-muted">{title(s.step)}, {new Date(s.at).toLocaleString()}</p>
              </div>
              <span className={`shrink-0 font-sans text-[13px] ${s.status === 'failed' ? 'text-amber-300' : 'text-[#5FD9A8]'}`} title={s.error ?? undefined}>
                {s.status === 'failed' ? 'Not sent' : s.status === 'sent' ? 'Sent' : 'Sending'}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function HostEmailsScreen({ source }: { source: HostEmailSource }) {
  const toast = useToast();
  const [settings, setSettings] = useState<JourneySettings | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [step, setStep] = useState<StepId>('welcome');
  const [tab, setTab] = useState<'emails' | 'activity'>('emails');
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<SentEmail[] | null>([]);
  const [next, setNext] = useState<NextEmail[] | null>([]);

  const load = useCallback(async () => {
    setState('loading');
    const s = await source.settings();
    setSettings(s);
    setState(s === null ? 'failed' : 'ready');
    if (s === null) return;
    const [a, b] = await Promise.all([source.sent(), s.on ? source.next() : Promise.resolve([])]);
    setSent(a);
    setNext(b);
  }, [source]);
  useEffect(() => { void load(); }, [load]);

  const save = async (s: JourneySettings, done: string): Promise<boolean> => {
    setBusy(true);
    const ok = await source.save(s);
    setBusy(false);
    if (!ok) { toast.push('That did not save. Try again.', 'error'); return false; }
    setSettings(s);
    toast.push(done, 'success');
    return true;
  };

  const test = async () => {
    setBusy(true);
    const to = await source.test(step);
    setBusy(false);
    if (to === null) toast.push('The test did not send. Check that the host-journey function is live.', 'error');
    else toast.push(`Sent to ${to}.`, 'success');
  };

  if (state === 'failed' || (settings === null && state !== 'loading')) {
    return <AdminPage><AdminNotice title="The host emails did not load" action={{ label: 'Try again', onClick: () => void load() }}>Check your connection and try again.</AdminNotice></AdminPage>;
  }
  const on = settings?.on ?? false;

  return (
    <AdminPage wide>
      <AdminHeader
        title="Host emails"
        subtitle="From sign-up to a first great event, and back for the next one."
        actions={<RefreshButton onClick={() => void load()} busy={state === 'loading'} />}
      />
      <div className={`${CARD} mb-4 flex flex-wrap items-center gap-x-4 gap-y-2`}>
        <Switch on={on} disabled={settings === null || busy} label="Send the host emails" onChange={(want) => {
          if (settings === null) return;
          if (want) setStarting(true);
          else void save({ ...settings, on: false }, 'Host emails are off.');
        }} />
        <div className="min-w-0 flex-1 basis-52">
          <p className="font-sans text-sm font-semibold text-brand-fg">{on ? 'Sending' : 'Off. Nobody is getting these'}</p>
          <p className="font-sans text-[13px] leading-snug text-brand-muted">
            {on && settings?.since ? `To hosts since ${new Date(settings.since).toLocaleDateString()}, up to ${settings.dailyMax} a day.` : 'Look through all seven first, then switch them on.'}
          </p>
        </div>
        <div role="group" aria-label="Show" className="flex gap-1 rounded-full border border-white/10 bg-white/[0.05] p-1">
          {(['emails', 'activity'] as const).map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
              className={`min-h-11 rounded-full px-4 font-sans text-[13px] font-medium transition-colors ${tab === t ? 'bg-white text-[#1C1A4C]' : 'text-brand-muted hover:text-brand-fg'}`}>
              {t === 'emails' ? 'The emails' : 'Activity'}
            </button>
          ))}
        </div>
      </div>

      {tab === 'activity' ? <Activity sent={sent} next={next} on={on} /> : (
        <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <div className="min-w-0">
            <ol className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] lg:grid lg:overflow-visible">
              {STEP_IDS.map((id, i) => (
                <li key={id} className="shrink-0">
                  <button type="button" aria-pressed={step === id} onClick={() => setStep(id)}
                    className={`pressable flex min-h-11 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-colors ${step === id ? 'border-[color:var(--color-accent)]/60 bg-white/[0.13]' : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.09]'}`}>
                    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full font-sans text-[13px] font-semibold ${step === id ? 'bg-white text-[#1C1A4C]' : 'bg-white/[0.09] text-brand-muted'}`}>{i + 1}</span>
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap font-sans text-sm font-semibold text-brand-fg">{STEP_INFO[id].title}</span>
                      <span className="hidden font-sans text-[13px] leading-snug text-brand-muted lg:block">{STEP_INFO[id].goal}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <button type="button" className={`${PILL} mt-3 w-full`} disabled={busy} onClick={() => void test()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}Send me this one
            </button>
          </div>
          <Preview step={step} address={settings?.address ?? ''} />
        </div>
      )}
      {starting && settings !== null && (
        <StartDialog settings={settings} onClose={() => setStarting(false)}
          onStart={(address) => save({ ...settings, on: true, address, since: settings.since ?? new Date().toISOString() }, 'Host emails are on.')} />
      )}
    </AdminPage>
  );
}

export default function AdminHostEmails() {
  return <HostEmailsScreen source={liveSource} />;
}
