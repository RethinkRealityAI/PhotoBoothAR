import { describe, it, expect } from 'vitest';
import type { Experience } from '../types';
import {
  frameIsPlainImage, frameLettering, isUploadFrame, layerPlacement, letteringText, stillFrameLayers, uploadFrameChoices,
} from './uploadFrames';
import { coverExperiences } from './cover/spec';

function exp(over: Partial<Experience> & { config?: Experience['config'] } = {}): Experience {
  return {
    id: 'f1', name: 'Frame', created_at: '', updated_at: '', is_published: true, featured: false,
    sort_order: 0, thumbnail_url: null, kind: 'border', asset_url: '/f.webp', config: {}, ...over,
  } as Experience;
}

describe('stillFrameLayers', () => {
  it('a plain Frame is its asset with its own transform + opacity', () => {
    const e = exp({ config: { transform: { scale: 0.9, x: 2, y: -3, rotation: 5 }, opacity: 0.8 } });
    expect(stillFrameLayers(e)).toEqual([{ url: '/f.webp', transform: { scale: 0.9, x: 2, y: -3, rotation: 5 }, opacity: 0.8 }]);
  });

  it('a layered Frame draws every visible 2D layer, bottom first, and skips 3D + hidden', () => {
    const e = exp({
      config: {
        layers: [
          { id: 'a', kind: 'border', asset_url: '/base.webp' },
          { id: 'b', kind: '2d_filter', asset_url: '/flower.webp', transform: { scale: 0.4, x: 30, y: 20, rotation: 0 }, animation: 'float' },
          { id: 'c', kind: '3d_attachment', asset_url: '/hat.glb' },
          { id: 'd', kind: 'border', asset_url: '/off.webp', hidden: true },
        ],
      },
    });
    expect(stillFrameLayers(e).map((l) => l.url)).toEqual(['/base.webp', '/flower.webp']);
  });

  it('a gesture-revealed layer is shown on a still (no gesture to wait for)', () => {
    const e = exp({
      config: {
        layers: [
          { id: 'a', kind: 'border', asset_url: '/base.webp' },
          { id: 'z', kind: 'border', asset_url: '/surprise.webp', hidden: true },
        ],
        triggers: [{ id: 't1', source: 'smile', action: { type: 'reveal', objectId: 'z' } }],
      },
    });
    expect(stillFrameLayers(e).map((l) => l.url)).toContain('/surprise.webp');
  });
});

describe('frameIsPlainImage', () => {
  it('true only for one full-bleed opaque image with no lettering', () => {
    expect(frameIsPlainImage(exp(), true)).toBe(true);
    expect(frameIsPlainImage(exp({ config: { opacity: 0.5 } }), true)).toBe(false);
    expect(frameIsPlainImage(exp({ config: { transform: { scale: 0.8, x: 0, y: 0, rotation: 0 } } }), true)).toBe(false);
    const named = exp({ config: { lettering: { token: 'guestName', style: 'script', color: '#fff', placement: 'bottom' } } });
    expect(frameIsPlainImage(named, true)).toBe(false);
    // Legacy events never letter, so the same Frame is plain there.
    expect(frameIsPlainImage(named, false)).toBe(true);
  });
});

describe('letteringText', () => {
  const ctx = { guestName: '  Ada ', frameText: { f1: 'ACME' }, eventName: 'Gala' };
  it('mirrors the booth: guest name, fixed text, host line', () => {
    const base = { style: 'script', color: '#fff', placement: 'bottom' } as const;
    expect(letteringText({ ...base, token: 'guestName' }, exp(), ctx)).toBe('Ada');
    expect(letteringText({ ...base, token: 'fixed', text: 'Hi' }, exp(), ctx)).toBe('Hi');
    expect(letteringText({ ...base, token: 'eventText', text: 'x' }, exp(), ctx)).toBe('ACME');
    expect(letteringText({ ...base, token: 'eventText', text: 'x' }, exp({ id: 'other' }), ctx)).toBe('Gala');
  });
  it('frameLettering is null without a spec', () => {
    expect(frameLettering(exp(), true)).toBeNull();
  });
});

describe('uploadFrameChoices', () => {
  it('covers lead, then 2D Frames only (no props, paints, effects)', () => {
    const covers = coverExperiences([{ template: 'wedding' }, { template: 'gala' }] as never, {
      wedding: 'blob:w', gala: 'blob:g',
    });
    const catalog = [
      exp({ id: 'frame' }),
      exp({ id: 'prop', kind: '3d_attachment', asset_url: '/p.glb' }),
      exp({ id: 'fx', kind: 'shader', asset_url: null }),
      exp({ id: 'empty', asset_url: null }),
    ];
    expect(uploadFrameChoices(catalog, covers).map((e) => e.id)).toEqual(['builtin:cover:wedding', 'builtin:cover:gala', 'frame']);
  });
  it('a layered Frame whose singular asset is empty still counts', () => {
    expect(isUploadFrame(exp({ asset_url: null, config: { layers: [{ id: 'a', kind: 'border', asset_url: '/a.webp' }] } }))).toBe(true);
  });
});

describe('layerPlacement', () => {
  it('matches StageCanvas: percent offsets of the frame, degrees to radians', () => {
    const p = layerPlacement({ scale: 0.5, x: 10, y: -20, rotation: 90 }, 1080, 1920);
    expect(p.cx).toBeCloseTo(540 + 108);
    expect(p.cy).toBeCloseTo(960 - 384);
    expect(p.rad).toBeCloseTo(Math.PI / 2);
    expect(p.scale).toBe(0.5);
  });
});
