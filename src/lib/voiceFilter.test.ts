import { describe, expect, it } from 'vitest';
import { voiceFilterFrom } from './voiceFilter';

/** Stands in for RNNoise: hands back the step before, halved. `voice` = what it says it heard. */
function fake(voice: number) {
  const HEAPF32 = new Float32Array(4096);
  let last = new Float32Array(480);
  let freed = 0;
  return {
    HEAPF32,
    _malloc: () => 64,
    _free: () => { freed += 1; },
    _rnnoise_create: () => { last = new Float32Array(480); return 1; },
    _rnnoise_destroy: () => { freed += 1; },
    _rnnoise_process_frame: (_s: number, out: number, input: number) => {
      const now = HEAPF32.slice(input >> 2, (input >> 2) + 480);
      HEAPF32.set(last.map((v) => v * 0.5), out >> 2);
      last = now;
      return voice;
    },
    freed: () => freed,
  };
}
const clip = Float32Array.from({ length: 5000 }, (_, i) => Math.sin(i * 0.05) * 0.3);

describe('voiceFilterFrom', () => {
  it('keeps the length and the timing, and lets its memory go', () => {
    const mod = fake(1);
    const y = voiceFilterFrom(mod)(clip, -200);
    expect(y).toHaveLength(clip.length);
    for (let i = 0; i < clip.length; i += 97) expect(y[i]).toBeCloseTo(clip[i] * 0.5, 4);
    expect(mod.freed()).toBe(2);
  });

  it('puts back the asked share of what was taken', () => {
    const y = voiceFilterFrom(fake(1))(clip, -20);
    expect(y[1000] / clip[1000]).toBeCloseTo(0.5 * 0.9 + 0.1, 3);
  });

  it('keeps most of a clip nobody talks in', () => {
    const y = voiceFilterFrom(fake(0))(clip, -20);
    expect(y[1000] / clip[1000]).toBeCloseTo(0.5 * 0.4988 + 0.5012, 2);
  });
});
