/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What the pieces of "Bon Voyage" must agree on: where the ship is, and when
 * the horn sounds.
 */
import type * as THREE from 'three';
import { num, type PieceParams } from '../../arSet';

/** The ship's circle. Sea (wake, foam) and ship read the same numbers from their own params. */
export interface Course { x: number; z: number; r: number; lap: number; from: number; len: number }
export function course(p: PieceParams): Course {
  return {
    x: num(p, 'courseX', 0, -2, 2), z: num(p, 'courseZ', 0.1, -2, 2), r: num(p, 'courseR', 0.5, 0.2, 2),
    lap: num(p, 'lap', 24, 4, 200), from: num(p, 'from', 225, -360, 360), len: num(p, 'length', 0.5, 0.1, 2),
  };
}
/** Radians round the circle (0 = +x, 90 degrees = toward the phone). It falls, so the ship passes in front from left to right. */
export const bearing = (c: Course, clock: number) => (c.from * Math.PI) / 180 - (clock / c.lap) * Math.PI * 2;

/**
 * How bright the lights are `t` seconds into the piece: a flare when the horn
 * sounds (`horn`, seconds into the piece), then steady. 1 = steady.
 */
export function hornLight(t: number, horn: number): number {
  const u = t - horn;
  return u < 0 ? 1 : 1 + 1.5 * Math.min(1, u / 0.12) * Math.exp(-u * 1.9);
}

/** A repeatable 0..1 for detail that must look the same on every visit. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rows of numbers in a piece's params, e.g. `[[x, z, r], ...]`. Broken rows are left out. */
export function rows(p: PieceParams, key: string, width: number, max: number): number[][] {
  const v = p[key];
  if (!Array.isArray(v)) return [];
  return v.filter((r): r is number[] => Array.isArray(r) && r.length >= width && r.every((n) => typeof n === 'number' && Number.isFinite(n))).slice(0, max);
}

/**
 * Letters joined into one mesh that still pop up one by one. Every vertex
 * carries `aPop` = the foot of its letter (x, y) and the letter's number;
 * `uPop` is the time since the first one, `uStep` the wait between two.
 */
export interface Pop { uPop: { value: number }; uStep: { value: number } }
export function popLetters<M extends THREE.Material>(mat: M, pop: Pop): M {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, pop);
    s.vertexShader = `attribute vec3 aPop; uniform float uPop, uStep;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      float popK = clamp((uPop - aPop.z * uStep) / .46, 0., 1.), popV = popK - 1.;
      transformed = vec3(aPop.xy, 0.) + (transformed - vec3(aPop.xy, 0.)) * (popK <= 0. ? 0. : 1. + 3.1 * popV * popV * popV + 2.1 * popV * popV);`);
  };
  mat.customProgramCacheKey = () => 'pop-letters';
  return mat;
}
