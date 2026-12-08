/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Can 8th Wall's face engine run on THIS page? Answered before its ~9 MB
 * download, so a phone that cannot run it goes to MediaPipe at once instead
 * of after the download, a boot and a crash (issue #135).
 *
 * Two questions, both pure decisions over facts a thin reader collects:
 *
 *  1. GL (decideXr8Gl / probeXr8Gl). Production rows (client_errors, Dec 2026):
 *     "Cannot read properties of null (reading 'TEXTURE_2D')" in 16 sessions
 *     (Chrome on Android, Windows, Linux; in-app browsers). That is engine
 *     0.1.0 handing OUR session manager `computeCtx: null` (xr8Session.ts
 *     frameStartResult). How the engine makes its contexts (xr.js, read from
 *     the installed @8thwall/engine 0.1.0):
 *       draw    = canvas.getContext('webgl2') || canvas.getContext('webgl')
 *       version = 2 when the draw context is WebGL2 (`!!ctx.PIXEL_PACK_BUFFER`)
 *       compute canvas = new OffscreenCanvas(0,0) when an OffscreenCanvas gives
 *                        ANY WebGL context, else a DOM <canvas>
 *       compute = computeCanvas.getContext(version 2 ? 'webgl2' : 'webgl'),
 *                 retried once on a fresh compute canvas when null or lost.
 *     So a browser whose OffscreenCanvas offers WebGL1 but not WebGL2 beside a
 *     WebGL2 page gets a null compute context. The probe makes the same
 *     contexts the same way on throwaway canvases, uploads one texture, and
 *     releases everything (WEBGL_lose_context) before 8th Wall makes its own.
 *     WebGL1 alone is NOT a failure: the engine runs on it.
 *
 *  2. PAGE (decideXr8Page / readXr8Page). 8th Wall's xr.js defines window.XR
 *     with a non-configurable Object.defineProperty, so a SECOND xr.js on one
 *     page throws "TypeError: Cannot redefine property: XR" and never sets
 *     XR8 (4 production rows, all on the booth's `?ar=` world page, where the
 *     world engine — @8thwall/engine-binary from the CDN — loads its own
 *     xr.js). The face engine must not load beside another 8th Wall, nor
 *     drive one it did not load.
 */

/* ── 1. GL ─────────────────────────────────────────────────────────────── */

export type OffscreenGl = 'none' | 'webgl1' | 'webgl2';

export interface Xr8GlFacts {
  /** WebGL version of the draw context (0 = none). */
  draw: 0 | 1 | 2;
  drawLost: boolean;
  /** What an OffscreenCanvas offers (decides the compute canvas, like the engine). */
  offscreen: OffscreenGl;
  /** A compute context of the draw context's version came back, and was not lost. */
  compute: boolean;
  /** A 1x1 RGBA texture could be created, bound and filled on the compute context. */
  texture: boolean;
  /** The probe itself threw (message), else null. */
  threw: string | null;
}

export type Xr8Verdict = { ok: true; reason?: undefined } | { ok: false; reason: string };

/** Which canvas the engine computes on, given what OffscreenCanvas offers. */
export function computeCanvasKind(offscreen: OffscreenGl): 'offscreen' | 'dom' {
  return offscreen === 'none' ? 'dom' : 'offscreen';
}

const PREFIX = '8th Wall preflight';

export function decideXr8Gl(f: Xr8GlFacts): Xr8Verdict {
  if (f.threw !== null) return { ok: false, reason: `${PREFIX}: GL probe threw: ${f.threw.slice(0, 120)}` };
  if (f.draw === 0) return { ok: false, reason: `${PREFIX}: no WebGL on this browser` };
  if (f.drawLost) return { ok: false, reason: `${PREFIX}: WebGL context lost at start` };
  if (!f.compute) {
    const where = computeCanvasKind(f.offscreen) === 'offscreen' ? `OffscreenCanvas (offers ${f.offscreen})` : 'canvas';
    return { ok: false, reason: `${PREFIX}: no WebGL${f.draw === 2 ? '2' : ''} compute context on ${where}` };
  }
  if (!f.texture) return { ok: false, reason: `${PREFIX}: WebGL texture upload failed` };
  return { ok: true };
}

/** The slice of a WebGL context the probe touches (real contexts and test fakes). */
export interface ProbeGl {
  readonly TEXTURE_2D: number;
  readonly RGBA: number;
  readonly UNSIGNED_BYTE: number;
  readonly NO_ERROR: number;
  /** Only on WebGL2 (the engine's own version test). */
  readonly PIXEL_PACK_BUFFER?: number;
  isContextLost(): boolean;
  createTexture(): unknown;
  bindTexture(target: number, tex: unknown): void;
  texImage2D(target: number, level: number, internalformat: number, width: number, height: number, border: number, format: number, type: number, pixels: ArrayBufferView | null): void;
  deleteTexture(tex: unknown): void;
  getError(): number;
  getExtension(name: 'WEBGL_lose_context'): { loseContext(): void } | null;
}

export interface ProbeCanvas {
  getContext(type: 'webgl2' | 'webgl', attrs?: Record<string, unknown>): ProbeGl | null;
}

export interface GlProbeEnv {
  /** A throwaway DOM canvas. */
  canvas(): ProbeCanvas;
  /** A throwaway OffscreenCanvas, or null when the browser has none. */
  offscreen: ((w: number, h: number) => ProbeCanvas) | null;
}

/** The engine's context attributes (xr.js `iA`). */
const GL_ATTRS = { preserveDrawingBuffer: true };

/**
 * Make the contexts the way 8th Wall does, try one texture, release them all.
 * Never throws (a throw becomes `threw`).
 */
export function probeXr8Gl(env: GlProbeEnv): Xr8GlFacts {
  const facts: Xr8GlFacts = { draw: 0, drawLost: false, offscreen: 'none', compute: false, texture: false, threw: null };
  const made: ProbeGl[] = [];
  const get = (c: ProbeCanvas, type: 'webgl2' | 'webgl'): ProbeGl | null => {
    const ctx = c.getContext(type, GL_ATTRS);
    if (ctx) made.push(ctx);
    return ctx;
  };
  try {
    const drawCanvas = env.canvas();
    const draw = get(drawCanvas, 'webgl2') ?? get(drawCanvas, 'webgl');
    if (draw === null) return facts;
    facts.draw = draw.PIXEL_PACK_BUFFER ? 2 : 1;
    facts.drawLost = draw.isContextLost();
    if (env.offscreen !== null) {
      try {
        const o = env.offscreen(0, 0);
        facts.offscreen = get(o, 'webgl2') ? 'webgl2' : get(o, 'webgl') ? 'webgl1' : 'none';
      } catch {
        facts.offscreen = 'none';
      }
    }
    const version = facts.draw === 2 ? 'webgl2' : 'webgl';
    const computeCanvas = (): ProbeCanvas =>
      computeCanvasKind(facts.offscreen) === 'offscreen' && env.offscreen !== null ? env.offscreen(0, 0) : env.canvas();
    let compute = get(computeCanvas(), version);
    if (compute === null || compute.isContextLost()) compute = get(computeCanvas(), version); // the engine retries once
    if (compute === null || compute.isContextLost()) return facts;
    facts.compute = true;
    const tex = compute.createTexture();
    if (tex !== null && tex !== undefined) {
      compute.bindTexture(compute.TEXTURE_2D, tex);
      compute.texImage2D(compute.TEXTURE_2D, 0, compute.RGBA, 1, 1, 0, compute.RGBA, compute.UNSIGNED_BYTE, new Uint8Array(4));
      facts.texture = compute.getError() === compute.NO_ERROR;
      compute.bindTexture(compute.TEXTURE_2D, null);
      compute.deleteTexture(tex);
    }
    return facts;
  } catch (e) {
    facts.threw = e instanceof Error ? e.message : String(e);
    return facts;
  } finally {
    // Free every context now: a page has a small budget of live WebGL contexts
    // and 8th Wall is about to make two of its own.
    for (const ctx of made) {
      try { ctx.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* best effort */ }
    }
  }
}

/** The real browser environment for probeXr8Gl, or null outside a browser. */
export function browserGlEnv(): GlProbeEnv | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const Off = (globalThis as { OffscreenCanvas?: new (w: number, h: number) => ProbeCanvas }).OffscreenCanvas;
  return {
    canvas: () => document.createElement('canvas') as unknown as ProbeCanvas,
    offscreen: typeof Off === 'function' ? (w, h) => new Off(w, h) : null,
  };
}

