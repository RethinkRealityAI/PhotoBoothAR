/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * WallNav — paging the live wall by hand, shared by every photo layout.
 *
 * `useWallNav` turns swipes (touch, pen or a mouse drag), arrow keys and the
 * arrow buttons into page steps, and reports `held` for WALL_NAV_HOLD_MS after
 * each one so the layout's own motion pauses while someone looks. Every
 * manual move also tells the wall (WallNavContext) so the host's layout
 * rotation does not swap the layout out from under them.
 *
 * `WallNavArrows` draws the two arrows. They appear when someone touches or
 * moves a pointer over the wall (and briefly when the layout opens, so people
 * learn they are there), then fade away: a projector nobody is touching shows
 * no chrome at all.
 *
 * Platform walls only: layouts opt in with a `navigable` prop, which the
 * frozen legacy walls never pass.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { WALL_NAV_HOLD_MS, keyStep, swipeStep, type NavAxis, type NavStep } from '../../lib/wallNav';
import { usePrefersReducedMotion } from './wallHooks';

/** The wall listens here to hold its layout rotation after a manual move. */
export const WallNavContext = createContext<{ onManual?: () => void }>({});

/** Arrows stay this long after the last touch or pointer move. */
const REVEAL_MS = 3200;

function isEditable(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

export interface WallNavBind {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onPointerCancel: () => void;
  onClickCapture: (e: React.MouseEvent) => void;
  onDragStart: (e: React.DragEvent) => void;
  style: CSSProperties;
}

export function useWallNav({
  axis, enabled, onStep, swipe = true,
}: {
  axis: NavAxis;
  /** False while paging makes no sense: one page only, an arrival on screen, the lightbox open. */
  enabled: boolean;
  onStep: (step: NavStep) => void;
  /** Leave off where the browser already scrolls natively (masonry). */
  swipe?: boolean;
}): { held: boolean; holdSeq: number; step: (s: NavStep) => void; poke: () => void; bind: WallNavBind } {
  const { onManual } = useContext(WallNavContext);
  const [held, setHeld] = useState(false);
  /** Bumps on every manual move, so the hold countdown can restart. */
  const [holdSeq, setHoldSeq] = useState(0);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  const onManualRef = useRef(onManual);
  onManualRef.current = onManual;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  /** Someone is browsing: hold the layout (and the wall's rotation) a while. */
  const hold = useCallback(() => {
    setHeld(true);
    setHoldSeq((n) => n + 1);
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => setHeld(false), WALL_NAV_HOLD_MS);
    onManualRef.current?.();
  }, []);
  useEffect(() => () => {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
  }, []);

  const step = useCallback((s: NavStep) => {
    if (!enabledRef.current) return;
    onStepRef.current(s);
    hold();
  }, [hold]);

  /** Native scrolling (wheel, touch) counts as browsing too; it fires many
   *  times a second, so it re-arms the hold at most twice a second. */
  const lastPoke = useRef(0);
  const poke = useCallback(() => {
    const now = Date.now();
    if (now - lastPoke.current < 500) return;
    lastPoke.current = now;
    hold();
  }, [hold]);

  // Arrow keys / Page Up-Down: a host at the projector laptop.
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isEditable(e.target)) return;
      // A dialog (the photo lightbox, a menu) owns the keys while it is open.
      if (document.querySelector('[aria-modal="true"]') !== null) return;
      const s = keyStep(e.key, axis);
      if (s === null) return;
      e.preventDefault();
      step(s);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, axis, step]);

  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  const bind: WallNavBind = {
    onPointerDown: (e) => {
      if (!swipe || !enabledRef.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e) => {
      const s0 = start.current;
      start.current = null;
      if (s0 === null || s0.id !== e.pointerId) return;
      const s = swipeStep(e.clientX - s0.x, e.clientY - s0.y, axis);
      if (s === null) return;
      // The release of a swipe also lands as a click on whatever tile it
      // ended on: swallow that one, so a swipe never opens the lightbox.
      swallowClick.current = true;
      setTimeout(() => { swallowClick.current = false; }, 400);
      step(s);
    },
    onPointerCancel: () => { start.current = null; },
    onClickCapture: (e) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    // A mouse drag over a photo would start the browser's image drag and
    // the swipe would never finish.
    onDragStart: (e) => { if (swipe) e.preventDefault(); },
    style: swipe
      ? { touchAction: axis === 'x' ? 'pan-y pinch-zoom' : 'pan-x pinch-zoom', userSelect: 'none', WebkitUserSelect: 'none' }
      : {},
  };

  return { held, holdSeq, step, poke, bind };
}

/** True while someone is touching or moving a pointer over the page. */
function useReveal(hint: boolean): boolean {
  const [shown, setShown] = useState(hint);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownRef = useRef(hint);
  useEffect(() => {
    const bump = () => {
      if (!shownRef.current) {
        shownRef.current = true;
        setShown(true);
      }
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        shownRef.current = false;
        setShown(false);
      }, REVEAL_MS);
    };
    if (hint) bump();
    window.addEventListener('pointermove', bump, { passive: true });
    window.addEventListener('pointerdown', bump, { passive: true });
    return () => {
      window.removeEventListener('pointermove', bump);
      window.removeEventListener('pointerdown', bump);
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, [hint]);
  return shown;
}

