/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The AR page's camera size and picture size, and their tester switches. PURE.
 *
 * Why (read from @8thwall/engine-binary 1.0.0 dist/xr.js, and confirmed with a
 * Samsung Internet user agent on a deploy preview, Dec 13 2026): the engine
 * opens the back camera itself and picks the size from its own list. On
 * Samsung Internet that list is `{width:{min:640}, height:{min:480}}`, which
 * the browser answers with 640x480; on Chrome for Android it is exactly
 * 960x720; on iPhone at least 960x720. The booth then stretches that picture
 * over the whole stage, so a standing Frame (drawn sharp) sits in front of a
 * soft room.
 *
 * THE DEFAULT (owner, Dec 13 2026, after his Fold held 30 pictures a second at
 * both sizes: "if a phone can handle the higher quality, it should default to
 * that"): the booth asks for WORLD_CAM_HIGH (1280x960: in portrait that is
 * 960x1280, one camera pixel per preview pixel, so a bigger camera would show
 * nothing more). It is written into the engine's request as `ideal`, so the
 * request cannot fail because of it, and a request that already asks this wide
 * (the engine's list for Pixels) is left alone. A weak phone gets
 * WORLD_CAM_LOW instead: one with 2 GB of memory or less, or one whose last AR
 * visit drew fewer than WORLD_CAM_SLOW_FPS pictures a second at the big size
 * (worldCameraLearn, remembered for WORLD_CAM_MEMO_DAYS).
 *
 *   ?wcam=960x720     the camera size to ask for (4:3, like the engine's own)
 *   ?wcam=engine      the engine's own request, untouched (how it was before)
 *   ?wcamfps=60       the camera rate to ask for
 *   ?wdpr=1|1.5|2     how many canvas pixels per screen pixel (default: up to 2)
 */

export const WORLD_CAM_PARAM = 'wcam';
/** `?wcam=engine`: leave the engine's own camera request alone. */
export const WORLD_CAM_ENGINE = 'engine';
/** What the AR page asks for by default: [width, height] as the engine writes them (landscape). */
export const WORLD_CAM_HIGH: readonly [number, number] = [1280, 960];
/** What a weak phone is asked for (the engine's own choice on Chrome for Android). */
export const WORLD_CAM_LOW: readonly [number, number] = [960, 720];
/** A phone with this much memory or less (navigator.deviceMemory, GB) starts at WORLD_CAM_LOW. */
export const WORLD_CAM_LOW_MEMORY_GB = 2;
/** Fewer new pictures a second than this at WORLD_CAM_HIGH = the phone cannot hold it. */
export const WORLD_CAM_SLOW_FPS = 20;
/** The smaller camera must be at least this much faster, or the big one comes back. */
export const WORLD_CAM_GAIN = 1.25;
export const WORLD_CAM_MEMO_KEY = 'bw.wcamMemo';
export const WORLD_CAM_MEMO_DAYS = 7;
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

/** The width a constraint asks for (exact, else ideal, else min), or null. */
function askedWidth(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (v === null || typeof v !== 'object') return null;
  const r = v as Range;
  return r.exact ?? r.ideal ?? r.min ?? null;
}

/**
 * The engine's getUserMedia request with our size / rate written in as `ideal`
 * (never `exact`, so the request cannot fail because of it). Which camera it
 * opens (facingMode, deviceId) and any audio part are left alone. A request
 * without video is returned as it came. `raiseOnly` (the default plan): a
 * request that already asks at least this wide keeps its own size.
 */
export function tuneWorldConstraints(
  constraints: MediaStreamConstraints | undefined,
  ask: WorldCameraAsk,
  raiseOnly = false,
): MediaStreamConstraints | undefined {
  if (!constraints || constraints.video === undefined || constraints.video === false) return constraints;
  const was: MediaTrackConstraints = constraints.video === true ? {} : constraints.video;
  const video: MediaTrackConstraints = { ...was };
  const wide = askedWidth(was.width);
  const bigEnough = raiseOnly && ask.size !== null && wide !== null && wide >= ask.size[0];
  if (bigEnough && ask.fps === null) return constraints;
  if (ask.size !== null && !bigEnough) {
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

/* ------------------------------------------------------------------ */
/* The default, and what a slow visit teaches                          */
/* ------------------------------------------------------------------ */

export type WorldCamTier = 'high' | 'low';

/** What one AR visit learned about this phone (localStorage WORLD_CAM_MEMO_KEY). */
export interface WorldCamMemo {
  /** The size to use next time. 'high' = the smaller camera was tried and did not help. */
  tier: WorldCamTier;
  /** New pictures a second at WORLD_CAM_HIGH when it was found slow. */
  fps: number;
  /** Date.now() when written. */
  at: number;
}

/** A stored memo, or null when there is none, it is malformed, or it is older than WORLD_CAM_MEMO_DAYS. */
export function parseWorldCamMemo(raw: string | null | undefined, now: number): WorldCamMemo | null {
  if (typeof raw !== 'string' || raw === '') return null;
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (o === null || typeof o !== 'object') return null;
  const m = o as Partial<WorldCamMemo>;
  if (m.tier !== 'high' && m.tier !== 'low') return null;
  if (typeof m.fps !== 'number' || !Number.isFinite(m.fps) || m.fps <= 0) return null;
  if (typeof m.at !== 'number' || !Number.isFinite(m.at)) return null;
  const age = now - m.at;
  if (age < 0 || age > WORLD_CAM_MEMO_DAYS * 86_400_000) return null;
  return { tier: m.tier, fps: m.fps, at: m.at };
}

export interface WorldCameraPlan {
  /** What to write into the engine's request; null = leave it alone. */
  ask: WorldCameraAsk | null;
  /** 'tester' = a size from the URL; 'engine' = `?wcam=engine`. */
  tier: WorldCamTier | 'tester' | 'engine';
  /** Leave alone a request that already asks at least this wide. */
  raiseOnly: boolean;
  /** Measure this visit and remember a phone that cannot hold the size. */
  learn: boolean;
}

/**
 * The camera request for this AR visit. A tester's `?wcam=` wins; otherwise
 * WORLD_CAM_HIGH, or WORLD_CAM_LOW on a low-memory phone or one remembered as
 * slow. `memoryGb` is navigator.deviceMemory (absent on iPhone: treated as
 * enough).
 */
export function worldCameraPlan(
  search: string,
  device: { memoryGb?: number | null; memo?: WorldCamMemo | null } = {},
): WorldCameraPlan {
  const tester = worldCameraFrom(search);
  if (tester !== null && tester.size !== null) return { ask: tester, tier: 'tester', raiseOnly: false, learn: false };
  let engineOnly = false;
  try {
    engineOnly = (new URLSearchParams(search).get(WORLD_CAM_PARAM) ?? '').trim().toLowerCase() === WORLD_CAM_ENGINE;
  } catch {
    engineOnly = false;
  }
  if (engineOnly) return { ask: tester, tier: 'engine', raiseOnly: false, learn: false };
  const fps = tester !== null ? tester.fps : null;
  const mem = device.memoryGb;
  if (typeof mem === 'number' && Number.isFinite(mem) && mem > 0 && mem <= WORLD_CAM_LOW_MEMORY_GB) {
    return { ask: { size: [WORLD_CAM_LOW[0], WORLD_CAM_LOW[1]], fps }, tier: 'low', raiseOnly: true, learn: false };
  }
  const tier: WorldCamTier = device.memo?.tier === 'low' ? 'low' : 'high';
  const size = tier === 'low' ? WORLD_CAM_LOW : WORLD_CAM_HIGH;
  // A tester's rate changes the load, so that visit teaches nothing.
  return { ask: { size: [size[0], size[1]], fps }, tier, raiseOnly: true, learn: fps === null };
}

/**
 * What a measured visit changes, or null for nothing. `pictureFps` = new
 * pictures a second on the stage while the page was in view.
 *  - big camera, slow, and the small one not yet tried: use the small one.
 *  - small camera (because of that), and it is not WORLD_CAM_GAIN faster than
 *    the big one was: the camera size was not the cause, so the big one comes
 *    back and stays (a sharp slow picture beats a soft slow one).
 */
export function worldCameraLearn(
  tier: WorldCamTier,
  pictureFps: number,
  memo: WorldCamMemo | null,
  now: number,
): WorldCamMemo | null {
  if (!Number.isFinite(pictureFps) || pictureFps <= 0) return null;
  if (tier === 'high') {
    if (memo !== null) return null;
    return pictureFps < WORLD_CAM_SLOW_FPS ? { tier: 'low', fps: pictureFps, at: now } : null;
  }
  if (memo === null || memo.tier !== 'low') return null;
  return pictureFps < memo.fps * WORLD_CAM_GAIN ? { tier: 'high', fps: memo.fps, at: now } : null;
}

/* ------------------------------------------------------------------ */
/* A camera the phone is still holding                                */
/* ------------------------------------------------------------------ */

/** Waits before asking again for a busy camera, for one AR start (2.5 s in all). */
export const WORLD_CAM_BUSY_WAITS_MS: readonly number[] = [300, 700, 1500];

function refusalName(e: unknown): string {
  const name = (e as { name?: unknown } | null | undefined)?.name;
  return typeof name === 'string' && name !== '' ? name : 'unknown';
}

/** Another page, tab or app still has the camera: asking again shortly can work. */
export function isCameraBusy(name: string): boolean {
  return name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError';
}

/**
 * Open the camera for the engine: `sent` (its request with our size written
 * in) first, then `own` (its request untouched) if ours is refused. A busy
 * camera is asked again after a short wait first: the booth page or tab that
 * just had it can take a moment to let go, and one refusal used to cost the
 * guest floor tracking and every sky effect for the visit. A refusal by the
 * person is final (asking again could prompt twice). `waits` is used up as it
 * goes, so several requests of one start share it. The first `open` call is
 * synchronous, still inside the tap.
 */
export async function openWorldCamera<R, S>(
  sent: R,
  own: R,
  opts: {
    open: (request: R) => Promise<S>;
    /** What is left of WORLD_CAM_BUSY_WAITS_MS for this start; consumed. */
    waits: number[];
    wait: (ms: number) => Promise<void>;
    /** The start was given up while we waited: nobody wants a camera any more. */
    isOver: () => boolean;
    /** Let go of a camera that opened after that. */
    discard: (stream: S) => void;
    onRefused?: (name: string) => void;
    onOwn?: () => void;
  },
): Promise<S> {
  let request = sent;
  for (;;) {
    let refused: unknown;
    try {
      const stream = await opts.open(request);
      if (!opts.isOver()) return stream;
      opts.discard(stream);
      throw new Error('the AR start was given up');
    } catch (e) {
      if (opts.isOver()) throw e;
      refused = e;
    }
    const name = refusalName(refused);
    opts.onRefused?.(name);
    if (name === 'NotAllowedError' || name === 'SecurityError') throw refused;
    const ms = isCameraBusy(name) ? opts.waits.shift() : undefined;
    if (ms !== undefined) {
      await opts.wait(ms);
      if (opts.isOver()) throw refused;
    } else if (request !== own) {
      request = own;
      opts.onOwn?.();
    } else {
      throw refused;
    }
  }
}

/** What the AR page asked the camera for, for the tester panel and telemetry (written by xr8World). */
export const worldCameraInfo: {
  engineAsked: string | null;
  sentAsked: string | null;
  tier: WorldCameraPlan['tier'] | null;
  /** Our request was refused and the engine's own went through instead. */
  fellBack: boolean;
  /** The browser's name for every refusal of this start, in order. */
  refusals: string[];
} = {
  engineAsked: null,
  sentAsked: null,
  tier: null,
  fellBack: false,
  refusals: [],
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
