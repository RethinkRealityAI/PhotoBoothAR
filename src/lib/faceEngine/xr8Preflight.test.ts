import { describe, it, expect } from 'vitest';
import {
  computeCanvasKind, decideXr8Gl, decideXr8Page, probeXr8Gl,
  type GlProbeEnv, type ProbeCanvas, type ProbeGl, type Xr8GlFacts, type Xr8PageFacts,
} from './xr8Preflight';

/* ── fake WebGL ── */
interface World {
  /** What a DOM canvas offers, per type. */
  dom: { webgl2: boolean; webgl: boolean };
  /** What an OffscreenCanvas offers (null = no OffscreenCanvas at all). */
  off: { webgl2: boolean; webgl: boolean } | null;
  lost?: boolean;
  texError?: boolean;
  throwOn?: 'dom';
}
function env(w: World) {
  const contexts: { type: string; on: 'dom' | 'off'; released: boolean }[] = [];
  const mk = (type: 'webgl2' | 'webgl', on: 'dom' | 'off'): ProbeGl => {
    const rec = { type, on, released: false };
    contexts.push(rec);
    return {
      TEXTURE_2D: 1, RGBA: 2, UNSIGNED_BYTE: 3, NO_ERROR: 0,
      ...(type === 'webgl2' ? { PIXEL_PACK_BUFFER: 0x88eb } : {}),
      isContextLost: () => w.lost === true,
      createTexture: () => ({}),
      bindTexture: () => {},
      texImage2D: () => {},
      deleteTexture: () => {},
      getError: () => (w.texError ? 0x502 : 0),
      getExtension: () => ({ loseContext: () => { rec.released = true; } }),
    };
  };
  const canvas = (on: 'dom' | 'off', offers: { webgl2: boolean; webgl: boolean }): ProbeCanvas => {
    let taken: string | null = null; // a canvas keeps the first context type it gave out
    return {
      getContext: (type) => {
        if (on === 'dom' && w.throwOn === 'dom') throw new Error('blocked');
        if (taken !== null) return taken === type ? mk(type, on) : null;
        if (!offers[type]) return null;
        taken = type;
        return mk(type, on);
      },
    };
  };
  const e: GlProbeEnv = {
    canvas: () => canvas('dom', w.dom),
    offscreen: w.off === null ? null : () => canvas('off', w.off as { webgl2: boolean; webgl: boolean }),
  };
  return { e, contexts };
}

const FULL = { webgl2: true, webgl: true };

describe('probeXr8Gl mirrors 8th Wall 0.1.0 context creation', () => {
  it('a normal phone: WebGL2 draw + WebGL2 compute on OffscreenCanvas, texture ok -> pass', () => {
    const { e, contexts } = env({ dom: FULL, off: FULL });
    const f = probeXr8Gl(e);
    expect(f).toEqual({ draw: 2, drawLost: false, offscreen: 'webgl2', compute: true, texture: true, threw: null });
    expect(decideXr8Gl(f)).toEqual({ ok: true });
    expect(contexts.find((c) => c.on === 'off' && c.type === 'webgl2')).toBeTruthy();
    expect(contexts.every((c) => c.released)).toBe(true); // every probe context is freed
  });

  it('THE production crash: WebGL2 page, OffscreenCanvas offers WebGL1 only -> null compute -> fail', () => {
    const { e, contexts } = env({ dom: FULL, off: { webgl2: false, webgl: true } });
    const f = probeXr8Gl(e);
    expect(f.compute).toBe(false);
    expect(decideXr8Gl(f)).toEqual({ ok: false, reason: '8th Wall preflight: no WebGL2 compute context on OffscreenCanvas (offers webgl1)' });
    expect(contexts.every((c) => c.released)).toBe(true);
  });

  it('no OffscreenCanvas: the compute context comes from a DOM canvas, like the engine', () => {
    const f = probeXr8Gl(env({ dom: FULL, off: null }).e);
    expect(f).toMatchObject({ offscreen: 'none', compute: true });
    expect(decideXr8Gl(f).ok).toBe(true);
  });

  it('WebGL1-only browser is NOT failed (the engine runs on WebGL1)', () => {
    const f = probeXr8Gl(env({ dom: { webgl2: false, webgl: true }, off: { webgl2: false, webgl: true } }).e);
    expect(f).toMatchObject({ draw: 1, compute: true });
    expect(decideXr8Gl(f).ok).toBe(true);
  });

  it('no WebGL at all, a lost context, a failed upload, a throw: each fails with its own reason', () => {
    expect(decideXr8Gl(probeXr8Gl(env({ dom: { webgl2: false, webgl: false }, off: null }).e)))
      .toEqual({ ok: false, reason: '8th Wall preflight: no WebGL on this browser' });
    expect(decideXr8Gl(probeXr8Gl(env({ dom: FULL, off: FULL, lost: true }).e)))
      .toEqual({ ok: false, reason: '8th Wall preflight: WebGL context lost at start' });
    expect(decideXr8Gl(probeXr8Gl(env({ dom: FULL, off: FULL, texError: true }).e)))
      .toEqual({ ok: false, reason: '8th Wall preflight: WebGL texture upload failed' });
    expect(decideXr8Gl(probeXr8Gl(env({ dom: FULL, off: FULL, throwOn: 'dom' }).e)))
      .toEqual({ ok: false, reason: '8th Wall preflight: GL probe threw: blocked' });
  });

  it('computeCanvasKind follows the engine rule', () => {
    expect(computeCanvasKind('none')).toBe('dom');
    expect(computeCanvasKind('webgl1')).toBe('offscreen');
    expect(computeCanvasKind('webgl2')).toBe('offscreen');
  });

  it('decideXr8Gl names WebGL1 compute failures without a version suffix', () => {
    const f: Xr8GlFacts = { draw: 1, drawLost: false, offscreen: 'none', compute: false, texture: false, threw: null };
    expect(decideXr8Gl(f)).toEqual({ ok: false, reason: '8th Wall preflight: no WebGL compute context on canvas' });
  });
});

describe('decideXr8Page (one 8th Wall xr.js per page)', () => {
  const CLEAN: Xr8PageFacts = { ownScript: false, worldScript: false, xrDefined: false, xr8Defined: false, worldPage: false };
  it('a clean page, or our own earlier load, may use 8th Wall', () => {
    expect(decideXr8Page(CLEAN)).toBeNull();
    expect(decideXr8Page({ ...CLEAN, ownScript: true, xrDefined: true })).toBeNull(); // in flight
    expect(decideXr8Page({ ...CLEAN, ownScript: true, xrDefined: true, xr8Defined: true })).toBeNull(); // loaded
  });
  it('the world engine on the page, or the world (?ar=) page itself -> never load a second xr.js', () => {
    expect(decideXr8Page({ ...CLEAN, worldScript: true })).toBe('8th Wall world engine already on this page');
    expect(decideXr8Page({ ...CLEAN, worldPage: true })).toBe('8th Wall world engine owns this page (?ar=)');
  });
  it('window.XR / XR8 defined by an xr.js that is not ours -> never inject or drive it', () => {
    expect(decideXr8Page({ ...CLEAN, xrDefined: true })).toBe('another 8th Wall engine is already on this page');
    expect(decideXr8Page({ ...CLEAN, xr8Defined: true })).toBe('another 8th Wall engine is already on this page');
  });
});
