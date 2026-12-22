/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A painted theme-pack backdrop (lib/themePacks): one illustrated scene, a
 * portrait cut for phones and a landscape cut for walls and desktops, brought
 * to life with a slow drift and a layer of falling particles (snow, confetti,
 * sparkle or petals) in the pack's own colours.
 *
 * Same contract as IslandGoldenHour: the root is `[data-tp-backdrop]`, a SIZE
 * container, so one component paints the welcome page, the booth splash, the
 * live wall and the host's thumbnail. Which cut shows is a container query on
 * the root's own shape (styles/themePacks.css), not the window's.
 *
 * Motion is CSS only (transform/opacity). `intro` (welcome page and splash)
 * fades the painting in from a gentle zoom and lets the particles start after
 * it; under prefers-reduced-motion everything holds still unless the guest
 * pressed Replay (`fullMotion`). Thumbnails (`compact`) never move and load
 * the small cut only.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BackdropProps } from './IslandGoldenHour';

export type ParticleKind = 'snow' | 'confetti' | 'sparkle' | 'petals';

export interface PaintedScene {
  /** Folder under /theme-packs/ holding portrait.webp, landscape.webp, thumb.webp. */
  dir: string;
  particles: ParticleKind;
  /** Particle colours, brightest first. */
  colors: readonly string[];
}

/** Deterministic particle field (no Math.random: every render is identical). */
const FIELD: readonly [x: number, size: number, dur: number, delay: number, sway: number][] = Array.from({ length: 26 }, (_, i) => {
  const a = (i * 37) % 100;
  const b = ((i * 53) % 17) / 17;
  const c = ((i * 29) % 11) / 11;
  return [a + (b - 0.5) * 3, 0.55 + b * 0.9, 9 + c * 9, -((i * 1.7) % 18), (c - 0.5) * 2];
});

function Particle({ kind, color }: { kind: ParticleKind; color: string }) {
  switch (kind) {
    case 'snow':
      return <svg viewBox="-10 -10 20 20"><circle r="9" fill={color} opacity="0.92" /></svg>;
    case 'confetti':
      return <svg viewBox="-10 -6 20 12"><rect x="-9" y="-5" width="18" height="10" rx="2" fill={color} /></svg>;
    case 'sparkle':
      return <svg viewBox="-10 -10 20 20"><path d="M0,-10L2,-2L10,0L2,2L0,10L-2,2L-10,0L-2,-2Z" fill={color} /></svg>;
    case 'petals':
      return <svg viewBox="-8 -12 16 20"><path d="M0,6C7,2 8,-6 4,-10C1,-12 -1,-12 -4,-10C-8,-6 -7,2 0,6Z" fill={color} /></svg>;
  }
}

/** 'pre' for the first paint, then 'play' two frames later so the transitions run. */
function useIntroPhase(intro: boolean): 'pre' | 'play' | undefined {
  const [phase, setPhase] = useState<'pre' | 'play' | undefined>(intro ? 'pre' : undefined);
  useEffect(() => {
    if (!intro) return;
    let b = 0;
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setPhase('play')); });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
  }, [intro]);
  return phase;
}

type Cut = 'portrait' | 'landscape';

/**
 * Which cuts to draw. Both used to be in the page with CSS hiding one, and a
 * hidden <img> still downloads: every phone fetched the wide painting too,
 * about 300 KB it never showed. The box picks (same rule as the container query
 * that shows it), and a cut stays once loaded so turning a phone back is instant.
 */
function useCuts(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [cuts, setCuts] = useState<readonly Cut[]>([]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || el === null) return;
    const pick = () => {
      // A box with no size yet (a closed panel) goes by the window.
      const w = el.clientWidth || window.innerWidth;
      const h = el.clientHeight || window.innerHeight;
      const cut: Cut = w >= h ? 'landscape' : 'portrait';
      setCuts((cur) => (cur.includes(cut) ? cur : [...cur, cut]));
    };
    pick();
    const ro = new ResizeObserver(pick);
    ro.observe(el);
    return () => ro.disconnect();
  }, [enabled]);
  return { ref, cuts };
}

export default function PaintedBackdrop({ id, scene, compact = false, intro = false, fullMotion = false }: BackdropProps & { id: string; scene: PaintedScene }) {
  const phase = useIntroPhase(intro && !compact);
  const base = `/theme-packs/${scene.dir}`;
  const { ref, cuts } = useCuts(!compact);
  return (
    <div
      ref={ref}
      data-tp-backdrop={id}
      data-painted=""
      data-particles={scene.particles}
      data-compact={compact ? '' : undefined}
      data-intro={phase}
      data-motion={fullMotion ? 'full' : undefined}
      aria-hidden
    >
      {compact ? (
        <img className="pb-art" src={`${base}/thumb.webp`} alt="" decoding="async" draggable={false} />
      ) : (
        // The small copy (already here from the first look, lib/eventBoot) stands
        // in until the painting has loaded, so the page never sits bare.
        <div className="pb-drift" style={{ background: `url(${base}/thumb.webp) 50% 100% / cover` }}>
          {cuts.map((cut) => (
            <img key={cut} className={`pb-art pb-${cut}`} src={`${base}/${cut}.webp`} alt="" decoding="async" draggable={false} />
          ))}
        </div>
      )}
      {!compact && (
        <div className="pb-particles">
          {FIELD.map(([x, s, t, d, w], i) => (
            <span
              key={i}
              style={{
                left: `${x}%`,
                ['--s' as string]: s,
                ['--t' as string]: `${t}s`,
                ['--d' as string]: `${d}s`,
                ['--w' as string]: w,
              }}
            >
              <Particle kind={scene.particles} color={scene.colors[i % scene.colors.length]} />
            </span>
          ))}
        </div>
      )}
      <div className="pb-shade" />
    </div>
  );
}
