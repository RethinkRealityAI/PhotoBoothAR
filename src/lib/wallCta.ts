/**
 * The colour of the Sent! screen's "See it on the wall" button.
 *
 * Download and Share wear the event's own accent (the foil). The wall button
 * sits right under them and must not be mistaken for a third copy of them, so
 * it takes a COMPLEMENTARY colour of the event's theme, chosen in this order:
 *
 *   1. a theme pack's own pick (a colour already in that pack's artwork, e.g.
 *      the island's verdigris), because a plain hue flip of gold is a cold
 *      blue that belongs to none of the packs;
 *   2. one of the host's accent colours whose hue is well away from the main
 *      accent (the host chose it, so it is on brand);
 *   3. the main accent's hue turned half way round the colour wheel.
 *
 * Whatever comes out is pulled into a saturation/lightness band that reads as a
 * bright button on any background, and its label colour is picked (and the
 * lightness nudged) so the label passes WCAG AA (4.5:1) on BOTH ends of the
 * gradient. Pure: no DOM, tested in wallCta.test.ts.
 */

export interface WallCtaColors {
  /** Gradient start (top-left) and end, as #RRGGBB. */
  from: string;
  to: string;
  /** Label + icon colour. */
  text: string;
  /** "r, g, b" of the middle colour, for rgba() glows. */
  glowRgb: string;
}

/** Packs whose artwork already holds a colour that sings next to its gold. */
const PACK_COMPLEMENT: Readonly<Record<string, string>> = {
  'island-golden-hour': '#2FB3A0', // verdigris (named in the pack's blurb)
  'christmas-village': '#D2484A', // cranberry
  'garden-romance': '#E8909F', // blush rose
  'balloon-party': '#2FCFC4', // turquoise against plum and gold
  'midnight-sparkle': '#7C9EFF', // string-light blue
};

/** Used when the accent has no hue to turn (white, silver, black). */
const NEUTRAL_FALLBACK = '#8B9CFF';

const HEX = /^#?([0-9a-f]{6})$/i;

interface Hsl { h: number; s: number; l: number }

function parseHex(hex: unknown): [number, number, number] | null {
  if (typeof hex !== 'string') return null;
  // getComputedStyle can hand back rgb()/rgba() for a theme var.
  const fn = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i.exec(hex.trim());
  if (fn) {
    const c = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
    return c.every((v) => v <= 255) ? (c as [number, number, number]) : null;
  }
  const m = HEX.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHsl([r8, g8, b8]: [number, number, number]): Hsl {
  const r = r8 / 255, g = g8 / 255, b = b8 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

function toRgb({ h, s, l }: Hsl): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
      : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255)) as [number, number, number];
}

function hex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

const DARK: [number, number, number] = [11, 11, 18];
const LIGHT: [number, number, number] = [255, 255, 255];
const AA = 4.5;
/** Lightness above/below the middle for the two gradient ends. */
const SPREAD = 0.07;

/** The complementary colour the button starts from (before tuning). */
export function wallCtaBase(accentHex: unknown, accentHexes: readonly unknown[] = [], pack?: unknown): string {
  if (typeof pack === 'string' && PACK_COMPLEMENT[pack]) return PACK_COMPLEMENT[pack];
  const accent = parseHex(accentHex) ?? parseHex(accentHexes[0]);
  if (!accent) return NEUTRAL_FALLBACK;
  const a = toHsl(accent);
  if (a.s < 0.15) return NEUTRAL_FALLBACK;
  for (const c of accentHexes) {
    const rgb = parseHex(c);
    if (!rgb) continue;
    const o = toHsl(rgb);
    if (o.s >= 0.35 && hueGap(o.h, a.h) >= 75) return hex(rgb);
  }
  return hex(toRgb({ h: (a.h + 180) % 360, s: a.s, l: a.l }));
}

export function wallCtaColors(accentHex: unknown, accentHexes: readonly unknown[] = [], pack?: unknown): WallCtaColors {
  const base = toHsl(parseHex(wallCtaBase(accentHex, accentHexes, pack))!);
  const s = Math.min(0.85, Math.max(0.55, base.s));
  let l = Math.min(0.62, Math.max(0.5, base.l));
  const ends = (mid: number) => [
    toRgb({ h: base.h, s, l: Math.min(0.9, mid + SPREAD) }),
    toRgb({ h: base.h, s, l: Math.max(0.1, mid - SPREAD) }),
  ] as const;
  const worst = (text: [number, number, number], mid: number) => {
    const [a, b] = ends(mid);
    return Math.min(contrast(text, a), contrast(text, b));
  };
  // The label that already reads better, then nudge the fill until it passes.
  const text = worst(DARK, l) >= worst(LIGHT, l) ? DARK : LIGHT;
  for (let i = 0; i < 40 && worst(text, l) < AA; i++) {
    l = text === DARK ? Math.min(0.83, l + 0.01) : Math.max(0.17, l - 0.01);
  }
  const [from, to] = ends(l);
  const mid = toRgb({ h: base.h, s, l });
  return { from: hex(from), to: hex(to), text: hex(text), glowRgb: mid.join(', ') };
}
