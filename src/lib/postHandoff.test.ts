import { describe, expect, it } from 'vitest';
import { handoffUrl, isSharedBoothDevice, sentScreenBlocks, SHARED_DEVICE_POSTS } from './postHandoff';
import { readPostParam } from './wallFindYours';

const UUID = '3f2b8c1e-9a4d-4c7e-8f00-1b2c3d4e5f60';

describe('handoffUrl', () => {
  it('points at My photos with the post id, which the page reads back', () => {
    const url = handoffUrl('https://beamwall.app', '/e/foreverwedo', UUID);
    expect(url).toBe(`https://beamwall.app/e/foreverwedo/me?post=${UUID}`);
    expect(readPostParam(new URL(url).search)).toBe(UUID);
  });
});

describe('isSharedBoothDevice', () => {
  it('flips at the threshold', () => {
    expect(isSharedBoothDevice(0)).toBe(false);
    expect(isSharedBoothDevice(SHARED_DEVICE_POSTS - 1)).toBe(false);
    expect(isSharedBoothDevice(SHARED_DEVICE_POSTS)).toBe(true);
    expect(isSharedBoothDevice(Number.NaN)).toBe(false);
  });
});

describe('sentScreenBlocks', () => {
  it('own phone: the album email sits ABOVE the wall and take-another buttons', () => {
    const b = sentScreenBlocks({ shared: false, canOptIn: true, hasPost: true });
    expect(b).toEqual(['keep', 'optin', 'wall', 'more']);
    expect(b.indexOf('optin')).toBeLessThan(b.indexOf('wall'));
    expect(b.indexOf('optin')).toBeLessThan(b.indexOf('more'));
  });
  it('own phone without the offer (already opted in, private try)', () => {
    expect(sentScreenBlocks({ shared: false, canOptIn: false, hasPost: true })).toEqual(['keep', 'wall', 'more']);
  });
  it('own phone: no hand-off QR (the photo is already here; Share reaches a friend)', () => {
    expect(sentScreenBlocks({ shared: false, canOptIn: true, hasPost: true })).not.toContain('handoff');
  });
  it('shared phone: the hand-off leads, the album box (one address per device) is not offered', () => {
    const b = sentScreenBlocks({ shared: true, canOptIn: true, hasPost: true });
    expect(b).toEqual(['handoff', 'keep', 'wall', 'more']);
    expect(b).not.toContain('optin');
  });
  it('no post id: never a QR to nowhere', () => {
    expect(sentScreenBlocks({ shared: true, canOptIn: true, hasPost: false })).toEqual(['keep', 'wall', 'more']);
    expect(sentScreenBlocks({ shared: false, canOptIn: true, hasPost: false })).not.toContain('handoff');
  });
});
