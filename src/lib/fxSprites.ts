/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Where each burst sprite lives on its sheet, and how a neutral one is given a
 * colour — PURE (no DOM), so the layout and the tint are tested without a
 * canvas. The sheets are rendered offline with real materials and studio light
 * (scripts/fx-atlas); components/booth/burstDraw.ts loads and stamps them.
 *
 * `neutral` strips are silver / white so ONE render serves every event: the
 * booth multiplies in the event's own colours and keeps the reflections white,
 * which is what makes a gold piece read as foil and not as a yellow square.
 */
export const FX_CELL = 128;
export const FX_COLS = 8;

export type FxSheet = 'neutral' | 'festive' | 'light' | 'bubble';
export const FX_SHEET_URLS: Record<FxSheet, string> = {
  neutral: '/fx/neutral.webp',
  festive: '/fx/festive.webp',
  light: '/fx/light.webp',
  bubble: '/fx/bubble.webp',
};

export interface FxStrip {
  sheet: FxSheet;
  /** Index of the first cell, counting along rows of FX_COLS. */
  first: number;
  frames: number;
  /** Tintable strips: how the material takes a colour (absent = drawn as rendered). */
  tint?: { base: number; shine: number };
}

export const FX_STRIPS = {
  foil: { sheet: 'neutral', first: 0, frames: 16, tint: { base: 0.52, shine: 0.7 } },
  ribbon: { sheet: 'neutral', first: 16, frames: 8, tint: { base: 0.6, shine: 0.76 } },
  petal: { sheet: 'neutral', first: 24, frames: 8, tint: { base: 0.86, shine: 0.985 } },
  heart: { sheet: 'neutral', first: 32, frames: 8, tint: { base: 0.76, shine: 0.86 } },
  butterfly: { sheet: 'neutral', first: 40, frames: 8, tint: { base: 0.86, shine: 0.97 } },
  gift: { sheet: 'festive', first: 0, frames: 8 },
  cane: { sheet: 'festive', first: 8, frames: 8 },
  bell: { sheet: 'festive', first: 16, frames: 8 },
  mint: { sheet: 'festive', first: 24, frames: 8 },
  star: { sheet: 'festive', first: 32, frames: 8 },
  fire: { sheet: 'light', first: 0, frames: 16, tint: { base: 1, shine: 2 } },
  snow: { sheet: 'light', first: 16, frames: 4 },
  ice: { sheet: 'light', first: 20, frames: 4 },
  glint: { sheet: 'light', first: 24, frames: 1, tint: { base: 1, shine: 2 } },
  bokeh: { sheet: 'light', first: 25, frames: 1, tint: { base: 1, shine: 2 } },
  glow: { sheet: 'light', first: 26, frames: 1, tint: { base: 1, shine: 2 } },
  fleck: { sheet: 'light', first: 27, frames: 3, tint: { base: 0.8, shine: 0.96 } },
  mist: { sheet: 'light', first: 30, frames: 2, tint: { base: 1, shine: 2 } },
} as const satisfies Record<string, FxStrip>;
export type FxStripId = keyof typeof FX_STRIPS;

/** Top-left of a strip's frame on its sheet, px. Wraps, so any phase is safe. */
export function stripCell(id: FxStripId, frame: number): { x: number; y: number } {
  const s = FX_STRIPS[id];
  const i = s.first + (((Math.floor(frame) % s.frames) + s.frames) % s.frames);
  return { x: (i % FX_COLS) * FX_CELL, y: Math.floor(i / FX_COLS) * FX_CELL };
}

/** 0..1 ramp between a and b. */
function ramp(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Colour neutral RGBA pixels in place: the material's mid grey (`base`) becomes
 * the colour itself, shadows darken it, and anything brighter than `shine` is a
 * reflection, which stays white whatever the colour.
 */
export function tintPixels(px: Uint8ClampedArray, rgb: readonly [number, number, number], tint: { base: number; shine: number }): void {
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const l = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
    const k = Math.min(1.22, l / tint.base);
    const w = tint.shine < 1 ? ramp(tint.shine, Math.min(1, tint.shine + 0.24), l) * 0.88 : 0;
    for (let c = 0; c < 3; c++) {
      const v = Math.min(255, rgb[c] * k);
      px[i + c] = v + (255 - v) * w;
    }
  }
}

/** 'r,g,b' → a triple (anything unreadable is white). */
export function parseRgb(color: string): [number, number, number] {
  const p = color.split(',').map(Number);
  return p.length === 3 && p.every((n) => Number.isFinite(n)) ? [p[0], p[1], p[2]] : [255, 255, 255];
}

/** The foil mix when an event has no colours of its own: metals, not a rainbow. */
export const DEFAULT_FX_PALETTE: readonly string[] = ['232,178,74', '240,205,150', '214,222,232', '222,140,120', '120,150,214'];

/**
 * An event's accents as foil: each lifted to a brightness that still reads as a
 * lit metal (a near-black accent would be a hole in the picture), closed with
 * champagne and silver so a one-colour theme still sparkles.
 */
export function fxPalette(accents: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const a of accents ?? []) {
    const m = /^#([0-9a-f]{6})$/i.exec(a.trim());
    if (!m) continue;
    const n = parseInt(m[1], 16);
    const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const top = Math.max(...rgb, 1);
    const lift = top < 170 ? 170 / top : 1;
    const c = rgb.map((v) => Math.round(Math.min(255, v * lift + (lift > 1 ? 10 : 0)))).join(',');
    if (!out.includes(c)) out.push(c);
    if (out.length === 5) break;
  }
  if (out.length === 0) return [...DEFAULT_FX_PALETTE];
  return [...out, '244,222,178', '220,226,236'];
}
