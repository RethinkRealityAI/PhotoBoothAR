import { describe, expect, it } from 'vitest';
import {
  describeVideoAsk, tuneWorldConstraints, worldCameraFrom, worldPixelRatio, WORLD_DPR_DEFAULT,
} from './worldCamera';

describe('worldCameraFrom', () => {
  it('is null without a switch, so the engine request is left alone', () => {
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
