/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Small shared tools for the Face Paint designs (designs.ts and livePaints.ts):
 * per-side landmarks, softness, placement and smooth curves, all in eye-spans.
 */
import { type FaceFrame, type Pt } from './features';
import { starPath, type PaintContext } from './shapes';

export type Side = 'L' | 'R';
export const SIDES: Side[] = ['L', 'R'];

/** Per-side landmark accessor + the outward x sign (screen left is −x). */
export function sided(f: FaceFrame, s: Side) {
  const L = s === 'L';
  return {
    out: L ? -1 : 1,
    eyeOuter: L ? f.eyeOuterL : f.eyeOuterR,
    eyeInner: L ? f.eyeInnerL : f.eyeInnerR,
    eyeTop: L ? f.eyeTopL : f.eyeTopR,
    eyeBot: L ? f.eyeBotL : f.eyeBotR,
    brow: L ? f.browL : f.browR,
    browOuter: L ? f.browOuterL : f.browOuterR,
    cheek: L ? f.cheekL : f.cheekR,
    cheekbone: L ? f.cheekboneL : f.cheekboneR,
    underEye: L ? f.underEyeL : f.underEyeR,
    cheekLow: L ? f.cheekLowL : f.cheekLowR,
    side: L ? f.sideL : f.sideR,
    temple: L ? f.templeL : f.templeR,
    jaw: L ? f.jawL : f.jawR,
    chinSide: L ? f.chinL : f.chinR,
    mouth: L ? f.mouthL : f.mouthR,
  };
}

export function eyeCentre(f: FaceFrame, s: Side): Pt {
  const k = sided(f, s);
  return { x: (k.eyeOuter.x + k.eyeInner.x) / 2, y: (k.eyeTop.y + k.eyeBot.y) / 2 };
}

/** Softness in texture px — scales with the texture so 512/1024/2048 agree. */
export function edge(f: FaceFrame, k = 1): number {
  return f.size * 0.006 * k;
}

export function withTransform(ctx: PaintContext, at: Pt, rot: number, body: () => void): void {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(rot);
  body();
  ctx.restore();
}

export function c(colors: string[], i: number, fallback: string): string {
  return colors[i] ?? colors[0] ?? fallback;
}

/** A four-point glint (the light catching glitter). */
export function glint(ctx: PaintContext, at: Pt, r: number, rot = 0): void {
  withTransform(ctx, at, rot, () => {
    starPath(ctx, r, r * 0.2, 4);
    ctx.fill();
  });
}

/** A smooth open curve through every control point (Catmull-Rom), `per` samples a span. */
export function flowPts(ctrl: Pt[], per = 12): Pt[] {
  const out: Pt[] = [];
  const at = (i: number): Pt => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  const cr = (a: number, b: number, d: number, e: number, t: number): number =>
    0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let j = i === 0 ? 0 : 1; j <= per; j++) {
      const t = j / per;
      out.push({ x: cr(p0.x, p1.x, p2.x, p3.x, t), y: cr(p0.y, p1.y, p2.y, p3.y, t) });
    }
  }
  return out;
}

/** `base` shifted by (dx, dy) eye-spans. */
export function shift(f: FaceFrame, base: Pt, dx: number, dy: number): Pt {
  return { x: base.x + dx * f.eyeSpan, y: base.y + dy * f.eyeSpan };
}
