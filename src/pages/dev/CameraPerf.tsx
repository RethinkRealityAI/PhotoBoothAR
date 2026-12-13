/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /camera-perf: try the camera at different sizes, frame rates and exposures
 * and read, live, what each costs: frames the camera delivers, frame pacing
 * (median / 95th-percentile gap), stutters, the page's own draw rate and
 * main-thread hold-ups, camera-to-screen delay, brightness and sharpness, and
 * the exposure time the camera reports. "Run every preset" walks the list by
 * itself and leaves a table (and sends `camera_perf_preset` events). Each
 * setting can be opened in the real booth (selfie or AR mode) with the same
 * override and the tester readout on. Two capture tests at the chosen
 * setting: a real still photo (ImageCapture.takePhoto) against the video frame
 * the booth uses today, and a 5 s clip recorded the booth's way (720x1280,
 * 30 fps, 5 Mbps, lib/recorder.ts) with the frames really in the file.
 *
 * Settings and reading: lib/cameraTuning.ts (pure, tested). For a deploy
 * preview or localhost ONLY (previewAllowed); on beamwall.app this renders the
 * not-found page. Nothing is recorded, stored or uploaded.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { previewAllowed } from '../../lib/wizard/createMagic';
import { track } from '../../lib/telemetry';
import { applyExposureTuning, type Facing } from '../../lib/camera';
import {
  FrameWindow, TUNING_PRESETS, BOOTH_DEFAULT_FPS, describeTuning, parseCameraTuning, pictureQuality, readClipTest,
  readLimit, readStillTest, tuningQuery, tuningVideoTier,
  type CameraTuning, type ClipTestResult, type FrameStats, type StillTestResult, type TuningPreset,
} from '../../lib/cameraTuning';
import { StreamRecorder, buildRecordStream, describeEncoder, primeEncoderInfo, recordingSupported } from '../../lib/recorder';
import { createFrameGate, frameGateShouldDraw } from '../../lib/frameBudget';

const NotFound = lazy(() => import('../NotFound'));

/** Test events the "try in the booth" links open (live test rows, Dec 2026). */
const SELFIE_BOOTH = '/e/cap-test-event/experience/945d8aa1-ccd1-430e-b8b0-fdb97ce5960f';
const AR_BOOTH = '/e/foreverwedo-frames-test/booth?ar=a7f42759-d994-4f0e-92f3-b300f9dae937';

/** A preset's turn in "Run every preset": settle, then measure. */
const SETTLE_MS = 2_000;
const MEASURE_MS = 6_000;
/** Size of the picture sampled for brightness / sharpness. */
const SAMPLE_W = 160;
/** The recording test: the booth's own clip size, frame cap and bitrate, for this long. */
const CLIP_W = 720;
const CLIP_H = 1280;
const CLIP_FPS = 30;
const CLIP_BITS = 5_000_000;
const CLIP_MS = 5_000;

type Load = 'none' | 'booth';

interface Live {
  granted: string | null;
  cam: FrameStats | null;
  /** Frames the page drew per second (load on) or animation frames (load off). */
  drawn: number | null;
  /** Worst main-thread hold-up in the last 3 s, ms. */
  lagMs: number;
  /** Camera picture age when shown (capture -> screen), ms, where the browser says. */
  latencyMs: number | null;
  brightness: number | null;
  sharpness: number | null;
  /** Exposure time (ms) / ISO the camera reports, where it does. */
  exposureMs: number | null;
  iso: number | null;
}

interface RunRow {
  preset: string;
  label: string;
  granted: string | null;
  fps: number | null;
  p95: number | null;
  stutters: number | null;
  drawn: number | null;
  lagMs: number;
  latencyMs: number | null;
  brightness: number | null;
  sharpness: number | null;
  exposureMs: number | null;
  exposureNote: string | null;
}

const sleep = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, ms); });
const errName = (e: unknown) => (e instanceof Error ? e.name || 'Error' : 'unknown');
const r0 = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(0));
const r1 = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(1));

async function openCamera(t: CameraTuning, facing: Facing): Promise<MediaStream> {
  const video = tuningVideoTier(t);
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...video, facingMode: { exact: facing } } });
  } catch (e) {
    if (errName(e) !== 'OverconstrainedError') throw e;
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { ...video, facingMode: { ideal: facing } } });
  }
}

