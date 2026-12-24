import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FAST_HOLD_MS, HeadMotion } from './headMotion';

const mat = (x: number, yaw = 0, scale = 1) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, 0, -45),
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
  new THREE.Vector3(scale, scale, scale),
).toArray();

describe('HeadMotion', () => {
  it('a still head with tracker noise is never fast', () => {
    const h = new HeadMotion();
    for (let i = 0; i < 100; i++) {
      h.push({ t: i * 44, matrix: mat(i % 2 ? 0.07 : -0.07, i % 2 ? 0.0016 : -0.0016) });
      expect(h.isFast(i * 44)).toBe(false);
    }
  });

  it('a quick slide or a quick turn is fast, and stays so for a moment', () => {
    for (const next of [mat(3), mat(0, 0.15), mat(0, 0.15, 1.1)]) {
      const h = new HeadMotion();
      h.push({ t: 0, matrix: mat(0) });
      h.push({ t: 50, matrix: next });
      expect(h.isFast(50)).toBe(true);
      expect(h.isFast(49 + FAST_HOLD_MS)).toBe(true);
      expect(h.isFast(50 + FAST_HOLD_MS)).toBe(false);
    }
  });

  it('a change of scale alone is not a turn', () => {
    const h = new HeadMotion();
    h.push({ t: 0, matrix: mat(0) });
    h.push({ t: 50, matrix: mat(0, 0, 1.3) });
    expect(h.isFast(50)).toBe(false);
  });

  it('a lost face or a long gap is not motion', () => {
    const h = new HeadMotion();
    h.push({ t: 0, matrix: mat(0) });
    h.push({ t: 40, matrix: null });
    h.push({ t: 80, matrix: mat(30) });
    expect(h.isFast(80)).toBe(false);
    h.push({ t: 2000, matrix: mat(-30) });
    expect(h.isFast(2000)).toBe(false);
  });
});
