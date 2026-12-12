import { describe, expect, it } from 'vitest';
import { DEFAULT_RETOUCH_ID, RETOUCH_LOOKS, defaultRetouchLook, retouchPixels, toneLut, type RetouchLook } from './retouch';

const NEUTRAL: RetouchLook = { id: 'n', label: 'n', exposure: 0, shadows: 0, contrast: 0, vibrance: 0, saturation: 0, warmth: 0 };

function px(...rgb: number[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray((rgb.length / 3) * 4);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    out[j] = rgb[i]; out[j + 1] = rgb[i + 1]; out[j + 2] = rgb[i + 2]; out[j + 3] = 200;
  }
  return out;
}

describe('retouch looks', () => {
  it('the default look exists', () => {
    expect(RETOUCH_LOOKS[DEFAULT_RETOUCH_ID]).toBeDefined();
    expect(defaultRetouchLook().id).toBe(DEFAULT_RETOUCH_ID);
  });

  it('a neutral look changes nothing', () => {
    const data = px(0, 0, 0, 30, 90, 200, 128, 128, 128, 255, 255, 255);
    const before = Array.from(data);
    retouchPixels(data, NEUTRAL);
    expect(Array.from(data)).toEqual(before);
  });

  it('keeps alpha', () => {
    const data = px(10, 200, 40);
    retouchPixels(data, defaultRetouchLook());
    expect(data[3]).toBe(200);
  });
});

describe('toneLut (default look)', () => {
  const [r, g, b] = toneLut(defaultRetouchLook());

  it('is monotonic on every channel (no banding or inversions)', () => {
    for (const lut of [r, g, b]) {
      for (let i = 1; i < 256; i++) expect(lut[i]).toBeGreaterThanOrEqual(lut[i - 1]);
    }
  });

  it('lifts shadows and midtones, keeps black black and white white', () => {
    expect(g[0]).toBe(0);
    expect(g[255]).toBe(255);
    expect(g[40]).toBeGreaterThan(40);
    expect(g[128]).toBeGreaterThan(128);
  });

  it('is gentle: no tone moves by more than ~12%', () => {
    for (let i = 0; i < 256; i++) expect(Math.abs(g[i] - i)).toBeLessThanOrEqual(31);
  });

  it('is warm: red above green above blue on a mid grey', () => {
    expect(r[128]).toBeGreaterThan(g[128]);
    expect(b[128]).toBeLessThan(g[128]);
  });
});

describe('retouchPixels (default look)', () => {
  const sat = (d: Uint8ClampedArray) => Math.max(d[0], d[1], d[2]) - Math.min(d[0], d[1], d[2]);

  it('livens a muted colour more than a vivid one', () => {
    const muted = px(110, 120, 140);
    const vivid = px(30, 60, 230);
    const m0 = sat(muted); const v0 = sat(vivid);
    retouchPixels(muted, defaultRetouchLook());
    retouchPixels(vivid, defaultRetouchLook());
    expect(sat(muted) / m0).toBeGreaterThan(sat(vivid) / v0);
  });

  it('vibrance boosts skin tones less than other colours of the same strength', () => {
    const skin = px(200, 150, 120); // r > g > b
    const sky = px(120, 150, 200);
    const s0 = sat(skin); const k0 = sat(sky);
    // Warmth adds to skin's colour on purpose; isolate the vibrance rule.
    const look = { ...defaultRetouchLook(), warmth: 0 };
    retouchPixels(skin, look);
    retouchPixels(sky, look);
    expect(sat(skin) / s0).toBeLessThan(sat(sky) / k0);
  });
});
