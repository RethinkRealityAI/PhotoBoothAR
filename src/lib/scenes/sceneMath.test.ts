/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_CLONES, SEGMENT_MAX_MS, SEGMENT_MIN_MS, aimFromPhone, aimMatrix, averageCost, cloneOrder, cloneSlot, easeAim, lightFrom,
  maskCover, pictureAim, segmentDue, segmentInterval, settleMask, wrapAngle,
} from './sceneMath';
import { DOOR_HALF_W, PORTAL_START, portalStep, wrapSpan, type PortalPass } from './portalMath';
import { neonLines } from './nameInLights';

describe('when to look for the guest', () => {
  it('spends about half the main thread, within limits', () => {
    expect(segmentInterval(0)).toBe(SEGMENT_MIN_MS);
    expect(segmentInterval(NaN)).toBe(SEGMENT_MIN_MS);
    expect(segmentInterval(25)).toBe(50);
    expect(segmentInterval(400)).toBe(SEGMENT_MAX_MS);
  });
  it('never on an old picture; yields its turn, but not for ever', () => {
    expect(segmentDue(1000, 10, false)).toBe('no');
    expect(segmentDue(10, 10, true)).toBe('no');
    expect(segmentDue(40, 10, true)).toBe('turn');
    expect(segmentDue(75, 10, true)).toBe('now');
    expect(segmentDue(75, 50, true)).toBe('no');
  });
  it('believes a slow phone faster than a fast one', () => {
    expect(averageCost(NaN, 20)).toBe(20);
    expect(averageCost(20, 40) - 20).toBeGreaterThan(20 - averageCost(20, 0));
  });
});

describe('settleMask', () => {
  it('a sure new edge wins at once; an unsure one is mixed with the last', () => {
    const prev = new Float32Array([0, 0, 1]);
    const out = new Uint8Array(3);
    settleMask(new Float32Array([1, 0.5, 0.5]), prev, out, false);
    expect(out[0]).toBe(255);
    expect(prev[1]).toBeLessThan(0.2);
    expect(prev[2]).toBeGreaterThan(0.8);
  });
  it('the first one is taken as it is', () => {
    const out = new Uint8Array(2);
    settleMask(new Float32Array([0.5, 2]), new Float32Array(2), out, true);
    expect([...out]).toEqual([128, 255]);
  });
  it('cover', () => {
    expect(maskCover(new Uint8Array(100).fill(255))).toBe(1);
    expect(maskCover([])).toBe(0);
  });
});

describe('the way the place turns', () => {
  const up = (a: number) => ({ x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) });
  it('an upright phone looks level, front and back opposite ways', () => {
    const q = { x: 0, y: 0, z: 0, w: 1 };
    expect(aimFromPhone(q, false)!.pitch).toBeCloseTo(0);
    expect(Math.abs(aimFromPhone(q, false)!.yaw)).toBeCloseTo(0);
    expect(Math.abs(aimFromPhone(q, true)!.yaw)).toBeCloseTo(Math.PI);
  });
  it('tilting the back camera up tilts the front camera down', () => {
    expect(aimFromPhone(up(0.4), false)!.pitch).toBeCloseTo(0.4);
    expect(aimFromPhone(up(0.4), true)!.pitch).toBeCloseTo(-0.4);
  });
  it('a phone lying flat has no heading', () => {
    expect(aimFromPhone(up(Math.PI / 2), false)).toBeNull();
  });
  it('is counted from where the guest started, and eases the short way', () => {
    expect(pictureAim({ yaw: -3, pitch: 2, roll: 0 }, 3).yaw).toBeCloseTo(Math.PI * 2 - 6);
    expect(easeAim({ yaw: 3, pitch: 0, roll: 0 }, { yaw: -3, pitch: 0, roll: 0 }, 0.5).yaw).toBeCloseTo(Math.PI, 1);
    expect(wrapAngle(Math.PI * 5)).toBeCloseTo(Math.PI);
  });
  it('the matrix is a rotation: turning right looks to the right', () => {
    const m = aimMatrix({ yaw: 0.5, pitch: 0, roll: 0 });
    // m * (0, 0, -1): straight ahead, turned towards +x
    expect(-m[6]).toBeCloseTo(Math.sin(0.5));
    expect(-m[8]).toBeCloseTo(-Math.cos(0.5));
  });
});

describe('light and clones', () => {
  it('grey light leaves the guest alone; a sunset warms them, gently', () => {
    expect(lightFrom(0.5, 0.5, 0.5).tint.map((v) => Math.round(v * 100))).toEqual([100, 100, 100]);
    const warm = lightFrom(0.9, 0.4, 0.2);
    expect(warm.tint[0]).toBeGreaterThan(1);
    expect(warm.tint[2]).toBeLessThan(1);
    expect(warm.tint[2]).toBeGreaterThan(0.75);
    expect(lightFrom(0, 0, 0).gain).toBeGreaterThanOrEqual(0.8);
  });
  it('copies: the furthest are drawn first, never more than there are places', () => {
    const order = cloneOrder(9);
    expect(order).toHaveLength(MAX_CLONES);
    for (let i = 1; i < order.length; i++) expect(cloneSlot(order[i]).scale).toBeGreaterThanOrEqual(cloneSlot(order[i - 1]).scale);
  });
});

describe('walking through the doorway', () => {
  const walk = (zs: number[], x = 0, s: PortalPass = PORTAL_START): PortalPass => {
    for (let i = 1; i < zs.length; i++) s = portalStep(s, x, 1.4, zs[i], zs[i - 1]);
    return s;
  };
  it('through and back out again', () => {
    const inside = walk([1, 0.5, 0.2, 0.08, 0, -0.1, -0.3, -1]);
    expect(inside).toEqual({ inside: true, through: null });
    expect(walk([-1, -0.3, -0.08, 0.05, 0.3], 0, inside).inside).toBe(false);
  });
  it('leaning in and stepping back leaves the guest outside', () => {
    expect(walk([1, 0.2, 0.08, 0.02, 0.09, 0.3]).inside).toBe(false);
  });
  it('one big step between two pictures still counts', () => {
    expect(walk([0.3, -0.3]).inside).toBe(true);
  });
  it('walking around the arch, or a jump of the tracker, does not', () => {
    expect(walk([1, 0.05, -1], DOOR_HALF_W + 0.5).inside).toBe(false);
    expect(walk([2, -2]).inside).toBe(false);
  });
  it('a place that is not a full turn repeats a whole number of times', () => {
    expect(wrapSpan(360)).toBe(360);
    for (const s of [60, 100, 120, 170, 240]) expect((360 / wrapSpan(s)) % 2).toBeCloseTo(0);
  });
});

describe('neonLines', () => {
  it('never more than a sign can hold', () => {
    for (const n of ['', 'Ada', 'Solstice Holiday Voyage', 'x'.repeat(90), 'The Very Long Company Winter Celebration Party']) {
      expect(neonLines(n).length).toBeLessThanOrEqual(3);
      expect(neonLines(n).join('').length).toBeLessThanOrEqual(41);
    }
  });
});
