import { describe, expect, it } from 'vitest';
import { GENERIC_FRAME_IDS } from '../borders';
import { FILTER_SHADERS } from '../shaders';
import { lookSeason } from '../themeMatch';
import { FACE_PAINT_DESIGN_MAP, categoryOf } from '../facePaint/designs';
import {
  DECEMBER_EXCLUDED_PROPS, DEFAULT_EFFECTS, DEFAULT_FRAMES, DEFAULT_LIBRARY, DEFAULT_PAINTS, christmasBuiltins,
  christmasLibraryIds, countPicks, defaultBoothCount, defaultBoothPicks, isDecember,
} from './defaultBooth';
import { BUNDLED_PROP_MAP } from '../studio/bundledProps';
import { NO_LOOKS, picksConfigPatch } from './looks';

const NOV = new Date(2026, 10, 30, 12);
const DEC = new Date(2026, 11, 1, 12);
const JAN = new Date(2027, 0, 2, 12);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('default booth — what a quick-created event offers', () => {
  it('every built-in Frame exists, is brand-free and is not seasonal', () => {
    for (const id of DEFAULT_FRAMES) {
      expect(GENERIC_FRAME_IDS.has(id), id).toBe(true);
      expect(lookSeason('frame', id), id).toBeNull();
    }
  });

  it('every built-in Effect exists and is not seasonal', () => {
    const ids = new Set(FILTER_SHADERS.map((s) => s.id));
    for (const id of DEFAULT_EFFECTS) {
      expect(ids.has(id), id).toBe(true);
      expect(lookSeason('filter', id), id).toBeNull();
    }
  });

  it('every Paint exists and is neither a holiday nor a flag design', () => {
    for (const id of DEFAULT_PAINTS) {
      const d = FACE_PAINT_DESIGN_MAP[id];
      expect(d, id).toBeDefined();
      expect(['holiday', 'flags']).not.toContain(categoryOf(d));
    }
  });

  it('library ids are well-formed and listed once', () => {
    const ids = DEFAULT_LIBRARY.map((l) => l.id);
    for (const id of ids) expect(id).toMatch(UUID);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('no library Look carries a client, event or occasion name', () => {
    const banned = /hope|gala glasses|scago|hodl|zm |birthday|wedding|bride|groom|christmas|santa|halloween|untitled/i;
    for (const l of DEFAULT_LIBRARY) expect(l.name, l.name).not.toMatch(banned);
  });

  it('every tab has something in it', () => {
    expect(DEFAULT_FRAMES.length + DEFAULT_LIBRARY.filter((l) => l.tab === 'frames').length).toBeGreaterThan(0);
    expect(DEFAULT_LIBRARY.filter((l) => l.tab === 'props').length).toBeGreaterThan(0);
    expect(DEFAULT_PAINTS.length).toBeGreaterThan(0);
    expect(DEFAULT_EFFECTS.length).toBeGreaterThan(0);
  });

  it('as picks: explicit allow-lists (never the empty "everything"), no bundled classics', () => {
    const p = defaultBoothPicks({ now: NOV });
    expect(p.classics).toEqual([]);
    const patch = picksConfigPatch({}, p) as { arContent: { borderIds: string[]; shaderIds: string[]; headPieceIds: string[] } };
    expect(patch.arContent.borderIds).toEqual([...DEFAULT_FRAMES]);
    expect(patch.arContent.shaderIds).toEqual([...DEFAULT_EFFECTS]);
    expect(patch.arContent.headPieceIds).toEqual([NO_LOOKS]);
    expect(defaultBoothCount()).toBe(DEFAULT_FRAMES.length + DEFAULT_EFFECTS.length + DEFAULT_PAINTS.length + DEFAULT_LIBRARY.length);
  });

  it('returns a fresh copy each call', () => {
    const a = defaultBoothPicks({ now: NOV });
    a.frames.push('x');
    expect(defaultBoothPicks({ now: NOV }).frames).not.toContain('x');
  });
});

describe('default booth — Christmas Looks in December only', () => {
  it('December is month 12 in local time', () => {
    expect(isDecember(DEC)).toBe(true);
    expect(isDecember(NOV)).toBe(false);
    expect(isDecember(JAN)).toBe(false);
  });

  it('outside December the booth is exactly the year-round set', () => {
    for (const now of [NOV, JAN]) {
      const p = defaultBoothPicks({ now, christmasLibrary: ['11111111-1111-4111-8111-111111111111'] });
      expect(countPicks(p)).toBe(defaultBoothCount());
      expect(p.classics).toEqual([]);
    }
  });

  it('in December every built-in Christmas Look and the Christmas shelf join, after the year-round set', () => {
    const lib = ['11111111-1111-4111-8111-111111111111'];
    const p = defaultBoothPicks({ now: DEC, christmasLibrary: lib });
    const x = christmasBuiltins();
    expect(x.frames.length).toBeGreaterThan(0);
    expect(x.paints.length).toBeGreaterThan(0);
    expect(p.frames.slice(0, DEFAULT_FRAMES.length)).toEqual([...DEFAULT_FRAMES]);
    for (const id of x.frames) expect(p.frames).toContain(id);
    for (const id of x.effects) expect(p.effects).toContain(id);
    for (const id of x.paints) expect(p.paints).toContain(id);
    expect(p.classics).toEqual(x.classics);
    expect(p.library).toContain(lib[0]);
    expect(new Set(p.library).size).toBe(p.library.length);
  });

  it('never adds the rejected Santa hat, Santa beard or candy-cane Elf Hat, nor a retired prop', () => {
    const { classics } = christmasBuiltins();
    for (const id of DECEMBER_EXCLUDED_PROPS) expect(classics).not.toContain(id);
    for (const id of classics) {
      expect(BUNDLED_PROP_MAP[id]?.collection).toBe('christmas');
      expect(BUNDLED_PROP_MAP[id]?.retired).not.toBe(true);
    }
    expect(classics).toContain('prop-reindeer-antlers');
  });

  it('the Christmas shelf: pickable, published, non-draft rows on a shelf named Christmas', () => {
    const cats = new Map([['c-xmas', 'Christmas'], ['c-hats', 'Hats & caps']]);
    const rows = [
      { id: 'a', kind: '3d_attachment', library_category_id: 'c-xmas' },
      { id: 'b', kind: 'composite', library_category_id: 'c-xmas' },
      { id: 'c', kind: 'border', library_category_id: 'c-xmas', config: { library: { draft: true } } },
      { id: 'd', kind: 'shader', library_category_id: 'c-xmas', is_published: false },
      { id: 'e', kind: '3d_attachment', library_category_id: 'c-hats' },
      { id: 'f', kind: 'border', library_category_id: null },
      { id: 'g', kind: 'shader', library_category_id: 'c-xmas' },
    ];
    expect(christmasLibraryIds(rows, cats)).toEqual(['a', 'g']);
  });
});
