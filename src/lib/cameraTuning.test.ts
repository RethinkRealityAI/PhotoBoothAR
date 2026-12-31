import { describe, expect, it } from 'vitest';
import { platformCameraTuning,
  CAMERA_TUNING_STORAGE_KEY, EMPTY_TUNING, FrameWindow, TUNING_PRESETS, describeTuning, exposureConstraint,
  frameStats, isTuned, parseCameraTuning, pictureQuality, readClipTest, readLimit, readStillTest, resolveCameraTuning, tuningQuery,
  tuningVideoTier, type TuningStorage,
} from './cameraTuning';

function memStore(init: Record<string, string> = {}): TuningStorage & { data: Record<string, string> } {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = v; },
    removeItem: (k) => { delete data[k]; },
  };
}

describe('parseCameraTuning', () => {
  it('reads every knob', () => {
    const { tuning } = parseCameraTuning('?cam=1280x720&camfps=60&camev=-1&camshutter=120&camiso=1600');
    expect(tuning).toEqual({ size: { w: 1280, h: 720 }, fps: 60, ev: -1, shutter: 120, iso: 1600 });
  });
  it('accepts named sizes and portrait order', () => {
    expect(parseCameraTuning('cam=720p').tuning?.size).toEqual({ w: 1280, h: 720 });
    expect(parseCameraTuning('cam=4k').tuning?.size).toEqual({ w: 3840, h: 2160 });
    expect(parseCameraTuning('cam=1080x1920').tuning?.size).toEqual({ w: 1920, h: 1080 });
  });
  it('drops bad values one by one, never the rest', () => {
    const { tuning } = parseCameraTuning('cam=huge&camfps=1000&camev=-1');
    expect(tuning).toEqual({ ...EMPTY_TUNING, ev: -1 });
  });
  it('is null with nothing tuned, and reads camtune=off as clear', () => {
    expect(parseCameraTuning('?faceEngine=xr8')).toEqual({ tuning: null, clear: false });
    expect(parseCameraTuning('?camtune=off&cam=720')).toEqual({ tuning: null, clear: true });
  });
});

describe('resolveCameraTuning', () => {
  it('remembers a URL override for the tab and reuses it without the URL', () => {
    const s = memStore();
    const t = resolveCameraTuning('?camfps=60', s);
    expect(t?.fps).toBe(60);
    expect(s.data[CAMERA_TUNING_STORAGE_KEY]).toBe('camfps=60');
    expect(resolveCameraTuning('', s)?.fps).toBe(60);
  });
  it('camtune=off forgets it', () => {
    const s = memStore({ [CAMERA_TUNING_STORAGE_KEY]: 'camfps=60' });
    expect(resolveCameraTuning('?camtune=off', s)).toBeNull();
    expect(resolveCameraTuning('', s)).toBeNull();
  });
  it('survives a storage that throws', () => {
    const bad: TuningStorage = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => {} };
    expect(resolveCameraTuning('?camev=-1', bad)?.ev).toBe(-1);
    expect(resolveCameraTuning('', bad)).toBeNull();
    expect(resolveCameraTuning('', null)).toBeNull();
  });
});

describe('tuningQuery', () => {
  it('round-trips every preset', () => {
    for (const pr of TUNING_PRESETS) {
      const q = tuningQuery(pr.tuning);
      expect(q === '' ? null : parseCameraTuning(q).tuning).toEqual(isTuned(pr.tuning) ? pr.tuning : null);
    }
  });
});

describe('tuningVideoTier', () => {
  it('falls back to the booth default', () => {
    expect(tuningVideoTier(EMPTY_TUNING)).toEqual({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } });
    expect(tuningVideoTier({ ...EMPTY_TUNING, fps: 60, size: { w: 1280, h: 720 } }))
      .toEqual({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } });
  });
});

