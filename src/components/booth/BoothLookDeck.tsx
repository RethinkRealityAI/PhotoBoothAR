/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * BoothLookDeck — the platform booth's camera deck.
 *
 * What it answers (measured on the legacy deck at 390px): a guest had to pick
 * a category tab before seeing a single look, two of the three tabs rendered
 * at 55% alpha, and the only way to the full catalogue was an "All" orb at the
 * END of a scrolling row — the 14th item, off-screen. Nothing said there were
 * more looks.
 *
 * Now, one decision at a time and nothing hidden that matters:
 *   · tabs over the circles — Frames · Scenes · Props · Paint · Effects
 *     (lib/lookTerms) — that open on the tab holding the applied look, so
 *     there is always a row of looks on screen and the guest always knows
 *     which kind they are in (Dapo, 2026-11-23). Empty tabs are hidden; a dot
 *     marks a tab whose look is on;
 *   · one swipeable row of that tab's looks, snapping, with the next tile
 *     peeking past a faded edge so it reads as "there's more";
 *   · the look that just went on is named in a small glass pill that fades;
 *   · a labelled "More looks" pill beside the shutter opens the full sheet with
 *     category chips (LooksSheet);
 *   · favourites: press and hold a tile, or tap the heart beside the name of
 *     the look that just went on. They lead their tab, then the guest's most
 *     used, then a rule and the host's order (lib/lookFavourites);
 *   · a one-time "Swipe for more looks" hint with a single nudge, remembered
 *     per device.
 * The shutter stays the hero. Looks stay combinable — a tile toggles only its
 * own category, exactly like the legacy orbs (lib/lookStrip.lookTapAction).
 *
 * Platform events only. Legacy events keep BoothControlDeck untouched.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeftRight, Ban, Circle, Dices, Eye, EyeOff, Film, LayoutGrid, Sparkles, SwitchCamera } from 'lucide-react';
import LookThumb from './LookThumb';
import { FavouriteHeart, HeartBadge } from './FavouriteHeart';
import { LookTileLoading } from './LookLoading';
import type { DeckSelection } from '../../lib/boothDeck';
import type { GuestLooks } from './useLookPrefs';
import { ownLooksCount } from '../../lib/lookFavourites';
import {
  activeLookIds,
  centeredScrollLeft,
  deckNoneTile,
  defaultLookTab,
  isSwipeUp,
  changedLook,
  lookHintSeen,
  lookTabs,
  lookTapAction,
  markLookHintSeen,
  runLookAction,
  shouldShowLookHint,
  tabOfLook,
  tabsInUse,
  LOOK_HINT_DELAY_MS,
  LOOK_HINT_MS,
  LOOK_NAME_MS,
  LOOK_NONE_LABEL,
  type LookHandlers,
  type LookItem,
} from '../../lib/lookStrip';
import { LOOK_TAB_SHORT, type BoothTab } from '../../lib/lookTerms';
import { deckLabels } from '../../lib/lookLabels';
import { canSurprise, pickSurprise, surpriseAnnouncement } from '../../lib/lookSurprise';
import { haptic } from '../../lib/haptics';
import type { GuestColorSlot } from '../../lib/guestPalette';
import type { Experience } from '../../types';

const HOLD_TIP_KEY = 'bw.booth.holdTip.v1';
const HOLD_TIP_DELAY_MS = 1800;
const HOLD_TIP_MS = 4200;
function holdTipSeen(storage: Storage | null): boolean {
  try { return storage?.getItem(HOLD_TIP_KEY) === '1'; } catch { return false; }
}
function markHoldTipSeen(storage: Storage | null): void {
  try { storage?.setItem(HOLD_TIP_KEY, '1'); } catch { /* private mode: shows again next visit */ }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** How long a press on a tile must last to make it a favourite. */
const HOLD_FAVOURITE_MS = 450;
/** A finger that moves this far is swiping the row, not holding a tile. */
const HOLD_SLOP_PX = 8;
/** The name pill stays longer when it offers the heart: long enough to tap. */
const NAME_WITH_HEART_MS = 3200;

/** How long after the finger lifts its click may still arrive. */
const LATE_CLICK_MS = 400;

/** Swallow the click this press ends in, wherever it lands: a held tile slides
 *  to the front of the row, so on a long hold the click hits its neighbour. */
function swallowPressClick(): void {
  let late = 0;
  const done = () => {
    window.clearTimeout(late);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('pointerdown', done, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
  };
  const onClick = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); done(); };
  const onUp = () => { window.clearTimeout(late); late = window.setTimeout(done, LATE_CLICK_MS); };
  window.addEventListener('click', onClick, true);
  window.addEventListener('pointerdown', done, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
}

/** Press and hold on a tile. The click that follows a hold is swallowed, so
 *  making a Look a favourite never also puts one on. */
function useHold(onHold: (() => void) | undefined) {
  const timer = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const stop = () => { window.clearTimeout(timer.current); start.current = null; };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!onHold) return {};
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => { start.current = null; swallowPressClick(); onHold(); }, HOLD_FAVOURITE_MS);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > HOLD_SLOP_PX) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    // Android's long-press menu would open over the row.
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

