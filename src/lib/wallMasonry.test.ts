import { describe, expect, it } from 'vitest';
import { masonryColumns, masonryLayout, masonryTileH } from './wallMasonry';

const post = (id: string, w = 1080, h = 1920) => ({ id, width: w, height: h });

describe('wallMasonry', () => {
  it('keeps the Gallery breakpoints', () => {
    expect([390, 640, 800, 1024, 1440, 1536, 3840].map(masonryColumns)).toEqual([2, 2, 3, 4, 4, 5, 5]);
  });

  it('puts the newest photos across the top row, left to right', () => {
    const items = Array.from({ length: 12 }, (_, i) => post(`n${i}`));
    const { boxes } = masonryLayout(items, 1000, 4, 10);
    const top = items.filter((p) => boxes.get(p.id)!.y === 0).map((p) => p.id);
    expect(top).toEqual(['n0', 'n1', 'n2', 'n3']);
    expect(boxes.get('n0')!.x).toBe(0);
    expect(boxes.get('n3')!.x).toBeGreaterThan(boxes.get('n2')!.x);
  });

  it('never puts an older photo above a newer one in the same column', () => {
    const items = Array.from({ length: 30 }, (_, i) => post(`n${i}`, 1000, [1, 1.5, 0.75, 1.78][i % 4] * 1000));
    const { boxes } = masonryLayout(items, 1200, 4, 12);
    for (let i = 1; i < items.length; i += 1) {
      for (let j = 0; j < i; j += 1) {
        const a = boxes.get(items[j].id)!;
        const b = boxes.get(items[i].id)!;
        if (a.x === b.x) expect(b.y).toBeGreaterThan(a.y);
      }
    }
  });

  it('sizes from the capture, 9:16 when unknown, and honours the cap', () => {
    expect(masonryTileH(post('a', 1000, 1000), 200, 0)).toBe(200);
    expect(masonryTileH({ id: 'b' }, 90, 0)).toBeCloseTo(160);
    expect(masonryTileH(post('c'), 400, 300)).toBe(300);
  });

  it('reports the total height and tolerates bad input', () => {
    const { height } = masonryLayout([post('a', 100, 100), post('b', 100, 100)], 210, 2, 10);
    expect(height).toBe(100);
    expect(masonryLayout([], 500, 3, 10).height).toBe(0);
    const odd = masonryLayout([post('a'), post('a')], Number.NaN, 0, -4);
    expect(odd.boxes.size).toBe(1);
  });
});
