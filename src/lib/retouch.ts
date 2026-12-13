/**
 * Touch up — a one-tap colour retouch for a booth photo, before it is saved
 * or sent. Classic photo maths, not AI: white balance, levels, tone, colour
 * and sharpness, so a face is never redrawn, only lit better.
 *
 * Three looks Dapo chose (Dec 12 2026) from sample sets, Natural Fix the
 * default: Natural Fix, Event Glow, Crisp Pop. Each is a RECIPE (data) run by
 * one engine, so a new look is a new entry in `RETOUCH_LOOKS`.
 *
 * What it grades: the CAMERA picture only (camera + Effect + 3D props). The
 * Frame, the guest's lettering and the watermark are put back untouched:
 *   result = composite + (graded(base) − base) × (1 − frameAlpha)
 * and the statistics (white balance, levels, median) are measured on the
 * camera picture at quarter size, ignoring the parts the Frame covers. With
 * no layers (a strip card), the whole picture is graded and measured.
 *
 * Pure and DOM-free, so it runs unchanged in node tests, in the retouch
 * worker and on the main thread as the fallback. Values are 0..1 floats,
 * clamped after every step.
 */

export type RetouchLookId = 'natural' | 'glow' | 'pop';

export interface RetouchRecipe {
  /** Gray-world white balance strength (0 = off). Gains clamp to 0.88..1.12. */
  wb: number;
  /** Black/white points as percentiles; `lumaMix` of luminance-based points,
   *  the rest per channel. A measured range under 0.2 is widened to 0.2. */
  levels: { lo: number; hi: number; lumaMix: number };
  /** Tone: x^gamma with gamma = ln(target)/ln(median L), clamped. */
  gamma: { target: number; min: number; max: number };
  /** Per-channel multipliers (warmth). */
  warmth?: [number, number, number];
  /** Shadow lift: x + (1 − x) · amount · (1 − x)^3. */
  shadowLift?: number;
  /** S-curve strength. */
  sCurve: number;
  /** Local contrast on luminance, added to R, G and B. */
  clarity?: { sigma: number; amount: number };
  /** Saturation boost weighted to muted colours, softened on skin hues. */
  vibrance: number;
  /** Highlight bloom, screened back over the picture. */
  glow?: { sigma: number; amount: number };
  /** Edge-preserving smoothing (OpenCV bilateral: diameter, sigmas in 0..255 colour / px space). */
  denoise?: { diameter: number; sigmaColor: number; sigmaSpace: number };
  /** Unsharp mask. */
  sharpen: { sigma: number; amount: number };
}

export interface RetouchLook {
  id: RetouchLookId;
  label: string;
  recipe: RetouchRecipe;
}

export const RETOUCH_LOOKS: readonly RetouchLook[] = [
  {
    id: 'natural',
    label: 'Natural Fix',
    recipe: {
      wb: 0.45,
      levels: { lo: 0.5, hi: 99.8, lumaMix: 0.75 },
      gamma: { target: 0.45, min: 0.75, max: 1.25 },
      sCurve: 0.2,
      vibrance: 0.15,
      sharpen: { sigma: 1, amount: 0.3 },
    },
  },
  {
    id: 'glow',
    label: 'Event Glow',
    recipe: {
      wb: 0.4,
      levels: { lo: 0.5, hi: 99.8, lumaMix: 0.75 },
      gamma: { target: 0.48, min: 0.7, max: 1.25 },
      warmth: [1.035, 1.012, 0.972],
      shadowLift: 0.08,
      sCurve: 0.16,
      vibrance: 0.22,
      glow: { sigma: 24, amount: 0.28 },
      denoise: { diameter: 5, sigmaColor: 18, sigmaSpace: 5 },
      sharpen: { sigma: 1, amount: 0.25 },
    },
  },
  {
    id: 'pop',
    label: 'Crisp Pop',
    recipe: {
      wb: 0.5,
      levels: { lo: 0.6, hi: 99.7, lumaMix: 0.7 },
      gamma: { target: 0.45, min: 0.7, max: 1.25 },
      sCurve: 0.44,
      clarity: { sigma: 18, amount: 0.3 },
      vibrance: 0.32,
      sharpen: { sigma: 1.2, amount: 0.55 },
    },
  },
];

export const DEFAULT_RETOUCH_ID: RetouchLookId = 'natural';

export function retouchLook(id: string): RetouchLook | null {
  return RETOUCH_LOOKS.find((l) => l.id === id) ?? null;
}

/* ── Planes ─────────────────────────────────────────────────────────────── */

