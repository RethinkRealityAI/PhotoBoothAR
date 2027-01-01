import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { FaceEngine, FaceSample } from './types';

/* The manager is module-global state: every test re-imports a fresh copy with
 * vi.resetModules(), and the two engines + telemetry are replaced by fakes so
 * fallback / timeout / switching can be driven deterministically in node. */

const h = vi.hoisted(() => {
  type Ctl = { resolve: () => void; reject: (e: unknown) => void };
  const state = {
    xr8Created: 0,
    xr8Alive: 0,
    xr8MaxAlive: 0,
    xr8Disposed: 0,
    /** Engines whose init FINISHED and that were not disposed after that. A
     *  real engine may ignore a dispose that lands mid-init and start its loop
     *  when init completes — only a dispose AFTER init can stop it. */
    xr8Running: 0,
    xr8Init: 'resolve' as 'resolve' | 'reject' | 'hang' | 'manual',
    xr8Ctl: [] as Ctl[],
    mpInits: 0,
    mpInit: 'resolve' as 'resolve' | 'reject' | 'manual',
    mpCtl: [] as Ctl[],
    mpReady: false,
    mpPolls: 0,
    mpBlendPolls: 0,
    mpPoseFirst: false,
    /** Last setPlatformPath / setFrameSnapshot values the manager pushed. */
    mpPlatform: null as boolean | null,
    mpSnapshot: false,
    mpOnLost: null as ((reason: string) => void) | null,
    /** What the fake engines hand over as their analysed frame. */
    mpFrame: { width: 1080, height: 1920, tag: 'mp' } as unknown,
    xr8Frame: { width: 1280, height: 720, tag: 'xr8' } as unknown,
    /** Faces beside the primary that the fake 8th Wall hands over. */
    xr8Extras: [] as { id: number; slot: number; t: number; matrix: Float32Array; vertices?: Float32Array }[],
    /** Every setEarsWanted() the manager sent. */
    xr8Ears: [] as boolean[],
    xr8Mesh: { vertices: new Float32Array(478 * 3), t: 5 },
    /** Videos handed to the 8th Wall engine's prewarm(), and whether init had started. */
    xr8Prewarms: [] as { video: unknown; beforeInit: boolean }[],
    /** When true, each xr8 poll() runs an inference (lastInferenceMs advances). */
    xr8Infers: false,
    xr8LastInf: -Infinity,
    /** How old the camera frame under each 8th Wall sample is, ms. */
    xr8FrameAge: 0,
    xr8Topology: { pointsPerDetection: 478, indices: new Uint32Array(852 * 3), uvs: new Float32Array(478 * 2) },
    reports: [] as string[],
    /** Report contexts, same order as `reports`. */
    reportCtx: [] as unknown[],
    /** The GL preflight's verdict; null = not a browser (probe skipped). */
    gl: null as null | { ok: true } | { ok: false; reason: string },
    glProbes: 0,
    /** The bytes-only backup download stalls forever (venue network) instead of failing at once. */
    prefetchHang: false,
    /** 8th Wall's own files. null = not a browser (no download step); else the test settles it. */
    dl: null as null | { calls: number; pct: (n: number) => void; resolve: () => void; reject: (e: unknown) => void },
  };
  return { state };
});

const sample = (t: number, blend: Record<string, number> | null = {}): FaceSample => ({
  t,
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -40, 1],
  blendshapes: blend,
  keypoints: null,
});

vi.mock('./xr8Engine', () => ({
  createXr8Engine: (): FaceEngine & { getLatestFaceMesh(): unknown; getFaceMeshTopology(): unknown; prewarm(v: HTMLVideoElement): void; setEarsWanted(on: boolean): void; getExtraFaces(): unknown } => {
    const s = h.state;
    s.xr8Created++;
    s.xr8Alive++;
    s.xr8MaxAlive = Math.max(s.xr8MaxAlive, s.xr8Alive);
    let ready = false;
    let disposed = false;
    let running = false;
    let initCalled = false;
    const started = () => { ready = true; running = true; s.xr8Running++; };
    return {
      id: 'xr8',
      init: () => new Promise<void>((resolve, reject) => {
        initCalled = true;
        if (s.xr8Init === 'resolve') { started(); resolve(); }
        else if (s.xr8Init === 'reject') reject(new Error('WebGL2 unavailable'));
        else if (s.xr8Init === 'manual') s.xr8Ctl.push({ resolve: () => { started(); resolve(); }, reject });
        // 'hang': never settles
      }),
      isReady: () => ready,
      poll: (_v, now) => {
        if (ready && s.xr8Infers) s.xr8LastInf = now;
        return ready ? { ...sample(now, null), frameMs: now - s.xr8FrameAge } : null;
      },
      lastInferenceMs: () => s.xr8LastInf,
      prewarm: (v: HTMLVideoElement) => { s.xr8Prewarms.push({ video: v, beforeInit: !initCalled }); },
      getAnalysedFrame: () => (ready ? (s.xr8Frame as HTMLCanvasElement) : null),
      getLatestFaceMesh: () => (ready ? s.xr8Mesh : null),
      getExtraFaces: () => (ready ? s.xr8Extras : []),
      setEarsWanted: (on: boolean) => { s.xr8Ears.push(on); },
      getFaceMeshTopology: () => (ready ? s.xr8Topology : null),
      dispose: () => {
        s.xr8Disposed++;
        if (!disposed) { disposed = true; s.xr8Alive--; }
        if (running) { running = false; s.xr8Running--; }
      },
    };
  },
}));

