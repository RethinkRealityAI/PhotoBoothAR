/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * TESTERS ONLY (`?perf` on a platform booth): the performance test, inside the
 * real booth. A bare camera always looks fine; the picture goes soft and slow
 * once a Prop is on a face or a Frame stands in the room, so this measures
 * THAT picture: how many new camera pictures a second reach the screen behind
 * the asset, the gaps between them, how busy the page is, how old the picture
 * is and how far it is stretched. Switches (lib/boothPerf.ts) reload the booth
 * with one setting changed; timed runs are kept for the tab so they can be
 * compared after each reload.
 *
 * Safe beside the booth: plain DOM above the stage (photos and clips are the
 * stage canvas, which never reads the DOM), no backdrop blur (blurring a live
 * canvas is itself GPU work and would bend the numbers), and it folds down to
 * a small chip while a run is measuring.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getActiveFaceEngineInfo, getFrameLockFallbacks, subscribeFaceEngine } from '../../lib/faceEngine';
import { boothFrameCounters, boothPicture } from '../../lib/frameBudget';
import { boothPictureClock, smoothedPictureAgeMs } from '../../lib/pictureClock';
import { FrameWindow, frameStats, pictureQuality, type FrameStats } from '../../lib/cameraTuning';
import { worldCameraInfo } from '../../lib/world/worldCamera';
import { track } from '../../lib/telemetry';
import {
  PERF_RUNS_KEY, PERF_RUN_SECONDS, activePerfChoice, addPerfRun, applyPerfChoice, describePerfSetup, parsePerfRuns,
  perfModeOf, perfPanelEnabled, perfRunsText, perfSwitchesFor, pictureStretch, readPerfRun,
  type PerfChoice, type PerfEffective, type PerfRun, type PictureStretch,
} from '../../lib/boothPerf';
import { PREVIEW_H, PREVIEW_W } from './StageCanvas';

interface Live {
  pictureFps: number | null;
  screenFps: number | null;
  cameraFps: number | null;
  gaps: FrameStats | null;
  lagMs: number;
  delayMs: number | null;
  /** Times the tracked picture has given way to the live camera this visit. */
  fallbacks: number;
  source: PerfRun['source'];
  sourceW: number;
  sourceH: number;
  cameraW: number;
  cameraH: number;
  cameraRate: number | null;
  stretch: PictureStretch | null;
  sharpness: number | null;
  brightness: number | null;
  exposureMs: number | null;
}

interface RunState {
  startedAt: number;
  endsAt: number;
  times: number[];
  lag: number;
  start: { picture: number; composite: number; camera: number; fallbacks: number };
  delay: number[];
  sharp: number[];
  bright: number[];
}

const SAMPLE = 144;

function boothVideo(): HTMLVideoElement | null {
  const v = document.getElementById('booth-video');
  return v instanceof HTMLVideoElement ? v : null;
}

/**
 * Frames the camera has DELIVERED to the element so far. The browser counts
 * these off the main thread, so a busy page does not hide them (the per-frame
 * callback only fires for frames that got painted, which is the wrong number
 * for "is the camera slow, or is the page?"). 0 where the browser has no count.
 */
