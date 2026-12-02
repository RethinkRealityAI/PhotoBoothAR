import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DECOR_PIECES, DECOR_SETS, DECOR_PREFIX, decorExperiences, decorPalette, decorPiece, decorPieceIdFromAr,
  decorPieces, decorStamps, isDecorArId, isDecorLook, normalizeDecorSets,
  decorPieceOfLook, withDecorFrames, DECOR_FRAME_PREFIX,
} from './library';
import { isWorldLook, withWorldLooks } from '../world/worldLooks';
import type { Experience } from '../../types';
import { arFrameIdFrom } from '../world/arSession';
import { lookTabOf } from '../lookStrip';

const PUBLIC = path.resolve(__dirname, '../../../public');

describe('decor library data', () => {
  it('every piece, thumbnail and stamp file ships under /public', () => {
    for (const p of DECOR_PIECES) {
      expect(fs.existsSync(path.join(PUBLIC, p.url)), p.url).toBe(true);
      expect(fs.existsSync(path.join(PUBLIC, p.thumb)), p.thumb).toBe(true);
    }
    for (const s of DECOR_SETS) for (const st of s.stamps) expect(fs.existsSync(path.join(PUBLIC, st.url)), st.url).toBe(true);
  });

  it('every piece GLB carries its paint atlas (TEXCOORD_1) on every primitive', () => {
    for (const p of DECOR_PIECES) {
      const buf = fs.readFileSync(path.join(PUBLIC, p.url));
      // GLB: 12-byte header, then the JSON chunk (length, type, bytes).
      const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8')) as {
        meshes: { primitives: { attributes: Record<string, number> }[] }[];
      };
      const prims = json.meshes.flatMap((m) => m.primitives);
      expect(prims.length, p.id).toBeGreaterThan(0);
      for (const pr of prims) expect(pr.attributes.TEXCOORD_1, p.id).toBeTypeOf('number');
    }
  });

  it('ids are unique and every set names real pieces', () => {
    expect(new Set(DECOR_PIECES.map((p) => p.id)).size).toBe(DECOR_PIECES.length);
    for (const s of DECOR_SETS) for (const id of s.pieces) expect(decorPiece(id), id).not.toBeNull();
  });
});

describe('occasion sets', () => {
  const sources = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../../scripts/decor/occasion-sources.json'), 'utf8'),
  ) as { id: string; licence: string; url: string }[];

  it('wedding, birthday, holiday and new-year each offer at least 5 unique pieces', () => {
    for (const id of ['wedding', 'birthday', 'holiday', 'new-year']) {
      const set = DECOR_SETS.find((s) => s.id === id);
      expect(set, id).toBeDefined();
      expect(new Set(set!.pieces).size, id).toBe(set!.pieces.length);
      expect(decorPieces([id]).length, id).toBeGreaterThanOrEqual(5);
      expect(decorPalette([id])[0], id).toBe(set!.colors[0]);
    }
  });

  it('every occasion piece records a CC0 source with its URL', () => {
    const forever = new Set(DECOR_SETS.find((s) => s.id === 'foreverwedo')!.pieces);
    const byId = new Map(sources.map((s) => [s.id, s]));
    for (const s of DECOR_SETS) {
      if (s.id === 'foreverwedo') continue;
      for (const id of s.pieces) {
        if (forever.has(id)) continue;
        const src = byId.get(id);
        expect(src, id).toBeDefined();
        expect(src!.licence, id).toBe('CC0-1.0');
        expect(src!.url, id).toMatch(/^https:\/\/(polyhaven\.com|www\.blenderkit\.com)\//);
      }
    }
    for (const s of sources) expect(decorPiece(s.id), s.id).not.toBeNull();
  });
});

describe('normalizeDecorSets', () => {
  it('keeps known set ids once, drops the rest', () => {
    expect(normalizeDecorSets({ sets: ['foreverwedo', 'nope', 'foreverwedo', 3] })).toEqual(['foreverwedo']);
  });
  it('absent or malformed config is no sets (the tab never shows)', () => {
    for (const raw of [undefined, null, 'x', {}, { sets: 'foreverwedo' }]) expect(normalizeDecorSets(raw)).toEqual([]);
  });
});