const MP_LANDMARKS = { t: 9, landmarks: [], matrix: [], aspect: 0.5625 };
vi.mock('./mediapipeEngine', () => ({
  createMediapipeEngine: (opts: { onLost?: (reason: string) => void } = {}) => ({
    id: 'mediapipe',
    init: () => {
      h.state.mpOnLost = opts.onLost ?? null;
      h.state.mpInits++;
      if (h.state.mpInit === 'reject') return Promise.reject(new Error('model fetch failed'));
      if (h.state.mpInit === 'manual') {
        return new Promise<void>((resolve, reject) => {
          h.state.mpCtl.push({ resolve: () => { h.state.mpReady = true; resolve(); }, reject });
        });
      }
      h.state.mpReady = true;
      return Promise.resolve();
    },
    setPlatformPath: (on: boolean) => { h.state.mpPlatform = on; },
    setFrameSnapshot: (on: boolean) => { h.state.mpSnapshot = on; },
    getAnalysedFrame: () => (h.state.mpSnapshot ? (h.state.mpFrame as HTMLCanvasElement) : null),
    getDetectionCanvas: () => null,
    lastStagingMs: () => 0,
    getLatestLandmarks: () => (h.state.mpReady ? MP_LANDMARKS : null),
    isReady: () => h.state.mpReady,
    poll: (_v: unknown, now: number) => { h.state.mpPolls++; return h.state.mpReady ? sample(now, { smile: 1 }) : null; },
    pollBlendshapes: (_v: unknown, now: number, poseFirst?: boolean) => { h.state.mpBlendPolls++; h.state.mpPoseFirst = poseFirst === true; return h.state.mpReady ? sample(now, { smile: 0.5 }) : null; },
    lastInferenceMs: () => 77,
    dispose: () => {},
  }),
}));

vi.mock('../errorReport', () => ({
  reportError: (e: unknown, ctx?: unknown) => { h.state.reports.push(String(e)); h.state.reportCtx.push(ctx); },
}));

vi.mock('./xr8Preflight', async (importOriginal) => {
  const real = await importOriginal<typeof import('./xr8Preflight')>();
  return {
    ...real,
    browserGlEnv: () => (h.state.gl === null ? null : { canvas: () => ({ getContext: () => null }), offscreen: null }),
    probeXr8Gl: () => { h.state.glProbes++; return { draw: 0, drawLost: false, offscreen: 'none', compute: false, texture: false, threw: null }; },
    decideXr8Gl: () => h.state.gl,
  };
});

/* The bytes-only backup download: fails at once (no network in node), or stalls (prefetchHang). */
vi.mock('./backupPrefetch', async (importOriginal) => {
  const real = await importOriginal<typeof import('./backupPrefetch')>();
  return {
    ...real,
    browserBackupDeps: () => ({
      filePaths: async () => ['/mediapipe/x.wasm'],
      fetchFile: () => (h.state.prefetchHang ? new Promise<void>(() => {}) : Promise.reject(new Error('offline'))),
      now: () => 0,
    }),
  };
});

/* 8th Wall's file download (xr8Download.ts has its own tests): skipped unless a test takes control. */
vi.mock('./xr8Download', () => ({
  browserDownloadDeps: () => (h.state.dl === null ? null : {}),
  downloadXr8: (_deps: unknown, onPercent: (n: number) => void) => new Promise((resolve, reject) => {
    const d = h.state.dl!;
    d.calls++;
    d.pct = onPercent;
    d.resolve = () => resolve({ ms: 40_000, retried: 0 });
    d.reject = reject;
  }),
}));

/* The module runner's dynamic import costs REAL I/O time, not a fixed number
 * of ticks, so waits are condition-based and bounded by wall time (performance
 * .now is never faked here — only setTimeout/clearTimeout are, in one test). */
const tick = () => new Promise((r) => setImmediate(r));
const until = async (cond: () => boolean, ms = 2000) => {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error('until(): condition never became true');
    await tick();
  }
};
/** For "nothing else happens" checks: let ~50ms of real async work run. */
const flush = async () => {
  const end = performance.now() + 50;
  while (performance.now() < end) await tick();
};
const video = {} as HTMLVideoElement;
/** A minimal window so the URL overrides (?faceEngine / ?framelock) can be driven. */
function setSearch(search: string): void {
  const data: Record<string, string> = {};
  (globalThis as { window?: unknown }).window = {
    location: { search },
    sessionStorage: { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } },
  };
}
type Mgr = typeof import('./index');
let m: Mgr;

beforeEach(async () => {
  Object.assign(h.state, {
    xr8Created: 0, xr8Alive: 0, xr8MaxAlive: 0, xr8Disposed: 0, xr8Running: 0, xr8Init: 'resolve', xr8Ctl: [],
    mpInits: 0, mpInit: 'resolve', mpCtl: [], mpReady: false, mpPolls: 0, mpBlendPolls: 0, mpPoseFirst: false,
    mpPlatform: null, mpSnapshot: false, mpOnLost: null,
    mpFrame: { width: 1080, height: 1920, tag: 'mp' }, xr8Frame: { width: 1280, height: 720, tag: 'xr8' },
    xr8Extras: [], xr8Ears: [], xr8Prewarms: [], xr8Infers: false, xr8LastInf: -Infinity, xr8FrameAge: 0,
    reports: [], reportCtx: [], gl: null, glProbes: 0, prefetchHang: false, dl: null,
  });
  setSearch('');
  vi.resetModules();
  // Pre-load the mocked 8th Wall module into the fresh registry: the manager's
  // own dynamic import then resolves from cache in a microtask, instead of
  // racing the module runner's resolution latency against the waits below.
  await import('./xr8Engine');
  m = await import('./index');
});
afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as { window?: unknown }).window;
});

