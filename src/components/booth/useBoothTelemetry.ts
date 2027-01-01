/**
 * Booth telemetry: watches the camera, the face tracker and the guest's look
 * choices, and records what happens (lib/telemetry.ts). OBSERVE ONLY — this
 * hook never restarts, pauses or re-wires the camera; useCameraStream owns
 * that. Track listeners use addEventListener, never `onended =`, so the
 * re-acquire handler useCameraStream installs is untouched.
 *
 * Platform booths only (`enabled` = source === 'db'): legacy event builds keep
 * their behaviour exactly.
 */
import { useEffect, useRef, type RefObject } from 'react';
import {
  initialCameraWatch, stepCameraWatch, framesAdvanced, type CameraSignal,
} from '../../lib/cameraWatch';
import { facingOf } from '../../lib/camera';
import { reportIncident, track } from '../../lib/telemetry';
import { getActiveFaceEngineInfo, subscribeFaceEngine, takeTrackingQuality } from '../../lib/faceEngine';

const WATCH_EVERY_MS = 1000;
/** Consecutive frozen checks before the picture counts as frozen (~2 s). */
const FROZEN_CHECKS = 2;
/** One `tracking_quality` per minute at most, and one when a stretch on camera ends. */
const QUALITY_EVERY_MS = 60_000;
/** A shorter stretch than this says nothing. */
const QUALITY_MIN_S = 8;

export interface BoothTelemetryInput {
  enabled: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  stream: MediaStream | null;
  ready: boolean;
  /** CameraError kind from useCameraStream, or null. */
  errorKind: string | null;
  facingMode: string;
  /** The separate ultra-wide back lens (.5×) is the one open or opening. */
  wideOn: boolean;
  /** The booth is showing the live camera (not review/sending). */
  live: boolean;
  mediaMode: string;
  looks: { frame: string | null; prop: string | null; paint: string | null; effect: string | null; scene: string | null };
}

