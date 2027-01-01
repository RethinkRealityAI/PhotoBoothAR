/**
 * Booth camera health: when a live camera must be re-opened (pure, tested).
 *
 * A phone takes the camera away in more ways than `track.onended`:
 *  - Leaving the tab: Android/iOS MUTE the track (no frames) and normally
 *    unmute it on return. When another tab or app kept the camera, the track
 *    stays muted forever: the picture freezes or goes dark until a refresh.
 *  - The OS ends the track while the tab is hidden. Re-opening it right away
 *    (getUserMedia from a hidden page) can hang or be refused, so the reopen
 *    waits until the guest is back.
 *  - The element stops getting frames with nothing reported at all.
 *
 * useCameraStream samples the camera about once a second and asks this module
 * what to do. Nothing here touches the DOM.
 */

/** A muted track that has not come back within this long is re-opened. */
export const MUTE_GRACE_MS = 2_500;
/**
 * The grace for a mute that follows a re-open made BECAUSE of a mute. On an
 * iPhone (Dec 11 2026 triage, 3 sessions, 37 mutes in 34 opens) every re-open
 * was muted again ~0.35 s later, so re-opening every 5 s kept the booth dark
 * for 13-16 s and walked it toward the give-up screen; each time the watchdog
 * held off, iOS unmuted the camera by itself within 1.4-4.2 s. A re-open that
 * did not cure the mute is not tried again until this long.
 */
export const MUTE_REPEAT_GRACE_MS = 8_000;
/** A mute this soon after a mute re-open counts as that re-open failing. */
export const MUTE_REPEAT_WINDOW_MS = 20_000;
/** No new camera frame for this long: nudge the element with play(). */
export const STALL_PLAY_MS = 1_500;
/** Still no frame this long: re-open the camera. */
export const STALL_REACQUIRE_MS = 4_000;
/**
 * A camera opened moments ago that showed frames and then stopped is re-opened
 * after this short stall instead of STALL_REACQUIRE_MS (first re-open only). Samsung phones freeze
 * the picture ~1-3 s after a front/back flip or after another page released
 * the camera (Dapo's Galaxy, Dec 3-4 2026: 10 of 10 flips), and a re-open
 * brings it back; waiting the full 4 s left the guest staring at a still.
 */
export const FRESH_STREAM_MS = 10_000;
export const FRESH_STALL_REACQUIRE_MS = 1_500;
/**
 * Before that re-open, the same stream is put on the <video> again, once
 * (action 'reattach'). It costs nothing the guest can see, and whether the
 * picture comes back says where the freeze lives: in the player (it does) or
 * in the camera itself (it does not, and the re-open follows).
 */
export const FRESH_STALL_REATTACH_MS = 800;
/**
 * Some browsers PAUSE the camera's <video> by themselves about a second after
 * a new camera is put on it: Samsung Internet did it on nearly every front/back
 * or lens switch (Dec 13-24 2026: all 92 freezes that carried the detail had a
 * paused element on a live, unmuted camera). The guest saw a still picture for
 * ~1 s, until the re-attach above. play() alone does not cure it: on the same
 * phone (Dec 25 2026) the element reported playing and still showed nothing
 * after 5 of 7 opens, and each time putting the stream on it again brought the
 * picture back within 0.2 s. The booth never pauses that element, so a pause
 * is answered with that re-attach at once, at most this many times per stream:
 * a browser that insists is left to the slower re-attach and re-open as before.
 */
export const MAX_RESUMES_PER_STREAM = 3;
/**
 * Frames after such a pause before the picture counts as back. The first one
 * can be a leftover from before the pause (seen 2-3 ms after it, on a camera
 * that then stayed frozen).
 */
export const RESUMED_AFTER_FRAMES = 5;

/** Whether a pause the booth did not ask for should be undone right away. */
export function shouldResumePaused(s: {
  /** The page is in front of the guest (a hidden page's video may well be paused). */
  visible: boolean;
  /** The video track is live: a pause because the camera ended is not ours to undo. */
  trackLive: boolean;
  /** The paused element still shows the stream being watched (not one a switch released). */
  sameStream: boolean;
  resumesSoFar: number;
}): boolean {
  return s.visible && s.trackLive && s.sameStream && s.resumesSoFar < MAX_RESUMES_PER_STREAM;
}

