/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The platform booth's one capture button: TAP for a photo, PRESS AND HOLD to
 * record a video, let go to stop (Dapo, Nov 28 2026: "hold to record, tap to
 * snap", replacing the Photo / Video switch). DOUBLE TAP records hands-free:
 * the clip runs until the next tap (Dapo, Dec 31 2026: "double tap to record").
 *
 * Pure, so the rules are tested rather than buried in pointer handlers. The
 * component feeds it pointer events and a hold timer, and carries out the
 * effect it returns.
 */

/** How long a press must last before it becomes a recording. Long enough that
 *  a firm tap is never a video, short enough that a hold feels instant. */
export const HOLD_TO_RECORD_MS = 320;

/** After a tap, how long the button waits for a second one before it takes the
 *  photo. Only where the plan has video; without it a tap snaps at once. Every
 *  photo pays this wait, so keep it as short as a comfortable double tap. */
export const SECOND_TAP_MS = 240;

export type HoldState = 'idle' | 'pressed' | 'held' | 'tapped';
/** 'timer' = the press became a hold; 'tapTimer' = no second tap came. */
export type HoldEvent = 'down' | 'timer' | 'tapTimer' | 'up' | 'cancel';
export type HoldEffect = 'none' | 'photo' | 'startVideo' | 'stopVideo';

export interface HoldContext {
  /** The plan allows video. Without it a hold is just a slow tap. */
  videoAllowed: boolean;
  /** A clip is recording right now (or its microphone is opening). */
  recording: boolean;
}

export interface HoldStep {
  state: HoldState;
  effect: HoldEffect;
}

/**
 * One step of the shutter gesture.
 *
 *   idle    --down-->   pressed            (start the hold timer)
 *   pressed --timer-->  held, startVideo   (only when video is allowed)
 *   pressed --up-->     tapped             (start the second-tap timer)
 *                       idle, photo        (no video on the plan: at once)
 *   tapped  --tapTimer--> idle, photo
 *   tapped  --down-->   idle, startVideo   (double tap: runs until the next tap)
 *   pressed --cancel--> idle               (the press slid away: nothing)
 *   held    --up/cancel--> idle, stopVideo (letting go ends the clip)
 *
 * A press that lands WHILE a clip records (one that kept going because the
 * finger left before the microphone was ready) stops it, and the release
 * after it does nothing.
 */
export function holdStep(state: HoldState, event: HoldEvent, ctx: HoldContext): HoldStep {
  switch (event) {
    case 'down':
      if (ctx.recording) return { state: 'idle', effect: 'stopVideo' };
      if (state === 'tapped') return { state: 'idle', effect: 'startVideo' };
      return { state: 'pressed', effect: 'none' };
    case 'timer':
      if (state === 'pressed' && ctx.videoAllowed) return { state: 'held', effect: 'startVideo' };
      return { state, effect: 'none' };
    case 'tapTimer':
      if (state === 'tapped') return { state: 'idle', effect: 'photo' };
      return { state, effect: 'none' };
    case 'up':
      if (state === 'pressed') return ctx.videoAllowed ? { state: 'tapped', effect: 'none' } : { state: 'idle', effect: 'photo' };
      if (state === 'held') return { state: 'idle', effect: 'stopVideo' };
      return { state: 'idle', effect: 'none' };
    case 'cancel':
      if (state === 'held') return { state: 'idle', effect: 'stopVideo' };
      return { state: 'idle', effect: 'none' };
  }
}

/** The shortest clip the booth will post. A release a moment after the hold
 *  became a recording made clips of 53 and 94 ms (and 0 bytes) that reached
 *  the wall as blank tiles; anything under this is "too quick", not a video. */
export const MIN_CLIP_MS = 500;

/**
 * Whether a finished recording is too short (or too empty) to post. A
 * duration that is not a real number counts as too short: a clip whose length
 * we cannot vouch for is not worth a blank tile on the wall.
 */
export function clipTooShort(bytes: number, durationMs: number | null | undefined): boolean {
  if (!Number.isFinite(bytes) || bytes <= 0) return true;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) return true;
  return durationMs < MIN_CLIP_MS;
}

/** What the booth says when it drops one. */
export const CLIP_TOO_SHORT_HINT = 'That was too quick. Hold the button, or double tap it, to record';
