/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Raise your eyebrows for the next Frame": which Frame that is — PURE. The
 * booth owns applying it; this only walks the same row of tiles the guest sees.
 */
import type { LookItem } from './lookStrip';

/** Shortest wait between two changes, ms: a new Frame has to be seen before it goes. */
export const NEXT_FRAME_GAP_MS = 1100;

/**
 * The Frame after `currentId` in the guest's own row order, wrapping round; the
 * first one when no Frame is on. `skip` leaves out a Frame that would interrupt
 * the guest (one that asks for a name). Null when there is nothing to change to.
 */
export function nextFrame(strip: readonly LookItem[], currentId: string | null, skip: (item: LookItem) => boolean = () => false): LookItem | null {
  const frames = strip.filter((i) => i.category === 'frame');
  const at = frames.findIndex((i) => i.exp.id === currentId);
  for (let step = 1; step <= frames.length; step++) {
    const item = frames[(at + step) % frames.length];
    if (item.exp.id !== currentId && !skip(item)) return item;
  }
  return null;
}
