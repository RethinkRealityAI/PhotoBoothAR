import { describe, expect, it } from 'vitest';
import { CROWD_REDUCTION_DB, HISS_REDUCTION_DB, denoise, hissStrength } from './soundDenoise';

const RATE = 48_000;
/** Repeatable noise, -1 to 1. */
function hiss(n: number, level: number): Float32Array {
  let seed = 7;
  return Float32Array.from({ length: n }, () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return ((seed / 0x40000000) - 1) * level;
  });
}
/** A voice-like tone that comes and goes: 0.4 s on, 0.4 s off. */
const talking = (i: number) => (Math.floor(i / (RATE * 0.4)) % 2 === 0 ? 1 : 0);
const voice = (n: number, level: number) => Float32Array.from({ length: n }, (_, i) =>
  talking(i) * level * (Math.sin(i * 0.02) + 0.5 * Math.sin(i * 0.04) + 0.3 * Math.sin(i * 0.11)));
const db = (x: Float32Array, when: (i: number) => boolean) => {
  let sum = 0; let n = 0;
  for (let i = RATE / 2; i < x.length; i++) if (when(i)) { sum += x[i] * x[i]; n++; }
  return 10 * Math.log10(sum / n + 1e-14);
};
/** The middle of a stretch of talk or pause, away from its edges. */
const middle = (i: number, on: 0 | 1) => talking(i) === on && Math.abs((i % (RATE * 0.4)) - RATE * 0.2) < RATE * 0.1;

describe('denoise', () => {
  const noise9 = hiss(RATE * 9, 0.002);
  const clean = voice(RATE * 4, 0.05);
  const noise = hiss(clean.length, 0.01);
  const noisy = clean.map((v, i) => v + noise[i]);

  it('with nothing to take out it returns the same samples at the same time', () => {
    const y = denoise(noisy, RATE, 0);
    expect(y.length).toBe(noisy.length);
    let worst = 0;
    for (let i = 0; i < y.length; i++) worst = Math.max(worst, Math.abs(y[i] - noisy[i]));
    expect(worst).toBeLessThan(1e-5);
  });

  it('takes the hiss out of the pauses and leaves the voice alone', () => {
    const y = denoise(noisy, RATE, HISS_REDUCTION_DB);
    expect(db(noisy, (i) => middle(i, 0)) - db(y, (i) => middle(i, 0))).toBeGreaterThan(12);
    expect(Math.abs(db(noisy, (i) => middle(i, 1)) - db(y, (i) => middle(i, 1)))).toBeLessThan(1);
  });

  it('never takes out more than it is allowed to', () => {
    const y = denoise(noisy, RATE, CROWD_REDUCTION_DB);
    expect(db(noisy, (i) => middle(i, 0)) - db(y, (i) => middle(i, 0))).toBeLessThan(CROWD_REDUCTION_DB + 0.5);
  });

  it('does not take a sound that lasts for noise: a song or a crowd is louder for longer than a pause is quiet', () => {
    // a chord held 2.5 s, half a second of quiet, again and again, over a little hiss
    const held = (i: number) => (i % (RATE * 3) < RATE * 2.5 ? 1 : 0);
    const song = Float32Array.from({ length: RATE * 9 }, (_, i) =>
      held(i) * 0.05 * (Math.sin(i * 0.03) + 0.6 * Math.sin(i * 0.045) + 0.4 * Math.sin(i * 0.09)));
    const clip = song.map((v, i) => v + noise9[i]);
    const y = denoise(clip, RATE, HISS_REDUCTION_DB);
    const inChord = (i: number) => held(i) === 1 && i % (RATE * 3) > RATE * 0.5 && i % (RATE * 3) < RATE * 2;
    expect(Math.abs(db(clip, inChord) - db(y, inChord))).toBeLessThan(0.5);
    expect(db(clip, (i) => held(i) === 0) - db(y, (i) => held(i) === 0)).toBeGreaterThan(10);
  });

  it('survives silence and very short clips', () => {
    expect(denoise(new Float32Array(100), RATE)).toHaveLength(100);
    expect(denoise(new Float32Array(RATE), RATE).every((v) => v === 0)).toBe(true);
  });
});

describe('hissStrength', () => {
  const talk = voice(RATE * 4, 0.05);
  const under = (n: Float32Array) => talk.map((v, i) => v + n[i]);

  it('is full over hiss, however loud or faint the clip is', () => {
    const clip = under(hiss(talk.length, 0.003));
    expect(hissStrength(clip, RATE)).toBe(1);
    expect(hissStrength(clip.map((v) => v * 0.03), RATE)).toBe(1);
  });

  it('is off over a crowd or music: loud in the voice range, nothing high up', () => {
    const crowd = Float32Array.from({ length: talk.length }, (_, i) =>
      0.03 * (Math.sin(i * 0.17) + Math.sin(i * 0.23) + Math.sin(i * 0.31)));
    expect(hissStrength(under(crowd), RATE)).toBe(0);
  });
});