function grantedOf(track: MediaStreamTrack | undefined): string | null {
  if (!track) return null;
  try {
    const s = track.getSettings();
    if (!s.width || !s.height) return null;
    return `${s.width}×${s.height}${s.frameRate ? ` @${Math.round(s.frameRate)}` : ''}`;
  } catch { return null; }
}

type RvfcMeta = { presentationTime?: number; captureTime?: number; expectedDisplayTime?: number };
type RvfcVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: RvfcMeta) => void) => number;
  cancelVideoFrameCallback?: (h: number) => void;
};
type ImageCaptureLike = { getPhotoSettings?: () => Promise<unknown>; takePhoto?: () => Promise<Blob> };
type ImageCaptureCtor = new (t: MediaStreamTrack) => ImageCaptureLike;
const imageCapture = () => (window as unknown as { ImageCapture?: ImageCaptureCtor }).ImageCapture;

/** Sharpness + brightness of any picture, drawn down to the same sample size. */
function qualityOf(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = SAMPLE_W;
  c.height = Math.max(1, Math.round((SAMPLE_W * h) / w));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  try { return pictureQuality(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height); } catch { return null; }
}

export default function CameraPerf() {
  const [params] = useSearchParams();
  const allowed = typeof window !== 'undefined' && previewAllowed(window.location.hostname);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const loadCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loadRef = useRef<Load>('none');
  const openSeq = useRef(0);
  const runSeq = useRef(0);

  /** Start from a URL override (same knobs as the booth), else the booth's own setting. */
  const initial = useMemo<TuningPreset>(() => {
    const fromUrl = parseCameraTuning(params.toString()).tuning;
    return fromUrl ? { id: 'custom', label: describeTuning(fromUrl), tuning: fromUrl } : TUNING_PRESETS[0];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [preset, setPreset] = useState<TuningPreset>(initial);
  const [facing, setFacing] = useState<Facing>(params.get('facing') === 'back' ? 'environment' : 'user');
  const [load, setLoad] = useState<Load>(params.get('load') === 'booth' ? 'booth' : 'none');
  loadRef.current = load;
  const [exposureNote, setExposureNote] = useState<string | null>(null);
  const exposureNoteRef = useRef<string | null>(null);
  exposureNoteRef.current = exposureNote;
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const liveRef = useRef<Live | null>(null);
  liveRef.current = live;
  const [running, setRunning] = useState(false);
  const [runAt, setRunAt] = useState<string | null>(null);
  const [rows, setRows] = useState<RunRow[]>([]);
  const [copied, setCopied] = useState(false);

  const [still, setStill] = useState<{ busy: boolean; result?: StillTestResult; error?: string } | null>(null);
  const [clip, setClip] = useState<{ busy: boolean; result?: ClipTestResult; error?: string } | null>(null);
  /** While a capture test runs: the longest gap between camera frames, and the worst page hold-up. */
  const watch = useRef<{ on: boolean; last: number; gap: number }>({ on: false, last: 0, gap: 0 });
  const clipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  /** Frames drawn into the recorded canvas while the recording test runs (-1 = not recording). */
  const clipDraws = useRef(-1);

  // Window of camera frames + latency samples, fed by the video's frame callbacks.
  const camWindow = useRef(new FrameWindow(3000));
  const latency = useRef<number[]>([]);
  const draws = useRef<number[]>([]);

  const open = useCallback(async (p: TuningPreset, f: Facing) => {
    const seq = ++openSeq.current;
    setError(null);
    setExposureNote(null);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    const v = videoRef.current;
    if (v) v.srcObject = null;
    await sleep(300); // let the phone close the camera just released
    if (seq !== openSeq.current) return;
    try {
      const s = await openCamera(p.tuning, f);
      if (seq !== openSeq.current) { s.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = s;
      if (v) { v.srcObject = s; v.play().catch(() => { /* muted + playsInline */ }); }
      camWindow.current.clear();
      latency.current = [];
      const note = await applyExposureTuning(s.getVideoTracks()[0], p.tuning);
      if (seq === openSeq.current) setExposureNote(note);
    } catch (e) {
      if (seq === openSeq.current) setError(`${errName(e)}: ${e instanceof Error ? e.message : ''}`);
    }
  }, []);

  useEffect(() => {
    if (!allowed) return;
    void open(preset, facing);
  }, [allowed, open, preset, facing]);

  useEffect(() => () => {
    openSeq.current += 1;
    runSeq.current += 1;
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  // Frame callbacks: one per camera frame shown.
  useEffect(() => {
    if (!allowed) return;
    const v = videoRef.current as RvfcVideo | null;
    if (!v?.requestVideoFrameCallback) return;
    let handle = 0;
    const onFrame = (now: number, meta: RvfcMeta) => {
      camWindow.current.push(now);
      const wt = watch.current;
      if (wt.on && wt.last > 0) wt.gap = Math.max(wt.gap, now - wt.last);
      wt.last = now;
      if (meta.captureTime !== undefined && meta.presentationTime !== undefined && meta.captureTime > 0) {
        const age = meta.presentationTime - meta.captureTime;
        if (age >= 0 && age < 2000) {
          latency.current.push(age);
          if (latency.current.length > 60) latency.current.shift();
        }
      }
      handle = v.requestVideoFrameCallback!(onFrame);
    };
    handle = v.requestVideoFrameCallback(onFrame);
    return () => v.cancelVideoFrameCallback?.(handle);
  }, [allowed]);

  // The page's own drawing loop: with "booth-like load" it copies every camera
  // frame to a full-size canvas (the booth's composite) and reads back a
  // 360-px copy (what the face tracker is handed), as the booth does each frame.
  useEffect(() => {
    if (!allowed) return;
    let raf = 0;
    let small: HTMLCanvasElement | null = null;
    const clipGate = createFrameGate(CLIP_FPS);
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const v = videoRef.current;
      draws.current.push(now);
      if (draws.current.length > 400) draws.current.splice(0, 200);
      // The recording test: the camera, cover-fitted into the booth's clip
      // canvas at the booth's frame cap, exactly what a booth clip records.
      if (clipDraws.current >= 0 && v && v.readyState >= 2 && v.videoWidth && frameGateShouldDraw(clipGate, now)) {
        const cc = clipCanvasRef.current;
        const cctx = cc?.getContext('2d');
        if (cc && cctx) {
          const k = Math.max(CLIP_W / v.videoWidth, CLIP_H / v.videoHeight);
          const dw = v.videoWidth * k, dh = v.videoHeight * k;
          cctx.drawImage(v, (CLIP_W - dw) / 2, (CLIP_H - dh) / 2, dw, dh);
          clipDraws.current += 1;
        }
      }
      if (loadRef.current !== 'booth' || !v || v.readyState < 2 || !v.videoWidth) return;
      const c = loadCanvasRef.current;
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return;
      if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; }
      ctx.drawImage(v, 0, 0);
      small ??= document.createElement('canvas');
      const scale = 360 / Math.min(v.videoWidth, v.videoHeight);
      const w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale);
      if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
      const sctx = small.getContext('2d', { willReadFrequently: true });
      if (sctx) { sctx.drawImage(c, 0, 0, w, h); sctx.getImageData(0, 0, w, h); }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [allowed]);

  // Twice a second: read everything.
  useEffect(() => {
    if (!allowed) return;
    const sample = document.createElement('canvas');
    const lags: number[] = [];
    let last = performance.now();
    let tick = 0;
    const id = window.setInterval(() => {
      const now = performance.now();
      lags.push(Math.max(0, now - last - 500));
      if (lags.length > 6) lags.shift();
      last = now;
      tick += 1;
      const v = videoRef.current;
      const trk = streamRef.current?.getVideoTracks()[0];
      // Brightness + sharpness from a small copy of the picture.
      let q: { brightness: number; sharpness: number } | null = null;
      if (v && v.readyState >= 2 && v.videoWidth) {
        const w = SAMPLE_W, h = Math.round((SAMPLE_W * v.videoHeight) / v.videoWidth);
        if (sample.width !== w || sample.height !== h) { sample.width = w; sample.height = h; }
        const ctx = sample.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(v, 0, 0, w, h);
          try { q = pictureQuality(ctx.getImageData(0, 0, w, h).data, w, h); } catch { q = null; }
        }
      }
      // Chrome refreshes the reported exposure time only when photo settings are read.
      if (trk && tick % 2 === 0) {
        const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => ImageCaptureLike }).ImageCapture;
        try { void new IC!(trk).getPhotoSettings?.().catch(() => {}); } catch { /* no Image Capture */ }
      }
      let exposureMs: number | null = null, iso: number | null = null;
      try {
        const st = trk?.getSettings() as (MediaTrackSettings & { exposureTime?: number; iso?: number }) | undefined;
        if (st && Number(st.exposureTime) > 0) exposureMs = Number(st.exposureTime) / 10;
        if (st && Number(st.iso) > 0) iso = Number(st.iso);
      } catch { /* not reported */ }
      const d = draws.current.filter((t) => t > now - 3000);
      const lat = latency.current;
      setLive({
        granted: grantedOf(trk),
        cam: camWindow.current.stats(),
        drawn: d.length > 2 ? ((d.length - 1) * 1000) / (d[d.length - 1] - d[0]) : null,
        lagMs: Math.max(...lags),
        latencyMs: lat.length > 0 ? [...lat].sort((a, b) => a - b)[Math.floor(lat.length / 2)] : null,
        brightness: q?.brightness ?? null,
        sharpness: q?.sharpness ?? null,
        exposureMs,
        iso,
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [allowed]);

  const runAll = useCallback(async () => {
    const seq = ++runSeq.current;
    const alive = () => seq === runSeq.current;
    const session = Math.random().toString(36).slice(2, 10);
    setRunning(true);
    setRows([]);
    try {
      await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<unknown> } }).wakeLock?.request('screen');
    } catch { /* screen may sleep; the run still works while it is on */ }
    const out: RunRow[] = [];
    for (const p of TUNING_PRESETS) {
      if (!alive()) break;
      setRunAt(p.label);
      setPreset(p);
      await sleep(SETTLE_MS + 300);
      // Average the twice-a-second readings over the measuring window.
      const reads: Live[] = [];
      const t0 = performance.now();
      while (alive() && performance.now() - t0 < MEASURE_MS) {
        await sleep(500);
        if (liveRef.current) reads.push(liveRef.current);
      }
      if (!alive()) break;
      const avg = (f: (l: Live) => number | null | undefined) => {
        const xs = reads.map(f).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
        return xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
      };
      const lastRead = reads[reads.length - 1] ?? null;
      const row: RunRow = {
        preset: p.id, label: p.label, granted: lastRead?.granted ?? null,
        fps: avg((l) => l.cam?.fps), p95: avg((l) => l.cam?.p95), stutters: lastRead?.cam?.janks ?? null,
        drawn: avg((l) => l.drawn), lagMs: Math.max(0, ...reads.map((l) => l.lagMs)),
        latencyMs: avg((l) => l.latencyMs), brightness: avg((l) => l.brightness), sharpness: avg((l) => l.sharpness),
        exposureMs: avg((l) => l.exposureMs), exposureNote: exposureNoteRef.current,
      };
      out.push(row);
      setRows([...out]);
      track('camera_perf_preset', { ...row, session, facing, load, ua: navigator.userAgent.slice(0, 160) });
    }
    if (alive()) {
      track('camera_perf_done', { session, facing, load, presets: out.length, rows: JSON.stringify(out) });
      setRunAt(null);
      setRunning(false);
      setPreset(TUNING_PRESETS[0]);
    }
  }, [facing, load]);

  const stopRun = () => { runSeq.current += 1; setRunning(false); setRunAt(null); };

  /** A real still from the camera (ImageCapture.takePhoto) against the live video frame the booth uses today. */
  const takeStill = useCallback(async () => {
    const v = videoRef.current;
    const trk = streamRef.current?.getVideoTracks()[0];
    const IC = imageCapture();
    if (!v || !trk || !v.videoWidth) { setStill({ busy: false, error: 'The camera is not open yet.' }); return; }
    if (!IC) { setStill({ busy: false, error: 'This browser has no still-photo capture (ImageCapture), so the booth can only use video frames here.' }); return; }
    setStill({ busy: true });
    try {
      const videoQ = qualityOf(v, v.videoWidth, v.videoHeight);
      const videoSize = { w: v.videoWidth, h: v.videoHeight };
      watch.current = { on: true, last: 0, gap: 0 };
      const t0 = performance.now();
      const blob = await new IC(trk).takePhoto!();
      const tookMs = performance.now() - t0;
      await sleep(1_000); // a freeze often lands just after the still comes back
      watch.current.on = false;
      const bmp = await createImageBitmap(blob);
      const stillQ = qualityOf(bmp, bmp.width, bmp.height);
      const result: StillTestResult = {
        width: bmp.width, height: bmp.height, videoWidth: videoSize.w, videoHeight: videoSize.h,
        tookMs, previewGapMs: watch.current.gap,
        stillSharpness: stillQ?.sharpness ?? 0, videoSharpness: videoQ?.sharpness ?? 0,
      };
      bmp.close();
      setStill({ busy: false, result });
      track('camera_perf_still', { ...result, preset: preset.id, facing, bytes: blob.size, brightness: videoQ?.brightness ?? null });
    } catch (e) {
      watch.current.on = false;
      setStill({ busy: false, error: `The camera refused a still: ${errName(e)}.` });
      track('camera_perf_still', { preset: preset.id, facing, error: errName(e) });
    }
  }, [preset, facing]);

  /** Five seconds of the booth's own kind of clip (720x1280, 30 fps, 5 Mbps), and what it cost. */
  const recordClip = useCallback(async () => {
    const cc = clipCanvasRef.current;
    if (!cc || !recordingSupported()) { setClip({ busy: false, error: 'This browser cannot record a canvas.' }); return; }
    setClip({ busy: true });
    let lagTimer = 0;
    try {
      await primeEncoderInfo(CLIP_W, CLIP_H);
      const cameraBefore = camWindow.current.stats()?.fps ?? null;
      clipDraws.current = 0;
      await sleep(100); // one drawn frame before the recorder starts
      const rec = new StreamRecorder({ maxMs: CLIP_MS + 5_000, videoBitsPerSecond: CLIP_BITS });
      const stream = buildRecordStream(cc, null, null);
      let lagMs = 0, lastTick = performance.now();
      lagTimer = window.setInterval(() => {
        const now = performance.now();
        lagMs = Math.max(lagMs, now - lastTick - 100);
        lastTick = now;
      }, 100);
      const drawsAtStart = clipDraws.current;
      const t0 = performance.now();
      rec.start(stream);
      await sleep(CLIP_MS);
      const seconds = (performance.now() - t0) / 1000;
      const drawn = clipDraws.current - drawsAtStart;
      const cameraDuring = camWindow.current.stats()?.fps ?? null;
      window.clearInterval(lagTimer);
      const blob = await rec.stop();
      clipDraws.current = -1;
      stream.getTracks().forEach((t) => t.stop());
      // Frames really in the file, read from its own packets.
      let recordedFps: number | null = null;
      try {
        const mb = await import('mediabunny');
        const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(blob) });
        const vt = await input.getPrimaryVideoTrack();
        const stats = vt ? await vt.computePacketStats() : null;
        if (stats && stats.packetCount > 1) recordedFps = stats.packetCount / seconds;
        input.dispose();
      } catch { recordedFps = null; }
      const result: ClipTestResult = {
        mime: `${rec.mimeType || 'default'} (${describeEncoder()})`, drawnFps: drawn / seconds, recordedFps,
        cameraBefore, cameraDuring, lagMs, bitrate: (blob.size * 8) / seconds,
      };
      setClip({ busy: false, result });
      track('camera_perf_clip', { ...result, preset: preset.id, facing, bytes: blob.size, tidy: rec.lastTidy });
    } catch (e) {
      window.clearInterval(lagTimer);
      clipDraws.current = -1;
      setClip({ busy: false, error: `Recording failed: ${errName(e)}.` });
      track('camera_perf_clip', { preset: preset.id, facing, error: errName(e) });
    }
  }, [preset, facing]);

  if (!allowed) return <Suspense fallback={null}><NotFound /></Suspense>;

  const asked = preset.tuning.fps ?? BOOTH_DEFAULT_FPS;
  const verdict = live?.cam
    ? readLimit({ asked, delivered: live.cam.fps, brightness: live.brightness, drawn: load === 'booth' ? live.drawn : null, exposureMs: live.exposureMs })
    : null;
  const q = tuningQuery(preset.tuning);
  const boothLink = (base: string) => `${base}${base.includes('?') ? '&' : '?'}trackdebug${q ? `&${q}` : '&camtune=off'}`;
  const copy = () => {
    void navigator.clipboard?.writeText(JSON.stringify({ facing, load, ua: navigator.userAgent, rows }, null, 1))
      .then(() => setCopied(true)).catch(() => setCopied(false));
  };
  const chip = (on: boolean) =>
    `min-h-11 rounded-full px-3 text-sm ${on ? 'bg-white font-semibold text-black' : 'bg-white/10 text-white'}`;

  return (
    <main className="min-h-dvh bg-black px-4 py-5 font-sans text-white">
      <div className="mx-auto max-w-md space-y-4">
        <header>
          <h1 className="text-xl font-semibold">Camera performance test</h1>
          <p className="mt-1 text-sm text-white/70">
            Pick a setting and watch the numbers. For the dark-room problem, test in the dim room you care about and
            wave a hand in front of the camera: the exposure time says how much it will smear. Nothing is recorded.
          </p>
        </header>

        <div className="relative mx-auto aspect-[3/4] w-full max-w-xs overflow-hidden rounded-xl bg-white/10">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="absolute inset-0 h-full w-full object-cover"
            style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }}
          />
          {live && (
            <div className="pointer-events-none absolute left-2 top-2 rounded-lg bg-black/60 px-2 py-1 text-xs tabular-nums">
              <b>{r0(live.cam?.fps)}</b> fps · p95 <b>{r0(live.cam?.p95)}</b> ms
              {live.exposureMs !== null && <> · exp <b>{r1(live.exposureMs)}</b> ms</>}
            </div>
          )}
          <canvas ref={loadCanvasRef} className="hidden" />
          <canvas ref={clipCanvasRef} width={CLIP_W} height={CLIP_H} className="hidden" />
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(facing === 'user')} onClick={() => setFacing('user')} disabled={running}>Front</button>
          <button type="button" className={chip(facing === 'environment')} onClick={() => setFacing('environment')} disabled={running}>Back</button>
          <span className="w-2" />
          <button type="button" className={chip(load === 'none')} onClick={() => setLoad('none')} disabled={running}>Bare camera</button>
          <button type="button" className={chip(load === 'booth')} onClick={() => setLoad('booth')} disabled={running}>Booth-like load</button>
        </div>

        <section aria-label="Settings" className="flex flex-wrap gap-2">
          {[...(initial.id === 'custom' ? [initial] : []), ...TUNING_PRESETS].map((p) => (
            <button key={p.id} type="button" className={chip(preset.id === p.id)} onClick={() => setPreset(p)} disabled={running}>
              {p.label}
            </button>
          ))}
        </section>

        {error && <p className="rounded-xl bg-amber-500/20 p-3 text-sm text-amber-200">The camera did not open: {error}</p>}

        <section aria-live="polite" className="space-y-1 rounded-xl bg-white/10 p-3 text-sm tabular-nums">
          <p><span className="text-white/60">Asked:</span> {describeTuning(preset.tuning)}</p>
          <p><span className="text-white/60">Got:</span> {live?.granted ?? '—'}</p>
          <p>
            <span className="text-white/60">Camera:</span> <b>{r1(live?.cam?.fps)}</b> fps · frame gap p50 {r0(live?.cam?.p50)} / p95 {r0(live?.cam?.p95)} / max {r0(live?.cam?.max)} ms
          </p>
          <p>
            <span className="text-white/60">Stutter:</span> {live?.cam ? `${live.cam.janks} in 3 s (${Math.round(live.cam.stutterShare * 100)}% of the time)` : '—'}
          </p>
          <p>
            <span className="text-white/60">Page:</span> draws {r0(live?.drawn)} /s · worst hold-up {r0(live?.lagMs)} ms
            {live?.latencyMs != null && <> · camera to screen {r0(live.latencyMs)} ms</>}
          </p>
          <p>
            <span className="text-white/60">Exposure:</span>{' '}
            {live?.exposureMs != null ? `${r1(live.exposureMs)} ms` : 'not reported'}
            {live?.iso != null && ` · ISO ${Math.round(live.iso)}`}
            {exposureNote && exposureNote !== 'applied' && <span className="text-amber-200"> ({exposureNote})</span>}
          </p>
          <p>
            <span className="text-white/60">Picture:</span> brightness {r0(live?.brightness)} / 255 · sharpness {r0(live?.sharpness)}
          </p>
          {verdict && <p className="pt-1 text-white/90">{verdict}</p>}
        </section>

        <div className="flex flex-wrap gap-2">
          {!running ? (
            <button type="button" onClick={() => { void runAll(); }} className="min-h-11 flex-1 rounded-xl bg-white px-4 text-sm font-semibold text-black">
              Run every setting (about {Math.round((TUNING_PRESETS.length * (SETTLE_MS + MEASURE_MS + 600)) / 60_000 * 10) / 10} min)
            </button>
          ) : (
            <button type="button" onClick={stopRun} className="min-h-11 flex-1 rounded-xl bg-white/15 px-4 text-sm font-semibold">
              Stop ({runAt})
            </button>
          )}
          {rows.length > 0 && (
            <button type="button" onClick={copy} className="min-h-11 rounded-xl bg-white/15 px-4 text-sm font-semibold">
              {copied ? 'Copied' : 'Copy results'}
            </button>
          )}
        </div>

        <section aria-live="polite" className="space-y-2 rounded-xl bg-white/10 p-3 text-sm tabular-nums">
          <h2 className="font-semibold">Photos and clips at this setting</h2>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { void takeStill(); }} disabled={running || still?.busy === true || clip?.busy === true} className="min-h-11 rounded-xl bg-white/15 px-3 text-sm font-semibold">
              {still?.busy ? 'Taking a still…' : 'Test a still photo'}
            </button>
            <button type="button" onClick={() => { void recordClip(); }} disabled={running || clip?.busy === true || still?.busy === true} className="min-h-11 rounded-xl bg-white/15 px-3 text-sm font-semibold">
              {clip?.busy ? 'Recording 5 s…' : 'Test a 5 s clip'}
            </button>
          </div>
          {still?.error && <p className="text-amber-200">{still.error}</p>}
          {still?.result && (
            <p>
              <span className="text-white/60">Still:</span> {still.result.width}×{still.result.height} (video frame {still.result.videoWidth}×{still.result.videoHeight})
              · sharpness {r0(still.result.stillSharpness)} vs {r0(still.result.videoSharpness)}. {readStillTest(still.result)}
            </p>
          )}
          {clip?.error && <p className="text-amber-200">{clip.error}</p>}
          {clip?.result && (
            <p>
              <span className="text-white/60">Clip:</span> {clip.result.mime} · {r1(clip.result.recordedFps)} fps in the file, {r1(clip.result.drawnFps)} drawn
              · {(clip.result.bitrate / 1e6).toFixed(1)} Mbps · camera {r0(clip.result.cameraBefore)} → {r0(clip.result.cameraDuring)} fps
              · worst hold-up {r0(clip.result.lagMs)} ms. {readClipTest(clip.result)}
            </p>
          )}
          <p className="text-xs text-white/60">Nothing is saved: the still and the clip are measured and thrown away.</p>
        </section>

        <div className="grid grid-cols-2 gap-2">
          <a href={boothLink(SELFIE_BOOTH)} className="flex min-h-11 items-center justify-center rounded-xl bg-white/15 px-3 text-center text-sm font-semibold">
            Try this in the selfie booth
          </a>
          <a href={boothLink(AR_BOOTH)} className="flex min-h-11 items-center justify-center rounded-xl bg-white/15 px-3 text-center text-sm font-semibold">
            Try this in AR mode
          </a>
        </div>
        <p className="text-xs text-white/60">
          In AR mode 8th Wall opens the camera itself, so only the exposure part of a setting applies there.
          The booth keeps the setting for this tab; open a booth link with the first setting to go back to normal.
        </p>

        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="text-white/60">
                <tr>
                  <th className="py-1 pr-2 font-normal">Setting</th>
                  <th className="py-1 pr-2 font-normal">Got</th>
                  <th className="py-1 pr-2 font-normal">fps</th>
                  <th className="py-1 pr-2 font-normal">p95</th>
                  <th className="py-1 pr-2 font-normal">Stutter</th>
                  <th className="py-1 pr-2 font-normal">Exp ms</th>
                  <th className="py-1 pr-2 font-normal">Bright</th>
                  <th className="py-1 pr-2 font-normal">Sharp</th>
                  <th className="py-1 font-normal">Lag</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.preset} className="border-t border-white/10">
                    <td className="py-1.5 pr-2">{r.preset}</td>
                    <td className="py-1.5 pr-2">{r.granted ?? '—'}</td>
                    <td className="py-1.5 pr-2">{r1(r.fps)}</td>
                    <td className="py-1.5 pr-2">{r0(r.p95)}</td>
                    <td className="py-1.5 pr-2">{r.stutters ?? '—'}</td>
                    <td className="py-1.5 pr-2">{r1(r.exposureMs)}</td>
                    <td className="py-1.5 pr-2">{r0(r.brightness)}</td>
                    <td className="py-1.5 pr-2">{r0(r.sharpness)}</td>
                    <td className="py-1.5">{r0(r.lagMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