export interface Planes { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array }

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function toPlanes(rgba: Uint8ClampedArray, w: number, h: number): Planes {
  const n = w * h;
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    r[i] = rgba[j] / 255; g[i] = rgba[j + 1] / 255; b[i] = rgba[j + 2] / 255;
  }
  return { w, h, r, g, b };
}

/** Box-average downscale by an integer factor (rgba in, rgba out). */
export function downscale(rgba: Uint8ClampedArray, w: number, h: number, f: number): { data: Uint8ClampedArray; w: number; h: number } {
  const ow = Math.max(1, Math.floor(w / f)), oh = Math.max(1, Math.floor(h / f));
  const out = new Uint8ClampedArray(ow * oh * 4);
  const area = f * f;
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      for (let dy = 0; dy < f; dy++) {
        let j = ((y * f + dy) * w + x * f) * 4;
        for (let dx = 0; dx < f; dx++, j += 4) { s0 += rgba[j]; s1 += rgba[j + 1]; s2 += rgba[j + 2]; s3 += rgba[j + 3]; }
      }
      const o = (y * ow + x) * 4;
      out[o] = s0 / area; out[o + 1] = s1 / area; out[o + 2] = s2 / area; out[o + 3] = s3 / area;
    }
  }
  return { data: out, w: ow, h: oh };
}

/* ── Blurs ──────────────────────────────────────────────────────────────── */

function gaussKernel(sigma: number): Float32Array {
  const rad = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(rad * 2 + 1);
  let sum = 0;
  for (let i = -rad; i <= rad; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k[i + rad] = v; sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}

/** Separable convolution, edges clamped. */
function convolve(src: Float32Array, w: number, h: number, k: Float32Array): Float32Array {
  const rad = (k.length - 1) / 2;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        s += src[row + xx] * k[i + rad];
      }
      tmp[row + x] = s;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        s += tmp[yy * w + x] * k[i + rad];
      }
      out[y * w + x] = s;
    }
  }
  return out;
}

/** One running-sum box pass (horizontal then vertical), radius r, edges clamped. */
function boxPass(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[row + (i < 0 ? 0 : i >= w ? w - 1 : i)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = s / d;
      const add = x + r + 1, sub = x - r;
      s += src[row + (add >= w ? w - 1 : add)] - src[row + (sub < 0 ? 0 : sub)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[(i < 0 ? 0 : i >= h ? h - 1 : i) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / d;
      const add = y + r + 1, sub = y - r;
      s += tmp[(add >= h ? h - 1 : add) * w + x] - tmp[(sub < 0 ? 0 : sub) * w + x];
    }
  }
  return out;
}

/** Gaussian blur: exact kernel for small sigma, three box passes for large
 *  (three boxes of radius r have variance r(r+1), so r ≈ σ). */
export function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma <= 0.3) return src.slice();
  if (sigma <= 3) return convolve(src, w, h, gaussKernel(sigma));
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  return boxPass(boxPass(boxPass(src, w, h, r), w, h, r), w, h, r);
}

/* ── Measurement (quarter size, camera only) ────────────────────────────── */

export interface RetouchStats {
  gain: [number, number, number];
  lo: [number, number, number];
  hi: [number, number, number];
  gamma: number;
}

const BINS = 1024;

function percentile(hist: Uint32Array, total: number, p: number): number {
  const target = (p / 100) * total;
  let acc = 0;
  for (let i = 0; i < BINS; i++) {
    acc += hist[i];
    if (acc >= target) return (i + 0.5) / BINS;
  }
  return 1;
}

/**
 * Measures white balance, levels and the tone target on `sample` (rgba,
 * ideally quarter size). `mask` (one alpha byte per pixel) marks the Frame:
 * pixels it covers by half or more are left out. Never returns NaN: an empty
 * sample yields a neutral grade.
 */
