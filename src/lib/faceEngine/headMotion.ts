/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Is the head moving fast right now? Pure, so it is tested in node.
 *
 * In hybrid mode a second tracker reads expressions on the main thread, and
 * every reading holds up the pose Props and Paint ride on. While the head moves
 * fast the pose matters most and an expression can hardly be read at all, so
 * the reader slows to its longest interval (mediapipeEngine.ts). It never
 * stops: a gesture held through a move must not drop out.
 */
import type { FaceSample } from './types';

/** cm/s and rad/s, well above the tracker's own noise on a still head (~1.5 cm/s, ~0.04 rad/s). */
export const FAST_SPEED_CM_S = 25;
export const FAST_TURN_RAD_S = 1;
/** A sway is slow at each end; stay "fast" this long after the last quick pair of samples. */
export const FAST_HOLD_MS = 500;
/** Samples further apart than this say nothing about the speed. */
const MAX_GAP_MS = 500;

export class HeadMotion {
  private t = Number.NaN;
  private fastUntil = -Infinity;
  private readonly m = new Float64Array(16);

  reset(): void {
    this.t = Number.NaN;
    this.fastUntil = -Infinity;
  }

  /** A new pose sample (column-major matrix, centimetres), or a lost face (null matrix). */
  push(sample: Pick<FaceSample, 't' | 'frameMs' | 'matrix'>): void {
    const { matrix } = sample;
    if (matrix === null) { this.t = Number.NaN; return; }
    const t = sample.frameMs ?? sample.t;
    const dt = (t - this.t) / 1000;
    if (dt > 0 && dt * 1000 <= MAX_GAP_MS) {
      const a = this.m;
      const speed = Math.hypot(matrix[12] - a[12], matrix[13] - a[13], matrix[14] - a[14]) / dt;
      // trace(R1' R2) = 1 + 2 cos(angle); the matrices carry a scale, so divide it out.
      let dot = 0, na = 0, nb = 0;
      for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) {
        dot += matrix[i] * a[i];
        na += a[i] * a[i];
        nb += matrix[i] * matrix[i];
      }
      const cos = ((3 * dot) / Math.sqrt(na * nb) - 1) / 2;
      const turn = Math.acos(Math.min(1, Math.max(-1, cos))) / dt;
      if (speed > FAST_SPEED_CM_S || turn > FAST_TURN_RAD_S) this.fastUntil = sample.t + FAST_HOLD_MS;
    }
    this.t = t;
    for (let i = 0; i < 16; i++) this.m[i] = matrix[i];
  }

  isFast(now: number): boolean {
    return now < this.fastUntil;
  }
}
