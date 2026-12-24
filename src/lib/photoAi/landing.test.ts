import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  batchLanding, batchWords, followLanding, LOOK_WAITS_MS, readLanding, sentLandingLine, waitsForCheck, type LandingAnswer,
} from './landing';
import { NO_PHOTO_AI } from './spec';

const checking: LandingAnswer = { status: 'checking', approved: false };

describe('readLanding', () => {
  it('trusts what the wall shows over what the check thought', () => {
    expect(readLanding({ status: 'ok', approved: true })).toBe('up');
    expect(readLanding({ status: 'skipped', approved: true })).toBe('up');
    expect(readLanding({ status: 'flagged', approved: true })).toBe('up'); // the host said yes
    expect(readLanding({ status: 'flagged', approved: false })).toBe('held');
    expect(readLanding({ status: 'ok', approved: false })).toBe('held'); // the host hid it
    expect(readLanding(checking)).toBe('checking');
    expect(readLanding(null)).toBe('checking');
  });
});

describe('waitsForCheck', () => {
  it('only when the safety check keeps the photo back', () => {
    expect(waitsForCheck(undefined, { ...NO_PHOTO_AI, safety: true })).toBe(false);
    expect(waitsForCheck(true, { ...NO_PHOTO_AI, safety: true })).toBe(true);
    expect(waitsForCheck(true, { ...NO_PHOTO_AI, search: true })).toBe(false);
    expect(waitsForCheck(true, NO_PHOTO_AI)).toBe(true); // the switches could not be read
  });
});

describe('followLanding', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('first looks after 2.5 s, then less and less often, for about a minute', () => {
    expect(LOOK_WAITS_MS.slice(0, 4)).toEqual([2500, 3000, 5000, 8000]);
    const total = LOOK_WAITS_MS.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(50_000);
    expect(total).toBeLessThanOrEqual(60_000);
  });

  it('settles once and stops asking', async () => {
    const look = vi.fn<() => Promise<LandingAnswer | null>>()
      .mockResolvedValueOnce(checking).mockResolvedValueOnce({ status: 'ok', approved: true });
    const settled = vi.fn();
    followLanding(look, settled);
    await vi.advanceTimersByTimeAsync(2499);
    expect(look).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(look).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(look).toHaveBeenCalledTimes(2);
    expect(settled.mock.calls).toEqual([['up']]);
  });

  it('survives a lost connection and gives up honestly', async () => {
    const look = vi.fn(async (): Promise<LandingAnswer | null> => { throw new Error('offline'); });
    const settled = vi.fn();
    followLanding(look, settled);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(look).toHaveBeenCalledTimes(LOOK_WAITS_MS.length);
    expect(settled.mock.calls).toEqual([['late']]);
  });

  it('says nothing after it was stopped, even with an answer on its way', async () => {
    let open!: (a: LandingAnswer) => void;
    const settled = vi.fn();
    const stop = followLanding(() => new Promise((r) => { open = r; }), settled);
    await vi.advanceTimersByTimeAsync(2500);
    stop();
    open({ status: 'ok', approved: true });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(settled).not.toHaveBeenCalled();
  });
});

describe('what the Sent screen says', () => {
  it('never says "is on the wall" before it is', () => {
    expect(sentLandingLine('up', false, 'wall')).toBeNull();
    for (const l of ['checking', 'held', 'late'] as const) {
      for (const where of ['wall', 'map'] as const) expect(sentLandingLine(l, true, where)).not.toMatch(/is on the/);
    }
    expect(sentLandingLine('checking', true, 'map')).toBe('Your video lands on the map in a moment.');
  });

  it('is kind about a held photo and gives no reason', () => {
    expect(sentLandingLine('held', false, 'wall')).toBe('The host will take a look at this one first.');
  });
});

describe('a batch from the upload page', () => {
  it('uses the usual words when everything is up', () => {
    expect(batchWords(batchLanding(['up', 'up']))).toBeNull();
  });
  it('counts what is still on its way', () => {
    expect(batchWords(batchLanding(['up', 'checking', 'late']))?.line).toBe('1 on the wall, 2 landing in a moment.');
    expect(batchWords(batchLanding(['checking']))?.line).toBe('It lands on the wall in a moment.');
  });
  it('says the host looks at the held ones, without claiming the wall for them', () => {
    expect(batchWords(batchLanding(['up', 'up', 'held']))).toMatchObject({ title: 'On the wall', line: '2 are live. The host will take a look at one of them first.' });
    expect(batchWords(batchLanding(['held']))).toMatchObject({ title: 'Sent', line: 'The host will take a look at this one first.' });
    expect(batchWords(batchLanding(['held', 'held']))).toMatchObject({ title: 'Sent', line: 'The host will take a look at these first.' });
  });
});
