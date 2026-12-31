import { describe, expect, it } from 'vitest';
import type { Experience } from '../types';
import { deckPrints, normalizeDeck, MAX_FRAMED_PRINTS, MAX_PRINTS, ownFrameUrls, printSlot, SAMPLE_PRINTS, frontNameTier } from './printDeck';

const exp = (over: Partial<Experience>) => ({ id: 'x', kind: 'border', asset_url: '/a.webp', ...over }) as Experience;
const people = ['/p1.webp', '/p2.webp', '/p3.webp'];

describe('ownFrameUrls', () => {
  it('keeps the event’s own Frame art once each, in order', () => {
    expect(ownFrameUrls([
      exp({ asset_url: '/a.webp' }),
      exp({ asset_url: 'data:image/svg+xml,x' }),
      exp({ asset_url: 'https://h/b.png' }),
      exp({ asset_url: '/a.webp' }),
      exp({ asset_url: '/prop.glb', kind: '3d_attachment' }),
      exp({ asset_url: '//evil/x.png' }),
      exp({ asset_url: 'javascript:alert(1)' }),
    ])).toEqual(['/a.webp', 'https://h/b.png']);
  });
});

describe('deckPrints', () => {
  it('puts the opening shot in front and other guests in the other Frames', () => {
    const d = deckPrints({ screen: { photo: '/me.webp', frame: '/a' }, frames: ['/a', '/b', '/c', '/d'], people });
    expect(d).toHaveLength(MAX_FRAMED_PRINTS);
    expect(d[0]).toMatchObject({ photo: '/me.webp', frame: '/a' });
    expect(d.slice(1).map((p) => [p.photo, p.frame])).toEqual([['/p1.webp', '/b'], ['/p2.webp', '/c']]);
  });
  it('reuses the only Frame an event has', () => {
    const d = deckPrints({ screen: { photo: '/me.webp', frame: '/a' }, frames: ['/a'], people });
    expect(d.map((p) => p.frame)).toEqual(['/a', '/a', '/a']);
  });
  it('never puts a stranger beside the guest of honour', () => {
    const own = '/ash.webp';
    const framed = deckPrints({ screen: { photo: own, frame: '/a' }, frames: ['/a', '/b'], own, people });
    expect(new Set(framed.map((p) => p.photo))).toEqual(new Set([own]));
    const album = deckPrints({ screen: { photo: own, frame: '/a' }, frames: ['/a', '/b'], own, splash: [own, '/s1', '/s2', '/s3', '/s4', '/s5'], people });
    expect(album).toHaveLength(MAX_PRINTS);
    expect(album.slice(1).map((p) => p.photo)).toEqual(['/s1', '/s2', '/s3', '/s4']);
    expect(album.map((p) => p.frame)).toEqual(['/a', '/b', '/a', '/b', '/a']);
    expect(deckPrints({ screen: { photo: own }, frames: [], own, people })).toHaveLength(1);
  });
  it('shows finished sample Looks when there is no Frame', () => {
    const d = deckPrints({ screen: { photo: '/look.webp' }, frames: [], people });
    expect(d.slice(1).map((p) => p.photo)).toEqual([...SAMPLE_PRINTS]);
  });
});

describe('normalizeDeck', () => {
  it('keeps hand-picked prints in order, with their clips', () => {
    expect(normalizeDeck([{ photo: '/a.webp' }, { photo: '/b.webp', video: '/b.mp4' }])).toEqual([
      { id: '/a.webp', photo: '/a.webp' }, { id: '/b.webp', photo: '/b.webp', video: '/b.mp4' },
    ]);
  });
  it('drops bad entries, repeats and unsafe URLs, and caps the deck', () => {
    expect(normalizeDeck('x')).toEqual([]);
    expect(normalizeDeck([null, '/a.webp', { video: '/a.mp4' }, { photo: 'javascript:1' }, { photo: '/a.webp', video: 'http://h/a.mp4' }, { photo: '/a.webp' }]))
      .toEqual([{ id: '/a.webp', photo: '/a.webp' }]);
    expect(normalizeDeck(Array.from({ length: 9 }, (_, i) => ({ photo: `/${i}.webp` })))).toHaveLength(MAX_PRINTS);
  });
});

describe('printSlot', () => {
  it('always has exactly one front, and one each side from three prints up', () => {
    for (let n = 1; n <= MAX_PRINTS; n += 1) {
      for (let a = 0; a < n; a += 1) {
        const slots = Array.from({ length: n }, (_, i) => printSlot(i, a, n));
        expect(slots.filter((s) => s === 'front')).toHaveLength(1);
        expect(slots.filter((s) => s === 'right')).toHaveLength(n > 1 ? 1 : 0);
        expect(slots.filter((s) => s === 'left')).toHaveLength(n > 2 ? 1 : 0);
      }
    }
  });
});

describe('frontNameTier', () => {
  it('steps a longer name down, and counts one long word as longer', () => {
    expect(frontNameTier('Winter Gala')).toBe(0);
    expect(frontNameTier('')).toBe(0);
    expect(frontNameTier('#ForeverWeDO')).toBe(1);
    expect(frontNameTier('The Winter Gala, 2026')).toBe(1);
    expect(frontNameTier('Eden Christmas Beach Party 2026')).toBe(2);
  });
});
