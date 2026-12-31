import { describe, expect, it } from 'vitest';
import type { Experience } from '../../types';
import {
  BURST_PIECES, headAim, JUMP_S, jumpPose, LAND_S, makeBurst, normalizeCharacter, pieceAt, sortClips, CHARACTER_HEIGHT_M,
} from './character';
import { characterLookOf, isWorldLook, withWorldLooks, worldLookCharacter } from './worldLooks';
import { assetUrlsOf } from '../boothAssets';
import { wearsFace } from '../lookProgress';
import { withDecorFrames } from '../decor/library';

const base = { created_at: '', updated_at: '', thumbnail_url: 't.webp', is_published: true, featured: false, sort_order: 0 };
const row = { ...base, id: 'm1', name: 'Saigon Buddy', kind: '3d_attachment', asset_url: null,
  config: { character: { model: '/events/voyage/models/buddy.glb', height: 1.4 } } } as unknown as Experience;
const cap = { ...base, id: 'p1', name: 'Cap', kind: '3d_attachment', asset_url: '/cap.glb', config: {} } as Experience;
const border = { ...base, id: 'b1', name: 'Boss', kind: 'border', asset_url: '/f/boss.webp', config: {} } as Experience;

describe('normalizeCharacter', () => {
  it('takes our own models and clamps the height', () => {
    expect(normalizeCharacter({ model: '/a.glb', height: 1.4 })).toEqual({ model: '/a.glb', height: 1.4 });
    expect(normalizeCharacter({ model: '/a.glb' })!.height).toBe(CHARACTER_HEIGHT_M);
    expect(normalizeCharacter({ model: '/a.glb', height: 0 })!.height).toBe(0.2);
    expect(normalizeCharacter({ model: '/a.glb', height: 90 })!.height).toBe(3);
  });
  it('is polished only when the row says exactly so', () => {
    expect(normalizeCharacter({ model: '/a.glb', height: 1, polished: true })).toEqual({ model: '/a.glb', height: 1, polished: true });
    for (const polished of [false, 'yes', 1, null]) expect(normalizeCharacter({ model: '/a.glb', height: 1, polished })).toEqual({ model: '/a.glb', height: 1 });
  });
  it('refuses anything else', () => {
    for (const bad of [null, undefined, 'x', [], {}, { model: 5 }, { model: '/a.png' }, { model: 'https://evil.example/a.glb' }, { model: 'javascript:1.glb' }, { model: '//evil.example/a.glb' }]) {
      expect(normalizeCharacter(bad)).toBeNull();
    }
  });
});

describe('the character tile', () => {
  it('replaces its row in place, keeps its name, and is never something to wear', () => {
    const out = withWorldLooks([cap, row, border]);
    expect(out.map((e) => e.id)).toEqual(['p1', 'world:m1', 'b1', 'world:b1']);
    const tile = out[1];
    expect(tile.name).toBe('Saigon Buddy');
    expect(tile.asset_url).toBeNull();
    expect(isWorldLook(tile)).toBe(true);
    expect(worldLookCharacter(tile)).toEqual({ model: '/events/voyage/models/buddy.glb', height: 1.4 });
    expect(wearsFace(tile)).toBe(false);
    expect(wearsFace(cap)).toBe(true);
    expect(assetUrlsOf(tile)).toEqual(['/events/voyage/models/buddy.glb']);
  });
  it('a Frame, a worn prop and a broken row are not characters', () => {
    expect(worldLookCharacter(withWorldLooks([border])[1])).toBeNull();
    expect(characterLookOf(cap)).toBeNull();
    expect(characterLookOf({ ...row, config: { character: { model: 'x' } } } as Experience)).toBeNull();
    expect(characterLookOf({ ...row, kind: 'border' })).toBeNull();
  });
  it('stays in Props on events whose standing Frames move to Decorate', () => {
    const out = withDecorFrames(withWorldLooks([row, border]));
    expect(out.some((e) => e.id === 'world:m1')).toBe(true);
    expect(out.some((e) => e.id === 'world:b1')).toBe(false);
  });
});

describe('sortClips', () => {
  it('names the special clips; the rest are moves in file order', () => {
    expect(sortClips(['idle', 'dance', 'hello', 'cheer', 'pose'])).toEqual({ idle: 'idle', hello: 'hello', pose: 'pose', moves: ['dance', 'cheer'] });
    expect(sortClips([])).toEqual({ idle: null, hello: null, pose: null, moves: [] });
  });
});

describe('jumpPose', () => {
  it('starts and ends standing still, and never sinks into the floor', () => {
    expect(jumpPose(0)).toEqual({ y: 0, wide: 1, tall: 1, spin: 0 });
    expect(jumpPose(JUMP_S)).toEqual({ y: 0, wide: 1, tall: 1, spin: 0 });
    for (let t = 0; t < JUMP_S; t += 0.01) {
      const p = jumpPose(t);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.tall).toBeGreaterThan(0.7);
      expect(p.tall).toBeLessThan(1.3);
    }
  });
  it('is continuous (no pop) at the leap and at the landing', () => {
    let last = jumpPose(0);
    for (let t = 0.005; t < JUMP_S - 0.01; t += 0.005) {
      const p = jumpPose(t);
      if (Math.abs(t - LAND_S) > 0.006) expect(Math.abs(p.tall - last.tall)).toBeLessThan(0.04);
      expect(Math.abs(p.y - last.y)).toBeLessThan(0.05);
      last = p;
    }
    expect(jumpPose(LAND_S - 1e-6).spin).toBeCloseTo(Math.PI * 2, 3);
  });
});

describe('headAim', () => {
  it('looks at the phone, up to a natural turn', () => {
    expect(headAim(0, 0, 2)).toEqual({ yaw: 0, pitch: -0 });
    expect(headAim(1, 0, 2).yaw).toBeCloseTo(Math.atan2(1, 2));
    expect(headAim(5, 0, 1).yaw).toBeCloseTo(0.85);
    expect(headAim(0, 1, 2).pitch).toBeLessThan(0); // a phone held higher: chin up
  });
  it('faces forward when the phone is behind it or on top of it', () => {
    expect(headAim(0.2, 0, -2)).toEqual({ yaw: 0, pitch: 0 });
    expect(headAim(0, 1, 0)).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe('burst', () => {
  it('flies up, comes down to the floor and is gone', () => {
    let s = 7;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pieces = makeBurst(rand);
    expect(pieces).toHaveLength(BURST_PIECES);
    for (const b of pieces) {
      expect(pieceAt(b, 0.25)!.y).toBeGreaterThan(b.p[1]);
      for (let t = 0; t < b.life; t += 0.05) expect(pieceAt(b, t)!.y).toBeGreaterThan(0);
      expect(pieceAt(b, b.life)).toBeNull();
    }
  });
});