export function measure(sample: Uint8ClampedArray, w: number, h: number, recipe: RetouchRecipe, mask?: Uint8ClampedArray | null): RetouchStats {
  const n = w * h;
  const counts = (i: number) => !mask || mask[i] < 128;
  // 1. Gray-world white balance.
  let sr = 0, sg = 0, sb = 0, count = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    if (!counts(i)) continue;
    sr += sample[j]; sg += sample[j + 1]; sb += sample[j + 2]; count++;
  }
  if (count === 0) return { gain: [1, 1, 1], lo: [0, 0, 0], hi: [1, 1, 1], gamma: 1 };
  const means = [sr / count, sg / count, sb / count];
  const all = (means[0] + means[1] + means[2]) / 3;
  const gain = means.map((m) => {
    const g0 = m > 0 ? all / m : 1;
    const g = g0 < 0.88 ? 0.88 : g0 > 1.12 ? 1.12 : g0;
    return 1 + (g - 1) * recipe.wb;
  }) as [number, number, number];

  // 2. Levels, measured after white balance.
  const hl = new Uint32Array(BINS), hr = new Uint32Array(BINS), hg = new Uint32Array(BINS), hb = new Uint32Array(BINS);
  const bin = (x: number) => Math.min(BINS - 1, Math.max(0, Math.floor(x * BINS)));
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    if (!counts(i)) continue;
    const r = clamp01((sample[j] / 255) * gain[0]);
    const g = clamp01((sample[j + 1] / 255) * gain[1]);
    const b = clamp01((sample[j + 2] / 255) * gain[2]);
    hl[bin(luma(r, g, b))]++; hr[bin(r)]++; hg[bin(g)]++; hb[bin(b)]++;
  }
  const { lo: plo, hi: phi, lumaMix } = recipe.levels;
  const lL = percentile(hl, count, plo), hL = percentile(hl, count, phi);
  const lo: [number, number, number] = [0, 0, 0];
  const hi: [number, number, number] = [1, 1, 1];
  [hr, hg, hb].forEach((hist, c) => {
    let l = lumaMix * lL + (1 - lumaMix) * percentile(hist, count, plo);
    let u = lumaMix * hL + (1 - lumaMix) * percentile(hist, count, phi);
    if (u - l < 0.2) {
      // Too flat to stretch safely (a blank wall, a dark room): widen to 0.2
      // about its middle, kept inside 0..1.
      const mid = Math.min(0.9, Math.max(0.1, (u + l) / 2));
      l = mid - 0.1;
      u = mid + 0.1;
    }
    lo[c] = l; hi[c] = u;
  });

  // 3. Median luminance after levels → gamma.
  const hm = new Uint32Array(BINS);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    if (!counts(i)) continue;
    const r = clamp01((clamp01((sample[j] / 255) * gain[0]) - lo[0]) / (hi[0] - lo[0]));
    const g = clamp01((clamp01((sample[j + 1] / 255) * gain[1]) - lo[1]) / (hi[1] - lo[1]));
    const b = clamp01((clamp01((sample[j + 2] / 255) * gain[2]) - lo[2]) / (hi[2] - lo[2]));
    hm[bin(luma(r, g, b))]++;
  }
  const med = Math.min(0.95, Math.max(0.05, percentile(hm, count, 50)));
  const { target, min, max } = recipe.gamma;
  const gm = Math.log(target) / Math.log(med);
  const gamma = gm < min ? min : gm > max ? max : gm;
  return { gain, lo, hi, gamma };
}

/* ── Grading ────────────────────────────────────────────────────────────── */

const ROLL_K = 0.82;
const ROLL_NORM = 1 - Math.exp(-1.6);
/** Soft highlight shoulder above 0.82 (1.0 maps to 1.0). */
export function rollOff(x: number): number {
  if (x <= ROLL_K) return x;
  return ROLL_K + (0.18 * (1 - Math.exp((-1.6 * (x - ROLL_K)) / 0.18))) / ROLL_NORM;
}

/** Skin-tone weight from hue in degrees (peak at 25°). */
export function skinWeight(hueDeg: number): number {
  let d = Math.abs(hueDeg - 25);
  if (d > 180) d = 360 - d;
  return Math.exp(-((d / 22) ** 2));
}

/**
 * Grades the planes IN PLACE. `scale` (< 1 for a thumbnail) shrinks every
 * spatial size (blur sigmas, denoise window) so a small preview looks like
 * the full photo.
 */
