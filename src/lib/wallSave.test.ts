import { describe, expect, it } from 'vitest';
import {
  allShownSelected, filterCounts, filterPosts, newestFirst, partArchiveName, partBudget,
  PART_BUDGET_PHONE, PART_BUDGET_WIDE, pickedPosts, pickSummary, saveButtonLabel, shareFits,
  SHARE_MAX_FILES, splitIntoParts, toggleAllShown, toggleId, VIDEO_WEIGHT, visibleFilters, wallSaveVisible,
} from './wallSave';

const post = (id: string, minute: number, media_type: 'image' | 'video' = 'image') => ({
  id, media_type, created_at: new Date(Date.UTC(2026, 11, 6, 20, minute)).toISOString(),
});

describe('wallSaveVisible', () => {
  it('shows only on a real platform wall that is not projecting', () => {
    expect(wallSaveVisible({ platform: true, preview: false, projecting: false })).toBe(true);
    expect(wallSaveVisible({ platform: true, preview: false, projecting: true })).toBe(false);
    expect(wallSaveVisible({ platform: true, preview: true, projecting: false })).toBe(false);
    expect(wallSaveVisible({ platform: false, preview: false, projecting: false })).toBe(false);
  });
});

describe('ordering and filters', () => {
  const posts = [post('a', 1), post('b', 5, 'video'), post('c', 3), post('d', 4, 'video')];
  it('sorts newest first without touching the input', () => {
    expect(newestFirst(posts).map((p) => p.id)).toEqual(['b', 'd', 'c', 'a']);
    expect(posts.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('puts unparseable dates last', () => {
    expect(newestFirst([{ ...post('x', 1), created_at: 'nope' }, post('y', 0)]).map((p) => p.id)).toEqual(['y', 'x']);
  });
  it('filters by kind and by this device', () => {
    const mine = new Set(['a', 'd']);
    expect(filterPosts(posts, 'photos', mine).map((p) => p.id)).toEqual(['c', 'a']);
    expect(filterPosts(posts, 'videos', mine).map((p) => p.id)).toEqual(['b', 'd']);
    expect(filterPosts(posts, 'mine', mine).map((p) => p.id)).toEqual(['d', 'a']);
    expect(filterPosts(posts, 'all', mine)).toHaveLength(4);
    expect(filterCounts(posts, mine)).toEqual({ all: 4, mine: 2, photos: 2, videos: 2 });
  });
  it('shows kind chips only on a mixed wall, Mine only when there is some', () => {
    expect(visibleFilters({ all: 4, mine: 2, photos: 2, videos: 2 })).toEqual(['all', 'mine', 'photos', 'videos']);
    expect(visibleFilters({ all: 4, mine: 0, photos: 4, videos: 0 })).toEqual(['all']);
    expect(visibleFilters({ all: 4, mine: 1, photos: 0, videos: 4 })).toEqual(['all', 'mine']);
  });
});

describe('selection', () => {
  const shown = [{ id: 'a' }, { id: 'b' }];
  it('toggles one', () => {
    const s = toggleId(new Set(), 'a');
    expect([...s]).toEqual(['a']);
    expect([...toggleId(s, 'a')]).toEqual([]);
  });
  it('select all adds the shown set and keeps picks from other filters', () => {
    const next = toggleAllShown(shown, new Set(['z', 'a']));
    expect([...next].sort()).toEqual(['a', 'b', 'z']);
    expect(allShownSelected(shown, next)).toBe(true);
    expect([...toggleAllShown(shown, next)]).toEqual(['z']);
  });
  it('an empty view is never all selected', () => {
    expect(allShownSelected([], new Set(['a']))).toBe(false);
  });
  it('picked posts drop ids that left the wall', () => {
    const posts = [post('a', 1), post('b', 2)];
    expect(pickedPosts(posts, new Set(['a', 'b', 'gone'])).map((p) => p.id)).toEqual(['b', 'a']);
  });
});

describe('splitIntoParts', () => {
  it('keeps a small pick in one part', () => {
    const items = Array.from({ length: 10 }, (_, i) => post(`p${i}`, i));
    expect(splitIntoParts(items, PART_BUDGET_PHONE)).toHaveLength(1);
  });
  it('fills parts up to the budget, clips weighing more, in order', () => {
    const items = [
      ...Array.from({ length: 58 }, (_, i) => post(`p${i}`, i)),
      post('v1', 59, 'video'),
      post('p58', 60),
    ];
    const parts = splitIntoParts(items, PART_BUDGET_PHONE);
    // 58 photos + a clip (weight 6) = 64 > 60, so the clip opens part two.
    expect(parts.map((p) => p.length)).toEqual([58, 2]);
    expect(parts.flat().map((p) => p.id)).toEqual(items.map((p) => p.id));
  });
  it('never drops an item heavier than the budget', () => {
    const parts = splitIntoParts([post('v', 1, 'video'), post('w', 2, 'video')], VIDEO_WEIGHT - 1);
    expect(parts.map((p) => p.length)).toEqual([1, 1]);
  });
  it('handles an empty pick and a silly budget', () => {
    expect(splitIntoParts([], 60)).toEqual([]);
    expect(splitIntoParts([post('a', 1), post('b', 2)], 0).map((p) => p.length)).toEqual([1, 1]);
  });
  it('gives laptops a bigger budget than phones', () => {
    expect(partBudget(390)).toBe(PART_BUDGET_PHONE);
    expect(partBudget(1440)).toBe(PART_BUDGET_WIDE);
  });
});

describe('handoff and copy', () => {
  it('offers the share sheet only for 1..SHARE_MAX_FILES files where it works', () => {
    expect(shareFits(true, 5)).toBe(true);
    expect(shareFits(true, 1)).toBe(true);
    expect(shareFits(true, 0)).toBe(false);
    expect(shareFits(true, SHARE_MAX_FILES + 1)).toBe(false);
    expect(shareFits(false, 5)).toBe(false);
  });
  it('labels the save button', () => {
    expect(saveButtonLabel([])).toBe('Pick photos to save');
    expect(saveButtonLabel([post('a', 1)])).toBe('Save 1 photo');
    expect(saveButtonLabel([post('a', 1, 'video')])).toBe('Save 1 video');
    expect(saveButtonLabel([post('a', 1), post('b', 2)])).toBe('Save 2');
    expect(pickSummary([post('a', 1), post('b', 2), post('c', 3, 'video')])).toBe('2 photos · 1 video');
  });
  it('names archives by part', () => {
    expect(partArchiveName('Mariba & Philip', 1, 3)).toBe('Mariba-Philip-wall-2-of-3.zip');
    expect(partArchiveName('Mariba & Philip', 0, 1)).toBe('Mariba-Philip-wall.zip');
    expect(partArchiveName('', 0, 1)).toBe('event-wall.zip');
    expect(partArchiveName('Wanderwall Hue', 0, 1, 'photos')).toBe('Wanderwall-Hue-photos.zip');
  });
});
