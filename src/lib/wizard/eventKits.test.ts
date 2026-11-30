import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GENERIC_FRAME_IDS } from '../borders';
import { FILTER_SHADERS } from '../shaders';
import { FACE_PAINT_DESIGN_MAP } from '../facePaint/designs';
import { BUNDLED_PROP_MAP } from '../studio/bundledProps';
import { isCardDesignId } from '../cardDesigns';
import { CREATE_EVENT_TYPES, templateById } from '../eventTemplates';
import { themePackById } from '../themePacks';
import { christmasBuiltins, defaultBoothPicks } from './defaultBooth';
import {
  DEFAULT_KIT_ID, EVENT_KITS, eventKitById, isEventKitId, kitConfigPatch, kitNeedsChristmasShelf, kitPicks,
} from './eventKits';

const NOV = new Date(2026, 10, 30, 12);
const DEC = new Date(2026, 11, 5, 12);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const shaderIds = new Set(FILTER_SHADERS.map((s) => s.id));

describe('event kits — the quick-create templates', () => {
  it('offers the five major celebrations, General first and default', () => {
    expect(EVENT_KITS.map((k) => k.id)).toEqual(['general', 'birthday', 'wedding', 'christmas', 'holiday-party']);
    expect(DEFAULT_KIT_ID).toBe('general');
    expect(eventKitById('nope').id).toBe('general');
    expect(eventKitById(undefined).id).toBe('general');
    expect(isEventKitId('wedding')).toBe(true);
    expect(isEventKitId('filters')).toBe(false);
  });

  it('every Look a kit names exists', () => {
    for (const k of EVENT_KITS) {
      for (const id of k.frames) expect(GENERIC_FRAME_IDS.has(id), `${k.id} frame ${id}`).toBe(true);
      for (const id of k.effects) expect(shaderIds.has(id), `${k.id} effect ${id}`).toBe(true);
      for (const id of k.paints) expect(FACE_PAINT_DESIGN_MAP[id], `${k.id} paint ${id}`).toBeTruthy();
      for (const id of k.classics) expect(BUNDLED_PROP_MAP[id], `${k.id} prop ${id}`).toBeTruthy();
      for (const l of k.library) expect(l.id, `${k.id} library ${l.name}`).toMatch(UUID);
    }
  });

  it('no kit lists a Look twice', () => {
    for (const k of EVENT_KITS) {
      const p = kitPicks(k, { now: NOV });
      for (const [key, list] of Object.entries(p)) expect(new Set(list).size, `${k.id} ${key}`).toBe(list.length);
    }
  });

  it('every themed kit wears a real pack with its own art, and a real card design', () => {
    for (const k of EVENT_KITS.filter((x) => x.id !== 'general')) {
      expect(k.pack && themePackById(k.pack), k.id).toBeTruthy();
      expect(k.thumb, k.id).toBe(`/theme-packs/${k.pack}/thumb.webp`);
      expect(isCardDesignId(k.card.design), `${k.id} card ${k.card.design}`).toBe(true);
      expect(k.wall, k.id).not.toBeNull();
    }
  });

  it('every kit creates an event the server accepts', () => {
    for (const k of EVENT_KITS) expect(CREATE_EVENT_TYPES as readonly string[], k.id).toContain(templateById(k.occasion)?.eventType);
  });

  it('General is exactly the default booth', () => {
    const g = eventKitById('general');
    expect(kitPicks(g, { now: NOV })).toEqual(defaultBoothPicks({ now: NOV }));
    expect(kitPicks(g, { now: DEC, christmasLibrary: ['x'] })).toEqual(defaultBoothPicks({ now: DEC, christmasLibrary: ['x'] }));
    expect(kitNeedsChristmasShelf(g, NOV)).toBe(false);
    expect(kitNeedsChristmasShelf(g, DEC)).toBe(true);
  });

  it('Christmas leads with every Christmas Look, in any month', () => {
    const k = eventKitById('christmas');
    expect(kitNeedsChristmasShelf(k, NOV)).toBe(true);
    const p = kitPicks(k, { now: NOV, christmasLibrary: ['c1', 'c2'] });
    const x = christmasBuiltins();
    expect(p.frames.slice(0, x.frames.length)).toEqual(x.frames);
    expect(p.library.slice(0, 2)).toEqual(['c1', 'c2']);
  });

  it('Holiday party stays inclusive: no "Merry Christmas" anywhere', () => {
    const k = eventKitById('holiday-party');
    expect(k.allChristmas).toBe(false);
    expect(JSON.stringify(k)).not.toMatch(/merry christmas/i);
  });

  it('a themed kit sets the pack and steps the brand look aside; General keeps the base', () => {
    const base = { look: 'beamwall', scene: { id: 'x' }, copy: { fullName: 'A' }, arContent: { foo: 1 } };
    const w = kitConfigPatch(eventKitById('wedding'), base);
    expect(w.theme).toEqual({ pack: 'garden-romance' });
    expect(w.look).toBeNull();
    expect('scene' in w).toBe(false);
    expect(w.kit).toBe('wedding');
    expect(w.default_card_design).toBe(eventKitById('wedding').card.design);
    expect((w.arContent as Record<string, unknown>).foo).toBe(1);
    expect((w.copy as Record<string, unknown>).fullName).toBe('A');
    const g = kitConfigPatch(eventKitById('general'), base);
    expect(g.look).toBe('beamwall');
    expect(g.scene).toEqual({ id: 'x' });
    expect('default_card_design' in g).toBe(false);
    expect(base.look).toBe('beamwall');
  });

  it('every themed kit opens its booth on one of its own Frames', () => {
    for (const k of EVENT_KITS.filter((x) => x.id !== 'general')) {
      const cfg = kitConfigPatch(k, { defaultExperienceId: 'builtin:border:jj-neon-frame' });
      expect(cfg.defaultExperienceId, k.id).toBe(`builtin:border:${kitPicks(k).frames[0]}`);
    }
    expect(kitConfigPatch(eventKitById('general'), { defaultExperienceId: 'x' }).defaultExperienceId).toBe('x');
  });

  it('every pack thumbnail, portrait and landscape ships', () => {
    for (const k of EVENT_KITS.filter((x) => x.pack)) {
      for (const f of ['thumb.webp', 'portrait.webp', 'landscape.webp']) {
        expect(() => readFileSync(`public/theme-packs/${k.pack}/${f}`), `${k.pack}/${f}`).not.toThrow();
      }
    }
  });
});