/* ── Tile ─────────────────────────────────────────────────────────────── */

function Tile({
  active, label, ariaLabel, onClick, onHold, pending = null, badge, children, tileRef,
}: {
  active: boolean;
  label: string;
  ariaLabel: string;
  onClick: () => void;
  onHold?: () => void;
  /** The Look this tile put on, while it is still loading. */
  pending?: Experience | null;
  badge?: ReactNode;
  children: ReactNode;
  tileRef?: (el: HTMLButtonElement | null) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const hold = useHold(onHold);
  return (
    <button
      ref={tileRef}
      type="button"
      {...hold}
      onClick={onClick}
      aria-pressed={active}
      aria-busy={pending !== null || undefined}
      aria-label={ariaLabel}
      // snap-CENTER, matching `centre()` below: with snap-start a centred
      // selection was immediately re-snapped to the left edge.
      className="group flex w-[76px] shrink-0 snap-center select-none flex-col items-center rounded-xl [-webkit-touch-callout:none]"
    >
      <span className="relative h-[44px] w-[44px]">
        <motion.span
          animate={{ scale: active ? 1.1 : 1 }}
          transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 20 }}
          className={`pressable relative flex h-full w-full items-center justify-center overflow-hidden rounded-full ${active ? 'is-selected' : ''}`}
          style={{
            background: 'rgba(9, 11, 20, 0.55)',
            // A plain accent ring under the glimmering rim, so the selected
            // state still reads on a db event whose look opts out of the
            // platform's `.is-selected` styling.
            // Selected = accent ring + a dark keyline outside it, so it reads
            // over a white wall as well as a dark room. Unselected tiles get a
            // brighter rim + drop shadow for the same reason.
            boxShadow: active
              ? '0 0 0 2.5px var(--color-accent), 0 0 0 5px rgba(5,6,11,0.55), 0 0 24px -4px rgba(var(--accent-rgb), 0.95)'
              : 'inset 0 0 0 1.5px rgba(255,255,255,0.42), inset 0 10px 12px -10px rgba(255,255,255,0.6), 0 3px 10px -3px rgba(0,0,0,0.7)',
          }}
        >
          {children}
          {pending !== null && <LookTileLoading exp={pending} size={40} />}
        </motion.span>
        {badge}
      </span>
      {/* Label on its own scrim, tucked over the circle's lower edge: height
          here is width off the picture above.
          One line, so the row (and the picture above it) is the same height on
          every tab: sibling names are shortened by lib/lookLabels, and the
          name pill says the whole name when a Look goes on. */}
      <span
        className="relative -mt-[5px] block max-w-full rounded-[10px] px-1 py-px text-center font-sans text-[12px] leading-[1.2] transition-colors"
        style={{
          color: active ? 'var(--color-brand-fg)' : 'rgba(232,235,250,0.9)',
          fontWeight: active ? 600 : 500,
          background: active ? 'color-mix(in srgb, var(--color-accent) 34%, rgba(5,6,11,0.85))' : 'rgba(5,6,11,0.66)',
          textShadow: '0 1px 2px rgba(0,0,0,0.65)',
        }}
      >
        <span className="block truncate">{label}</span>
      </span>
    </button>
  );
}

/** A quiet rule between the built-in tiles (None, Sparkle) and the tab's own
 *  looks. Centred on the tile row. */
/** Five or six tabs still fit side by side on a 360 px phone. */
function tabPad(count: number): string {
  if (count > 5) return 'px-1.5 min-[400px]:px-2.5';
  return count > 4 ? 'px-2.5 min-[400px]:px-3.5' : 'px-3.5';
}

function Divider() {
  return <span aria-hidden className="mt-[10px] h-6 w-px shrink-0 self-start rounded-full bg-white/25" />;
}

/* ── Deck ─────────────────────────────────────────────────────────────── */

