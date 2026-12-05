import { describe, expect, it } from 'vitest';
import {
  DARK_LUMA, DEFAULT_FLASH, FLASH_KEY, flashHint, flashKindFor, flashLabel, meanLuma, nextFlashMode,
  readFlashMode, setTorch, shouldFlash, torchAvailable, writeFlashMode,
} from './boothFlash';

function store(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    map: m,
  };
}

describe('booth flash rules', () => {
  it('cycles off → auto → on → off', () => {
    expect(nextFlashMode('off')).toBe('auto');
    expect(nextFlashMode('auto')).toBe('on');
    expect(nextFlashMode('on')).toBe('off');
  });

  it('remembers the choice per event and falls back to the default', () => {
    const s = store();
    expect(readFlashMode(s, 'gala')).toBe(DEFAULT_FLASH);
    writeFlashMode(s, 'gala', 'off');
    expect(s.map.get(FLASH_KEY + 'gala')).toBe('off');
    expect(readFlashMode(s, 'gala')).toBe('off');
    expect(readFlashMode(s, 'other')).toBe(DEFAULT_FLASH);
    expect(readFlashMode(store({ [FLASH_KEY + 'gala']: 'strobe' }), 'gala')).toBe(DEFAULT_FLASH);
    expect(readFlashMode(null, 'gala')).toBe(DEFAULT_FLASH);
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(readFlashMode(broken, 'gala')).toBe(DEFAULT_FLASH);
    expect(() => writeFlashMode(broken, 'gala', 'on')).not.toThrow();
  });

  it('uses the screen on the selfie camera and the torch only where the back camera has one', () => {
    expect(flashKindFor('user', false)).toBe('screen');
    expect(flashKindFor('user', true)).toBe('screen');
    expect(flashKindFor('environment', true)).toBe('torch');
    expect(flashKindFor('environment', false)).toBeNull();
  });

  it('auto fires only in the dark, and never without a reading', () => {
    expect(shouldFlash('on', null)).toBe(true);
    expect(shouldFlash('off', 0)).toBe(false);
    expect(shouldFlash('auto', 0.1)).toBe(true);
    expect(shouldFlash('auto', DARK_LUMA)).toBe(false);
    expect(shouldFlash('auto', 0.6)).toBe(false);
    expect(shouldFlash('auto', null)).toBe(false);
    expect(shouldFlash('auto', Number.NaN)).toBe(false);
  });

  it('measures brightness from RGBA pixels (0 is a real reading)', () => {
    expect(meanLuma([0, 0, 0, 255])).toBe(0);
    expect(meanLuma([255, 255, 255, 255, 0, 0, 0, 255])).toBeCloseTo(0.5, 5);
    expect(meanLuma([])).toBeNull();
  });

  it('labels every state and names the right light in the note', () => {
    expect(flashLabel('auto')).toBe('Flash: auto');
    expect(flashHint('on', 'screen')).toMatch(/screen/);
    expect(flashHint('on', 'torch')).toMatch(/light/);
    expect(flashHint('off', 'torch')).toBe('Flash off');
  });
});

describe('torch on the running camera', () => {
  function fakeTrack(caps: Record<string, unknown>, fail = false) {
    const applied: unknown[] = [];
    return {
      applied,
      track: {
        readyState: 'live',
        getCapabilities: () => caps,
        getConstraints: () => ({ width: { ideal: 1920 }, height: { ideal: 1080 } }),
        applyConstraints: async (c: unknown) => { if (fail) throw new Error('no'); applied.push(c); },
      } as unknown as MediaStreamTrack,
    };
  }

  it('reads the torch capability and fails safe', () => {
    expect(torchAvailable(fakeTrack({ torch: true }).track)).toBe(true);
    expect(torchAvailable(fakeTrack({}).track)).toBe(false);
    expect(torchAvailable(null)).toBe(false);
  });

  it('keeps the camera’s own constraints when switching the light', async () => {
    const t = fakeTrack({ torch: true });
    expect(await setTorch(t.track, true)).toBe(true);
    expect(t.applied[0]).toEqual({ width: { ideal: 1920 }, height: { ideal: 1080 }, advanced: [{ torch: true }] });
    expect(await setTorch(fakeTrack({}, true).track, true)).toBe(false);
    expect(await setTorch(null, false)).toBe(false);
  });
});
