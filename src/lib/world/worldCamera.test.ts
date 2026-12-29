import { describe, expect, it, vi } from 'vitest';
import {
  describeVideoAsk, isCameraBusy, openWorldCamera, parseWorldCamMemo, tuneWorldConstraints, worldCameraFrom, worldCameraLearn, worldCameraPlan,
  worldPixelRatio, WORLD_CAM_BUSY_WAITS_MS, WORLD_CAM_GAIN, WORLD_CAM_HIGH, WORLD_CAM_LOW, WORLD_CAM_MEMO_DAYS, WORLD_CAM_SLOW_FPS,
  WORLD_DPR_DEFAULT, type WorldCamMemo,
} from './worldCamera';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

describe('worldCameraPlan', () => {
  it('asks for the big camera by default, raising only, and learns from the visit', () => {
    expect(worldCameraPlan('?ar=abc')).toEqual({
      ask: { size: [1280, 960], fps: null }, tier: 'high', raiseOnly: true, learn: true,
    });
    expect(WORLD_CAM_HIGH).toEqual([1280, 960]);
    // The same with the test panel on, on a phone with plenty of memory, and on iPhone (no memory figure).
    expect(worldCameraPlan('?ar=abc&perf', { memoryGb: 8 }).tier).toBe('high');
    expect(worldCameraPlan('', { memoryGb: null }).tier).toBe('high');
    expect(worldCameraPlan('', { memoryGb: 4 }).tier).toBe('high');
  });

  it('starts a low-memory phone on the smaller camera and does not second-guess it', () => {
    expect(worldCameraPlan('', { memoryGb: 2 })).toEqual({
      ask: { size: [WORLD_CAM_LOW[0], WORLD_CAM_LOW[1]], fps: null }, tier: 'low', raiseOnly: true, learn: false,
    });
    expect(worldCameraPlan('', { memoryGb: 1 }).tier).toBe('low');
    // A nonsense figure is not a low-memory phone.
    expect(worldCameraPlan('', { memoryGb: 0 }).tier).toBe('high');
    expect(worldCameraPlan('', { memoryGb: Number.NaN }).tier).toBe('high');
  });

  it('uses the smaller camera on a phone remembered as slow, and still measures it', () => {
    const memo: WorldCamMemo = { tier: 'low', fps: 12, at: NOW };
    expect(worldCameraPlan('', { memoryGb: 8, memo })).toEqual({
      ask: { size: [960, 720], fps: null }, tier: 'low', raiseOnly: true, learn: true,
    });
    // "The smaller one did not help" keeps the big camera.
    expect(worldCameraPlan('', { memo: { tier: 'high', fps: 12, at: NOW } }).tier).toBe('high');
  });

  it('lets a tester pick a size, the engine\'s own request, or a rate on top of the default', () => {
    expect(worldCameraPlan('?wcam=960x720', { memoryGb: 1 })).toEqual({
      ask: { size: [960, 720], fps: null }, tier: 'tester', raiseOnly: false, learn: false,
    });
    expect(worldCameraPlan('?wcam=engine')).toEqual({ ask: null, tier: 'engine', raiseOnly: false, learn: false });
    expect(worldCameraPlan('?wcam=ENGINE&wcamfps=60')).toEqual({
      ask: { size: null, fps: 60 }, tier: 'engine', raiseOnly: false, learn: false,
    });
    expect(worldCameraPlan('?wcamfps=30')).toEqual({
      ask: { size: [1280, 960], fps: 30 }, tier: 'high', raiseOnly: true, learn: false,
    });
  });
});

describe('worldCameraLearn', () => {
  it('steps a slow phone down once, and leaves a fast one alone', () => {
    expect(worldCameraLearn('high', 29.7, null, NOW)).toBeNull();
    expect(worldCameraLearn('high', WORLD_CAM_SLOW_FPS, null, NOW)).toBeNull();
    expect(worldCameraLearn('high', 12, null, NOW)).toEqual({ tier: 'low', fps: 12, at: NOW });
  });

  it('brings the big camera back for good when the smaller one was not clearly faster', () => {
    const memo: WorldCamMemo = { tier: 'low', fps: 12, at: NOW - DAY };
    expect(worldCameraLearn('low', 12 * WORLD_CAM_GAIN - 0.1, memo, NOW)).toEqual({ tier: 'high', fps: 12, at: NOW });
    expect(worldCameraLearn('low', 24, memo, NOW)).toBeNull();
    // ...and that verdict is not undone by another slow visit.
    expect(worldCameraLearn('high', 12, { tier: 'high', fps: 12, at: NOW }, NOW)).toBeNull();
  });

  it('learns nothing from a low-memory phone or from no reading', () => {
    expect(worldCameraLearn('low', 10, null, NOW)).toBeNull();
    expect(worldCameraLearn('high', 0, null, NOW)).toBeNull();
    expect(worldCameraLearn('high', Number.NaN, null, NOW)).toBeNull();
  });
});

