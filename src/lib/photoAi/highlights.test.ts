import { describe, expect, it } from 'vitest';
import { HERO_PRINTS } from '../recapReveal';
import { pickCollagePhotos } from '../recapCollage';
import { HIGHLIGHTS_MAX, HIGHLIGHTS_MIN, albumHighlights, applyPicks, highlightPosts, leadWithHighlights, openWith } from './highlights';
import { pickHighlight } from './spec';

const posts = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}` }));
const ids = (list: readonly { id: string }[]) => list.map((p) => p.id);
const auto = (...list: string[]) => list.map((postId) => ({ postId, pinned: false }));

describe('albumHighlights', () => {
  it('keeps the order of the ids and drops repeats and photos that left the album', () => {
    expect(ids(albumHighlights(posts, ['p9', 'gone', 'p2', 'p9', 'p20', 'p0']))).toEqual(['p9', 'p2', 'p20', 'p0']);
  });
  it('is nothing at all below the minimum, counted on photos that exist', () => {
    expect(albumHighlights(posts, ['p1', 'p2', 'p3', 'gone'])).toEqual([]);
    expect(albumHighlights(posts, [])).toEqual([]);
    expect(albumHighlights(posts, ['p1', 'p2', 'p3', 'p4'])).toHaveLength(HIGHLIGHTS_MIN);
  });
  it('never shows more than the album holds', () => {
    expect(albumHighlights(posts, ids(posts))).toHaveLength(HIGHLIGHTS_MAX);
  });
  it('highlightPosts has no minimum: a host edits even one', () => {
    expect(ids(highlightPosts(posts, ['p3']))).toEqual(['p3']);
  });
});

describe('leadWithHighlights', () => {
  it('moves the best to the front and keeps every photo once', () => {
    const led = leadWithHighlights(posts, albumHighlights(posts, ['p9', 'p2', 'p20', 'p5']));
    expect(ids(led).slice(0, 6)).toEqual(['p9', 'p2', 'p20', 'p5', 'p0', 'p1']);
    expect([...ids(led)].sort()).toEqual([...ids(posts)].sort());
  });
  it('is the very same array with no highlights, so the page cannot change', () => {
    expect(leadWithHighlights(posts, [])).toBe(posts);
  });
  it('gives the hero its prints and the collage its photos, a guest’s own still first', () => {
    const best = albumHighlights(posts, ['p9', 'p2', 'p20', 'p5', 'p11', 'p7']);
    const led = leadWithHighlights(posts, best);
    expect(ids(led.slice(0, HERO_PRINTS))).toEqual(['p9', 'p2', 'p20', 'p5', 'p11']);
    expect(ids(pickCollagePhotos(led, new Set(['p28']), 'filmstrip')).slice(0, 4)).toEqual(['p28', 'p9', 'p2', 'p20']);
  });
});

describe('a host’s change, shown before the answer', () => {
  const none = { pinned: [], removed: [] };
  it('removing takes it out', () => {
    expect(applyPicks(auto('a', 'b', 'c'), pickHighlight(none, 'b', false)).map((h) => h.postId)).toEqual(['a', 'c']);
  });
  it('adding puts it ahead of the automatic ones, as the database does', () => {
    expect(applyPicks(auto('a', 'b'), pickHighlight(none, 'z', true))).toEqual([{ postId: 'z', pinned: true }, ...auto('a', 'b')]);
  });
  it('opening with a photo puts it first, ahead of older picks, and brings a removed one back', () => {
    const picks = openWith({ pinned: ['x', 'b'], removed: ['q', 'r'] }, 'b');
    expect(picks).toEqual({ pinned: ['b', 'x'], removed: ['q', 'r'] });
    expect(openWith(picks, 'q')).toEqual({ pinned: ['q', 'b', 'x'], removed: ['r'] });
    expect(applyPicks(auto('a', 'b'), picks).map((h) => h.postId)).toEqual(['b', 'x', 'a']);
  });
  it('an undone add leaves nothing behind, and the list never outgrows the album', () => {
    expect(applyPicks([{ postId: 'z', pinned: true }, ...auto('a')], none).map((h) => h.postId)).toEqual(['a']);
    expect(applyPicks(auto(...ids(posts)), none)).toHaveLength(HIGHLIGHTS_MAX);
  });
});