describe('face-engine manager', () => {
  it('platform default is xr8 and loads nothing until a surface asks', async () => {
    expect(m.getActiveFaceEngineInfo().requested).toBe('xr8');
    await flush();
    expect(h.state.xr8Created).toBe(0);
    expect(h.state.mpInits).toBe(0);
  });

  it('xr8: 8th Wall becomes active; MediaPipe is never downloaded', async () => {
    await m.initFaceEngine();
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ requested: 'xr8', active: 'xr8', ready: true, fellBack: false });
    expect(h.state.mpInits).toBe(0);
    expect(m.pollFaceEngine(video, 5)).toMatchObject({ poseHasExpr: true, expr: null });
  });

  it('mode mediapipe never imports 8th Wall and polls only MediaPipe', async () => {
    m.setFaceTrackingMode('mediapipe');
    await m.initFaceEngine();
    expect(h.state.xr8Created).toBe(0);
    expect(m.getActiveFaceEngineInfo().active).toBe('mediapipe');
    const p = m.pollFaceEngine(video, 10);
    expect(p.pose?.blendshapes).toEqual({ smile: 1 });
    expect(p.poseHasExpr).toBe(true);
    expect(h.state.mpBlendPolls).toBe(0);
    expect(m.faceInferenceMs()).toBe(77);
  });

  it('a mode set in the same tick as init wins (no stray 8th Wall start)', async () => {
    const p = m.initFaceEngine(); // child effect (FaceRig) first…
    m.setFaceTrackingMode('mediapipe'); // …parent effect (Booth) after
    await p;
    await flush();
    expect(h.state.xr8Created).toBe(0);
  });

  it('xr8 init REJECT → automatic MediaPipe fallback, reason recorded, reported once', async () => {
    h.state.xr8Init = 'reject';
    await m.initFaceEngine(); // resolves: the guest is tracked by the fallback
    const info = m.getActiveFaceEngineInfo();
    expect(info).toMatchObject({ requested: 'xr8', active: 'mediapipe', fellBack: true, ready: true, failed: false });
    expect(info.reason).toContain('WebGL2 unavailable');
    expect(h.state.xr8Alive).toBe(0);
    await until(() => h.state.reports.length === 1);
    expect(h.state.reports).toHaveLength(1);
    // Sticky: switching filters back to an 8th Wall mode neither re-inits nor re-reports.
    m.setFaceTrackingMode('mediapipe');
    m.setFaceTrackingMode('hybrid');
    await m.initFaceEngine();
    await flush();
    expect(h.state.xr8Created).toBe(1);
    expect(h.state.reports).toHaveLength(1);
    expect(m.getActiveFaceEngineInfo().active).toBe('mediapipe');
  });

  it('a FAST-rejecting 8th Wall (in-app browser) falls back at once — the guest never waits for the 12s timeout', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    h.state.xr8Init = 'reject';
    await m.initFaceEngine(); // fake clock never advanced: only the rejection can have settled this
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'mediapipe', fellBack: true, ready: true });
    expect(m.getActiveFaceEngineInfo().reason).toContain('WebGL2 unavailable');
    expect(m.getActiveFaceEngineInfo().reason).not.toContain('timed out');
  });

  it('8th Wall is prewarmed with the polled <video> BEFORE its init, and again for a video that arrives while it loads', async () => {
    const v1 = { id: 'v1' } as unknown as HTMLVideoElement;
    m.pollFaceEngine(v1, 1); // the surface's video is known before anything loads
    h.state.xr8Init = 'manual';
    const ready = m.initFaceEngine();
    await until(() => h.state.xr8Created === 1);
    expect(h.state.xr8Prewarms).toEqual([{ video: v1, beforeInit: true }]);
    const v2 = { id: 'v2' } as unknown as HTMLVideoElement; // a camera flip mid-load
    m.pollFaceEngine(v2, 2);
    m.pollFaceEngine(v2, 3); // same element again: no repeat
    expect(h.state.xr8Prewarms.map((p) => p.video)).toEqual([v1, v2]);
    h.state.xr8Ctl[0].resolve();
    await ready;
    const v3 = { id: 'v3' } as unknown as HTMLVideoElement; // adopted engine: poll() rebinds by itself
    m.pollFaceEngine(v3, 4);
    expect(h.state.xr8Prewarms).toHaveLength(2);
  });

  it('hybrid: a frame in which 8th Wall inferred holds the frame inference token (no MediaPipe blend pass / hand inference that tick)', async () => {
    const g = globalThis as { document?: unknown };
    const timeline = { currentTime: 1000 };
    g.document = { timeline };
    try {
      m.setFaceTrackingMode('hybrid');
      await m.initFaceEngine();
      await until(() => m.getActiveFaceEngineInfo().active === 'hybrid');
      h.state.xr8Infers = true;
      timeline.currentTime = 1016;
      m.pollFaceEngine(video, 1016);
      expect(m.claimFrameInference('hand')).toBe(false); // 8th Wall already ran this frame
      timeline.currentTime = 1033;
      h.state.xr8Infers = false; // 8th Wall had nothing new this frame
      m.pollFaceEngine(video, 1033);
      // MediaPipe's blend pass may claim it (the fake does not) — but 8th Wall did NOT:
      expect(m.claimFrameInference('hand')).toBe(true);
    } finally {
      delete g.document;
    }
  });

  it('xr8 init HANG → falls back after the timeout; a late finish is disposed, never adopted', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    h.state.xr8Init = 'manual';
    const ready = m.initFaceEngine();
    await until(() => h.state.xr8Created === 1);
    expect(h.state.xr8Created).toBe(1);
    expect(m.getActiveFaceEngineInfo().ready).toBe(false); // "Loading face tracker"
    await vi.advanceTimersByTimeAsync(m.XR8_INIT_TIMEOUT_MS);
    await flush();
    await ready;
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'mediapipe', fellBack: true, ready: true });
    expect(m.getActiveFaceEngineInfo().reason).toContain('timed out');
    expect(h.state.xr8Alive).toBe(0);
    h.state.xr8Ctl[0].resolve(); // 8th Wall finally finishes, too late
    await until(() => h.state.xr8Disposed >= 2);
    expect(h.state.xr8Alive).toBe(0);
    expect(h.state.xr8Running).toBe(0); // the late finisher was stopped, not left looping
    expect(m.getActiveFaceEngineInfo().active).toBe('mediapipe');
  });

  it('even the fallback failing is reported as failed (no infinite loading state)', async () => {
    h.state.xr8Init = 'reject';
    h.state.mpInit = 'reject';
    await expect(m.initFaceEngine()).rejects.toThrow('face tracker unavailable');
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false, failed: true });
    // A later init retries MediaPipe (initializeFaceLandmarker allowed this too).
    h.state.mpInit = 'resolve';
    await m.initFaceEngine();
    expect(h.state.mpInits).toBe(2);
    expect(m.getActiveFaceEngineInfo().ready).toBe(true);
  });

  it('switch xr8 → mediapipe disposes 8th Wall; back again works; never two alive', async () => {
    await m.initFaceEngine();
    m.setFaceTrackingMode('mediapipe');
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe' && h.state.xr8Alive === 0);
    expect(h.state.xr8Alive).toBe(0);
    expect(m.getActiveFaceEngineInfo().active).toBe('mediapipe');
    m.setFaceTrackingMode('xr8');
    await until(() => m.getActiveFaceEngineInfo().active === 'xr8');
    expect(m.getActiveFaceEngineInfo().active).toBe('xr8');
    m.setFaceTrackingMode('mediapipe');
    m.setFaceTrackingMode('xr8');
    await flush();
    expect(h.state.xr8MaxAlive).toBe(1);
    expect(m.getActiveFaceEngineInfo().active).toBe('xr8');
  });

  it('xr8 ↔ hybrid keeps the SAME 8th Wall engine; hybrid takes blendshapes from MediaPipe', async () => {
    await m.initFaceEngine();
    m.setFaceTrackingMode('hybrid');
    await until(() => m.getActiveFaceEngineInfo().active === 'hybrid');
    expect(h.state.xr8Created).toBe(1);
    expect(m.getActiveFaceEngineInfo().active).toBe('hybrid');
    const p = m.pollFaceEngine(video, 20);
    expect(p.poseHasExpr).toBe(false);
    expect(p.pose?.blendshapes).toBeNull();
    expect(p.expr?.blendshapes).toEqual({ smile: 0.5 });
    m.setFaceTrackingMode('xr8');
    await flush();
    expect(h.state.xr8Created).toBe(1);
  });

  it('hybrid before 8th Wall is up: plain MediaPipe drives the pose meanwhile', async () => {
    h.state.xr8Init = 'manual';
    m.setFaceTrackingMode('hybrid');
    void m.initFaceEngine();
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe' && h.state.xr8Ctl.length === 1);
    expect(m.getActiveFaceEngineInfo().active).toBe('mediapipe');
    const p = m.pollFaceEngine(video, 30);
    expect(p.poseHasExpr).toBe(true);
    expect(p.pose?.blendshapes).toEqual({ smile: 1 });
    h.state.xr8Ctl[0].resolve();
    await until(() => m.getActiveFaceEngineInfo().active === 'hybrid');
    expect(m.getActiveFaceEngineInfo().active).toBe('hybrid');
  });

  it('switching away while 8th Wall is loading: no second init, disposed on arrival', async () => {
    h.state.xr8Init = 'manual';
    void m.initFaceEngine();
    await until(() => h.state.xr8Ctl.length === 1);
    m.setFaceTrackingMode('mediapipe');
    await flush();
    m.setFaceTrackingMode('xr8'); // back while the first is still loading
    await flush();
    expect(h.state.xr8Created).toBe(1);
    m.setFaceTrackingMode('mediapipe');
    await flush();
    h.state.xr8Ctl[0].resolve();
    await until(() => h.state.xr8Alive === 0);
    expect(h.state.xr8Running).toBe(0);
    expect(m.getActiveFaceEngineInfo().active).toBe('mediapipe');
  });

  it('subscribers fire on change only, with a stable snapshot between changes', async () => {
    const seen: unknown[] = [];
    const off = m.subscribeFaceEngine(() => seen.push(m.getActiveFaceEngineInfo()));
    const before = m.getActiveFaceEngineInfo();
    expect(m.getActiveFaceEngineInfo()).toBe(before);
    m.setFaceTrackingMode('xr8'); // no-op (already xr8)
    expect(seen).toHaveLength(0);
    await m.initFaceEngine();
    expect(seen.length).toBeGreaterThan(0);
    off();
  });

  it('face mesh: passes through ONLY while 8th Wall is the active pose engine', async () => {
    expect(m.faceMeshAvailable()).toBe(false);
    expect(m.getTrackedFaceMesh()).toBeNull();
    await m.initFaceEngine();
    expect(m.faceMeshAvailable()).toBe(true);
    expect(m.getTrackedFaceMesh()).toBe(h.state.xr8Mesh);
    expect(m.getTrackedFaceMeshTopology()).toBe(h.state.xr8Topology);
    m.setFaceTrackingMode('hybrid');
    await flush();
    expect(m.getTrackedFaceMesh()).toBe(h.state.xr8Mesh); // hybrid: pose is still 8th Wall
    m.setFaceTrackingMode('mediapipe');
    // Same tick: 8th Wall is still alive (disposal is a microtask away) but no longer the pose engine.
    expect(m.faceMeshAvailable()).toBe(false);
    expect(m.getTrackedFaceMesh()).toBeNull();
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe');
    expect(m.faceMeshAvailable()).toBe(false);
    expect(m.getTrackedFaceMesh()).toBeNull();
    expect(m.getTrackedFaceMeshTopology()).toBeNull();
  });

  it('face mesh: null after an 8th Wall fallback', async () => {
    h.state.xr8Init = 'reject';
    await m.initFaceEngine();
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'mediapipe', fellBack: true });
    expect(m.faceMeshAvailable()).toBe(false);
    expect(m.getTrackedFaceMesh()).toBeNull();
    expect(m.getTrackedFaceMeshTopology()).toBeNull();
    // Face Paint's backup source: MediaPipe's landmarks, now that MediaPipe is the pose engine.
    expect(m.getMediapipeFaceLandmarks()).toBe(MP_LANDMARKS);
  });

  it('MediaPipe landmarks are handed to Face Paint ONLY while MediaPipe is the pose engine on a platform surface', async () => {
    m.setFaceTrackingMode('hybrid');
    h.state.xr8Init = 'manual';
    await m.initFaceEngine(); // hybrid: MediaPipe drives the pose until 8th Wall is up
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe');
    expect(m.getMediapipeFaceLandmarks()).toBe(MP_LANDMARKS);
    await until(() => h.state.xr8Ctl.length > 0);
    h.state.xr8Ctl[0].resolve();
    await until(() => m.getActiveFaceEngineInfo().active === 'hybrid');
    expect(m.getMediapipeFaceLandmarks()).toBeNull(); // 8th Wall's own mesh is the one to use
    m.setFaceTrackingMode('mediapipe', { legacy: true });
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe');
    expect(m.getMediapipeFaceLandmarks()).toBeNull(); // legacy output stays byte-identical
  });

  it('multi-face: each slot hands over its own mesh, and an empty slot hands over nothing', async () => {
    await m.initFaceEngine();
    const friend = { id: 7, slot: 1, t: 5, matrix: new Float32Array(16), vertices: new Float32Array(478 * 3) };
    h.state.xr8Extras = [friend];
    expect(m.getTrackedFaceMesh(0)).toBe(h.state.xr8Mesh);
    expect(m.getTrackedFaceMesh(1)?.vertices).toBe(friend.vertices);
    expect(m.getTrackedFaceMesh(2)).toBeNull();
  });

  it('the ear model is asked for only while something hangs from an ear', async () => {
    const early = m.retainEarTracking(); // an earring picked before 8th Wall is up
    await m.initFaceEngine();
    expect(h.state.xr8Ears.at(-1)).toBe(true);
    const second = m.retainEarTracking();
    early();
    early(); // releasing twice must not drop the other earring
    expect(h.state.xr8Ears.at(-1)).toBe(true);
    second();
    expect(h.state.xr8Ears.at(-1)).toBe(false);
  });

  describe('frame-lock', () => {
    it('is OFF until a compositor retains it, then follows the 8th Wall pose engine', async () => {
      await m.initFaceEngine();
      m.pollFaceEngine(video, 41);
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'xr8', frameLock: false, frameLockSource: 'xr8' });
      expect(m.getTrackedFrame()).toBeNull();
      const release = m.retainFrameLock();
      expect(m.isFrameLockActive()).toBe(true);
      const f = m.getTrackedFrame();
      expect(f).not.toBeNull();
      expect(f!.source).toBe(h.state.xr8Frame);
      expect([f!.width, f!.height]).toEqual([1280, 720]);
      expect(f!.key).toBe(41); // identity = the pose sample the rig is showing
      m.pollFaceEngine(video, 75);
      expect(m.getTrackedFrame()!.key).toBe(75);
      release();
      release(); // idempotent
      expect(m.getTrackedFrame()).toBeNull();
      expect(h.state.mpSnapshot).toBe(false); // MediaPipe never paid for a copy in xr8 mode
    });

    it('hybrid: the expression reader gives way while the picture is on the live camera, only if somebody draws it', async () => {
      await m.initFaceEngine();
      m.setFaceTrackingMode('hybrid');
      await until(() => m.getActiveFaceEngineInfo().active === 'hybrid');
      const release = m.retainFrameLock();
      m.pollFaceEngine(video, 100);
      expect(m.getTrackedFrame()).not.toBeNull();
      m.pollFaceEngine(video, 120);
      expect(h.state.mpPoseFirst).toBe(false);
      // Every sample now comes from a frame far too old: the guard shows the live camera.
      h.state.xr8FrameAge = 900;
      m.pollFaceEngine(video, 140);
      expect(m.getTrackedFrame()).toBeNull();
      m.pollFaceEngine(video, 160);
      expect(h.state.mpPoseFirst).toBe(true);
      release();
      m.pollFaceEngine(video, 180);
      expect(h.state.mpPoseFirst).toBe(false);
    });

    it('takeTrackingQuality: poses a second, live share and lag, then starts over', async () => {
      await m.initFaceEngine();
      expect(m.takeTrackingQuality()).toBeNull(); // nothing drawn yet
      m.retainFrameLock();
      m.pollFaceEngine(video, 1000);
      m.takeTrackingQuality();
      for (let t = 1100; t <= 2000; t += 100) {
        h.state.xr8FrameAge = t > 1500 ? 900 : 100;
        m.pollFaceEngine(video, t);
        m.getTrackedFrame();
      }
      expect(m.takeTrackingQuality()).toEqual({ engine: 'xr8', seconds: 1, posesPerSec: 10, livePct: 50, fallbacks: 1, lagMs: 100, maxFaces: 1, groupPct: 0 });
      expect(m.takeTrackingQuality()).toBeNull();
    });

    it('takeTrackingQuality says how many faces shared the picture', async () => {
      await m.initFaceEngine();
      m.retainFrameLock();
      m.pollFaceEngine(video, 1000);
      m.takeTrackingQuality();
      for (let t = 1100; t <= 1400; t += 100) {
        h.state.xr8Extras = t > 1300 ? [{ id: 7, slot: 1, t, matrix: new Float32Array(16) }] : [];
        m.pollFaceEngine(video, t);
        m.getTrackedFrame();
      }
      expect(m.takeTrackingQuality()).toMatchObject({ maxFaces: 2, groupPct: 25 });
    });

    it('MediaPipe pose: off by default (one constant flips it); ?framelock=1 turns it on and only THEN does MediaPipe snapshot', async () => {
      m.setFaceTrackingMode('mediapipe');
      await m.initFaceEngine();
      const release = m.retainFrameLock();
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ frameLock: false, frameLockSource: 'mediapipe-default' });
      expect(h.state.mpSnapshot).toBe(false);
      release();
      setSearch('?framelock=1');
      const release2 = m.retainFrameLock();
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ frameLock: true, frameLockSource: 'url' });
      expect(h.state.mpSnapshot).toBe(true);
      m.pollFaceEngine(video, 50); // a pose sample exists (before one, frame-lock shows the live camera)
      expect(m.getTrackedFrame()!.source).toBe(h.state.mpFrame);
      release2();
      expect(h.state.mpSnapshot).toBe(false);
    });

    it('a legacy surface is never frame-locked and keeps the shipped detection path, whatever the URL says', async () => {
      setSearch('?framelock=1&faceEngine=xr8');
      m.setFaceTrackingMode('mediapipe', { legacy: true });
      await m.initFaceEngine();
      m.retainFrameLock();
      expect(m.isLegacyFaceSession()).toBe(true);
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ frameLock: false, frameLockSource: 'legacy' });
      expect(m.getTrackedFrame()).toBeNull();
      expect(h.state.mpPlatform).toBe(false);
      expect(h.state.mpSnapshot).toBe(false);
      expect(h.state.xr8Created).toBe(0);
      // Back on a platform surface the detection path switches over.
      m.setFaceTrackingMode('mediapipe');
      expect(h.state.mpPlatform).toBe(true);
    });

    it('after a fallback to MediaPipe the lock follows the ACTIVE engine, not the requested one', async () => {
      h.state.xr8Init = 'reject';
      m.retainFrameLock();
      await m.initFaceEngine();
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ requested: 'xr8', active: 'mediapipe', frameLock: false });
      expect(m.getTrackedFrame()).toBeNull();
    });
  });

  describe('init deadline and landmarker loss', () => {
    it('nothing ready by the deadline → every surface sees failed + a reason; a late success recovers', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      // 8th Wall hangs → its 12s timeout falls back to MediaPipe, which is
      // still loading at 15s: ONLY the deadline can make this `failed` (the
      // MediaPipe init bound would not fire until 12 + 15 = 27s).
      h.state.xr8Init = 'manual';
      h.state.mpInit = 'manual';
      // Capture the outcome NOW: it rejects inside the timer advance below.
      const outcome = m.initFaceEngine().then(() => 'resolved', (e: Error) => e.message);
      await until(() => h.state.xr8Ctl.length === 1);
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false, failed: false });
      await vi.advanceTimersByTimeAsync(m.XR8_INIT_TIMEOUT_MS);
      await until(() => h.state.mpCtl.length === 1);
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false, failed: false });
      await vi.advanceTimersByTimeAsync(m.TRACKER_INIT_DEADLINE_MS - m.XR8_INIT_TIMEOUT_MS);
      expect(await outcome).toBe('face tracker unavailable');
      const info = m.getActiveFaceEngineInfo();
      expect(info).toMatchObject({ ready: false, failed: true });
      expect(info.error).toBe('face tracker did not start in time');
      h.state.mpCtl[0].resolve(); // the network finally delivers
      await until(() => m.getActiveFaceEngineInfo().ready);
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: true, failed: false, error: null });
    });

    it('a MediaPipe init that never settles is bounded (and a retry can then start)', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      h.state.mpInit = 'manual';
      m.setFaceTrackingMode('mediapipe');
      const outcome = m.initFaceEngine().then(() => 'resolved', (e: Error) => e.message);
      await until(() => h.state.mpCtl.length === 1);
      await vi.advanceTimersByTimeAsync(m.MP_INIT_TIMEOUT_MS);
      expect(await outcome).toBe('face tracker unavailable');
      expect(m.getActiveFaceEngineInfo().error).toContain('MediaPipe init timed out');
      h.state.mpInit = 'resolve';
      await m.initFaceEngine(); // the retry the old unbounded 'loading' state made impossible
      expect(h.state.mpInits).toBe(2);
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: true, failed: false, error: null });
    });

    it('a landmarker that stops responding is rebuilt and the gap is visible; repeated loss gives up as failed', async () => {
      m.setFaceTrackingMode('mediapipe');
      await m.initFaceEngine();
      expect(h.state.mpInits).toBe(1);
      for (let i = 1; i <= m.MAX_MP_RECOVERIES; i++) {
        h.state.mpOnLost!('face landmarker stopped responding');
        expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false });
        expect(m.getActiveFaceEngineInfo().error).toContain('stopped responding');
        await until(() => m.getActiveFaceEngineInfo().ready);
        expect(h.state.mpInits).toBe(1 + i);
      }
      h.state.mpOnLost!('face landmarker stopped responding');
      await flush();
      expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false, failed: true });
      expect(h.state.mpInits).toBe(1 + m.MAX_MP_RECOVERIES);
      await until(() => h.state.reports.some((r) => r.includes('stopped responding')));
      expect(h.state.reports.filter((r) => r.includes('stopped responding'))).toHaveLength(1);
    });
  });
});