describe('parseWorldCamMemo', () => {
  it('reads back what was stored', () => {
    const memo: WorldCamMemo = { tier: 'low', fps: 12.5, at: NOW - DAY };
    expect(parseWorldCamMemo(JSON.stringify(memo), NOW)).toEqual(memo);
  });

  it('forgets after a week, so a phone that was only hot that day gets the big camera again', () => {
    const old = JSON.stringify({ tier: 'low', fps: 12, at: NOW - (WORLD_CAM_MEMO_DAYS * DAY + 1) });
    expect(parseWorldCamMemo(old, NOW)).toBeNull();
  });

  it('drops anything malformed', () => {
    expect(parseWorldCamMemo(null, NOW)).toBeNull();
    expect(parseWorldCamMemo('', NOW)).toBeNull();
    expect(parseWorldCamMemo('{', NOW)).toBeNull();
    expect(parseWorldCamMemo('"low"', NOW)).toBeNull();
    expect(parseWorldCamMemo(JSON.stringify({ tier: 'mid', fps: 12, at: NOW }), NOW)).toBeNull();
    expect(parseWorldCamMemo(JSON.stringify({ tier: 'low', fps: 0, at: NOW }), NOW)).toBeNull();
    expect(parseWorldCamMemo(JSON.stringify({ tier: 'low', fps: 12, at: NOW + DAY }), NOW)).toBeNull();
  });
});

describe('worldCameraFrom', () => {
  it('is null without a switch', () => {
    expect(worldCameraFrom('')).toBeNull();
    expect(worldCameraFrom('?ar=abc&perf')).toBeNull();
  });

  it('reads a size and a rate', () => {
    expect(worldCameraFrom('?wcam=960x720')).toEqual({ size: [960, 720], fps: null });
    expect(worldCameraFrom('?wcam=1280X960&wcamfps=60')).toEqual({ size: [1280, 960], fps: 60 });
    expect(worldCameraFrom('?wcamfps=60')).toEqual({ size: null, fps: 60 });
  });

  it('drops values that are not a camera size or rate', () => {
    expect(worldCameraFrom('?wcam=big')).toBeNull();
    expect(worldCameraFrom('?wcam=100x100')).toBeNull();
    expect(worldCameraFrom('?wcam=9000x720')).toBeNull();
    expect(worldCameraFrom('?wcamfps=0')).toBeNull();
    expect(worldCameraFrom('?wcamfps=abc')).toBeNull();
    expect(worldCameraFrom('?wcam=960x720&wcamfps=500')).toEqual({ size: [960, 720], fps: null });
  });
});

