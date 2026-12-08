import { describe, expect, it } from 'vitest';
import { BRANDING_REFRESH_MIN_MS, brandingSyncMode, shouldRefreshBranding } from './brandingSync';

describe('brandingSyncMode', () => {
  const guest = { source: 'db' as const, hostPreview: false };

  it('guest phone pages read on return instead of holding a socket', () => {
    for (const p of ['/e/foreverwedo/booth', '/e/foreverwedo/welcome', '/e/x/me', '/e/x/upload', '/e/x/join', '/e/x/challenges']) {
      expect(brandingSyncMode({ ...guest, pathname: p })).toBe('on-return');
    }
  });

  it('the projected wall stays live', () => {
    expect(brandingSyncMode({ ...guest, pathname: '/e/foreverwedo/wall' })).toBe('live');
    expect(brandingSyncMode({ ...guest, pathname: '/e/foreverwedo/wall/' })).toBe('live');
  });

  it('a path that only contains "wall" is not the wall', () => {
    expect(brandingSyncMode({ ...guest, pathname: '/e/wallflower/booth' })).toBe('on-return');
  });

  it('host previews and legacy builds stay live', () => {
    expect(brandingSyncMode({ ...guest, hostPreview: true, pathname: '/host/events/1' })).toBe('live');
    expect(brandingSyncMode({ source: 'code', hostPreview: false, pathname: '/booth' })).toBe('live');
  });
});

describe('shouldRefreshBranding', () => {
  it('reads when never read, then at most every 30 s', () => {
    expect(shouldRefreshBranding(null, 0)).toBe(true);
    expect(shouldRefreshBranding(1000, 1000 + BRANDING_REFRESH_MIN_MS - 1)).toBe(false);
    expect(shouldRefreshBranding(1000, 1000 + BRANDING_REFRESH_MIN_MS)).toBe(true);
  });
});
