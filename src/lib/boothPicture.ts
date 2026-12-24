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
 */

/* ── Reading the picture ────────────────────────────────────────────────── */

export const SAMPLE_W = 18;
export const SAMPLE_H = 32;

/** A luma (0..255) from here up is blown out: no detail left. */
export const BLOWN_LUMA = 245;
/** Blown-out share of the picture that asks for less exposure. */
export const BLOWN_SHARE = 0.035;
/** The guest (the middle of the picture) is never taken darker than this mean luma. */
export const SUBJECT_FLOOR = 80;
/** The most the booth takes off by itself, in stops. */
export const AUTO_EV_MIN = -1;
/** One automatic step, in stops: small enough not to be seen as a jump. */
export const AUTO_EV_STEP = 0.2;

export interface PictureReading {
  /** luma of each sampled pixel, 0..255. */
  luma: Uint8Array;
  /** Mean luma of the middle of the picture, where the guest is. */
  subject: number;
}

/** Reads a SAMPLE_W x SAMPLE_H RGBA copy of the 9:16 picture; null when it is not that size. */
export function readPicture(rgba: ArrayLike<number>): PictureReading | null {
  const n = SAMPLE_W * SAMPLE_H;
  if (rgba.length !== n * 4) return null;
  const luma = new Uint8Array(n);
  let sum = 0, count = 0;
  for (let i = 0; i < n; i++) {
    const l = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    luma[i] = Math.round(l);
    const x = i % SAMPLE_W, y = Math.floor(i / SAMPLE_W);
    if (x >= 4 && x < SAMPLE_W - 4 && y >= 10 && y < 23) { sum += l; count++; }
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

/**
 * The next automatic exposure, given the picture taken at `ev`. Down one step
 * while the picture is blown out and the guest stays light enough; back up
 * only when the picture says one step more would NOT blow it out again, so it
 * settles instead of pulsing between two levels.
 */
export function nextAutoEv(ev: number, r: PictureReading, step = AUTO_EV_STEP): number {
  const blown = shareAbove(r, BLOWN_LUMA) >= BLOWN_SHARE;
  if (blown && exposed(r.subject, -step) >= SUBJECT_FLOOR) return Math.max(AUTO_EV_MIN, round(ev - step));
  if (ev >= 0) return 0;
  const tooDark = exposed(r.subject, step) < SUBJECT_FLOOR;
  const wouldBlow = shareAbove(r, exposed(BLOWN_LUMA, -step) - 4) >= BLOWN_SHARE;
  if (tooDark || !wouldBlow) return Math.min(0, round(ev + step));
  return ev;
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
