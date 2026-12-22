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
  AUTO_EV_STEP, SAMPLE_H, SAMPLE_W, cameraZoomUseful, clampZoom, nextAutoEv, nextZoomStop, pinchZoom, readPicture, snapEv, toneFor, zoomRange,
  type ZoomRange,
} from '../../lib/boothPicture';
import { track } from '../../lib/telemetry';
import { coverFit } from './capture';
import type { StageAdjust } from './StageCanvas';

/** Time for the camera to settle on a new exposure before it is judged again. */
const AUTO_PERIOD_MS = 700;

export interface BoothPicture {
  zoom: number;
  range: ZoomRange;
  /** Two fingers are on the picture. */
  pinching: boolean;
  stepZoom: () => void;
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
}): BoothPicture {
  const { enabled, stream, ready, videoRef, facing, live, auto } = opts;
  const adjustRef = useRef<StageAdjust>({ zoom: 1, tone: 0 });
  const [zoom, setZoomState] = useState(1);
  const [brightness, setBrightnessState] = useState(0);
  const [pinching, setPinching] = useState(false);
  const zoomRef = useRef(1);
  const brightnessRef = useRef(0);
  const autoEvRef = useRef(0);
  /** The camera refused its own zoom: this stream is zoomed on the picture. */
  const [zoomRefused, setZoomRefused] = useState<MediaStream | null>(null);

  // What this camera offers. Some Android browsers only say once it is running.
  const camera = useMemo(() => {
    const t = enabled && ready ? stream?.getVideoTracks()[0] ?? null : null;
    const z = nativeZoom(t);
    return { track: t, zoom: zoomRefused !== stream && cameraZoomUseful(z) ? z : null, exposure: nativeExposure(t) };
  }, [enabled, ready, stream, zoomRefused]);
  const range = useMemo(() => zoomRange(camera.zoom), [camera]);

  const applyZoom = useCallback((z: number) => {
    if (camera.zoom === null || camera.track === null) { adjustRef.current.zoom = Math.max(1, z); return; }
    adjustRef.current.zoom = 1;
    const own = Math.min(camera.zoom.max, Math.max(camera.zoom.min, z * camera.zoom.oneX));
    const from = stream;
    void setCameraControls(camera.track, { zoom: own }).then((ok) => {
      if (!ok && camera.track?.readyState === 'live') setZoomRefused(from);
    });
  }, [camera, stream]);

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
    autoEvRef.current = 0;
    zoomRef.current = clampZoom(zoomRef.current, range);
    setZoomState(zoomRef.current);
    if (zoomRef.current !== 1 || adjustRef.current.zoom !== 1) applyZoom(zoomRef.current);
    if (brightnessRef.current !== 0) applyExposure();
  }, [camera, range, applyZoom, applyExposure]);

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

  // Automatic protection of bright backgrounds, in the camera only: a picture
  // that has already clipped cannot be repaired by drawing it differently.
  useEffect(() => {
    if (!auto || !live || camera.track === null || camera.exposure === null || brightness !== 0) return;
    const c = document.createElement('canvas');
    c.width = SAMPLE_W;
    c.height = SAMPLE_H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const step = Math.max(AUTO_EV_STEP, camera.exposure.step);
    let lowest = 0;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.videoWidth === 0 || document.visibilityState === 'hidden') return;
      try {
        coverFit(ctx, v, v.videoWidth, v.videoHeight, SAMPLE_W, SAMPLE_H);
        const reading = readPicture(ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data);
        if (reading === null) return;
        const next = nextAutoEv(autoEvRef.current, reading, step);
        if (next === autoEvRef.current) return;
        autoEvRef.current = next;
        applyExposure();
        if (next < lowest) lowest = next;
      } catch { /* not readable this time */ }
    }, AUTO_PERIOD_MS);
    return () => {
      window.clearInterval(id);
      if (lowest < 0) track('auto_exposure', { lowest_ev: lowest, facing });
    };
  }, [auto, live, camera, brightness, videoRef, applyExposure, facing]);

  const setBrightness = useCallback((ev: number) => {
    brightnessRef.current = ev;
    autoEvRef.current = 0;
    setBrightnessState(ev);
    applyExposure();
  }, [applyExposure]);

  const stepZoom = useCallback(() => {
    const next = nextZoomStop(zoomRef.current, range);
    setZoom(next);
    track('booth_zoom', { zoom: next, via: 'button', by_camera: camera.zoom !== null });
  }, [range, setZoom, camera]);

  // ── Pinch ─────────────────────────────────────────────────────────────
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ from: number; zoom: number } | null>(null);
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
    pinch.current = { from: spread(), zoom: zoomRef.current };
    pinched.current = true;
    setPinching(true);
    return true;
  }, [enabled]);
  const onPointerMove = useCallback((e: ReactPointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current !== null && fingers.current.size === 2) {
      setZoom(pinchZoom(pinch.current.zoom, pinch.current.from, spread(), range));
    }
  }, [range, setZoom]);
  const onPointerEnd = useCallback((e: ReactPointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (pinch.current !== null && fingers.current.size < 2) {
      pinch.current = null;
      setPinching(false);
      track('booth_zoom', { zoom: zoomRef.current, via: 'pinch', by_camera: camera.zoom !== null });
    }
    return pinched.current;
  }, [camera]);

  return { zoom, range, pinching, stepZoom, brightness, setBrightness, adjustRef, onPointerDown, onPointerMove, onPointerEnd };
}
