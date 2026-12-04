import { describe, it, expect, beforeEach } from 'vitest';
import {
  XR8_WARM_FILES, shouldWarmFaceEngine, runFaceEngineWarmup, warmFaceEngineOnce,
  _resetFaceEngineWarmup, type WarmDeps, type WarmFacts,
} from './warmup';
import { XR8_REQUIRED_FILES, _resetXr8FilesVerified, loadXr8 } from './xr8Session';
import { vi, afterEach } from 'vitest';
import { XR8_ENABLE_EARS } from './xr8Engine';

const PLATFORM: WarmFacts = { legacy: false, saveData: false, effectiveType: '4g', override: null };

describe('shouldWarmFaceEngine', () => {
  it('warms on a platform event', () => {
    expect(shouldWarmFaceEngine(PLATFORM)).toBe(true);
    expect(shouldWarmFaceEngine({ ...PLATFORM, effectiveType: null })).toBe(true);
    expect(shouldWarmFaceEngine({ ...PLATFORM, override: 'hybrid' })).toBe(true);
  });
  it('never on legacy, Save-Data, 2G, or a MediaPipe-only tab', () => {
    expect(shouldWarmFaceEngine({ ...PLATFORM, legacy: true })).toBe(false);
    expect(shouldWarmFaceEngine({ ...PLATFORM, saveData: true })).toBe(false);
    expect(shouldWarmFaceEngine({ ...PLATFORM, effectiveType: '2g' })).toBe(false);
    expect(shouldWarmFaceEngine({ ...PLATFORM, effectiveType: 'slow-2g' })).toBe(false);
    expect(shouldWarmFaceEngine({ ...PLATFORM, override: 'mediapipe' })).toBe(false);
  });
});

describe('XR8_WARM_FILES', () => {
  it('covers every file the booth cannot start 8th Wall without', () => {
    for (const f of XR8_REQUIRED_FILES) expect(XR8_WARM_FILES).toContain(f);
  });
  it('warms the ear model exactly when the engine runs with ears on', () => {
    expect(XR8_WARM_FILES.includes('resources/face-ear-model.tflite')).toBe(XR8_ENABLE_EARS);
  });
});

function deps(over: Partial<WarmDeps> = {}) {
  const fetched: string[] = [];
  let imports = 0;
  let t = 0;
  const d: WarmDeps = {
    fetchFile: async (u) => { fetched.push(u); },
    importEngine: async () => { imports += 1; },
    now: () => (t += 100),
    ...over,
  };
  return { d, fetched, imports: () => imports };
}

describe('runFaceEngineWarmup', () => {
  it('fetches every file in order, one at a time, then loads the engine chunk', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const { d, fetched, imports } = deps();
    const base = d.fetchFile;
    d.fetchFile = async (u) => {
      inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      await base(u);
      inFlight -= 1;
    };
    const r = await runFaceEngineWarmup(d, '/xr8/');
    expect(r.ok).toBe(true);
    expect(fetched).toEqual(XR8_WARM_FILES.map((f) => '/xr8/' + f));
    expect(maxInFlight).toBe(1);
    expect(imports()).toBe(1);
  });

  it('stops at the first failed file and never loads the chunk', async () => {
    const { d, fetched, imports } = deps({
      fetchFile: async (u) => { fetched.push(u); if (u.endsWith('xr-face.js')) throw new Error('Load failed'); },
    });
    const r = await runFaceEngineWarmup(d, '/xr8/');
    expect(r).toMatchObject({ ok: false, stage: 'file', file: 'xr-face.js', error: 'Load failed' });
    expect(fetched).toEqual(['/xr8/xr.js', '/xr8/xr-face.js']);
    expect(imports()).toBe(0);
  });

  it('reports a failed chunk import without throwing', async () => {
    const { d } = deps({ importEngine: async () => { throw new TypeError('Importing a module script failed.'); } });
    await expect(runFaceEngineWarmup(d)).resolves.toMatchObject({ ok: false, stage: 'chunk' });
  });
});

describe('warmFaceEngineOnce', () => {
  beforeEach(() => _resetFaceEngineWarmup());
  it('downloads once per page load however often the page mounts', async () => {
    const { d, fetched } = deps();
    const a = warmFaceEngineOnce(d);
    const b = warmFaceEngineOnce(d);
    expect(b).toBe(a);
    await a;
    await warmFaceEngineOnce(d);
    expect(fetched.length).toBe(XR8_WARM_FILES.length);
  });
});

describe('warm-up → booth handover', () => {
  afterEach(() => { vi.unstubAllGlobals(); _resetXr8FilesVerified(); });

  async function boothProbes(base: string): Promise<number> {
    vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('document', {
      querySelector: () => null,
      createElement: () => ({ addEventListener() {}, dataset: {} }),
      head: { appendChild() {} },
    });
    const probe = vi.fn(async () => ({ status: 200, headers: { get: () => 'application/octet-stream' } }));
    vi.stubGlobal('fetch', probe);
    await loadXr8(base, 30).catch(() => {});
    return probe.mock.calls.length;
  }

  it('a complete warm-up lets the booth skip its HEAD probes', async () => {
    await runFaceEngineWarmup(deps().d, '/ok/');
    expect(await boothProbes('/ok/')).toBe(0);
  });

  it('a failed warm-up leaves the probes in place', async () => {
    await runFaceEngineWarmup(deps({ fetchFile: async () => { throw new Error('Load failed'); } }).d, '/bad/');
    expect(await boothProbes('/bad/')).toBe(XR8_REQUIRED_FILES.length);
  });
});
