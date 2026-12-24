/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The quiet ways the booth says "this reacts to you" (rules and copy in
 * lib/gestureHint.ts): a note shown once per event, and a one-line nudge.
 * Both sit in the booth's top hint stack and never cover the picture's middle.
 *
 * DOM only, above the stage, so neither can appear in a photo or a clip.
 */
import type { PointerEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { GestureHandIcon } from './GestureCoach';
import type { GestureNudge } from '../../lib/gestureHint';

/** Not a stage tap (a double tap on the stage flips the camera). */
const notStage = {
  onPointerDown: (e: PointerEvent) => e.stopPropagation(),
  onPointerUp: (e: PointerEvent) => e.stopPropagation(),
};

interface Props {
  note: boolean;
  onCloseNote: () => void;
  nudge: GestureNudge | null;
  /** Tapping the nudge opens the card with every move and the on/off switch. */
  onOpen: () => void;
}

export default function GestureHints({ note, onCloseNote, nudge, onOpen }: Props) {
  const reduce = useReducedMotion();
  const from = reduce ? { opacity: 0 } : { opacity: 0, y: -8 };
  return (
    <AnimatePresence mode="wait">
      {note ? (
        <motion.div
          key="gesture-note"
          role="status"
          initial={from}
          animate={{ opacity: 1, y: 0 }}
          exit={from}
          transition={{ duration: 0.25 }}
          {...notStage}
          data-gesture-note
          className="liquid-glass-raised pointer-events-auto mx-3 flex max-w-[21rem] items-center gap-3 rounded-3xl py-2 pl-2.5 pr-1"
        >
          <span
            aria-hidden
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10"
            style={{ boxShadow: 'inset 0 0 0 1px rgba(var(--accent-rgb),0.55)' }}
          >
            <GestureHandIcon on />
            <span className="gesture-glow" />
          </span>
          <span className="min-w-0 flex-1 font-sans text-[13px] leading-snug text-brand-fg/85">
            <span className="block font-semibold text-brand-fg">Some Looks react to you</span>
            When this hand glows, tap it to see the moves or turn them off.
          </span>
          <button
            type="button"
            onClick={onCloseNote}
            aria-label="Dismiss tip"
            className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4 text-brand-fg/60" aria-hidden />
          </button>
        </motion.div>
      ) : nudge ? (
        <motion.button
          key={`gesture-nudge-${nudge.source}`}
          type="button"
          onClick={onOpen}
          initial={from}
          animate={{ opacity: 1, y: 0 }}
          exit={from}
          transition={{ duration: 0.3 }}
          {...notStage}
          data-gesture-nudge
          className="pressable liquid-glass-raised pointer-events-auto flex min-h-11 items-center gap-2 rounded-full px-4"
        >
          <span aria-hidden className="text-[18px] leading-none">{nudge.glyph}</span>
          <span role="status" className="font-sans text-[13px] font-medium text-brand-fg">{nudge.text}</span>
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}