const UA_CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const UA_IOS_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
function stubPhone(ua: string, connection: Record<string, unknown> = {}): void {
  vi.stubGlobal('navigator', { userAgent: ua, connection });
}

describe('8th Wall preflight (fail fast, before any download)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('no usable WebGL compute context → MediaPipe at once: 8th Wall never imported, reason shown, reported once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    h.state.gl = { ok: false, reason: '8th Wall preflight: no WebGL2 compute context on OffscreenCanvas (offers webgl1)' };
    await m.initFaceEngine(); // the fake clock never moves: nothing waited for a timeout
    expect(h.state.xr8Created).toBe(0);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({
      requested: 'xr8', active: 'mediapipe', fellBack: true, ready: true,
      reason: '8th Wall preflight: no WebGL2 compute context on OffscreenCanvas (offers webgl1)',
    });
    await until(() => h.state.reports.length === 1);
    expect(h.state.reports[0]).toContain('face engine fallback xr8 -> mediapipe: 8th Wall preflight: no WebGL2 compute context');
    // Sticky and probed once: another 8th Wall filter neither re-probes nor re-reports.
    m.setFaceTrackingMode('mediapipe');
    m.setFaceTrackingMode('hybrid');
    await m.initFaceEngine();
    await flush();
    expect(h.state.glProbes).toBe(1);
    expect(h.state.xr8Created).toBe(0);
    expect(h.state.reports).toHaveLength(1);
  });

  it('a passing probe changes nothing: 8th Wall loads as before, probed once', async () => {
    h.state.gl = { ok: true };
    await m.initFaceEngine();
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'xr8', fellBack: false });
    expect(h.state.glProbes).toBe(1);
  });

  it('the world (?ar=) page defaults to MediaPipe, so the face engine never loads a second 8th Wall xr.js', async () => {
    setSearch('?ar=builtin:cover:wedding');
    vi.resetModules();
    await import('./xr8Engine');
    m = await import('./index');
    expect(m.getActiveFaceEngineInfo().requested).toBe('mediapipe');
    await m.initFaceEngine();
    expect(h.state.xr8Created).toBe(0);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'mediapipe', fellBack: false });
  });

  it('a surface forcing xr8 on the world page is refused at once (Cannot redefine property: XR never happens)', async () => {
    setSearch('?ar=sky');
    m.setFaceTrackingMode('xr8');
    await m.initFaceEngine();
    expect(h.state.xr8Created).toBe(0);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({
      active: 'mediapipe', fellBack: true, reason: '8th Wall not started: 8th Wall world engine owns this page (?ar=)',
    });
  });
});

