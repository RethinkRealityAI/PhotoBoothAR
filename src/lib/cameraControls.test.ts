import { describe, expect, it } from 'vitest';
import { nativeExposure, nativeZoom, setCameraControls } from './cameraControls';

const OPENED = { width: { ideal: 1920 }, height: { ideal: 1080 } };

/** `family`: Chromium refuses controls mixed with sizes; Safari takes them. */
function fakeTrack(family: 'chromium' | 'safari', caps: Record<string, unknown> = {}, refuse: (c: Record<string, unknown>) => boolean = () => false) {
  let constraints: Record<string, unknown> = { ...OPENED };
  const applied: Record<string, unknown>[] = [];
  const track = {
    readyState: 'live',
    getCapabilities: () => caps,
    getSettings: () => ({}),
    getConstraints: () => constraints,
    applyConstraints: async (c: Record<string, unknown>) => {
      await Promise.resolve();
      if (family === 'chromium' && 'width' in c) throw new Error('Mixing ImageCapture and non-ImageCapture constraints');
      if (refuse((c.advanced as Record<string, unknown>[])[0])) throw new Error('refused');
      constraints = c;
      applied.push(c);
    },
  } as unknown as MediaStreamTrack;
  return { track, applied };
}

describe('setCameraControls', () => {
  it('sends the controls alone on Chromium, which refuses them mixed with a size', async () => {
    const t = fakeTrack('chromium');
    expect(await setCameraControls(t.track, { torch: true })).toBe(true);
    expect(t.applied).toEqual([{ advanced: [{ torch: true }] }]);
  });

  it('passes the opening size back where the browser takes both, every time', async () => {
    const t = fakeTrack('safari');
    await setCameraControls(t.track, { zoom: 2 });
    await setCameraControls(t.track, { zoom: 3 });
    expect(t.applied.at(-1)).toEqual({ ...OPENED, advanced: [{ zoom: 3 }] });
  });

  it('keeps zoom and exposure when the light goes on and off', async () => {
    const t = fakeTrack('chromium', { exposureMode: ['manual', 'continuous'] });
    await setCameraControls(t.track, { zoom: 2 });
    await setCameraControls(t.track, { exposureCompensation: -0.6 });
    await setCameraControls(t.track, { torch: true });
    await setCameraControls(t.track, { torch: false });
    expect(t.applied.at(-1)).toEqual({
      advanced: [{ zoom: 2, exposureCompensation: -0.6, torch: false, exposureMode: 'continuous' }],
    });
  });

  it('merges a fast pinch: the last value always lands, without a request for each', async () => {
    const t = fakeTrack('chromium');
    const all = [1.1, 1.4, 1.8, 2.2, 2.6].map((zoom) => setCameraControls(t.track, { zoom }));
    await Promise.all(all);
    expect(t.applied.at(-1)).toEqual({ advanced: [{ zoom: 2.6 }] });
    expect(t.applied.length).toBeLessThan(5);
  });

  it('drops a refused value so the next request still works', async () => {
    const t = fakeTrack('chromium', {}, (s) => s.torch === true);
    await setCameraControls(t.track, { zoom: 2 });
    expect(await setCameraControls(t.track, { torch: true })).toBe(false);
    expect(await setCameraControls(t.track, { zoom: 3 })).toBe(true);
    expect(t.applied.at(-1)).toEqual({ advanced: [{ zoom: 3 }] });
  });

  it('does nothing on a dead or missing track', async () => {
    expect(await setCameraControls(null, { zoom: 2 })).toBe(false);
    expect(await setCameraControls({ readyState: 'ended' } as MediaStreamTrack, { zoom: 2 })).toBe(false);
  });
});

describe('what a camera offers', () => {
  it('reads factor and percent zoom scales with 1x in the right place', () => {
    expect(nativeZoom(fakeTrack('safari', { zoom: { min: 0.6, max: 8, step: 0.1 } }).track)?.oneX).toBe(1);
    expect(nativeZoom(fakeTrack('safari', { zoom: { min: 100, max: 400, step: 10 } }).track)?.oneX).toBe(100);
    expect(nativeZoom(fakeTrack('safari', {}).track)).toBeNull();
    expect(nativeZoom(fakeTrack('safari', { zoom: { min: 1, max: 1 } }).track)).toBeNull();
  });
  it('needs an exposure range that includes 0', () => {
    expect(nativeExposure(fakeTrack('safari', { exposureCompensation: { min: -2, max: 2, step: 0.1 } }).track)).toEqual({ min: -2, max: 2, step: 0.1 });
    expect(nativeExposure(fakeTrack('safari', {}).track)).toBeNull();
  });
});
