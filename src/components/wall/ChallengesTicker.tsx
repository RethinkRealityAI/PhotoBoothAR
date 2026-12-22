/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ChallengesTicker — subtle rotating ticker of active challenges shown on the wall.
 *
 * - Fetches active challenges via store.fetchChallenges(true) once on mount.
 * - Rotates through them every ~4 s with a cross-fade.
 * - Sits as a fixed bottom strip above the footer, narrow so it doesn't distract.
 * - Gated externally by wallSettings.showChallenges (rendered null if not shown).
 */
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useStore } from '../../store';
import { Challenge } from '../../types';
import { useEvent } from '../../events/EventContext';
import { usePageVisible } from './wallHooks';

const ROTATE_INTERVAL = 4200;

interface Props {
  /** Additional bottom offset (px) so ticker clears any footer chrome */
  bottomOffset?: number;
  /** Told the pill's height in px (0 while there is no pill), so the empty
   *  wall can keep its button and text clear of it. */
  onHeight?: (px: number) => void;
}

function TickerSlide({ challenge, platform }: { challenge: Challenge; platform: boolean }) {
  return (
    <motion.div
      key={challenge.id}
      className={`flex items-center gap-3 ${platform ? 'min-w-0' : ''}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
    >
      <span style={{ fontSize: 'calc(18px * var(--wall-scale, 1))', lineHeight: 1, flexShrink: 0 }}>{challenge.emoji}</span>
      <span
        // Phones: the emoji and the points already say what this is, and the
        // word left the challenge itself three letters wide.
        className={`font-label uppercase tracking-luxe text-champagne/50 mr-1 ${platform ? 'hidden sm:inline' : ''}`}
        style={{ fontSize: 'calc(10px * var(--wall-scale, 1))' }}
      >
        Challenge
      </span>
      <span
        className="font-serif italic text-ivory/80 truncate"
        style={{ fontSize: 'calc(14px * var(--wall-scale, 1))' }}
      >
        {challenge.title}
      </span>
      <span
        className="font-label uppercase tracking-luxe shrink-0 px-2 py-0.5 rounded-full"
        style={{
          fontSize: platform ? 'max(10px, calc(9px * var(--wall-scale, 1)))' : 'calc(9px * var(--wall-scale, 1))',
          background: 'rgba(var(--accent-rgb),0.12)',
          border: '1px solid rgba(var(--accent-rgb),0.22)',
          color: 'rgba(var(--accent-rgb),0.8)',
        }}
      >
        +{challenge.points} pts
      </span>
    </motion.div>
  );
}

export default function ChallengesTicker({ bottomOffset = 0, onHeight }: Props) {
  const { challenges, fetchChallenges } = useStore();
  const platform = useEvent().source === 'db';
  const [index, setIndex] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // A hidden tab throttles this interval rather than stopping it, so every
  // backed-up rotation fires at once on return. Stop it instead.
  const visible = usePageVisible();

  useEffect(() => {
    fetchChallenges(true);
  }, [fetchChallenges]);

  const active = challenges.filter((c) => c.active);

  // Report the pill's height while it is up; 0 once it goes away.
  const onHeightRef = useRef(onHeight);
  onHeightRef.current = onHeight;
  const [pill, setPill] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (pill === null) { onHeightRef.current?.(0); return; }
    const measure = () => onHeightRef.current?.(pill.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(pill);
    return () => ro.disconnect();
  }, [pill]);

  // Auto-rotate
  useEffect(() => {
    if (active.length <= 1 || !visible) return;
    intervalRef.current = setInterval(() => {
      setIndex((i) => (i + 1) % active.length);
    }, ROTATE_INTERVAL);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [active.length, visible]);

  if (active.length === 0) return null;

  const current = active[index % active.length];

  return (
    <div
      className="absolute left-1/2 -translate-x-1/2 z-20 pointer-events-none"
      style={{ bottom: bottomOffset + 8 }}
    >
      <div
        ref={setPill}
        className={`${platform ? 'glass-strong' : 'glass'} flex items-center gap-2 px-5 py-2.5 rounded-full overflow-hidden`}
        style={{
          border: '1px solid rgba(var(--accent-rgb),0.18)',
          boxShadow: '0 0 16px rgba(var(--accent-rgb),0.08)',
          minWidth: 280,
          maxWidth: '90vw',
          justifyContent: 'center',
        }}
      >
        <AnimatePresence mode="wait">
          <TickerSlide key={current.id} challenge={current} platform={platform} />
        </AnimatePresence>

        {active.length > 1 && (
          // Up to four dots on a phone's pill; a long row pushed the words out.
          <div className={`gap-1 ml-3 shrink-0 ${platform && active.length > 4 ? 'hidden sm:flex' : 'flex'}`}>
            {active.map((_, i) => (
              <div
                key={i}
                className="rounded-full transition-all duration-300"
                style={{
                  width: i === index % active.length ? 14 : 4,
                  height: 4,
                  background:
                    i === index % active.length
                      ? 'rgba(var(--accent-rgb),0.75)'
                      : 'rgba(var(--accent-rgb),0.25)',
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
