/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Zoom and brightness of the booth's own camera (platform booths; never an AR
 * page, where 8th Wall owns the camera). The rules are lib/boothPicture.ts.
 *
 * Where the camera offers its own zoom or exposure (Android, and zoom on
 * iPhone) the CAMERA does it: the tracker, Props, Scenes, photos and clips all
 * get the changed picture and need to know nothing. Where it does not,
 * `adjustRef` tells StageCanvas to do it while drawing.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { nativeExposure, nativeZoom, setCameraControls } from '../../lib/cameraControls';
import {
  AUTO_EV_STEP, SAMPLE_H, SAMPLE_W, WIDE_LENS_ZOOM, cameraZoomUseful, clampZoom, faceBox, lensAfterPinch, liftFor, nextAutoEv, nextZoomStop, pinchZoom, readPicture,
  snapEv, toneFor, wideLensRange, wideStop, zoomRange,
  type ZoomRange,
} from '../../lib/boothPicture';
import { getLatestFaceKeypoints, getLatestHeadPose } from '../../lib/faceRig';
import { track } from '../../lib/telemetry';
import { coverFit } from './capture';
import type { StageAdjust } from './StageCanvas';
import type { WideLens } from './useCameraStream';

/** Time for the camera to settle on a new exposure before it is judged again. */
const AUTO_PERIOD_MS = 600;
/** Once the picture has held steady for STEADY_LOOKS looks it is read half as often: each look costs the face tracker time. */
const STEADY_PERIOD_MS = 1200;
const STEADY_LOOKS = 4;

export interface BoothPicture {
  zoom: number;
  range: ZoomRange;
  /** Two fingers are on the picture. */
  pinching: boolean;
  stepZoom: () => void;
  /** The .5× button: its zoom, or null where neither the camera nor another lens goes wider than 1×. */
  wideZoom: number | null;
  toggleWide: () => void;
  /** .5× is another lens, which cannot open while a clip records. */
  wideNeedsLens: boolean;
  /** Stops; 0 = Auto. */
  brightness: number;
  setBrightness: (ev: number) => void;
  adjustRef: RefObject<StageAdjust>;
  /** Stage handlers. Each returns true while the touch belongs to a pinch. */
  onPointerDown: (e: ReactPointerEvent) => boolean;
  onPointerMove: (e: ReactPointerEvent) => void;
  onPointerEnd: (e: ReactPointerEvent) => boolean;
}

