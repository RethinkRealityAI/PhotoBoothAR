/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * BoothTopBar — the booth's floating top chrome.
 *
 * The old header was a wrapping row of five labelled glass pills (Wall ·
 * Photos · Upload · Share · Hide) plus the challenge selector and the emblem,
 * stacked above the viewfinder. On a phone it wrapped to two rows and ate the
 * top of the frame — the single most overwhelming thing on the guest's screen,
 * and the reason the frame they were choosing was half-hidden.
 *
 * Now: the emblem floats top-left, and a small cluster of glass circles floats
 * top-right, with the four destinations collapsed behind one "more" circle
 * that opens a floating menu. Same reachability, a fraction of the noise, and
 * the viewfinder is unobstructed.
 *
 * Links are react-router <Link>s, not raw anchors: a full page load in the
 * booth costs the guest a fresh camera-permission round-trip on venue wifi.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Eye, EyeOff, Globe2, MoreHorizontal, ScrollText, Sparkles, SwitchCamera, UploadCloud, Zap, ZapOff } from 'lucide-react';
import { GalleryIcon, MediaStackIcon } from '../ui/MediaIcons';
import ShareButton from '../ui/ShareButton';
import ReportIssueButton from '../support/ReportIssueButton';
import { haptic } from '../../lib/haptics';
import { gestureToggleLabel } from '../../lib/gestureToggle';
import { flashLabel, type FlashMode } from '../../lib/boothFlash';

/** `/e/<slug>` (or `''` in a legacy single-event build) → the slug, or null. */
function slugFromBasePath(basePath: string): string | null {
  const m = /^\/e\/([^/]+)/.exec(basePath);
  return m ? m[1] : null;
}

/** Menu row in the compact (platform) bar: sentence case, readable size. */
const COMPACT_ITEM = 'pressable flex min-h-11 w-full items-center gap-3 rounded-xl px-3 font-sans text-[14px] text-brand-fg/90 hover:bg-white/[0.06]';

/** A floating glass circle — the booth's only chrome shape. */
export function GlassCircle({
  onClick, label, children, active = false,
}: {
  onClick?: () => void;
  label: string;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="pressable liquid-glass-raised flex h-11 w-11 items-center justify-center rounded-full"
      style={active ? { borderColor: 'var(--color-accent)', color: 'var(--color-accent)' } : undefined}
    >
      {children}
    </button>
  );
}

export interface BoothTopBarProps {
  basePath: string;
  uiHidden: boolean;
  onToggleUi: () => void;
  /** Rendered inline before the cluster (the emblem + challenge selector). */
  leading?: ReactNode;
  recording: boolean;
  recordingMs: number;
  /** Front/back camera. Hidden when the device has only one. */
  canFlip: boolean;
  onFlip: () => void;
  /**
   * Platform booths only: the minimal bar — a back circle on the left, then
   * (right) an optional extra circle (the self-timer) and "more", with
   * "Hide controls" tucked into the more menu. Absent ⇒ exactly today's bar,
   * which is what the legacy single-event sites keep.
   */
  compact?: {
    backTo: string; backLabel?: string; extra?: ReactNode;
    /** Phones: the buttons go down the two sides of the picture, off the Frame's title. */
    columns?: boolean;
  };
  /** Map events (Wanderwall): the event's map leads the menu. Absent on every other event. */
  mapTo?: string;
  /** Map-only events: photos never reach the live wall, so it is not in the menu. */
  hideWall?: boolean;
  /** World mode (8th Wall world engine): a "Licences" item in the menu, as its licence asks. */
  licencesHref?: string;
  /**
   * Platform booths whose Look reacts to a face (smile → sparkles…): the
   * guest's on/off switch for those effects (lib/gestureToggle.ts). Absent ⇒
   * no circle, which is every legacy site and every Look without gestures.
   */
  gestures?: { on: boolean; onToggle: () => void };
  /**
   * Platform booths: the flash switch (lib/boothFlash.ts), Off → Auto → On.
   * Absent ⇒ no circle: legacy sites, world mode, and a back camera whose
   * browser offers no light.
   */
  flash?: { mode: FlashMode; onCycle: () => void };
}

/**
 * The flash switch, in the gesture switch's style. On: a bolt in the event's
 * accent, softly glowing. Auto: the same bolt with a small "A". Off: a
 * dimmed, struck-through bolt.
 */
