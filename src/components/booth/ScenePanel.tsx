/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ScenePanel: the booth's furniture while a scene is on (lib/scenes).
 *  - "Clone me" drops a copy of the guest, as they stand now, into the scene
 *    behind them (up to four), with Undo beside it;
 *  - a small chip while the place loads, and "Step into the picture" when it
 *    is on but nobody is in front of the camera.
 * DOM only: never in a photo or clip.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, PersonStanding, Undo2, UsersRound } from 'lucide-react';
import type { SceneStage } from '../../lib/scenes/sceneStage';
import { MAX_CLONES } from '../../lib/scenes/sceneMath';
import { haptic } from '../../lib/haptics';
import { useDeckGap } from './useDeckGap';

const POSE_TIP_MS = 3200;

export default function ScenePanel({ stage, onFailed }: { stage: SceneStage | null; onFailed: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const gap = useDeckGap(ref);
  useSyncExternalStore(stage?.subscribe ?? noSubscribe, stage?.getVersion ?? zero, zero);
  const [nobody, setNobody] = useState(false);
  const [poseTip, setPoseTip] = useState<'pose' | 'close' | null>(null);
  const [flash, setFlash] = useState(0);
  const status = stage?.status ?? 'loading';
  const clones = stage?.cloneCount ?? 0;

  useEffect(() => {
    if (!stage) return;
    const t = window.setInterval(() => setNobody(stage.nobody(performance.now())), 500);
    return () => window.clearInterval(t);
  }, [stage]);
  const failedRef = useRef(onFailed);
  failedRef.current = onFailed;
  useEffect(() => { if (status === 'failed') failedRef.current(); }, [status]);
  useEffect(() => {
    if (poseTip === null) return;
    const t = window.setTimeout(() => setPoseTip(null), POSE_TIP_MS);
    return () => window.clearTimeout(t);
  }, [poseTip, clones]);

  const clone = () => {
    if (!stage?.addClone()) return;
    haptic('success');
    setFlash((n) => n + 1);
    setPoseTip(stage.closeUp ? 'close' : stage.cloneCount === 1 ? 'pose' : null);
  };
  const full = clones >= MAX_CLONES;
  const tip = status === 'loading' ? 'Getting the scene ready…'
    : nobody ? 'Step into the picture'
      : poseTip === 'close' ? 'Hold the phone further away to fit all of you in'
        : poseTip === 'pose' ? 'That’s one of you. Move over and strike a new pose!' : null;

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 z-20">
      {/* The moment a copy is taken: a quick soft flash. */}
      {flash > 0 && (
        <motion.div key={flash} aria-hidden className="absolute inset-0 bg-white" initial={{ opacity: 0.45 }} animate={{ opacity: 0 }} transition={{ duration: 0.35 }} />
      )}
      <div
        className="absolute flex flex-col items-start gap-2"
        style={{
          left: 'calc(var(--stage-bleed-x, 0px) + 0.75rem)',
          right: 'calc(var(--stage-bleed-x, 0px) + 0.75rem)',
          bottom: gap !== null ? `${gap}px` : 'calc(var(--stage-bleed-y, 0px) + 5.5rem)',
        }}
      >
        <div role="status" aria-live="polite" className="max-w-full self-start">
          <AnimatePresence mode="wait">
            {tip !== null && (
              <motion.span
                key={tip}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.22 }}
                className="liquid-glass-raised flex items-center gap-2 rounded-full px-3.5 py-1.5 font-sans text-[13px] text-brand-fg"
              >
                {status === 'loading'
                  ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[color:var(--color-accent)]" aria-hidden />
                  : nobody ? <PersonStanding className="h-3.5 w-3.5 shrink-0 text-[color:var(--color-accent)]" aria-hidden /> : null}
                {tip}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        {status === 'ready' && (
          <div
            className="pointer-events-auto flex items-center gap-2"
            // Taps here are not stage taps (a double tap on the stage flips the camera).
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={clone}
              disabled={full || nobody}
              aria-label={full ? 'Clone me: all four copies are in the picture' : 'Clone me: add a copy of yourself to the scene'}
              className="pressable liquid-glass-raised flex min-h-11 items-center gap-2 rounded-full pl-3.5 pr-4 font-sans text-[14px] font-semibold text-brand-fg transition-opacity disabled:opacity-55"
            >
              <UsersRound className="h-[18px] w-[18px] text-[color:var(--color-accent)]" aria-hidden />
              Clone me
              {clones > 0 && <span className="tabular-nums text-brand-fg/70">{clones}/{MAX_CLONES}</span>}
            </button>
            {clones > 0 && (
              <button
                type="button"
                onClick={() => { haptic('toggle'); stage?.undoClone(); }}
                aria-label="Take the last copy away"
                className="pressable liquid-glass-raised flex h-11 w-11 items-center justify-center rounded-full"
              >
                <Undo2 className="h-[18px] w-[18px] text-brand-fg/85" aria-hidden />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const noSubscribe = () => () => {};
const zero = () => 0;