describe('exposureConstraint', () => {
  const android = {
    exposureMode: ['manual', 'continuous'],
    exposureCompensation: { min: -2, max: 2, step: 1 / 6 },
    exposureTime: { min: 1, max: 1250 },
    iso: { min: 50, max: 3200 },
  };
  it('does nothing when no exposure knob is set', () => {
    expect(exposureConstraint({ ...EMPTY_TUNING, fps: 60 }, android)).toEqual({ set: null, note: null });
  });
  it('builds a manual shutter in 100 µs units with a default ISO', () => {
    expect(exposureConstraint({ ...EMPTY_TUNING, shutter: 60 }, android).set)
      .toEqual({ exposureMode: 'manual', exposureTime: 166.7, iso: 800 });
  });
  it('clamps shutter and ISO to the camera', () => {
    const { set } = exposureConstraint({ ...EMPTY_TUNING, shutter: 4000, iso: 12800 }, { ...android, exposureTime: { min: 10, max: 1250 } });
    expect(set).toEqual({ exposureMode: 'manual', exposureTime: 10, iso: 3200 });
  });
  it('rounds exposure compensation to the camera step and keeps auto-exposure on', () => {
    expect(exposureConstraint({ ...EMPTY_TUNING, ev: -1 }, android).set).toEqual({ exposureCompensation: -1, exposureMode: 'continuous' });
    expect(exposureConstraint({ ...EMPTY_TUNING, ev: -4 }, android).set?.exposureCompensation).toBe(-2);
  });
  it('says why when the camera offers no such control (iPhone)', () => {
    expect(exposureConstraint({ ...EMPTY_TUNING, shutter: 60 }, {}).note).toMatch(/manual shutter/);
    expect(exposureConstraint({ ...EMPTY_TUNING, ev: -1 }, null).note).toMatch(/compensation/);
  });
});

describe('describeTuning', () => {
  it('reads plainly', () => {
    expect(describeTuning(null)).toBe('booth default');
    expect(describeTuning({ ...EMPTY_TUNING, size: { w: 1280, h: 720 }, fps: 60 })).toBe('1280×720 @60');
    expect(describeTuning({ ...EMPTY_TUNING, shutter: 60 })).toBe('1920×1080 @30 · 1/60 s ISO 800');
    expect(describeTuning({ ...EMPTY_TUNING, ev: -1 })).toBe('1920×1080 @30 · EV -1');
  });
});

describe('frameStats', () => {
  it('reads a steady 30 fps', () => {
    const t = Array.from({ length: 31 }, (_, i) => i * (1000 / 30));
    const s = frameStats(t)!;
    expect(s.fps).toBeCloseTo(30, 5);
    expect(s.janks).toBe(0);
    expect(s.stutterShare).toBe(0);
  });
  it('counts a 200 ms hitch as one jank', () => {
    const t: number[] = [];
    let at = 0;
    for (let i = 0; i < 30; i++) { t.push(at); at += i === 15 ? 200 : 33; }
    const s = frameStats(t)!;
    expect(s.janks).toBe(1);
    expect(s.max).toBe(200);
    expect(s.stutterShare).toBeGreaterThan(0.15);
  });
  it('needs three frames', () => {
    expect(frameStats([0, 33])).toBeNull();
  });
  it('FrameWindow keeps only the window', () => {
    const w = new FrameWindow(1000);
    for (let i = 0; i <= 90; i++) w.push(i * (1000 / 30));
    expect(w.stats()!.fps).toBeCloseTo(30, 0);
    w.clear();
    expect(w.stats()).toBeNull();
  });
});

describe('pictureQuality', () => {
  const pic = (w: number, h: number, f: (x: number, y: number) => number) => {
    const a = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = f(x, y); const i = (y * w + x) * 4;
      a[i] = v; a[i + 1] = v; a[i + 2] = v; a[i + 3] = 255;
    }
    return a;
  };
  it('a flat picture has no sharpness', () => {
    expect(pictureQuality(pic(16, 16, () => 120), 16, 16)).toEqual({ brightness: expect.closeTo(120, 3), sharpness: 0 });
  });
  it('hard edges are sharper than a smooth ramp of the same range', () => {
    const edges = pictureQuality(pic(32, 32, (x) => (x % 2 ? 255 : 0)), 32, 32);
    const ramp = pictureQuality(pic(32, 32, (x) => Math.round((x / 31) * 255)), 32, 32);
    expect(edges.sharpness).toBeGreaterThan(ramp.sharpness * 100);
  });
  it('is safe on an empty or short buffer', () => {
    expect(pictureQuality([], 0, 0)).toEqual({ brightness: 0, sharpness: 0 });
    expect(pictureQuality([1, 2], 4, 4)).toEqual({ brightness: 0, sharpness: 0 });
  });
});