function FlashSwitch({ mode, onCycle }: { mode: FlashMode; onCycle: () => void }) {
  const lit = mode !== 'off';
  return (
    <button
      type="button"
      aria-label={`${flashLabel(mode)}. Tap to change`}
      title={flashLabel(mode)}
      onClick={() => { haptic('toggle'); onCycle(); }}
      data-flash-mode={mode}
      className="pressable liquid-glass-raised relative flex h-11 w-11 items-center justify-center rounded-full transition-[border-color,box-shadow,color] duration-300"
      style={mode === 'on'
        ? { borderColor: 'var(--color-accent)', color: 'var(--color-accent)', boxShadow: '0 0 18px -4px rgba(var(--accent-rgb),0.7)' }
        : mode === 'auto' ? { color: 'var(--color-accent)' } : undefined}
    >
      {lit
        ? <Zap className="h-[18px] w-[18px]" fill={mode === 'on' ? 'currentColor' : 'none'} aria-hidden />
        : <ZapOff className="h-[18px] w-[18px] opacity-55" aria-hidden />}
      {mode === 'auto' && (
        <span
          aria-hidden
          className="absolute bottom-[7px] right-[7px] font-sans text-[10px] font-bold leading-none"
        >
          A
        </span>
      )}
    </button>
  );
}

/**
 * The gesture switch. On: a sparkle in the event's accent, softly glowing.
 * Off: the same sparkle, dimmed, with a slash through it — the universal
 * "muted" mark, readable at a glance without a word of copy.
 */
function GestureSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={gestureToggleLabel(on)}
      title={gestureToggleLabel(on)}
      onClick={() => { haptic('toggle'); onToggle(); }}
      data-gestures={on ? 'on' : 'off'}
      className="pressable liquid-glass-raised relative flex h-11 w-11 items-center justify-center rounded-full transition-[border-color,box-shadow,color] duration-300"
      style={on
        ? { borderColor: 'var(--color-accent)', color: 'var(--color-accent)', boxShadow: '0 0 18px -4px rgba(var(--accent-rgb),0.7)' }
        : undefined}
    >
      <Sparkles className={`h-[18px] w-[18px] transition-opacity duration-300 ${on ? '' : 'opacity-55'}`} aria-hidden />
      {/* The slash draws in when off (a stroke that grows), out when on. */}
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="pointer-events-none absolute h-[22px] w-[22px] text-brand-fg"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
      >
        <line
          x1="4" y1="4" x2="20" y2="20"
          pathLength={1}
          strokeDasharray="1"
          strokeDashoffset={on ? 1 : 0}
          style={{ transition: 'stroke-dashoffset 260ms cubic-bezier(0.16,1,0.3,1)' }}
        />
      </svg>
    </button>
  );
}

