/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * TriggerEffects — a transparent, self-contained particle canvas layered over
 * the booth stage. Face triggers (src/lib/studio/triggers.ts) call `fire(style)`
 * imperatively; the RAF loop spawns + integrates particles and idles itself when
 * none remain (zero cost between bursts). No three.js.
 *
 * The canvas element is exposed via the ref so StageCanvas can composite it into
 * CAPTURED photos (an additive optional draw step), so a burst that's on screen
 * at the shutter also lands in the saved image.
 *
 * A fixed 720×1280 internal resolution (the stage's 9:16) keeps particle physics
 * independent of on-screen size; StageCanvas scales it to capture resolution.
 * Burst shapes live in lib/burstFx.ts (pure, tested). They are NOT reduced for
 * prefers-reduced-motion: the guest fires them on purpose (see burstFx.ts).
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { BurstStyle } from '../../lib/studio/triggers';
import { FX_W as W, FX_H as H, addParticles, burstParticles, followMouth, stepParticles, type FxAnchor, type FxParticle } from '../../lib/burstFx';
import { drawBurst, preloadBurstArt, warmBurstArt } from './burstDraw';
import { DEFAULT_FX_PALETTE } from '../../lib/fxSprites';

export interface TriggerEffectsHandle {
  /** Spawn a burst of the given style (no-op if the canvas isn't ready). */
  fire: (style: BurstStyle) => void;
  /** The live canvas element, for capture compositing (null before mount). */
  readonly canvas: HTMLCanvasElement | null;
}

/** Bursts whose pieces are on the festive sheet, so other events never fetch it. */
const FESTIVE: ReadonlySet<BurstStyle> = new Set<BurstStyle>(['gifts', 'candyCanes', 'bells']);

interface Props {
  className?: string;
  /** The styles this surface may fire: their art is fetched before the first gesture. */
  styles?: readonly BurstStyle[];
  /** 'r,g,b' foil colours (lib/fxSprites fxPalette of the event's accents). */
  palette?: readonly string[];
  /** Where the guest's mouth is right now (null = no face): kisses and fire start there. */
  mouth?: () => FxAnchor | null;
}

const TriggerEffects = forwardRef<TriggerEffectsHandle, Props>(function TriggerEffects(
  { className, styles, palette = DEFAULT_FX_PALETTE, mouth },
  ref,
) {
  const paletteRef = useRef(palette);
  const mouthRef = useRef(mouth);
  useEffect(() => { paletteRef.current = palette; mouthRef.current = mouth; });
  const festive = styles?.some((s) => FESTIVE.has(s)) === true;
  useEffect(() => {
    let alive = true;
    // After the camera and the tracker have had their turn on the network.
    const t = window.setTimeout(() => {
      void preloadBurstArt(festive).then(() => { if (alive) warmBurstArt(paletteRef.current); });
    }, 1200);
    return () => { alive = false; window.clearTimeout(t); };
  }, [festive]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<FxParticle[]>([]);
  const rafRef = useRef<number>(0);
  const runningRef = useRef(false);
  const lastRef = useRef(0);
  const clockRef = useRef(0);

  const draw = (ctx: CanvasRenderingContext2D) => drawBurst(ctx, particlesRef.current, clockRef.current, W, H);

  const tick = (now: number) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) { runningRef.current = false; return; }
    // A phone drawing 8 pictures a second still sees a burst last as long as it
    // was meant to: the time is made up in short steps, so nothing jumps.
    const elapsed = Math.min(Math.max((now - lastRef.current) / 1000, 0.001), 0.25);
    lastRef.current = now;
    clockRef.current += elapsed;

    const list = particlesRef.current;
    if (mouthRef.current && list.some((p) => p.kind === 'jet')) followMouth(list, mouthRef.current());
    const steps = Math.ceil(elapsed / 0.05);
    for (let i = 0; i < steps; i++) {
      const born = stepParticles(list, elapsed / steps, Math.random);
      if (born.length > 0) addParticles(list, born);
    }

    draw(ctx);

    if (list.length > 0) {
      rafRef.current = requestAnimationFrame(tick);
    } else {
      runningRef.current = false;
      ctx.clearRect(0, 0, W, H); // leave the canvas fully transparent when idle
    }
  };

  const start = () => {
    if (runningRef.current) return;
    runningRef.current = true;
    lastRef.current = performance.now();
    rafRef.current = requestAnimationFrame(tick);
  };

  useImperativeHandle(ref, () => ({
    fire(style: BurstStyle) {
      if (!canvasRef.current) return;
      void preloadBurstArt(FESTIVE.has(style));
      addParticles(particlesRef.current, burstParticles(style, Math.random, { palette: paletteRef.current, mouth: mouthRef.current?.() ?? null }));
      start();
    },
    get canvas() { return canvasRef.current; },
  }), []);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      runningRef.current = false;
      particlesRef.current.length = 0;
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      aria-hidden="true"
      className={className ?? 'absolute inset-0 w-full h-full pointer-events-none z-30'}
      style={{ display: 'block' }}
    />
  );
});

export default TriggerEffects;
