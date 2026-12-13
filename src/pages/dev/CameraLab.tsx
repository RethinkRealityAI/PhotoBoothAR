/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /camera-lab: flips a bare camera by itself, one recipe at a time, and counts
 * how often the picture freezes after each (lib/cameraLab.ts has the recipes
 * and the reading). Built to find why Samsung phones freeze the booth's
 * picture 1-4 s after a front/back flip: open the link on the phone, leave it
 * for five minutes, and every flip's result is sent as a `camera_lab_flip`
 * event and listed on the page.
 *
 * For a deploy preview or localhost ONLY (previewAllowed); on beamwall.app
 * this renders the not-found page. Nothing is recorded, stored or uploaded:
 * the camera picture never leaves the page.
 *
 * `?rounds=3` passes over the recipes, `?only=base,overlap` runs some of them,
 * `?watch=5500` ms each new camera is watched.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { previewAllowed } from '../../lib/wizard/createMagic';
import { track } from '../../lib/telemetry';
import type { Facing } from '../../lib/camera';
import {
  LAB_VARIANTS, labPlan, labSummary, labVerdict,
  type LabBack, type LabFlipResult, type LabStep, type LabVariant,
} from '../../lib/cameraLab';

const NotFound = lazy(() => import('../NotFound'));

/** No new frame for this long = the picture froze. */
const FREEZE_MS = 1_000;
const FIRST_FRAME_TIMEOUT_MS = 8_000;
const TICK_MS = 200;

const sleep = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, ms); });
const errName = (e: unknown) => (e instanceof Error ? e.name || 'Error' : 'unknown');
const hidden = () => document.visibilityState !== 'visible';

async function openCamera(v: LabVariant, facing: Facing): Promise<MediaStream> {
  const size = v.size === 'fhd'
    ? { width: { ideal: 1920 }, height: { ideal: 1080 } }
    : { width: { ideal: 1280 }, height: { ideal: 720 } };
  const video = { ...size, frameRate: { ideal: 30 } };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...video, facingMode: { exact: facing } } });
  } catch (e) {
    if (errName(e) !== 'OverconstrainedError') throw e;
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { ...video, facingMode: { ideal: facing } } });
  }
}

