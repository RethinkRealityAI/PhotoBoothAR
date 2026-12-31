/**
 * Camera tuning: what to ask the camera for (size, frame rate, exposure) and
 * how to read what it delivered. PURE, pinned by cameraTuning.test.ts. The
 * test page (/camera-perf, pages/dev/CameraPerf.tsx) and the booth's tester
 * overrides (`?cam=1280x720&camfps=60&camev=-1&camshutter=60&camiso=800`,
 * read in useCameraStream) both go through here, so a setting tried on the
 * test page means the same thing in the booth.
 *
 * Why Android gets slow and blurry in the dark (Dec 2026): Chrome on Android
 * (and Samsung Internet, which is Chromium) picks the camera's auto-exposure
 * frame-rate range with the LOWEST floor it can find for the asked rate
 * (media/capture/video/android/.../VideoCapture.java getClosestFramerateRange:
 * a floor above 8 fps is penalised 4x). So "30 fps" becomes a range like
 * [7, 30] or [15, 30], and in a dark room the camera stretches every exposure
 * to 1/15 s or longer: fewer frames, and each one smeared by any movement.
 * iPhone Safari keeps a fixed 30 fps range, which is why it looks better.
 * A web page cannot pick the range, but it can (where the browser exposes it)
 * cap the exposure itself (manual shutter + ISO) or ask auto-exposure to aim
 * darker (exposure compensation); this module builds those requests.
 */

export interface CameraTuning {
  /** Asked picture size, landscape (long x short), e.g. 1280 x 720. */
  size: { w: number; h: number } | null;
  /** Asked frame rate. */
  fps: number | null;
  /** Exposure compensation in stops (auto-exposure stays on). */
  ev: number | null;
  /** Manual shutter: 1/shutter s (auto-exposure off). */
  shutter: number | null;
  /** Manual ISO, used with `shutter`. */
  iso: number | null;
}

/** The whole sensor: 4:3, as tall in portrait as the usual 1080p picture and a third wider. */
export const WHOLE_SENSOR_SIZE = { w: 1920, h: 1440 } as const;

/**
 * What a platform booth asks the phone for. The photo is the 9:16 middle of the
 * picture and the viewport is wider than that, so the booth asks for a 4:3
 * camera: same height, so the same photo, plus real picture at both sides. Only
 * a wish (`ideal`): a phone without that size answers with 1080p as before. A
 * tester's own size wins, and a phone with little memory keeps 1080p.
 */
export function platformCameraTuning(tester: CameraTuning | null, memoryGb: number | undefined): CameraTuning | null {
  if (tester?.size) return tester;
  if (memoryGb !== undefined && memoryGb <= 2) return tester;
  return { ...(tester ?? EMPTY_TUNING), size: { ...WHOLE_SENSOR_SIZE } };
}

export const EMPTY_TUNING: CameraTuning = { size: null, fps: null, ev: null, shutter: null, iso: null };

/** What the booth asks for when nothing is tuned (lib/camera.ts first tier). */
export const BOOTH_DEFAULT_SIZE = { w: 1920, h: 1080 } as const;
export const BOOTH_DEFAULT_FPS = 30;
/** ISO used with a manual shutter when none is named (auto-exposure is off, so the camera picks none). */
export const MANUAL_DEFAULT_ISO = 800;

/** sessionStorage key that keeps a tester's override for the tab (it survives the booth's own redirects). */
export const CAMERA_TUNING_STORAGE_KEY = 'bw.camTune';

