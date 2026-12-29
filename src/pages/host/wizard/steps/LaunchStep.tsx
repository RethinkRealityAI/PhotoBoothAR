/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The last step — check it over, go live, share the QR. The preview here is the
 * REAL welcome page (an iframe of /e/<slug>/welcome; the host's session
 * reads its own draft), so the last thing they see is exactly what guests
 * will get.
 */
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Camera, Check, ExternalLink, Gift, Image as ImageIcon, LayoutGrid, Loader2, Monitor, PartyPopper, Pencil, Printer, RefreshCw, Sparkles, Trophy, Zap, type LucideIcon } from 'lucide-react';
import ShareActions from '../../../../components/host/ShareActions';
import { BeamyLoader, themeMagic } from '../../../../components/magic/Magic';
import { GoLiveBurst, LaunchLiveHead } from '../../../../components/magic/moments/hostWizard';
import { goLiveResult } from '../../../../lib/host';
import { FREE_EVENT_USED_MESSAGE } from '../../../../lib/plans';
import { UpgradeModal } from '../../UpgradeCard';
import { fetchChallengesResult, getWallSettingsResult } from '../../../../lib/db';
import { WALL_LAYOUT_META, normalizeWallLook } from '../../../../lib/sceneThemes';
import { normalizePowerUps } from '../../../../lib/wizard/powerUps';
import { buildLookCatalog, countPicked, eventFilters } from '../../../../lib/wizard/looks';
import { currentPicks, fetchLooksData } from '../../../../lib/wizard/wizardApi';
import { formatEventDate, ymdFromIso } from '../../../../lib/wizard/occasions';
import type { WizardStepId } from '../../../../lib/wizard/wizardModel';
import { StepShell } from '../chrome';
import { useGesturesFlag } from '../../../../lib/gesturesFlag';
import { useWizard } from '../wizardContext';
import { wizardLook } from '../wizardTheme';

interface Summary {
  looks: number;
  filters: number;
  opening: string | null;
  challenges: number;
  layout: string;
}

