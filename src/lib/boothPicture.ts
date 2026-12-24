/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The booth picture's brightness and zoom. PURE, pinned by boothPicture.test.ts;
 * the browser half is components/booth/useBoothPicture.ts.
 *
 * WHY the automatic part (Dec 22 2026): a phone's auto exposure sets the
 * picture for the face in the middle of it. With a darker face or a hat's
 * shade in front of a bright building it opens up until the sky and the walls
 * are pure white ("super exposed"). Measured on two clips from one phone:
 * 4 to 12% of the picture blown out while the face was centred, 0.2% when it
 * moved lower. White that has clipped holds no detail, so it can only be
 * prevented in the camera, with exposure compensation, not repaired after.
 *
 * Round 2 (Dec 24 2026): in beach sun one stop was not enough (24 to 27% of a
 * selfie pure white with the booth at its -1 limit). Now it works the way
 * phone cameras' HDR does: expose for the sky, as far as two stops down, and
 * give the light back to the faces and shadows only, while drawing
 * (`liftFor`, drawn by components/booth/backlight.ts).
 */

/* ── Reading the picture ────────────────────────────────────────────────── */

export const SAMPLE_W = 18;
export const SAMPLE_H = 32;

/** A luma (0..255) from here up is blown out: no detail left. */
export const BLOWN_LUMA = 245;
/** Blown-out share of the picture that asks for less exposure. */
export const BLOWN_SHARE = 0.025;
/**
 * The camera never takes the guest darker than this mean luma. The drawn lift
 * brings 58 back to about 85, so it is not what the guest sees.
 */
export const SUBJECT_FLOOR = 58;
/** The most the booth takes off by itself, in stops. */
export const AUTO_EV_MIN = -2;
/** One automatic step, in stops: small enough not to be seen as a jump. */
export const AUTO_EV_STEP = 0.2;

export interface PictureReading {
  /** luma of each sampled pixel, 0..255. */
  luma: Uint8Array;
  /** Mean luma of the guest: the tracked face, else the middle of the picture. */
  subject: number;
}

/** A part of the sampled picture, 0..1 from its top left. */
export interface PictureBox { x0: number; y0: number; x1: number; y1: number }
const MIDDLE: PictureBox = { x0: 4 / SAMPLE_W, y0: 10 / SAMPLE_H, x1: 1 - 4 / SAMPLE_W, y1: 23 / SAMPLE_H };

/**
 * Where a tracked face is in the 9:16 picture, from points in the whole camera
 * frame (0..1): the frame is cropped to cover the picture. Null when the face
 * is out of the picture or too small to be measured.
 */
export function faceBox(points: ReadonlyArray<{ x: number; y: number }>, frameW: number, frameH: number): PictureBox | null {
  const wide = (frameW / frameH) / (SAMPLE_W / SAMPLE_H);
  const cropX = Math.max(1, wide), cropY = Math.max(1, 1 / wide);
  const xs = points.map((p) => (p.x - 0.5) * cropX + 0.5), ys = points.map((p) => (p.y - 0.5) * cropY + 0.5);
  const box = {
    x0: Math.max(0, Math.min(...xs)), y0: Math.max(0, Math.min(...ys)),
    x1: Math.min(1, Math.max(...xs)), y1: Math.min(1, Math.max(...ys)),
  };
  return (box.x1 - box.x0) * SAMPLE_W >= 2 && (box.y1 - box.y0) * SAMPLE_H >= 2 ? box : null;
}

/** Reads a SAMPLE_W x SAMPLE_H RGBA copy of the 9:16 picture; null when it is not that size. */
export function readPicture(rgba: ArrayLike<number>, face: PictureBox | null = null): PictureReading | null {
  const n = SAMPLE_W * SAMPLE_H;
  if (rgba.length !== n * 4) return null;
  const luma = new Uint8Array(n);
  const { x0, y0, x1, y1 } = face ?? MIDDLE;
  let sum = 0, count = 0;
  for (let i = 0; i < n; i++) {
    const l = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    luma[i] = Math.round(l);
    const x = (i % SAMPLE_W + 0.5) / SAMPLE_W, y = (Math.floor(i / SAMPLE_W) + 0.5) / SAMPLE_H;
    if (x >= x0 && x < x1 && y >= y0 && y < y1) { sum += l; count++; }
  }
  return { luma, subject: sum / count };
}

export function shareAbove(r: PictureReading, level: number): number {
  let n = 0;
  for (const l of r.luma) if (l >= level) n++;
  return n / r.luma.length;
}

/** What a display value becomes when the exposure changes by `ev` stops (2.2 gamma). */
const exposed = (luma: number, ev: number) => luma * 2 ** (ev / 2.2);

/** The more of the picture is white, the bigger the step down: a white sky is gone in about a second. */
function stepsDown(blownShare: number): number {
  return blownShare >= 0.2 ? 3 : blownShare >= 0.1 ? 2 : 1;
}

/**
 * The next automatic exposure, given the picture taken at `ev`. Down while the
 * picture is blown out and the guest stays light enough; back up one step
 * only when the picture says one step more would NOT blow it out again, so it
 * settles instead of pulsing between two levels.
 */
