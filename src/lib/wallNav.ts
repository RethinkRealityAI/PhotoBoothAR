/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * wallNav — the pure half of browsing the live wall by hand.
 *
 * Every photo layout (album, grid, split grid, masonry, marquee, carousel,
 * slideshow) runs by itself all night. A guest or host standing at a screen
 * can also page it: swipe, tap an arrow, or press an arrow key. After a manual
 * move the layout's own motion (page turns, tile rotation, drift, spin) holds
 * for WALL_NAV_HOLD_MS so the person can actually look, then carries on from
 * where they left it. The React half is components/wall/WallNav.tsx.
 */

/** How long a layout holds still after someone pages it by hand. */
export const WALL_NAV_HOLD_MS = 12_000;

/** Below this many pixels a pointer gesture is a tap, not a swipe. */
export const SWIPE_MIN_PX = 40;

/** One step back or forward. */
export type NavStep = 1 | -1;
/** Which way a layout pages: sideways (album, slideshow…) or up/down (scrolling grids). */
export type NavAxis = 'x' | 'y';

/**
 * A finished pointer gesture as a page step, or null for a tap / a gesture
 * along the other axis. Content follows the finger: swiping left (or up)
 * brings the NEXT page in.
 */
export function swipeStep(dx: number, dy: number, axis: NavAxis, minPx = SWIPE_MIN_PX): NavStep | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const along = axis === 'x' ? dx : dy;
  const across = axis === 'x' ? dy : dx;
  if (Math.abs(along) < minPx) return null;
  // Mostly along the nav axis: a diagonal flick still counts, a vertical
  // scroll on a sideways layout does not.
  if (Math.abs(along) < Math.abs(across) * 1.2) return null;
  return along < 0 ? 1 : -1;
}

/** A key press as a page step, or null when the key is not a nav key. */
export function keyStep(key: string, axis: NavAxis): NavStep | null {
  if (key === 'PageDown') return 1;
  if (key === 'PageUp') return -1;
  if (axis === 'x') {
    if (key === 'ArrowRight') return 1;
    if (key === 'ArrowLeft') return -1;
  } else {
    if (key === 'ArrowDown') return 1;
    if (key === 'ArrowUp') return -1;
  }
  return null;
}

/** `i` wrapped into 0..n-1 (0 when there is nothing). */
export function wrapIndex(i: number, n: number): number {
  if (!(n > 0) || !Number.isFinite(i)) return 0;
  const m = Math.trunc(i) % n;
  return m < 0 ? m + n : m;
}

/** Smooth start and stop for a scripted glide, t in 0..1. */
export function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 1));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/**
 * The ring slot closest to the front for a carousel turned to `rotation`
 * radians, where slot i is in front at rotation -(i / count)·2π
 * (lib/carouselRing rotationForIndex).
 */
export function frontSlot(rotation: number, count: number): number {
  if (!(count > 0) || !Number.isFinite(rotation)) return 0;
  return wrapIndex(Math.round((-rotation / (Math.PI * 2)) * count), count);
}

/** Number of whole pages `total` items make at `perPage` a page (at least 1). */
export function pageCount(total: number, perPage: number): number {
  if (!(perPage > 0) || !(total > 0)) return 1;
  return Math.max(1, Math.ceil(total / perPage));
}
