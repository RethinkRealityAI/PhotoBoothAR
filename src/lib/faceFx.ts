/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Where the guest's mouth is on the 720×1280 effects canvas, from the tracked
 * head pose — PURE (no three, no DOM), so kisses and fire breath leave the lips
 * and not the middle of the screen.
 *
 * The pose is the engines' shared convention (lib/faceEngine/types.ts):
 * centimetres, camera at the origin looking down −Z, 63° vertical field of view
 * over the picture, un-mirrored. The stage crops width, never height, for every
 * camera taller than 9:16 or wider, so the vertical scale is the stage height.
 */
import { FX_H, FX_W, type FxAnchor } from './burstFx';

/** Between the lips, head space (faceRig's `mouth` anchor, a touch lower for an open jaw). */
export const MOUTH_POINT: readonly [number, number, number] = [0, -4.4, 5.6];
const FOCAL = FX_H / 2 / Math.tan((63 * Math.PI) / 360);

export interface HeadPose {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
}

function rotate(p: HeadPose, x: number, y: number, z: number): [number, number, number] {
  const tx = 2 * (p.qy * z - p.qz * y);
  const ty = 2 * (p.qz * x - p.qx * z);
  const tz = 2 * (p.qx * y - p.qy * x);
  return [
    x + p.qw * tx + p.qy * tz - p.qz * ty,
    y + p.qw * ty + p.qz * tx - p.qx * tz,
    z + p.qw * tz + p.qx * ty - p.qy * tx,
  ];
}

/** The mouth on the effects canvas, or null when the head is not in front of the camera. */
export function mouthAnchor(pose: HeadPose | null, opts: { mirror: boolean; zoom?: number }): FxAnchor | null {
  if (pose === null) return null;
  const [mx, my, mz] = rotate(pose, MOUTH_POINT[0], MOUTH_POINT[1], MOUTH_POINT[2]);
  const depth = -(pose.pz + mz);
  if (!(depth > 8)) return null;
  const s = opts.mirror ? -1 : 1;
  const k = (FOCAL / depth) * (opts.zoom ?? 1);
  const [fx, fy] = rotate(pose, 0, 0, 1);
  return { x: FX_W / 2 + s * (pose.px + mx) * k, y: FX_H / 2 - (pose.py + my) * k, cm: k, fx: s * fx, fy: -fy };
}

/** Head roll in degrees (0 = upright): how far the head's own up leans sideways. */
export function headRollDeg(pose: HeadPose): number {
  const [ux, uy] = rotate(pose, 0, 1, 0);
  return (Math.atan2(ux, uy) * 180) / Math.PI;
}
