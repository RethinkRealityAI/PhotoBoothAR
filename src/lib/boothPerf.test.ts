import { describe, expect, it } from 'vitest';
import {
  PERF_MAX_RUNS, PERF_SWITCHES, PERF_URL_PARAM, activePerfChoice, addPerfRun, applyPerfChoice, describePerfSetup,
  parsePerfRuns, perfModeOf, perfPanelEnabled, perfRunsText, perfSwitchesFor, pictureStretch, readPerfRun,
  type PerfRun, type PerfSwitch,
} from './boothPerf';
import { parseCameraTuning } from './cameraTuning';
import { resolveBoothFpsCap } from './frameBudget';
import { parseFrameLock } from './faceEngine/engineSelect';
import { readMaxFacesOverride } from './faceEngine/multiFace';
import { worldLightFrom } from './world/lightEstimate';
import { WORLD_CAM_HIGH, worldCameraFrom, worldCameraPlan, worldPixelRatio } from './world/worldCamera';

const sw = (id: string): PerfSwitch => {
  const s = PERF_SWITCHES.find((x) => x.id === id);
  if (!s) throw new Error(`no switch ${id}`);
  return s;
};

const run = (over: Partial<PerfRun> = {}): PerfRun => ({
  at: 1, mode: 'face', setup: 'As guests get it today', seconds: 8,
  pictureFps: 30, screenFps: 30, cameraFps: 30, gapP50: 33, gapP95: 40, gapMax: 55, stutters: 0,
  lagMs: 12, delayMs: 90, fallbacks: 0, source: 'tracked', sourceW: 1080, sourceH: 1920, cameraW: 1080, cameraH: 1920,
  stretch: 1.5, stretchLimit: 'preview', sharpness: 120, brightness: 110, exposureMs: 10,
  ...over,
});

describe('perf panel flag', () => {
  it('is on with ?perf and off without it or with perf=0', () => {
    expect(perfPanelEnabled('?perf')).toBe(true);
    expect(perfPanelEnabled('?ar=x&perf=1')).toBe(true);
    expect(perfPanelEnabled('')).toBe(false);
    expect(perfPanelEnabled('?perf=0')).toBe(false);
    expect(perfPanelEnabled('?performance=1')).toBe(false);
  });

  it('does not change what the AR page asks the camera for', () => {
    expect(worldCameraPlan(`?ar=x&${PERF_URL_PARAM}`)).toEqual(worldCameraPlan('?ar=x'));
  });

  it('tells the AR page from the face booth', () => {
    expect(perfModeOf('?ar=a7f4&perf')).toBe('world');
    expect(perfModeOf('?perf')).toBe('face');
  });
});