export function useBoothPicture(opts: {
  enabled: boolean;
  stream: MediaStream | null;
  ready: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  facing: 'user' | 'environment';
  /** The camera screen is showing (not review): the automatic part runs. */
  live: boolean;
  /** Off when a tester's `?camev=` / `?camshutter=` sets the exposure. */
  auto: boolean;
  /** The separate ultra-wide back lens, for cameras that do not zoom out themselves. */
  wide: WideLens;
  /** Changing lens re-opens the camera: not while recording or counting down. */
  canChangeLens: () => boolean;
}): BoothPicture {
  const { enabled, stream, ready, videoRef, facing, live, auto, wide } = opts;
  const canChangeLensRef = useRef(opts.canChangeLens);
  canChangeLensRef.current = opts.canChangeLens;
  const adjustRef = useRef<StageAdjust>({ zoom: 1, tone: 0, lift: 0 });
  const [zoom, setZoomState] = useState(1);
  const [brightness, setBrightnessState] = useState(0);
  const [pinching, setPinching] = useState(false);
  const zoomRef = useRef(1);
  const brightnessRef = useRef(0);
  const facingRef = useRef(facing);
  facingRef.current = facing;
  const autoEvRef = useRef(0);
  /** Where the automatic part settled on each camera: a flip back starts there, not white again. */
  const settledEvRef = useRef({ user: 0, environment: 0 });
  /** The camera refused its own zoom: this stream is zoomed on the picture. */
  const [zoomRefused, setZoomRefused] = useState<MediaStream | null>(null);

  // What this camera offers. Some Android browsers only say once it is running.
  const camera = useMemo(() => {
    const t = enabled && ready ? stream?.getVideoTracks()[0] ?? null : null;
    const z = nativeZoom(t);
    return { track: t, zoom: zoomRefused !== stream && cameraZoomUseful(z) ? z : null, exposure: nativeExposure(t) };
  }, [enabled, ready, stream, zoomRefused]);
  const own = useMemo(() => zoomRange(camera.zoom), [camera]);
  const range = useMemo(() => (wide.on ? wideLensRange(own) : own), [own, wide.on]);
  /** What the guest reads as the open lens's own 1x. */
  const lensX = wide.on ? WIDE_LENS_ZOOM : 1;
  const wideZoom = enabled && facing === 'environment' ? (wide.on ? WIDE_LENS_ZOOM : wideStop(own, wide.available)) : null;

  const applyZoom = useCallback((z: number) => {
    if (camera.zoom === null || camera.track === null) { adjustRef.current.zoom = Math.max(1, z / lensX); return; }
    adjustRef.current.zoom = 1;
    const units = Math.min(camera.zoom.max, Math.max(camera.zoom.min, (z / lensX) * camera.zoom.oneX));
    const from = stream;
    void setCameraControls(camera.track, { zoom: units }).then((ok) => {
      if (!ok && camera.track?.readyState === 'live') setZoomRefused(from);
    });
  }, [camera, stream, lensX]);

  const applyExposure = useCallback(() => {
    const ev = brightnessRef.current !== 0 ? brightnessRef.current : autoEvRef.current;
    if (camera.exposure === null || camera.track === null) {
      adjustRef.current.tone = toneFor(brightnessRef.current);
      return;
    }
    adjustRef.current.tone = 0;
    void setCameraControls(camera.track, { exposureCompensation: snapEv(ev, camera.exposure) });
  }, [camera]);

  const setZoom = useCallback((z: number) => {
    const next = clampZoom(z, range);
    if (next === zoomRef.current) return;
    zoomRef.current = next;
    setZoomState(next);
    applyZoom(next);
  }, [range, applyZoom]);

  // The other camera starts at 1x, like a phone's own camera.
  useEffect(() => {
    zoomRef.current = 1;
    setZoomState(1);
    adjustRef.current.zoom = 1;
  }, [facing]);

  // A new stream (flip, re-open) opens at the camera's defaults: put the
  // guest's settings back, and only then.
  useEffect(() => {
    if (camera.track === null) return;
    autoEvRef.current = auto && camera.exposure !== null ? settledEvRef.current[facingRef.current] : 0;
    zoomRef.current = clampZoom(zoomRef.current, range);
    setZoomState(zoomRef.current);
    if (zoomRef.current !== lensX || adjustRef.current.zoom !== 1) applyZoom(zoomRef.current);
    if (brightnessRef.current !== 0 || autoEvRef.current !== 0) applyExposure();
  }, [camera, range, lensX, applyZoom, applyExposure, auto]);

  // What phones offer, once per camera opened (PostHog).
  useEffect(() => {
    if (camera.track === null) return;
    track('camera_controls', {
      facing,
      zoom_max: camera.zoom ? Math.round((camera.zoom.max / camera.zoom.oneX) * 10) / 10 : null,
      zoom_min: camera.zoom ? Math.round((camera.zoom.min / camera.zoom.oneX) * 100) / 100 : null,
      ev_min: camera.exposure?.min ?? null, ev_max: camera.exposure?.max ?? null, ev_step: camera.exposure?.step ?? null,
    });
  }, [camera, facing]);

  // Bright backgrounds, automatically: the camera holds the sky (a picture that
  // has already clipped cannot be repaired by drawing it differently) and the
  // drawing gives faces and shadows their light back. A camera without exposure
  // control (iPhone) gets the second half, for a guest who is dark against it.
  useEffect(() => {
    if (!auto || camera.track === null || brightness !== 0) { adjustRef.current.lift = 0; return; }
    if (!live) return; // the review keeps the picture as it was taken
    const c = document.createElement('canvas');
    c.width = SAMPLE_W;
    c.height = SAMPLE_H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const step = camera.exposure === null ? 0 : Math.max(AUTO_EV_STEP, camera.exposure.step);
    let lowest = 0, mostLift = 0, steady = 0;
    const look = () => {
      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.videoWidth === 0 || document.visibilityState === 'hidden') return;
      try {
        coverFit(ctx, v, v.videoWidth, v.videoHeight, SAMPLE_W, SAMPLE_H);
        // A face Look is on: measure the face itself, wherever it is.
        const face = getLatestHeadPose() !== null ? getLatestFaceKeypoints() : null;
        const reading = readPicture(
          ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data,
          face && faceBox([face.forehead, face.chin, face.leftEar, face.rightEar], v.videoWidth, v.videoHeight),
        );
        if (reading === null) return;
        const next = step === 0 ? 0 : nextAutoEv(autoEvRef.current, reading, step);
        const lift = liftFor(next, reading);
        adjustRef.current.lift = lift;
        if (lift > mostLift) mostLift = lift;
        if (next === autoEvRef.current) { steady++; return; }
        steady = 0;
        autoEvRef.current = next;
        settledEvRef.current[facing] = next;
        applyExposure();
        if (next < lowest) lowest = next;
      } catch { /* not readable this time */ }
    };
    let id = 0;
    const again = () => { id = window.setTimeout(() => { look(); again(); }, steady >= STEADY_LOOKS ? STEADY_PERIOD_MS : AUTO_PERIOD_MS); };
    again();
    return () => {
      window.clearTimeout(id);
      if (lowest < 0 || mostLift > 0) track('auto_exposure', { lowest_ev: lowest, most_lift: mostLift, facing });
    };
  }, [auto, live, camera, brightness, videoRef, applyExposure, facing]);

  const setBrightness = useCallback((ev: number) => {
    brightnessRef.current = ev;
    autoEvRef.current = 0;
    setBrightnessState(ev);
    applyExposure();
  }, [applyExposure]);

  /** The other back lens, opening at `z`: the zoom is put on the new stream when it arrives. */
  const changeLens = useCallback((toWide: boolean, z: number) => {
    zoomRef.current = z;
    setZoomState(z);
    adjustRef.current.zoom = 1;
    wide.set(toWide);
  }, [wide]);

  /**
   * To `z`, on the lens that suits it. Where the lens cannot change now (a clip
   * is recording) the open one zooms as far as it goes.
   */
  const goTo = useCallback((z: number) => {
    const twoLenses = wide.on || (wide.available && own.min > 0.9);
    if (twoLenses && (z < 1) !== wide.on && canChangeLensRef.current()) changeLens(z < 1, z);
    else setZoom(z);
  }, [wide, own, changeLens, setZoom]);

  const toggleWide = useCallback(() => {
    if (wideZoom === null) return;
    const next = zoomRef.current < 1 ? 1 : wideZoom;
    goTo(next);
    track('booth_zoom', { zoom: next, via: 'wide', by_camera: !wide.available });
  }, [wideZoom, wide, goTo]);

  const stepZoom = useCallback(() => {
    const next = nextZoomStop(zoomRef.current, own);
    goTo(next);
    track('booth_zoom', { zoom: next, via: 'button', by_camera: camera.zoom !== null });
  }, [own, goTo, camera]);

  // ── Pinch ─────────────────────────────────────────────────────────────
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ from: number; zoom: number; raw: number } | null>(null);
  /** A pinch happened since the last finger left: its end is not a tap or a swipe. */
  const pinched = useRef(false);
  const spread = () => {
    const [a, b] = [...fingers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const onPointerDown = useCallback((e: ReactPointerEvent) => {
    if (!enabled || e.pointerType === 'mouse') return false;
    if (e.isPrimary) { fingers.current.clear(); pinched.current = false; }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size !== 2) return pinched.current;
    pinch.current = { from: spread(), zoom: zoomRef.current, raw: zoomRef.current };
    pinched.current = true;
    setPinching(true);
    return true;
  }, [enabled]);
  const onPointerMove = useCallback((e: ReactPointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current !== null && fingers.current.size === 2) {
      const apart = spread();
      if (pinch.current.from > 0 && apart > 0) pinch.current.raw = pinch.current.zoom * (apart / pinch.current.from);
      setZoom(pinchZoom(pinch.current.zoom, pinch.current.from, apart, range));
    }
  }, [range, setZoom]);
  const onPointerEnd = useCallback((e: ReactPointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (pinch.current !== null && fingers.current.size < 2) {
      const { raw } = pinch.current;
      pinch.current = null;
      setPinching(false);
      const toWide = lensAfterPinch(raw, wide.on) === 'wide';
      if (wide.available && own.min > 0.9 && toWide !== wide.on) goTo(toWide ? WIDE_LENS_ZOOM : clampZoom(raw, own));
      track('booth_zoom', { zoom: zoomRef.current, via: 'pinch', by_camera: camera.zoom !== null });
    }
    return pinched.current;
  }, [camera, own, wide, goTo]);

  return { zoom, range, pinching, stepZoom, wideZoom, toggleWide, wideNeedsLens: wide.available && !wide.on && own.min > 0.9, brightness, setBrightness, adjustRef, onPointerDown, onPointerMove, onPointerEnd };
}
