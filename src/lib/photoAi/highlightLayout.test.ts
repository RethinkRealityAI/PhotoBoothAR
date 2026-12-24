import { describe, expect, it } from 'vitest';
import { highlightLayout, photoRows, type Box } from './highlightLayout';

const PORTRAIT = 9 / 16;
const MIXES: Record<string, number[]> = {
  booth: Array(16).fill(PORTRAIT),
  uploads: [3 / 4, 4 / 3, PORTRAIT, 1, 16 / 9, 2 / 3, PORTRAIT, 4 / 3, 1, 3 / 4, PORTRAIT],
  wideLead: [16 / 9, PORTRAIT, PORTRAIT, 1, 4 / 3, PORTRAIT],
  few: [PORTRAIT, PORTRAIT, PORTRAIT, PORTRAIT],
};
const WIDTHS = [288, 328, 358, 560, 626, 736, 960];
const opts = { gap: 10, maxLead: 640 };

const overlap = (a: Box, b: Box) => a.x + a.w > b.x + 0.5 && b.x + b.w > a.x + 0.5 && a.y + a.h > b.y + 0.5 && b.y + b.h > a.y + 0.5;

describe('highlightLayout', () => {
  for (const [name, mix] of Object.entries(MIXES)) {
    for (const width of WIDTHS) {
      it(`${name} at ${width}: every photo once, own shape, inside, no overlap, the first one leads`, () => {
        for (let n = 1; n <= mix.length; n += 1) {
          const shapes = mix.slice(0, n);
          const { boxes, height } = highlightLayout(shapes, width, opts);
          expect(boxes).toHaveLength(n);
          boxes.forEach((b, i) => {
            expect(b.w / b.h).toBeCloseTo(shapes[i], 5);
            expect(b.x).toBeGreaterThanOrEqual(-0.01);
            expect(b.x + b.w).toBeLessThanOrEqual(width + 0.01);
            expect(b.y + b.h).toBeLessThanOrEqual(height + 0.01);
            for (let j = 0; j < i; j += 1) expect(overlap(b, boxes[j])).toBe(false);
          });
          const [lead, ...rest] = boxes;
          for (const b of rest) expect(lead.w * lead.h).toBeGreaterThan(b.w * b.h);
        }
      });
    }
  }
  it('fills the width beside the lead and ends on the same line', () => {
    const { boxes } = highlightLayout(MIXES.booth, 960, opts);
    const beside = boxes.filter((b, i) => i > 0 && b.y < boxes[0].h - 1);
    expect(Math.max(...beside.map((b) => b.x + b.w))).toBeCloseTo(960, 3);
    expect(Math.max(...beside.map((b) => b.y + b.h))).toBeCloseTo(boxes[0].h, 3);
  });
  it('is not a grid of equal tiles, even when every photo has the same shape', () => {
    for (const width of WIDTHS) {
      const sizes = new Set(highlightLayout(MIXES.booth, width, opts).boxes.map((b) => Math.round(b.h)));
      expect(sizes.size).toBeGreaterThanOrEqual(3);
    }
  });
  it('keeps the lead on the screen of a short phone', () => {
    const [lead] = highlightLayout(MIXES.booth, 358, { gap: 8, maxLead: 450 }).boxes;
    expect(lead.h).toBe(450);
    expect(lead.x).toBeCloseTo((358 - lead.w) / 2, 5);
  });
  it('reads a missing size as a booth photo and survives nothing at all', () => {
    expect(highlightLayout([NaN], 358, opts).boxes[0].w / highlightLayout([0], 358, opts).boxes[0].h).toBeCloseTo(PORTRAIT, 5);
    expect(highlightLayout([], 358, opts)).toEqual({ boxes: [], height: 0 });
    expect(highlightLayout([1, 1], 0, opts)).toEqual({ boxes: [], height: 0 });
  });
});

describe('photoRows', () => {
  it('never blows one leftover photo up to full width', () => {
    for (let n = 1; n <= 16; n += 1) {
      const { boxes } = photoRows(Array(n).fill(PORTRAIT), 700, 8, [170]);
      expect(Math.max(...boxes.map((b) => b.h))).toBeLessThanOrEqual(170 * 1.7 + 0.01);
    }
  });
});
