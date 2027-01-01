/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Take the hiss out of a booth clip's sound, after it was recorded.
 *
 * A browser gets the phone's microphone without the noise processing a camera
 * app adds, so a clip carries the microphone's own hiss and the room's hum.
 * Turning up a quiet clip (lib/soundPolish.ts) turns those up too. This learns
 * what the steady noise sounds like from the clip's quiet moments (the whole
 * clip is known by now) and turns each pitch down only while nothing louder
 * than that noise is there.
 *
 * It removes STEADY noise only, and only gently where the steady sound is a
 * crowd or music (hissStrength): there it is part of the clip.
 *
 * Short-time Fourier transform, minimum-following noise estimate per pitch,
 * log-MMSE gain with a decision-directed estimate (Ephraim and Malah), which
 * is what keeps the leftover from warbling. No delay: the result lines up
 * with the input sample for sample. Pure math: tested in node.
 */

/** The most any pitch is turned down (dB): in a room with only hiss and hum under the voice, and in a crowd. */
export const HISS_REDUCTION_DB = 24;
export const CROWD_REDUCTION_DB = 6;

const SIZE = 1024; // 21 ms at 48 kHz: short enough that a clap does not smear
const HOP = SIZE / 4;
const BINS = SIZE / 2 + 1;
/**
 * How far around a moment the noise is learnt (s): the whole of most clips.
 * It was 1.5 s until Jan 1 2027, and then a crowd or a song that lasted longer
 * than that counted as noise: 3 to 5 dB came out of the LOUD moments of real
 * party clips. Hiss is the same all clip long; a party is not.
 */
const LEARN_SEC = 6;
/** The quietest share of that window taken as noise. */
const QUIET = 0.1;

/* ── Fourier transform ──────────────────────────────────────────────── */

const COS = new Float32Array(SIZE / 2);
const SIN = new Float32Array(SIZE / 2);
const FLIP = new Uint16Array(SIZE);
const WINDOW = new Float32Array(SIZE);
{
  const bits = Math.log2(SIZE);
  for (let i = 0; i < SIZE / 2; i++) {
    COS[i] = Math.cos((2 * Math.PI * i) / SIZE);
    SIN[i] = Math.sin((2 * Math.PI * i) / SIZE);
  }
  for (let i = 0; i < SIZE; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    FLIP[i] = r;
    WINDOW[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  }
}

/** In place, forward. (Backward = swap re and im, and divide by SIZE.) */
function fft(re: Float32Array, im: Float32Array): void {
  for (let i = 0; i < SIZE; i++) {
    const j = FLIP[i];
    if (j > i) {
      const a = re[i]; re[i] = re[j]; re[j] = a;
      const b = im[i]; im[i] = im[j]; im[j] = b;
    }
  }
  for (let half = 1; half < SIZE; half *= 2) {
    const step = SIZE / (2 * half);
    for (let at = 0; at < SIZE; at += 2 * half) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * step];
        const s = SIN[k * step];
        const p = at + k;
        const q = p + half;
        const xr = re[q] * c + im[q] * s;
        const xi = im[q] * c - re[q] * s;
        re[q] = re[p] - xr; im[q] = im[p] - xi;
        re[p] += xr; im[p] += xi;
      }
    }
  }
}

/* ── Noise ──────────────────────────────────────────────────────────── */

/** exp(E1(v) / 2) for the log-MMSE gain, from a table: E1 has no cheap closed form. */
const E1_STEPS = 400;
const E1_MAX = 8;
const E1 = new Float32Array(E1_STEPS + 1);
for (let i = 0; i <= E1_STEPS; i++) {
  const v = Math.max(0.005, (i * E1_MAX) / E1_STEPS);
  let e: number;
  if (v < 1) {
    e = -0.5772156649 - Math.log(v);
    let term = 1;
    for (let n = 1; n < 12; n++) { term *= -v / n; e -= term / n; }
  } else {
    e = 0; // continued fraction
    for (let n = 20; n > 0; n--) e = n / (1 + n / (v + e));
    e = Math.exp(-v) / (v + e);
  }
  E1[i] = Math.exp(e / 2);
}
const lift = (v: number): number => (v >= E1_MAX ? 1 : E1[Math.max(0, Math.round((v * E1_STEPS) / E1_MAX))]);

/**
 * The steady noise under every moment: for each pitch, the quiet share of the
 * power around that moment. One estimate per STRIDE frames.
 */
