import { describe, expect, it } from 'vitest';
import { FX_H, FX_W } from './burstFx';
import { headRollDeg, mouthAnchor, type HeadPose } from './faceFx';

const at = (px: number, py: number, pz: number, roll = 0): HeadPose => ({ px, py, pz, qx: 0, qy: 0, qz: Math.sin(roll / 2), qw: Math.cos(roll / 2) });

describe('mouthAnchor', () => {
  it('a face in the middle: lips just under the centre, breath straight at the camera', () => {
    const a = mouthAnchor(at(0, 0, -45), { mirror: false })!;
    expect(a.x).toBeCloseTo(FX_W / 2, 6);
    expect(a.y).toBeGreaterThan(FX_H / 2);
    expect(a.y).toBeLessThan(FX_H * 0.65);
    expect(a.fx).toBeCloseTo(0, 6);
  });
  it('mirrors sideways only', () => {
    const p = at(6, 2, -45);
    const a = mouthAnchor(p, { mirror: false })!, b = mouthAnchor(p, { mirror: true })!;
    expect(a.x + b.x).toBeCloseTo(FX_W, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  });
  it('closer means bigger, and nothing without a face in front of the camera', () => {
    expect(mouthAnchor(at(0, 0, -30), { mirror: false })!.cm).toBeGreaterThan(mouthAnchor(at(0, 0, -60), { mirror: false })!.cm);
    expect(mouthAnchor(null, { mirror: false })).toBeNull();
    expect(mouthAnchor(at(0, 0, 10), { mirror: false })).toBeNull();
  });
});

describe('headRollDeg', () => {
  it('reads a sideways lean and nothing else', () => {
    expect(headRollDeg(at(0, 0, -45))).toBeCloseTo(0, 6);
    expect(Math.abs(headRollDeg(at(0, 0, -45, Math.PI / 9)))).toBeCloseTo(20, 4);
  });
});