function Row({ icon: Icon, title, detail, step, ok, onEdit }: {
  icon: LucideIcon;
  title: string;
  detail: string;
  step: WizardStepId;
  ok: boolean;
  onEdit: (s: WizardStepId) => void;
}) {
  return (
    <li className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-white/6">
      <span className={`grid place-items-center h-10 w-10 rounded-full shrink-0 ${ok ? 'wz-tick' : 'bg-white/12'}`}>
        {ok ? <Check className="h-[18px] w-[18px]" strokeWidth={3} aria-hidden /> : <Icon className="h-[18px] w-[18px]" aria-hidden />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="block text-[13px] text-white/70 truncate">{detail}</span>
      </span>
      <button type="button" onClick={() => onEdit(step)} className="inline-flex items-center gap-1 rounded-full px-3 min-h-11 text-[13px] hover:bg-white/10">
        <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
      </button>
    </li>
  );
}

export default function LaunchStep() {
  const w = useWizard();
  const { ev } = w;
  const [summary, setSummary] = useState<Summary | null>(null);
  const [going, setGoing] = useState(false);
  const [goError, setGoError] = useState<string | null>(null);
  /** The free event is used up: offer the plans right here. */
  const [needsPlan, setNeedsPlan] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  /** True only for the go-live that happened on this screen, not a revisit. */
  const [justLive, setJustLive] = useState(false);
  /** Bumps once per successful go-live: plays the burst and Beamy's dance. */
  const [liveBeat, setLiveBeat] = useState(0);
  const live = ev.status === 'live';
  // The celebration is in the event's own particles and colours.
  const magic = useMemo(() => {
    const l = wizardLook(ev.config);
    return themeMagic(l.theme, l.accents);
  }, [ev.config]);

  const load = useCallback(async () => {
    const [looks, ch, wall] = await Promise.all([
      fetchLooksData(ev.slug),
      fetchChallengesResult(ev.slug),
      getWallSettingsResult(ev.slug),
    ]);
    const picks = currentPicks(ev, looks);
    const cat = buildLookCatalog(looks.library, looks.categoryNames);
    const composites = looks.library.filter((r) => r.kind === 'composite' && looks.linkedIds.includes(r.id));
    const filters = eventFilters(looks.eventRows, composites);
    const openingId = typeof ev.config.defaultExperienceId === 'string' ? ev.config.defaultExperienceId : null;
    setSummary({
      looks: countPicked(picks, [...cat.frames, ...cat.props, ...cat.paint, ...cat.effects]),
      filters: filters.length,
      opening: filters.find((f) => f.id === openingId)?.name ?? null,
      challenges: ch.rows.filter((c) => c.active).length,
      layout: WALL_LAYOUT_META[normalizeWallLook(wall.settings.wallLook, wall.settings.galleryScroll).layout].label,
    });
  }, [ev]);
  useEffect(() => { void load(); }, [load]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const welcomeUrl = `${origin}/e/${ev.slug}/welcome`;
  const powerUps = normalizePowerUps(ev.config.powerUps).length;
  const gesturesFlag = useGesturesFlag(ev.slug);
  const dateLabel = formatEventDate(ymdFromIso(ev.starts_at));

  const doGoLive = async () => {
    setGoing(true);
    setGoError(null);
    setNeedsPlan(false);
    const result = await goLiveResult(ev.id);
    const ok = result === 'ok';
    setGoing(false);
    if (ok) {
      w.setEv({ ...ev, status: 'live' });
      setFrameKey((k) => k + 1);
      setJustLive(true);
      setLiveBeat((n) => n + 1);
    } else if (result === 'free_event_used') {
      setGoError(FREE_EVENT_USED_MESSAGE);
      setNeedsPlan(true);
      setPlansOpen(true);
    }
    else setGoError('We couldn’t take your event live. Check your connection and try again.');
  };

  // ONE panel (owner, 2026-11-21): the checklist and the go-live / share
  // part side by side on wide screens, one under the other when narrower.
  const panel = (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 xl:gap-6 items-start">
        <section aria-label="Your setup" className="min-w-0 -mx-2">
          <h2 className="px-2 mb-1 text-[13px] font-semibold text-white/85">Your setup</h2>
          {summary === null ? (
            // One Beamy per screen: once live, the live block already has him.
            <div className="h-48 grid place-items-center">
              {live ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Checking your setup" /> : <BeamyLoader label="Checking your setup…" />}
            </div>
          ) : (
            <ul className="flex flex-col">
              <Row icon={CalendarDays} title={ev.name} detail={dateLabel ?? 'Date to be decided'} step="basics" ok onEdit={w.goTo} />
              <Row icon={ImageIcon} title="Welcome page" detail="Your background, border and welcome line" step="invite" ok onEdit={w.goTo} />
              <Row icon={Sparkles} title="Looks" detail={`${summary.looks} to pick from · ${summary.filters} ${summary.filters === 1 ? 'combo' : 'combos'}${summary.opening ? ` · opens with ${summary.opening}` : ''}`} step="looks" ok={summary.looks + summary.filters > 0} onEdit={w.goTo} />
              {gesturesFlag && <Row icon={Zap} title="Power-ups" detail={powerUps > 0 ? `${powerUps} gesture${powerUps === 1 ? '' : 's'} on` : 'None yet (optional)'} step="powerups" ok={powerUps > 0} onEdit={w.goTo} />}
              <Row icon={Trophy} title="Challenges" detail={summary.challenges > 0 ? `${summary.challenges} mission${summary.challenges === 1 ? '' : 's'}` : 'None yet (optional)'} step="challenges" ok={summary.challenges > 0} onEdit={w.goTo} />
              <Row icon={Monitor} title="Live wall" detail={`${summary.layout} wall`} step="booth" ok onEdit={w.goTo} />
              <Row icon={Gift} title="Keepsake" detail="The album every guest gets the morning after" step="keepsake" ok onEdit={w.goTo} />
            </ul>
          )}
          <div className="px-2 @container">
            <p className="wz-label mt-5 !mb-2">Open or print</p>
            <div className="grid grid-cols-2 @min-[420px]:grid-cols-4 gap-2">
              {[
                { href: `/e/${ev.slug}/welcome`, label: 'Welcome page', Icon: ExternalLink },
                { href: `/e/${ev.slug}/booth`, label: 'Booth', Icon: Camera },
                { href: `/e/${ev.slug}/wall`, label: 'Live wall', Icon: LayoutGrid },
                { href: `/host/events/${ev.id}/share`, label: 'Print signs', Icon: Printer },
              ].map(({ href, label, Icon }) => (
                <a key={label} href={href} target={href.startsWith('/e/') ? '_blank' : undefined} rel="noreferrer" className="pressable liquid-glass-raised flex flex-col items-center justify-center gap-1 rounded-2xl min-h-[64px] px-1 text-[12.5px] font-medium text-center whitespace-nowrap">
                  <Icon className="h-[18px] w-[18px]" aria-hidden /> {label}
                </a>
              ))}
            </div>
          </div>
        </section>

        <section aria-label="Go live and share" className="relative min-w-0 wz-card-inset">
            {/* Present from first render so screen readers announce the change. */}
            <p role="status" className="sr-only">{justLive ? 'You’re live!' : ''}</p>
            {live ? (
              <>
                <LaunchLiveHead justLive={justLive} beat={liveBeat} />
                <div className="mt-5"><ShareActions url={welcomeUrl} eventName={ev.name} slug={ev.slug} qrSize={136} layout="stacked" /></div>
                <p className="mt-3 text-[13.5px] text-white/75">Test it now: scan the QR with your phone.</p>
              </>
            ) : (
              <>
                <p className="wz-display text-[22px]">Ready to go live?</p>
                <p className="mt-1 text-[13.5px] text-white/75">Until then only you can open your pages. You can keep changing everything after.</p>
                <button type="button" onClick={() => void doGoLive()} disabled={going} className="mt-4 pressable bg-foil inline-flex items-center gap-2 rounded-full px-6 min-h-12 text-[15px] font-semibold disabled:opacity-60">
                  {going ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PartyPopper className="h-4 w-4" aria-hidden />} Go live
                </button>
                {goError && <p role="alert" className="mt-2 text-[13.5px] text-[#FFD2DA]">{goError}</p>}
                {needsPlan && (
                  <button type="button" onClick={() => setPlansOpen(true)} className="mt-3 pressable glass inline-flex items-center gap-2 rounded-full px-5 min-h-11 text-[14px] font-semibold">
                    <Sparkles className="h-4 w-4" aria-hidden /> See plans
                  </button>
                )}
                {/* Portalled: a fixed dialog inside a blurred/animated card is trapped by it. */}
                {plansOpen && createPortal(<UpgradeModal eventUuid={ev.id} currentTier="free" onClose={() => setPlansOpen(false)} />, document.body)}
              </>
            )}
        </section>
      </div>
  );

  const preview = (
    <div className="flex flex-col items-center gap-3 w-full">
      <LaunchPhone slug={ev.slug} frameKey={frameKey} />
      {/* One line under the phone, so the phone keeps its full size in the card. */}
      <div className="flex flex-wrap items-center justify-center gap-x-2">
        <p className="text-[12.5px] text-white/65">Your real welcome page.</p>
        <button type="button" onClick={() => setFrameKey((k) => k + 1)} aria-label="Reload preview" className="inline-flex items-center gap-1.5 rounded-full px-3 min-h-11 text-[13px] hover:bg-white/10">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Reload
        </button>
      </div>
    </div>
  );

  return (
    <>
      <StepShell step="launch" preview={preview} mobile="stack" sheetLabel="Launch">{panel}</StepShell>
      {/* Outside the card: its glass (backdrop-filter) would make a fixed
          overlay fill only the card instead of the screen. */}
      <GoLiveBurst fire={liveBeat} magic={magic} />
    </>
  );
}

/** Guests' welcome page is laid out at a real phone width (390px). */
const PHONE_CSS_W = 390;

/**
 * The REAL welcome page in a phone, laid out at a real phone width and
 * scaled to whatever size the phone is drawn at, so the page wraps exactly
 * as it will on a guest's phone. ?preview=1 (in a frame only) hides the
 * floating "Preview" pill, which sat over the event title; the panel already
 * says whether it is live.
 */
function LaunchPhone({ slug, frameKey }: { slug: string; frameKey: number }) {
  const screen = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 256, h: 554 });
  useLayoutEffect(() => {
    const el = screen.current;
    if (el === null) return;
    const measure = () => {
      if (el.clientWidth > 0) setBox({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = box.w / PHONE_CSS_W;
  return (
    <div className="wz-phone w-[270px] max-w-full lg:w-full">
      <div ref={screen} className="wz-phone-screen bg-[#1F1A63]">
        <iframe
          key={frameKey}
          title="Your welcome page"
          src={`/e/${slug}/welcome?preview=1`}
          className="absolute left-0 top-0 border-0 origin-top-left"
          style={{ width: PHONE_CSS_W, height: Math.ceil(box.h / scale), transform: `scale(${scale})` }}
        />
      </div>
    </div>
  );
}
