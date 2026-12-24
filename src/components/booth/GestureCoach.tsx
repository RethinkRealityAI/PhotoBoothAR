/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Try this" — the card behind the booth's hand button: what the Look that is
 * on reacts to, and the on/off switch. It opens only when the guest asks for it
 * (the quiet hints are GestureHints.tsx). Copy comes from lib/gestureCoach.ts.
 *
 * DOM only, above the stage: StageCanvas composites the photo and the clip
 * from its own canvas, so this card can never appear in a capture.
 */
import { useEffect } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Hand, Sparkles, X } from 'lucide-react';
import { COACH_VISIBLE_MS, type GestureCoach as Coach } from '../../lib/gestureCoach';
import { gestureToggleLabel } from '../../lib/gestureToggle';
import { haptic } from '../../lib/haptics';

interface Props {
  coach: Coach | null;
  open: boolean;
  onClose: () => void;
  /**
   * The guest's gesture switch, shown at the foot of the card (platform
   * booths). Off: the card still opens, says gestures are off and shows what
   * the Look would do, with the switch to turn them back on.
   */
  gestures?: { on: boolean; onToggle: () => void };
}

export default function GestureCoach({ coach, open, onClose, gestures }: Props) {
  const reduce = useReducedMotion();
  const off = gestures !== undefined && !gestures.on;
  const shown = open && (coach !== null || gestures !== undefined);
  useEffect(() => {
    if (!shown) return;
    const t = window.setTimeout(onClose, COACH_VISIBLE_MS);
    return () => window.clearTimeout(t);
  }, [shown, coach, onClose]);

  const title = off ? 'Gestures are off' : coach?.title ?? 'Gestures are on';
  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          key={off ? 'gestures-off' : coach?.key ?? 'gestures-on'}
          role="status"
          aria-live="polite"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          // Not a stage tap (a double tap on the stage flips the camera).
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute inset-x-0 top-[16%] z-30 mx-auto w-[min(88%,320px)]"
        >
          <div className="liquid-glass-raised relative block w-full overflow-hidden rounded-3xl px-4 pb-4 pt-2 text-left shadow-[0_18px_50px_-18px_rgba(0,0,0,0.6)]">
            <span className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/20">
                <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden />
              </span>
              <span className="flex-1 font-label text-[11px] uppercase tracking-[0.14em] text-brand-fg/85">
                {title}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="pressable -mr-2 flex h-11 w-11 items-center justify-center rounded-full"
              >
                <X className="h-4 w-4 text-brand-fg/60" aria-hidden />
              </button>
            </span>
            {coach && (
              <span className={`mt-1 flex flex-col gap-2.5 transition-opacity duration-300 ${off ? 'opacity-55' : ''}`}>
                {coach.steps.map((s, i) => (
                  <span key={s.source} className="flex items-center gap-3">
                    <motion.span
                      aria-hidden
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[28px] leading-none ring-1 ring-white/15"
                      initial={reduce || off ? false : { scale: 0.4, rotate: -12, opacity: 0 }}
                      animate={reduce || off
                        ? { opacity: 1 }
                        : { scale: [0.4, 1.12, 1], rotate: [-12, 6, 0], opacity: 1, y: [0, 0, -2, 0, 2, 0] }}
                      transition={reduce || off ? { duration: 0.2 } : { duration: 1.4, delay: 0.08 + i * 0.12, times: [0, 0.3, 0.45, 0.65, 0.85, 1] }}
                    >
                      {s.glyph}
                    </motion.span>
                    <span className="min-w-0">
                      <span className="block font-sans text-[15px] font-semibold leading-tight text-brand-fg">{s.doThis}</span>
                      <span className="mt-0.5 block font-sans text-[13px] leading-snug text-brand-fg/70">{s.result}</span>
                    </span>
                  </span>
                ))}
              </span>
            )}
            {coach?.needsHand && !off && (
              <span className="mt-3 flex items-center gap-1.5 font-sans text-[11px] text-brand-fg/60">
                <Hand className="h-3.5 w-3.5" aria-hidden /> Hold your hand up where the camera can see it
              </span>
            )}
            {gestures && (
              <button
                type="button"
                role="switch"
                aria-checked={gestures.on}
                aria-label={gestureToggleLabel(gestures.on)}
                onClick={() => { haptic('toggle'); gestures.onToggle(); }}
                className="pressable mt-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl bg-white/[0.07] px-3.5 ring-1 ring-white/10"
              >
                <span className="font-sans text-[13px] font-medium text-brand-fg">Gesture effects</span>
                <span
                  aria-hidden
                  className="relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300"
                  style={{ background: gestures.on ? 'var(--color-accent)' : 'rgba(255,255,255,0.18)' }}
                >
                  <span
                    className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.35)] transition-[left] duration-300"
                    style={{ left: gestures.on ? 'calc(100% - 1.375rem)' : '0.125rem' }}
                  />
                </span>
              </button>
            )}
            {/* Time left — the card closes itself; this says when. */}
            <motion.span
              aria-hidden
              className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-accent/70"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: COACH_VISIBLE_MS / 1000, ease: 'linear' }}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * The side-rail gesture button: opens the card (what this Look reacts to, and
 * the on/off switch). A hand with a sparkle in the event's accent; dimmed,
 * with no sparkle, while gestures are off. `glow`: a Look that reacts was just
 * picked, so it pulses a few times (a new number plays it again).
 */
export function GestureButton({ on, glow = 0, onOpen }: { on: boolean; glow?: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={on ? 'Gestures: see what this Look reacts to' : 'Gestures are off: tap to see and turn on'}
      data-gestures={on ? 'on' : 'off'}
      className="pressable liquid-glass-raised relative flex h-11 w-11 items-center justify-center rounded-full transition-[box-shadow,border-color] duration-300"
      style={on ? { borderColor: 'rgba(var(--accent-rgb),0.55)', boxShadow: '0 0 16px -5px rgba(var(--accent-rgb),0.75)' } : undefined}
    >
      <GestureHandIcon on={on} />
      {on && glow > 0 && <span key={glow} className="gesture-glow" aria-hidden />}
    </button>
  );
}

/** The hand with its sparkle, drawn the same on the button and in the note about it. */
export function GestureHandIcon({ on }: { on: boolean }) {
  return (
    <>
      <Hand className={`h-[19px] w-[19px] text-brand-fg transition-opacity duration-300 ${on ? '' : 'opacity-50'}`} strokeWidth={1.9} aria-hidden />
      <Sparkles
        className={`absolute right-[7px] top-[6px] h-[11px] w-[11px] text-[color:var(--color-accent)] transition-[opacity,transform] duration-300 ${on ? 'opacity-100 scale-100' : 'opacity-0 scale-50'}`}
        strokeWidth={2.4}
        aria-hidden
      />
    </>
  );
}