export interface BoothLookDeckProps extends LookHandlers {
  /** Every Look, already in this guest's order. */
  strip: LookItem[];
  guestLooks: GuestLooks;
  selection: DeckSelection;
  sparkles: boolean;
  onToggleSparkles: (v: boolean) => void;
  /** Opens the full "More looks" sheet. */
  onOpenAll: () => void;
  sheetOpen: boolean;
  /** The shutter records while held (the plan allows video): a one-time hint
   *  says so. There is no Photo / Video switch any more (Dapo, Nov 28 2026). */
  holdForVideo: boolean;
  recording: boolean;
  shutter: ReactNode;
  /** Full screen: only the shutter and one small eye button, which stands
   *  exactly where the hide button was, so the same tap brings the rest back
   *  (Dapo, Dec 29 2026). Everything else keeps its place, unseen. */
  controlsHidden: boolean;
  onToggleControls: () => void;
  /** Front/back camera, in the same bottom-left pill as hide controls (Dapo,
   *  Dec 2 2026). Absent = the device has one camera: no button. */
  onFlip?: () => void;
  pendingIds?: ReadonlySet<string>;
  stripMode?: boolean;
  stripShots?: number;
  onOpenStripPicker?: () => void;
  colorSlot?: GuestColorSlot | null;
  guestHex?: string | null;
  onGuestHex?: (hex: string | null) => void;
  /** False while something sits on top of the booth (onboarding) — the
   *  first-run hint waits rather than pointing at a hidden strip. */
  hintEnabled: boolean;
}