describe('Chrome Android warm standby (MediaPipe built beside 8th Wall from t≈0)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds MediaPipe while 8th Wall loads, never polls it, and 8th Wall keeps the pose when it comes up', async () => {
    stubPhone(UA_CHROME_ANDROID);
    h.state.xr8Init = 'manual';
    const ready = m.initFaceEngine();
    await until(() => h.state.xr8Created === 1 && h.state.mpInits === 1);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: null, ready: false }); // standby is not the engine
    m.pollFaceEngine(video, 1);
    expect(h.state.mpPolls + h.state.mpBlendPolls).toBe(0);
    h.state.xr8Ctl[0].resolve();
    await ready;
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'xr8', fellBack: false, error: null });
    m.pollFaceEngine(video, 2);
    expect(h.state.mpPolls + h.state.mpBlendPolls).toBe(0);
    expect(h.state.xr8MaxAlive).toBe(1);
  });

  it('8th Wall timing out falls back INSTANTLY to the ready standby (no second MediaPipe boot)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stubPhone(UA_CHROME_ANDROID);
    h.state.xr8Init = 'manual';
    const ready = m.initFaceEngine();
    await until(() => h.state.xr8Created === 1);
    await vi.advanceTimersByTimeAsync(0); // the standby's start
    await until(() => h.state.mpReady);
    expect(m.getActiveFaceEngineInfo().ready).toBe(false);
    await vi.advanceTimersByTimeAsync(m.XR8_INIT_TIMEOUT_MS);
    await ready;
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'mediapipe', fellBack: true, ready: true });
    expect(h.state.mpInits).toBe(1);
    await until(() => h.state.reports.length === 1);
    expect(h.state.reportCtx[0]).toMatchObject({ faceEngine: { kind: 'fallback', ua: 'chrome-android', backup: 'standby', mp: 'ready' } });
  });

  it('a standby that failed stays silent while 8th Wall runs, and gets one fresh try if 8th Wall then fails', async () => {
    stubPhone(UA_CHROME_ANDROID);
    h.state.xr8Init = 'manual';
    h.state.mpInit = 'reject';
    const ready = m.initFaceEngine();
    await until(() => h.state.mpInits === 1 && h.state.reports.length === 1);
    expect(h.state.reports[0]).toContain('face tracker standby init failed');
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ error: null, failed: false });
    h.state.mpInit = 'resolve';
    h.state.xr8Ctl[0].reject(new Error('8th Wall face models did not start within 10s'));
    await ready;
    expect(h.state.mpInits).toBe(2);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ active: 'mediapipe', fellBack: true, ready: true });
  });

  it('Save-Data / 2G on Chrome Android: no standby (the backup rules from warmup/backupPrefetch hold)', async () => {
    for (const connection of [{ saveData: true }, { effectiveType: '2g' }]) {
      stubPhone(UA_CHROME_ANDROID, connection);
      h.state.xr8Init = 'hang';
      void m.initFaceEngine();
      await until(() => h.state.xr8Created === 1);
      await flush();
      expect(h.state.mpInits).toBe(0);
      vi.unstubAllGlobals();
      setSearch('');
      h.state.xr8Created = 0;
      vi.resetModules();
      await import('./xr8Engine');
      m = await import('./index');
    }
  });

  it('iOS Safari keeps the bytes-only hedge: no MediaPipe boot beside 8th Wall', async () => {
    stubPhone(UA_IOS_SAFARI);
    h.state.xr8Init = 'hang';
    void m.initFaceEngine();
    await until(() => h.state.xr8Created === 1);
    await flush();
    expect(h.state.mpInits).toBe(0);
  });
});

