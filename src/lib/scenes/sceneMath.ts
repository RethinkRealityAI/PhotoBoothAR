/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Scenes, part 2: the sums. PURE, unit-tested in node: when to look for the
 * guest again, how the cut-out settles, which way the place turns with the
 * phone, how its light falls on the guest, and where copies of them stand.
 */

/* ── when to cut the guest out again ─────────────────────────────────── */

export const SEGMENT_MIN_MS = 30;
export const SEGMENT_MAX_MS = 110;
/** After this long without its turn, the cut-out runs whoever else ran this frame. */
export const SEGMENT_STARVED_MS = 70;

/**
 * How long to leave between two cut-outs, from what one costs on this phone:
 * it may use about half the main thread, never more, and never fewer than
 * about nine a second.
 */
export function segmentInterval(costMs: number): number {
  if (!Number.isFinite(costMs) || costMs <= 0) return SEGMENT_MIN_MS;
  return Math.min(SEGMENT_MAX_MS, Math.max(SEGMENT_MIN_MS, costMs * 2));
}

/** 'no' = keep the picture on screen; 'turn' = run if this frame's inference is free; 'now' = run regardless. */
export function segmentDue(sinceMs: number, costMs: number, newPicture: boolean): 'no' | 'turn' | 'now' {
  if (!newPicture) return 'no';
  const wait = segmentInterval(costMs);
  if (sinceMs < wait - 4) return 'no';
  return sinceMs >= Math.max(wait, SEGMENT_STARVED_MS) ? 'now' : 'turn';
}

/** Running average of the cost: quick to believe a slower phone, slow to forget. */
export function averageCost(prev: number, sample: number): number {
  if (!Number.isFinite(prev)) return sample;
  return prev + (sample - prev) * (sample > prev ? 0.3 : 0.1);
}

/**
 * Steady the cut-out's edge without making it trail behind the guest: where
 * the new mask is sure (near 0 or 1) it wins outright; only where it is unsure
 * (hair, a moving edge) is it mixed with the last one. Writes bytes into `out`
 * and the settled mask into `prev`.
 */
export function settleMask(cur: Float32Array, prev: Float32Array, out: Uint8Array, first: boolean, keep = 0.72): void {
  const n = Math.min(cur.length, prev.length, out.length);
  for (let i = 0; i < n; i++) {
    let v = cur[i];
    if (!first) {
      const d = v - 0.5;
      const unsure = 1 - 4 * d * d;
      v += (prev[i] - v) * unsure * keep;
    }
    prev[i] = v;
    out[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
  }
}

/** Share of the picture that is the guest (0..1), sampled sparsely. */
export function maskCover(mask: ArrayLike<number>): number {
  let sum = 0, n = 0;
  for (let i = 0; i < mask.length; i += 13) { sum += mask[i]; n++; }
  return n > 0 ? sum / n / 255 : 0;
}

/* ── which way the place turns ───────────────────────────────────────── */

interface Quat { x: number; y: number; z: number; w: number }

/** Radians. yaw: turned right; pitch: looking up; roll: the top edge leans left. */
export interface SceneAim { yaw: number; pitch: number; roll: number }

/** Phones are held low and tilted up at the face; the full tilt would leave only sky. */
export const PITCH_SHARE = 0.55;
export const PITCH_LIMIT = 24 * Math.PI / 180;
const ROLL_LIMIT = 40 * Math.PI / 180;

export function wrapAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r <= -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Where the camera points, from the phone's rotation (`q` = the BACK camera's,
 * lib/world/orientation). The front camera looks the other way out of the same
 * phone. Returns null while the phone lies nearly flat: its heading means
 * nothing there, so the caller keeps the last one.
 */
export function aimFromPhone(q: Quat, front: boolean): SceneAim | null {
  const s = front ? -1 : 1;
  // forward = q * (0, 0, -1) (front camera: +1), right = q * (±1, 0, 0)
  const fx = -s * 2 * (q.x * q.z + q.w * q.y);
  const fy = -s * 2 * (q.y * q.z - q.w * q.x);
  const fz = -s * (1 - 2 * (q.x * q.x + q.y * q.y));
  if (Math.hypot(fx, fz) < 0.3) return null;
  const ry = s * 2 * (q.x * q.y + q.w * q.z);
  const pitch = Math.asin(Math.max(-1, Math.min(1, fy)));
  const roll = Math.asin(Math.max(-1, Math.min(1, ry / Math.max(0.3, Math.cos(pitch)))));
  return { yaw: Math.atan2(fx, -fz), pitch, roll };
}