describe('readLimit', () => {
  it('blames a dark camera', () => {
    expect(readLimit({ asked: 30, delivered: 15, brightness: 40 })).toMatch(/slowed to 15 fps .* dark/);
  });
  it('a short reported exposure rules out the dark; a long one names it', () => {
    expect(readLimit({ asked: 30, delivered: 20, brightness: 40, exposureMs: 5 })).toMatch(/more than it gives/);
    expect(readLimit({ asked: 30, delivered: 15, brightness: 150, exposureMs: 66 })).toMatch(/dark/);
  });
  it('blames the size when bright but short', () => {
    expect(readLimit({ asked: 60, delivered: 30, brightness: 150 })).toMatch(/more than it gives/);
  });
  it('blames the page when the camera keeps up', () => {
    expect(readLimit({ asked: 30, delivered: 30, brightness: 150, drawn: 18 })).toMatch(/processor/);
  });
  it('is smooth otherwise', () => {
    expect(readLimit({ asked: 30, delivered: 29.5, brightness: 150, drawn: 29 })).toMatch(/^Smooth/);
  });
});

describe('readClipTest', () => {
  const base = { mime: 'video/mp4', drawnFps: 30, recordedFps: 30, cameraBefore: 30, cameraDuring: 30, lagMs: 10, bitrate: 5e6 };
  it('names dropped frames, a slowed camera, a hitch, or a clean clip', () => {
    expect(readClipTest({ ...base, recordedFps: 18 })).toMatch(/18 fps of the 30 drawn/);
    expect(readClipTest({ ...base, cameraDuring: 20 })).toMatch(/from 30 to 20/);
    expect(readClipTest({ ...base, lagMs: 240 })).toMatch(/240 ms/);
    expect(readClipTest(base)).toMatch(/^Recording is clean: 30 fps/);
    expect(readClipTest({ ...base, recordedFps: null })).toMatch(/clean/);
  });
});

describe('readStillTest', () => {
  const base = { width: 4000, height: 3000, videoWidth: 1920, videoHeight: 1080, tookMs: 420, previewGapMs: 600, stillSharpness: 300, videoSharpness: 100 };
  it('compares size, sharpness and the cost to the live picture', () => {
    expect(readStillTest(base)).toBe('A real still is 5.8x the pixels of a video frame and 3.0x sharper; it took 420 ms but the live picture froze 600 ms.');
    expect(readStillTest({ ...base, width: 1920, height: 1080, stillSharpness: 100, previewGapMs: 40 }))
      .toBe('A real still is no more pixels than a video frame and about as sharp; it took 420 ms and the live picture kept moving.');
  });
});

describe('platformCameraTuning', () => {
  it('asks for the whole 4:3 sensor, as tall as the usual picture', () => {
    const t = platformCameraTuning(null, 8)!;
    expect(tuningVideoTier(t)).toEqual({ width: { ideal: 1920 }, height: { ideal: 1440 }, frameRate: { ideal: 30 } });
    expect(platformCameraTuning(null, undefined)?.size).toEqual({ w: 1920, h: 1440 }); // iPhone reports no memory
  });
  it("leaves a tester's size and a small phone alone", () => {
    const own = { ...EMPTY_TUNING, size: { w: 1280, h: 720 } };
    expect(platformCameraTuning(own, 8)).toBe(own);
    expect(platformCameraTuning(null, 2)).toBeNull();
    expect(platformCameraTuning({ ...EMPTY_TUNING, ev: -1 }, 8)).toMatchObject({ ev: -1, size: { w: 1920, h: 1440 } });
  });
});
