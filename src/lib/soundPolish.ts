/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Make the sound of a booth clip clear and loud enough, after it was recorded.
 *
 * A web page gets the microphone raw: none of the tuning a phone's own camera
 * app does. Twelve real clips (Dec 31 2026) measured -16 to -48 LUFS, most of
 * them far under the -14 to -16 that phones and social apps play at, with
 * rumble and bass under 200 Hz 20 to 30 dB louder than the voices. So a clip
 * sounded faint and boomy however well it was encoded.
 *
 * Done after Stop, in the MP4 worker (lib/mp4Export.ts), not live: the whole
 * clip is known by then, so the level is set once instead of pumping, nothing
 * is added to the page while it tracks a face, and nothing can go wrong with
 * the recording itself. `analyseSound` listens to the clip and writes a plan;
 * `createPolisher` applies it block by block. Every step has ZERO delay, so
 * the lip-sync from lib/audioSync.ts is kept.
 *
 * Pure math, no browser calls: tested in node.
 */

/** Where a clip's loudness is taken to (LUFS). Close to the -14 to -16 of social apps; louder than this squashes voices flat. */
export const TARGET_LUFS = -18;
/** Most gain a clip gets. More only makes hiss and room hum loud. */
export const MAX_GAIN_DB = 24;
/** A quiet clip with no louder moments is an empty room, not a voice: it gets at most this. */
export const MAX_ROOM_GAIN_DB = 8;
/** Quieter than this is a dead microphone: left alone. */
export const SILENCE_LUFS = -62;
/** No sample leaves louder than this (dBFS), so AAC has room to round up. */
export const CEILING_DB = -1.5;

const RUMBLE_HZ = 75;
const COMP_THRESHOLD_DB = -18;
const COMP_RATIO = 2;
const COMP_KNEE_DB = 8;

