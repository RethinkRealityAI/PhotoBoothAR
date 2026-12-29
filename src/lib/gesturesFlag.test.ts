import { describe, expect, it, vi } from 'vitest';

// supabase.ts throws on construction without env in node tests.
vi.mock('./supabase', () => ({ supabase: {} }));

import { gesturesFromFeatures } from './gesturesFlag';

describe('gesturesFromFeatures: fails off', () => {
  it('only a literal true turns gestures on', () => {
    expect(gesturesFromFeatures({ gestures: true }, null)).toBe(true);
    expect(gesturesFromFeatures({ gestures: false }, null)).toBe(false);
    expect(gesturesFromFeatures({ gestures: 'true' }, null)).toBe(false);
  });
  it('a missing flag, an odd answer or an error is off', () => {
    expect(gesturesFromFeatures({ videoEnabled: true }, null)).toBe(false);
    expect(gesturesFromFeatures(null, null)).toBe(false);
    expect(gesturesFromFeatures('x', null)).toBe(false);
    expect(gesturesFromFeatures({ gestures: true }, { message: 'boom' })).toBe(false);
  });
});
