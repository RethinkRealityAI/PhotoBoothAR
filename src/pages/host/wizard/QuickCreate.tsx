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
 *
 * Owner, 2026-12-01: "excite and delight is a huge tenet for us". From the
 * moment the template is known the page wears it (its painted backdrop,
 * colours and fonts, its own particles: snow, petals, confetti or sparkle)
 * while Beamy builds the guest phone in front of the host, ticking each step
 * only when the work behind it is done (lib/wizard/createMagic). The reveal
 * shows the real event on a laptop (live wall) and a phone (welcome page),
 * with the QR, link and copy actions first.
 *
 * `?preview=<kit>` (deploy previews and localhost only, createMagic
 * .previewAllowed) plays the same flow with a fake event: no sign-in, no
 * database writes. `&slug=` points its links at a real test event.
 */
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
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
import { beamyLine, creationSteps, previewAllowed, REVEAL_HOLD_MS, type MagicPhase } from '../../../lib/wizard/createMagic';
import { motionAttrs } from '../../../lib/beamyMotion';
import { themePackById, themePackVars } from '../../../lib/themePacks';
import { resolveScene } from '../../../lib/sceneThemes';
import { usePrefersReducedMotion } from '../../../components/wall/wallHooks';
import { facePaintThumbDataUrl } from '../../../components/studio/FacePaintBuilder';
import ShareActions from '../../../components/host/ShareActions';
import QuickCreateForm, { QUICK_NAME_MAX } from '../../../components/host/QuickCreateForm';
import MagicField, { kitMagic, MagicBurst } from '../../../components/host/create/MagicField';
import { DeviceStage, PhoneSplash } from '../../../components/host/create/EventDevices';
import BeamyBuddy from '../../../components/host/create/BeamyBuddy';
import LivelyBeamy from '../../../components/magic/LivelyBeamy';
import ThemePackBackdrop from '../../../components/theme/ThemePackBackdrop';
import SceneBackdrop from '../../../components/theme/SceneBackdrop';
import beamyCutout from '../../../assets/sales/beamy.webp';

const NAME_MAX = QUICK_NAME_MAX;

interface ReadyData { ev: WizardEvent; live: boolean; freeEventUsed: boolean; looksFailures: number }

type Phase =
  | { k: 'name'; error: string | null }
  | { k: 'creating'; name: string; kit: EventKit }
  | { k: 'setup'; ev: WizardEvent; kit: EventKit }
  /** Every tick has landed: a short hold before the reveal. */
  | ({ k: 'done'; kit: EventKit } & ReadyData)
  | ({ k: 'ready'; kit: EventKit } & ReadyData);

const errorText = (code: string | null): string =>
  code === 'unauthorized' ? 'Your session expired. Sign in again and retry.'
    : code === 'network' ? 'You seem to be offline. Check your connection and try again.'
      : 'We couldn’t create your event. Please try again.';

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** `?preview=<kit>&name=&slug=` on a deploy preview / localhost, else null. */
function readPreview(search: string): { kit: EventKit; name: string; slug: string } | null {
  if (typeof window === 'undefined' || !previewAllowed(window.location.hostname)) return null;
  const q = new URLSearchParams(search);
  const id = q.get('preview');
  if (id === null) return null;
  const kit = eventKitById(id);
  const name = (q.get('name') ?? '').trim().slice(0, NAME_MAX) || (kit.id === 'christmas' ? 'Office Christmas Party' : kit.id === 'wedding' ? 'Ada & Tolu’s Wedding' : kit.id === 'birthday' ? 'Bisi’s 30th' : kit.id === 'holiday-party' ? 'Holiday Party 2026' : 'Summer Social');
  const slug = (q.get('slug') ?? '').replace(/[^a-z0-9-]/g, '') || 'december-test-party-test';
  return { kit, name, slug };
}