export function gradePlanes(p: Planes, recipe: RetouchRecipe, stats: RetouchStats, scale = 1): void {
  const { w, h, r: R, g: G, b: B } = p;
  const n = w * h;
  const { gain, lo, hi, gamma } = stats;
  const span = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const warm = recipe.warmth ?? [1, 1, 1];
  const lift = recipe.shadowLift ?? 0;
  const a = recipe.sCurve;
  // The per-channel chain (WB → levels → gamma → roll-off → warmth → shadow
  // lift → S-curve) as three 4096-step curves, interpolated.
  const SIZE = 4096;
  const curves = [0, 1, 2].map((c) => {
    const t = new Float32Array(SIZE + 1);
    for (let i = 0; i <= SIZE; i++) {
      let x = clamp01((i / SIZE) * gain[c]);
      x = clamp01((x - lo[c]) / span[c]);
      x = Math.pow(x, gamma);
      x = clamp01(rollOff(x));
      x = clamp01(x * warm[c]);
      if (lift > 0) { const d = 1 - x; x = clamp01(x + d * lift * d * d * d); }
      x = clamp01(x + (x * x * (3 - 2 * x) - x) * a);
      t[i] = x;
    }
    return t;
  });
  const look = (t: Float32Array, x: number) => {
    const f = x * SIZE;
    const i = f | 0;
    return i >= SIZE ? t[SIZE] : t[i] + (t[i + 1] - t[i]) * (f - i);
  };
  for (let i = 0; i < n; i++) {
    R[i] = look(curves[0], R[i]); G[i] = look(curves[1], G[i]); B[i] = look(curves[2], B[i]);
  }

  // Clarity: local luminance contrast, strongest in the midtones.
  if (recipe.clarity) {
    const L = new Float32Array(n);
    for (let i = 0; i < n; i++) L[i] = luma(R[i], G[i], B[i]);
    const bl = blur(L, w, h, recipe.clarity.sigma * scale);
    const amt = recipe.clarity.amount;
    for (let i = 0; i < n; i++) {
      const l = L[i];
      const d = (l - bl[i]) * amt * 4 * l * (1 - l);
      R[i] = clamp01(R[i] + d); G[i] = clamp01(G[i] + d); B[i] = clamp01(B[i] + d);
    }
  }

  // Vibrance (HSV saturation; hue and value kept).
  const v = recipe.vibrance;
  if (v !== 0) {
    for (let i = 0; i < n; i++) {
      const r = R[i], g = G[i], b = B[i];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      if (max <= 0 || max === min) continue;
      const S = (max - min) / max;
      const c = max - min;
      let hue: number;
      if (max === r) hue = 60 * (((g - b) / c) % 6);
      else if (max === g) hue = 60 * ((b - r) / c + 2);
      else hue = 60 * ((r - g) / c + 4);
      if (hue < 0) hue += 360;
      const S2 = Math.min(1, S * (1 + v * (1 - S) * (1 - 0.6 * skinWeight(hue))));
      const k = S2 / S;
      R[i] = clamp01(max - (max - r) * k); G[i] = clamp01(max - (max - g) * k); B[i] = clamp01(max - (max - b) * k);
    }
  }

  // Glow: blurred highlights screened back on.
  if (recipe.glow) {
    const amt = recipe.glow.amount;
    const sig = recipe.glow.sigma * scale;
    const hr = new Float32Array(n), hg = new Float32Array(n), hb = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const m = clamp01((luma(R[i], G[i], B[i]) - 0.6) / 0.4);
      hr[i] = m * R[i]; hg[i] = m * G[i]; hb[i] = m * B[i];
    }
    const br = blur(hr, w, h, sig), bg = blur(hg, w, h, sig), bb = blur(hb, w, h, sig);
    for (let i = 0; i < n; i++) {
      R[i] = clamp01(1 - (1 - R[i]) * (1 - br[i] * amt));
      G[i] = clamp01(1 - (1 - G[i]) * (1 - bg[i] * amt));
      B[i] = clamp01(1 - (1 - B[i]) * (1 - bb[i] * amt));
    }
  }

  // Bilateral denoise (skipped when the window shrinks below one pixel).
  if (recipe.denoise) {
    const rad = Math.floor((recipe.denoise.diameter * scale) / 2);
    if (rad >= 1) bilateral(p, rad, recipe.denoise.sigmaColor / 255, recipe.denoise.sigmaSpace * scale);
  }

  // Unsharp mask.
  const sh = recipe.sharpen;
  if (sh.amount > 0 && sh.sigma * scale > 0.3) {
    for (const ch of [R, G, B]) {
      const bl = blur(ch, w, h, sh.sigma * scale);
      for (let i = 0; i < n; i++) ch[i] = clamp01(ch[i] + (ch[i] - bl[i]) * sh.amount);
    }
  }
}