const num = (v: string | null, lo: number, hi: number): number | null => {
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

function parseSize(v: string | null): { w: number; h: number } | null {
  if (!v) return null;
  const named: Record<string, { w: number; h: number }> = {
    '480': { w: 640, h: 480 }, '480p': { w: 640, h: 480 },
    '720': { w: 1280, h: 720 }, '720p': { w: 1280, h: 720 },
    '1080': { w: 1920, h: 1080 }, '1080p': { w: 1920, h: 1080 },
    '1440': { w: 2560, h: 1440 }, '1440p': { w: 2560, h: 1440 },
    '2160': { w: 3840, h: 2160 }, '2160p': { w: 3840, h: 2160 }, '4k': { w: 3840, h: 2160 },
  };
  const key = v.trim().toLowerCase();
  if (named[key]) return named[key];
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(key);
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  if (Math.min(a, b) < 240 || Math.max(a, b) > 4096) return null;
  return { w: Math.max(a, b), h: Math.min(a, b) };
}

/** True when the tuning changes anything. */
export function isTuned(t: CameraTuning | null | undefined): t is CameraTuning {
  return !!t && (t.size !== null || t.fps !== null || t.ev !== null || t.shutter !== null || t.iso !== null);
}

/**
 * The override named in a query string. `clear` = `?camtune=off` (forget the
 * tab's remembered override). Unknown or out-of-range values are ignored, one
 * by one, never the whole override.
 */
export function parseCameraTuning(search: string): { tuning: CameraTuning | null; clear: boolean } {
  let q: URLSearchParams;
  try { q = new URLSearchParams(search); } catch { return { tuning: null, clear: false }; }
  if ((q.get('camtune') ?? '').toLowerCase() === 'off') return { tuning: null, clear: true };
  const t: CameraTuning = {
    size: parseSize(q.get('cam')),
    fps: num(q.get('camfps'), 5, 120),
    ev: num(q.get('camev'), -4, 4),
    shutter: num(q.get('camshutter'), 15, 4000),
    iso: num(q.get('camiso'), 25, 12800),
  };
  return { tuning: isTuned(t) ? t : null, clear: false };
}

/** The query string for a tuning (no leading '?'); '' when nothing is tuned. */
export function tuningQuery(t: CameraTuning | null): string {
  if (!isTuned(t)) return '';
  const q = new URLSearchParams();
  if (t.size) q.set('cam', `${t.size.w}x${t.size.h}`);
  if (t.fps !== null) q.set('camfps', String(t.fps));
  if (t.ev !== null) q.set('camev', String(t.ev));
  if (t.shutter !== null) q.set('camshutter', String(t.shutter));
  if (t.iso !== null) q.set('camiso', String(t.iso));
  return q.toString();
}

/** The slice of Storage this module touches. */
export interface TuningStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** URL override first (remembered for the tab), else the tab's remembered one, else none. Never throws. */
export function resolveCameraTuning(search: string, storage: TuningStorage | null): CameraTuning | null {
  const { tuning, clear } = parseCameraTuning(search);
  try {
    if (clear) { storage?.removeItem(CAMERA_TUNING_STORAGE_KEY); return null; }
    if (tuning) { storage?.setItem(CAMERA_TUNING_STORAGE_KEY, tuningQuery(tuning)); return tuning; }
    const kept = storage?.getItem(CAMERA_TUNING_STORAGE_KEY) ?? null;
    return kept ? parseCameraTuning(kept).tuning : null;
  } catch {
    return tuning;
  }
}

/** The picture request for a tuning: size and frame rate as `ideal`, so a phone that cannot never fails. */
export function tuningVideoTier(t: CameraTuning): MediaTrackConstraints {
  const size = t.size ?? BOOTH_DEFAULT_SIZE;
  return { width: { ideal: size.w }, height: { ideal: size.h }, frameRate: { ideal: t.fps ?? BOOTH_DEFAULT_FPS } };
}

/** The exposure controls a camera track reports (Chrome on Android; mostly absent on iPhone). */
export interface ExposureCaps {
  exposureMode?: string[];
  exposureCompensation?: { min?: number; max?: number; step?: number };
  exposureTime?: { min?: number; max?: number };
  iso?: { min?: number; max?: number };
}

const clamp = (v: number, lo: number | undefined, hi: number | undefined) =>
  Math.min(hi ?? Number.POSITIVE_INFINITY, Math.max(lo ?? Number.NEGATIVE_INFINITY, v));

/**
 * The exposure part of a tuning as one `advanced` constraint set for
 * track.applyConstraints, clamped to what the camera reports, or why it cannot
 * be applied. exposureTime is in 100-microsecond units (W3C Image Capture).
 */
export function exposureConstraint(
  t: CameraTuning,
  caps: ExposureCaps | null,
): { set: Record<string, unknown> | null; note: string | null } {
  if (t.shutter === null && t.ev === null && t.iso === null) return { set: null, note: null };
  const modes = caps?.exposureMode ?? [];
  if (t.shutter !== null || t.iso !== null) {
    if (!modes.includes('manual') || !caps?.exposureTime) {
      return { set: null, note: 'this camera does not offer a manual shutter here' };
    }
    const set: Record<string, unknown> = { exposureMode: 'manual' };
    const shutter = t.shutter ?? BOOTH_DEFAULT_FPS;
    set.exposureTime = Math.round(clamp(10_000 / shutter, caps.exposureTime.min, caps.exposureTime.max) * 10) / 10;
    if (caps.iso) set.iso = Math.round(clamp(t.iso ?? MANUAL_DEFAULT_ISO, caps.iso.min, caps.iso.max));
    return { set, note: null };
  }
  const ec = caps?.exposureCompensation;
  if (!ec || ec.min === undefined || ec.max === undefined) {
    return { set: null, note: 'this camera does not offer exposure compensation here' };
  }
  const step = ec.step && ec.step > 0 ? ec.step : 1 / 3;
  const ev = Math.round(clamp(t.ev ?? 0, ec.min, ec.max) / step) * step;
  const set: Record<string, unknown> = { exposureCompensation: Math.round(ev * 1000) / 1000 };
  if (modes.includes('continuous')) set.exposureMode = 'continuous';
  return { set, note: null };
}

/** "1280×720 @60 · 1/60 s ISO 800" for the readout; 'booth default' when untuned. */
export function describeTuning(t: CameraTuning | null): string {
  if (!isTuned(t)) return 'booth default';
  const parts: string[] = [];
  const size = t.size ?? BOOTH_DEFAULT_SIZE;
  parts.push(`${size.w}×${size.h} @${t.fps ?? BOOTH_DEFAULT_FPS}`);
  if (t.shutter !== null) parts.push(`1/${t.shutter} s ISO ${t.iso ?? MANUAL_DEFAULT_ISO}`);
  else if (t.iso !== null) parts.push(`ISO ${t.iso}`);
  if (t.ev !== null && t.shutter === null && t.iso === null) parts.push(`EV ${t.ev > 0 ? '+' : ''}${t.ev}`);
  return parts.join(' · ');
}

/* ------------------------------ presets ------------------------------ */

export interface TuningPreset {
  id: string;
  label: string;
  tuning: CameraTuning;
}

const p = (id: string, label: string, t: Partial<CameraTuning>): TuningPreset =>
  ({ id, label, tuning: { ...EMPTY_TUNING, ...t } });

/** The first entry is what the booth asks for today; each other one changes one or two things. */
export const TUNING_PRESETS: readonly TuningPreset[] = [
  p('booth', 'Booth today (1080p, 30 fps, auto exposure)', {}),
  p('720p30', '720p, 30 fps', { size: { w: 1280, h: 720 } }),
  p('720p60', '720p, 60 fps', { size: { w: 1280, h: 720 }, fps: 60 }),
  p('1080p60', '1080p, 60 fps', { fps: 60 }),
  p('1440p30', '1440p, 30 fps', { size: { w: 2560, h: 1440 } }),
  p('2160p30', '4K, 30 fps', { size: { w: 3840, h: 2160 } }),
  p('ev-1', '1080p, 30 fps, exposure -1', { ev: -1 }),
  p('ev-2', '1080p, 30 fps, exposure -2', { ev: -2 }),
  p('s60', '1080p, shutter 1/60 s, ISO 800', { shutter: 60, iso: 800 }),
  p('s60hi', '1080p, shutter 1/60 s, ISO 1600', { shutter: 60, iso: 1600 }),
  p('s120', '1080p, shutter 1/120 s, ISO 1600', { shutter: 120, iso: 1600 }),
];

/* ----------------------------- measuring ----------------------------- */

export interface FrameStats {
  /** Frames per second over the window. */
  fps: number;
  /** Median and 95th-percentile gap between frames, ms. */
  p50: number;
  p95: number;
  /** Longest gap, ms. */
  max: number;
  /** Gaps longer than twice the median (and over 50 ms): a visible stutter. */
  janks: number;
  /** Share of time spent inside those long gaps, 0..1. */
  stutterShare: number;
}

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i];
}

