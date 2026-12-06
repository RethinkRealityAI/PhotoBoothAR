import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseObj } from '../studio/occluder';
import { CANONICAL_POINTS, MP_MESH_POINTS, MP_VERTICAL_FOV_DEG, headMeshFromLandmarks, invertAffine } from './mpMesh';

const canonical = parseObj(
  readFileSync(fileURLToPath(new URL('../../assets/ar/canonical_face_model.obj', import.meta.url)), 'utf8'),
).positions;

/** Column-major: rotate about Y by `yaw` and X by `pitch`, then translate. */
function pose(yaw: number, pitch: number, t: [number, number, number]): number[] {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // R = Ry · Rx
  const r = [
    [cy, sy * sp, sy * cp],
    [0, cp, -sp],
    [-sy, cy * sp, cy * cp],
  ];
  return [r[0][0], r[1][0], r[2][0], 0, r[0][1], r[1][1], r[2][1], 0, r[0][2], r[1][2], r[2][2], 0, t[0], t[1], t[2], 1];
}

function apply(m: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

/** Project camera-space points the way faceRig's camera does (63° vertical, full frame). */
function project(p: [number, number, number], aspect: number) {
  const ty = Math.tan((MP_VERTICAL_FOV_DEG * Math.PI) / 360);
  return { x: (p[0] / (-p[2] * ty * aspect) + 1) / 2, y: (1 - p[1] / (-p[2] * ty)) / 2 };
}

function landmarksFor(m: number[], aspect: number) {
  const lms: { x: number; y: number }[] = [];
  for (let i = 0; i < CANONICAL_POINTS; i++) {
    lms.push(project(apply(m, canonical[i * 3], canonical[i * 3 + 1], canonical[i * 3 + 2]), aspect));
  }
  for (let i = CANONICAL_POINTS; i < MP_MESH_POINTS; i++) lms.push({ ...lms[i < 473 ? 33 : 362] });
  return lms;
}

describe('headMeshFromLandmarks', () => {
  it('has the canonical model it relies on (468 points)', () => {
    expect(canonical.length).toBe(CANONICAL_POINTS * 3);
  });

  it.each([
    ['frontal, portrait', 0, 0, [0, 0, -45] as [number, number, number], 9 / 16],
    ['turned and tilted, landscape', 0.5, -0.25, [3, -2, -38] as [number, number, number], 16 / 9],
  ])('a face that matches the canonical model comes back as the canonical model (%s)', (_n, yaw, pitch, t, aspect) => {
    const m = pose(yaw, pitch, t);
    const out = new Float32Array(MP_MESH_POINTS * 3);
    expect(headMeshFromLandmarks(out, landmarksFor(m, aspect), m, canonical, aspect)).toBe(true);
    let worst = 0;
    for (let i = 0; i < CANONICAL_POINTS * 3; i++) worst = Math.max(worst, Math.abs(out[i] - canonical[i]));
    expect(worst).toBeLessThan(1e-3);
  });

  it('carries an expression: a lower lip that drops in the image drops in the head frame', () => {
    const m = pose(0, 0, [0, 0, -40]);
    const aspect = 9 / 16;
    const lms = landmarksFor(m, aspect);
    lms[17] = { x: lms[17].x, y: lms[17].y + 0.02 }; // 17 = lower lip centre
    const out = new Float32Array(MP_MESH_POINTS * 3);
    expect(headMeshFromLandmarks(out, lms, m, canonical, aspect)).toBe(true);
    expect(out[17 * 3 + 1]).toBeLessThan(canonical[17 * 3 + 1] - 0.5);
    expect(Math.abs(out[17 * 3] - canonical[17 * 3])).toBeLessThan(1e-3);
    // Its neighbour did not move.
    expect(Math.abs(out[0 * 3 + 1] - canonical[0 * 3 + 1])).toBeLessThan(1e-3);
  });

  it('places the irises between their eye corners', () => {
    const m = pose(0, 0, [0, 0, -40]);
    const lms = landmarksFor(m, 1);
    const out = new Float32Array(MP_MESH_POINTS * 3);
    expect(headMeshFromLandmarks(out, lms, m, canonical, 1)).toBe(true);
    for (const i of [468, 473]) {
      expect(Number.isFinite(out[i * 3])).toBe(true);
      expect(Math.abs(out[i * 3 + 2] - 3.5)).toBeLessThan(2); // eye depth on the canonical head
    }
    expect(out[468 * 3]).toBeLessThan(0); // the 33/133 eye sits at −x in the head frame
    expect(out[473 * 3]).toBeGreaterThan(0);
  });

  it('refuses input it cannot trust and leaves `out` untouched', () => {
    const m = pose(0, 0, [0, 0, -40]);
    const lms = landmarksFor(m, 1);
    const out = new Float32Array(MP_MESH_POINTS * 3).fill(7);
    expect(headMeshFromLandmarks(out, lms.slice(0, 468), m, canonical, 1)).toBe(false); // no irises
    expect(headMeshFromLandmarks(out, lms, pose(0, 0, [0, 0, 40]), canonical, 1)).toBe(false); // behind the camera
    expect(headMeshFromLandmarks(out, lms, new Array(16).fill(0), canonical, 1)).toBe(false); // singular
    expect(headMeshFromLandmarks(out, lms, m, canonical, 0)).toBe(false);
    const bad = lms.slice();
    bad[100] = { x: Number.NaN, y: 0.5 };
    expect(headMeshFromLandmarks(out, bad, m, canonical, 1)).toBe(false);
    expect(out.every((v) => v === 7)).toBe(true);
  });
});

describe('invertAffine', () => {
  it('inverts a scaled pose', () => {
    const m = pose(0.3, 0.2, [1, 2, -30]);
    for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) m[k] *= 1.3;
    const inv = new Float64Array(16);
    expect(invertAffine(m, inv)).toBe(true);
    const p = apply(m, 1.5, -2, 3);
    const back = apply(inv, ...p);
    expect(back[0]).toBeCloseTo(1.5, 9);
    expect(back[1]).toBeCloseTo(-2, 9);
    expect(back[2]).toBeCloseTo(3, 9);
  });
});
