import { describe, it, expect } from 'vitest';
import { analyseSound, CEILING_DB, compressorDb, createPolisher, createTimekeeper, gainLimitDb, MAX_GAIN_DB, MAX_ROOM_GAIN_DB, type SoundPlan } from './soundPolish';

const RATE = 48_000;

/** Syllables: a 700 Hz + 1.5 kHz tone that comes and goes four times a second. */
function voice(sec: number, peak: number): Float32Array {
  return Float32Array.from({ length: sec * RATE }, (_, i) => {
    const t = i / RATE;
    const swell = Math.max(0.03, Math.sin(2 * Math.PI * 2 * t) ** 2);
    return peak * swell * (0.7 * Math.sin(2 * Math.PI * 700 * t) + 0.3 * Math.sin(2 * Math.PI * 1500 * t));
  });
}
const tone = (sec: number, hz: number, peak: number) =>
  Float32Array.from({ length: sec * RATE }, (_, i) => peak * Math.sin((2 * Math.PI * hz * i) / RATE));
const mix = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + b[i]);
const rmsDb = (x: Float32Array) => 20 * Math.log10(Math.sqrt(x.reduce((p, c) => p + c * c, 0) / x.length));

function polish(x: Float32Array, plan: SoundPlan, block = x.length): Float32Array {
  const out = x.slice();
  const run = createPolisher(plan, RATE, 1);
  for (let at = 0; at < out.length; at += block) run([out.subarray(at, at + block)]);
  return out;
}
function planned(x: Float32Array): SoundPlan {
  const plan = analyseSound(x, RATE);
  if (plan === null) throw new Error('expected a plan');
  return plan;
}

describe('soundPolish', () => {
  it('brings a faint and a loud voice to about the same level', () => {
    const faint = voice(4, 0.02);
    const loud = voice(4, 0.7);
    const a = rmsDb(polish(faint, planned(faint)));
    const b = rmsDb(polish(loud, planned(loud)));
    expect(rmsDb(loud) - rmsDb(faint)).toBeGreaterThan(25);
    expect(Math.abs(a - b)).toBeLessThan(6);
  });

  it('never goes over the ceiling, whatever arrives', () => {
    const x = voice(3, 0.03);
    for (let i = RATE; i < RATE + 400; i++) x[i] = i % 2 ? 1 : -1; // a thumb on the microphone
    const out = polish(x, planned(x));
    expect(out.reduce((p, c) => Math.max(p, Math.abs(c)), 0)).toBeLessThanOrEqual(10 ** (CEILING_DB / 20) + 1e-6);
  });

  it('a thumb on the microphone does not decide the level of the rest', () => {
    const clean = voice(4, 0.03);
    const bumped = clean.slice();
    for (let i = RATE; i < RATE + 2000; i++) bumped[i] = i % 2 ? 1 : -1;
    expect(Math.abs(planned(bumped).gainDb - planned(clean).gainDb)).toBeLessThan(3);
  });

  it('takes rumble out from under a voice and leaves the voice', () => {
    const x = mix(voice(4, 0.1), tone(4, 45, 0.3));
    const plan = planned(x);
    const rumble = rmsDb(polish(tone(2, 45, 0.3), { ...plan, gainDb: 0 }).subarray(RATE));
    const kept = rmsDb(polish(tone(2, 1000, 0.05), { ...plan, gainDb: 0 }).subarray(RATE));
    expect(rumble).toBeLessThan(rmsDb(tone(2, 45, 0.3)) - 12);
    expect(Math.abs(kept - rmsDb(tone(2, 1000, 0.05)))).toBeLessThan(3);
  });

  it('leaves silence and a dead microphone alone', () => {
    expect(analyseSound(new Float32Array(RATE * 3), RATE)).toBeNull();
    expect(analyseSound(new Float32Array(0), RATE)).toBeNull();
    expect(analyseSound(tone(2, 500, 0.0003), RATE)).toBeNull();
  });

  it('does not blow an empty room up to voice level', () => {
    expect(planned(tone(4, 400, 0.008)).gainDb).toBeLessThanOrEqual(MAX_ROOM_GAIN_DB + 0.01);
    expect(gainLimitDb(-45, 3)).toBe(MAX_ROOM_GAIN_DB);
    expect(gainLimitDb(-45, 14)).toBe(MAX_GAIN_DB); // faint, but rising and falling: a voice
    expect(gainLimitDb(-25, 2)).toBe(MAX_GAIN_DB); // steady but not faint: music
  });

  it('turns down the ring of a raw microphone above 10 kHz, and only where it stands out', () => {
    const talk = voice(4, 0.1);
    const ringing = mix(talk, tone(4, 12_500, 0.01));
    expect(planned(talk).airDb).toBeGreaterThan(-18);
    expect(planned(ringing).airDb).toBeLessThan(-12);
    expect(planned(mix(ringing, tone(4, 7_500, 0.05))).airDb).toBeCloseTo(0);
  });

  it('judges voice or empty room on the clip as it was recorded', () => {
    const room = tone(4, 400, 0.002);
    const cleaned = room.map((v, i) => v * (i % RATE < RATE / 2 ? 1 : 0.05)); // what noise removal can leave
    const alone = analyseSound(cleaned, RATE);
    const known = analyseSound(cleaned, RATE, room);
    expect(alone?.gainDb).toBeGreaterThan(15);
    expect(known?.gainDb).toBeLessThanOrEqual(MAX_ROOM_GAIN_DB + 1);
  });

  it('adds no delay, so the lips still match', () => {
    const x = new Float32Array(RATE);
    x[10_000] = 0.5;
    const out = polish(x, { lowDb: -12, presenceDb: 6, airDb: -12, gainDb: 0, inputLufs: -30 });
    const loudest = out.reduce((best, v, i) => (Math.abs(v) > Math.abs(out[best]) ? i : best), 0);
    expect(loudest).toBe(10_000);
  });

  it('gives the same result however the sound is cut into blocks', () => {
    const x = voice(1, 0.1);
    const plan = planned(x);
    const whole = polish(x, plan);
    const cut = polish(x, plan, 1024);
    expect(Math.max(...whole.map((v, i) => Math.abs(v - cut[i])))).toBeLessThan(1e-6);
  });

  it('compresses only above its knee', () => {
    expect(compressorDb(-40)).toBe(0);
    expect(compressorDb(-8)).toBeCloseTo(-5, 5);
    expect(compressorDb(-18)).toBeLessThan(0);
  });
});