/** Stats over frame timestamps (ms, ascending). Null with fewer than 3 frames. */
export function frameStats(times: readonly number[]): FrameStats | null {
  if (times.length < 3) return null;
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  const sorted = [...gaps].sort((a, b) => a - b);
  const p50 = percentile(sorted, 0.5);
  const span = times[times.length - 1] - times[0];
  const limit = Math.max(50, 2 * p50);
  const long = gaps.filter((g) => g > limit);
  return {
    fps: span > 0 ? (gaps.length * 1000) / span : 0,
    p50,
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1],
    janks: long.length,
    stutterShare: span > 0 ? long.reduce((a, g) => a + g, 0) / span : 0,
  };
}

/** Keeps the last `windowMs` of frame timestamps. */
export class FrameWindow {
  private t: number[] = [];
  constructor(private readonly windowMs = 3000) {}
  push(at: number): void {
    this.t.push(at);
    const from = at - this.windowMs;
    let drop = 0;
    while (drop < this.t.length && this.t[drop] < from) drop++;
    if (drop > 0) this.t.splice(0, drop);
  }
  stats(): FrameStats | null { return frameStats(this.t); }
  clear(): void { this.t = []; }
}

/**
 * Brightness (0..255) and sharpness of a small RGBA picture (getImageData).
 * Sharpness = variance of the 4-neighbour Laplacian over the luma: edges give
 * big values, a smeared or out-of-focus picture small ones. Only comparable
 * between readings of the same scene at the same sample size.
 */