export interface SoundPlan {
  /** Low shelf at 180 Hz, 0 or negative: how much boom comes out. */
  lowDb: number;
  /** Wide lift around 3.2 kHz, 0 or positive: where words become clear. */
  presenceDb: number;
  /**
   * High shelf from 9.5 kHz, 0 or negative. Raw phone microphones ring up
   * there: on Dec 31 2026 clips 10 to 15 kHz stood 10 to 20 dB ABOVE 6 to 9,
   * which no voice does. It follows the voice, so noise removal cannot tell it
   * from sound, and turned up with the rest it is heard as hiss.
   */
  airDb: number;
  gainDb: number;
  /** Loudness measured before, for logs. */
  inputLufs: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const fromDb = (db: number): number => 10 ** (db / 20);
const powerDb = (p: number): number => 10 * Math.log10(p + 1e-12);

/* ── Filters (RBJ cookbook biquads) ─────────────────────────────────── */

type Coeffs = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

function coeffs(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Coeffs {
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

function highpass(hz: number, q: number, rate: number): Coeffs {
  const w = (2 * Math.PI * hz) / rate;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  return coeffs((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
}

function lowpass(hz: number, q: number, rate: number): Coeffs {
  const w = (2 * Math.PI * hz) / rate;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  return coeffs((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al);
}

function peak(hz: number, q: number, db: number, rate: number): Coeffs {
  const A = 10 ** (db / 40);
  const w = (2 * Math.PI * hz) / rate;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  return coeffs(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
}

function shelf(kind: 'low' | 'high', hz: number, db: number, rate: number): Coeffs {
  const A = 10 ** (db / 40);
  const w = (2 * Math.PI * hz) / rate;
  const c = kind === 'low' ? Math.cos(w) : -Math.cos(w);
  const s = 2 * Math.sqrt(A) * (Math.sin(w) / Math.SQRT2);
  const sign = kind === 'low' ? 1 : -1;
  return coeffs(
    A * (A + 1 - (A - 1) * c + s), sign * 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - s),
    A + 1 + (A - 1) * c + s, sign * -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - s,
  );
}

/** One channel through a chain of biquads, in place; state carries over between blocks. */
function createFilter(chain: readonly Coeffs[]): (x: Float32Array) => void {
  const state = chain.map(() => [0, 0]);
  return (x) => {
    chain.forEach(([b0, b1, b2, a1, a2], k) => {
      let [z1, z2] = state[k];
      for (let i = 0; i < x.length; i++) {
        const v = x[i];
        const y = b0 * v + z1;
        z1 = b1 * v - a1 * y + z2;
        z2 = b2 * v - a2 * y;
        x[i] = y;
      }
      state[k] = [z1, z2];
    });
  };
}

function filtered(x: Float32Array, chain: readonly Coeffs[]): Float32Array {
  const y = x.slice();
  createFilter(chain)(y);
  return y;
}

/** Two cascaded sections = 24 dB/octave: rumble, wind and handling noise go. */
const rumbleCut = (rate: number): Coeffs[] => [highpass(RUMBLE_HZ, 0.541, rate), highpass(RUMBLE_HZ, 1.307, rate)];

const toneChain = (plan: Pick<SoundPlan, 'lowDb' | 'presenceDb' | 'airDb'>, rate: number): Coeffs[] => [
  ...rumbleCut(rate),
  ...(plan.lowDb !== 0 ? [shelf('low', 180, plan.lowDb, rate)] : []),
  ...(plan.presenceDb !== 0 ? [peak(3200, 0.7, plan.presenceDb, rate)] : []),
  ...(plan.airDb !== 0 ? [shelf('high', 9500, plan.airDb, rate)] : []),
];

/* ── Loudness ───────────────────────────────────────────────────────── */

/** Mean power of each `sec`-long block (the last partial block is dropped unless it is the only one). */
function blockPowers(x: Float32Array, rate: number, sec = 0.1): number[] {
  const n = Math.max(1, Math.round(rate * sec));
  const out: number[] = [];
  for (let at = 0; at + n <= x.length || (at === 0 && x.length > 0); at += n) {
    const end = Math.min(x.length, at + n);
    let sum = 0;
    for (let i = at; i < end; i++) sum += x[i] * x[i];
    out.push(sum / (end - at));
  }
  return out;
}

/**
 * How loud the clip sounds (K-weighted, as LUFS), from its middle-to-loud
 * moments: the quietest 40% are pauses and the top 5% are often a thumb on the
 * microphone, which would otherwise decide the level of everything else.
 */
export function loudness(mono: Float32Array, rate: number): number {
  const weighted = filtered(mono, [shelf('high', 1500, 4, rate), highpass(38, 0.5, rate)]);
  const blocks = blockPowers(weighted, rate).sort((a, b) => a - b);
  if (blocks.length === 0) return -Infinity;
  const from = Math.floor(blocks.length * 0.4);
  const to = Math.max(from + 1, Math.ceil(blocks.length * 0.95));
  const mid = blocks.slice(from, to);
  // Both channels carry the same voice, and LUFS adds them: -0.7 + 3 dB.
  return powerDb(mid.reduce((p, c) => p + c, 0) / mid.length) + 2.3;
}

/** How far the loud moments of a clip stand above its quiet ones (dB), from voice-band block powers. */
function voiceSpread(voice: readonly number[]): number {
  const sorted = voice.slice().sort((a, b) => a - b);
  const at = (q: number) => powerDb(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
  return at(0.9) - at(0.1);
}

/**
 * The most gain a clip may get. Someone talking rises and falls by 10 dB and
 * more; air conditioning does not. Quiet AND steady is a room, and making a
 * room loud only makes hum. Both tests fade in, so two similar clips never
 * come out at very different levels.
 */
export function gainLimitDb(lufs: number, spreadDb: number): number {
  const quiet = clamp((-33 - lufs) / 4, 0, 1);
  const steady = clamp((10 - spreadDb) / 5, 0, 1);
  return MAX_GAIN_DB - (MAX_GAIN_DB - MAX_ROOM_GAIN_DB) * quiet * steady;
}

/* ── Level: compressor + ceiling ────────────────────────────────────── */

/** Gain change (dB, 0 or less) of the compressor at a level: soft knee, 2:1. */
export function compressorDb(levelDb: number): number {
  const over = levelDb - COMP_THRESHOLD_DB;
  const slope = 1 / COMP_RATIO - 1;
  if (over <= -COMP_KNEE_DB / 2) return 0;
  if (over >= COMP_KNEE_DB / 2) return slope * over;
  return (slope * (over + COMP_KNEE_DB / 2) ** 2) / (2 * COMP_KNEE_DB);
}

/** Gain, compressor and ceiling for linked channels, in place. */
function createLeveller(gainDb: number, rate: number): (ch: Float32Array[]) => void {
  const gain = fromDb(gainDb);
  const ceiling = fromDb(CEILING_DB);
  const attack = 1 - Math.exp(-1 / (rate * 0.006));
  const release = 1 - Math.exp(-1 / (rate * 0.16));
  const limRelease = 1 - Math.exp(-1 / (rate * 0.06));
  const STEP = 16; // the compressor's gain is worked out every 16 samples and glides between
  let power = 0;
  let comp = 1;
  let limit = 1;
  let phase = 0;
  let glide = 0;
  return (ch) => {
    const n = ch[0]?.length ?? 0;
    for (let i = 0; i < n; i++) {
      let top = 0;
      for (const c of ch) { const a = Math.abs(c[i]); if (a > top) top = a; }
      top *= gain;
      const p = top * top;
      power += (p > power ? attack : release) * (p - power);
      if (phase === 0) glide = (fromDb(compressorDb(powerDb(power))) - comp) / STEP;
      phase = (phase + 1) % STEP;
      comp += glide;
      const out = top * comp;
      const need = out > ceiling ? ceiling / out : 1;
      limit = need < limit ? need : limit + limRelease * (need - limit);
      const g = gain * comp * limit;
      for (const c of ch) c[i] *= g;
    }
  };
}

/* ── Keeping time ───────────────────────────────────────────────────── */

/** Sizes an AAC or Opus packet comes in, in frames. */
const PACKET_FRAMES = [120, 240, 480, 960, 1024, 1920, 2048, 2880];
/** A smaller slip than this is left for the next block to add to. */
const SLIP_MS = 2;

/**
 * Put back the time a decoder loses. A recording's packets carry the real
 * time; decoders join the sound end to end and forget it. On a phone the
 * microphone's clock runs a little slow against the picture (2.2 ms every 3.4 s
 * on Dec 31 2026 clips, 60 ms by the end of a 90 s clip) and sometimes a moment is
 * missing altogether, so sound that is encoded again would creep ahead of the
 * lips. Small slips are stretched into a block with a crossfade (no click);
 * a real hole becomes silence.
 *
 * `stamps`: packet times in seconds, in order. Returns blocks to write for
 * each decoded block; a null return = the packets make no sense, do nothing.
 */
export function createTimekeeper(stamps: readonly number[], rate: number): ((ch: Float32Array<ArrayBuffer>[]) => Float32Array<ArrayBuffer>[][]) | null {
  if (stamps.length < 3) return null;
  const steps = stamps.slice(1).map((t, i) => (t - stamps[i]) * rate).sort((a, b) => a - b);
  const typical = steps[Math.floor(steps.length / 2)];
  const size = PACKET_FRAMES.find((n) => Math.abs(typical - n) < n * 0.02);
  if (size === undefined) return null;
  const slip = (rate * SLIP_MS) / 1000;
  let decoded = 0;
  let added = 0;
  return (ch) => {
    const n = ch[0]?.length ?? 0;
    const k = Math.min(stamps.length - 1, Math.round(decoded / size));
    decoded += n;
    const owed = Math.round((stamps[k] - stamps[0]) * rate) - k * size - added;
    if (n === 0 || Math.abs(owed) < slip) return [ch];
    if (owed > n / 2) {
      added += owed;
      return [ch.map(() => new Float32Array(owed)), ch];
    }
    const by = Math.max(owed, -Math.floor(n / 2));
    added += by;
    return [ch.map((c) => stretch(c, by))];
  };
}

/** A block made `by` frames longer (or shorter), first and last sample unchanged: it fades from itself to itself, moved. */
function stretch(x: Float32Array, by: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(x.length + by);
  const from = Math.max(0, by);
  const span = Math.max(1, Math.min(x.length, out.length) - from);
  for (let i = 0; i < out.length; i++) {
    const w = clamp((i - from) / span, 0, 1);
    out[i] = (w < 1 ? (1 - w) * x[i] : 0) + (w > 0 ? w * x[i - by] : 0);
  }
  return out;
}

/* ── The calls mp4Export makes ──────────────────────────────────── */

/**
 * Listen to a whole clip and decide what it needs. null = leave it alone (silent, or nothing there).
 * `recorded`: the same clip before its noise was removed. Whether a clip is a
 * voice or an empty room is judged on that one: without its hum even a room
 * rises and falls like someone talking, and would be turned all the way up.
 */
export function analyseSound(mono: Float32Array, rate: number, recorded: Float32Array = mono): SoundPlan | null {
  if (mono.length < rate * 0.2) return null;
  const before = loudness(recorded, rate);
  if (!Number.isFinite(before) || before < SILENCE_LUFS) return null;

  // Balance of the clip's louder half: boom (75-200 Hz) against voice (300-3000)
  // against the range that makes words clear (3-6 kHz).
  const clean = filtered(mono, rumbleCut(rate));
  const band = (chain: Coeffs[]): number[] => blockPowers(filtered(clean, chain), rate);
  const low = band([lowpass(200, 0.707, rate)]);
  const voiceBand = [highpass(300, 0.707, rate), lowpass(3000, 0.707, rate)];
  const voice = band(voiceBand);
  const clear = band([highpass(3000, 0.707, rate), highpass(3000, 0.707, rate), lowpass(6000, 0.707, rate)]);
  const sharp = band([highpass(6000, 0.707, rate), highpass(6000, 0.707, rate), lowpass(9000, 0.707, rate), lowpass(9000, 0.707, rate)]);
  const air = band([highpass(10500, 0.707, rate), highpass(10500, 0.707, rate)]);
  const loudFrom = voice.slice().sort((a, b) => a - b)[Math.floor(voice.length / 2)];
  const sum = (b: number[]) => powerDb(b.reduce((p, c, i) => (voice[i] >= loudFrom ? p + c : p), 0) / voice.length);
  const voiceDb = sum(voice);
  const tone = {
    lowDb: -clamp(sum(low) - voiceDb - 3, 0, 12),
    presenceDb: clamp(voiceDb - sum(clear) - 20, 0, 6),
    airDb: -clamp(sum(air) - sum(sharp) + 6, 0, 18),
  };

  // Level: gain to the target, then again for what the compressor took.
  const shaped = filtered(mono, toneChain(tone, rate));
  const now = loudness(shaped, rate);
  // (at the least, what the filters took: a clip never comes out fainter than it went in, unless it was too loud)
  const same = recorded === mono;
  const most = Math.max(gainLimitDb(
    same ? now : loudness(filtered(recorded, toneChain(tone, rate)), rate),
    voiceSpread(same ? voice : blockPowers(filtered(recorded, [...rumbleCut(rate), ...voiceBand]), rate)),
  ), Math.min(MAX_GAIN_DB, (same ? before : loudness(mono, rate)) - now));
  let gainDb = clamp(TARGET_LUFS - now, -12, most);
  for (let round = 0; round < 2 && gainDb < most; round++) {
    const trial = shaped.slice();
    createLeveller(gainDb, rate)([trial]);
    gainDb = clamp(gainDb + clamp(TARGET_LUFS - loudness(trial, rate), 0, 6), -12, most);
  }
  return { ...tone, gainDb, inputLufs: before };
}

/** Apply a plan to consecutive blocks of planar sound, in place. Adds no delay. */
export function createPolisher(plan: SoundPlan, rate: number, channels: number): (ch: Float32Array[]) => void {
  const filters = Array.from({ length: channels }, () => createFilter(toneChain(plan, rate)));
  const level = createLeveller(plan.gainDb, rate);
  return (ch) => {
    ch.forEach((c, i) => filters[i]?.(c));
    level(ch);
  };
}
