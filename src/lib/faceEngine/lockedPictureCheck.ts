/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Is the frame-locked picture actually a picture? Pure, so it is tested in node.
 *
 * Frame-lock draws the camera frame the tracker analysed (8th Wall's draw
 * canvas, or MediaPipe's snapshot) instead of the live <video>. That frame
 * reaches the screen through a SECOND upload of the camera into another WebGL
 * context. On a Samsung phone (Dec 13 2026, after the camera re-opened) that
 * second copy came out black while the tracker's own copy was fine: props kept
 * following the face over a black screen, and the real camera only flashed in
 * when the stall guard (frameLockGuard) briefly fell back to the live camera.
 *
 * This check compares a tiny sample of both pictures every SAMPLE_EVERY_MS.
 * The tracked frame near-black while the live camera clearly is not, STRIKES
 * times in a row, means the locked picture is broken: the compositor draws the
 * live camera instead (props still on, like an unlocked booth). It re-tests
 * every RECHECK_EVERY_MS and locks again after RESTORE_SAMPLES good samples,
 * except while a clip records (a clip changes picture source at most once).
 * A new camera stream starts from scratch.
 *
 * A dark room is not a broken picture: when the live camera is dark too, no
 * verdict is taken.
 */

/** Mean luma (0-255) at or under which the tracked frame counts as black. */
export const LOCKED_DARK_LUMA = 10;
/** The live camera must be at least this bright for a verdict (else: dark room, unknown). */
export const LIVE_MIN_LUMA = 28;
/** Samples while the lock is trusted. */
export const SAMPLE_EVERY_MS = 400;
/** Samples while bypassed (the tracked frame is only read to see if it recovered). */
export const RECHECK_EVERY_MS = 2000;
/** Black samples in a row before the live camera takes over. */
export const STRIKES_TO_BYPASS = 2;
/** Good samples in a row before the lock is trusted again. */
export const RESTORE_SAMPLES = 2;

export interface LockedPictureCheck {
  /** The camera stream the history belongs to (a new stream resets it). */
  stream: unknown;
  /** Drawing the live camera because the locked picture was black. */
  bypassed: boolean;
  strikes: number;
  goodRun: number;
  lastSampleMs: number;
  /** Times the lock was bypassed (tester readout / incident). */
  bypasses: number;
}

export function createLockedPictureCheck(): LockedPictureCheck {
  return { stream: null, bypassed: false, strikes: 0, goodRun: 0, lastSampleMs: Number.NEGATIVE_INFINITY, bypasses: 0 };
}

/** Forget the verdict when the camera stream changes. Returns true when it reset. */
export function lockedPictureNoteStream(c: LockedPictureCheck, stream: unknown): boolean {
  if (c.stream === stream) return false;
  c.stream = stream;
  c.bypassed = false;
  c.strikes = 0;
  c.goodRun = 0;
  c.lastSampleMs = Number.NEGATIVE_INFINITY;
  return true;
}

/** Time to sample both pictures? */
export function lockedPictureDue(c: LockedPictureCheck, now: number): boolean {
  return now - c.lastSampleMs >= (c.bypassed ? RECHECK_EVERY_MS : SAMPLE_EVERY_MS);
}

/**
 * One sample: mean luma of the tracked frame and of the live camera (0-255;
 * null = could not be read). `recording` = a clip is being recorded (no
 * restore then). Returns 'bypass' the moment the lock is given up, 'restore'
 * the moment it is trusted again, else null.
 */
export function lockedPictureSample(
  c: LockedPictureCheck,
  now: number,
  trackedLuma: number | null,
  liveLuma: number | null,
  recording = false,
): 'bypass' | 'restore' | null {
  c.lastSampleMs = now;
  if (trackedLuma === null || liveLuma === null || liveLuma < LIVE_MIN_LUMA) {
    // No verdict possible (unreadable, or a dark room): keep the current state.
    c.strikes = 0;
    c.goodRun = 0;
    return null;
  }
  const black = trackedLuma <= LOCKED_DARK_LUMA;
  if (!c.bypassed) {
    if (!black) { c.strikes = 0; return null; }
    c.strikes++;
    if (c.strikes < STRIKES_TO_BYPASS) return null;
    c.bypassed = true;
    c.strikes = 0;
    c.goodRun = 0;
    c.bypasses++;
    return 'bypass';
  }
  if (black || recording) { c.goodRun = 0; return null; }
  c.goodRun++;
  if (c.goodRun < RESTORE_SAMPLES) return null;
  c.bypassed = false;
  c.goodRun = 0;
  return 'restore';
}

/** Mean Rec. 601 luma (0-255) of RGBA bytes; null when empty. */
export function meanLuma(rgba: ArrayLike<number>): number | null {
  const n = Math.floor(rgba.length / 4);
  if (n === 0) return null;
  let s = 0;
  for (let i = 0; i < n * 4; i += 4) s += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  return s / n;
}
