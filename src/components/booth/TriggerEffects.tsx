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
import { FX_W as W, FX_H as H, addParticles, burstParticles, stepParticles, type FxParticle } from '../../lib/burstFx';
import { drawBurst } from './burstDraw';

export interface TriggerEffectsHandle {
  /** Spawn a burst of the given style (no-op if the canvas isn't ready). */
  fire: (style: BurstStyle) => void;
  /** The live canvas element, for capture compositing (null before mount). */
  readonly canvas: HTMLCanvasElement | null;
}

const TriggerEffects = forwardRef<TriggerEffectsHandle, { className?: string }>(function TriggerEffects(
  { className },
  ref,
) {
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
    const dt = Math.min(Math.max((now - lastRef.current) / 1000, 0.001), 0.05);
    lastRef.current = now;
    clockRef.current += dt;

    const list = particlesRef.current;
    const born = stepParticles(list, dt, Math.random);
    if (born.length > 0) addParticles(list, born);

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
      addParticles(particlesRef.current, burstParticles(style, Math.random));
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