export default function QuickCreate() {
  const { session, loading } = useSession();
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  usePageTitle('New event — Beamwall');
  const [phase, setPhase] = useState<Phase>({ k: 'name', error: null });
  const started = useRef(false);
  const reduced = usePrefersReducedMotion();
  const [preview] = useState(() => readPreview(search));

  const finish = async (kit: EventKit, data: ReadyData) => {
    setPhase({ k: 'done', kit, ...data });
    await wait(REVEAL_HOLD_MS);
    setPhase({ k: 'ready', kit, ...data });
  };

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
    await finish(kit, { ev: booth.ev, live: booth.live, freeEventUsed: booth.freeEventUsed, looksFailures: booth.looksFailures });
  };

  // The preview: the same stages on a timer, a fake event, nothing written.
  useEffect(() => {
    if (!preview || started.current) return;
    started.current = true;
    const { kit, name, slug } = preview;
    const ev: WizardEvent = { id: 'preview', slug, name, status: 'live', event_type: kit.occasion, starts_at: null, config: {} };
    void (async () => {
      setPhase({ k: 'creating', name, kit });
      await wait(1800);
      setPhase({ k: 'setup', ev, kit });
      await wait(2600);
      await finish(kit, { ev, live: true, freeEventUsed: false, looksFailures: 0 });
    })();
  }, [preview]); // eslint-disable-line react-hooks/exhaustive-deps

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

  if (!preview && !loading && !session) return <Navigate to="/login" replace state={{ from: pathname }} />;

  const kit = phase.k === 'name' ? null : phase.kit;
  const magic = kitMagic(kit ?? eventKitById(DEFAULT_KIT_ID));
  // From the moment the template is known, the page wears it.
  const packVars = kit?.pack ? (themePackVars({ pack: kit.pack }) ?? {}) : {};
  const rootStyle = { ...magic.vars, ...packVars } as CSSProperties;
  const magicPhase: MagicPhase | null = phase.k === 'creating' ? 'creating' : phase.k === 'setup' ? 'setup' : phase.k === 'done' ? 'done' : null;

  return (
    <div data-platform {...motionAttrs(reduced)} data-mg-kind={magic.kind} style={rootStyle} className="qc-root relative isolate min-h-dvh app-bg text-brand-fg flex flex-col overflow-x-hidden">
      {kit && <PageBackdrop kit={kit} phase={phase.k} />}
      {kit && <MagicField magic={magic} count={phase.k === 'ready' ? 18 : 34} />}
      <header className="relative z-10 flex items-center justify-between gap-3 px-4 sm:px-8 pt-4">
        <Link to="/host" aria-label="Beamwall, your events" className="inline-flex min-h-11 items-center gap-2.5">
          <img src="/favicon.svg" alt="" width={30} height={30} className="h-[30px] w-[30px] rounded-[9px] shadow-[0_6px_16px_-6px_rgba(10,8,40,0.7)]" />
          <span className="font-sans text-[19px] font-bold tracking-[-0.03em] text-white">Beamwall</span>
        </Link>
        <Link to="/host" className="text-[14px] text-brand-muted hover:text-brand-fg min-h-11 inline-flex items-center">My events</Link>
      </header>
      <main className="relative z-10 flex-1 flex items-start lg:items-center justify-center px-4 py-6 sm:px-8 sm:py-10">
        {loading && !preview ? (
          <Loader2 className="h-6 w-6 animate-spin text-white/80" aria-label="Loading" />
        ) : phase.k === 'ready' ? (
          <Ready
            kit={phase.kit}
            ev={phase.ev}
            live={phase.live}
            freeEventUsed={phase.freeEventUsed}
            looksFailures={phase.looksFailures}
            onLive={(ev) => setPhase({ ...phase, ev, live: true, freeEventUsed: false })}
          />
        ) : phase.k === 'name' ? (
          <section aria-labelledby="qc-title" className="liquid-glass rounded-[28px] w-full max-w-xl px-6 py-9 sm:p-11 text-center">
            <LivelyBeamy reduced={reduced} className="mx-auto mb-3">
              <img src={beamyCutout} alt="" aria-hidden className="qc-beamy h-24 w-auto drop-shadow-[0_16px_26px_rgba(10,8,40,0.5)]" />
            </LivelyBeamy>
            <h1 id="qc-title" className="font-serif text-[30px] sm:text-[34px] leading-tight mb-2">Name your event. That’s it.</h1>
            <p className="text-[15px] text-brand-muted leading-relaxed mb-7">
              You get a live photo booth, a QR code and a live wall straight away. Make it yours whenever you like.
            </p>
            <QuickCreateForm onSubmit={(n, k) => void run(n, k)} error={phase.error} />
            <p className="mt-6 text-[13.5px] text-brand-muted">
              Rather set everything up first?{' '}
              <Link to="/host/new/full" className="underline underline-offset-2 text-brand-fg">Use the step-by-step setup</Link>
            </p>
          </section>
        ) : (
          magicPhase && kit && (
            <Making
              kit={kit}
              name={phase.k === 'creating' ? phase.name : phase.ev.name}
              phase={magicPhase}
            />
          )
        )}
      </main>
    </div>
  );
}