/** The aim the picture uses: heading from where the guest started, tilt softened. */
export function pictureAim(raw: SceneAim, startYaw: number): SceneAim {
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return {
    yaw: wrapAngle(raw.yaw - startYaw),
    pitch: clamp(raw.pitch * PITCH_SHARE, PITCH_LIMIT),
    roll: clamp(raw.roll, ROLL_LIMIT),
  };
}

/** Without motion sensors the place still breathes: a slow, small drift. */
export function driftAim(tSec: number): SceneAim {
  return { yaw: Math.sin(tSec * 0.23) * 0.09, pitch: 0.03 + Math.sin(tSec * 0.31) * 0.02, roll: 0 };
}

/** Move towards the new aim, the short way round. `k` 0..1. */
export function easeAim(cur: SceneAim, to: SceneAim, k: number): SceneAim {
  return {
    yaw: wrapAngle(cur.yaw + wrapAngle(to.yaw - cur.yaw) * k),
    pitch: cur.pitch + (to.pitch - cur.pitch) * k,
    roll: cur.roll + (to.roll - cur.roll) * k,
  };
}

/** Camera ray to place ray, column-major for a mat3 uniform: Ry(-yaw) Rx(pitch) Rz(roll). */
export function aimMatrix(a: SceneAim, out: Float32Array = new Float32Array(9)): Float32Array {
  const cy = Math.cos(-a.yaw), sy = Math.sin(-a.yaw);
  const cx = Math.cos(a.pitch), sx = Math.sin(a.pitch);
  const cz = Math.cos(a.roll), sz = Math.sin(a.roll);
  // Rx * Rz
  const m00 = cz, m01 = -sz;
  const m10 = cx * sz, m11 = cx * cz, m12 = -sx;
  const m20 = sx * sz, m21 = sx * cz, m22 = cx;
  out[0] = cy * m00 + sy * m20; out[1] = m10; out[2] = -sy * m00 + cy * m20;
  out[3] = cy * m01 + sy * m21; out[4] = m11; out[5] = -sy * m01 + cy * m21;
  out[6] = sy * m22; out[7] = m12; out[8] = cy * m22;
  return out;
}

/* ── the place's light on the guest ──────────────────────────────────── */

export interface SceneLight { tint: [number, number, number]; gain: number }

/**
 * A guest lit by a white ceiling lamp does not belong in a sunset. From the
 * average colour (0..1) of what is behind them: a tint pulled towards it, and
 * a little less light in a dark place. Gentle on purpose: skin must stay skin.
 */
export function lightFrom(r: number, g: number, b: number): SceneLight {
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const mid = Math.max(0.05, luma);
  const pull = (c: number) => 1 + (Math.max(0.55, Math.min(1.6, c / mid)) - 1) * 0.42;
  return { tint: [pull(r), pull(g), pull(b)], gain: Math.max(0.8, Math.min(1.04, 0.76 + luma * 0.5)) };
}

/* ── copies of the guest ("Clone me") ────────────────────────────────── */

export const MAX_CLONES = 4;

/**
 * A copy's place on the 9:16 picture. x: its centre moved, in picture widths;
 * y: its bottom edge, in picture heights (the back pair stands higher, its cut
 * edge behind the pair in front).
 */
export interface CloneSlot { scale: number; x: number; y: number; flip: boolean }

const SLOTS: readonly CloneSlot[] = [
  { scale: 0.76, x: -0.31, y: 0, flip: false },
  { scale: 0.76, x: 0.31, y: 0, flip: true },
  { scale: 0.58, x: -0.4, y: 0.2, flip: true },
  { scale: 0.58, x: 0.4, y: 0.2, flip: false },
];

export function cloneSlot(i: number): CloneSlot {
  return SLOTS[Math.max(0, Math.min(SLOTS.length - 1, i))];
}

/** Draw order: the smallest (furthest back) first. */
export function cloneOrder(count: number): number[] {
  return Array.from({ length: Math.min(count, MAX_CLONES) }, (_, i) => i)
    .sort((a, b) => cloneSlot(a).scale - cloneSlot(b).scale || a - b);
}