export default function BoothTopBar({
  basePath, uiHidden, onToggleUi, leading, recording, recordingMs, canFlip, onFlip, compact, licencesHref, gestures, flash, mapTo, hideWall = false,
}: BoothTopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const boothSlug = slugFromBasePath(basePath);

  // Close on outside press or Escape — a menu that can only be dismissed by
  // hitting its own trigger is a trap on a touch screen.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const columns = compact?.columns === true;
  const DESTS = [
    ...(mapTo ? [{ to: mapTo, label: 'The map', Icon: Globe2 }] : []),
    ...(hideWall ? [] : [{ to: `${basePath}/wall`, label: 'Live wall', Icon: GalleryIcon }]),
    { to: `${basePath}/me`, label: 'My photos', Icon: MediaStackIcon },
    { to: `${basePath}/upload`, label: 'Upload', Icon: UploadCloud },
  ];

  return (
    <div className={`pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between pt-safe-top ${columns ? 'px-1.5' : 'px-3'} ${compact ? 'gap-1.5 [--safe-top:0.5rem]' : 'gap-2 [--safe-top:0.75rem]'}`}>
      <div className={`pointer-events-auto flex gap-2 ${columns ? 'flex-col items-start' : 'items-center'} ${compact ? 'max-[379px]:gap-1' : ''}`}>
        {compact && !recording && (
          <Link
            to={compact.backTo}
            aria-label={compact.backLabel ?? 'Back to the event'}
            title={compact.backLabel ?? 'Back to the event'}
            onClick={() => haptic('tap')}
            className="pressable liquid-glass-raised flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            {mapTo ? <Globe2 className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
          </Link>
        )}
        {leading}
      </div>

      <div ref={wrapRef} className={`pointer-events-auto relative flex gap-2 ${columns ? 'flex-col items-end' : 'items-center'} ${compact ? 'max-[379px]:gap-1' : ''}`}>
        {recording ? (
          // Recording collapses the chrome to one unmistakable indicator —
          // nothing else matters while the camera is rolling.
          <div className="liquid-glass-raised flex items-center gap-2 rounded-full px-3.5 py-2.5">
            <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
            <span className="font-label text-[10px] uppercase tracking-wide text-red-300">
              {Math.floor(recordingMs / 1000)}s
            </span>
          </div>
        ) : (
          <>
            {flash && <FlashSwitch mode={flash.mode} onCycle={flash.onCycle} />}
            {gestures && <GestureSwitch on={gestures.on} onToggle={gestures.onToggle} />}
            {compact?.extra}
            {canFlip && (
              <GlassCircle label="Switch camera (front / back)" onClick={() => { haptic('toggle'); onFlip(); }}>
                <SwitchCamera className="h-[18px] w-[18px]" />
              </GlassCircle>
            )}

            {!compact && (
              <GlassCircle
                label={uiHidden ? 'Show controls' : 'Hide controls — see the full frame'}
                onClick={() => { haptic('toggle'); onToggleUi(); }}
              >
                {uiHidden ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}
              </GlassCircle>
            )}

            <GlassCircle
              label="More"
              active={menuOpen}
              onClick={() => { haptic('tap'); setMenuOpen((o) => !o); }}
            >
              <MoreHorizontal className="h-[18px] w-[18px]" />
            </GlassCircle>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className={compact
                    ? `liquid-glass-raised absolute z-40 flex w-52 flex-col gap-0.5 rounded-2xl p-1.5 ${columns ? 'right-[3.25rem] top-0' : 'right-0 top-14'}`
                    : 'liquid-glass-raised absolute right-0 top-14 z-40 flex w-44 flex-col gap-0.5 rounded-2xl p-1.5'}
                  // `.liquid-glass-raised` sets `position: relative` in the same
                  // utilities layer and out-orders `absolute`, so the open menu
                  // dropped into the row and shoved the circles sideways.
                  style={compact ? { position: 'absolute' } : undefined}
                >
                  {compact && (
                    <button
                      type="button"
                      onClick={() => { haptic('toggle'); setMenuOpen(false); onToggleUi(); }}
                      className={COMPACT_ITEM}
                    >
                      {uiHidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                      {uiHidden ? 'Show controls' : 'Hide controls'}
                    </button>
                  )}
                  {DESTS.map((d) => (
                    <Link
                      key={d.to}
                      to={d.to}
                      onClick={() => { haptic('tap'); setMenuOpen(false); }}
                      className={compact ? COMPACT_ITEM : 'pressable flex min-h-11 items-center gap-3 rounded-xl px-3 font-label text-[10px] uppercase tracking-luxe text-brand-fg/85 hover:bg-white/[0.06]'}
                    >
                      <d.Icon size={16} />
                      {d.label}
                    </Link>
                  ))}
                  <ShareButton
                    label="Share"
                    iconSize={16}
                    className={compact ? COMPACT_ITEM : 'pressable flex min-h-11 w-full items-center gap-3 rounded-xl px-3 font-label text-[10px] uppercase tracking-luxe text-brand-fg/85 hover:bg-white/[0.06]'}
                  />
                  {/* A guest whose booth just broke is the highest-value report
                      we can get, and they have no account to file it from.
                      Only when the path carries a real event slug: in a legacy
                      VITE_EVENT build basePath is '', and those three frozen
                      single-event sites get no new chrome — nor would a ticket
                      from one have an org to route to. */}
                  {licencesHref && (
                    <a
                      href={licencesHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => { haptic('tap'); setMenuOpen(false); }}
                      className={compact ? COMPACT_ITEM : 'pressable flex min-h-11 items-center gap-3 rounded-xl px-3 font-label text-[10px] uppercase tracking-luxe text-brand-fg/85 hover:bg-white/[0.06]'}
                    >
                      <ScrollText size={16} />
                      Licences
                    </a>
                  )}
                  {boothSlug !== null && (
                    <ReportIssueButton
                      label="Report a problem"
                      iconSize={16}
                      prefill={{ source: 'guest_booth', eventSlug: boothSlug }}
                      className={compact ? COMPACT_ITEM : 'pressable flex min-h-11 w-full items-center gap-3 rounded-xl px-3 font-label text-[10px] uppercase tracking-luxe text-brand-fg/85 hover:bg-white/[0.06]'}
                    />
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
    </div>
  );
}