/**
 * The kit's own painted scene behind the whole page, dimmed so the glass
 * stays legible. It brightens as the event comes together, so the host sees
 * their theme arrive.
 */
function PageBackdrop({ kit, phase }: { kit: EventKit; phase: Phase['k'] }) {
  const shade = phase === 'creating' ? 0.78 : phase === 'setup' ? 0.6 : phase === 'done' ? 0.48 : 0.62;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
      {kit.pack ? <ThemePackBackdrop theme={{ pack: kit.pack }} /> : <SceneBackdrop scene={resolveScene(undefined)} className="absolute inset-0" />}
      <div className="absolute inset-0 transition-opacity duration-[1200ms]" style={{ opacity: shade, background: 'radial-gradient(120% 90% at 50% 40%, rgba(8,7,28,0.55), rgba(6,5,22,0.92))' }} />
    </div>
  );
}

/* ── The making-of ──────────────────────────────────────────────────── */

function Making({ kit, name, phase }: { kit: EventKit; name: string; phase: MagicPhase }) {
  const looks = countPicks(kitPicks(kit));
  const steps = creationSteps({ id: kit.id, label: kit.label, themed: kit.pack !== null }, name, looks, phase);
  const line = beamyLine(kit.id, phase);
  const pack = themePackById(kit.pack);
  const displayFont: CSSProperties = pack ? { fontFamily: pack.fonts.display, fontWeight: pack.fonts.displayWeight } : {};
  const beat = phase === 'creating' ? 1 : phase === 'setup' ? 2 : 3;
  return (
    <section aria-live="polite" aria-busy={phase !== 'done'} className="relative w-full max-w-5xl flex flex-col items-center gap-6 lg:flex-row-reverse lg:items-center lg:justify-center lg:gap-16">
      {phase === 'done' && <MagicBurst magic={kitMagic(kit)} />}
      {/* The guest's phone, building. */}
      <div className="relative w-[min(44vw,190px)] sm:w-[220px] lg:w-[min(24vw,300px)] shrink-0">
        <PhoneSplash kit={kit} name={name} stage={phase === 'creating' ? 'sketch' : phase === 'setup' ? 'dressed' : 'live'} />
        <div className="absolute -bottom-3 -left-[46%] w-[58%] lg:hidden">
          <BeamyBuddy live3d={false} />
        </div>
      </div>
      <div className="w-full max-w-md flex flex-col items-center lg:items-start text-center lg:text-left">
        <div className="hidden lg:flex items-end gap-4 mb-6">
          <BeamyBuddy clip={phase === 'done' ? 'Dance' : 'Wave'} beat={beat} className="w-40" />
          <p key={line} className="qc-bubble relative mb-14 max-w-[240px]" data-tail="left">{line}</p>
        </div>
        <p key={`m-${line}`} className="qc-bubble relative lg:hidden mb-4 max-w-[300px]">{line}</p>
        <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-brand-muted">
          {kit.pack ? `${kit.label} template` : 'Your new event'}
        </p>
        <h1 className="mt-1 text-[clamp(30px,6vw,44px)] leading-[1.05] font-serif break-words" style={displayFont}>{name}</h1>
        <ol className={`mt-6 w-full flex flex-col gap-3 rounded-[24px] ${skin(kit).card} p-5 text-left`}>
          {steps.map((s) => (
            <li key={s.id} data-state={s.state} className="qc-step flex items-center gap-3 text-[15px]">
              <span className="qc-tick" aria-hidden>
                {s.state === 'done' ? <Check className="h-4 w-4" strokeWidth={3} /> : s.state === 'active' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              </span>
              <span className={s.state === 'done' ? 'text-brand-fg' : 'text-brand-fg/85'}>{s.label}</span>
              <span className="sr-only">{s.state === 'done' ? ' (done)' : s.state === 'active' ? ' (in progress)' : ''}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ── The reveal ─────────────────────────────────────────────────────── */

function useIsDesktop(): boolean {
  const query = '(min-width: 1024px)';
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return match;
}

const rise = (delay: number): CSSProperties => ({ ['--qc-delay' as string]: `${delay}s` });

/** Card / primary / secondary classes: the event's own chrome when the kit wears a theme pack. */
function skin(kit: EventKit) {
  const themed = themePackById(kit.pack) !== undefined;
  return {
    card: themed ? 'qc-card' : 'liquid-glass',
    cta: themed ? 'qc-cta' : 'bg-foil',
    ghost: themed ? 'qc-ghost' : 'glass',
  };
}

function Ready({ kit, ev, live, freeEventUsed, looksFailures, onLive }: {
  kit: EventKit;
  ev: WizardEvent;
  live: boolean;
  freeEventUsed: boolean;
  looksFailures: number;
  onLive: (ev: WizardEvent) => void;
}) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const welcomeUrl = `${origin}/e/${ev.slug}/welcome`;
  const wallUrl = `${origin}/e/${ev.slug}/wall`;
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  // The account's one free event is used: retrying cannot help, a plan can.
  const [needsPlan, setNeedsPlan] = useState(freeEventUsed);
  const [plansOpen, setPlansOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const desktop = useIsDesktop();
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

  const sk = skin(kit);
  const pack = themePackById(kit.pack);
  const displayFont: CSSProperties = pack ? { fontFamily: pack.fonts.display, fontWeight: pack.fonts.displayWeight, letterSpacing: pack.fonts.displayTracking } : { letterSpacing: '-0.035em' };
  const bubble = live ? 'Ta-da! Your booth is live. Go on, try it!' : 'Nearly there! One more step and you’re live.';

  const devices = (
    <DeviceStage
      kit={kit}
      name={ev.name}
      url={welcomeUrl}
      links={live ? { welcome: welcomeUrl, wall: wallUrl } : undefined}
      perch={desktop ? (
        <div className="relative">
          <BeamyBuddy clip="Wave" beat={1} />
          <p key={bubble} className="qc-bubble absolute left-[94%] bottom-[54%] w-max max-w-[260px]" data-tail="left">{bubble}</p>
        </div>
      ) : undefined}
    />
  );

  const shareCard = (
    <section aria-labelledby="qc-share" className={`qc-rise ${sk.card} rounded-[28px] p-5 sm:p-7`} style={rise(0.12)}>
      <h2 id="qc-share" className="text-[17px] font-semibold mb-4">Share it with your guests</h2>
      <ShareActions url={welcomeUrl} eventName={ev.name} slug={ev.slug} qrSize={148} layout="stacked" />
      <div className="mt-4 grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5">
        <a href={`${origin}/e/${ev.slug}`} target="_blank" rel="noopener noreferrer" className={`${sk.cta} pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 min-h-12 text-[15px] font-semibold`}>
          <Camera className="w-4 h-4 shrink-0" aria-hidden /> Try your booth
        </a>
        <a href={wallUrl} target="_blank" rel="noopener noreferrer" className={`${sk.ghost} pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 min-h-12 text-[15px] font-medium`}>
          <Monitor className="w-4 h-4 shrink-0" aria-hidden /> Open the live wall
        </a>
      </div>
      {looksFailures > 0 && (
        <p className="mt-4 text-[13.5px] text-brand-muted">
          A few Looks didn’t load in. Your booth works; you can add more in <Link to={setupPath(ev.id, 'looks')} className="underline underline-offset-2 text-brand-fg">Looks</Link>.
        </p>
      )}
    </section>
  );

  const nextCard = (
    <section aria-labelledby="qc-next" className={`qc-rise ${sk.card} rounded-[28px] p-5 sm:p-7 flex flex-col gap-4`} style={rise(0.24)}>
      <div>
        <h2 id="qc-next" className="text-[18px] font-semibold leading-tight mb-1">Want to make it yours?</h2>
        <p className="text-[14.5px] text-brand-muted leading-relaxed">
          Add your colours and photo, pick your own Looks, set challenges. All optional, and your booth stays live while you do it.
        </p>
      </div>
      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5">
        <Link to={setupPath(ev.id)} state={{ wizardPack: kit.pack }} className={`${sk.cta} pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 min-h-12 text-[15px] font-semibold`}>
          <Wand2 className="w-4 h-4 shrink-0" aria-hidden /> Customise my event
        </Link>
        <Link to={`/host/events/${ev.id}`} className={`${sk.ghost} pressable inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 min-h-12 text-[14px] font-medium`}>
          <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden /> Dashboard <ArrowRight className="w-4 h-4 shrink-0 opacity-70" aria-hidden />
        </Link>
      </div>
    </section>
  );

  const caption = (
    <p className="mt-4 text-center text-[13px] text-brand-fg/75">
      {live ? 'Your live wall and guest page, exactly as guests see them. Tap either to open it.' : 'Your live wall and guest page, as guests will see them.'}
    </p>
  );

  let status: ReactNode;
  if (live) {
    status = (
      <p className="inline-flex items-center gap-2.5 rounded-full bg-white/[0.1] px-3.5 py-1.5 text-[13.5px] font-semibold ring-1 ring-white/15">
        <span className="qc-live-dot" aria-hidden /> Your booth is live
      </p>
    );
  } else {
    status = <p className="inline-flex rounded-full bg-white/[0.1] px-3.5 py-1.5 text-[13.5px] font-semibold ring-1 ring-white/15">Your event is ready</p>;
  }

  return (
    <div className="relative w-full max-w-[1240px]">
      <MagicBurst magic={kitMagic(kit)} count={36} />
      {/* The event's name across the top; the left is the actions, the right
          the preview devices alone (owner, 2026-12-01). */}
      <div className="qc-rise mb-6 lg:mb-8 lg:text-center" style={rise(0)}>
            <div className="flex items-center gap-3 lg:justify-center">
              {!desktop && <LivelyBeamy className="shrink-0"><img src="/mascot/beamy-greet.webp" alt="" aria-hidden className="qc-beamy h-14 w-auto" /></LivelyBeamy>}
              <div className="flex flex-col items-start gap-2 lg:items-center">
                {!desktop && <p className="qc-bubble relative !py-1.5 !px-3 !text-[13.5px]" data-tail="left">{live ? 'Ta-da! Go on, try it!' : bubble}</p>}
                {status}
              </div>
            </div>
            <h1
              id="qc-ready"
              ref={headingRef}
              tabIndex={-1}
              className="qc-focus-quiet mt-4 lg:mx-auto lg:max-w-[24ch] text-[clamp(36px,7vw,58px)] leading-[1.02] font-serif font-semibold break-words text-white [text-shadow:0_6px_30px_rgba(0,0,0,0.35)]"
              style={displayFont}
            >
              {ev.name}
            </h1>
            {live ? (
              <p className="mt-3 text-[15.5px] text-brand-fg/85 leading-relaxed max-w-[42ch] lg:mx-auto lg:max-w-none">
                Guests scan the QR, pick a Look, snap a photo and it lands on your live wall. No app, no sign-in.
              </p>
            ) : needsPlan ? (
              <div role="alert" className="mt-4 lg:mx-auto lg:max-w-xl rounded-2xl bg-white/[0.08] px-4 py-3 text-[14.5px]">
                <p className="mb-3">{FREE_EVENT_USED_MESSAGE} Your booth is saved and ready for when you do.</p>
                <button type="button" onClick={() => setPlansOpen(true)} className="bg-foil pressable inline-flex items-center gap-2 rounded-full px-5 min-h-11 text-[14px] font-semibold">
                  See plans <ArrowRight className="w-4 h-4" aria-hidden />
                </button>
                {/* Portalled: a fixed dialog inside a blurred/animated card is trapped by it. */}
                {plansOpen && createPortal(<UpgradeModal eventUuid={ev.id} currentTier="free" returnPath={`/host/events/${ev.id}`} onClose={() => setPlansOpen(false)} />, document.body)}
              </div>
            ) : (
              <div role="alert" className="mt-4 lg:mx-auto lg:max-w-xl rounded-2xl bg-[rgba(255,120,140,0.16)] px-4 py-3 text-[14.5px]">
                <p className="mb-2">We couldn’t switch it on yet, so the link won’t work for guests until it’s live.</p>
                <button type="button" onClick={() => void retryLive()} disabled={retrying} className="glass pressable inline-flex items-center gap-2 rounded-full px-5 min-h-11 text-[14px] font-semibold disabled:opacity-50">
                  {retrying ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />} Go live
                </button>
                {retryFailed && <p className="mt-2 text-[13.5px]">Still not working. Check your connection, or go live later from your dashboard.</p>}
              </div>
            )}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)] lg:gap-14 lg:items-center">
        <div className="flex min-w-0 flex-col gap-5">
          {shareCard}
          {!desktop && <div className="qc-rise px-2 pt-2" style={rise(0.18)}>{devices}{caption}</div>}
          {nextCard}
        </div>
        {/* The right-hand side is the preview devices alone (owner, 2026-12-01). */}
        {desktop && (
          <div className="qc-rise relative min-w-0 pt-[11%]" style={rise(0.1)}>
            {devices}
            {caption}
          </div>
        )}
      </div>
    </div>
  );
}
