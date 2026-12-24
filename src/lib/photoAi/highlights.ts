/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Highlights, the pure half: which shots an album opens with, and what a host's
 * change to them looks like before the database has answered. The database
 * picks and orders them (`event_highlights`, migration 068); the album and the
 * host's editor ask for the same number, so a host sees what guests will see.
 */
import type { Highlight } from './client';
import type { HighlightPicks } from './spec';

/** Fewer than this is not a moment: the album looks exactly as it did before. */
export const HIGHLIGHTS_MIN = 4;
/** How many the album shows, and so how many the host edits. */
export const HIGHLIGHTS_MAX = 16;

/** The posts behind the ids, best first. Ids that are not in the album (taken down since, say) drop out. */
export function highlightPosts<T extends { id: string }>(posts: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(posts.map((p) => [p.id, p]));
  return [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
}

/** What the album opens with: the highlights, or nothing when there are too few. */
export function albumHighlights<T extends { id: string }>(posts: readonly T[], ids: readonly string[]): T[] {
  const found = highlightPosts(posts, ids).slice(0, HIGHLIGHTS_MAX);
  return found.length >= HIGHLIGHTS_MIN ? found : [];
}

/**
 * The album with its best shots moved to the front, everything else in its own
 * order. The hero, the opening and the collage take photos from the front, so
 * this one list is how all three prefer highlights. No highlights = the very
 * same array.
 */
export function leadWithHighlights<T extends { id: string }>(posts: readonly T[], best: readonly T[]): readonly T[] {
  if (best.length === 0) return posts;
  const first = new Set(best.map((p) => p.id));
  return [...best, ...posts.filter((p) => !first.has(p.id))];
}

/** Put one photo at the very front: it leads the album. */
export function openWith(picks: HighlightPicks, postId: string): HighlightPicks {
  return {
    pinned: [postId, ...picks.pinned.filter((id) => id !== postId)],
    removed: picks.removed.filter((id) => id !== postId),
  };
}

/**
 * The list as it will stand once `picks` is saved: the host's own photos first,
 * in their order, then the rest as they were. Shown straight away; the
 * database's own answer replaces it (it may fill a freed place with the next
 * best shot).
 */
export function applyPicks(current: readonly Highlight[], picks: HighlightPicks): Highlight[] {
  const pinned = new Set(picks.pinned);
  const removed = new Set(picks.removed);
  return [
    ...picks.pinned.map((postId) => ({ postId, pinned: true })),
    // Once pinned and now in neither list (an undone "add") = no longer ours to show.
    ...current.filter((h) => !h.pinned && !pinned.has(h.postId) && !removed.has(h.postId)),
  ].slice(0, HIGHLIGHTS_MAX);
}