/** Never re-open more often than this (a camera that will not come back must not loop). */
export const REACQUIRE_MIN_GAP_MS = 5_000;
/** After this many re-opens with no healthy picture in between, stop and leave it to the guest. */
export const MAX_REACQUIRES_IN_A_ROW = 4;

export interface CameraHealthSample {
  /** document.visibilityState === 'visible' */
  visible: boolean;
  /** The video track's readyState, or null when there is no stream/track. */
  track: 'live' | 'ended' | null;
  /** How long the track has been muted (0 = not muted). */
  mutedForMs: number;
  /** How long since the element last showed a new frame. */
  frameStalledMs: number;
  /**
   * The <video> has its first metadata (the hook's `ready`). Before that a
   * missing frame is normal startup, so a stall never acts; a muted or ended
   * track still does: iOS Safari can mute a camera right after it opens, and
   * that picture never reaches `ready` on its own (2026-11-30 triage).
   */
  pictureStarted: boolean;
  /** Time since the last re-open (Infinity = never). */
  sinceReacquireMs: number;
  /** Re-opens since the picture was last healthy. */
  reacquiresInARow: number;
  /** Time since this stream opened (absent = unknown, treated as old). */
  streamAgeMs?: number;
  /** This stream has shown at least one frame (absent = unknown). */
  sawFrame?: boolean;
  /** Why the last re-open in this run happened (absent = none, or unknown). */
  lastReacquireReason?: CameraReacquireReason;
  /** This stream was already put on the <video> again (absent = no). */
  reattachTried?: boolean;
}

export type CameraHealthAction = 'ok' | 'wait' | 'play' | 'reattach' | 'reacquire' | 'give-up';

/**
 * Why a re-open happens (logged with the incident). 'denied' = a re-open the
 * browser refused, retried by useCameraStream (deniedReopenDelayMs), never a
 * watchdog verdict.
 */
export type CameraReacquireReason = 'ended' | 'muted' | 'stalled' | 'denied';

export interface CameraHealthVerdict {
  action: CameraHealthAction;
  reason?: CameraReacquireReason;
}

/**
 * How long a stall may last before a re-open: short for a fresh stream that
 * already showed frames, but only for the first re-open in a row, so a phone
 * that is merely slow can never be rushed into the give-up screen.
 */
function stallLimitMs(s: CameraHealthSample): number {
  return isFreshStream(s) ? FRESH_STALL_REACQUIRE_MS : STALL_REACQUIRE_MS;
}

/** A stream opened moments ago that already showed frames, with no re-open pending. */
function isFreshStream(s: CameraHealthSample): boolean {
  return s.sawFrame === true && s.reacquiresInARow === 0
    && s.streamAgeMs !== undefined && s.streamAgeMs < FRESH_STREAM_MS;
}

/** How long a mute may last before a re-open (longer once a mute re-open failed). */
function muteGraceMs(s: CameraHealthSample): number {
  // Timed from the re-open, not counted by reacquiresInARow: the re-opened
  // camera can show frames for a few hundred ms before iOS mutes it again,
  // which already resets that count.
  return s.lastReacquireReason === 'muted' && s.sinceReacquireMs < MUTE_REPEAT_WINDOW_MS
    ? MUTE_REPEAT_GRACE_MS : MUTE_GRACE_MS;
}

export function cameraHealthVerdict(s: CameraHealthSample): CameraHealthVerdict {
  // A hidden page never re-opens (it can hang or be refused there) and a
  // hidden page's camera is expected to be muted/stalled.
  if (!s.visible) return { action: 'wait' };

  let reason: CameraReacquireReason | undefined;
  if (s.track === null || s.track === 'ended') reason = 'ended';
  else if (s.mutedForMs >= muteGraceMs(s)) reason = 'muted';
  else if (s.pictureStarted && s.mutedForMs === 0 && s.frameStalledMs >= stallLimitMs(s)) reason = 'stalled';

  if (reason === undefined) {
    // Muted but within grace: the OS usually hands it back on its own.
    if (s.mutedForMs > 0) return { action: 'wait' };
    if (!s.pictureStarted) return { action: 'wait' };
    if (s.frameStalledMs >= STALL_PLAY_MS) return { action: 'play' };
    if (isFreshStream(s) && s.reattachTried !== true && s.frameStalledMs >= FRESH_STALL_REATTACH_MS) {
      return { action: 'reattach' };
    }
    return { action: 'ok' };
  }
  if (s.reacquiresInARow >= MAX_REACQUIRES_IN_A_ROW) return { action: 'give-up', reason };
  if (s.sinceReacquireMs < REACQUIRE_MIN_GAP_MS) return { action: 'wait', reason };
  return { action: 'reacquire', reason };
}