describe('#176: the MediaPipe deadline counts from when its loading began', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('backup bytes from 6 s, 8th Wall gives up at 12 s → MediaPipe fails at ~21 s, not 12 + 15 = 27 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // The fake clock moves setTimeout; performance.now() is moved by the same amount.
    const real = performance.now.bind(performance);
    let skew = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => real() + skew);
    const advance = async (ms: number) => { skew += ms; await vi.advanceTimersByTimeAsync(ms); };
    stubPhone(UA_IOS_SAFARI);
    h.state.xr8Init = 'hang';
    h.state.prefetchHang = true;
    void m.initFaceEngine().catch(() => {});
    await until(() => h.state.xr8Created === 1);
    await advance(6_000); // bytes-only backup starts (and stalls)
    await advance(6_000); // 8th Wall times out → MediaPipe boots from the stalled download
    expect(m.getActiveFaceEngineInfo().fellBack).toBe(true);
    await advance(8_900);
    expect(m.getActiveFaceEngineInfo().error).not.toContain('MediaPipe init timed out');
    await advance(200);
    await until(() => (m.getActiveFaceEngineInfo().error ?? '').includes('MediaPipe init timed out after 9s'));
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false, failed: true });
    vi.restoreAllMocks();
  });
});

describe('isLegacyFaceSurface (the one legacy predicate, shared with the resolver)', () => {
  it('platform build: only a coded event is legacy', () => {
    expect(m.isLegacyFaceSurface(true)).toBe(true);
    expect(m.isLegacyFaceSurface(false)).toBe(false);
    // The resolver reads the same predicate: a coded surface pins MediaPipe.
    expect(m.resolveSurfaceFaceMode({ legacy: true }).source).toBe('legacy');
    expect(m.resolveSurfaceFaceMode({ legacy: false }).source).not.toBe('legacy');
  });

  it('a frozen VITE_EVENT build is legacy even for a db event', async () => {
    vi.stubEnv('VITE_EVENT', 'hope-gala');
    try {
      vi.resetModules();
      const legacy = await import('./index');
      expect(legacy.isLegacyFaceSurface(false)).toBe(true);
      expect(legacy.resolveSurfaceFaceMode({ legacy: false }).source).toBe('legacy');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('#176: 8th Wall files are judged by progress, not by a clock', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  async function slowBooth() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stubPhone(UA_IOS_SAFARI);
    h.state.dl = { calls: 0, pct: () => {}, resolve: () => {}, reject: () => {} };
    void m.initFaceEngine().catch(() => {});
    await until(() => h.state.dl!.calls === 1);
    return h.state.dl;
  }

  it('40 s of arriving bytes: no fallback, no failure, no second download; then 8th Wall starts', async () => {
    const dl = await slowBooth();
    dl.pct(35);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(h.state.xr8Created).toBe(0);
    expect(h.state.mpInits).toBe(0);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false, failed: false, fellBack: false, downloadPct: 35 });
    dl.resolve();
    await until(() => m.getActiveFaceEngineInfo().active === 'xr8');
    expect(m.getActiveFaceEngineInfo().downloadPct).toBeNull();
    expect(h.state.reports).toEqual([]);
  });

  it('a download that stalls falls back to MediaPipe with the reason', async () => {
    const dl = await slowBooth();
    dl.reject(new Error('8th Wall download stalled at 20% (nothing for 10s)'));
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe');
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ fellBack: true, downloadPct: null });
    expect(m.getActiveFaceEngineInfo().reason).toContain('stalled at 20%');
    expect(h.state.xr8Created).toBe(0);
  });

  it('the start-up clock only begins once the files are here', async () => {
    const dl = await slowBooth();
    h.state.xr8Init = 'hang';
    await vi.advanceTimersByTimeAsync(30_000);
    dl.resolve();
    await until(() => h.state.xr8Created === 1);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(m.getActiveFaceEngineInfo().fellBack).toBe(false);
    await vi.advanceTimersByTimeAsync(1_100);
    await until(() => m.getActiveFaceEngineInfo().fellBack);
    expect(m.getActiveFaceEngineInfo().reason).toContain('timed out after 12s');
  });
});

