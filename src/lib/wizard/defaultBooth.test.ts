import { describe, expect, it } from 'vitest';
import { GENERIC_FRAME_IDS } from '../borders';
import { FILTER_SHADERS } from '../shaders';
import { lookSeason } from '../themeMatch';
import { FACE_PAINT_DESIGN_MAP, categoryOf } from '../facePaint/designs';
import {
  DEFAULT_EFFECTS, DEFAULT_FRAMES, DEFAULT_LIBRARY, DEFAULT_PAINTS, defaultBoothCount, defaultBoothPicks,
} from './defaultBooth';
import { NO_LOOKS, picksConfigPatch } from './looks';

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
    const p = defaultBoothPicks();
    expect(p.classics).toEqual([]);
    const patch = picksConfigPatch({}, p) as { arContent: { borderIds: string[]; shaderIds: string[]; headPieceIds: string[] } };
    expect(patch.arContent.borderIds).toEqual([...DEFAULT_FRAMES]);
    expect(patch.arContent.shaderIds).toEqual([...DEFAULT_EFFECTS]);
    expect(patch.arContent.headPieceIds).toEqual([NO_LOOKS]);
    expect(defaultBoothCount()).toBe(DEFAULT_FRAMES.length + DEFAULT_EFFECTS.length + DEFAULT_PAINTS.length + DEFAULT_LIBRARY.length);
  });

  it('returns a fresh copy each call', () => {
    const a = defaultBoothPicks();
    a.frames.push('x');
    expect(defaultBoothPicks().frames).not.toContain('x');
  });
});