function Chevron({ dir }: { dir: 'left' | 'right' | 'up' | 'down' }) {
  const rot = { right: 0, down: 90, left: 180, up: 270 }[dir];
  return (
    <svg viewBox="0 0 24 24" width="46%" height="46%" aria-hidden style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M9 5.5 15.5 12 9 18.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Arrow({
  dir, label, onClick, style, reduced,
}: { dir: 'left' | 'right' | 'up' | 'down'; label: string; onClick: () => void; style: CSSProperties; reduced: boolean }) {
  const [bursts, setBursts] = useState(0);
  const offset = dir === 'left' ? { x: -10 } : dir === 'right' ? { x: 10 } : dir === 'up' ? { y: -10 } : { y: 10 };
  return (
    <motion.button
      type="button"
      aria-label={label}
      className="wall-nav-arrow pointer-events-auto absolute flex items-center justify-center rounded-full"
      initial={{ opacity: 0, ...offset }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={{ opacity: 0, ...offset }}
      whileHover={reduced ? undefined : { scale: 1.08 }}
      whileTap={{ scale: 0.9 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      onClick={(e) => {
        e.stopPropagation();
        setBursts((n) => n + 1);
        onClick();
      }}
      style={{
        width: 'max(44px, calc(56px * var(--wall-scale, 1)))',
        height: 'max(44px, calc(56px * var(--wall-scale, 1)))',
        color: '#F7F3EA',
        // Solid tint, no backdrop blur: a blurred card over the drifting wall
        // makes Chromium stop painting what is underneath.
        background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,0.16), rgba(12,12,18,0.62) 62%)',
        border: '1px solid rgba(var(--accent-rgb), 0.45)',
        boxShadow: '0 10px 30px -6px rgba(0,0,0,0.55), 0 0 22px -2px rgba(var(--accent-rgb), 0.35), inset 0 1px 0 rgba(255,255,255,0.18)',
        cursor: 'pointer',
        ...style,
      }}
    >
      <Chevron dir={dir} />
      {/* A little ring of light on each press. */}
      <AnimatePresence>
        {!reduced && bursts > 0 && (
          <motion.span
            key={bursts}
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ border: '2px solid rgba(var(--accent-rgb), 0.9)', boxShadow: '0 0 18px rgba(var(--accent-rgb), 0.8)' }}
            initial={{ scale: 1, opacity: 0.9 }}
            animate={{ scale: 1.7, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * The prev/next arrows (and, while the layout is holding, a small pill that
 * drains until it carries on by itself). Render inside the layout's own
 * `relative` box so they sit inside its room, clear of the header and QR rail.
 */
export function WallNavArrows({
  axis, enabled, held, holdSeq = 0, onStep, status, hint = true,
}: {
  axis: NavAxis;
  enabled: boolean;
  held: boolean;
  /** From useWallNav: restarts the countdown on each move. */
  holdSeq?: number;
  onStep: (s: NavStep) => void;
  /** e.g. "Page 2 of 5"; shown in the pill while held. */
  status?: string;
  /** Show the arrows for a moment when the layout opens. */
  hint?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const revealed = useReveal(hint);
  const shown = enabled && (revealed || held);
  const edge = 'max(10px, calc(18px * var(--wall-scale, 1)))';
  return (
    <div className="pointer-events-none absolute inset-0" style={{ zIndex: 30 }}>
      <AnimatePresence>
        {shown && (axis === 'x' ? (
          <>
            <Arrow key="prev" dir="left" label="Previous page" reduced={reduced} onClick={() => onStep(-1)}
              style={{ left: edge, top: '50%', marginTop: 'min(-22px, calc(-28px * var(--wall-scale, 1)))' }} />
            <Arrow key="next" dir="right" label="Next page" reduced={reduced} onClick={() => onStep(1)}
              style={{ right: edge, top: '50%', marginTop: 'min(-22px, calc(-28px * var(--wall-scale, 1)))' }} />
          </>
        ) : (
          <>
            <Arrow key="prev" dir="up" label="Previous page" reduced={reduced} onClick={() => onStep(-1)}
              style={{ right: edge, top: 'calc(50% - max(50px, calc(64px * var(--wall-scale, 1))))' }} />
            <Arrow key="next" dir="down" label="Next page" reduced={reduced} onClick={() => onStep(1)}
              style={{ right: edge, top: 'calc(50% + max(6px, calc(8px * var(--wall-scale, 1))))' }} />
          </>
        ))}
      </AnimatePresence>
      <AnimatePresence>
        {enabled && held && (
          <motion.div
            key="held"
            className="absolute left-1/2 flex -translate-x-1/2 flex-col items-center overflow-hidden rounded-full"
            style={{
              bottom: 'max(10px, calc(16px * var(--wall-scale, 1)))',
              background: 'rgba(12,12,18,0.66)',
              border: '1px solid rgba(var(--accent-rgb), 0.3)',
              boxShadow: '0 8px 24px -8px rgba(0,0,0,0.6)',
            }}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.25 }}
            role="status"
          >
            <span
              className="whitespace-nowrap font-sans text-ivory/85"
              style={{ fontSize: 'max(11px, calc(13px * var(--wall-scale, 1)))', padding: '6px 16px 5px', letterSpacing: '0.02em' }}
            >
              {status ? `${status} · ` : ''}Playing again in a moment
            </span>
            {/* Drains over the hold; restarts on every move. */}
            <motion.span
              key={holdSeq}
              aria-hidden
              className="block h-[2px] self-stretch"
              style={{ background: 'rgba(var(--accent-rgb), 0.95)', transformOrigin: 'left center' }}
              initial={{ scaleX: 1 }}
              animate={{ scaleX: reduced ? 1 : 0 }}
              transition={{ duration: WALL_NAV_HOLD_MS / 1000, ease: 'linear' }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