/**
 * The mute clock after a watchdog tick: when the current mute "started" for
 * the grace period. Hidden time and a late tick never count, the same rule as
 * a frozen picture: iOS mutes the camera a moment BEFORE the page reports
 * hidden, keeps it muted while away and unmutes it a few ms after the return.
 * The first tick after the return runs before that unmute (often before the
 * visibilitychange event itself) and, with the away time counted, re-opened a
 * camera iOS was about to hand back: an extra getUserMedia and a blank booth
 * for up to 4 s (Dec 4-5 2026 triage: 6 of 6 iOS returns). Restarting the
 * clock gives the OS the full grace after the guest is back. 0 = not muted.
 */
export function muteClockAfterTick(
  mutedSince: number, now: number, tick: { visible: boolean; onTime: boolean },
): number {
  if (mutedSince === 0) return 0;
  return tick.visible && tick.onTime ? mutedSince : now;
}

/**
 * Waits before each automatic retry of a re-open that iOS refused with
 * NotAllowedError. On an iPhone back from the background (Dec 14-15 2026
 * triage, eden-christmas, 2 sessions, 4 refusals) the re-open was refused
 * ~2 s after the return and the guest landed on "Camera Access Required",
 * although the camera had opened on that page and the guest's own Try again
 * moments later opened it fine. Permission had not been taken away.
 *
 * One quiet retry only. Three (0.7 / 1.5 / 3 s) shipped first and production
 * showed 0 of 5 refusals cured by any of them (Dec 16-22 2026), while the guest
 * looked at a held picture for ~5 s: iOS wants a tap, not time, so the booth
 * asks for one (reopenNeedsTap).
 */
export const DENIED_REOPEN_DELAYS_MS: readonly number[] = [700];

/**
 * How long to wait before retrying a failed camera open, or null to show the
 * error screen now. Only a NotAllowedError, and only once the camera has
 * opened on this page: a guest who refused the first ask is never re-asked.
 */
export function deniedReopenDelayMs(
  failure: string, s: { grantedThisPage: boolean; retriesSoFar: number },
): number | null {
  if (failure !== 'NotAllowedError' || !s.grantedThisPage) return null;
  return DENIED_REOPEN_DELAYS_MS[s.retriesSoFar] ?? null;
}

/**
 * Whether a refused camera should be offered back with one tap instead of the
 * permission steps. The camera already opened on this page, so the guest did
 * allow it; the browser only refused a re-open nobody tapped for. Once a tap
 * has been refused too, the permission really is gone and the steps are right.
 */
export function reopenNeedsTap(
  failure: string, s: { grantedThisPage: boolean; tapRefused: boolean },
): boolean {
  return failure === 'NotAllowedError' && s.grantedThisPage && !s.tapRefused;
}

/**
 * Whether a guest who was refused before the camera ever opened here can simply
 * be asked again with one tap. Safari on iPhone shows its own question again
 * when the ask comes from a tap, with no reload and no settings (production,
 * Dec 16-18 2026: all three phones that tapped Try again got the camera), but
 * refuses at once when nobody tapped. Five guests who were shown the settings
 * steps first never tapped and never got a camera (Nov 28 - Dec 31 2026, one of
 * them a new host trying their own booth). Once the tap is refused too, the
 * steps are right.
 */
export function canAskAgain(
  failure: string, s: { grantedThisPage: boolean; tapRefused: boolean },
): boolean {
  return failure === 'NotAllowedError' && !s.grantedThisPage && !s.tapRefused;
}

/**
 * The watchdog's own clock can be late (a long main-thread task, a throttled
 * tab). A late tick must not read as a frozen camera: the frame callbacks were
 * blocked by the same task. True when this tick came on time.
 */
export function tickIsTrustworthy(sinceLastTickMs: number, periodMs: number): boolean {
  return sinceLastTickMs <= periodMs * 2;
}