function noiseUnder(power: Float32Array, frames: number, rate: number): { at: Float32Array; stride: number; count: number } {
  const stride = Math.max(1, Math.round(((LEARN_SEC / 6) * rate) / HOP));
  const reach = Math.round((LEARN_SEC * rate) / HOP);
  const count = Math.ceil(frames / stride);
  const at = new Float32Array(count * BINS);
  // Power averaged over ~85 ms first: single frames of noise swing by 10 dB and more.
  const SPAN = Math.max(1, Math.round((0.085 * rate) / HOP));
  const cells = Math.max(1, Math.floor(frames / SPAN));
  const mean = new Float32Array(cells);
  const pick = new Float32Array(Math.ceil((2 * reach) / SPAN) + 2);
  for (let b = 0; b < BINS; b++) {
    for (let c = 0; c < cells; c++) {
      let sum = 0;
      for (let f = c * SPAN; f < Math.min(frames, (c + 1) * SPAN); f++) sum += power[f * BINS + b];
      mean[c] = sum / SPAN;
    }
    for (let i = 0; i < count; i++) {
      const mid = (i * stride) / SPAN;
      // near either end the window slides inward, so it is never short
      const want = Math.min(cells, Math.ceil((2 * reach) / SPAN));
      const from = Math.min(cells - want, Math.max(0, Math.round(mid - want / 2)));
      const view = pick.subarray(0, want);
      view.set(mean.subarray(from, from + want));
      view.sort();
      at[i * BINS + b] = view[Math.floor(want * QUIET)] * 2; // a low share reads under the average (2.3 times, for noise)
    }
  }
  return { at, stride, count };
}

/* ── Hiss, or a party? ──────────────────────────────────────────────── */

/**
 * 1 when the sound under the clip is hiss and hum, 0 when it is people or
 * music, and between. Hiss is about as strong at 6 to 9 kHz as at 1 to 3; a
 * crowd is made of voices, which hardly reach that high. Dec 31 2026 clips:
 * 10 to 21 dB apart in quiet places, 36 to 40 at the party. At full strength
 * noise removal took the words out of that party's countdown and singalong.
 */
export function hissStrength(x: Float32Array, rate: number): number {
  const frames = Math.floor(x.length / SIZE);
  if (frames < 4) return 0;
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  const band = (from: number, to: number) => {
    let sum = 0;
    for (let b = Math.round((from * SIZE) / rate); b < (to * SIZE) / rate; b++) sum += re[b] * re[b] + im[b] * im[b];
    return sum;
  };
  const mid = new Float32Array(frames);
  const high = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    // (Hann here, the square of the other window: a loud bass must not leak up into 6 kHz)
    for (let i = 0; i < SIZE; i++) { re[i] = x[f * SIZE + i] * WINDOW[i] * WINDOW[i]; im[i] = 0; }
    fft(re, im);
    mid[f] = band(1000, 3000);
    high[f] = band(6000, 9000);
  }
  const quiet = (v: Float32Array) => v.sort()[Math.floor(frames * 0.1)];
  const apart = 10 * Math.log10((quiet(mid) + 1e-12) / (quiet(high) + 1e-12));
  return Math.min(1, Math.max(0, (33 - apart) / 11));
}

/* ── A ring at the top ──────────────────────────────────────────────── */

/**
 * How far 10.5 to 14.5 kHz stands above 6.5 to 9 kHz (dB, per Hz) in the
 * louder half of a clip. A real top end is level or falls (-1 to +5 on Dec 31
 * 2026 clips, cymbals and all); the ring of a raw phone microphone stands 10
 * to 23 dB up (lib/soundPolish.ts airDb). 0 when the clip has no such range.
 */
export function topRise(x: Float32Array, rate: number): number {
  const frames = Math.floor(x.length / SIZE);
  if (frames < 4 || rate < 32_000) return 0;
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  const band = (from: number, to: number) => {
    let sum = 0;
    for (let b = Math.round((from * SIZE) / rate); b < (to * SIZE) / rate; b++) sum += re[b] * re[b] + im[b] * im[b];
    return sum;
  };
  const voice = new Float32Array(frames);
  const sharp = new Float32Array(frames);
  const air = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < SIZE; i++) { re[i] = x[f * SIZE + i] * WINDOW[i] * WINDOW[i]; im[i] = 0; }
    fft(re, im);
    voice[f] = band(300, 3000);
    sharp[f] = band(6500, 9000);
    air[f] = band(10_500, 14_500);
  }
  const from = voice.slice().sort()[Math.floor(frames / 2)];
  let below = 0;
  let above = 0;
  for (let f = 0; f < frames; f++) if (voice[f] >= from) { below += sharp[f]; above += air[f]; }
  return 10 * Math.log10((above + 1e-12) / (below + 1e-12)) - 10 * Math.log10((14_500 - 10_500) / (9000 - 6500));
}

