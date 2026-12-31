import { describe, expect, it } from 'vitest';
import { holdStep, SECOND_TAP_MS, HOLD_TO_RECORD_MS, clipTooShort, MIN_CLIP_MS, type HoldEvent, type HoldContext, type HoldEffect } from './shutterHold';

const video: HoldContext = { videoAllowed: true, recording: false };

/** Runs a sequence of events from idle and returns every effect fired. */
function run(events: HoldEvent[], ctx: HoldContext = video): HoldEffect[] {
  let state = 'idle' as Parameters<typeof holdStep>[0];
  const out: HoldEffect[] = [];
  for (const e of events) {
    const step = holdStep(state, e, ctx);
    state = step.state;
    if (step.effect !== 'none') out.push(step.effect);
  }
  return out;
}

describe('shutter: tap for a photo, hold for a video', () => {
  it('a quick tap takes one photo, once no second tap has come', () => {
    expect(run(['down', 'up'])).toEqual([]);
    expect(run(['down', 'up', 'tapTimer'])).toEqual(['photo']);
  });
  it('without video on the plan there is nothing to wait for: the tap snaps at once', () => {
    expect(run(['down', 'up'], { videoAllowed: false, recording: false })).toEqual(['photo']);
  });
  it('a double tap records hands-free: the release does not stop it, and there is no photo', () => {
    expect(run(['down', 'up', 'down', 'up', 'tapTimer', 'timer'])).toEqual(['startVideo']);
  });
  it('the next tap stops a hands-free clip and takes no photo', () => {
    expect(run(['down', 'up', 'tapTimer'], { videoAllowed: true, recording: true })).toEqual(['stopVideo']);
  });
  it('the wait every photo pays stays shorter than a hold', () => {
    expect(SECOND_TAP_MS).toBeLessThan(HOLD_TO_RECORD_MS);
  });
  it('holding past the threshold records, and letting go stops', () => {
    expect(run(['down', 'timer', 'up'])).toEqual(['startVideo', 'stopVideo']);
  });
  it('a hold never also takes a photo', () => {
    expect(run(['down', 'timer', 'up'])).not.toContain('photo');
  });
  it('without video on the plan, a long press is still just a photo', () => {
    expect(run(['down', 'timer', 'up'], { videoAllowed: false, recording: false })).toEqual(['photo']);
  });
  it('a press that slides off before the threshold does nothing', () => {
    expect(run(['down', 'cancel'])).toEqual([]);
  });
  it('a cancelled hold still stops its clip', () => {
    expect(run(['down', 'timer', 'cancel'])).toEqual(['startVideo', 'stopVideo']);
  });
  it('a press while a clip is still running stops it, and its release does nothing', () => {
    expect(run(['down', 'up'], { videoAllowed: true, recording: true })).toEqual(['stopVideo']);
  });
  it('a stray timer after release starts nothing', () => {
    expect(run(['down', 'up', 'timer', 'tapTimer'])).toEqual(['photo']);
  });
});

describe('clipTooShort', () => {
  it('drops empty and sub-half-second clips (the 53 ms and 94 ms ones that reached the wall)', () => {
    expect(clipTooShort(0, 4000)).toBe(true);
    expect(clipTooShort(120_000, 53)).toBe(true);
    expect(clipTooShort(120_000, 94)).toBe(true);
    expect(clipTooShort(120_000, MIN_CLIP_MS - 1)).toBe(true);
  });
  it('keeps a real clip', () => {
    expect(clipTooShort(120_000, MIN_CLIP_MS)).toBe(false);
    expect(clipTooShort(2_000_000, 8000)).toBe(false);
  });
  it('treats an unknown length or size as too short', () => {
    expect(clipTooShort(120_000, undefined)).toBe(true);
    expect(clipTooShort(120_000, Number.NaN)).toBe(true);
    expect(clipTooShort(Number.NaN, 4000)).toBe(true);
  });
});