/* ── 2. PAGE ───────────────────────────────────────────────────────────── */

export interface Xr8PageFacts {
  /** Our face xr.js <script> (xr8Session.loadXr8, `data-beamwall-xr8`) is on the page. */
  ownScript: boolean;
  /** The world engine's xr.js <script> (lib/world/xr8World.ts, `data-beamwall-world`). */
  worldScript: boolean;
  /** Some xr.js has already defined window.XR (it does so before setting XR8). */
  xrDefined: boolean;
  /** window.XR8 exists. */
  xr8Defined: boolean;
  /** The booth's world page (`?ar=…`): the world engine owns 8th Wall there. */
  worldPage: boolean;
}

/** null = the face engine may load / use 8th Wall here; else why not. */
export function decideXr8Page(f: Xr8PageFacts): string | null {
  if (f.worldScript) return '8th Wall world engine already on this page';
  if (f.worldPage) return '8th Wall world engine owns this page (?ar=)';
  // Ours is the only xr.js that may already be here: anything else is someone else's engine.
  if ((f.xrDefined || f.xr8Defined) && !f.ownScript) return 'another 8th Wall engine is already on this page';
  return null;
}

/** Read the page facts. `worldPage` comes from the caller (the URL rule lives in lib/world/arSession). */
export function readXr8Page(worldPage: boolean): Xr8PageFacts {
  const has = (sel: string): boolean => {
    try {
      return typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector(sel) !== null;
    } catch {
      return false;
    }
  };
  const w = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : null;
  return {
    ownScript: has('script[data-beamwall-xr8]'),
    worldScript: has('script[data-beamwall-world]'),
    xrDefined: w !== null && 'XR' in w,
    xr8Defined: w !== null && w.XR8 !== undefined,
    worldPage,
  };
}
