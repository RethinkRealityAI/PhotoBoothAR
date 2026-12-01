/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /host/new — the quick win. A host names the event and that is all: the event
 * is created, dressed in the default booth (lib/wizard/defaultBooth) and taken
 * live, and the next screen is its link and QR. Customising (colours, photo,
 * Looks, challenges, keepsakes) is the wizard, offered after and never required.
 * The full step-by-step setup is one link away at /host/new/full.
 *
 * The first-run card on /host uses the same one field (QuickCreateForm) and
 * hands the name to this page as router state, so creation happens in ONE place.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Camera, Check, LayoutGrid, Loader2, Monitor, RefreshCw, Wand2 } from 'lucide-react';
import { useSession } from '../../../lib/auth';
import { usePageTitle } from '../../../lib/usePageTitle';
import { goLiveResult } from '../../../lib/host';
import { FREE_EVENT_USED_MESSAGE } from '../../../lib/plans';
import { UpgradeModal } from '../UpgradeCard';
import { quickCreateEvent, setUpDefaultBooth, type WizardEvent } from '../../../lib/wizard/wizardApi';
import { countPicks } from '../../../lib/wizard/defaultBooth';
import { DEFAULT_KIT_ID, eventKitById, kitPicks, type EventKit, type EventKitId } from '../../../lib/wizard/eventKits';
import { setupPath } from '../../../lib/wizard/wizardModel';
import { facePaintThumbDataUrl } from '../../../components/studio/FacePaintBuilder';
import ShareActions from '../../../components/host/ShareActions';
import QuickCreateForm, { QUICK_NAME_MAX } from '../../../components/host/QuickCreateForm';
import beamyCutout from '../../../assets/sales/beamy.webp';

const NAME_MAX = QUICK_NAME_MAX;

type Phase =
  | { k: 'name'; error: string | null }
  | { k: 'creating'; name: string; kit: EventKit }
  | { k: 'setup'; ev: WizardEvent; kit: EventKit }
  | { k: 'ready'; ev: WizardEvent; live: boolean; freeEventUsed: boolean; looksFailures: number };

const errorText = (code: string | null): string =>
  code === 'unauthorized' ? 'Your session expired. Sign in again and retry.'
    : code === 'network' ? 'You seem to be offline. Check your connection and try again.'
      : 'We couldn’t create your event. Please try again.';

