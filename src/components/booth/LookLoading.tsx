/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A tapped Look that is still loading says how far it is, in the two places a
 * guest looks: on the tile under their finger, and in a pill at the top of the
 * camera picture. One number (lib/lookProgress.ts) covers the Prop's own 3D
 * file and, on a first visit, the face tracker it sits on.
 *
 * These subscribe on their own, so a moving percentage never re-renders Booth.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Sparkles } from 'lucide-react';
import type { Experience } from '../../types';
import { assetUrlsOf } from '../../lib/boothAssets';
import { modelProgress, subscribeModelProgress } from '../../lib/glbCache';
import { getActiveFaceEngineInfo, subscribeFaceEngine } from '../../lib/faceEngine';
import { XR8_TOTAL_BYTES } from '../../lib/faceEngine/xr8Download';
import { lookPercent, neverBackwards, PILL_AFTER_MS, TILE_PERCENT_AFTER_MS, wearsFace, type LoadPart } from '../../lib/lookProgress';

function subscribe(cb: () => void): () => void {
  const a = subscribeModelProgress(cb);
  const b = subscribeFaceEngine(cb);
  return () => { a(); b(); };
}

function percentOf(exp: Experience): number | null {
  const parts: LoadPart[] = [];
  for (const url of assetUrlsOf(exp)) {
    const p = modelProgress(url);
    if (p) parts.push(p);
  }
  const tracker = wearsFace(exp) ? getActiveFaceEngineInfo().downloadPct : null;
  if (tracker !== null) parts.push({ loaded: (tracker / 100) * XR8_TOTAL_BYTES, total: XR8_TOTAL_BYTES });
  return lookPercent(parts);
}

/** null for the first `afterMs`, and while nothing has reported a size. */
function useLookPercent(exp: Experience, afterMs: number): number | null {
  const now = useSyncExternalStore(subscribe, () => percentOf(exp));
  const shown = useRef<{ id: string; pct: number | null }>({ id: exp.id, pct: null });
  if (shown.current.id !== exp.id) shown.current = { id: exp.id, pct: null };
  shown.current.pct = neverBackwards(shown.current.pct, now);
  const [due, setDue] = useState(false);
  useEffect(() => {
    setDue(false);
    const t = window.setTimeout(() => setDue(true), afterMs);
    return () => window.clearTimeout(t);
  }, [exp.id, afterMs]);
  return due ? shown.current.pct : null;
}

/** Over the picture of the tile that was tapped: a ring that fills, with the number in it.
 *  It spins while there is no number yet, and again while the finished file is put together. */
export function LookTileLoading({ exp, size }: { exp: Experience; size: number }) {
  const pct = useLookPercent(exp, TILE_PERCENT_AFTER_MS);
  const reduced = useReducedMotion() ?? false;
  const counting = pct !== null && pct < 100;
  const r = size / 2 - 2;
  const around = 2 * Math.PI * r;
  return (
    <span
      className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[inherit]"
      style={{ background: counting ? 'rgba(5,6,11,0.62)' : 'rgba(5,6,11,0.35)' }}
    >
      <svg
        aria-hidden
        width={size}
        height={size}
        className={`-rotate-90 ${counting || reduced ? '' : 'animate-spin'}`}
      >
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={3} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-accent)" strokeWidth={3} strokeLinecap="round"
          strokeDasharray={around}
          strokeDashoffset={around * (1 - (counting ? Math.max(pct, 3) / 100 : 0.3))}
          style={{ transition: counting ? 'stroke-dashoffset 250ms linear' : undefined }}
        />
      </svg>
      {counting && (
        <span className="absolute font-sans text-[14px] font-semibold tabular-nums text-ivory" data-look-percent>{pct}%</span>
      )}
    </span>
  );
}

function Pill({ exp }: { exp: Experience }) {
  const pct = useLookPercent(exp, PILL_AFTER_MS);
  if (pct === null) return null;
  return (
    <motion.div
      role="progressbar"
      aria-label={`Loading ${exp.name}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25 }}
      className="relative mx-3 flex max-w-[20rem] items-center gap-2 overflow-hidden rounded-full glass-strong border border-gold-400/25 px-4 py-2.5"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-full origin-left transition-transform duration-300"
        style={{ background: 'color-mix(in srgb, var(--color-accent) 38%, transparent)', transform: `scaleX(${pct / 100})` }}
      />
      <Sparkles className="relative h-4 w-4 shrink-0 animate-pulse text-gold-300" aria-hidden />
      {pct < 100 ? (
        <span className="relative flex min-w-0 gap-1.5 font-sans text-[14px] font-medium text-ivory">
          <span className="truncate">Loading {exp.name}</span>
          <span className="shrink-0 tabular-nums">{pct}%</span>
        </span>
      ) : (
        <span className="relative font-sans text-[14px] font-medium text-ivory">Almost ready, get your pose on</span>
      )}
    </motion.div>
  );
}

/** `exp` = the worn Look that is still loading, or null. */
export default function LookLoadingPill({ exp }: { exp: Experience | null }) {
  return <AnimatePresence>{exp !== null && <Pill key={exp.id} exp={exp} />}</AnimatePresence>;
}
