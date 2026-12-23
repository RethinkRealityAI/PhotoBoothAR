import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FX_PALETTE, FX_CELL, FX_COLS, FX_SHEET_URLS, FX_STRIPS, fxPalette, parseRgb, stripCell, tintPixels, type FxStripId } from './fxSprites';

describe('the burst sheets', () => {
  it('ships every sheet it names', () => {
    for (const url of Object.values(FX_SHEET_URLS)) expect(existsSync(`public${url}`), url).toBe(true);
  });
  it('no two strips share a cell', () => {
    const used = new Set<string>();
    for (const s of Object.values(FX_STRIPS)) for (let i = 0; i < s.frames; i++) {
      const k = `${s.sheet}:${s.first + i}`;
      expect(used.has(k), k).toBe(false);
      used.add(k);
    }
  });
  it('any phase lands on one of the strip’s own frames', () => {
    for (const id of Object.keys(FX_STRIPS) as FxStripId[]) for (const f of [-9.2, 0, 3.7, 400]) {
      const { x, y } = stripCell(id, f);
      const i = (y / FX_CELL) * FX_COLS + x / FX_CELL - FX_STRIPS[id].first;
      expect(i, id).toBeGreaterThanOrEqual(0);
      expect(i, id).toBeLessThan(FX_STRIPS[id].frames);
    }
  });
});

describe('tintPixels', () => {
  const tint = { base: 0.5, shine: 0.7 };
  const one = (v: number, a = 255) => { const px = new Uint8ClampedArray([v, v, v, a]); tintPixels(px, [200, 40, 40], tint); return [...px]; };
  it('mid grey becomes the colour, shadows darken it, reflections stay white', () => {
    expect(one(128)[0]).toBeGreaterThan(195);
    expect(one(128)[1]).toBeLessThan(45);
    expect(one(40)[0]).toBeLessThan(80);
    expect(one(255)[1]).toBeGreaterThan(190);
  });
  it('never touches alpha or an empty pixel', () => {
    expect(one(128, 90)[3]).toBe(90);
    expect(one(128, 0)).toEqual([128, 128, 128, 0]);
  });
});

describe('fxPalette', () => {
  it('uses the event’s colours, lifts the dark ones, and closes with metals', () => {
    const p = fxPalette(['#E9C77B', '#1F6F6B', 'junk']);
    expect(p[0]).toBe('233,199,123');
    expect(Math.max(...parseRgb(p[1]))).toBeGreaterThanOrEqual(170);
    expect(p).toHaveLength(4);
  });
  it('falls back to metals with no colours', () => {
    expect(fxPalette(null)).toEqual(DEFAULT_FX_PALETTE);
    expect(fxPalette(['blue'])).toEqual(DEFAULT_FX_PALETTE);
  });
});