export default function BoothLookDeck({
  strip, guestLooks, selection, sparkles, onToggleSparkles,
  onSelectEffect, onSelectFrame, onSelectAttachment, onSelectPaint, onSelectScene, onOpenAll, sheetOpen,
  holdForVideo, recording, shutter, controlsHidden, onToggleControls, onFlip, pendingIds,
  stripMode = false, stripShots, onOpenStripPicker,
  colorSlot = null, guestHex = null, onGuestHex, hintEnabled,
}: BoothLookDeckProps) {
  const reduced = useReducedMotion() ?? false;
  const activeIds = useMemo(() => activeLookIds(strip, selection), [strip, selection]);
  const handlers: LookHandlers = { onSelectEffect, onSelectFrame, onSelectAttachment, onSelectPaint, onSelectScene };

  // ── Tabs. Until the guest picks one (or a look goes on elsewhere) the deck
  // follows the applied look, so an event default arriving late still opens
  // on its own tab. A picked tab that vanishes (catalog changed) falls back.
  const tabs = useMemo(() => lookTabs(strip), [strip]);
  const [pickedTab, setPickedTab] = useState<BoothTab | null>(null);
  const tab: BoothTab = pickedTab !== null && tabs.some((t) => t.id === pickedTab)
    ? pickedTab
    : defaultLookTab(strip, selection);
  const visible = useMemo(() => strip.filter((i) => i.tab === tab), [strip, tab]);
  /** Tile labels for this row: a leading word the siblings share is dropped,
   *  so "Gold Confetti · Gold Border" reads "Confetti · Border". */
  const labels = useMemo(() => {
    const l = deckLabels(visible.map((i) => i.title));
    return new Map(visible.map((i, k) => [i.exp.id, l[k]]));
  }, [visible]);
  /** How many tiles at the start of the row are the guest's own (a rule follows them). */
  const own = useMemo(() => ownLooksCount(visible, guestLooks.order), [visible, guestLooks.order]);
  const inUse = useMemo(() => tabsInUse(strip, selection, sparkles), [strip, selection, sparkles]);
  /** A look to centre once its tab has rendered (set when a switch is needed). */
  const focusRef = useRef<string | null>(null);

  // Swipe UP on the strip opens "More looks" — the camera-app gesture, on top
  // of the labelled button (which stays the obvious way in).
  const swipeRef = useRef<{ x: number; y: number } | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());

  /** Bring a tile to the middle of the strip without scrolling the page. */
  const centre = (id: string) => {
    const scroller = scrollerRef.current;
    const tile = tileRefs.current.get(id);
    if (!scroller || !tile) return;
    const left = centeredScrollLeft(tile.offsetLeft, tile.offsetWidth, scroller.clientWidth, scroller.scrollWidth);
    scroller.scrollTo({ left, behavior: reduced ? 'auto' : 'smooth' });
  };

  // ── Name pill: announce whatever just went on, from ANY route (a tile, the
  // sheet, a stage swipe, the event default arriving).
  const [named, setNamed] = useState<{ key: number; text: string; id: string | null } | null>(null);
  const prevSelRef = useRef<DeckSelection | null>(null);
  /** Set by "Surprise me" just before it applies, so the pill names the whole
   *  combination ("Confetti + Tiara") rather than only its frame. */
  const surpriseTextRef = useRef<string | null>(null);
  useEffect(() => {
    const change = changedLook(strip, prevSelRef.current, selection);
    prevSelRef.current = selection;
    const surprised = surpriseTextRef.current;
    surpriseTextRef.current = null;
    if (change === null) return;
    setNamed({
      key: Date.now(),
      text: surprised ?? (change.on ? change.name : `${change.name} off`),
      // A surprise is several Looks at once: no single one to favourite.
      id: change.on && surprised === null ? change.id : null,
    });
    if (change.on) {
      // A look put on from the sheet (or a default arriving) shows its tab.
      const home = tabOfLook(strip, change.id);
      if (home !== null && home !== tab) {
        focusRef.current = change.id;
        setPickedTab(home);
      } else {
        centre(change.id);
      }
    }
    // centre reads refs only; strip/selection are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strip, selection]);

  // A tab switch starts its row at the beginning — or on the look that caused it.
  useEffect(() => {
    const focus = focusRef.current;
    focusRef.current = null;
    if (focus !== null) { centre(focus); return; }
    scrollerRef.current?.scrollTo({ left: 0, behavior: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  useEffect(() => {
    if (named === null) return;
    const t = window.setTimeout(() => setNamed(null), named.id !== null ? NAME_WITH_HEART_MS : LOOK_NAME_MS);
    return () => window.clearTimeout(t);
  }, [named]);

  // ── Favourites. The tile the guest pressed goes to the front of the row; the
  // others must not slide under their thumb, so the row scrolls by exactly
  // what the move pushed it. Snapping is off meanwhile: the browser keeps the
  // row on the tile it last snapped to, and would follow that one to the front.
  const snapTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(snapTimer.current), []);
  const favourite = (id: string, via: 'hold' | 'name') => {
    const on = guestLooks.toggle(id, via);
    haptic(on ? 'success' : 'toggle');
    const scroller = scrollerRef.current;
    if (scroller) {
      scroller.style.scrollSnapType = 'none';
      window.clearTimeout(snapTimer.current);
      snapTimer.current = window.setTimeout(() => { scroller.style.scrollSnapType = ''; }, 900);
    }
    setHint(false);
    setNamed({ key: Date.now(), text: on ? 'Saved. Your favourites come first' : 'No longer a favourite', id });
  };
  const placedRef = useRef<{ tab: BoothTab; left: Map<string, number> } | null>(null);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const before = placedRef.current;
    const left = new Map(visible.map((i) => [i.exp.id, tileRefs.current.get(i.exp.id)?.offsetLeft ?? 0]));
    placedRef.current = { tab, left };
    if (!scroller || before === null || before.tab !== tab || scroller.scrollLeft < 40) return;
    // Judge by what most of the tiles in view did: the moved one is the exception.
    const shifts = visible
      .filter((i) => {
        const x = (before.left.get(i.exp.id) ?? -1e6) - scroller.scrollLeft;
        return x > -60 && x < scroller.clientWidth;
      })
      .map((i) => left.get(i.exp.id)! - before.left.get(i.exp.id)!)
      .sort((a, b) => a - b);
    const shift = shifts[Math.floor(shifts.length / 2)] ?? 0;
    if (shift !== 0) scroller.scrollLeft += shift;
  }, [visible, own, tab]);

  // On first paint, show the applied look (an event default) mid-strip.
  const centredOnceRef = useRef(false);
  useEffect(() => {
    if (centredOnceRef.current || activeIds.size === 0) return;
    centredOnceRef.current = true;
    const first = visible.find((i) => activeIds.has(i.exp.id));
    if (first) {
      const scroller = scrollerRef.current;
      const tile = tileRefs.current.get(first.exp.id);
      if (scroller && tile) {
        scroller.scrollLeft = centeredScrollLeft(tile.offsetLeft, tile.offsetWidth, scroller.clientWidth, scroller.scrollWidth);
      }
    }
  }, [activeIds, visible]);

  // ── First-run hint: once per device, one nudge, then never again.
  const [hint, setHint] = useState(false);
  const hintDoneRef = useRef(false);
  useEffect(() => {
    if (!hintEnabled || hintDoneRef.current) return;
    const storage = safeStorage();
    if (!shouldShowLookHint(lookHintSeen(storage), visible.length)) return;
    const t = window.setTimeout(() => {
      hintDoneRef.current = true;
      markLookHintSeen(storage);
      setHint(true);
      // The nudge: slide the strip a tile's width and back, so the peek reads
      // as movable. Skipped under reduced motion — the pill says it in words.
      const scroller = scrollerRef.current;
      if (!reduced && scroller && scroller.scrollLeft === 0) {
        scroller.scrollTo({ left: 70, behavior: 'smooth' });
        window.setTimeout(() => scroller.scrollTo({ left: 0, behavior: 'smooth' }), 650);
      }
    }, LOOK_HINT_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hintEnabled, visible.length, reduced]);
  useEffect(() => {
    if (!hint) return;
    const t = window.setTimeout(() => setHint(false), LOOK_HINT_MS);
    return () => window.clearTimeout(t);
  }, [hint]);
  useEffect(() => { if (sheetOpen) setHint(false); }, [sheetOpen]);

  // ── "Hold for video": once per device, after the swipe hint has had its turn.
  const [holdTip, setHoldTip] = useState(false);
  const holdTipDoneRef = useRef(false);
  useEffect(() => {
    if (!holdForVideo || !hintEnabled || hint || recording || holdTipDoneRef.current) return;
    const storage = safeStorage();
    if (holdTipSeen(storage)) { holdTipDoneRef.current = true; return; }
    const t = window.setTimeout(() => {
      holdTipDoneRef.current = true;
      markHoldTipSeen(storage);
      setHoldTip(true);
    }, HOLD_TIP_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [holdForVideo, hintEnabled, hint, recording]);
  useEffect(() => {
    if (!holdTip) return;
    const t = window.setTimeout(() => setHoldTip(false), HOLD_TIP_MS);
    return () => window.clearTimeout(t);
  }, [holdTip]);
  useEffect(() => { if (recording || sheetOpen) setHoldTip(false); }, [recording, sheetOpen]);

  const none = deckNoneTile(tab, strip, selection, sparkles);

  // ── Surprise me: one tap, a random combination that works together
  // (lib/lookSurprise — same slot rules as the tiles).
  const showSurprise = canSurprise(strip, selection);
  /** Bumped per tap — drives the dice's tumble. */
  const [rolls, setRolls] = useState(0);
  const surprise = () => {
    const s = pickSurprise(strip, Math.random, selection);
    if (s === null) return;
    haptic('select');
    setHint(false);
    setRolls((n) => n + 1);
    surpriseTextRef.current = surpriseAnnouncement(s);
    for (const a of s.actions) runLookAction(a, handlers);
  };

  /** The controls that step aside in full screen. */
  const rest = `transition-opacity duration-200 motion-reduce:transition-none ${controlsHidden ? 'invisible opacity-0' : ''}`;

  return (
    <div
      // Below the picture, never over it (Dapo, Dec 29 2026: "the frames fully
      // visible and the controls below"), so every pixel of height here makes
      // the Frame smaller: keep the rows tight, and keep their height the same
      // on every tab or the picture changes size as the guest browses.
      className={`booth-dock pb-safe-bottom [--safe-bottom:0.25rem] flex flex-col items-center gap-0.5 ${controlsHidden ? 'pointer-events-none' : ''}`}
      data-controls-hidden={controlsHidden || undefined}
    >
      {/* Guest colour row — only when the applied 3D piece invites it. */}
      {colorSlot != null && onGuestHex && (
        <div className={`flex w-full max-w-md items-center gap-2 px-4 ${rest}`}>
          <span className="shrink-0 font-sans text-[12px] text-brand-muted/80">{colorSlot.label}</span>
          <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
            {colorSlot.swatches.map((hex) => {
              const on = (guestHex ?? colorSlot.currentHex) === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={colorSlot.names?.[hex] ?? `Colour ${hex}`}
                  aria-pressed={on}
                  onClick={() => { haptic('toggle'); onGuestHex(hex === colorSlot.currentHex ? null : hex); }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                >
                  <span
                    className="h-7 w-7 rounded-full transition-shadow"
                    style={{
                      background: colorSlot.fills?.[hex] ?? hex,
                      boxShadow: on
                        ? '0 0 0 2px var(--color-accent), 0 0 10px rgba(var(--accent-rgb),0.8)'
                        // Glass bead: a white rim and a specular lip, so the
                        // swatches match the booth's other glass controls.
                        : 'inset 0 0 0 1.5px rgba(255,255,255,0.5), inset 0 7px 8px -7px rgba(255,255,255,0.75), 0 2px 6px -2px rgba(0,0,0,0.55)',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* The strip, with its name pill / first-run hint floating above it. */}
      <div className={`relative w-full max-w-md ${rest}`}>
        <div aria-live="polite" className="pointer-events-none absolute inset-x-0 -top-9 flex justify-center">
          <AnimatePresence mode="wait">
            {named !== null ? (
              <motion.span
                key={named.key}
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: reduced ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
                className={`liquid-glass-raised flex max-w-[86%] items-center rounded-full py-1.5 pl-3.5 font-sans text-[13px] font-semibold text-brand-fg ${named.id !== null ? 'pr-1.5' : 'pr-3.5'}`}
              >
                <span className="min-w-0 truncate">{named.text}</span>
                {named.id !== null && (
                  <button
                    type="button"
                    onClick={() => favourite(named.id!, 'name')}
                    aria-pressed={guestLooks.favourites.has(named.id)}
                    aria-label={guestLooks.favourites.has(named.id) ? 'Remove from favourites' : 'Add to favourites'}
                    // 44px to press, without making the pill any taller.
                    className="pointer-events-auto relative ml-1 flex h-5 w-7 shrink-0 items-center justify-center before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']"
                  >
                    <FavouriteHeart on={guestLooks.favourites.has(named.id)} className="h-[17px] w-[17px]" />
                  </button>
                )}
              </motion.span>
            ) : hint ? (
              <motion.span
                key="hint"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: reduced ? 0 : 0.3 }}
                className="liquid-glass-raised flex items-center gap-2 rounded-full px-3.5 py-1.5 font-sans text-[13px] text-brand-fg"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-[color:var(--color-accent)]" />
                Swipe for more looks
              </motion.span>
            ) : holdTip ? (
              <motion.span
                key="hold"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: reduced ? 0 : 0.3 }}
                className="liquid-glass-raised flex items-center gap-2 rounded-full px-3.5 py-1.5 font-sans text-[13px] text-brand-fg"
              >
                <Circle className="h-3 w-3 fill-red-500 text-red-500" />
                Tap for a photo · hold or double tap for video
              </motion.span>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Tabs: which KIND of look the row below holds. Hidden when there is
            only one kind (an event with nothing but effects). */}
        {tabs.length > 1 && (
          <div role="tablist" aria-label="Kinds of looks" className={`flex items-center justify-center ${tabs.length > 4 ? '' : 'gap-0.5 px-3'}`}>
            {tabs.map((t) => {
              const on = t.id === tab;
              const dot = !on && inUse.has(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`look-tab-${t.id}`}
                  aria-selected={on}
                  aria-controls="look-row"
                  onClick={() => {
                    if (on) return;
                    haptic('select');
                    setHint(false);
                    setPickedTab(t.id);
                  }}
                  className={`relative flex min-h-8 items-center font-sans text-[14px] leading-none ${tabs.length > 4 ? 'px-px' : 'px-1'}`}
                >
                  <span
                    className={`relative flex h-7 items-center rounded-full transition-colors ${tabPad(tabs.length)}`}
                    style={{
                      color: on ? 'var(--color-brand-fg)' : 'rgba(240,242,252,0.94)',
                      fontWeight: on ? 650 : 500,
                      textShadow: on ? undefined : '0 1px 3px rgba(0,0,0,0.75)',
                      // A cream or white Frame sits right behind these words.
                      background: on ? undefined : 'rgba(8,8,26,0.42)',
                    }}
                  >
                    {on && (
                      <motion.span
                        aria-hidden
                        layoutId="look-tab-pill"
                        transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38 }}
                        // The shared liquid-glass pill (same glass as every booth
                        // button). `position` is pinned inline: the glass
                        // classes set `position: relative` for their rim.
                        className="liquid-glass-raised is-selected inset-0 rounded-full"
                        style={{ position: 'absolute' }}
                      />
                    )}
                    <span className="relative">{t.label}</span>
                    {dot && (
                      <span
                        aria-hidden
                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full"
                        style={{ background: 'var(--color-accent)', boxShadow: '0 0 0 1.5px rgba(5,6,11,0.7)' }}
                      />
                    )}
                  </span>
                  {dot && <span className="sr-only"> (has a look on)</span>}
                </button>
              );
            })}
          </div>
        )}

        <div
          ref={scrollerRef}
          id="look-row"
          role={tabs.length > 1 ? 'tabpanel' : 'group'}
          aria-labelledby={tabs.length > 1 ? `look-tab-${tab}` : undefined}
          aria-label={tabs.length > 1 ? undefined : 'Looks'}
          onPointerDown={(e) => { setHint(false); swipeRef.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => {
            const start = swipeRef.current;
            swipeRef.current = null;
            if (start && !recording && isSwipeUp(e.clientX - start.x, e.clientY - start.y)) {
              haptic('tap');
              onOpenAll();
            }
          }}
          onPointerCancel={() => { swipeRef.current = null; }}
          className="flex snap-x snap-mandatory scroll-px-4 gap-1 overflow-x-auto overscroll-x-contain px-4 pt-1 hide-scrollbar"
          style={{
            // Sideways is the strip's own scroll; vertical moves stay with us
            // (the swipe-up above) instead of being claimed by the browser.
            touchAction: 'pan-x',
            // Faded edges: the next tile peeks through, which is what says
            // "swipe" before anyone has to read a word.
            WebkitMaskImage: 'linear-gradient(to right, transparent 0, #000 14px, #000 calc(100% - 30px), transparent 100%)',
            maskImage: 'linear-gradient(to right, transparent 0, #000 14px, #000 calc(100% - 30px), transparent 100%)',
          }}
        >
          {showSurprise && (
            <Tile
              active={false}
              label="Surprise"
              ariaLabel="Surprise me — try a random look"
              onClick={surprise}
            >
              <span
                className="flex h-full w-full items-center justify-center"
                style={{ background: 'radial-gradient(circle at 35% 30%, rgba(var(--accent-rgb),0.42), rgba(var(--accent-rgb),0.12) 70%)' }}
              >
                {/* A tumble per roll; under reduced motion the dice just sits. */}
                <motion.span
                  aria-hidden
                  className="flex"
                  animate={reduced ? { rotate: 0, scale: 1 } : { rotate: rolls * 360, scale: rolls > 0 ? [1, 1.22, 1] : 1 }}
                  transition={reduced
                    ? { duration: 0 }
                    : { rotate: { type: 'spring', stiffness: 210, damping: 15 }, scale: { duration: 0.42, ease: 'easeOut' } }}
                >
                  <Dices className="h-[22px] w-[22px] text-brand-fg" strokeWidth={1.8} />
                </motion.span>
              </span>
            </Tile>
          )}
          {/* "None" takes off only THIS tab's look; the rest of the combined
              look stays on (lib/lookStrip deckNoneTile). Clearing everything
              lives in the "More looks" sheet. */}
          <Tile
            active={none.lit}
            label="None"
            ariaLabel={`${LOOK_NONE_LABEL[tab]} — keep your other looks`}
            onClick={() => {
              haptic('select');
              setHint(false);
              if (none.action !== null) runLookAction(none.action, handlers);
              if (none.sparklesOff) onToggleSparkles(false);
            }}
          >
            {/* A plain icon: this used to be a live camera preview, which cost
                the booth frame rate (Dapo, Nov 28 2026). */}
            <Ban className="h-4 w-4 text-brand-muted/70" />
          </Tile>
          {tab === 'effects' && (
          <Tile
            active={sparkles}
            label="Sparkle"
            ariaLabel={sparkles ? 'Sparkle on — layers over any look' : 'Sparkle — layers over any look'}
            onClick={() => {
              haptic('select');
              onToggleSparkles(!sparkles);
              setNamed({ key: Date.now(), text: sparkles ? 'Sparkle off' : 'Sparkle', id: null });
            }}
          >
            <span className="flex h-full w-full items-center justify-center" style={{ background: 'rgba(var(--accent-rgb), 0.2)' }}>
              <Sparkles className="h-5 w-5 text-brand-fg/85" />
            </span>
          </Tile>
          )}
          {visible.length > 0 && <Divider />}

          {visible.map((item, i) => {
            const on = activeIds.has(item.exp.id);
            const fav = guestLooks.favourites.has(item.exp.id);
            return (
              <Fragment key={item.exp.id}>
              {own > 0 && i === own && <Divider />}
              <Tile
                tileRef={(el) => {
                  if (el) tileRefs.current.set(item.exp.id, el);
                  else tileRefs.current.delete(item.exp.id);
                }}
                active={on}
                label={labels.get(item.exp.id) ?? item.label}
                ariaLabel={`${item.title} (${LOOK_TAB_SHORT[item.tab]})${fav ? ', favourite' : ''}`}
                onHold={() => favourite(item.exp.id, 'hold')}
                badge={fav ? <HeartBadge /> : undefined}
                pending={on && (pendingIds?.has(item.exp.id) ?? false) ? item.exp : null}
                onClick={() => {
                  haptic('select');
                  setHint(false);
                  runLookAction(lookTapAction(item, on), handlers);
                }}
              >
                <LookThumb item={item} />
              </Tile>
              </Fragment>
            );
          })}
          {/* Trailing gutter so the last tile can snap clear of the faded edge. */}
          <span aria-hidden className="w-4 shrink-0" />
        </div>
      </div>

      {/* Shutter row: strip + hide controls + camera switch · SHUTTER (tap = photo, hold or
          double tap = video) · More looks. The Photo / Video switch is gone. */}
      <div className="pointer-events-none relative flex min-h-[56px] w-full max-w-md items-center justify-center px-3 [&>*]:pointer-events-auto">
        {/* Wrapped like More looks: the glass classes set `position:
            relative`, which would put the pill back in flow. */}
        {!recording && (
          <div className="absolute left-3">
            {/* In full screen the eye keeps its exact spot: the pill's glass
                and its other buttons only turn invisible around it. */}
            <div className={`liquid-glass-raised flex items-center gap-0.5 rounded-full p-0.5 ${controlsHidden ? 'invisible' : ''}`}>
              {onOpenStripPicker && (
                <button
                  type="button"
                  onClick={() => { haptic('tap'); onOpenStripPicker(); }}
                  aria-label={stripMode ? `Photo strip on, ${stripShots ?? ''} shots — change or turn off` : 'Photo strip — choose how many shots'}
                  aria-pressed={stripMode}
                  className={`pressable relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                    stripMode ? 'is-selected bg-foil text-[color:var(--on-accent)]' : 'text-brand-fg/85'
                  }`}
                >
                  <Film className="h-[18px] w-[18px]" />
                  {stripMode && stripShots != null && (
                    <span
                      className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full font-label text-[10px] font-bold"
                      style={{ background: 'var(--color-accent)', color: 'var(--on-accent)', boxShadow: '0 0 6px rgba(var(--accent-rgb),0.8)' }}
                    >
                      {stripShots}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => { haptic('toggle'); onToggleControls(); }}
                aria-label={controlsHidden ? 'Show controls' : 'Hide controls and go full screen'}
                aria-pressed={controlsHidden}
                title={controlsHidden ? 'Show controls' : 'Full screen'}
                className={`pressable flex h-10 w-10 items-center justify-center rounded-full ${controlsHidden ? 'visible liquid-glass-raised text-brand-fg' : 'text-brand-fg/85'}`}
              >
                {controlsHidden ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}
              </button>
              {onFlip && (
                <button
                  type="button"
                  onClick={() => { haptic('toggle'); onFlip(); }}
                  aria-label="Switch camera (front / back)"
                  title="Switch camera"
                  className="pressable flex h-10 w-10 items-center justify-center rounded-full text-brand-fg/85"
                >
                  <SwitchCamera className="h-[18px] w-[18px]" />
                </button>
              )}
            </div>
          </div>
        )}

        {shutter}

        {/* Wrapped: the glass classes set `position: relative` for their rim,
            which would put the pill back in flow and shove the shutter left. */}
        {!recording && (
          <div className={`absolute right-3 ${controlsHidden ? 'invisible' : ''}`}>
          <button
            type="button"
            onClick={() => { haptic('tap'); setHint(false); onOpenAll(); }}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            className="pressable liquid-glass-raised flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full pl-3 pr-3.5 font-sans text-[13px] font-medium text-brand-fg"
          >
            {/* One soft ring, once, when the first-run hint appears. */}
            {hint && !reduced && (
              <motion.span
                aria-hidden
                initial={{ opacity: 0.7, scale: 1 }}
                animate={{ opacity: 0, scale: 1.3 }}
                transition={{ duration: 1.2, ease: 'easeOut' }}
                className="pointer-events-none absolute inset-0 rounded-full"
                style={{ boxShadow: '0 0 0 2px rgba(var(--accent-rgb),0.8)' }}
              />
            )}
            <LayoutGrid className="h-4 w-4 text-[color:var(--color-accent)]" />
            More looks
          </button>
          </div>
        )}
      </div>
    </div>
  );
}