export function pictureQuality(rgba: ArrayLike<number>, w: number, h: number): { brightness: number; sharpness: number } {
  const n = w * h;
  if (n === 0 || rgba.length < n * 4) return { brightness: 0, sharpness: 0 };
  const y = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    y[i] = v;
    sum += v;
  }
  let lsum = 0, lsq = 0, count = 0;
  for (let r = 1; r < h - 1; r++) {
    for (let c = 1; c < w - 1; c++) {
      const i = r * w + c;
      const lap = y[i - 1] + y[i + 1] + y[i - w] + y[i + w] - 4 * y[i];
      lsum += lap;
      lsq += lap * lap;
      count++;
    }
  }
  const mean = count > 0 ? lsum / count : 0;
  return { brightness: sum / n, sharpness: count > 0 ? lsq / count - mean * mean : 0 };
}

export interface LowLightInput {
  /** Frame rate asked for. */
  asked: number;
  /** Frames the camera actually delivered per second. */
  delivered: number;
  /** Mean picture brightness 0..255, when known. */
  brightness: number | null;
  /** Frames the page itself drew per second, when known. */
  drawn?: number | null;
  /** Exposure time the camera reports, ms, when it does. */
  exposureMs?: number | null;
}

/**
 * What limits this reading, in one plain sentence: the camera (it slowed to
 * gather light, so frames are also smeared) or the page (the camera delivers,
 * the page cannot keep up), or neither.
 */