describe('tuneWorldConstraints', () => {
  const ask = { size: [960, 720] as [number, number], fps: null };

  it('writes the size as ideal over Samsung Internet\'s min-only request, keeping its floor and its camera', () => {
    const engine = { video: { width: { min: 640 }, height: { min: 480 }, facingMode: { exact: 'environment' } } };
    expect(tuneWorldConstraints(engine, ask)).toEqual({
      video: { width: { min: 640, ideal: 960 }, height: { min: 480, ideal: 720 }, facingMode: { exact: 'environment' } },
    });
    // The engine's own object is not changed.
    expect(engine.video.width).toEqual({ min: 640 });
  });

  it('replaces an exact size (which could fail) with an ideal one', () => {
    const out = tuneWorldConstraints(
      { video: { width: { exact: 960 }, height: { exact: 720 }, deviceId: { exact: 'cam2' } } },
      { size: [1280, 960], fps: 60 },
    );
    expect(out).toEqual({
      video: { width: { ideal: 1280 }, height: { ideal: 960 }, deviceId: { exact: 'cam2' }, frameRate: { ideal: 60 } },
    });
  });

  it('drops a floor that is above what was asked for', () => {
    const out = tuneWorldConstraints({ video: { width: { min: 1920 }, height: { min: 1440 } } }, ask);
    expect(out).toEqual({ video: { width: { ideal: 960 }, height: { ideal: 720 } } });
  });

  it('only sets the rate when only a rate is asked', () => {
    const out = tuneWorldConstraints({ video: { width: { min: 640 }, height: { min: 480 } } }, { size: null, fps: 60 });
    expect(out).toEqual({ video: { width: { min: 640 }, height: { min: 480 }, frameRate: { ideal: 60 } } });
  });

  it('with raiseOnly, leaves a request alone that already asks at least that wide', () => {
    const big = { size: [1280, 960] as [number, number], fps: null };
    const pixel = { video: { width: { exact: 1280 }, height: { exact: 720 }, frameRate: 60 } };
    expect(tuneWorldConstraints(pixel, big, true)).toBe(pixel);
    const ladder = { video: { width: { min: 1920 }, height: { min: 1440 } } };
    expect(tuneWorldConstraints(ladder, big, true)).toBe(ladder);
    // Smaller requests are raised: Samsung Internet's, Chrome's exact one, iPhone's.
    expect(tuneWorldConstraints({ video: { width: { min: 640 }, height: { min: 480 } } }, big, true)).toEqual({
      video: { width: { min: 640, ideal: 1280 }, height: { min: 480, ideal: 960 } },
    });
    expect(tuneWorldConstraints({ video: { width: { exact: 960 }, height: { exact: 720 } } }, big, true)).toEqual({
      video: { width: { ideal: 1280 }, height: { ideal: 960 } },
    });
    expect(tuneWorldConstraints({ video: { width: { min: 960 }, height: { min: 720 } } }, big, true)).toEqual({
      video: { width: { min: 960, ideal: 1280 }, height: { min: 720, ideal: 960 } },
    });
    // A rate still goes onto a request whose size is kept.
    expect(tuneWorldConstraints(ladder, { ...big, fps: 30 }, true)).toEqual({
      video: { width: { min: 1920 }, height: { min: 1440 }, frameRate: { ideal: 30 } },
    });
  });

  it('handles video: true and leaves audio alone', () => {
    expect(tuneWorldConstraints({ video: true, audio: true }, ask)).toEqual({
      video: { width: { ideal: 960 }, height: { ideal: 720 } }, audio: true,
    });
  });

  it('returns a request without video as it came', () => {
    const audioOnly = { audio: true };
    expect(tuneWorldConstraints(audioOnly, ask)).toBe(audioOnly);
    expect(tuneWorldConstraints({ video: false }, ask)).toEqual({ video: false });
    expect(tuneWorldConstraints(undefined, ask)).toBeUndefined();
  });
});

describe('worldPixelRatio', () => {
  it('keeps today\'s size without a switch: the screen ratio, at most 2', () => {
    expect(worldPixelRatio('', 3)).toBe(WORLD_DPR_DEFAULT);
    expect(worldPixelRatio('', 1.5)).toBe(1.5);
    expect(worldPixelRatio('?wdpr=', 2.6)).toBe(2);
  });

  it('caps at the switch', () => {
    expect(worldPixelRatio('?wdpr=1', 3)).toBe(1);
    expect(worldPixelRatio('?wdpr=1.5', 3)).toBe(1.5);
    expect(worldPixelRatio('?wdpr=3', 2.6)).toBe(2.6);
  });

  it('ignores a switch that is not a ratio', () => {
    expect(worldPixelRatio('?wdpr=0', 3)).toBe(2);
    expect(worldPixelRatio('?wdpr=9', 3)).toBe(2);
    expect(worldPixelRatio('?wdpr=x', 3)).toBe(2);
    expect(worldPixelRatio('', Number.NaN)).toBe(1);
  });
});

describe('describeVideoAsk', () => {
  it('says what a request asks for', () => {
    expect(describeVideoAsk({ width: { min: 640 }, height: { min: 480 } })).toBe('min 640x480');
    expect(describeVideoAsk({ width: { exact: 960 }, height: { exact: 720 } })).toBe('exact 960x720');
    expect(describeVideoAsk({ width: { min: 640, ideal: 960 }, height: { min: 480, ideal: 720 }, frameRate: { ideal: 60 } })).toBe('960x720 @60');
    expect(describeVideoAsk(true)).toBe('any');
    expect(describeVideoAsk({ facingMode: 'environment' })).toBe('any size');
    expect(describeVideoAsk(false)).toBe('no video');
  });
});