/** OpenCV-style bilateral filter (colour distance over R, G and B), in place. */
function bilateral(p: Planes, rad: number, sigmaColor: number, sigmaSpace: number): void {
  const { w, h, r: R, g: G, b: B } = p;
  const offs: number[] = [], ox: number[] = [], oy: number[] = [], sw: number[] = [];
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dy * dy > rad * rad) continue;
      ox.push(dx); oy.push(dy); offs.push(dy * w + dx);
      sw.push(Math.exp(-(dx * dx + dy * dy) / (2 * sigmaSpace * sigmaSpace)));
    }
  }
  // Colour weight from the squared distance (0..3), tabulated.
  const LUT = 4096;
  const maxD2 = 3;
  const cw = new Float32Array(LUT + 1);
  for (let i = 0; i <= LUT; i++) cw[i] = Math.exp(-((i / LUT) * maxD2) / (2 * sigmaColor * sigmaColor));
  const oR = new Float32Array(R.length), oG = new Float32Array(G.length), oB = new Float32Array(B.length);
  const taps = offs.length;
  for (let y = 0; y < h; y++) {
    const inner = y >= rad && y < h - rad;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r0 = R[i], g0 = G[i], b0 = B[i];
      let sr = 0, sg = 0, sb = 0, sum = 0;
      const fast = inner && x >= rad && x < w - rad;
      for (let t = 0; t < taps; t++) {
        let j: number;
        if (fast) j = i + offs[t];
        else {
          const xx = Math.min(w - 1, Math.max(0, x + ox[t]));
          const yy = Math.min(h - 1, Math.max(0, y + oy[t]));
          j = yy * w + xx;
        }
        const dr = R[j] - r0, dg = G[j] - g0, db = B[j] - b0;
        const d2 = dr * dr + dg * dg + db * db;
        const wt = sw[t] * cw[Math.min(LUT, (d2 * (LUT / maxD2)) | 0)];
        sr += R[j] * wt; sg += G[j] * wt; sb += B[j] * wt; sum += wt;
      }
      oR[i] = sr / sum; oG[i] = sg / sum; oB[i] = sb / sum;
    }
  }
  R.set(oR); G.set(oG); B.set(oB);
}

/* ── Whole job ──────────────────────────────────────────────────────────── */

export interface RetouchJob {
  w: number;
  h: number;
  /** The capture as saved (Frame, lettering and watermark included). */
  composite: Uint8ClampedArray;
  /** The camera picture under the Frame, same size; absent = grade `composite`. */
  base?: Uint8ClampedArray | null;
  /** Frame coverage, rgba (alpha used), same size; absent = nothing covered. */
  mask?: Uint8ClampedArray | null;
  lookId: RetouchLookId;
  /** Spatial scale for a thumbnail (1 = full size). */
  scale?: number;
}

/** Runs one look; returns the finished rgba (a new buffer). */
export function runRetouch(job: RetouchJob): Uint8ClampedArray {
  const look = retouchLook(job.lookId) ?? retouchLook(DEFAULT_RETOUCH_ID)!;
  const { w, h, composite } = job;
  const base = job.base ?? composite;
  const scale = job.scale ?? 1;
  // Measure on the camera picture at quarter size (about 270 px wide).
  const f = Math.max(1, Math.round((w / 1080) * 4));
  const small = f > 1 ? downscale(base, w, h, f) : { data: base, w, h };
  let smallMask: Uint8ClampedArray | null = null;
  if (job.mask) {
    const m = f > 1 ? downscale(job.mask, w, h, f).data : job.mask;
    smallMask = new Uint8ClampedArray(small.w * small.h);
    for (let i = 0; i < smallMask.length; i++) smallMask[i] = m[i * 4 + 3];
  }
  const stats = measure(small.data, small.w, small.h, look.recipe, smallMask);
  const planes = toPlanes(base, w, h);
  gradePlanes(planes, look.recipe, stats, scale);
  const out = new Uint8ClampedArray(w * h * 4);
  const layered = !!job.base;
  const mask = job.mask;
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const gr = planes.r[i] * 255, gg = planes.g[i] * 255, gb = planes.b[i] * 255;
    if (!layered) {
      out[j] = gr; out[j + 1] = gg; out[j + 2] = gb; out[j + 3] = composite[j + 3];
      continue;
    }
    const keep = 1 - (mask ? mask[j + 3] / 255 : 0);
    out[j] = composite[j] + (gr - base[j]) * keep;
    out[j + 1] = composite[j + 1] + (gg - base[j + 1]) * keep;
    out[j + 2] = composite[j + 2] + (gb - base[j + 2]) * keep;
    out[j + 3] = composite[j + 3];
  }
  return out;
}

/* ── Remembered choice ──────────────────────────────────────────────────── */

const PREF_KEY = 'bw.touchUp';

/** The look this phone last chose, or null for "Original". */
export function preferredLook(): RetouchLookId | null {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v !== null && retouchLook(v) ? (v as RetouchLookId) : null;
  } catch { return null; }
}

export function setPreferredLook(id: RetouchLookId | null): void {
  try {
    if (id) localStorage.setItem(PREF_KEY, id);
    else localStorage.removeItem(PREF_KEY);
  } catch { /* private mode: the choice just isn't remembered */ }
}