describe('hybrid on a first visit: 8th Wall downloads first, MediaPipe after it', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  async function slowHybrid(ua: string) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stubPhone(ua);
    h.state.dl = { calls: 0, pct: () => {}, resolve: () => {}, reject: () => {} };
    m.setFaceTrackingMode('hybrid');
    void m.initFaceEngine().catch(() => {});
    await until(() => h.state.dl!.calls === 1);
    await flush();
    return h.state.dl;
  }

  it('a 34 s download: MediaPipe waits, nothing is reported as timed out, then both engines run', async () => {
    const dl = await slowHybrid(UA_IOS_SAFARI);
    await vi.advanceTimersByTimeAsync(34_000);
    expect(h.state.mpInits).toBe(0);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ ready: false, failed: false, error: null });
    dl.resolve();
    await until(() => m.getActiveFaceEngineInfo().active === 'hybrid' && h.state.mpReady);
    expect(h.state.mpInits).toBe(1);
    expect(m.getActiveFaceEngineInfo()).toMatchObject({ fellBack: false, error: null });
    expect(h.state.reports).toEqual([]);
  });

  it('MediaPipe gets its full 15 s once the files are here', async () => {
    h.state.mpInit = 'manual';
    const dl = await slowHybrid(UA_IOS_SAFARI);
    await vi.advanceTimersByTimeAsync(34_000);
    dl.resolve();
    await until(() => h.state.mpInits === 1);
    await vi.advanceTimersByTimeAsync(m.MP_INIT_TIMEOUT_MS - 100);
    expect(m.getActiveFaceEngineInfo().error).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    await until(() => m.getActiveFaceEngineInfo().error !== null);
    expect(m.getActiveFaceEngineInfo().error).toContain('timed out after 15s');
  });

  it('MediaPipe a few seconds late while 8th Wall tracks is adopted and never reported', async () => {
    h.state.mpInit = 'manual';
    const dl = await slowHybrid(UA_IOS_SAFARI);
    dl.resolve();
    await until(() => h.state.mpInits === 1 && m.getActiveFaceEngineInfo().active === 'hybrid');
    await vi.advanceTimersByTimeAsync(m.MP_INIT_TIMEOUT_MS + 100);
    await until(() => m.getActiveFaceEngineInfo().error !== null);
    await vi.advanceTimersByTimeAsync(3_000);
    h.state.mpCtl[0].resolve();
    await until(() => m.getActiveFaceEngineInfo().error === null);
    await vi.advanceTimersByTimeAsync(m.MP_LATE_GRACE_MS + 100);
    await flush();
    expect(h.state.reports).toEqual([]);
  });

  it.each(['never arrives', 'dies'])('MediaPipe that %s while 8th Wall tracks is still reported, once', async (how) => {
    h.state.mpInit = 'manual';
    const dl = await slowHybrid(UA_IOS_SAFARI);
    dl.resolve();
    await until(() => h.state.mpInits === 1 && m.getActiveFaceEngineInfo().active === 'hybrid');
    await vi.advanceTimersByTimeAsync(m.MP_INIT_TIMEOUT_MS + 100);
    await until(() => m.getActiveFaceEngineInfo().error !== null);
    await flush();
    expect(h.state.reports).toEqual([]);
    if (how === 'dies') h.state.mpCtl[0].reject(new Error('wasm fetch failed'));
    await flush();
    await vi.advanceTimersByTimeAsync(m.MP_LATE_GRACE_MS + 100);
    await until(() => h.state.reports.length > 0);
    await flush();
    expect(h.state.reports).toHaveLength(1);
    expect(h.state.reports[0]).toContain(how === 'dies' ? 'wasm fetch failed' : 'timed out after 15s');
  });

  it('a download that dies hands over to MediaPipe', async () => {
    const dl = await slowHybrid(UA_IOS_SAFARI);
    dl.reject(new Error('8th Wall download stalled at 20% (nothing for 10s)'));
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe' && m.getActiveFaceEngineInfo().fellBack);
    expect(h.state.mpInits).toBe(1);
  });

  it('a switch to a MediaPipe Look mid-download does not wait', async () => {
    await slowHybrid(UA_IOS_SAFARI);
    m.setFaceTrackingMode('mediapipe');
    await until(() => m.getActiveFaceEngineInfo().active === 'mediapipe');
    expect(h.state.mpInits).toBe(1);
  });

  it('Chrome Android, where 8th Wall usually fails, still starts MediaPipe at once', async () => {
    await slowHybrid(UA_CHROME_ANDROID);
    await until(() => h.state.mpInits === 1);
  });
});