/* ── The call mp4Export makes ───────────────────────────────────────── */

/** Remove steady noise from a whole mono clip. Returns new samples, same length, same timing. */
export function denoise(x: Float32Array, rate: number, reductionDb = HISS_REDUCTION_DB): Float32Array<ArrayBuffer> {
  if (x.length < rate * 0.5) return x.slice();
  const frames = Math.ceil((x.length + SIZE) / HOP);
  const startOf = (f: number) => f * HOP - SIZE + HOP;
  const sampleAt = (k: number) => (k >= 0 && k < x.length ? x[k] : 0);
  // Two real frames share one complex transform (one as the real part, one as
  // the imaginary part), which halves the work.
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  const load = (f: number) => {
    const a = startOf(f);
    for (let i = 0; i < SIZE; i++) {
      re[i] = sampleAt(a + i) * WINDOW[i];
      im[i] = sampleAt(a + HOP + i) * WINDOW[i];
    }
    fft(re, im);
  };

  const power = new Float32Array((frames + 1) * BINS);
  for (let f = 0; f < frames; f += 2) {
    load(f);
    for (let b = 0; b < BINS; b++) {
      const m = (SIZE - b) % SIZE;
      const ar = re[b] + re[m]; const ai = im[b] - im[m];
      const br = im[b] + im[m]; const bi = re[m] - re[b];
      power[f * BINS + b] = (ar * ar + ai * ai) / 4;
      power[(f + 1) * BINS + b] = (br * br + bi * bi) / 4;
    }
  }
  const noise = noiseUnder(power, frames, rate);

  const floor = 10 ** (-reductionDb / 20);
  const out = new Float32Array(x.length);
  const kept = new Float32Array(BINS); // last frame's clean power over noise
  const raw = new Float32Array(BINS);
  const gains = [new Float32Array(BINS), new Float32Array(BINS)];
  const decide = (f: number, gain: Float32Array) => {
    const place = Math.min(noise.count - 1, f / noise.stride);
    const lo = Math.floor(place);
    const hi = Math.min(noise.count - 1, lo + 1);
    const mix = place - lo;
    for (let b = 0; b < BINS; b++) {
      const n = noise.at[lo * BINS + b] * (1 - mix) + noise.at[hi * BINS + b] * mix + 1e-12;
      const post = Math.min(1000, power[f * BINS + b] / n);
      const prior = Math.max(0.003, 0.97 * kept[b] + 0.03 * Math.max(0, post - 1));
      const wiener = prior / (1 + prior);
      const g = Math.min(1, wiener * lift(wiener * post));
      kept[b] = g * g * post;
      raw[b] = Math.max(floor, g);
    }
    // neighbours share a little, so no single pitch sticks out as a chirp
    for (let b = 0; b < BINS; b++) gain[b] = b === 0 || b === BINS - 1 ? raw[b] : 0.25 * raw[b - 1] + 0.5 * raw[b] + 0.25 * raw[b + 1];
  };
  const [ga, gb] = gains;
  for (let f = 0; f < frames; f += 2) {
    load(f);
    decide(f, ga);
    decide(f + 1, gb);
    for (let b = 0; b < BINS; b++) {
      const m = (SIZE - b) % SIZE;
      const ar = (re[b] + re[m]) * ga[b]; const ai = (im[b] - im[m]) * ga[b];
      const br = (im[b] + im[m]) * gb[b]; const bi = (re[m] - re[b]) * gb[b];
      re[b] = (ar - bi) / 2; im[b] = (ai + br) / 2;
      re[m] = (ar + bi) / 2; im[m] = (br - ai) / 2;
    }
    fft(im, re); // backward: first frame in re, second in im
    const from = startOf(f);
    for (let i = 0; i < SIZE; i++) {
      const w = WINDOW[i] / (SIZE * 2); // squared windows at 1/4 hop add up to 2
      const k = from + i;
      if (k >= 0 && k < out.length) out[k] += re[i] * w;
      if (k + HOP >= 0 && k + HOP < out.length) out[k + HOP] += im[i] * w;
    }
  }
  return out;
}