function deliveredFrames(video: HTMLVideoElement | null): number {
  try {
    const n = video?.getVideoPlaybackQuality?.().totalVideoFrames;
    return typeof n === 'number' && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Camera frames so far: the browser's delivered count, else the stage's painted count. */
function cameraFrames(video: HTMLVideoElement | null): number {
  const delivered = deliveredFrames(video);
  return delivered > 0 ? delivered : boothPictureClock.cameraSamples;
}

function previewCanvas(): HTMLCanvasElement | null {
  return document.querySelector<HTMLCanvasElement>('[aria-label^="Live camera preview"] canvas');
}

function readStore(): PerfRun[] {
  try {
    return parsePerfRuns(window.sessionStorage.getItem(PERF_RUNS_KEY));
  } catch {
    return [];
  }
}

function writeStore(runs: PerfRun[]): void {
  try {
    window.sessionStorage.setItem(PERF_RUNS_KEY, JSON.stringify(runs));
  } catch {
    /* storage blocked: the runs still show until the next reload */
  }
}

/** Frames a second from two counts; null when the count restarted or switched source. */
function frameRate(from: number, to: number, seconds: number): number | null {
  if (!(seconds > 0) || !(to > 0) || to < from) return null;
  const r = (to - from) / seconds;
  return r <= 240 ? r : null;
}

const mean = (a: readonly number[]): number | null => (a.length > 0 ? a.reduce((s, v) => s + v, 0) / a.length : null);
const n0 = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : v.toFixed(0));

const SOURCE_WORDS: Record<PerfRun['source'], string> = {
  live: 'live camera',
  tracked: "face tracker's picture",
  world: "AR engine's picture",
};

export default function PerfPanel() {
  const [enabled] = useState(() => typeof window !== 'undefined' && perfPanelEnabled(window.location.search));
  /** Starts folded: the booth's own Step inside / Start placing buttons must stay reachable. */
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [runs, setRuns] = useState<PerfRun[]>(() => (typeof window !== 'undefined' ? readStore() : []));
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const faceInfo = useSyncExternalStore(subscribeFaceEngine, getActiveFaceEngineInfo, getActiveFaceEngineInfo);
  const runRef = useRef<RunState | null>(null);
  const scratchRef = useRef<CanvasRenderingContext2D | null | undefined>(undefined);

  const search = typeof window !== 'undefined' ? window.location.search : '';
  const mode = perfModeOf(search);
  const effective: PerfEffective = mode === 'face' && faceInfo.active !== null
    ? { frameLock: faceInfo.frameLock, engine: faceInfo.active }
    : {};
  const effectiveRef = useRef(effective);
  effectiveRef.current = effective;

  /** Edge strength + brightness of the picture beside the asset: a patch at each side of the stage. */
  const samplePicture = useCallback((): { sharpness: number; brightness: number } | null => {
    const canvas = previewCanvas();
    if (!canvas || canvas.width < SAMPLE * 3 || canvas.height < SAMPLE * 3) return null;
    try {
      let ctx = scratchRef.current;
      if (ctx === undefined) {
        const c = document.createElement('canvas');
        c.width = SAMPLE * 2;
        c.height = SAMPLE;
        ctx = c.getContext('2d', { willReadFrequently: true });
        scratchRef.current = ctx;
      }
      if (!ctx) return null;
      const y = Math.round(canvas.height * 0.3);
      ctx.drawImage(canvas, 24, y, SAMPLE, SAMPLE, 0, 0, SAMPLE, SAMPLE);
      ctx.drawImage(canvas, canvas.width - 24 - SAMPLE, y, SAMPLE, SAMPLE, SAMPLE, 0, SAMPLE, SAMPLE);
      const a = pictureQuality(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data, SAMPLE, SAMPLE);
      const b = pictureQuality(ctx.getImageData(SAMPLE, 0, SAMPLE, SAMPLE).data, SAMPLE, SAMPLE);
      return { sharpness: (a.sharpness + b.sharpness) / 2, brightness: (a.brightness + b.brightness) / 2 };
    } catch {
      return null; // tainted or not drawable yet
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const win = new FrameWindow(3000);
    let seenPicture = boothFrameCounters.picture;
    let raf = 0;
    // New pictures are noticed on the screen's own clock, so a gap is what the eye gets.
    const onFrame = (now: number) => {
      raf = requestAnimationFrame(onFrame);
      if (boothFrameCounters.picture === seenPicture) return;
      seenPicture = boothFrameCounters.picture;
      win.push(now);
      runRef.current?.times.push(now);
    };
    raf = requestAnimationFrame(onFrame);

    // A 250 ms timer that fires late = the page was busy that long.
    const lags: number[] = [];
    let lagAt = performance.now();
    const lagId = window.setInterval(() => {
      const now = performance.now();
      const late = Math.max(0, now - lagAt - 250);
      lagAt = now;
      lags.push(late);
      if (lags.length > 12) lags.shift();
      const run = runRef.current;
      if (run !== null && late > run.lag) run.lag = late;
    }, 250);

    let last = {
      t: performance.now(), picture: boothFrameCounters.picture, composite: boothFrameCounters.composite,
      camera: cameraFrames(boothVideo()),
    };
    let ticks = 0;
    let quality: { sharpness: number; brightness: number } | null = null;
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - last.t) / 1000;
      const video = boothVideo();
      const camNow = cameraFrames(video);
      const stream = video?.srcObject;
      const trackSettings = (() => {
        try {
          return stream instanceof MediaStream
            ? stream.getVideoTracks()[0]?.getSettings() as (MediaTrackSettings & { exposureTime?: number }) | undefined
            : undefined;
        } catch {
          return undefined;
        }
      })();
      const cameraW = video?.videoWidth ?? 0;
      const cameraH = video?.videoHeight ?? 0;
      const canvas = previewCanvas();
      // Every other second: two small read-backs are enough and stay out of the way.
      if (ticks++ % 2 === 0) quality = samplePicture();
      const delayMs = smoothedPictureAgeMs(boothPictureClock, now);
      const next: Live = {
        pictureFps: dt > 0 ? (boothFrameCounters.picture - last.picture) / dt : null,
        screenFps: dt > 0 ? (boothFrameCounters.composite - last.composite) / dt : null,
        // A new stream starts its count again: skip that one reading.
        cameraFps: frameRate(last.camera, camNow, dt),
        gaps: win.stats(),
        lagMs: lags.length > 0 ? Math.max(...lags) : 0,
        delayMs,
        fallbacks: getFrameLockFallbacks(),
        source: boothPicture.kind,
        sourceW: boothPicture.width,
        sourceH: boothPicture.height,
        cameraW,
        cameraH,
        cameraRate: typeof trackSettings?.frameRate === 'number' ? trackSettings.frameRate : null,
        stretch: canvas
          ? pictureStretch(cameraW, cameraH, PREVIEW_W, PREVIEW_H, canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1)
          : null,
        sharpness: quality?.sharpness ?? null,
        brightness: quality?.brightness ?? null,
        exposureMs: Number(trackSettings?.exposureTime) > 0 ? Number(trackSettings?.exposureTime) / 10 : null,
      };
      setLive(next);
      last = { t: now, picture: boothFrameCounters.picture, composite: boothFrameCounters.composite, camera: camNow };

      const run = runRef.current;
      if (run === null) return;
      if (delayMs !== null) run.delay.push(delayMs);
      if (quality !== null) { run.sharp.push(quality.sharpness); run.bright.push(quality.brightness); }
      if (now < run.endsAt) {
        setSecondsLeft(Math.max(1, Math.ceil((run.endsAt - now) / 1000)));
        return;
      }
      // The run is over: turn what was counted into one record.
      runRef.current = null;
      const seconds = (now - run.startedAt) / 1000;
      const gaps = frameStats(run.times);
      const loc = window.location.search;
      const record: PerfRun = {
        at: Date.now(),
        mode: perfModeOf(loc),
        setup: describePerfSetup(perfModeOf(loc), loc, effectiveRef.current),
        seconds: Math.round(seconds),
        pictureFps: (boothFrameCounters.picture - run.start.picture) / seconds,
        screenFps: (boothFrameCounters.composite - run.start.composite) / seconds,
        cameraFps: frameRate(run.start.camera, camNow, seconds),
        gapP50: gaps?.p50 ?? null,
        gapP95: gaps?.p95 ?? null,
        gapMax: gaps?.max ?? null,
        stutters: gaps?.janks ?? null,
        lagMs: run.lag,
        delayMs: mean(run.delay),
        fallbacks: perfModeOf(loc) === 'face' ? Math.max(0, next.fallbacks - run.start.fallbacks) : null,
        source: next.source,
        sourceW: next.sourceW,
        sourceH: next.sourceH,
        cameraW: next.cameraW,
        cameraH: next.cameraH,
        stretch: next.stretch?.factor ?? null,
        stretchLimit: next.stretch?.limit ?? null,
        sharpness: mean(run.sharp),
        brightness: mean(run.bright),
        exposureMs: next.exposureMs,
      };
      setRuns((prev) => {
        const all = addPerfRun(prev, record);
        writeStore(all);
        return all;
      });
      setSecondsLeft(null);
      setOpen(true);
      track('booth_perf_run', {
        mode: record.mode, setup: record.setup, seconds: record.seconds,
        picture_fps: record.pictureFps, screen_fps: record.screenFps, camera_fps: record.cameraFps,
        gap_p50: record.gapP50, gap_p95: record.gapP95, gap_max: record.gapMax, stutters: record.stutters,
        lag_ms: record.lagMs, delay_ms: record.delayMs, tracking_stalls: record.fallbacks,
        source: record.source, source_w: record.sourceW, source_h: record.sourceH,
        camera_w: record.cameraW, camera_h: record.cameraH,
        stretch: record.stretch, stretch_limit: record.stretchLimit,
        sharpness: record.sharpness, brightness: record.brightness, exposure_ms: record.exposureMs,
        engine_asked: worldCameraInfo.engineAsked, camera_asked: worldCameraInfo.sentAsked,
        camera_tier: worldCameraInfo.tier, camera_fell_back: worldCameraInfo.fellBack,
        verdict: readPerfRun(record),
      });
    }, 1000);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(lagId);
      window.clearInterval(id);
      runRef.current = null;
    };
  }, [enabled, samplePicture]);

  const startRun = useCallback(() => {
    if (runRef.current !== null) return;
    const now = performance.now();
    runRef.current = {
      startedAt: now,
      endsAt: now + PERF_RUN_SECONDS * 1000,
      times: [],
      lag: 0,
      start: {
        picture: boothFrameCounters.picture, composite: boothFrameCounters.composite,
        camera: cameraFrames(boothVideo()), fallbacks: getFrameLockFallbacks(),
      },
      delay: [], sharp: [], bright: [],
    };
    setSecondsLeft(PERF_RUN_SECONDS);
    setOpen(false); // out of the way while it measures
  }, []);

  const choose = useCallback((choice: PerfChoice) => {
    const { pathname, search: s, hash } = window.location;
    window.location.assign(`${pathname}${applyPerfChoice(s, choice)}${hash}`);
  }, []);

  const copy = useCallback(() => {
    const text = perfRunsText(runs, navigator.userAgent);
    const done = () => { setCopied(true); window.setTimeout(() => setCopied(false), 1600); };
    try {
      void navigator.clipboard.writeText(text).then(done, () => { /* no clipboard: the runs stay on screen */ });
    } catch {
      /* no clipboard */
    }
  }, [runs]);

  const clear = useCallback(() => {
    setRuns([]);
    writeStore([]);
  }, []);

  if (!enabled) return null;

  const running = secondsLeft !== null;
  const chipText = running
    ? `Measuring ${secondsLeft}`
    : `Test · ${n0(live?.pictureFps)} a second`;

  if (!open || running) {
    return (
      <button
        type="button"
        onClick={() => { if (!running) setOpen(true); }}
        aria-label={running ? `Measuring, ${secondsLeft} seconds left` : 'Open the performance test'}
        className="fixed left-2 z-[75] min-h-11 rounded-full bg-black/85 px-3.5 font-label text-[12px] font-semibold tabular-nums text-white shadow-lg ring-1 ring-white/25"
        style={{ top: 'calc(max(0.5rem, env(safe-area-inset-top)) + 3.75rem)' }}
      >
        {chipText}
      </button>
    );
  }

  const lastRun = runs.length > 0 ? runs[runs.length - 1] : null;
  const switches = perfSwitchesFor(mode);

  return (
    <section
      aria-label="Performance test"
      className="fixed inset-x-0 bottom-0 z-[75] flex max-h-[64vh] flex-col rounded-t-2xl bg-black/90 font-label text-white shadow-2xl ring-1 ring-white/20"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
        <div>
          <h2 className="text-[14px] font-semibold leading-tight">Performance test</h2>
          <p className="text-[11px] leading-tight text-white/70">
            {mode === 'world' ? 'AR mode (world tracking)' : 'Selfie booth (face tracking)'} · put a {mode === 'world' ? 'Frame in the room' : 'Prop on'} first
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="min-h-11 min-w-11 rounded-full bg-white/10 px-3 text-[12px] font-semibold"
        >
          Hide
        </button>
      </header>

      <div className="overflow-y-auto overscroll-contain px-4 pb-4">
        {/* Live readings: the last second (gaps: the last three). */}
        <div className="rounded-xl bg-white/[0.07] p-3 tabular-nums" aria-live="off">
          <div className="flex items-baseline gap-2">
            <span className="text-[26px] font-semibold leading-none">{n0(live?.pictureFps)}</span>
            <span className="text-[12px] text-white/80">new pictures a second behind the {mode === 'world' ? 'Frame' : 'Prop'}</span>
          </div>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px] leading-snug">
            <dt className="text-white/60">Camera</dt>
            <dd>
              {n0(live?.cameraFps)} a second · {live ? `${live.cameraW}×${live.cameraH}` : '—'}
              {live?.exposureMs != null && <> · {live.exposureMs.toFixed(0)} ms of light each</>}
            </dd>
            <dt className="text-white/60">Drawn</dt>
            <dd>{n0(live?.screenFps)} a second · from the {live ? SOURCE_WORDS[live.source] : '—'}{live && live.sourceW > 0 ? ` (${live.sourceW}×${live.sourceH})` : ''}</dd>
            <dt className="text-white/60">Gaps</dt>
            <dd>usual {n0(live?.gaps?.p50)} ms · slow {n0(live?.gaps?.p95)} ms · worst {n0(live?.gaps?.max)} ms · stutters {n0(live?.gaps?.janks)}</dd>
            <dt className="text-white/60">Page</dt>
            <dd>
              busy for up to {n0(live?.lagMs)} ms · picture is {n0(live?.delayMs)} ms old
              {mode === 'face' && live != null && live.fallbacks > 0 && <> · tracking stalled {live.fallbacks} time{live.fallbacks === 1 ? '' : 's'}</>}
            </dd>
            <dt className="text-white/60">Sharpness</dt>
            <dd>
              {live?.stretch ? `stretched ×${live.stretch.factor.toFixed(1)} (${live.stretch.limit === 'camera' ? 'camera picture is the small one' : 'preview is the small one'})` : '—'}
              {' '}· edges {n0(live?.sharpness)} · light {n0(live?.brightness)}
            </dd>
            {mode === 'world' && (
              <>
                <dt className="text-white/60">Asked</dt>
                <dd>
                  {worldCameraInfo.engineAsked === null
                    ? 'tap Start placing to open the camera'
                    : worldCameraInfo.sentAsked !== worldCameraInfo.engineAsked
                      ? `${worldCameraInfo.sentAsked} (the engine wanted ${worldCameraInfo.engineAsked})${worldCameraInfo.tier === 'low' ? ' · smaller size: this phone is weak or was slow at 1280×960' : ''}`
                      : `${worldCameraInfo.engineAsked} (the engine's own request${worldCameraInfo.fellBack ? ': the camera refused ours' : ''})`}
                </dd>
              </>
            )}
          </dl>
        </div>

        <button
          type="button"
          onClick={startRun}
          className="mt-3 min-h-12 w-full rounded-xl bg-white text-[14px] font-semibold text-black active:opacity-80"
        >
          Run an {PERF_RUN_SECONDS} second test
        </button>
        <p className="mt-1.5 text-[11px] leading-snug text-white/60">
          This panel folds away while it measures. Hold the phone as a guest would and move a little.
        </p>

        {lastRun !== null && (
          <div className="mt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[12px] font-semibold">Runs in this tab ({runs.length})</h3>
              <div className="flex gap-2">
                <button type="button" onClick={copy} className="min-h-11 rounded-full bg-white/10 px-3 text-[12px] font-semibold">
                  {copied ? 'Copied' : 'Copy results'}
                </button>
                <button type="button" onClick={clear} className="min-h-11 rounded-full bg-white/10 px-3 text-[12px] font-semibold">
                  Clear
                </button>
              </div>
            </div>
            <ol className="mt-1.5 space-y-1.5">
              {runs.map((r, i) => (
                <li key={r.at} className="rounded-lg bg-white/[0.07] p-2.5 text-[11px] leading-snug tabular-nums">
                  <div className="font-semibold">{i + 1}. {r.mode === 'world' ? 'AR' : 'Selfie'} · {r.setup}</div>
                  <div className="text-white/80">
                    {n0(r.pictureFps)} pictures a second (camera {n0(r.cameraFps)}) · slow gap {n0(r.gapP95)} ms · {n0(r.stutters)} {r.stutters === 1 ? 'stutter' : 'stutters'}
                    {r.fallbacks !== null && r.fallbacks > 0 ? <> · {r.fallbacks} tracking {r.fallbacks === 1 ? 'stall' : 'stalls'}</> : null}
                    {' '}· busy {n0(r.lagMs)} ms · stretched {r.stretch === null ? '—' : `×${r.stretch.toFixed(1)}`} · edges {n0(r.sharpness)}
                  </div>
                  <div className="mt-0.5">{readPerfRun(r)}</div>
                </li>
              ))}
            </ol>
          </div>
        )}

        <h3 className="mt-4 text-[12px] font-semibold">Change one thing, then run again</h3>
        <p className="text-[11px] leading-snug text-white/60">
          Each choice reloads the booth with that setting{mode === 'world' ? '; tap Start placing and stand the Frame up again' : ''}. Your runs stay listed above. Guests are not affected.
        </p>
        <div className="mt-2 space-y-3">
          {switches.map((sw) => {
            const active = activePerfChoice(sw, search, effective);
            return (
              <fieldset key={sw.id}>
                <legend className="text-[12px] font-semibold">{sw.label}</legend>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {sw.choices.map((c, i) => (
                    <button
                      key={c.label}
                      type="button"
                      aria-pressed={i === active}
                      onClick={() => { if (i !== active) choose(c); }}
                      className={`min-h-11 rounded-full px-3.5 text-[12px] font-semibold ${i === active ? 'bg-white text-black' : 'bg-white/10 text-white'}`}
                    >
                      {c.label}{i === 0 ? ' (today)' : ''}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[11px] leading-snug text-white/60">{sw.hint}</p>
              </fieldset>
            );
          })}
        </div>
      </div>
    </section>
  );
}
