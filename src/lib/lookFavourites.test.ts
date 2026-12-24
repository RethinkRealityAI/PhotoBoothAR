import { describe, expect, it } from 'vitest';
import { buildDeck } from './boothDeck';
import { buildLookStrip } from './lookStrip';
import {
  arrangeLooks, countShot, mostUsedIds, moveFavourite, NO_LOOK_PREFS, ownLooksCount, parseLookPrefs, readLookPrefs,
  toggleFavourite, writeLookPrefs, USED_PER_TAB, type LookPrefs,
} from './lookFavourites';
import type { Experience, ExperienceKind } from '../types';

function exp(id: string, kind: ExperienceKind, name = id): Experience {
  return {
    id, created_at: '', updated_at: '', name, kind, asset_url: null, thumbnail_url: null,
    config: kind === 'shader' ? { shader: { shaderId: `sh-${id}` } } : {}, is_published: true, featured: false, sort_order: 0,
  };
}
const STRIP = buildLookStrip(buildDeck([
  ...['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'].map((id) => exp(id, 'border')),
  ...['p1', 'p2', 'p3'].map((id) => exp(id, '3d_attachment')),
  ...['e1', 'e2'].map((id) => exp(id, 'shader')),
]));
const ids = (prefs: LookPrefs) => arrangeLooks(STRIP, prefs).map((i) => i.exp.id);
const HOST = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'p1', 'p2', 'p3', 'e1', 'e2'];

describe('arrangeLooks', () => {
  it('is the host order until the guest does something', () => {
    expect(ids(NO_LOOK_PREFS)).toEqual(HOST);
  });

  it('puts favourites first in their own tab, in the guest order', () => {
    expect(ids({ favourites: ['p3', 'f5', 'f2'], used: {} }))
      .toEqual(['f5', 'f2', 'f1', 'f3', 'f4', 'f6', 'f7', 'p3', 'p1', 'p2', 'e1', 'e2']);
  });

  it('follows with the most used, busiest first, and never repeats a favourite', () => {
    expect(ids({ favourites: ['f7'], used: { f7: 9, f3: 2, f6: 5, f4: 1 } }).slice(0, 7))
      .toEqual(['f7', 'f6', 'f3', 'f1', 'f2', 'f4', 'f5']);
  });

  it('caps the most used per tab, so the host order still leads the rest', () => {
    const used = { f2: 7, f3: 6, f4: 5, f5: 4, f6: 3, p3: 2 };
    expect(mostUsedIds(STRIP, { favourites: [], used })).toEqual(['f2', 'f3', 'f4', 'f5', 'p3']);
    expect(USED_PER_TAB).toBe(4);
  });

  it('skips a Look the host removed and keeps every other tile exactly once', () => {
    const out = ids({ favourites: ['gone', 'f3'], used: { alsoGone: 8 } });
    expect(out[0]).toBe('f3');
    expect([...out].sort()).toEqual([...HOST].sort());
  });

  it('never renames an unnamed Look: titles come from the host order', () => {
    const strip = buildLookStrip(buildDeck([exp('a', 'border', 'Untitled Experience'), exp('b', 'border', 'Untitled Experience')]));
    const out = arrangeLooks(strip, { favourites: ['b'], used: {} });
    expect(out.map((i) => i.title)).toEqual(['Frame 2', 'Frame 1']);
  });
});

describe('ownLooksCount', () => {
  it('counts the favourites and most used of one row', () => {
    const frames = STRIP.filter((i) => i.tab === 'frames');
    expect(ownLooksCount(frames, { favourites: ['f1', 'p1'], used: { f2: 3, f3: 1 } })).toBe(2);
    expect(ownLooksCount(frames, NO_LOOK_PREFS)).toBe(0);
  });
});

describe('changing favourites', () => {
  it('toggles on at the end and off again', () => {
    const on = toggleFavourite({ favourites: ['f1'], used: { f1: 1 } }, 'f2');
    expect(on).toEqual({ favourites: ['f1', 'f2'], used: { f1: 1 } });
    expect(toggleFavourite(on, 'f1').favourites).toEqual(['f2']);
  });

  it('moves forwards and backwards into the target place', () => {
    const p: LookPrefs = { favourites: ['a', 'b', 'c', 'd'], used: {} };
    expect(moveFavourite(p, 'a', 'c').favourites).toEqual(['b', 'c', 'a', 'd']);
    expect(moveFavourite(p, 'd', 'b').favourites).toEqual(['a', 'd', 'b', 'c']);
    expect(moveFavourite(p, 'a', 'a')).toBe(p);
    expect(moveFavourite(p, 'a', 'zz')).toBe(p);
  });

  it('counts a shot for every Look that was on', () => {
    expect(countShot(countShot(NO_LOOK_PREFS, ['f1', 'e1']), ['f1']).used).toEqual({ f1: 2, e1: 1 });
  });
});

describe('storage', () => {
  it('reads anything broken as "no favourites yet"', () => {
    for (const raw of [null, '', '{', '7', 'null', '[]', '{"favourites":3,"used":[1]}']) {
      expect(parseLookPrefs(raw)).toEqual(NO_LOOK_PREFS);
    }
    expect(parseLookPrefs('{"favourites":["a","a",4,""],"used":{"a":2,"b":"x","c":-1}}'))
      .toEqual({ favourites: ['a'], used: { a: 2 } });
  });

  it('keeps each event apart and survives blocked storage', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    writeLookPrefs(s, 'cruise', { favourites: ['f1'], used: {} });
    expect(readLookPrefs(s, 'cruise').favourites).toEqual(['f1']);
    expect(readLookPrefs(s, 'wedding')).toEqual(NO_LOOK_PREFS);
    const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(readLookPrefs(blocked, 'cruise')).toEqual(NO_LOOK_PREFS);
    expect(() => writeLookPrefs(blocked, 'cruise', NO_LOOK_PREFS)).not.toThrow();
  });
});
