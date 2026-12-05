import { describe, expect, it } from 'vitest';
import { easeInOutCubic, frontSlot, keyStep, pageCount, swipeStep, wrapIndex, SWIPE_MIN_PX } from './wallNav';
import { rotationForIndex } from './carouselRing';

describe('swipeStep', () => {
  it('a left swipe brings the next page, a right swipe the previous', () => {
    expect(swipeStep(-120, 4, 'x')).toBe(1);
    expect(swipeStep(120, -4, 'x')).toBe(-1);
  });
  it('an upward swipe is next on a vertical layout', () => {
    expect(swipeStep(3, -90, 'y')).toBe(1);
    expect(swipeStep(3, 90, 'y')).toBe(-1);
  });
  it('a tap is not a swipe', () => {
    expect(swipeStep(SWIPE_MIN_PX - 1, 0, 'x')).toBeNull();
    expect(swipeStep(0, 0, 'y')).toBeNull();
  });
  it('a gesture mostly along the other axis does not page', () => {
    expect(swipeStep(-60, 200, 'x')).toBeNull();
    expect(swipeStep(200, -60, 'y')).toBeNull();
  });
  it('a diagonal flick mostly along the axis still pages', () => {
    expect(swipeStep(-100, 60, 'x')).toBe(1);
  });
  it('junk input never pages', () => {
    expect(swipeStep(Number.NaN, 0, 'x')).toBeNull();
    expect(swipeStep(-Infinity, 0, 'x')).toBeNull();
  });
});

describe('keyStep', () => {
  it('maps arrows by axis and page keys on both', () => {
    expect(keyStep('ArrowRight', 'x')).toBe(1);
    expect(keyStep('ArrowLeft', 'x')).toBe(-1);
    expect(keyStep('ArrowDown', 'x')).toBeNull();
    expect(keyStep('ArrowDown', 'y')).toBe(1);
    expect(keyStep('ArrowUp', 'y')).toBe(-1);
    expect(keyStep('ArrowRight', 'y')).toBeNull();
    expect(keyStep('PageDown', 'x')).toBe(1);
    expect(keyStep('PageUp', 'y')).toBe(-1);
    expect(keyStep('Enter', 'x')).toBeNull();
  });
});

describe('wrapIndex', () => {
  it('wraps both ways', () => {
    expect(wrapIndex(5, 5)).toBe(0);
    expect(wrapIndex(-1, 5)).toBe(4);
    expect(wrapIndex(-6, 5)).toBe(4);
    expect(wrapIndex(2, 5)).toBe(2);
  });
  it('is 0 with nothing to wrap into', () => {
    expect(wrapIndex(3, 0)).toBe(0);
    expect(wrapIndex(Number.NaN, 4)).toBe(0);
  });
});

describe('easeInOutCubic', () => {
  it('starts at 0, ends at 1, passes the middle at 0.5 and clamps', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
    expect(easeInOutCubic(-1)).toBe(0);
    expect(easeInOutCubic(2)).toBe(1);
  });
});

describe('frontSlot', () => {
  it('inverts rotationForIndex for every slot', () => {
    for (let i = 0; i < 12; i++) expect(frontSlot(rotationForIndex(i, 12), 12)).toBe(i);
  });
  it('handles a ring that has drifted many turns, either way', () => {
    expect(frontSlot(rotationForIndex(3, 10) - Math.PI * 2 * 7, 10)).toBe(3);
    expect(frontSlot(rotationForIndex(3, 10) + Math.PI * 2 * 4, 10)).toBe(3);
  });
  it('picks the nearest slot between two', () => {
    const between = rotationForIndex(2, 8) * 0.8 + rotationForIndex(3, 8) * 0.2;
    expect(frontSlot(between, 8)).toBe(2);
  });
});

describe('pageCount', () => {
  it('rounds up and never goes below one', () => {
    expect(pageCount(20, 9)).toBe(3);
    expect(pageCount(9, 9)).toBe(1);
    expect(pageCount(0, 9)).toBe(1);
    expect(pageCount(5, 0)).toBe(1);
  });
});