describe('openWorldCamera', () => {
  const refusal = (name: string) => Object.assign(new Error(name), { name });
  /** `answers`: an error name = refused, anything starting with "cam" = a camera. */
  function rig(answers: string[]) {
    const state = { over: false, asked: [] as string[], waited: [] as number[], refused: [] as string[], discarded: [] as string[], own: 0 };
    const waits = [...WORLD_CAM_BUSY_WAITS_MS];
    const run = (sent = 'ours', own = 'engine') => openWorldCamera<string, string>(sent, own, {
      open: (request) => {
        state.asked.push(request);
        const a = answers.shift() ?? 'NotReadableError';
        return a.startsWith('cam') ? Promise.resolve(a) : Promise.reject(refusal(a));
      },
      waits,
      wait: (ms) => { state.waited.push(ms); return Promise.resolve(); },
      isOver: () => state.over,
      discard: (s) => { state.discarded.push(s); },
      onRefused: (n) => { state.refused.push(n); },
      onOwn: () => { state.own++; },
    });
    return { state, run };
  }

  it('asks at once, inside the tap, and hands the camera over', async () => {
    const { state, run } = rig(['cam']);
    const p = run();
    expect(state.asked).toEqual(['ours']); // before any await
    expect(await p).toBe('cam');
    expect(state.waited).toEqual([]);
  });

  it('waits for a busy camera and asks for the same size again', async () => {
    const { state, run } = rig(['NotReadableError', 'AbortError', 'cam']);
    expect(await run()).toBe('cam');
    expect(state.asked).toEqual(['ours', 'ours', 'ours']);
    expect(state.waited).toEqual(WORLD_CAM_BUSY_WAITS_MS.slice(0, 2));
    expect(state.refused).toEqual(['NotReadableError', 'AbortError']);
    expect(state.own).toBe(0);
  });

  it('waits also when our request is the engine\'s own', async () => {
    const { state, run } = rig(['NotReadableError', 'cam']);
    expect(await run('engine', 'engine')).toBe('cam');
    expect(state.waited).toHaveLength(1);
  });

  it('sends the engine\'s own request straight away when ours is refused for another reason', async () => {
    const { state, run } = rig(['OverconstrainedError', 'cam']);
    expect(await run()).toBe('cam');
    expect(state.asked).toEqual(['ours', 'engine']);
    expect(state.waited).toEqual([]);
    expect(state.own).toBe(1);
  });

  it('never asks again after the person said no', async () => {
    for (const name of ['NotAllowedError', 'SecurityError']) {
      const { state, run } = rig([name]);
      await expect(run()).rejects.toMatchObject({ name });
      expect(state.asked).toEqual(['ours']);
    }
  });

  it('gives up with the last refusal, and later requests of the same start do not wait again', async () => {
    const { state, run } = rig([]);
    await expect(run()).rejects.toMatchObject({ name: 'NotReadableError' });
    expect(state.waited).toEqual([...WORLD_CAM_BUSY_WAITS_MS]);
    expect(state.asked).toEqual(['ours', 'ours', 'ours', 'ours', 'engine']);
    await expect(run()).rejects.toMatchObject({ name: 'NotReadableError' });
    expect(state.waited).toHaveLength(WORLD_CAM_BUSY_WAITS_MS.length);
  });

  it('stops asking, and lets go of a late camera, once the start was given up', async () => {
    const asking = rig(['NotReadableError', 'cam']);
    const wait = vi.fn(() => { asking.state.over = true; return Promise.resolve(); });
    await expect(openWorldCamera<string, string>('ours', 'engine', {
      open: () => { asking.state.asked.push('x'); return Promise.reject(refusal('NotReadableError')); },
      waits: [1], wait, isOver: () => asking.state.over, discard: () => {},
    })).rejects.toMatchObject({ name: 'NotReadableError' });
    expect(asking.state.asked).toHaveLength(1);

    const late = rig(['cam-late']);
    const p = late.run();
    late.state.over = true;
    await expect(p).rejects.toThrow('given up');
    expect(late.state.discarded).toEqual(['cam-late']);
  });

  it('knows a busy camera from one that will never open', () => {
    expect(['NotReadableError', 'TrackStartError', 'AbortError'].every(isCameraBusy)).toBe(true);
    expect(['NotAllowedError', 'OverconstrainedError', 'NotFoundError', 'unknown'].some(isCameraBusy)).toBe(false);
  });
});