export default function QuickCreate() {
  const { session, loading } = useSession();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  usePageTitle('New event — Beamwall');
  const [phase, setPhase] = useState<Phase>({ k: 'name', error: null });
  const started = useRef(false);

  const run = async (name: string, kitId: EventKitId) => {
    if (started.current) return;
    started.current = true;
    const kit = eventKitById(kitId);
    setPhase({ k: 'creating', name, kit });
    const res = await quickCreateEvent(name, kit);
    if (!res.ev) {
      started.current = false;
      setPhase({ k: 'name', error: errorText(res.error) });
      return;
    }
    setPhase({ k: 'setup', ev: res.ev, kit });
    const booth = await setUpDefaultBooth(res.ev, kit, facePaintThumbDataUrl);
    setPhase({ k: 'ready', ev: booth.ev, live: booth.live, freeEventUsed: booth.freeEventUsed, looksFailures: booth.looksFailures });
  };

  // A name typed on the /host first-run card arrives as router state: start
  // straight away, once, and drop the state so a reload does not create twice.
  const handed = state as { quickName?: unknown; quickKit?: unknown } | null;
  const handedName = handed?.quickName;
  const handedKit = eventKitById(handed?.quickKit ?? DEFAULT_KIT_ID).id;
  useEffect(() => {
    if (!session || typeof handedName !== 'string' || handedName.trim() === '') return;
    navigate(pathname, { replace: true, state: null });
    void run(handedName.trim().slice(0, NAME_MAX), handedKit);
  }, [session, handedName, handedKit]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!loading && !session) return <Navigate to="/login" replace state={{ from: pathname }} />;

  return (
    <div data-platform className="min-h-dvh app-bg text-brand-fg flex flex-col">
      <header className="flex items-center justify-between px-4 sm:px-8 pt-5">
        <Link to="/host" className="text-[14px] text-brand-muted hover:text-brand-fg min-h-11 inline-flex items-center">← My events</Link>
      </header>
      <main className="flex-1 flex items-start sm:items-center justify-center px-4 py-8 sm:py-12">
        {loading ? (
          <Loader2 className="h-6 w-6 animate-spin text-white/80" aria-label="Loading" />
        ) : phase.k === 'ready' ? (
          <Ready ev={phase.ev} live={phase.live} freeEventUsed={phase.freeEventUsed} looksFailures={phase.looksFailures} onLive={(ev) => setPhase({ ...phase, ev, live: true, freeEventUsed: false })} />
        ) : phase.k === 'name' ? (
          <section aria-labelledby="qc-title" className="liquid-glass rounded-[28px] w-full max-w-xl px-6 py-9 sm:p-11 text-center">
            <img src={beamyCutout} alt="" aria-hidden className="mx-auto mb-3 h-24 w-auto drop-shadow-[0_16px_26px_rgba(10,8,40,0.5)]" />
            <h1 id="qc-title" className="font-serif text-[30px] sm:text-[34px] leading-tight mb-2">Name your event. That’s it.</h1>
            <p className="text-[15px] text-brand-muted leading-relaxed mb-7">
              You get a live photo booth, a QR code and a live wall straight away. Make it yours whenever you like.
            </p>
            <QuickCreateForm onSubmit={(n, kit) => void run(n, kit)} error={phase.error} />
            <p className="mt-6 text-[13.5px] text-brand-muted">
              Rather set everything up first?{' '}
              <Link to="/host/new/full" className="underline underline-offset-2 text-brand-fg">Use the step-by-step setup</Link>
            </p>
          </section>
        ) : (
          <section aria-live="polite" className="liquid-glass rounded-[28px] w-full max-w-xl px-6 py-12 sm:p-12 text-center">
            <Loader2 className="mx-auto mb-5 h-8 w-8 animate-spin text-[color:var(--color-accent)]" aria-hidden />
            <h1 className="font-serif text-[26px] leading-tight mb-2">
              {phase.k === 'creating' ? `Creating “${phase.name}”…` : 'Setting up your booth…'}
            </h1>
            <p className="text-[15px] text-brand-muted">
              {phase.k === 'creating' ? 'This takes a few seconds.' : phase.kit.id === 'general'
                ? `Adding ${countPicks(kitPicks(phase.kit))} Looks and opening your live wall.`
                : `Adding ${countPicks(kitPicks(phase.kit))} Looks, the ${phase.kit.label} theme and your live wall.`}
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

function Ready({ ev, live, freeEventUsed, looksFailures, onLive }: {
  ev: WizardEvent;
  live: boolean;
  freeEventUsed: boolean;
  looksFailures: number;
  onLive: (ev: WizardEvent) => void;
}) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const welcomeUrl = `${origin}/e/${ev.slug}/welcome`;
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  // The account's one free event is used: retrying cannot help, a plan can.
  const [needsPlan, setNeedsPlan] = useState(freeEventUsed);
  const [plansOpen, setPlansOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus(); }, []);

  const retryLive = async () => {
    setRetrying(true);
    setRetryFailed(false);
    const result = await goLiveResult(ev.id);
    setRetrying(false);
    if (result === 'ok') onLive({ ...ev, status: 'live' });
    else if (result === 'free_event_used') setNeedsPlan(true);
    else setRetryFailed(true);
  };

  return (
    <div className="w-full max-w-2xl flex flex-col gap-5">
      <section aria-labelledby="qc-ready" className="liquid-glass rounded-[28px] p-6 sm:p-9">
        <p className="flex items-center gap-2 text-[14px] font-medium text-accent-2 mb-2">
          {live ? <><Check className="w-4 h-4" aria-hidden /> Your booth is live</> : 'Your event is ready'}
        </p>
        <h1 id="qc-ready" ref={headingRef} tabIndex={-1} className="font-serif text-[30px] sm:text-[36px] leading-[1.05] mb-3 outline-none">{ev.name}</h1>
        {live ? (
          <p className="text-[15px] text-brand-muted leading-relaxed mb-6">
            Guests scan the QR, pick a Look, snap a photo and it lands on your live wall. No app, no sign-in.
          </p>
        ) : needsPlan ? (
          <div role="alert" className="mb-6 rounded-2xl bg-white/[0.06] px-4 py-3 text-[14.5px]">
            <p className="mb-3">{FREE_EVENT_USED_MESSAGE} Your booth is saved and ready for when you do.</p>
            <button type="button" onClick={() => setPlansOpen(true)} className="bg-foil pressable inline-flex items-center gap-2 rounded-full px-5 min-h-11 text-[14px] font-semibold">
              See plans <ArrowRight className="w-4 h-4" aria-hidden />
            </button>
            {plansOpen && <UpgradeModal eventUuid={ev.id} currentTier="free" returnPath={`/host/events/${ev.id}`} onClose={() => setPlansOpen(false)} />}
          </div>
        ) : (
          <div role="alert" className="mb-6 rounded-2xl bg-[rgba(255,120,140,0.16)] px-4 py-3 text-[14.5px]">
            <p className="mb-2">We couldn’t switch it on yet, so the link won’t work for guests until it’s live.</p>
            <button type="button" onClick={() => void retryLive()} disabled={retrying} className="glass pressable inline-flex items-center gap-2 rounded-full px-5 min-h-11 text-[14px] font-semibold disabled:opacity-50">
              {retrying ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />} Go live
            </button>
            {retryFailed && <p className="mt-2 text-[13.5px]">Still not working. Check your connection, or go live later from your dashboard.</p>}
          </div>
        )}
        <ShareActions url={welcomeUrl} eventName={ev.name} slug={ev.slug} qrSize={148} layout="stacked" />
        <div className="mt-5 flex flex-wrap gap-2.5">
          <a href={`${origin}/e/${ev.slug}`} target="_blank" rel="noopener noreferrer" className="glass pressable inline-flex items-center gap-2 rounded-full px-5 min-h-11 text-[14px] font-medium">
            <Camera className="w-4 h-4" aria-hidden /> Try your booth
          </a>
          <a href={`${origin}/e/${ev.slug}/wall`} target="_blank" rel="noopener noreferrer" className="glass pressable inline-flex items-center gap-2 rounded-full px-5 min-h-11 text-[14px] font-medium">
            <Monitor className="w-4 h-4" aria-hidden /> Open the live wall
          </a>
        </div>
        {looksFailures > 0 && (
          <p className="mt-4 text-[13.5px] text-brand-muted">
            A few Looks didn’t load in. Your booth works; you can add more in <Link to={setupPath(ev.id, 'looks')} className="underline underline-offset-2 text-brand-fg">Looks</Link>.
          </p>
        )}
      </section>

      <section aria-labelledby="qc-next" className="liquid-glass rounded-[28px] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-5">
        <div className="flex-1">
          <h2 id="qc-next" className="font-serif text-[22px] leading-tight mb-1">Want to make it yours?</h2>
          <p className="text-[14.5px] text-brand-muted leading-relaxed">
            Add your colours and photo, pick your own Looks, set challenges. A few guided steps, all optional, and your booth stays live while you do it.
          </p>
        </div>
        <div className="flex flex-col gap-2.5 sm:w-[230px] sm:shrink-0">
          <Link to={setupPath(ev.id)} className="bg-foil pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 min-h-12 text-[15px] font-semibold">
            <Wand2 className="w-4 h-4 shrink-0" aria-hidden /> Customise my event
          </Link>
          <Link to={`/host/events/${ev.id}`} className="glass pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 min-h-11 text-[14px] font-medium">
            <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden /> Dashboard <ArrowRight className="w-4 h-4 shrink-0 opacity-70" aria-hidden />
          </Link>
        </div>
      </section>
    </div>
  );
}