export function readLimit(r: LowLightInput): string {
  const camShort = r.delivered < r.asked * 0.8;
  if (camShort) {
    // A reported exposure shorter than the frame time it was asked for rules
    // the dark out (the camera is not waiting for light); otherwise a dark
    // picture or an exposure as long as a frame says it is.
    const frameMs = 1000 / r.asked;
    const exposureLong = r.exposureMs != null && r.exposureMs > 0 ? r.exposureMs >= frameMs * 0.8 : null;
    const dark = exposureLong ?? (r.brightness !== null && r.brightness < 90);
    return dark
      ? `The camera slowed to ${Math.round(r.delivered)} fps of ${r.asked}: it is holding each exposure longer to gather light in the dark, which also smears anything that moves. A shorter shutter or exposure -1 trades brightness for speed and sharpness.`
      : `The camera delivers ${Math.round(r.delivered)} fps of ${r.asked} asked. This size or rate is more than it gives a browser.`;
  }
  if (r.drawn != null && r.drawn < Math.min(r.delivered, r.asked) * 0.8) {
    return `The camera keeps up (${Math.round(r.delivered)} fps) but the page only draws ${Math.round(r.drawn)}: the phone's processor is the limit at this size.`;
  }
  return `Smooth: the camera delivers ${Math.round(r.delivered)} fps and the page keeps up.`;
}

/* ------------------------- capture tests (lab) ------------------------- */

export interface ClipTestResult {
  /** Container/codec the browser recorded, e.g. "video/mp4;codecs=avc1". */
  mime: string;
  /** Frames per second the page drew into the recorded canvas. */
  drawnFps: number;
  /** Frames per second actually in the file (null when it could not be read). */
  recordedFps: number | null;
  /** Camera frames per second just before, and while, recording. */
  cameraBefore: number | null;
  cameraDuring: number | null;
  /** Worst main-thread hold-up while recording, ms. */
  lagMs: number;
  /** File bitrate, bits per second. */
  bitrate: number;
}

/** What a recording test says, in one plain sentence. */
export function readClipTest(r: ClipTestResult): string {
  if (r.recordedFps !== null && r.drawnFps > 0 && r.recordedFps < r.drawnFps * 0.85) {
    return `The clip holds ${Math.round(r.recordedFps)} fps of the ${Math.round(r.drawnFps)} drawn: the encoder is dropping frames at this size.`;
  }
  if (r.cameraBefore !== null && r.cameraDuring !== null && r.cameraDuring < r.cameraBefore * 0.85) {
    return `Recording slows the camera from ${Math.round(r.cameraBefore)} to ${Math.round(r.cameraDuring)} fps: the phone is short of power while it encodes.`;
  }
  if (r.lagMs > 100) return `Recording keeps its frame rate but the page stalled for ${Math.round(r.lagMs)} ms at one point (a visible hitch).`;
  return `Recording is clean: ${r.recordedFps !== null ? Math.round(r.recordedFps) : Math.round(r.drawnFps)} fps in the file, no slowdown.`;
}

export interface StillTestResult {
  /** The still photo's pixel size. */
  width: number;
  height: number;
  /** The live video frame's pixel size. */
  videoWidth: number;
  videoHeight: number;
  /** How long the camera took to hand the still over, ms. */
  tookMs: number;
  /** Longest gap between live camera frames while it did, ms. */
  previewGapMs: number;
  /** Sharpness of the still and of the video frame, both at the same sample size. */
  stillSharpness: number;
  videoSharpness: number;
}

/** What a still-photo test says, in one plain sentence. */
export function readStillTest(r: StillTestResult): string {
  const more = (r.width * r.height) / Math.max(1, r.videoWidth * r.videoHeight);
  const size = more >= 1.5 ? `${more.toFixed(1)}x the pixels of a video frame` : 'no more pixels than a video frame';
  const sharp = r.videoSharpness > 0 ? r.stillSharpness / r.videoSharpness : 1;
  const sharpness = sharp >= 1.25 ? `${sharp.toFixed(1)}x sharper` : sharp <= 0.8 ? 'softer' : 'about as sharp';
  const cost = r.previewGapMs >= 300
    ? `but the live picture froze ${Math.round(r.previewGapMs)} ms`
    : 'and the live picture kept moving';
  return `A real still is ${size} and ${sharpness}; it took ${Math.round(r.tookMs)} ms ${cost}.`;
}
