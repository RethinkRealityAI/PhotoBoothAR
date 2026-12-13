import { describe, expect, it } from 'vitest';
import {
  BLANK_CHECK_INTERVAL_MS,
  BLANK_MAX_CHANNEL,
  BLANK_TRIP_CHECKS,
  blankCheckDue,
  createBlankFrameGuard,
  isBlankRgba,
  recordBlankCheck,
  resetBlankFrameGuard,
} from './blankFrame';

const fill = (r: number, g: number, b: number, a = 255, n = 64) => {
  const d = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; }
  return d;
};

describe('isBlankRgba', () => {
  it('black and near-black are blank', () => {
    expect(isBlankRgba(fill(0, 0, 0))).toBe(true);
    expect(isBlankRgba(fill(BLANK_MAX_CHANNEL, BLANK_MAX_CHANNEL, BLANK_MAX_CHANNEL))).toBe(true);
  });
  it('an empty (transparent) canvas is blank', () => {
    expect(isBlankRgba(fill(0, 0, 0, 0))).toBe(true);
  });
  it('one lit pixel or one bright channel is a picture', () => {
    const d = fill(0, 0, 0);
    d[20 * 4 + 2] = BLANK_MAX_CHANNEL + 1;
    expect(isBlankRgba(d)).toBe(false);
    expect(isBlankRgba(fill(40, 30, 25))).toBe(false);
  });
  it('a dark room is not black: a dim face still lifts a channel past the threshold', () => {
    const d = fill(4, 4, 6);
    d[27 * 4] = 30; // the face
    expect(isBlankRgba(d)).toBe(false);
  });
  it('nothing read is no verdict for black', () => {
    expect(isBlankRgba(new Uint8ClampedArray(0))).toBe(false);
  });
});

describe('blank frame guard', () => {
  it('checks at most every interval', () => {
    const g = createBlankFrameGuard();
    expect(blankCheckDue(g, 1000)).toBe(true);
    recordBlankCheck(g, false, 1000);
    expect(blankCheckDue(g, 1000 + BLANK_CHECK_INTERVAL_MS - 1)).toBe(false);
    expect(blankCheckDue(g, 1000 + BLANK_CHECK_INTERVAL_MS)).toBe(true);
  });
  it('trips after BLANK_TRIP_CHECKS blank checks in a row, once, and stays tripped', () => {
    const g = createBlankFrameGuard();
    let t = 0;
    for (let i = 1; i < BLANK_TRIP_CHECKS; i++) expect(recordBlankCheck(g, true, (t += 700))).toBe(false);
    expect(recordBlankCheck(g, true, (t += 700))).toBe(true);
    expect(g.tripped).toBe(true);
    expect(blankCheckDue(g, t + 10_000)).toBe(false);
    expect(recordBlankCheck(g, true, (t += 700))).toBe(false); // reported once
    expect(recordBlankCheck(g, false, (t += 700))).toBe(false);
    expect(g.tripped).toBe(true); // a good frame later does not re-lock a broken path
  });
  it('a picture in between restarts the run', () => {
    const g = createBlankFrameGuard();
    recordBlankCheck(g, true, 0);
    recordBlankCheck(g, false, 700);
    for (let i = 1; i < BLANK_TRIP_CHECKS; i++) recordBlankCheck(g, true, 700 + i * 700);
    expect(g.tripped).toBe(false);
  });
  it('an unreadable sample neither counts nor resets', () => {
    const g = createBlankFrameGuard();
    recordBlankCheck(g, true, 0);
    expect(recordBlankCheck(g, null, 700)).toBe(false);
    expect(g.run).toBe(1);
  });
  it('reset forgets everything', () => {
    const g = createBlankFrameGuard();
    for (let i = 0; i < BLANK_TRIP_CHECKS; i++) recordBlankCheck(g, true, i * 700);
    resetBlankFrameGuard(g);
    expect(g).toEqual(createBlankFrameGuard());
  });
});
