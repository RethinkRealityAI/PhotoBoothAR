/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * wallMasonry — where each photo sits in the live wall's Gallery (masonry)
 * layout, newest first.
 *
 * The Gallery used to be a CSS `columns` box. CSS columns fill DOWN the first
 * column before starting the second, so with 40 photos in 4 columns the top
 * row showed photos 1, 11, 21 and 31: the newest photo was top-left but the
 * rest of the screen read as random. Dapo (Dec 2026): "make sure the live
 * wall photos are showing by date and time so most recent first".
 *
 * Here every photo goes, in date order, into the column that is currently
 * shortest (ties go left). The first row is the newest photos left to right,
 * and every photo sits above or level with anything older than it. Heights are
 * known before anything loads (each post carries its width and height), so
 * the layout is exact and nothing jumps when images arrive. Pure, no DOM.
 */

export interface MasonryItem {
  id: string;
  /** Pixel size of the capture; missing = a 9:16 phone capture. */
  width?: number | null;
  height?: number | null;
}

export interface MasonryBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Columns by screen width — the same breakpoints the Gallery always used. */
export function masonryColumns(viewportW: number): number {
  if (!Number.isFinite(viewportW) || viewportW <= 640) return 2;
  if (viewportW <= 1023) return 3;
  if (viewportW <= 1535) return 4;
  return 5;
}

/** A card's height for a column width: the capture's own shape, capped (0 = no cap). */
export function masonryTileH(item: MasonryItem, colW: number, maxH: number): number {
  const w = item.width ?? 0;
  const h = item.height ?? 0;
  const ratio = w > 0 && h > 0 ? h / w : 16 / 9;
  const tall = colW * ratio;
  return maxH > 0 ? Math.min(tall, maxH) : tall;
}

/** Every item's box, newest first in, plus the total height. */
export function masonryLayout(
  items: readonly MasonryItem[],
  width: number,
  cols: number,
  gap: number,
  maxH = 0,
): { boxes: Map<string, MasonryBox>; height: number } {
  const boxes = new Map<string, MasonryBox>();
  const n = Math.max(1, Math.floor(Number.isFinite(cols) ? cols : 1));
  const g = Math.max(0, Number.isFinite(gap) ? gap : 0);
  const colW = Math.max(0, ((Number.isFinite(width) ? width : 0) - g * (n - 1)) / n);
  const heights = Array.from({ length: n }, () => 0);
  for (const item of items) {
    if (boxes.has(item.id)) continue;
    let c = 0;
    for (let i = 1; i < n; i += 1) if (heights[i] < heights[c] - 0.5) c = i;
    const h = masonryTileH(item, colW, maxH);
    boxes.set(item.id, { x: c * (colW + g), y: heights[c], w: colW, h });
    heights[c] += h + g;
  }
  const tallest = Math.max(...heights);
  return { boxes, height: tallest > 0 ? tallest - g : 0 };
}
