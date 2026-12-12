import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RETOUCH_ID, RETOUCH_LOOKS, blur, measure, retouchLook, rollOff, runRetouch, skinWeight,
  type RetouchLookId,
} from './retouch';

/** A w×h test picture: a dim, slightly blue room with a warm face-ish patch. */
function scene(w: number, h: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4;
      const face = (x - w / 2) ** 2 + (y - h / 2) ** 2 < (w / 4) ** 2;
      const shade = 0.5 + 0.5 * (x / w);
      d[j] = face ? 150 * shade : 50 + 40 * (y / h);
      d[j + 1] = face ? 105 * shade : 55 + 40 * (y / h);
      d[j + 2] = face ? 85 * shade : 75 + 40 * (y / h);
      d[j + 3] = 255;
    }
  }
  return d;
}

const W = 64, H = 112;
const mean = (d: Uint8ClampedArray, c: number) => {
  let s = 0;
  for (let j = c; j < d.length; j += 4) s += d[j];
  return s / (d.length / 4);
};

describe('looks', () => {
  it('ships Natural Fix (default), Event Glow and Crisp Pop', () => {
    expect(RETOUCH_LOOKS.map((l) => l.label)).toEqual(['Natural Fix', 'Event Glow', 'Crisp Pop']);
    expect(DEFAULT_RETOUCH_ID).toBe('natural');
    expect(retouchLook('nope')).toBeNull();
  });
});

describe('building blocks', () => {
  it('roll-off is continuous at 0.82 and maps 1 to 1', () => {
    expect(rollOff(0.5)).toBe(0.5);
    expect(rollOff(0.82)).toBeCloseTo(0.82, 6);
    expect(rollOff(1)).toBeCloseTo(1, 6);
    expect(rollOff(0.9)).toBeLessThan(0.95);
    expect(rollOff(0.9)).toBeGreaterThan(0.82);
  });

  it('skin weight peaks at 25° and wraps round the hue circle', () => {
    expect(skinWeight(25)).toBe(1);
    expect(skinWeight(200)).toBeLessThan(0.01);
    expect(skinWeight(355)).toBeCloseTo(skinWeight(55), 6);
  });

  it('blur keeps a flat field flat (small and large sigma)', () => {
    const src = new Float32Array(40 * 30).fill(0.4);
    for (const s of [1, 18]) for (const v of blur(src, 40, 30, s)) expect(v).toBeCloseTo(0.4, 5);
  });

  it('measure ignores pixels under the Frame', () => {
    const bright = scene(W, H);
    // Paint the left half white, and mark it as Frame.
    const mask = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) {
      const i = y * W + x;
      bright.set([255, 255, 255, 255], i * 4);
      mask[i] = 255;
    }
    const recipe = retouchLook('natural')!.recipe;
    const withMask = measure(bright, W, H, recipe, mask);
    const plain = measure(bright, W, H, recipe, null);
    expect(withMask.hi[1]).toBeLessThan(plain.hi[1]);
  });

  it('measure on an empty sample is neutral, never NaN', () => {
    const s = measure(new Uint8ClampedArray(0), 0, 0, retouchLook('pop')!.recipe);
    expect(s).toEqual({ gain: [1, 1, 1], lo: [0, 0, 0], hi: [1, 1, 1], gamma: 1 });
  });
});

describe('runRetouch', () => {
  const ids: RetouchLookId[] = ['natural', 'glow', 'pop'];

  it.each(ids)('%s brightens a dim photo', (id) => {
    const src = scene(W, H);
    const out = runRetouch({ w: W, h: H, composite: src, lookId: id, scale: W / 1080 });
    expect(out.length).toBe(src.length);
    const lum = (d: Uint8ClampedArray) => 0.2126 * mean(d, 0) + 0.7152 * mean(d, 1) + 0.0722 * mean(d, 2);
    expect(lum(out)).toBeGreaterThan(lum(src));
  });

  it.each(ids)('%s white balance pulls a blue cast back (bounded gains)', (id) => {
    const s = measure(scene(W, H), W, H, retouchLook(id)!.recipe);
    expect(s.gain[2]).toBeLessThan(1);
    expect(s.gain[0]).toBeGreaterThan(1);
    for (const g of s.gain) { expect(g).toBeGreaterThanOrEqual(0.94); expect(g).toBeLessThanOrEqual(1.06); }
  });

  it('leaves Frame pixels exactly as they were', () => {
    const base = scene(W, H);
    const composite = new Uint8ClampedArray(base);
    const mask = new Uint8ClampedArray(W * H * 4);
    // A solid gold Frame band along the top 10 rows.
    for (let i = 0; i < W * 10; i++) {
      composite.set([212, 175, 55, 255], i * 4);
      mask[i * 4 + 3] = 255;
    }
    const out = runRetouch({ w: W, h: H, composite, base, mask, lookId: 'pop', scale: W / 1080 });
    for (let i = 0; i < W * 10; i++) {
      expect([out[i * 4], out[i * 4 + 1], out[i * 4 + 2]]).toEqual([212, 175, 55]);
    }
    // ...while the camera picture below it changed.
    const j = (60 * W + 32) * 4;
    expect(out[j]).not.toBe(base[j]);
  });

  it('the three looks differ from each other', () => {
    const src = scene(W, H);
    const outs = ids.map((id) => runRetouch({ w: W, h: H, composite: src, lookId: id, scale: W / 1080 }));
    expect(Array.from(outs[0])).not.toEqual(Array.from(outs[1]));
    expect(Array.from(outs[0])).not.toEqual(Array.from(outs[2]));
  });

  it('Event Glow is warmer than Natural Fix', () => {
    const src = scene(W, H);
    const nat = runRetouch({ w: W, h: H, composite: src, lookId: 'natural', scale: W / 1080 });
    const glow = runRetouch({ w: W, h: H, composite: src, lookId: 'glow', scale: W / 1080 });
    expect(mean(glow, 0) - mean(glow, 2)).toBeGreaterThan(mean(nat, 0) - mean(nat, 2));
  });
});
