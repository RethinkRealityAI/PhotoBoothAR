import { describe, expect, it } from 'vitest';
import { isModelUrl, lookPercent, neverBackwards, wearsFace } from './lookProgress';
import type { Experience } from '../types';

const exp = (over: Partial<Experience>): Experience => ({
  id: 'e', created_at: '', updated_at: '', name: 'T', asset_url: null, thumbnail_url: null, kind: '3d_attachment',
  config: {}, is_published: true, featured: false, sort_order: 0, ...over,
});

describe('lookPercent', () => {
  it('counts the Prop\'s own file when the tracker is already here', () => {
    expect(lookPercent([{ loaded: 415_000, total: 830_000 }])).toBe(50);
  });
  it('adds the tracker by size, so a small Prop cannot claim half the wait', () => {
    expect(lookPercent([{ loaded: 1_000_000, total: 1_000_000 }, { loaded: 0, total: 9_000_000 }])).toBe(10);
  });
  it('says 100 only when every byte is here', () => {
    expect(lookPercent([{ loaded: 999_999, total: 1_000_000 }])).toBe(99);
    expect(lookPercent([{ loaded: 1_000_000, total: 1_000_000 }])).toBe(100);
  });
  it('says nothing when no size is known', () => {
    expect(lookPercent([])).toBeNull();
    expect(lookPercent([{ loaded: 5_000, total: 0 }])).toBeNull();
  });
  it('never shows more than 100 when a server under-reports the size', () => {
    expect(lookPercent([{ loaded: 3_000, total: 1_000 }, { loaded: 0, total: 1_000 }])).toBe(50);
  });
});

describe('neverBackwards', () => {
  it('holds the number when a second file joins, and through a gap', () => {
    expect(neverBackwards(60, 20)).toBe(60);
    expect(neverBackwards(60, null)).toBe(60);
    expect(neverBackwards(null, 0)).toBe(0);
    expect(neverBackwards(0, 5)).toBe(5);
  });
});

describe('wearsFace / isModelUrl', () => {
  it('a prop or a paint waits for the face, a hand-only piece and a flat Frame do not', () => {
    expect(wearsFace(exp({}))).toBe(true);
    expect(wearsFace(exp({ kind: 'border' }))).toBe(false);
    expect(wearsFace(null)).toBe(false);
    const layer = (handAnchor?: string) => ({ kind: '3d_attachment', asset_url: 'a.glb', ...(handAnchor ? { handAnchor } : {}) });
    const withLayers = (layers: unknown[]) => exp({ kind: 'composite', config: { layers } as unknown as Experience['config'] });
    expect(wearsFace(withLayers([layer('palm')]))).toBe(false);
    expect(wearsFace(withLayers([layer('palm'), layer()]))).toBe(true);
    expect(wearsFace(withLayers([{ kind: 'border', asset_url: 'f.png' }]))).toBe(false);
  });
  it('knows a model by its name, with or without a query', () => {
    expect(isModelUrl('/events/voyage/models/glasses-2027.glb')).toBe(true);
    expect(isModelUrl('https://x/y.GLB?token=1')).toBe(true);
    expect(isModelUrl('/frame.webp')).toBe(false);
  });
});
