/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDeck } from '../boothDeck';
import { buildLookStrip, changedLook, clearTabAction, lookSlotOf, lookTapAction } from '../lookStrip';
import { pickSurprise, surprisePool } from '../lookSurprise';
import {
  PORTAL_TILE_ID, SCENE_MOODS, SCENE_WORLDS, MAX_CUSTOM_SCENES, eventScenes, isPortalArId, isPortalLook, isSceneLook,
  normalizeEventScenes, portalWorldOf, sceneExperiences, sceneOf,
} from './sceneSpec';

const NONE = { frameId: null, attachmentId: null, effectId: 'none' };

describe('built-in scenes', () => {
  it('every one has its files, a unique id and a name that fits a tile', () => {
    const all = [...SCENE_WORLDS, ...SCENE_MOODS];
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
    for (const s of all) {
      expect(existsSync(`public${s.thumb}`), s.thumb).toBe(true);
      if (s.kind === 'world') expect(existsSync(`public${s.image}`), s.image).toBe(true);
      expect(s.name.length).toBeLessThanOrEqual(14);
      expect(s.blurb).not.toBe('');
    }
  });
  it('the model that finds the guest ships with the app', () => {
    expect(existsSync('public/models/selfie_segmenter.tflite')).toBe(true);
  });
});

describe('normalizeEventScenes', () => {
  it('nothing usable is undefined', () => {
    for (const v of [undefined, null, 3, 'x', [], {}, { off: 'yes' }, { custom: [{ id: 'a' }] }]) expect(normalizeEventScenes(v)).toBeUndefined();
  });
  it('keeps a good place, clamps its numbers and drops the rest', () => {
    const cfg = normalizeEventScenes({
      hidden: ['city', 4],
      custom: [
        { id: 'ha-long', name: '  Ha Long   Bay ', image: '/events/voyage/scenes/ha-long.webp', span: 900, heading: -2, front: 'petals' },
        { id: 'ha-long', name: 'Twice', image: '/events/voyage/scenes/b.webp' },
        { id: 'sunset', name: 'Takes ours', image: '/events/voyage/scenes/c.webp' },
        { id: 'evil', name: 'Elsewhere', image: 'https://evil.example/x.png' },
        { id: 'script', name: 'Script', image: 'javascript:alert(1)' },
        { id: 'plain', name: 'Plain', image: '/events/voyage/scenes/d.webp', front: 'lasers' },
      ],
    })!;
    expect(cfg.custom.map((c) => c.id)).toEqual(['ha-long', 'plain']);
    expect(cfg.custom[0]).toMatchObject({ name: 'Ha Long Bay', span: 360, heading: 0, front: 'petals', thumb: '/events/voyage/scenes/ha-long.webp' });
    expect(cfg.custom[1]).toMatchObject({ span: 120, heading: 0.5, front: 'none' });
    expect(cfg.hidden).toEqual(['city']);
    const ids = eventScenes(cfg).map((s) => s.id);
    expect(ids.slice(0, 2)).toEqual(['ha-long', 'plain']);
    expect(ids).not.toContain('city');
  });
  it('is capped', () => {
    const custom = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, image: '/events/a/b.webp' }));
    expect(normalizeEventScenes({ custom })!.custom).toHaveLength(MAX_CUSTOM_SCENES);
  });
  it('off means no scenes at all', () => {
    const cfg = normalizeEventScenes({ off: true })!;
    expect(eventScenes(cfg)).toEqual([]);
    expect(sceneExperiences(cfg, { doorway: true })).toEqual([]);
  });
});

describe('tiles', () => {
  it('the doorway is offered only where it can be used', () => {
    const phone = sceneExperiences(undefined, { doorway: true });
    expect(phone.filter(isPortalLook).map((e) => e.id)).toEqual([PORTAL_TILE_ID]);
    expect(sceneExperiences(undefined, { doorway: false }).some(isPortalLook)).toBe(false);
    expect(phone.every(isSceneLook)).toBe(true);
  });
  it('an own place leads, and a hidden tile is gone', () => {
    const cfg = normalizeEventScenes({ custom: [{ id: 'deck', name: 'Deck', image: '/events/a/b.webp' }] });
    const tiles = sceneExperiences(cfg, { doorway: true, hidden: ['scene:blur'] });
    expect(tiles[0].id).toBe('scene:deck');
    expect(tiles[1].id).toBe(PORTAL_TILE_ID);
    expect(tiles.map((t) => t.id)).not.toContain('scene:blur');
    expect(sceneOf(tiles[0], cfg)).toMatchObject({ id: 'deck', kind: 'world' });
  });
  it('fills its own slot under its own tab, beside a prop', () => {
    const strip = buildLookStrip(buildDeck(sceneExperiences(undefined, { doorway: true })));
    expect(new Set(strip.map((i) => i.tab))).toEqual(new Set(['scenes']));
    expect(lookSlotOf('prop', strip[0].exp)).toBe('scene');
    const item = strip.find((i) => i.exp.id === 'scene:city')!;
    expect(lookTapAction(item, false)).toEqual({ category: 'scene', exp: item.exp });
    expect(lookTapAction(item, true)).toEqual({ category: 'scene', exp: null });
    expect(clearTabAction('scenes', strip, NONE)).toBeNull();
    expect(clearTabAction('scenes', strip, { ...NONE, sceneId: 'scene:city' })).toEqual({ category: 'scene', exp: null });
    expect(changedLook(strip, NONE, { ...NONE, sceneId: 'scene:city' })?.on).toBe(true);
  });
  it('a surprise never opens the doorway', () => {
    const strip = buildLookStrip(buildDeck(sceneExperiences(undefined, { doorway: true })));
    expect(surprisePool(strip).some((i) => isPortalLook(i.exp))).toBe(false);
    let seen = 0;
    for (let i = 0; i < 40; i++) {
      let n = i / 40;
      const s = pickSurprise(strip, () => (n = (n * 7.3 + 0.11) % 1), NONE);
      if (s?.result.sceneId) seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('the doorway page id', () => {
  it('opens a world, never a mood or another AR page', () => {
    expect(portalWorldOf('portal:city')?.id).toBe('city');
    expect(portalWorldOf('portal:blur')).toBeNull();
    expect(portalWorldOf('portal:nowhere')).toBeNull();
    expect(portalWorldOf('sky')).toBeNull();
    expect(portalWorldOf(null)).toBeNull();
    expect(isPortalArId('portal:nowhere')).toBe(true);
    expect(isPortalArId('decor:chair')).toBe(false);
  });
});
