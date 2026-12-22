/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The phone camera's own controls on a RUNNING camera: zoom, exposure
 * compensation and the light (torch). One place sends them, because
 * `applyConstraints` replaces a track's whole set: a torch request that did not
 * repeat the zoom would undo it.
 *
 * Two browser families want opposite things (measured, Chromium 159):
 *   - Chromium (Chrome, Samsung Internet) REFUSES a request that mixes these
 *     controls with size or frame rate ("Mixing ImageCapture and
 *     non-ImageCapture constraints is not currently supported"), and keeps the
 *     running resolution when they are sent alone.
 *   - Elsewhere (Safari), leaving the size out may let the browser fall back
 *     to its default size, so it is passed back unchanged.
 * So the first request carries the opening constraints; if that is refused the
 * controls go alone, and the track remembers which form worked.
 */

export interface CameraControlValues {
  zoom?: number;
  exposureCompensation?: number;
  torch?: boolean;
}

export interface ControlRange { min: number; max: number; step: number }

type Caps = MediaTrackCapabilities & {
  zoom?: { min?: number; max?: number; step?: number };
  exposureCompensation?: { min?: number; max?: number; step?: number };
  exposureMode?: string[];
};
type ControlSet = MediaTrackConstraintSet & CameraControlValues & { exposureMode?: string };

interface TrackState {
  wanted: CameraControlValues;
  /** The last values the camera accepted. */
  accepted: CameraControlValues;
  /** The constraints the camera was opened with (without `advanced`). */
  base: MediaTrackConstraints;
  /** The browser refused controls mixed with sizes: send them alone. */
  alone: boolean;
  running: Promise<boolean> | null;
  dirty: boolean;
}
const states = new WeakMap<MediaStreamTrack, TrackState>();

function capsOf(track: MediaStreamTrack | null | undefined): Caps | null {
  if (!track || track.readyState !== 'live' || typeof track.getCapabilities !== 'function') return null;
  try { return track.getCapabilities() as Caps; } catch { return null; }
}

function rangeOf(r: { min?: number; max?: number; step?: number } | undefined, step: number): ControlRange | null {
  if (!r || !Number.isFinite(r.min) || !Number.isFinite(r.max) || r.max! <= r.min!) return null;
  return { min: r.min!, max: r.max!, step: r.step !== undefined && r.step > 0 ? r.step : step };
}

/** The camera's zoom range in its own units, and what it calls 1x; null = no zoom offered. */
export function nativeZoom(track: MediaStreamTrack | null | undefined): (ControlRange & { oneX: number }) | null {
  const r = rangeOf(capsOf(track)?.zoom, 0.1);
  if (r === null || r.min <= 0) return null;
  let current: number | undefined;
  try { current = (track!.getSettings() as { zoom?: number }).zoom; } catch { current = undefined; }
  // A factor scale (0.6..8) has 1x at 1; a percent scale (100..400) at 100.
  const natural = r.min >= 50 ? 100 : 1;
  const inRange = natural >= r.min && natural <= r.max;
  const oneX = inRange ? natural : current !== undefined && current > 0 ? current : r.min;
  return { ...r, oneX };
}

/** The exposure compensation range in stops, or null when the browser offers none (iPhone). */
export function nativeExposure(track: MediaStreamTrack | null | undefined): ControlRange | null {
  const r = rangeOf(capsOf(track)?.exposureCompensation, 1 / 3);
  return r !== null && r.min <= 0 && r.max >= 0 ? r : null;
}

async function send(track: MediaStreamTrack, st: TrackState): Promise<boolean> {
  const set: ControlSet = { ...st.wanted };
  if (set.exposureCompensation !== undefined && (capsOf(track)?.exposureMode ?? []).includes('continuous')) {
    set.exposureMode = 'continuous'; // compensation steers the auto exposure; it must be running
  }
  const advanced = [set];
  if (!st.alone) {
    try {
      await track.applyConstraints({ ...st.base, advanced });
      return true;
    } catch { /* refused as a mix: try the controls alone */ }
  }
  try {
    await track.applyConstraints({ advanced });
    st.alone = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Add `values` to what this camera is asked for and send the whole set. Quick
 * changes (a pinch) are merged: one request runs at a time and only the latest
 * values follow it. Resolves false when the camera refused; a refused value is
 * dropped so it cannot spoil the next request. Never throws.
 */
export function setCameraControls(track: MediaStreamTrack | null | undefined, values: CameraControlValues): Promise<boolean> {
  if (!track || track.readyState !== 'live' || typeof track.applyConstraints !== 'function') return Promise.resolve(false);
  let st = states.get(track);
  if (!st) {
    let base: MediaTrackConstraints = {};
    try {
      const { advanced: _dropped, ...rest } = typeof track.getConstraints === 'function' ? track.getConstraints() : {};
      base = rest;
    } catch { /* unknown: the controls go alone */ }
    st = { wanted: {}, accepted: {}, base, alone: false, running: null, dirty: false };
    states.set(track, st);
  }
  const s = st;
  s.wanted = { ...s.wanted, ...values };
  s.dirty = true;
  if (s.running === null) {
    s.running = (async () => {
      let ok = true;
      while (s.dirty && track.readyState === 'live') {
        s.dirty = false;
        const sent = { ...s.wanted };
        ok = await send(track, s);
        if (ok) s.accepted = sent;
        else if (!s.dirty) s.wanted = { ...s.accepted };
      }
      return ok;
    })().finally(() => { s.running = null; });
  }
  return s.running;
}