describe('switches', () => {
  it('have unique ids, at least two choices and a hint', () => {
    const ids = PERF_SWITCHES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of PERF_SWITCHES) {
      expect(s.choices.length).toBeGreaterThanOrEqual(2);
      expect(s.modes.length).toBeGreaterThan(0);
      expect(s.hint.length).toBeGreaterThan(20);
    }
  });

  it('split by mode: no face-only switch on the AR page and the reverse', () => {
    const world = perfSwitchesFor('world').map((s) => s.id);
    const face = perfSwitchesFor('face').map((s) => s.id);
    expect(world).toEqual(['wcam', 'wcamfps', 'wdpr', 'wlight', 'fps']);
    expect(face).toEqual(['lock', 'cam', 'fps', 'aa', 'faces', 'ears', 'engine']);
  });

  it('keep the panel on and the rest of the URL when a choice is applied', () => {
    const out = applyPerfChoice('?ar=a7f42759&perf', sw('wcam').choices[1]);
    const p = new URLSearchParams(out);
    expect(p.get('ar')).toBe('a7f42759');
    expect(p.get('wcam')).toBe('960x720');
    expect(perfPanelEnabled(out)).toBe(true);
    // Back to the engine's own request: the flag is gone again.
    expect(new URLSearchParams(applyPerfChoice(out, sw('wcam').choices[0])).has('wcam')).toBe(false);
  });

  it('turn the panel on when applied to a URL without it', () => {
    expect(perfPanelEnabled(applyPerfChoice('', sw('fps').choices[1]))).toBe(true);
  });

  it('write flags the booth really reads', () => {
    // AR camera + size (lib/world/worldCamera.ts)
    expect(worldCameraPlan(applyPerfChoice('', sw('wcam').choices[0])).ask).toEqual({ size: [1280, 960], fps: null });
    expect(sw('wcam').choices[0].label).toBe(`${WORLD_CAM_HIGH[0]}×${WORLD_CAM_HIGH[1]}`);
    expect(worldCameraFrom(applyPerfChoice('', sw('wcam').choices[1]))).toEqual({ size: [960, 720], fps: null });
    expect(worldCameraPlan(applyPerfChoice('', sw('wcam').choices[2]))).toMatchObject({ ask: null, tier: 'engine' });
    expect(worldCameraFrom(applyPerfChoice('', sw('wcamfps').choices[1]))).toEqual({ size: null, fps: 30 });
    expect(worldCameraFrom(applyPerfChoice('', sw('wcamfps').choices[2]))).toEqual({ size: null, fps: 60 });
    expect(worldPixelRatio(applyPerfChoice('', sw('wdpr').choices[2]), 3)).toBe(1);
    expect(worldPixelRatio(applyPerfChoice('', sw('wdpr').choices[1]), 3)).toBe(1.5);
    expect(worldLightFrom(applyPerfChoice('', sw('wlight').choices[1]))).toBe(false);
    // Drawing limit (lib/frameBudget.ts)
    expect(resolveBoothFpsCap(applyPerfChoice('', sw('fps').choices[0]))).toBe(30);
    expect(resolveBoothFpsCap(applyPerfChoice('', sw('fps').choices[1]))).toBe(60);
    expect(resolveBoothFpsCap(applyPerfChoice('', sw('fps').choices[2]))).toBe(0);
    // Frame-lock (lib/faceEngine/engineSelect.ts)
    expect(parseFrameLock(new URLSearchParams(applyPerfChoice('', sw('lock').choices[0])).get('framelock'))).toBe(true);
    expect(parseFrameLock(new URLSearchParams(applyPerfChoice('', sw('lock').choices[1])).get('framelock'))).toBe(false);
    // Faces (lib/faceEngine/multiFace.ts)
    expect(readMaxFacesOverride(applyPerfChoice('', sw('faces').choices[1]))).toBe(1);
    // Camera (lib/cameraTuning.ts): the first choice clears a remembered tune.
    expect(parseCameraTuning(applyPerfChoice('?cam=1280x720', sw('cam').choices[0]))).toEqual({ tuning: null, clear: true });
    const hd = parseCameraTuning(applyPerfChoice('?camtune=off', sw('cam').choices[2]));
    expect(hd.clear).toBe(false);
    expect(hd.tuning?.size).toEqual({ w: 1280, h: 720 });
    expect(hd.tuning?.fps).toBe(60);
  });

  it('show the choice in force from the URL', () => {
    expect(activePerfChoice(sw('wcam'), '?ar=x&perf')).toBe(0);
    expect(activePerfChoice(sw('wcam'), '?ar=x&wcam=960x720')).toBe(1);
    expect(activePerfChoice(sw('wcam'), '?ar=x&wcam=engine')).toBe(2);
    expect(activePerfChoice(sw('cam'), '?cam=1280x720&camfps=60')).toBe(2);
    expect(activePerfChoice(sw('cam'), '?cam=1280x720&camfps=30')).toBe(1);
    expect(activePerfChoice(sw('cam'), '?camtune=off')).toBe(0);
    expect(activePerfChoice(sw('fps'), '?fps=0')).toBe(2);
    expect(activePerfChoice(sw('aa'), '?aa=0')).toBe(1);
  });

  it('show frame-lock and the tracker from what is really running', () => {
    expect(activePerfChoice(sw('lock'), '', { frameLock: false })).toBe(1);
    expect(activePerfChoice(sw('lock'), '?framelock=0', { frameLock: true })).toBe(0);
    expect(activePerfChoice(sw('engine'), '?faceEngine=xr8', { engine: 'mediapipe' })).toBe(1);
    expect(activePerfChoice(sw('engine'), '', { engine: 'hybrid' })).toBe(0);
  });

  it('describe a setup by what differs from today', () => {
    expect(describePerfSetup('world', '?ar=x&perf')).toBe('As guests get it today');
    expect(describePerfSetup('world', '?ar=x&wcam=960x720&wdpr=1')).toBe('AR camera: 960×720 · AR drawing size: ×1');
    expect(describePerfSetup('face', '?perf', { frameLock: false, engine: 'xr8' })).toBe('Picture behind the Prop: Live camera');
    // A face-only flag on the AR page is not part of its setup.
    expect(describePerfSetup('world', '?ar=x&aa=0')).toBe('As guests get it today');
  });
});