export function nextAutoEv(ev: number, r: PictureReading, step = AUTO_EV_STEP): number {
  const share = shareAbove(r, BLOWN_LUMA);
  if (share >= BLOWN_SHARE) {
    for (let n = stepsDown(share); n > 0; n--) {
      if (exposed(r.subject, -step * n) >= SUBJECT_FLOOR) return Math.max(AUTO_EV_MIN, round(ev - step * n));
    }
  }
  if (ev >= 0) return 0;
  const tooDark = exposed(r.subject, step) < SUBJECT_FLOOR;
  const wouldBlow = shareAbove(r, exposed(BLOWN_LUMA, -step) - 4) >= BLOWN_SHARE;
  if (tooDark || !wouldBlow) return Math.min(0, round(ev + step));
  return ev;
}

const ramp = (v: number, from: number, to: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));

/**
 * How strongly faces and shadows are lifted while drawing, 0..1: all the light
 * the booth took off at `ev` goes back to them (never to the sky), and a guest
 * who is dark against a bright background gets some on any phone, iPhones
 * included. A dark room has no bright background, so it is left alone.
 */
export function liftFor(ev: number, r: PictureReading): number {
  const taken = ramp(-ev, 0, 1.2);
  const backlit = 0.7 * ramp(r.subject, 100, 55) * ramp(shareAbove(r, 200), 0.08, 0.25);
  return round(Math.max(taken, backlit));
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/* ── The guest's brightness ─────────────────────────────────────────────── */

/** The slider, in stops. 0 = Auto: the booth protects bright backgrounds itself. */
export const BRIGHTNESS_MAX = 2;

/** `ev` as the camera can take it: inside its range, on its steps. */
export function snapEv(ev: number, range: { min: number; max: number; step: number }): number {
  const snapped = Math.round(ev / range.step) * range.step;
  return round(Math.min(range.max, Math.max(range.min, snapped)));
}

/**
 * Brightness for a camera without exposure control (iPhone), done on the
 * picture: how strongly it is blended with itself, -1 (darker, 'multiply') to
 * 1 (lighter, 'screen'). Black stays black and white stays white.
 */
export function toneFor(ev: number): number {
  const t = Math.min(1, Math.max(-1, ev * 0.45));
  return t === 0 ? 0 : round(t);
}

export function brightnessLabel(ev: number): string {
  if (ev === 0) return 'Auto';
  return `${ev > 0 ? '+' : '−'}${Math.abs(ev).toFixed(1)}`;
}

/* ── Zoom ───────────────────────────────────────────────────────────────── */

export interface ZoomRange { min: number; max: number }
/** Zoom done on the picture itself, where the camera offers none: past this it turns soft. */
export const PICTURE_ZOOM: ZoomRange = { min: 1, max: 3 };
export const CAMERA_ZOOM_MAX = 5;

/** The guest's range, in "x", from the camera's own units. */
export function zoomRange(native: { min: number; max: number; oneX: number } | null): ZoomRange {
  if (native === null) return PICTURE_ZOOM;
  return {
    min: Math.min(1, native.min / native.oneX),
    max: Math.min(CAMERA_ZOOM_MAX, native.max / native.oneX),
  };
}

/** A camera whose own zoom hardly moves is zoomed on the picture instead. */
export function cameraZoomUseful(native: { max: number; oneX: number } | null): boolean {
  return native !== null && native.max / native.oneX >= 2;
}

export function clampZoom(z: number, r: ZoomRange): number {
  if (!Number.isFinite(z)) return 1;
  const c = Math.min(r.max, Math.max(r.min, z));
  return Math.abs(c - 1) < 0.04 ? 1 : Math.round(c * 100) / 100; // settles on exactly 1x
}

/** The zoom button's stops. Wider than 1x has a button of its own (wideStop). */
export function zoomStops(r: ZoomRange): number[] {
  return [1, 2, 3].filter((z) => z <= r.max);
}

/** What the picture counts as on a separate ultra-wide lens at that lens's own 1x. */
export const WIDE_LENS_ZOOM = 0.5;

/** The wide button's zoom: the camera's own widest, else the ultra-wide lens, else none. */
export function wideStop(r: ZoomRange, hasLens: boolean): number | null {
  if (r.min <= 0.9) return Math.round(r.min * 100) / 100;
  return hasLens ? WIDE_LENS_ZOOM : null;
}

/** The guest's range while the ultra-wide lens is open: its own 1x is 0.5x. */
export function wideLensRange(r: ZoomRange): ZoomRange {
  return { min: WIDE_LENS_ZOOM, max: Math.min(CAMERA_ZOOM_MAX, r.max * WIDE_LENS_ZOOM) };
}

/**
 * Which lens a finished pinch asks for. `raw` is the zoom the fingers spelled
 * out, before it was held inside the open lens's range.
 */
export function lensAfterPinch(raw: number, onWide: boolean): 'wide' | 'main' {
  return onWide ? (raw >= 1 ? 'main' : 'wide') : (raw <= 0.8 ? 'wide' : 'main');
}

/** One tap on the button: the next stop up, then round to the first. */
export function nextZoomStop(z: number, r: ZoomRange): number {
  const stops = zoomStops(r);
  return stops.find((s) => s > z + 0.05) ?? stops[0];
}

/** "1×", "2×", "1.7×", ".5×", as phone cameras write it. */
export function zoomLabel(z: number): string {
  return `${Number(z.toFixed(1))}×`.replace(/^0\./, '.');
}

/** The zoom while two fingers are `distance` apart, having started at `from` apart. */
export function pinchZoom(startZoom: number, from: number, distance: number, r: ZoomRange): number {
  if (!(from > 0) || !(distance > 0)) return clampZoom(startZoom, r);
  return clampZoom(startZoom * (distance / from), r);
}