function stopAll(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Counts the frames a <video> shows (frame callbacks, or its clock where there are none). */
function watchFrames(video: HTMLVideoElement) {
  let count = 0;
  let lastAt = performance.now();
  let handle = 0;
  let lastTime = video.currentTime;
  const rvfc = typeof video.requestVideoFrameCallback === 'function';
  const onFrame = () => {
    count += 1;
    lastAt = performance.now();
    handle = video.requestVideoFrameCallback(onFrame);
  };
  if (rvfc) handle = video.requestVideoFrameCallback(onFrame);
  return {
    /** Call on every tick: where there are no frame callbacks, the clock stands in. */
    poll() {
      if (!rvfc && video.currentTime !== lastTime) { lastTime = video.currentTime; count += 1; lastAt = performance.now(); }
    },
    count: () => count,
    lastAt: () => lastAt,
    /** Time that must not count as a freeze (page hidden, a late tick). */
    forgive() { lastAt = performance.now(); },
    stop() { if (rvfc && handle) video.cancelVideoFrameCallback(handle); },
  };
}

/** Uploads the video to a WebGL texture and draws it: what a tracker does with every frame. */
function glDrawer(canvas: HTMLCanvasElement): ((video: HTMLVideoElement) => void) | null {
  const gl = canvas.getContext('webgl');
  if (!gl) return null;
  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }');
  const fs = compile(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 uv; uniform sampler2D t; void main(){ gl_FragColor = texture2D(t, uv); }');
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return (video) => {
    if (video.readyState < 2 || video.videoWidth === 0) return;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

type Phase = 'idle' | 'running' | 'done' | 'failed';

export default function CameraLab() {
  const [params] = useSearchParams();
  const allowed = typeof window !== 'undefined' && previewAllowed(window.location.hostname);
  const steps = useMemo(() => {
    const rounds = Number(params.get('rounds') ?? '3');
    const only = (params.get('only') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return labPlan(Number.isFinite(rounds) ? rounds : 3, only);
  }, [params]);
  const watchMs = useMemo(() => {
    const w = Number(params.get('watch') ?? '5500');
    return Number.isFinite(w) && w >= 2_000 ? w : 5_500;
  }, [params]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvasGlRef = useRef<HTMLCanvasElement | null>(null);
  /** The recipe in force, for the per-frame drawing loop. */
  const consumerRef = useRef<LabVariant['consumer']>('none');
  const runRef = useRef(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [stepIndex, setStepIndex] = useState(0);
  const [current, setCurrent] = useState<LabStep | null>(null);
  const [results, setResults] = useState<LabFlipResult[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Whatever reads each frame beside the <video> in the recipe being tried.
  useEffect(() => {
    if (!allowed) return;
    let raf = 0;
    let drawGl: ((video: HTMLVideoElement) => void) | null | undefined;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const video = videoRef.current;
      if (!video) return;
      if (consumerRef.current === 'canvas') {
        const c = canvas2dRef.current;
        const ctx = c?.getContext('2d');
        if (c && ctx && video.readyState >= 2) ctx.drawImage(video, 0, 0, c.width, c.height);
      } else if (consumerRef.current === 'webgl') {
        if (drawGl === undefined) drawGl = canvasGlRef.current ? glDrawer(canvasGlRef.current) : null;
        drawGl?.(video);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [allowed]);

  const run = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    const runId = ++runRef.current;
    const live = () => runRef.current === runId;
    const session = Math.random().toString(36).slice(2, 10);
    setPhase('running');
    setResults([]);
    setFailure(null);
    setStepIndex(0);
    // Keep the screen on for the run (best effort; released with the page).
    try {
      await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<unknown> } }).wakeLock?.request('screen');
    } catch { /* the phone may refuse: the run still works while the screen is on */ }

    let cur: MediaStream | null = null;
    const frames = watchFrames(video);
    const attach = (s: MediaStream) => {
      video.srcObject = s;
      video.play().catch(() => { /* muted + playsInline: play is allowed; a refusal shows as no first frame */ });
    };
    /** True once the <video> shows a frame that arrived after this call. */
    const firstFrame = async () => {
      const from = frames.count();
      const t0 = performance.now();
      while (live() && performance.now() - t0 < FIRST_FRAME_TIMEOUT_MS) {
        await sleep(50);
        frames.poll();
        if (frames.count() > from) return true;
      }
      return false;
    };

    const flip = async (step: LabStep): Promise<LabFlipResult> => {
      const v = step.variant;
      const out: LabFlipResult = {
        variant: v.id, facing: step.facing, opened: false, error: null, firstFrameMs: null,
        froze: false, frozeAfterMs: null, back: null, backAfterMs: null,
        trackMuted: null, trackState: null, videoPaused: null, videoTimeMoved: null,
      };
      consumerRef.current = v.consumer;
      const t0 = performance.now();
      let next: MediaStream | null = null;
      try {
        if (v.overlap) {
          // Some phones refuse two cameras at once: fall back to the booth's order.
          try { next = await openCamera(v, step.facing); } catch (e) { out.error = `overlap_${errName(e)}`; }
        }
        stopAll(cur);
        cur = null;
        if (next === null) {
          video.srcObject = null;
          if (v.waitMs > 0) await sleep(v.waitMs);
          next = await openCamera(v, step.facing);
        }
        attach(next);
        let got = await firstFrame();
        if (got && v.twice) {
          stopAll(next);
          video.srcObject = null;
          next = await openCamera(v, step.facing);
          attach(next);
          got = await firstFrame();
        }
        cur = next;
        if (!got) { out.error = out.error ?? 'no_first_frame'; return out; }
      } catch (e) {
        stopAll(next);
        out.error = errName(e);
        return out;
      }
      out.opened = true;
      const firstAt = performance.now();
      out.firstFrameMs = Math.round(firstAt - t0);
      const camTrack = cur.getVideoTracks()[0] ?? null;

      // Watch the new camera: does its picture stop?
      let lastTick = performance.now();
      let timeAtTick = video.currentTime;
      frames.forgive();
      while (live() && performance.now() - firstAt < watchMs) {
        await sleep(TICK_MS);
        frames.poll();
        const now = performance.now();
        const late = now - lastTick > TICK_MS * 3;
        lastTick = now;
        if (hidden() || late) { frames.forgive(); timeAtTick = video.currentTime; continue; }
        if (now - frames.lastAt() < FREEZE_MS) { timeAtTick = video.currentTime; continue; }

        out.froze = true;
        out.frozeAfterMs = Math.round(frames.lastAt() - firstAt);
        out.trackMuted = camTrack ? camTrack.muted : null;
        out.trackState = camTrack ? camTrack.readyState : null;
        out.videoPaused = video.paused;
        out.videoTimeMoved = video.currentTime !== timeAtTick;
        // How does it come back? Put the same stream on the <video> again
        // (1 s), then just wait (3 s more).
        const seenAt = now;
        const before = frames.count();
        let back: LabBack = 'none';
        attach(cur);
        while (live() && performance.now() - seenAt < 4_000) {
          await sleep(100);
          frames.poll();
          if (frames.count() > before) { back = performance.now() - seenAt < 1_000 ? 'reattach' : 'self'; break; }
        }
        out.back = back;
        out.backAfterMs = back === 'none' ? null : Math.round(performance.now() - seenAt);
        break;
      }
      return out;
    };

    const all: LabFlipResult[] = [];
    try {
      // Start on the front camera, as the booth does, and let it settle.
      cur = await openCamera(LAB_VARIANTS[0], 'user');
      attach(cur);
      if (!(await firstFrame())) throw new Error('The camera opened but showed no picture.');
      await sleep(2_500);
      for (let i = 0; i < steps.length && live(); i++) {
        while (live() && hidden()) await sleep(500); // never flips behind a hidden page
        setStepIndex(i);
        setCurrent(steps[i]);
        const r = await flip(steps[i]);
        if (!live()) break;
        all.push(r);
        setResults([...all]);
        track('camera_lab_flip', { ...r, session, step: i + 1, of: steps.length, round: steps[i].round, watch_ms: watchMs });
        await sleep(400);
      }
      if (live()) {
        const summary = labSummary(all);
        track('camera_lab_done', {
          session, flips: all.length, froze: all.filter((r) => r.froze).length,
          verdict: labVerdict(summary), summary: JSON.stringify(summary),
        });
        setPhase('done');
      }
    } catch (e) {
      if (live()) {
        setFailure(e instanceof Error ? `${e.name}: ${e.message}` : 'The camera could not be opened.');
        setPhase('failed');
        track('camera_lab_failed', { session, error: errName(e), flips: all.length });
      }
    } finally {
      frames.stop();
      stopAll(cur);
      if (live()) { video.srcObject = null; consumerRef.current = 'none'; setCurrent(null); }
    }
  }, [steps, watchMs]);

  // The link starts the run by itself; leaving the page ends it.
  useEffect(() => {
    if (!allowed) return;
    void run();
    return () => { runRef.current += 1; };
  }, [allowed, run]);

  const summary = useMemo(() => labSummary(results), [results]);
  const minutes = Math.max(1, Math.round((steps.length * (watchMs + 1_500)) / 60_000));
  const consumer = current?.variant.consumer ?? 'none';
  const hideVideo = current?.variant.hiddenVideo === true;

  if (!allowed) return <Suspense fallback={null}><NotFound /></Suspense>;

  const copy = () => {
    void navigator.clipboard?.writeText(JSON.stringify({ verdict: labVerdict(summary), summary, results }, null, 1))
      .then(() => setCopied(true)).catch(() => setCopied(false));
  };

  return (
    <main className="min-h-dvh bg-black text-white px-4 py-5 font-sans">
      <div className="mx-auto max-w-md space-y-4">
        <header>
          <h1 className="text-xl font-semibold">Camera lab</h1>
          <p className="mt-1 text-sm text-white/70">
            This page switches between the front and back camera by itself and counts how often the picture
            freezes. Prop the phone up, keep this page open with the screen on, and leave it until it says
            finished (about {minutes} {minutes === 1 ? 'minute' : 'minutes'}). Nothing is recorded.
          </p>
        </header>

        <div className="relative mx-auto aspect-[9/16] w-40 overflow-hidden rounded-xl bg-white/10">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="absolute inset-0 h-full w-full object-cover"
            style={{ opacity: hideVideo ? 0 : 1 }}
          />
          <canvas
            ref={canvas2dRef}
            width={360}
            height={640}
            className="absolute inset-0 h-full w-full"
            style={{ display: consumer === 'canvas' ? 'block' : 'none' }}
          />
          <canvas
            ref={canvasGlRef}
            width={360}
            height={640}
            className="absolute inset-0 h-full w-full"
            style={{ display: consumer === 'webgl' ? 'block' : 'none' }}
          />
        </div>

        <section aria-live="polite" className="rounded-xl bg-white/10 p-3 text-sm">
          {phase === 'running' && (
            <>
              <p className="font-medium">Running: flip {Math.min(stepIndex + 1, steps.length)} of {steps.length}</p>
              <p className="mt-1 text-white/70">{current ? current.variant.label : 'Opening the camera…'}</p>
            </>
          )}
          {phase === 'done' && (
            <>
              <p className="font-medium text-emerald-300">Finished. The results have been sent.</p>
              <p className="mt-1 text-white/80">{labVerdict(summary)}</p>
            </>
          )}
          {phase === 'failed' && (
            <>
              <p className="font-medium text-amber-300">The run stopped.</p>
              <p className="mt-1 text-white/80">{failure} Allow the camera for this page, then start again.</p>
            </>
          )}
          {phase === 'idle' && <p>Getting ready…</p>}
        </section>

        {summary.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="text-white/60">
              <tr><th className="py-1 font-normal">Recipe</th><th className="py-1 font-normal">Flips</th><th className="py-1 font-normal">Froze</th><th className="py-1 font-normal">Came back</th></tr>
            </thead>
            <tbody>
              {summary.map((s) => (
                <tr key={s.variant} className="border-t border-white/10">
                  <td className="py-1.5 pr-2">{s.variant}</td>
                  <td className="py-1.5">{s.opened}/{s.flips}</td>
                  <td className={`py-1.5 ${s.froze > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {s.froze}{s.medianFrozeAfterMs !== null ? ` (after ${(s.medianFrozeAfterMs / 1000).toFixed(1)} s)` : ''}
                  </td>
                  <td className="py-1.5 text-white/70">
                    {s.froze === 0 ? '' : `re-attach ${s.backReattach}, by itself ${s.backSelf}, no ${s.backNone}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="flex gap-2">
          {phase !== 'running' && (
            <button type="button" onClick={() => { void run(); }} className="min-h-11 flex-1 rounded-xl bg-white px-4 text-sm font-semibold text-black">
              Start again
            </button>
          )}
          {results.length > 0 && (
            <button type="button" onClick={copy} className="min-h-11 flex-1 rounded-xl bg-white/15 px-4 text-sm font-semibold">
              {copied ? 'Copied' : 'Copy results'}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
