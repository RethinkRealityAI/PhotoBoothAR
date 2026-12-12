/**
 * Touch up — a one-tap colour retouch for a booth photo, before it is saved
 * or sent. A colour GRADE, not AI: every pixel is mapped by the same tone
 * curve and colour mix, so a face is never redrawn, only lit better.
 *
 * Runs on the phone, on the finished 1080x1920 capture (frame art included),
 * with plain per-pixel maths: iOS Safari's 2D canvas has no `ctx.filter`
 * (see lib/facePaint/shapes.ts), so CSS-style filters are not an option.
 *
 * Looks are DATA. `DEFAULT_RETOUCH_ID` names the one the booth uses; Dapo
 * picks the final look from sample sets made separately, so swapping it is a
 * new entry here and one constant, nothing else.
 *
 * The pure half (`toneLut`, `retouchPixels`) is unit-tested in node; only
 * `retouchDataUrl` touches the DOM.
 */

export interface RetouchLook {
  id: string;
  label: string;
  /** Brightness gain in stops (0.1 ≈ +7%). Small: phone cameras already expose for faces. */
  exposure: number;
  /** 0..1 lift of the darkest tones (softens under-eye and hairline shadow). */
  shadows: number;
  /** 0..1 strength of a gentle S-curve. */
  contrast: number;
  /** 0..1 saturation boost weighted to MUTED colours, half-strength on skin. */
  vibrance: number;
  /** -1..1 flat saturation change, applied to every colour. */
  saturation: number;
  /** -1..1 colour temperature: + is warmer (more red, less blue). */
  warmth: number;
}

/** PLACEHOLDER default until Dapo chooses from the sample looks: a soft,
 *  flattering glow. Brighter shadows, a touch of contrast, livelier but not
 *  louder colour, and a little warmth for skin under venue lighting. */
export const RETOUCH_LOOKS: Record<string, RetouchLook> = {
  glow: {
    id: 'glow',
    label: 'Glow',
    exposure: 0.08,
    shadows: 0.08,
    contrast: 0.22,
    vibrance: 0.24,
    saturation: 0.02,
    warmth: 0.14,
  },
};

export const DEFAULT_RETOUCH_ID = 'glow';

export function defaultRetouchLook(): RetouchLook {
  return RETOUCH_LOOKS[DEFAULT_RETOUCH_ID];
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** The per-channel tone curve as three 256-entry tables (r, g, b). */
export function toneLut(look: RetouchLook): [Uint8Array, Uint8Array, Uint8Array] {
  const gain = Math.pow(2, look.exposure);
  // Warmth: at most ±6% on red and blue, opposite ways.
  const warmR = 1 + 0.06 * look.warmth;
  const warmB = 1 - 0.06 * look.warmth;
  const luts: [Uint8Array, Uint8Array, Uint8Array] = [new Uint8Array(256), new Uint8Array(256), new Uint8Array(256)];
  for (let i = 0; i < 256; i++) {
    let x = (i / 255) * gain;
    // Shadow lift: peaks in the deep shadows (x = 1/3), zero at pure black
    // (no milky blacks) and gone by the highlights.
    x = clamp01(x);
    x += look.shadows * 2 * x * (1 - x) * (1 - x);
    // Gentle S-curve: blend towards smoothstep.
    x += look.contrast * (x * x * (3 - 2 * x) - x);
    luts[0][i] = Math.round(clamp01(x * warmR) * 255);
    luts[1][i] = Math.round(clamp01(x) * 255);
    luts[2][i] = Math.round(clamp01(x * warmB) * 255);
  }
  return luts;
}

/** Grades RGBA pixels IN PLACE. Alpha is untouched. */
export function retouchPixels(data: Uint8ClampedArray, look: RetouchLook): void {
  const [lr, lg, lb] = toneLut(look);
  const vib = look.vibrance;
  const sat = look.saturation;
  for (let i = 0; i < data.length; i += 4) {
    const r = lr[data[i]];
    const g = lg[data[i + 1]];
    const b = lb[data[i + 2]];
    const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const chroma = (max - min) / 255;
    // Skin sits at r > g > b: boost it half as much, so faces stay natural.
    const skin = r > g && g > b ? 0.5 : 1;
    const amount = sat + vib * (1 - chroma) * skin;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    data[i] = l + (r - l) * (1 + amount);
    data[i + 1] = l + (g - l) * (1 + amount);
    data[i + 2] = l + (b - l) * (1 + amount);
    // Uint8ClampedArray rounds and clamps on write.
  }
}

/** Retouches a photo data URL; resolves to a new JPEG data URL.
 *  Rejects when the image cannot be decoded or the canvas is unavailable. */
export async function retouchDataUrl(dataUrl: string, look: RetouchLook = defaultRetouchLook()): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('retouch: image did not decode'));
    el.src = dataUrl;
  });
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (w === 0 || h === 0) throw new Error('retouch: empty image');
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('retouch: no 2d canvas');
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, w, h);
  retouchPixels(pixels.data, look);
  ctx.putImageData(pixels, 0, 0);
  // Same quality as the booth's own capture (StageCanvas.capturePhoto).
  const out = canvas.toDataURL('image/jpeg', 0.9);
  canvas.width = 0;
  canvas.height = 0;
  return out;
}

/** The guest's last choice, so a guest who likes it gets it on every shot. */
const PREF_KEY = 'bw.touchUp';

export function touchUpPreferred(): boolean {
  try { return localStorage.getItem(PREF_KEY) === '1'; } catch { return false; }
}

export function setTouchUpPreferred(on: boolean): void {
  try {
    if (on) localStorage.setItem(PREF_KEY, '1');
    else localStorage.removeItem(PREF_KEY);
  } catch { /* private mode: the choice just isn't remembered */ }
}
