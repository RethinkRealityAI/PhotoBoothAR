/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The little note that pops under the top bar when a guest flips the gesture
 * switch: Beamy, a title and one line (copy in lib/gestureToggle.ts). On, a
 * few accent sparkles drift up from Beamy; off, Beamy just nods it through.
 *
 * DOM only, above the stage: StageCanvas composites captures from its own
 * canvas, so this never lands in a photo or clip. Platform booths only (the
 * caller only mounts it where the switch exists).
 */
import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BEAMY_STILL } from '../magic/Magic';
import type { GestureToast as Copy } from '../../lib/gestureToggle';

/** How long the note stays up. Long enough to read one line, short enough not to nag. */
export const GESTURE_TOAST_MS = 2600;

const SPARKS = [
  { x: -14, d: 0, s: 6 },
  { x: 10, d: 0.12, s: 4 },
  { x: -2, d: 0.24, s: 5 },
  { x: 16, d: 0.36, s: 3 },
];

interface Props {
  /** A new `id` replays the note (two quick flips each get their own). */
  toast: (Copy & { on: boolean; id: number }) | null;
  onDone: () => void;
}

export default function GestureToast({ toast, onDone }: Props) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(onDone, GESTURE_TOAST_MS);
    return () => window.clearTimeout(t);
  }, [toast, onDone]);

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          role="status"
          aria-live="polite"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+4.25rem)] z-40 mx-auto flex w-max max-w-[min(92%,340px)] items-center gap-3 rounded-full py-1.5 pl-1.5 pr-4 liquid-glass-raised"
          // `.liquid-glass-raised` sets `position: relative` in the same layer
          // and out-orders `absolute`; inline wins, so the note floats instead
          // of pushing the stage down (BoothTopBar's menu has the same fix).
          style={toast.on
            ? { position: 'absolute', borderColor: 'rgba(var(--accent-rgb),0.55)', boxShadow: '0 12px 36px -14px rgba(0,0,0,0.6), 0 0 22px -6px rgba(var(--accent-rgb),0.55)' }
            : { position: 'absolute', boxShadow: '0 12px 36px -14px rgba(0,0,0,0.6)' }}
        >
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10">
            <motion.img
              src={BEAMY_STILL}
              alt=""
              aria-hidden
              width={360}
              height={330}
              decoding="async"
              className="h-9 w-auto drop-shadow-[0_4px_8px_rgba(10,8,40,0.45)]"
              initial={reduce ? false : { rotate: toast.on ? -14 : 0, y: toast.on ? 4 : 0 }}
              animate={reduce ? {} : toast.on ? { rotate: [-14, 8, 0], y: [4, -3, 0] } : { y: [0, 3, 0] }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
            />
            {toast.on && !reduce && SPARKS.map((p, i) => (
              <motion.span
                key={i}
                aria-hidden
                className="absolute left-1/2 top-1/2 rounded-full"
                style={{ width: p.s, height: p.s, background: 'var(--color-accent)', boxShadow: '0 0 8px rgba(var(--accent-rgb),0.9)' }}
                initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
                animate={{ x: p.x, y: -26 - i * 4, opacity: [0, 1, 0], scale: [0.4, 1, 0.6] }}
                transition={{ duration: 1.1, delay: 0.1 + p.d, ease: 'easeOut' }}
              />
            ))}
          </span>
          <span className="min-w-0">
            <span
              className="block font-label text-[11px] uppercase tracking-[0.14em]"
              style={{ color: toast.on ? 'var(--color-accent)' : undefined }}
            >
              {toast.title}
            </span>
            <span className="block font-sans text-[13px] leading-snug text-brand-fg/85">{toast.line}</span>
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
