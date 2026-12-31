/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * wallSave: the pure rules behind "Save photos" on the live wall.
 *
 * A guest (or the host) picks many photos and clips off the wall and saves
 * them in one go. The bytes are fetched and handed over by lib/bulkSave (the
 * same engine as "Save all" on My Photos); this file only decides:
 *
 *   • where the button shows (never on a projected venue screen),
 *   • which posts a filter shows, newest first,
 *   • how a big pick is split into PARTS, so a phone never has to hold a
 *     wedding's worth of video in memory at once (each part is its own zip,
 *     each saved by its own tap, which is also the only way mobile browsers
 *     accept more than one download),
 *   • whether the share sheet (Save to Photos on iPhone) or a zip fits.
 *
 * No React, no DOM, no Supabase: tested in the node-env suite.
 */

export type WallSaveFilter = 'all' | 'mine' | 'photos' | 'videos';

interface SaveablePost {
  id: string;
  created_at: string;
  media_type: string;
}

/** Whether the wall offers Save photos at all. A projected screen is the
 *  venue's, and the wizard's design preview is not a real wall. */
export function wallSaveVisible(opts: { platform: boolean; preview: boolean; projecting: boolean }): boolean {
  return opts.platform && !opts.preview && !opts.projecting;
}

function ms(iso: string): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/** Newest first. A copy: the wall's own array is never reordered. Equal
 *  times keep their incoming order (Array.prototype.sort is stable). */
export function newestFirst<T extends SaveablePost>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => ms(b.created_at) - ms(a.created_at));
}

const isVideo = (p: SaveablePost) => p.media_type === 'video';

/** The posts a filter chip shows, newest first. `mine` = this device's posts. */
export function filterPosts<T extends SaveablePost>(
  posts: readonly T[],
  filter: WallSaveFilter,
  mineIds: ReadonlySet<string>,
): T[] {
  const sorted = newestFirst(posts);
  switch (filter) {
    case 'mine': return sorted.filter((p) => mineIds.has(p.id));
    case 'photos': return sorted.filter((p) => !isVideo(p));
    case 'videos': return sorted.filter(isVideo);
    default: return sorted;
  }
}

/** How many posts each chip would show, so empty chips can be hidden. */
export function filterCounts(posts: readonly SaveablePost[], mineIds: ReadonlySet<string>): Record<WallSaveFilter, number> {
  let videos = 0;
  let mine = 0;
  for (const p of posts) {
    if (isVideo(p)) videos++;
    if (mineIds.has(p.id)) mine++;
  }
  return { all: posts.length, mine, photos: posts.length - videos, videos };
}

/** The chips worth showing: All always; Mine when this device has any;
 *  Photos / Videos only on a mixed wall (on an all-photo wall "Photos" is
 *  just "All" again). */
export function visibleFilters(counts: Record<WallSaveFilter, number>): WallSaveFilter[] {
  const mixed = counts.photos > 0 && counts.videos > 0;
  const out: WallSaveFilter[] = ['all'];
  if (counts.mine > 0) out.push('mine');
  if (mixed) out.push('photos', 'videos');
  return out;
}

/** Tap a tile: in becomes out, out becomes in. Returns a new set. */
export function toggleId(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

/** Whether every shown post is already picked (the "Select all" switch reads
 *  "Clear" then). An empty view is never "all selected". */
export function allShownSelected(shown: readonly { id: string }[], selected: ReadonlySet<string>): boolean {
  return shown.length > 0 && shown.every((p) => selected.has(p.id));
}

/** "Select all" over the shown posts: adds them all, or (all already in)
 *  takes them all out. Picks outside the current filter are kept. */
export function toggleAllShown(shown: readonly { id: string }[], selected: ReadonlySet<string>): Set<string> {
  const next = new Set(selected);
  if (allShownSelected(shown, selected)) for (const p of shown) next.delete(p.id);
  else for (const p of shown) next.add(p.id);
  return next;
}

/** The picked posts, newest first, dropping ids that left the wall. */
export function pickedPosts<T extends SaveablePost>(posts: readonly T[], selected: ReadonlySet<string>): T[] {
  return newestFirst(posts.filter((p) => selected.has(p.id)));
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

/** A clip weighs this many photos when filling a part. Measured sizes: booth
 *  photos ~0.5-2 MB, clips ~5-24 MB (beamwall-plan-limits). */
export const VIDEO_WEIGHT = 6;
/** Part budget, in photo-equivalents. A phone holds the bytes twice while it
 *  builds a zip, so ~60 photos (~120 MB at worst) stays well inside a phone
 *  browser's memory; a laptop takes four times that. */
export const PART_BUDGET_PHONE = 60;
export const PART_BUDGET_WIDE = 240;
/** Screens narrower than this count as phones for the part budget. */
export const PHONE_MAX_WIDTH = 1024;

export function partBudget(viewportWidth: number): number {
  return viewportWidth < PHONE_MAX_WIDTH ? PART_BUDGET_PHONE : PART_BUDGET_WIDE;
}

/**
 * Split a pick into parts, in order. Each part fills up to `budget` (photos
 * weigh 1, clips VIDEO_WEIGHT); an item heavier than the budget still gets a
 * part of its own, so nothing is ever dropped.
 */
export function splitIntoParts<T extends SaveablePost>(items: readonly T[], budget: number): T[][] {
  const cap = Math.max(1, budget);
  const parts: T[][] = [];
  let current: T[] = [];
  let weight = 0;
  for (const item of items) {
    const w = isVideo(item) ? VIDEO_WEIGHT : 1;
    if (current.length > 0 && weight + w > cap) {
      parts.push(current);
      current = [];
      weight = 0;
    }
    current.push(item);
    weight += w;
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

// ---------------------------------------------------------------------------
// Handoff
// ---------------------------------------------------------------------------

/** Most files the share sheet is offered for. Past this the iOS sheet gets
 *  slow to open and Photos imports stall, so a zip is the better gift. */
export const SHARE_MAX_FILES = 30;

/** Whether "Save to Photos" (the share sheet) is offered for a ready part. */
export function shareFits(canShareFiles: boolean, fileCount: number): boolean {
  return canShareFiles && fileCount >= 1 && fileCount <= SHARE_MAX_FILES;
}

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

/** "Save 12" / "Save 1 photo" / "Pick photos to save". */
export function saveButtonLabel(picked: readonly SaveablePost[]): string {
  if (picked.length === 0) return 'Pick photos to save';
  if (picked.length === 1) return isVideo(picked[0]) ? 'Save 1 video' : 'Save 1 photo';
  return `Save ${picked.length}`;
}

/** "3 photos · 1 video" for a pick. */
export function pickSummary(picked: readonly SaveablePost[]): string {
  let videos = 0;
  for (const p of picked) if (isVideo(p)) videos++;
  const photos = picked.length - videos;
  const parts: string[] = [];
  if (photos > 0) parts.push(`${photos} ${photos === 1 ? 'photo' : 'photos'}`);
  if (videos > 0) parts.push(`${videos} ${videos === 1 ? 'video' : 'videos'}`);
  return parts.join(' · ');
}

/** The archive name for part `index` (0-based) of `total`, e.g.
 *  `Mariba-Philip-wall-2-of-3.zip`. One part needs no number. `what` names
 *  the pile (the map saves "photos"). */
export function partArchiveName(prefix: string, index: number, total: number, what = 'wall'): string {
  const clean = (prefix || 'event').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'event';
  return total > 1 ? `${clean}-${what}-${index + 1}-of-${total}.zip` : `${clean}-${what}.zip`;
}
