/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Frame-lock's black-picture guard. Pure, so it is tested in node.
 *
 * With frame-lock on, the booth draws the camera frame the tracker analysed
 * (8th Wall's draw canvas) instead of the live <video>. On Dapo's Samsung
 * (Dec 13 2026, after flipping front → back → front, each flip followed by a
 * frozen-camera re-open) that frame came out BLACK while tracking kept working:
 * props followed his face over a black screen, and the picture only popped
 * back when the stall guard briefly switched to the live camera. The tracker
 * analyses a separate upload of the same video, so a face can be found while
 * the drawn copy is empty.
 *
 * A face cannot be found in a black picture, so "the tracked frame is black
 * AND the tracker just found a face in it" means the drawn copy is broken.
 * The guard samples the tracked frame now and then (a tiny downscale) and,
 * after BLANK_TRIP_CHECKS such checks in a row, stops frame-lock for the rest
 * of the session: the booth draws the live camera, exactly like an unlocked
 * booth (props trail the face by a frame or two instead of a black screen).
 */

/** Time between checks, ms (each one reads back a tiny downscale of the frame). */
export const BLANK_CHECK_INTERVAL_MS = 700;
/** Consecutive blank-with-a-face checks before frame-lock gives up (~1.4 s). */
export const BLANK_TRIP_CHECKS = 2;
/** A sample whose every pixel's brightest channel is at or under this is "black". */
export const BLANK_MAX_CHANNEL = 12;

export interface BlankFrameGuard {
  /** performance.now() of the last check (NaN: none yet). */
  lastCheck: number;
  /** Blank-with-a-face checks in a row. */
  run: number;
  /** Frame-lock gave up: draw the live camera. Sticky until reset. */
  tripped: boolean;
}

export function createBlankFrameGuard(): BlankFrameGuard {
  return { lastCheck: Number.NaN, run: 0, tripped: false };
}

/** True when a check should run now. */
export function blankCheckDue(g: BlankFrameGuard, now: number): boolean {
  if (g.tripped) return false;
  return !Number.isFinite(g.lastCheck) || now - g.lastCheck >= BLANK_CHECK_INTERVAL_MS;
}

/**
 * true when the RGBA sample is black: every pixel's brightest channel is at or
 * under `maxChannel`, or fully transparent (an empty canvas reads 0,0,0,0).
 * An empty sample is not "black" (nothing was read).
 */
export function isBlankRgba(data: ArrayLike<number>, maxChannel: number = BLANK_MAX_CHANNEL): boolean {
  if (data.length < 4) return false;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    if (data[i] > maxChannel || data[i + 1] > maxChannel || data[i + 2] > maxChannel) return false;
  }
  return true;
}

/**
 * Record one check. `blank`: the sample was black (null: it could not be read,
 * which counts as neither). Returns true on the check that trips the guard.
 */
export function recordBlankCheck(g: BlankFrameGuard, blank: boolean | null, now: number): boolean {
  g.lastCheck = now;
  if (g.tripped || blank === null) return false;
  if (!blank) {
    g.run = 0;
    return false;
  }
  g.run++;
  if (g.run < BLANK_TRIP_CHECKS) return false;
  g.tripped = true;
  return true;
}

export function resetBlankFrameGuard(g: BlankFrameGuard): void {
  g.lastCheck = Number.NaN;
  g.run = 0;
  g.tripped = false;
}