describe('pictureStretch', () => {
  // A 1080×2400 phone screen: 360×800 CSS at 3×, stage filling it.
  const stage = [360, 800, 3] as const;

  it('Samsung Internet in AR: a 480×640 camera is the limit and is stretched hard', () => {
    const s = pictureStretch(480, 640, 720, 1280, ...stage);
    expect(s?.limit).toBe('camera');
    expect(s?.factor).toBeCloseTo(2 * 1.875, 3);
  });

  it('960×720 (portrait 720×960) is still the limit, by less', () => {
    const s = pictureStretch(720, 960, 720, 1280, ...stage);
    expect(s?.limit).toBe('camera');
    expect(s?.factor).toBeCloseTo((1280 / 960) * 1.875, 3);
  });

  it('from 1280×960 up the preview canvas is the limit, so a bigger camera adds nothing on screen', () => {
    const a = pictureStretch(960, 1280, 720, 1280, ...stage);
    const b = pictureStretch(1080, 1920, 720, 1280, ...stage);
    expect(a).toEqual({ factor: 1.875, limit: 'preview' });
    expect(b).toEqual({ factor: 1.875, limit: 'preview' });
  });

  it('never reports less than pixel for pixel (a small window showing a big picture)', () => {
    expect(pictureStretch(480, 640, 720, 1280, 360, 640, 1)).toEqual({ factor: 1, limit: 'camera' });
    expect(pictureStretch(1080, 1920, 720, 1280, 360, 640, 1)).toEqual({ factor: 1, limit: 'preview' });
  });

  it('is null without sizes', () => {
    expect(pictureStretch(0, 0, 720, 1280, ...stage)).toBeNull();
    expect(pictureStretch(480, 640, 720, 1280, 0, 0, 3)).toBeNull();
  });
});

describe('readPerfRun', () => {
  it('calls a full-rate run smooth', () => {
    expect(readPerfRun(run())).toBe('Smooth: 30 pictures a second, no stutter to speak of.');
  });

  it('names face tracking when the tracked picture trails the camera', () => {
    expect(readPerfRun(run({ pictureFps: 14, cameraFps: 30 })))
      .toBe('The picture behind the Prop updates 14 a second while the camera gives 30: it waits for face tracking.');
  });

  it('names AR tracking on the AR page', () => {
    expect(readPerfRun(run({ mode: 'world', source: 'world', pictureFps: 18, cameraFps: 30 })))
      .toBe('AR tracking draws 18 a second while the camera gives 30.');
  });

  it('names the phone when even the live camera is not kept up with', () => {
    expect(readPerfRun(run({ source: 'live', pictureFps: 20, cameraFps: 30 })))
      .toBe('The booth draws 20 a second while the camera gives 30: the phone is busy.');
  });

  it('puts a slow camera first and says when it is the dark', () => {
    expect(readPerfRun(run({ pictureFps: 14, cameraFps: 15, exposureMs: 66 })))
      .toBe('The camera itself gives only 15 pictures a second (each takes 66 ms of light: a dark room).');
    expect(readPerfRun(run({ pictureFps: 14, cameraFps: 15, exposureMs: null })))
      .toBe('The camera itself gives only 15 pictures a second.');
  });

  it('reports stutter and a small camera picture', () => {
    const text = readPerfRun(run({
      mode: 'world', source: 'world', stutters: 9, gapMax: 240, cameraW: 480, cameraH: 640, stretch: 3.75, stretchLimit: 'camera',
    }));
    expect(text).toBe('9 stutters in 8 s (longest gap 240 ms). Soft picture: real detail is stretched ×3.8 on screen, because the camera picture is only 480×640.');
  });

  it('reports tracking stalls, each a visible jump to the live camera', () => {
    expect(readPerfRun(run({ fallbacks: 1 })))
      .toBe('Face tracking stalled 1 time, and each time the picture jumped to the live camera and back.');
    expect(readPerfRun(run({ fallbacks: 3 }))).toContain('stalled 3 times');
    expect(readPerfRun(run({ mode: 'world', source: 'world', fallbacks: null })))
      .toBe('Smooth: 30 pictures a second, no stutter to speak of.');
  });

  it('says so when nothing was drawn', () => {
    expect(readPerfRun(run({ pictureFps: null }))).toBe('No picture was drawn during the run.');
    expect(readPerfRun(run({ pictureFps: 0 }))).toBe('No picture was drawn during the run.');
  });
});

describe('stored runs', () => {
  it('round-trip and drop what is not a run', () => {
    const stored = JSON.stringify([run({ at: 5 }), { nope: true }, null, 7]);
    expect(parsePerfRuns(stored).map((r) => r.at)).toEqual([5]);
    expect(parsePerfRuns('not json')).toEqual([]);
    expect(parsePerfRuns('{"a":1}')).toEqual([]);
    expect(parsePerfRuns(null)).toEqual([]);
  });

  it('keep the newest PERF_MAX_RUNS', () => {
    let runs: PerfRun[] = [];
    for (let i = 0; i < PERF_MAX_RUNS + 3; i++) runs = addPerfRun(runs, run({ at: i }));
    expect(runs.length).toBe(PERF_MAX_RUNS);
    expect(runs[0].at).toBe(3);
    expect(runs[runs.length - 1].at).toBe(PERF_MAX_RUNS + 2);
  });

  it('copy as readable text', () => {
    const text = perfRunsText([run({ pictureFps: 14, setup: 'Camera: HD 720p' })], 'SM-F966W');
    expect(text).toContain('Booth performance test · SM-F966W');
    expect(text).toContain('1. [Selfie] Camera: HD 720p');
    expect(text).toContain('picture 14/s · drawn 30/s · camera 30/s');
    expect(text).toContain('it waits for face tracking');
    expect(text).toContain('tracking stalls 0');
  });
});
