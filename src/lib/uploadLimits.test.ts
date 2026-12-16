import { describe, expect, it } from 'vitest';
import { UPLOAD_DEFAULT_MB, UPLOAD_MAX_MB, normalizeUploadMaxMb, uploadMaxMbFor } from './uploadLimits';

describe('uploadLimits', () => {
  it('keeps a valid whole number of MB', () => {
    expect(normalizeUploadMaxMb(150)).toBe(150);
    expect(normalizeUploadMaxMb(80.7)).toBe(80);
  });
  it('clamps to the ceiling', () => {
    expect(normalizeUploadMaxMb(10_000)).toBe(UPLOAD_MAX_MB);
    expect(normalizeUploadMaxMb(1024)).toBe(1024);
  });
  it('ignores anything that is not a positive number', () => {
    for (const v of [undefined, null, '150', 0, -5, 0.5, NaN, Infinity, {}]) {
      expect(normalizeUploadMaxMb(v)).toBeUndefined();
    }
  });
  it('falls back to the default', () => {
    expect(uploadMaxMbFor(undefined)).toBe(UPLOAD_DEFAULT_MB);
    expect(uploadMaxMbFor(150)).toBe(150);
  });
});
