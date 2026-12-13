/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tester switches for the AR page's camera and picture size. PURE.
 *
 * Why they exist (read from @8thwall/engine-binary 1.0.0 dist/xr.js, and
 * confirmed with a Samsung Internet user agent on a deploy preview, Dec 13
 * 2026): the engine opens the back camera itself and picks the size from its
 * own list. On Samsung Internet that list is `{width:{min:640},
 * height:{min:480}}`, which the browser answers with 640x480; on Chrome for
 * Android it is exactly 960x720; on iPhone at least 960x720. The booth then
 * stretches that picture over the whole stage, so a standing Frame (drawn
 * sharp) sits in front of a soft room.
 *
 * Nothing here changes what guests get: with no switch in the URL the engine's
 * own request goes through untouched and the run canvas keeps its size.
 *
 *   ?wcam=960x720     the camera size to ask for (4:3, like the engine's own)
 *   ?wcamfps=60       the camera rate to ask for
 *   ?wdpr=1|1.5|2     how many canvas pixels per screen pixel (default: up to 2)
 */

export const WORLD_CAM_PARAM = 'wcam';
export const WORLD_CAM_FPS_PARAM = 'wcamfps';
export const WORLD_DPR_PARAM = 'wdpr';
/** The run canvas never used more than this many pixels per screen pixel. */
export const WORLD_DPR_DEFAULT = 2;

export interface WorldCameraAsk {
  /** [width, height] as the engine writes them (landscape), or null = the engine's own. */
  size: [number, number] | null;
  /** Frames a second, or null = the engine's own. */
  fps: number | null;
}

/** The switches in a location.search string, or null when there are none. */
export function worldCameraFrom(search: string): WorldCameraAsk | null {
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(search);
  } catch {
    return null;
  }
  let size: [number, number] | null = null;
  const m = /^(\d{3,4})x(\d{3,4})$/.exec((p.get(WORLD_CAM_PARAM) ?? '').trim().toLowerCase());
  if (m) {
    const w = Number(m[1]), h = Number(m[2]);
    if (w >= 320 && w <= 3840 && h >= 240 && h <= 2160) size = [w, h];
  }
  let fps: number | null = null;
  const rawFps = (p.get(WORLD_CAM_FPS_PARAM) ?? '').trim();
  if (rawFps !== '') {
    const f = Number(rawFps);
    if (Number.isFinite(f) && f >= 10 && f <= 120) fps = Math.round(f);
  }
  return size === null && fps === null ? null : { size, fps };
}

type Range = { min?: number; max?: number; ideal?: number; exact?: number };

/** The engine's `min` stays as a floor when it is not above what we ask for. */
function idealWithFloor(was: unknown, ideal: number): Range {
  const min = was !== null && typeof was === 'object' ? (was as Range).min : undefined;
  return typeof min === 'number' && min <= ideal ? { min, ideal } : { ideal };
}

/**
 * The engine's getUserMedia request with our size / rate written in as `ideal`
 * (never `exact`, so the request cannot fail because of the switch). Which
 * camera it opens (facingMode, deviceId) and any audio part are left alone.
 * A request without video is returned as it came.
 */
export function tuneWorldConstraints(
  constraints: MediaStreamConstraints | undefined,
  ask: WorldCameraAsk,
): MediaStreamConstraints | undefined {
  if (!constraints || constraints.video === undefined || constraints.video === false) return constraints;
  const was: MediaTrackConstraints = constraints.video === true ? {} : constraints.video;
  const video: MediaTrackConstraints = { ...was };
  if (ask.size !== null) {
    video.width = idealWithFloor(was.width, ask.size[0]);
    video.height = idealWithFloor(was.height, ask.size[1]);
  }
  if (ask.fps !== null) video.frameRate = { ideal: ask.fps };
  return { ...constraints, video };
}

/**
 * Canvas pixels per screen pixel for the run canvas: the screen's own ratio,
 * capped by `?wdpr=` (0.5 to 3) or, without it, by WORLD_DPR_DEFAULT.
 */
export function worldPixelRatio(search: string, devicePixelRatio: number): number {
  const screen = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  let cap = WORLD_DPR_DEFAULT;
  try {
    const raw = (new URLSearchParams(search).get(WORLD_DPR_PARAM) ?? '').trim();
    const n = raw === '' ? Number.NaN : Number(raw);
    if (Number.isFinite(n) && n >= 0.5 && n <= 3) cap = n;
  } catch {
    cap = WORLD_DPR_DEFAULT;
  }
  return Math.min(screen, cap);
}

/** The tester panel's own flag (lib/boothPerf PERF_URL_PARAM; a test pins the two together). */
export const WORLD_CAMERA_WATCH_PARAM = 'perf';

/**
 * Should the AR page look at the engine's camera request at all? Only for a
 * tester: a switch above, or the test panel (which shows what was asked).
 * Guests' pages never wrap getUserMedia.
 */
export function worldCameraWatched(search: string): boolean {
  if (worldCameraFrom(search) !== null) return true;
  try {
    const p = new URLSearchParams(search);
    return p.has(WORLD_CAMERA_WATCH_PARAM) && p.get(WORLD_CAMERA_WATCH_PARAM) !== '0';
  } catch {
    return false;
  }
}

/** What the AR page asked the camera for, for the tester panel (written by xr8World). */
export const worldCameraInfo: { engineAsked: string | null; sentAsked: string | null } = {
  engineAsked: null,
  sentAsked: null,
};

/** "960x720" / "min 640x480" / "exact 960x720 @60" from a video constraint, for the panel. */
export function describeVideoAsk(video: MediaStreamConstraints['video']): string {
  if (video === undefined || video === false) return 'no video';
  if (video === true) return 'any';
  const part = (v: unknown): [string, number | null] => {
    if (typeof v === 'number') return ['', v];
    if (v !== null && typeof v === 'object') {
      const r = v as Range;
      if (typeof r.exact === 'number') return ['exact ', r.exact];
      if (typeof r.ideal === 'number') return ['', r.ideal];
      if (typeof r.min === 'number') return ['min ', r.min];
    }
    return ['', null];
  };
  const [wk, w] = part(video.width);
  const [, h] = part(video.height);
  const [, f] = part(video.frameRate);
  const size = w !== null && h !== null ? `${wk}${w}x${h}` : 'any size';
  return f !== null ? `${size} @${f}` : size;
}