describe('createTimekeeper', () => {
  const N = 1024;
  /** Packet times with `extra` seconds added from packet `from` on. */
  const stamps = (count: number, holes: Record<number, number>) => {
    let extra = 0;
    return Array.from({ length: count }, (_, k) => { extra += holes[k] ?? 0; return (k * N) / RATE + extra; });
  };
  const run = (times: number[], x: Float32Array) => {
    const keep = createTimekeeper(times, RATE);
    if (keep === null) throw new Error('expected a timekeeper');
    const blocks: number[] = [];
    for (let at = 0; at < x.length; at += N) for (const b of keep([x.slice(at, at + N)])) blocks.push(...b[0]);
    return blocks;
  };

  it('leaves steady sound exactly as it is', () => {
    const x = tone(1, 440, 0.5).slice(0, N * 40);
    expect(run(stamps(40, {}), x)).toEqual([...x]);
  });

  it('makes up a slow microphone clock without a click', () => {
    const x = tone(1, 440, 0.5).slice(0, N * 40);
    const out = run(stamps(40, { 10: 0.0022, 25: 0.0022 }), x);
    expect(out.length - x.length).toBe(Math.round(0.0044 * RATE));
    const jump = (y: ArrayLike<number>) => { let m = 0; for (let i = 1; i < y.length; i++) m = Math.max(m, Math.abs(y[i] - y[i - 1])); return m; };
    expect(jump(out)).toBeLessThan(jump(x) * 1.5);
  });

  it('gives a fast clock its time back too', () => {
    const x = tone(1, 440, 0.5).slice(0, N * 40);
    expect(run(stamps(40, { 10: -0.003 }), x).length - x.length).toBe(Math.round(-0.003 * RATE));
  });

  it('fills a real hole with silence, where it was', () => {
    const x = tone(1, 440, 0.5).slice(0, N * 40);
    const out = run(stamps(40, { 10: 0.1 }), x);
    expect(out.length - x.length).toBe(4800);
    expect(out.slice(N * 10, N * 10 + 4800).every((v) => v === 0)).toBe(true);
  });

  it('does nothing when the packets make no sense', () => {
    expect(createTimekeeper([0, 0.5, 0.7, 2], RATE)).toBeNull();
    expect(createTimekeeper([0], RATE)).toBeNull();
  });
});
