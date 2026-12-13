import { describe, expect, it } from 'vitest';
import {
  createLockedPictureCheck, lockedPictureDue, lockedPictureNoteStream, lockedPictureSample, meanLuma,
  RECHECK_EVERY_MS, SAMPLE_EVERY_MS,
} from './lockedPictureCheck';

const BLACK = 2;
const LIVE = 120;

describe('lockedPictureCheck', () => {
  it('gives up the lock after two black samples while the live camera shows a picture', () => {
    const c = createLockedPictureCheck();
    expect(lockedPictureSample(c, 0, BLACK, LIVE)).toBeNull();
    expect(c.bypassed).toBe(false);
    expect(lockedPictureSample(c, 400, BLACK, LIVE)).toBe('bypass');
    expect(c.bypassed).toBe(true);
    expect(c.bypasses).toBe(1);
  });

  it('one black sample between good ones never bypasses', () => {
    const c = createLockedPictureCheck();
    lockedPictureSample(c, 0, BLACK, LIVE);
    lockedPictureSample(c, 400, 90, LIVE);
    expect(lockedPictureSample(c, 800, BLACK, LIVE)).toBeNull();
    expect(c.bypassed).toBe(false);
  });

  it('a dark room (live camera dark too) is no verdict', () => {
    const c = createLockedPictureCheck();
    for (let t = 0; t < 4000; t += 400) expect(lockedPictureSample(c, t, BLACK, 12)).toBeNull();
    expect(c.bypassed).toBe(false);
  });

  it('an unreadable sample is no verdict', () => {
    const c = createLockedPictureCheck();
    lockedPictureSample(c, 0, BLACK, LIVE);
    expect(lockedPictureSample(c, 400, null, LIVE)).toBeNull();
    expect(lockedPictureSample(c, 800, BLACK, LIVE)).toBeNull();
    expect(c.bypassed).toBe(false);
  });

  it('locks again after two good samples, not while recording', () => {
    const c = createLockedPictureCheck();
    lockedPictureSample(c, 0, BLACK, LIVE);
    lockedPictureSample(c, 400, BLACK, LIVE);
    expect(lockedPictureSample(c, 2400, 100, LIVE, true)).toBeNull();
    expect(lockedPictureSample(c, 4400, 100, LIVE, true)).toBeNull();
    expect(c.bypassed).toBe(true);
    expect(lockedPictureSample(c, 6400, 100, LIVE)).toBeNull();
    expect(lockedPictureSample(c, 8400, 100, LIVE)).toBe('restore');
    expect(c.bypassed).toBe(false);
  });

  it('samples less often while bypassed', () => {
    const c = createLockedPictureCheck();
    expect(lockedPictureDue(c, 0)).toBe(true);
    lockedPictureSample(c, 0, BLACK, LIVE);
    expect(lockedPictureDue(c, SAMPLE_EVERY_MS - 1)).toBe(false);
    expect(lockedPictureDue(c, SAMPLE_EVERY_MS)).toBe(true);
    lockedPictureSample(c, SAMPLE_EVERY_MS, BLACK, LIVE);
    expect(lockedPictureDue(c, SAMPLE_EVERY_MS * 2)).toBe(false);
    expect(lockedPictureDue(c, SAMPLE_EVERY_MS + RECHECK_EVERY_MS)).toBe(true);
  });

  it('a new camera stream starts over', () => {
    const c = createLockedPictureCheck();
    const a = {};
    const b = {};
    expect(lockedPictureNoteStream(c, a)).toBe(true);
    expect(lockedPictureNoteStream(c, a)).toBe(false);
    lockedPictureSample(c, 0, BLACK, LIVE);
    lockedPictureSample(c, 400, BLACK, LIVE);
    expect(c.bypassed).toBe(true);
    expect(lockedPictureNoteStream(c, b)).toBe(true);
    expect(c.bypassed).toBe(false);
    expect(c.bypasses).toBe(1);
    expect(lockedPictureDue(c, 0)).toBe(true);
  });

  it('meanLuma reads RGBA bytes', () => {
    expect(meanLuma([])).toBeNull();
    expect(meanLuma([0, 0, 0, 255, 0, 0, 0, 255])).toBe(0);
    expect(meanLuma([255, 255, 255, 255])).toBeCloseTo(255);
  });
});