export function useBoothTelemetry(input: BoothTelemetryInput): void {
  const { enabled, videoRef, stream, ready, errorKind, facingMode, wideOn, live, mediaMode, looks } = input;
  const watch = useRef(initialCameraWatch());
  const lastLens = useRef<string | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const feed = (sig: CameraSignal) => {
    const r = stepCameraWatch(watch.current, sig, Date.now());
    watch.current = r.state;
    for (const e of r.emits) {
      if (e.incident) reportIncident(e.name, { ...e.props, facing: facingMode, media: mediaMode });
      else track(e.name, e.props);
    }
  };
  const feedRef = useRef(feed);
  feedRef.current = feed;

  // Booth opened (once).
  useEffect(() => {
    if (!enabled) return;
    track('booth_opened', { media: mediaMode });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Each camera stream: start/stop + its video track's own signals.
  useEffect(() => {
    if (!enabled || !stream) return;
    const tr = stream.getVideoTracks()[0] ?? null;
    let info: Record<string, string | number | boolean | null> = { facing: facingMode };
    try {
      const st = tr?.getSettings?.() ?? {};
      info = {
        facing: facingMode,
        width: st.width ?? null,
        height: st.height ?? null,
        fps: st.frameRate ?? null,
        track_state: tr?.readyState ?? null,
        lens: facingOf(tr), // what really opened; `facing` is what was asked for
      };
    } catch { /* settings are best-effort */ }
    // Expected = the first stream, or a camera the guest asked for: a flip, or
    // the .5× lens (its own camera on some phones, so the facing stays the same).
    const lens = `${facingMode}${wideOn ? ':wide' : ''}`;
    const expected = lastLens.current !== lens;
    lastLens.current = lens;
    feedRef.current({ type: 'stream_start', expected, info });

    const onEnded = () => feedRef.current({ type: 'track_ended' });
    const onMute = () => feedRef.current({ type: 'track_muted' });
    const onUnmute = () => feedRef.current({ type: 'track_unmuted' });
    tr?.addEventListener('ended', onEnded);
    tr?.addEventListener('mute', onMute);
    tr?.addEventListener('unmute', onUnmute);
    return () => {
      tr?.removeEventListener('ended', onEnded);
      tr?.removeEventListener('mute', onMute);
      tr?.removeEventListener('unmute', onUnmute);
      feedRef.current({ type: 'stream_stop' });
    };
    // facingMode and wideOn are read, not triggers: a switch already produces a new stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, stream]);

  // The camera's first real picture: `camera_started`, once per booth visit
  // (cameraWatch dedupes). `ready` is the <video>'s loadedmetadata for THIS
  // stream, i.e. it has a size and is about to paint.
  useEffect(() => {
    if (!enabled || !ready || !stream) return;
    const v = videoRef.current;
    feedRef.current({
      type: 'first_frame',
      info: { facing: facingMode, width: v?.videoWidth ?? null, height: v?.videoHeight ?? null, media: mediaMode },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ready, stream]);

  // Page visibility (the "left the tab and came back" case).
  useEffect(() => {
    if (!enabled) return;
    const onVis = () => {
      const hidden = document.visibilityState !== 'visible';
      const tr = stream?.getVideoTracks()[0];
      track(hidden ? 'booth_hidden' : 'booth_visible', {
        track_state: tr?.readyState ?? null,
        muted: tr?.muted ?? null,
      });
      feedRef.current({ type: hidden ? 'hidden' : 'visible' });
    };
    if (document.visibilityState !== 'visible') feedRef.current({ type: 'hidden' });
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [enabled, stream]);

  // Picture watchdog: is the <video> actually producing frames?
  useEffect(() => {
    if (!enabled) return;
    let prev: { frames: number | null; time: number } | null = null;
    let frozenChecks = 0;
    let blankChecks = 0;
    // The frame counter is trusted only after it has moved on THIS stream
    // (iOS Chrome reports one that never does; see framesAdvanced).
    let counterSrc: MediaProvider | null = null;
    let counterProven = false;
    const id = window.setInterval(() => {
      try {
        const v = videoRef.current;
        const watching = liveRef.current && readyRef.current && document.visibilityState === 'visible';
        if (v && watching && v.srcObject) {
          const q = typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
          const cur = { frames: q ? q.totalVideoFrames : null, time: v.currentTime };
          if (v.srcObject !== counterSrc) { counterSrc = v.srcObject; counterProven = false; }
          if (prev && cur.frames !== null && prev.frames !== null && cur.frames > prev.frames) counterProven = true;
          if (framesAdvanced(prev, cur, counterProven)) {
            if (frozenChecks >= FROZEN_CHECKS) feedRef.current({ type: 'frames_flowing' });
            frozenChecks = 0;
          } else if (++frozenChecks === FROZEN_CHECKS) {
            feedRef.current({ type: 'frames_stalled' });
          }
          prev = cur;
          if (v.videoWidth === 0) {
            if (++blankChecks === FROZEN_CHECKS) feedRef.current({ type: 'no_picture' });
          } else blankChecks = 0;
        } else {
          prev = null;
          frozenChecks = 0;
          blankChecks = 0;
        }
        feedRef.current({ type: 'tick' });
      } catch { /* never break the booth */ }
    }, WATCH_EVERY_MS);
    return () => window.clearInterval(id);
  }, [enabled, videoRef]);

  // Camera error screen.
  useEffect(() => {
    if (!enabled || errorKind === null) return;
    reportIncident('camera_error', { kind: errorKind, facing: facingMode });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, errorKind]);

  // Face tracker: which engine runs, fallbacks, failures.
  useEffect(() => {
    if (!enabled) return;
    let last = '';
    const onChange = () => {
      const i = getActiveFaceEngineInfo();
      const sig = `${i.active}|${i.fellBack}|${i.ready}|${i.failed}|${i.error ?? ''}`;
      if (sig === last) return;
      last = sig;
      const props = {
        requested: i.requested, active: i.active, ready: i.ready,
        fell_back: i.fellBack, reason: i.reason, failed: i.failed, error: i.error,
      };
      if (i.failed) reportIncident('tracker_failed', props);
      else track('tracker_state', props);
    };
    onChange();
    return subscribeFaceEngine(onChange);
  }, [enabled]);

  // How well Props and Paint held on, per stretch of live camera.
  useEffect(() => {
    if (!enabled || !live) return;
    takeTrackingQuality(); // start this stretch from zero
    const send = () => {
      const q = takeTrackingQuality();
      if (q === null || q.seconds < QUALITY_MIN_S) return;
      track('tracking_quality', {
        engine: q.engine, seconds: q.seconds, poses_per_sec: q.posesPerSec,
        live_pct: q.livePct, fallbacks: q.fallbacks, lag_ms: q.lagMs,
        max_faces: q.maxFaces, group_pct: q.groupPct,
      });
    };
    const id = window.setInterval(send, QUALITY_EVERY_MS);
    return () => { window.clearInterval(id); send(); };
  }, [enabled, live]);

  // Look switches (Frames / Props / Paint / Effects).
  const prevLooks = useRef(looks);
  useEffect(() => {
    if (!enabled) return;
    const p = prevLooks.current;
    prevLooks.current = looks;
    for (const slot of ['frame', 'prop', 'paint', 'effect', 'scene'] as const) {
      if (p[slot] !== looks[slot]) {
        track('look_switched', {
          slot, from: p[slot], to: looks[slot], camera: watch.current.status,
        });
      }
    }
  }, [enabled, looks.frame, looks.prop, looks.paint, looks.effect, looks.scene]); // eslint-disable-line react-hooks/exhaustive-deps
}