describe('pieces, stamps and palette per event', () => {
  it('no sets: nothing at all (the couple\'s stamps stay private)', () => {
    expect(decorPieces([])).toEqual([]);
    expect(decorStamps([])).toEqual([]);
    expect(decorExperiences([])).toEqual([]);
  });
  it('the ForeverWeDO set gives its pieces and stamps', () => {
    expect(decorPieces(['foreverwedo']).length).toBe(10);
    expect(decorStamps(['foreverwedo']).map((s) => s.id)).toContain('monogram');
  });
  it('palette: set colours first, then the event accents, lower-case, unique, at most 12', () => {
    const p = decorPalette(['foreverwedo'], ['#D4AF37', '#123456', 'bad', '#abcdef', '#000001', '#000002', '#000003']);
    expect(p[0]).toBe('#d4af37');
    expect(p).toContain('#123456');
    expect(p).not.toContain('bad');
    expect(new Set(p).size).toBe(p.length);
    expect(p.length).toBe(12);
  });
  it('palette falls back to a default when nothing is given', () => {
    expect(decorPalette([], []).length).toBeGreaterThan(0);
  });
});

describe('booth tiles and the AR page id', () => {
  const tiles = decorExperiences(['foreverwedo']);
  it('one Decor tile per piece, which the strip files under Decor', () => {
    expect(tiles.length).toBe(10);
    for (const t of tiles) {
      expect(isDecorLook(t)).toBe(true);
      expect(lookTabOf('prop', t)).toBe('decor');
      // No model on the tile itself: the face 3D layer must never pick it up.
      expect(t.asset_url).toBeNull();
    }
  });
  it('a tile id survives the ?ar= parser and resolves back to its piece', () => {
    const id = tiles[0].id;
    expect(id.startsWith(DECOR_PREFIX)).toBe(true);
    const ar = arFrameIdFrom(`?ar=${encodeURIComponent(id)}`);
    expect(ar).toBe(id);
    expect(isDecorArId(ar)).toBe(true);
    expect(decorPieceIdFromAr(ar)).toBe(tiles[0].config!.decor!.pieceId);
  });
  it('unknown pieces and plain frame ids are not decor pieces', () => {
    expect(decorPieceIdFromAr('decor:nope')).toBeNull();
    expect(isDecorArId('decor:nope')).toBe(true);
    expect(decorPieceIdFromAr('frame-1')).toBeNull();
    expect(decorPieceIdFromAr(null)).toBeNull();
  });
});

describe('AR Frames inside Decorate', () => {
  const frame = (id: string, url: string | null): Experience => ({
    id, name: `Frame ${id}`, created_at: '', updated_at: '', is_published: true, featured: false, sort_order: 1,
    thumbnail_url: null, kind: 'border', asset_url: url, config: {},
  });
  const base = [frame('f1', '/f1.png'), frame('f2', null), ...decorExperiences(['foreverwedo'])];
  const out = withDecorFrames(withWorldLooks(base));

  it('moves each standing Frame into Decor, ahead of the pieces, and drops its Props tile', () => {
    expect(out.some((e) => isWorldLook(e))).toBe(false);
    const ids = out.map((e) => e.id);
    const f = ids.indexOf(`${DECOR_PREFIX}${DECOR_FRAME_PREFIX}f1`);
    expect(f).toBeGreaterThan(-1);
    expect(f).toBeLessThan(ids.findIndex((i) => i === `${DECOR_PREFIX}conch-shell`));
    expect(lookTabOf('prop', out[f])).toBe('decor');
    expect(out[f].name).toBe('Frame f1');
    // A frame with no art has no standing tile.
    expect(ids).not.toContain(`${DECOR_PREFIX}${DECOR_FRAME_PREFIX}f2`);
  });

  it('a Frame tile puts a standing board in hand (2 m, never painted); a piece tile its piece', () => {
    const f = out.find((e) => e.id === `${DECOR_PREFIX}${DECOR_FRAME_PREFIX}f1`)!;
    expect(decorPieceOfLook(f)).toMatchObject({ frame: true, url: '/f1.png', h: 2, name: 'Frame f1' });
    expect(arFrameIdFrom(`?ar=${encodeURIComponent(f.id)}`)).toBe(f.id);
    expect(isDecorArId(f.id)).toBe(true);
    const p = out.find((e) => e.id === `${DECOR_PREFIX}ukulele`)!;
    expect(decorPieceOfLook(p)?.id).toBe('ukulele');
    expect(decorPieceOfLook(null)).toBeNull();
    expect(decorPieceOfLook(base[0])).toBeNull();
  });

  it('no Frames: the catalog is unchanged', () => {
    const pieces = decorExperiences(['foreverwedo']);
    expect(withDecorFrames(pieces)).toEqual(pieces);
  });
});
