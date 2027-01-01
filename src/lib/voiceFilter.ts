/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The voice-aware half of a booth clip's noise removal: RNNoise, a small
 * neural network trained to tell speech from everything else, as WebAssembly
 * (100 KB over the wire, fetched in the MP4 worker while a guest records).
 *
 * Only where the noise is hiss (soundDenoise.ts hissStrength), after that was
 * taken down: there it cleans the gaps between words. In a crowd or music it
 * does not run: it, and two networks 100 times its size (DeepFilterNet3,
 * DPDFNet), took a crowd's countdown and a singalong out of real clips.
 */

/** At full strength, how far down (dB) the sound RNNoise calls "not a voice" is kept: a room, not a dead line. */
export const KEEP_DB = -20;
/** RNNoise works in 10 ms steps at 48 kHz only, and hands each back one step later. */
export const VOICE_RATE = 48_000;
const STEP = 480;

interface RnnModule {
  HEAPF32: Float32Array;
  _malloc(bytes: number): number;
  _free(at: number): void;
  _rnnoise_create(model: number): number;
  _rnnoise_destroy(state: number): void;
  _rnnoise_process_frame(state: number, out: number, input: number): number;
}

/** Less of a clip than this is someone talking: there is no voice to clean up around, only music or a room. */
const NO_VOICE = 0.05;
const KEEP_NO_VOICE_DB = -6;

/** `keepDb`: how far down what is not a voice is kept (0 = all of it). */
export type VoiceFilter = (x: Float32Array, keepDb: number) => Float32Array<ArrayBuffer>;

/** Wrap a loaded module as: mono 48 kHz samples in, the same length and timing out. */
export function voiceFilterFrom(mod: RnnModule): VoiceFilter {
  return (x, keepDb) => {
    const out = new Float32Array(x.length);
    const state = mod._rnnoise_create(0);
    const at = mod._malloc(STEP * 4);
    let steps = 0;
    let voiced = 0;
    try {
      for (let k = 0; k < x.length + STEP; k += STEP) {
        // (looked up each time: the heap moves when it grows)
        const io = mod.HEAPF32.subarray(at >> 2, (at >> 2) + STEP);
        for (let i = 0; i < STEP; i++) io[i] = (k + i < x.length ? x[k + i] : 0) * 32767;
        if (mod._rnnoise_process_frame(state, at, at) > 0.5) voiced += 1;
        steps += 1;
        const done = mod.HEAPF32.subarray(at >> 2, (at >> 2) + STEP);
        for (let i = 0, to = k - STEP; i < STEP; i++, to++) if (to >= 0 && to < x.length) out[to] = done[i] / 32767;
      }
    } finally {
      mod._rnnoise_destroy(state);
      mod._free(at);
    }
    const keep = 10 ** ((voiced < steps * NO_VOICE ? Math.max(keepDb, KEEP_NO_VOICE_DB) : keepDb) / 20);
    for (let i = 0; i < out.length; i++) out[i] = out[i] * (1 - keep) + x[i] * keep;
    return out;
  };
}

let loaded: Promise<VoiceFilter> | null = null;

/** The filter, loading it on first use. Rejects when it cannot load (the clip then goes without it). */
export function loadVoiceFilter(): Promise<VoiceFilter> {
  loaded ??= Promise.all([
    import('@jitsi/rnnoise-wasm/dist/rnnoise.js'),
    import('@jitsi/rnnoise-wasm/dist/rnnoise.wasm?url'),
  ])
    .then(([glue, url]) => glue.default({ locateFile: () => url.default }))
    .then((mod) => voiceFilterFrom(mod as RnnModule));
  loaded.catch(() => { loaded = null; });
  return loaded;
}
