/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The Face Paint design registry: procedural looks (the eight originals plus a
 * Christmas set), each drawn into
 * TEXTURE space relative to facial landmarks (features.ts), never at fixed uv
 * pixels. Every design takes up to three colours in slot order; the studio fills
 * them from the event theme and the host can override each one.
 *
 * Determinism is a contract (facePaint.test.ts): the same spec paints the same
 * calls every time — glitter positions come from a seeded PRNG, never
 * Math.random — so a guest's photo, the studio thumbnail and the booth all agree.
 */
import { lerpPt, type FaceFrame, type Pt } from './features';
import {
  angleOf, arcLengths, cubicPts, dot, ellipseAt, hard, heartPath, hollyLeafPath, polylinePath, polyNormals,
  quadPts, ribbonPath, rng, roundEnds, snowflakePath, soft, softBlob, spiralPts, starPath, taperPath, type PaintContext,
} from './shapes';
import { cloudPath } from './shapes';
import {
  champagnePop, festivalGems, galaxyVeil, jackFrost, jadeScales, lightTheTree, midasGold, midnightClock, moltenLava, nordicKnit, oceanGlow, type LiveDraw,
} from './livePaints';
import { SIDES, c, edge, eyeCentre, flowPts, glint, shift, sided, withTransform, type Side } from './kit';

export const FACE_PAINT_DESIGN_IDS = [
  'game-day',
  'flag-cheeks',
  'eye-black',
  'glitter-freckles',
  'hearts',
  'stars',
  'tiger',
  'sugar-skull',
  'candy-cane',
  'rudolph',
  'snowflakes',
  'frost-queen',
  'gingerbread',
  // Party (year-round), second wave
  'butterfly',
  'hero-mask',
  'rainbow',
  'lightning-bolt',
  'unicorn',
  'cat',
  'neon-tribal',
  // Flags (full-face and cheek pairs), for team and heritage nights
  'saltire-face',
  'tricolour-face',
  'rival-flags',
  'saltire-cheeks',
  // Celebration (weddings, anniversaries, galas)
  'wedding-rings',
  'gilded-lace',
  'hibiscus-bloom',
  // Christmas, second wave
  'holly-sprig',
  'peppermint-swirl',
  'fairy-lights',
  'nutcracker',
  'north-star',
  // Travel (ports of call)
  'lotus-garland',
  'lantern-festival',
  'orchid-vine',
  'golden-dragon',
  'harbour-neon',
  'thai-gold',
  'blue-porcelain',
  'coral-reef',
  'midnight-fireworks',
  // Living paints (livePaints.ts): real materials, most with a second coat a gesture sets off
  'midas-gold',
  'festival-gems',
  'galaxy-veil',
  'molten-lava',
  'jack-frost',
  'light-the-tree',
  'nordic-knit',
  'midnight-clock',
  'champagne-pop',
  'jade-scales',
  'ocean-glow',
] as const;
export type FacePaintDesignId = (typeof FACE_PAINT_DESIGN_IDS)[number];

/** Where a colour slot's default comes from: an event theme token, or a fixed hex. */
export type ColorSource = 'accent' | 'accent2' | 'accent3' | `#${string}`;

export interface ThemeColors {
  accent: string;
  accent2: string;
  accent3: string;
}

export interface FacePaintDesign {
  id: FacePaintDesignId;
  name: string;
  blurb: string;
  /** Slot labels + default sources, in the order `colors[]` is read. */
  slots: { label: string; source: ColorSource }[];
  draw: (ctx: PaintContext, f: FaceFrame, colors: string[]) => void;
  /**
   * Covers the whole face. The paint layer shades these fully by the guest's
   * own skin luminance (so it reads as pigment, not a rubber mask); accent
   * designs keep a lighter touch and stay crisp.
   */
  fullFace?: true;
  /**
   * Picker shelf (FACE_PAINT_CATEGORIES). Optional: a design without one
   * lands on the first shelf, so a new design never needs picker code.
   */
  category?: FacePaintCategory;
  /**
   * Living twinkle: FacePaintLayer adds a subtle time-driven glint over the
   * paint (frozen still under prefers-reduced-motion). A REGISTRY property, not
   * a stored-spec field — so it is opt-in per design, and none of the first
   * eight designs carries it (their saved scenes render exactly as before;
   * facePaint.test.ts pins that).
   */
  shimmer?: true;
  /**
   * What the paint is made of (FacePaintLayer lights it per pixel). `slots`
   * gives each colour slot a material, `draw` is the material-aware painter;
   * `coat` when a gesture spreads a second coat from there (reactions.ts).
   */
  live?: { draw: LiveDraw; slots: PaintMaterial[]; coat?: SpreadFrom };
  /** This colour slot is gold leaf: whatever is painted in it glints like metal. */
  foilSlot?: number;
}

/** foil = metal leaf · glitter = loose flakes · glow = lit from inside · matte = plain pigment. */
export type PaintMaterial = 'foil' | 'glitter' | 'glow' | 'matte';
/** Where on the face a second coat starts spreading. */
export type SpreadFrom = 'mouth' | 'brow' | 'edges';

/** Picker shelves, in display order. The builder hides a shelf with no designs. */
export const FACE_PAINT_CATEGORIES = [
  { id: 'everyday', label: 'Everyday' },
  { id: 'party', label: 'Party' },
  { id: 'holiday', label: 'Holiday' },
  { id: 'flags', label: 'Flags' },
  { id: 'celebration', label: 'Celebration' },
  { id: 'travel', label: 'Travel' },
] as const;
export type FacePaintCategory = (typeof FACE_PAINT_CATEGORIES)[number]['id'];
export const DEFAULT_FACE_PAINT_CATEGORY: FacePaintCategory = 'everyday';

/** The shelf a design sits on (its own category, else the default shelf). */
export function categoryOf(d: Pick<FacePaintDesign, 'category'>): FacePaintCategory {
  return d.category ?? DEFAULT_FACE_PAINT_CATEGORY;
}

/** Fallback when the event theme is unreadable (the platform's beam gold). */
export const DEFAULT_THEME: ThemeColors = { accent: '#d4a017', accent2: '#f3d47a', accent3: '#7a5a18' };

/* ── designs ─────────────────────────────────────────────────────────── */

function gameDay(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const stripes = Math.max(2, Math.min(3, colors.length));
  const h = E * 0.085;
  for (const s of SIDES) {
    const k = sided(f, s);
    // Along the cheekbone just under the eye, tilting down and outward.
    const centre = lerpPt(lerpPt(k.eyeBot, k.eyeOuter, 0.4), k.cheekbone, 0.62);
    // Eye line, flipped on the left so +x always points screen-right; then a
    // tilt that drops the OUTER end (negative on the left, positive on the right).
    const rot = angleOf(k.eyeInner, k.eyeOuter) + (s === 'L' ? Math.PI : 0) + k.out * 0.32;
    withTransform(ctx, centre, rot, () => {
      ctx.lineCap = 'round';
      ctx.lineWidth = h;
      for (let i = 0; i < stripes; i++) {
        const col = c(colors, i, '#ffffff');
        soft(ctx, col, edge(f));
        ctx.strokeStyle = col;
        const y = (i - (stripes - 1) / 2) * h * 1.35;
        const half = E * (0.22 - i * 0.015);
        ctx.beginPath();
        ctx.moveTo(-half, y);
        ctx.lineTo(half, y);
        ctx.stroke();
      }
    });
  }
  hard(ctx);
}

function flagCheeks(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const w = E * 0.44;
  const h = E * 0.28;
  const bands = Math.max(1, Math.min(3, colors.length));
  for (const s of SIDES) {
    const k = sided(f, s);
    const centre = lerpPt(lerpPt(k.cheek, k.cheekbone, 0.45), k.underEye, 0.25);
    withTransform(ctx, centre, -k.out * 0.08, () => {
      // A gently waving flag: wavy top/bottom edges, straight hoist.
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2);
      ctx.bezierCurveTo(-w / 6, -h / 2 - h * 0.12, w / 6, -h / 2 + h * 0.12, w / 2, -h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.bezierCurveTo(w / 6, h / 2 + h * 0.12, -w / 6, h / 2 - h * 0.12, -w / 2, h / 2);
      ctx.closePath();
      soft(ctx, c(colors, 0, '#ffffff'), edge(f, 0.8));
      ctx.fillStyle = c(colors, 0, '#ffffff');
      ctx.fill();
      ctx.clip();
      hard(ctx);
      for (let i = 0; i < bands; i++) {
        ctx.fillStyle = c(colors, i, '#ffffff');
        ctx.fillRect(-w / 2 + (i * w) / bands, -h, w / bands + 0.5, h * 2);
      }
      ctx.restore();
    });
  }
  hard(ctx);
}

function eyeBlack(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const col = c(colors, 0, '#121212');
  soft(ctx, col, edge(f, 1.4));
  ctx.fillStyle = col;
  for (const s of SIDES) {
    const k = sided(f, s);
    const centre = lerpPt(lerpPt(k.eyeBot, k.underEye, 0.6), k.eyeOuter, 0.18);
    const rot = angleOf(k.eyeInner, k.eyeOuter) + (s === 'L' ? Math.PI : 0);
    withTransform(ctx, centre, rot, () => {
      // Two overlapping passes read as a finger-swiped smear, not a sticker.
      ellipseAt(ctx, { x: 0, y: 0 }, E * 0.17, E * 0.05);
      ctx.fill();
      ellipseAt(ctx, { x: E * 0.02, y: E * 0.012 }, E * 0.15, E * 0.04, 0.05);
      ctx.fill();
    });
  }
  hard(ctx);
}

function glitterFreckles(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const rand = rng(0x5eed1e5);
  // The freckle band: under-eye → across the nose bridge → under-eye.
  const path = [f.underEyeL, lerpPt(f.cheekL, f.noseTip, 0.5), lerpPt(f.noseBridge, f.noseTip, 0.55), lerpPt(f.cheekR, f.noseTip, 0.5), f.underEyeR];
  const n = 130;
  const palette = colors.length > 0 ? colors : ['#f3d47a'];
  for (let i = 0; i < n; i++) {
    const t = rand() * (path.length - 1);
    const seg = Math.min(path.length - 2, Math.floor(t));
    const p = lerpPt(path[seg], path[seg + 1], t - seg);
    // Box-Muller-ish spread, wider on the cheeks than across the nose.
    const spread = E * (0.06 + 0.09 * Math.abs(t / (path.length - 1) - 0.5) * 2);
    const jx = (rand() + rand() - 1) * spread;
    const jy = (rand() + rand() - 1) * spread * 1.3;
    const r = E * (0.008 + rand() * 0.016);
    const col = palette[Math.floor(rand() * palette.length) % palette.length];
    const at = { x: p.x + jx, y: p.y + jy };
    ctx.fillStyle = col;
    soft(ctx, col, edge(f, 0.35));
    dot(ctx, at, r);
    ctx.fill();
    // Every fourth fleck catches the light: a hot white core.
    if (i % 4 === 0) {
      hard(ctx);
      ctx.fillStyle = '#ffffff';
      dot(ctx, { x: at.x - r * 0.25, y: at.y - r * 0.25 }, r * 0.42);
      ctx.fill();
    }
  }
  // A few four-point glints.
  hard(ctx);
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 6; i++) {
    const t = rand() * (path.length - 1);
    const seg = Math.min(path.length - 2, Math.floor(t));
    const p = lerpPt(path[seg], path[seg + 1], t - seg);
    withTransform(ctx, { x: p.x + (rand() - 0.5) * E * 0.12, y: p.y + (rand() - 0.5) * E * 0.1 }, Math.PI / 4 * rand(), () => {
      starPath(ctx, E * 0.03, E * 0.007, 4);
      ctx.fill();
    });
  }
}

function hearts(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const main = c(colors, 0, '#e8336f');
  const accent = c(colors, 1, '#ffffff');
  const L = sided(f, 'L');
  const R = sided(f, 'R');
  const items: { at: Pt; s: number; rot: number; col: string }[] = [
    { at: lerpPt(L.cheekbone, L.cheek, 0.45), s: E * 0.13, rot: -0.28, col: main },
    { at: lerpPt(L.eyeOuter, L.side, 0.4), s: E * 0.06, rot: -0.45, col: accent },
    { at: lerpPt(L.eyeOuter, L.temple, 0.45), s: E * 0.045, rot: -0.2, col: main },
    { at: lerpPt(R.cheekbone, R.cheek, 0.45), s: E * 0.07, rot: 0.3, col: main },
  ];
  for (const h of items) {
    withTransform(ctx, h.at, h.rot, () => {
      soft(ctx, h.col, edge(f, 0.7));
      ctx.fillStyle = h.col;
      heartPath(ctx, h.s);
      ctx.fill();
    });
    // A painted highlight stroke on the bigger hearts.
    if (h.s > E * 0.05) {
      hard(ctx);
      withTransform(ctx, h.at, h.rot, () => {
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = h.s * 0.12;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-h.s * 0.55, -h.s * 0.35);
        ctx.quadraticCurveTo(-h.s * 0.65, -h.s * 0.05, -h.s * 0.4, h.s * 0.2);
        ctx.stroke();
      });
    }
  }
  hard(ctx);
}

function stars(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const a = c(colors, 0, '#f3d47a');
  const b = c(colors, 1, '#ffffff');
  const cc = c(colors, 2, a);
  const R = sided(f, 'R');
  const L = sided(f, 'L');
  const items: { at: Pt; r: number; rot: number; col: string }[] = [
    { at: lerpPt(R.eyeOuter, R.cheekbone, 0.6), r: E * 0.16, rot: 0.2, col: a },
    { at: lerpPt(R.eyeOuter, R.temple, 0.5), r: E * 0.09, rot: -0.15, col: b },
    { at: lerpPt(R.browOuter, R.temple, 0.45), r: E * 0.06, rot: 0.35, col: cc },
    { at: lerpPt(R.cheekbone, R.side, 0.45), r: E * 0.05, rot: 0.1, col: b },
    { at: lerpPt(L.eyeOuter, L.cheekbone, 0.55), r: E * 0.06, rot: -0.25, col: a },
  ];
  for (const s of items) {
    withTransform(ctx, s.at, s.rot, () => {
      soft(ctx, s.col, edge(f, 0.6));
      ctx.fillStyle = s.col;
      starPath(ctx, s.r, s.r * 0.45);
      ctx.fill();
    });
  }
  // Tiny dot sparkles linking the cluster.
  hard(ctx);
  ctx.fillStyle = b;
  const rand = rng(0x57a125);
  for (let i = 0; i < 9; i++) {
    const p = lerpPt(lerpPt(R.eyeOuter, R.cheekbone, 0.55), R.temple, rand());
    dot(ctx, { x: p.x + (rand() - 0.5) * E * 0.16, y: p.y + (rand() - 0.5) * E * 0.16 }, E * (0.006 + rand() * 0.006));
    ctx.fill();
  }
}

function tiger(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const base = c(colors, 0, '#f2851f');
  const ink = c(colors, 1, '#151515');
  const white = c(colors, 2, '#f7f2e8');
  // Full-face base coat — the mesh IS the face, so its edge is the paint's edge.
  hard(ctx);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, f.size, f.size);

  // White: whisker pads, chin and the brow patches.
  soft(ctx, white, edge(f, 1.2));
  ctx.fillStyle = white;
  for (const s of SIDES) {
    const k = sided(f, s);
    ellipseAt(ctx, lerpPt(lerpPt(f.mouthTop, k.mouth, 0.55), f.noseTip, 0.28), E * 0.2, E * 0.14, k.out * 0.12);
    ctx.fill();
    ellipseAt(ctx, lerpPt(k.brow, k.eyeTop, 0.35), E * 0.16, E * 0.07, -k.out * 0.15);
    ctx.fill();
  }
  ellipseAt(ctx, lerpPt(f.mouthBottom, f.chin, 0.45), E * 0.17, E * 0.13);
  ctx.fill();

  // Stripes: tapered strokes driven in from the edges and down the forehead.
  soft(ctx, ink, edge(f, 0.5));
  ctx.fillStyle = ink;
  const centre = lerpPt(f.noseBridge, f.noseTip, 0.4);
  for (const s of SIDES) {
    const k = sided(f, s);
    for (const [from, len, w] of [[k.temple, 0.45, 0.07], [k.side, 0.5, 0.08], [lerpPt(k.side, k.jaw, 0.5), 0.42, 0.07], [k.jaw, 0.32, 0.06]] as [Pt, number, number][]) {
      const tip = lerpPt(from, centre, len);
      taperPath(ctx, from, tip, E * w, 0.12 * k.out);
      ctx.fill();
    }
    // Cat-eye flick off the outer corner.
    taperPath(ctx, k.eyeOuter, { x: k.eyeOuter.x + k.out * E * 0.2, y: k.eyeOuter.y - E * 0.09 }, E * 0.045, 0);
    ctx.fill();
  }
  for (const [dx, len] of [[0, 0.5], [-0.16, 0.4], [0.16, 0.4], [-0.3, 0.3], [0.3, 0.3]]) {
    const from = { x: f.foreheadTop.x + dx * E, y: f.foreheadTop.y + Math.abs(dx) * E * 0.25 };
    const to = lerpPt(from, { x: f.browMid.x + dx * E * 0.6, y: f.browMid.y }, len);
    taperPath(ctx, from, to, E * 0.065, 0.05);
    ctx.fill();
  }

  // Nose + philtrum + whisker dots.
  withTransform(ctx, lerpPt(f.noseTip, f.mouthTop, 0.22), 0, () => {
    ctx.beginPath();
    ctx.moveTo(-E * 0.11, -E * 0.05);
    ctx.quadraticCurveTo(0, -E * 0.09, E * 0.11, -E * 0.05);
    ctx.quadraticCurveTo(E * 0.04, E * 0.06, 0, E * 0.08);
    ctx.quadraticCurveTo(-E * 0.04, E * 0.06, -E * 0.11, -E * 0.05);
    ctx.closePath();
    ctx.fill();
  });
  ctx.strokeStyle = ink;
  ctx.lineWidth = E * 0.022;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(lerpPt(f.noseTip, f.mouthTop, 0.3).x, lerpPt(f.noseTip, f.mouthTop, 0.3).y);
  ctx.lineTo(f.mouthTop.x, f.mouthTop.y);
  ctx.stroke();
  hard(ctx);
  for (const s of SIDES) {
    const k = sided(f, s);
    const pad = lerpPt(lerpPt(f.mouthTop, k.mouth, 0.55), f.noseTip, 0.28);
    for (const [dx, dy] of [[0.05, -0.02], [0.1, 0.02], [0.06, 0.05]]) {
      dot(ctx, { x: pad.x + k.out * dx * E, y: pad.y + dy * E }, E * 0.012);
      ctx.fill();
    }
  }
}

function sugarSkull(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const base = c(colors, 0, '#f4f0e8');
  const petal = c(colors, 1, '#e0409a');
  const ink = c(colors, 2, '#161616');

  hard(ctx);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, f.size, f.size);

  // Eye sockets: petal rosette → black socket → dot ring.
  for (const s of SIDES) {
    const eye = eyeCentre(f, s);
    const R = E * 0.27;
    ctx.fillStyle = petal;
    soft(ctx, petal, edge(f, 0.5));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ellipseAt(ctx, { x: eye.x + Math.cos(a) * R, y: eye.y + Math.sin(a) * R * 0.9 }, E * 0.075, E * 0.04, a);
      ctx.fill();
    }
    soft(ctx, ink, edge(f, 0.6));
    ctx.fillStyle = ink;
    ellipseAt(ctx, eye, R * 0.86, R * 0.74);
    ctx.fill();
    hard(ctx);
    ctx.fillStyle = base;
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * Math.PI * 2;
      dot(ctx, { x: eye.x + Math.cos(a) * R * 1.02, y: eye.y + Math.sin(a) * R * 0.92 }, E * 0.012);
      ctx.fill();
    }
    ctx.fillStyle = ink;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      dot(ctx, { x: eye.x + Math.cos(a) * R * 1.38, y: eye.y + Math.sin(a) * R * 1.22 }, E * 0.01);
      ctx.fill();
    }
  }

  // Nose: an upside-down heart.
  soft(ctx, ink, edge(f, 0.5));
  ctx.fillStyle = ink;
  withTransform(ctx, lerpPt(f.noseTip, f.noseBridge, 0.12), Math.PI, () => {
    heartPath(ctx, E * 0.075);
    ctx.fill();
  });

  // Stitched mouth, running past the corners.
  hard(ctx);
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineWidth = E * 0.016;
  const mL = { x: f.mouthL.x - E * 0.12, y: f.mouthL.y + E * 0.02 };
  const mR = { x: f.mouthR.x + E * 0.12, y: f.mouthR.y + E * 0.02 };
  const mC = lerpPt(f.mouthTop, f.mouthBottom, 0.5);
  ctx.beginPath();
  ctx.moveTo(mL.x, mL.y);
  ctx.quadraticCurveTo(mC.x, mC.y, mR.x, mR.y);
  ctx.stroke();
  ctx.lineWidth = E * 0.011;
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    // Point on the quadratic, then a short vertical tick across it.
    const x = (1 - t) * (1 - t) * mL.x + 2 * (1 - t) * t * mC.x + t * t * mR.x;
    const y = (1 - t) * (1 - t) * mL.y + 2 * (1 - t) * t * mC.y + t * t * mR.y;
    const half = E * (0.045 + 0.03 * Math.sin(Math.PI * t));
    ctx.beginPath();
    ctx.moveTo(x, y - half);
    ctx.lineTo(x, y + half);
    ctx.stroke();
  }

  // Forehead flower + swirls.
  const fc = lerpPt(f.browMid, f.foreheadMid, 0.62);
  ctx.fillStyle = petal;
  soft(ctx, petal, edge(f, 0.5));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    ellipseAt(ctx, { x: fc.x + Math.cos(a) * E * 0.075, y: fc.y + Math.sin(a) * E * 0.075 }, E * 0.06, E * 0.032, a);
    ctx.fill();
  }
  hard(ctx);
  ctx.fillStyle = ink;
  dot(ctx, fc, E * 0.035);
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = E * 0.014;
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(fc.x + sgn * E * 0.16, fc.y + E * 0.02);
    ctx.bezierCurveTo(fc.x + sgn * E * 0.3, fc.y - E * 0.12, fc.x + sgn * E * 0.42, fc.y + E * 0.06, fc.x + sgn * E * 0.34, fc.y + E * 0.1);
    ctx.bezierCurveTo(fc.x + sgn * E * 0.28, fc.y + E * 0.13, fc.x + sgn * E * 0.27, fc.y + E * 0.05, fc.x + sgn * E * 0.31, fc.y + E * 0.05);
    ctx.stroke();
    for (const t of [0.2, 0.45, 0.7]) {
      dot(ctx, { x: fc.x + sgn * E * (0.12 + t * 0.32), y: fc.y - E * (0.14 + 0.05 * Math.sin(t * 3)) }, E * 0.011);
      ctx.fill();
    }
  }

  // Cheek curls + dot trails, chin motif.
  for (const s of SIDES) {
    const k = sided(f, s);
    const cc = lerpPt(k.cheekbone, k.cheekLow, 0.45);
    const o = k.out;
    ctx.strokeStyle = ink;
    ctx.lineWidth = E * 0.014;
    ctx.beginPath();
    ctx.moveTo(cc.x - o * E * 0.12, cc.y - E * 0.06);
    ctx.bezierCurveTo(cc.x + o * E * 0.05, cc.y - E * 0.14, cc.x + o * E * 0.14, cc.y + E * 0.04, cc.x + o * E * 0.02, cc.y + E * 0.06);
    ctx.bezierCurveTo(cc.x - o * E * 0.04, cc.y + E * 0.07, cc.x - o * E * 0.05, cc.y, cc.x, cc.y);
    ctx.stroke();
    ctx.fillStyle = petal;
    for (let i = 0; i < 4; i++) {
      dot(ctx, { x: cc.x - o * E * (0.06 + i * 0.045), y: cc.y + E * (0.1 + i * 0.03) }, E * (0.02 - i * 0.003));
      ctx.fill();
    }
  }
  ctx.fillStyle = petal;
  withTransform(ctx, lerpPt(f.mouthBottom, f.chin, 0.55), 0, () => {
    heartPath(ctx, E * 0.045);
    ctx.fill();
  });
}

/* ── Christmas set ───────────────────────────────────────────────────── */
// Fixed festive hexes, not the event accent: a candy cane is red and white,
// Rudolph's nose is red, whatever the event's brand colour is. Hosts can still
// recolour every slot.

/** Point at arc-length fraction t of a sampled polyline (+ its index). */
function along(pts: Pt[], L: number[], t: number): { p: Pt; i: number } {
  const target = t * L[L.length - 1];
  let i = 1;
  while (i < L.length - 1 && L[i] < target) i++;
  const seg = L[i] - L[i - 1] || 1;
  return { p: lerpPt(pts[i - 1], pts[i], (target - L[i - 1]) / seg), i };
}

/** Offset a polyline sideways by `d` px (left of travel = +). */
function offsetPts(pts: Pt[], d: number | ((t: number) => number)): Pt[] {
  const N = polyNormals(pts);
  return pts.map((p, i) => {
    const k = typeof d === 'number' ? d : d(i / (pts.length - 1));
    return { x: p.x + N[i].x * k, y: p.y + N[i].y * k };
  });
}

/**
 * Continue a polyline into a circular curl of radius `r` that bends toward
 * `side` (a point the curl should turn toward), `turns` of a full circle.
 * Returns the extra points (without the shared first one) and the centre.
 */
function curlFrom(pts: Pt[], r: number, toward: Pt, turns: number, n = 24): { pts: Pt[]; centre: Pt } {
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const h = Math.atan2(last.y - prev.y, last.x - prev.x);
  const c1 = { x: last.x + Math.cos(h + Math.PI / 2) * r, y: last.y + Math.sin(h + Math.PI / 2) * r };
  const c2 = { x: last.x + Math.cos(h - Math.PI / 2) * r, y: last.y + Math.sin(h - Math.PI / 2) * r };
  const d = (q: Pt) => Math.hypot(q.x - toward.x, q.y - toward.y);
  const centre = d(c1) < d(c2) ? c1 : c2;
  const a0 = Math.atan2(last.y - centre.y, last.x - centre.x);
  // Travel direction that continues the heading.
  const dir: 1 | -1 = -Math.sin(a0) * Math.cos(h) + Math.cos(a0) * Math.sin(h) >= 0 ? 1 : -1;
  return { pts: spiralPts(centre, r, r, a0, turns, dir, n).slice(1), centre };
}

function candyCane(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const red = c(colors, 0, '#d4141f');
  const white = c(colors, 1, '#fbf8f3');
  const W = E * 0.1;
  for (const s of SIDES) {
    const k = sided(f, s);
    // A cane lying along the cheekbone: the shaft runs from the apple of the
    // cheek outward under the eye, then hooks up toward the temple.
    const inner = { x: lerpPt(k.underEye, k.cheek, 0.5).x - k.out * E * 0.11, y: lerpPt(k.underEye, k.cheek, 0.5).y + E * 0.02 };
    const outer = { x: lerpPt(k.side, k.eyeOuter, 0.6).x, y: lerpPt(k.side, k.eyeOuter, 0.6).y + E * 0.06 };
    const mid = { x: lerpPt(inner, outer, 0.5).x, y: lerpPt(inner, outer, 0.5).y + E * 0.06 };
    const shaft = quadPts(inner, mid, outer, 30);
    const hook = curlFrom(shaft, E * 0.08, { x: outer.x, y: outer.y - E }, 0.58, 18);
    const pts = [...shaft, ...hook.pts];
    const L = arcLengths(pts);
    const len = L[L.length - 1];
    const N = polyNormals(pts);
    const prof = roundEnds(W);

    // Candy body: white, with a soft same-colour pigment edge.
    soft(ctx, white, edge(f, 0.7));
    ctx.fillStyle = white;
    ribbonPath(ctx, pts, prof);
    ctx.fill();
    hard(ctx);

    // Slanted red stripes, clipped to the body so the edge stays clean.
    ctx.save();
    ribbonPath(ctx, pts, prof);
    ctx.clip();
    ctx.fillStyle = red;
    ctx.strokeStyle = red;
    const pitch = W * 1.35;
    const n = Math.ceil(len / pitch) + 2;
    // Stripes are built from points ON the two band edges, offset along the
    // arc (not along a local normal), so they wrap cleanly round the hook.
    const sk = W * 0.5;
    const h = W * 0.62;
    const edgePt = (sArc: number, side: 1 | -1): Pt => {
      const q = along(pts, L, Math.max(0, Math.min(1, sArc / len)));
      return { x: q.p.x + N[q.i].x * h * side, y: q.p.y + N[q.i].y * h * side };
    };
    const band = (s0: number, s1: number) => {
      ctx.beginPath();
      const steps = 4;
      for (let j = 0; j <= steps; j++) {
        const e = edgePt(s0 + sk + ((s1 - s0) * j) / steps, 1);
        if (j === 0) ctx.moveTo(e.x, e.y);
        else ctx.lineTo(e.x, e.y);
      }
      for (let j = steps; j >= 0; j--) {
        const e = edgePt(s0 - sk + ((s1 - s0) * j) / steps, -1);
        ctx.lineTo(e.x, e.y);
      }
      ctx.closePath();
      ctx.fill();
    };
    for (let i = -2; i < n; i++) {
      band(i * pitch, i * pitch + pitch * 0.42);
      // A thin pinstripe beside every main stripe — the confectioner's detail.
      band(i * pitch + pitch * 0.66, i * pitch + pitch * 0.74);
    }
    // Rounded-tube shading: a darker band along the lower edge.
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#5a0a10';
    // Normals point UP on the left cane and DOWN on the right (travel is outward).
    ribbonPath(ctx, offsetPts(pts, k.out * W * 0.32), (t, sArc, l) => prof(t, sArc, l) * 0.42);
    ctx.fill();
    ctx.restore();

    // Gloss: a long specular streak riding the upper edge, plus a hot spot.
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffffff';
    const hi = offsetPts(pts.slice(3, 28), -k.out * W * 0.22);
    ribbonPath(ctx, hi, (t) => W * 0.16 * Math.sin(Math.PI * t));
    ctx.fill();
    ctx.globalAlpha = 1;
    dot(ctx, offsetPts([pts[8], pts[9], pts[10]], -k.out * W * 0.24)[1], W * 0.07);
    ctx.fill();
    ctx.restore();
  }
  hard(ctx);
}

function rudolph(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const nose = c(colors, 0, '#d0101c');
  const blush = c(colors, 1, '#e5566b');
  const freckle = c(colors, 2, '#7b4a2f');
  const rand = rng(0x2ed0);

  // Rosy cheeks: wide, sponge-soft.
  for (const s of SIDES) {
    const k = sided(f, s);
    softBlob(ctx, lerpPt(k.cheek, k.cheekbone, 0.3), E * 0.17, E * 0.12, blush, 0.55, 10, -k.out * 0.25);
  }
  // Freckles: across the nose bridge and onto both cheeks.
  hard(ctx);
  ctx.save();
  ctx.fillStyle = freckle;
  const spots: Pt[] = [];
  for (const s of SIDES) {
    const k = sided(f, s);
    const cc = lerpPt(k.cheek, k.underEye, 0.45);
    for (let i = 0; i < 16; i++) {
      spots.push({ x: cc.x + (rand() - 0.5) * E * 0.24, y: cc.y + (rand() - 0.5) * E * 0.13 });
    }
  }
  const bridge = lerpPt(f.noseBridge, f.noseTip, 0.5);
  for (let i = 0; i < 8; i++) spots.push({ x: bridge.x + (rand() - 0.5) * E * 0.2, y: bridge.y + (rand() - 0.5) * E * 0.07 });
  for (const p of spots) {
    ctx.globalAlpha = 0.45 + rand() * 0.35;
    dot(ctx, p, E * (0.005 + rand() * 0.006));
    ctx.fill();
  }
  ctx.restore();

  // The nose: a glow, a shaded ball and a glossy highlight.
  const r = E * 0.115;
  const at = lerpPt(f.noseTip, f.noseBridge, 0.06);
  softBlob(ctx, at, r * 1.75, r * 1.6, nose, 0.35, 10);
  soft(ctx, nose, edge(f, 0.8));
  ctx.fillStyle = nose;
  dot(ctx, at, r);
  ctx.fill();
  hard(ctx);
  // Shadow side (lower right) → lit side (upper left), built from layers.
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#4a0006';
  ellipseAt(ctx, { x: at.x + r * 0.22, y: at.y + r * 0.3 }, r * 0.82, r * 0.7);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = '#ff5a52';
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < 4; i++) {
    dot(ctx, { x: at.x - r * 0.18, y: at.y - r * 0.2 }, r * (0.7 - i * 0.14));
    ctx.fill();
  }
  ctx.restore();
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.92;
  ellipseAt(ctx, { x: at.x - r * 0.36, y: at.y - r * 0.42 }, r * 0.26, r * 0.15, -0.6);
  ctx.fill();
  ctx.globalAlpha = 0.7;
  dot(ctx, { x: at.x - r * 0.05, y: at.y - r * 0.58 }, r * 0.06);
  ctx.fill();
  ctx.globalAlpha = 0.35;
  ellipseAt(ctx, { x: at.x + r * 0.42, y: at.y + r * 0.45 }, r * 0.18, r * 0.07, -0.8);
  ctx.fill();
  ctx.restore();
}

/** One painted snowflake: an icy glow pass, then the crisp white crystal. */
function snowflakeAt(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, white: string, frost: string, branches = 2): void {
  withTransform(ctx, at, rot, () => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    soft(ctx, frost, edge(f, 1.6));
    ctx.strokeStyle = frost;
    ctx.lineWidth = r * 0.16;
    snowflakePath(ctx, r, branches);
    ctx.stroke();
    hard(ctx);
    ctx.strokeStyle = white;
    ctx.lineWidth = r * 0.075;
    snowflakePath(ctx, r, branches);
    ctx.stroke();
    ctx.fillStyle = white;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 3;
      const x = Math.cos(a) * r * 0.16;
      const y = Math.sin(a) * r * 0.16;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  });
}

/** Frosty glitter: seeded flecks inside an ellipse, every third with a white core. */
function frostGlitter(ctx: PaintContext, f: FaceFrame, centre: Pt, rx: number, ry: number, n: number, palette: string[], seed: number): void {
  const rand = rng(seed);
  const E = f.eyeSpan;
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand());
    const at = { x: centre.x + Math.cos(a) * rx * d, y: centre.y + Math.sin(a) * ry * d };
    const r = E * (0.004 + rand() * 0.008);
    const col = palette[Math.floor(rand() * palette.length) % palette.length];
    soft(ctx, col, edge(f, 0.3));
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.55 + rand() * 0.45;
    dot(ctx, at, r);
    ctx.fill();
    if (i % 3 === 0) {
      hard(ctx);
      ctx.fillStyle = '#ffffff';
      dot(ctx, at, r * 0.45);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  hard(ctx);
}

function snowflakes(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const white = c(colors, 0, '#ffffff');
  const frost = c(colors, 1, '#7cc6f2');
  const glitter = c(colors, 2, '#cfeaff');
  const R = sided(f, 'R');
  const L = sided(f, 'L');
  // A drift of frost glitter first, so the flakes sit crisp on top of it.
  frostGlitter(ctx, f, lerpPt(R.cheekbone, R.underEye, 0.4), E * 0.2, E * 0.12, 70, [glitter, white, frost], 0x5f1a);
  const flakes: { at: Pt; r: number; rot: number; b: number }[] = [
    { at: lerpPt(R.eyeOuter, R.cheekbone, 0.55), r: E * 0.15, rot: 0.12, b: 2 },
    { at: lerpPt(R.browOuter, R.temple, 0.45), r: E * 0.085, rot: -0.2, b: 2 },
    { at: lerpPt(lerpPt(R.eyeOuter, R.side, 0.55), R.temple, 0.15), r: E * 0.06, rot: 0.3, b: 1 },
    { at: lerpPt(R.cheekbone, R.cheekLow, 0.6), r: E * 0.05, rot: -0.1, b: 1 },
    { at: lerpPt(L.eyeOuter, L.underEye, 0.7), r: E * 0.045, rot: 0.25, b: 1 },
  ];
  for (const fl of flakes) snowflakeAt(ctx, f, fl.at, fl.r, fl.rot, white, frost, fl.b);
  // Four-point glints.
  ctx.fillStyle = '#ffffff';
  const rand = rng(0x5f1c);
  for (let i = 0; i < 5; i++) {
    const p = lerpPt(lerpPt(R.eyeOuter, R.cheekbone, 0.5), R.temple, rand() * 0.8);
    withTransform(ctx, { x: p.x + (rand() - 0.5) * E * 0.14, y: p.y + (rand() - 0.5) * E * 0.14 }, 0, () => {
      starPath(ctx, E * (0.018 + rand() * 0.014), E * 0.004, 4);
      ctx.fill();
    });
  }
}

function frostQueen(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const ice = c(colors, 0, '#5fb8f0');
  const frost = c(colors, 1, '#ffffff');
  const crystal = c(colors, 2, '#bfe8ff');
  for (const s of SIDES) {
    const k = sided(f, s);
    const o = k.out;
    const corner = k.eyeOuter;
    // Frost wash fanning from the outer corner up to the temple.
    softBlob(ctx, lerpPt(corner, k.browOuter, 0.5), E * 0.17, E * 0.1, ice, 0.55, 10, -o * 0.6);
    softBlob(ctx, lerpPt(k.browOuter, k.temple, 0.35), E * 0.12, E * 0.08, crystal, 0.4, 8, -o * 0.5);

    // Three swirls born at the outer corner, fanning out like frost ferns:
    // up past the brow tail to the temple, out to the hairline, down the cheekbone.
    const swirls: { to: Pt; c1: Pt; c2: Pt; r: number; w: number; toward: Pt }[] = [
      {
        to: { x: k.browOuter.x + o * E * 0.1, y: k.browOuter.y - E * 0.2 },
        c1: { x: corner.x + o * E * 0.12, y: corner.y - E * 0.02 },
        c2: { x: k.browOuter.x + o * E * 0.15, y: k.browOuter.y - E * 0.04 },
        r: E * 0.05, w: 0.064, toward: k.brow,
      },
      {
        to: { x: corner.x + o * E * 0.3, y: corner.y - E * 0.1 },
        c1: { x: corner.x + o * E * 0.12, y: corner.y + E * 0.04 },
        c2: { x: corner.x + o * E * 0.24, y: corner.y + E * 0.02 },
        r: E * 0.04, w: 0.052, toward: k.temple,
      },
      {
        to: { x: corner.x + o * E * 0.12, y: corner.y + E * 0.2 },
        c1: { x: corner.x + o * E * 0.06, y: corner.y + E * 0.05 },
        c2: { x: corner.x + o * E * 0.2, y: corner.y + E * 0.1 },
        r: E * 0.034, w: 0.044, toward: k.eyeBot,
      },
    ];
    const start = { x: corner.x + o * E * 0.015, y: corner.y + E * 0.005 };
    const centres: Pt[] = [];
    for (const sw of swirls) {
      const arc = cubicPts(start, sw.c1, sw.c2, sw.to, 30);
      const curl = curlFrom(arc, sw.r, sw.toward, 0.85, 22);
      centres.push(curl.centre);
      const path = [...arc, ...spiralTighten(curl.pts, curl.centre)];
      const taper = (t: number) => E * sw.w * (0.18 + 0.82 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95)) ** 0.7);
      soft(ctx, ice, edge(f, 1.6));
      ctx.fillStyle = ice;
      ribbonPath(ctx, path, taper);
      ctx.fill();
      hard(ctx);
      // Frost core: a bright inner line.
      ctx.fillStyle = frost;
      ribbonPath(ctx, path, (t) => taper(t) * 0.36);
      ctx.fill();
    }
    // Icicle flicks off the upper swirl.
    for (const [t, len, ang] of [[0.35, 0.06, -0.5], [0.55, 0.08, -0.9], [0.75, 0.05, -1.3]] as [number, number, number][]) {
      const arc = cubicPts(start, swirls[0].c1, swirls[0].c2, swirls[0].to, 30);
      const p = arc[Math.round(t * 30)];
      soft(ctx, ice, edge(f, 0.5));
      ctx.fillStyle = ice;
      taperPath(ctx, p, { x: p.x + o * Math.cos(ang) * E * len, y: p.y + Math.sin(ang) * E * len }, E * 0.018, 0.12 * o);
      ctx.fill();
    }
    hard(ctx);
    // Crystals: a few rhinestones along the lash line, a jewel in each curl.
    const lash = quadPts(lerpPt(k.eyeBot, corner, 0.55), { x: corner.x - o * E * 0.005, y: corner.y + E * 0.04 }, start, 4);
    lash.forEach((p, i) => rhinestone(ctx, f, p, E * (0.007 + i * 0.002), crystal, ice));
    centres.forEach((cc, i) => rhinestone(ctx, f, cc, E * (0.016 - i * 0.003), crystal, ice));
    // Shimmer.
    frostGlitter(ctx, f, lerpPt(corner, k.browOuter, 0.6), E * 0.2, E * 0.16, 44, [frost, crystal], s === 'L' ? 0xf20a : 0xf20b);
    snowflakeAt(ctx, f, { x: k.temple.x - o * E * 0.02, y: k.browOuter.y - E * 0.21 }, E * 0.05, o * 0.2, frost, ice, 1);
  }
}

/** Pull a circular curl inward as it winds, so it reads as a hand-painted spiral. */
function spiralTighten(pts: Pt[], centre: Pt): Pt[] {
  return pts.map((p, i) => lerpPt(p, centre, (0.55 * i) / Math.max(1, pts.length - 1)));
}

/** A faceted crystal: pale fill, an icy rim and a white catch-light. */
function rhinestone(ctx: PaintContext, f: FaceFrame, p: Pt, r: number, fill: string, rim: string): void {
  soft(ctx, fill, edge(f, 0.6));
  ctx.fillStyle = fill;
  dot(ctx, p, r);
  ctx.fill();
  hard(ctx);
  ctx.strokeStyle = rim;
  ctx.lineWidth = r * 0.3;
  dot(ctx, p, r);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  dot(ctx, { x: p.x - r * 0.3, y: p.y - r * 0.3 }, r * 0.38);
  ctx.fill();
}

/** Raised royal-icing line: a cast shadow, the icing, then a wet highlight. */
function pipe(ctx: PaintContext, pts: Pt[], w: number, icing: string, closed = false): void {
  const path = closed ? [...pts, pts[0]] : pts;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(0, w * 0.3);
  ctx.strokeStyle = 'rgba(60,25,5,0.4)';
  ctx.lineWidth = w * 1.15;
  polylinePath(ctx, path);
  ctx.stroke();
  ctx.translate(0, -w * 0.3);
  ctx.strokeStyle = icing;
  ctx.lineWidth = w;
  polylinePath(ctx, path);
  ctx.stroke();
  ctx.translate(-w * 0.12, -w * 0.16);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = w * 0.3;
  polylinePath(ctx, path);
  ctx.stroke();
  ctx.restore();
}

/** Icing squiggle: a polyline wiggled sideways with `waves` full periods. */
function squiggle(pts: Pt[], amp: number, waves: number): Pt[] {
  const L = arcLengths(pts);
  const len = L[L.length - 1] || 1;
  const N = polyNormals(pts);
  return pts.map((p, i) => {
    const k = amp * Math.sin((L[i] / len) * waves * Math.PI * 2);
    return { x: p.x + N[i].x * k, y: p.y + N[i].y * k };
  });
}

/** Closed Catmull-Rom loop through `ctrl`, `per` samples a span. */
function loopPts(ctrl: Pt[], per = 16): Pt[] {
  const out: Pt[] = [];
  const n = ctrl.length;
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      const cr = (a: number, b: number, cc: number, d: number) =>
        0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
      out.push({ x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return out;
}

function gingerbread(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const cookie = c(colors, 0, '#b4692e');
  const icing = c(colors, 1, '#fffaf2');
  const candy = c(colors, 2, '#d4141f');
  hard(ctx);
  ctx.fillStyle = cookie;
  ctx.fillRect(0, 0, f.size, f.size);
  // Baked toast: a slightly darker rim toward the edge, lighter centre.
  // ry stays under the forehead-to-texture-top distance: at 1.05 the top of
  // the ellipse left the texture (the transform-aware bounds test).
  softBlob(ctx, lerpPt(f.noseBridge, f.noseTip, 0.4), E * 0.95, E * 0.88, '#e3a064', 0.35, 10);

  // Piped icing border just inside the face edge.
  const centre = lerpPt(f.noseBridge, f.noseTip, 0.5);
  const ring = [f.foreheadMid, f.templeR, f.sideR, f.jawR, f.chinR, f.chin, f.chinL, f.jawL, f.sideL, f.templeL]
    .map((p, i) => lerpPt(p, centre, i === 0 ? 0.08 : i === 5 ? 0.1 : 0.16));
  const loop = loopPts(ring, 18);
  pipe(ctx, squiggle([...loop, loop[0]], E * 0.024, 44), E * 0.03, icing);

  // Candy cheeks: a red sugar disc ringed with icing dots.
  for (const s of SIDES) {
    const k = sided(f, s);
    const at = lerpPt(k.cheek, k.cheekbone, 0.25);
    const r = E * 0.085;
    softBlob(ctx, at, r * 1.05, r * 1.05, candy, 1.1, 9);
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.55;
    ellipseAt(ctx, { x: at.x - r * 0.35, y: at.y - r * 0.4 }, r * 0.28, r * 0.14, -0.6);
    ctx.fill();
    ctx.restore();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const p = { x: at.x + Math.cos(a) * r * 1.38, y: at.y + Math.sin(a) * r * 1.38 };
      pipeDot(ctx, p, E * 0.013, icing);
    }
  }

  // Iced smile: a scalloped line just below the lower lip.
  const sm = quadPts(
    { x: f.mouthL.x - E * 0.05, y: f.mouthL.y + E * 0.02 },
    { x: f.mouthBottom.x, y: f.mouthBottom.y + E * 0.19 },
    { x: f.mouthR.x + E * 0.05, y: f.mouthR.y + E * 0.02 },
    30,
  );
  pipe(ctx, squiggle(sm, E * 0.01, 7), E * 0.018, icing);

  // Icing dimples at the smile's ends, and a peppermint on the forehead.
  pipeDot(ctx, sm[0], E * 0.016, icing);
  pipeDot(ctx, sm[sm.length - 1], E * 0.016, icing);
  peppermint(ctx, f, lerpPt(f.browMid, f.foreheadMid, 0.55), E * 0.075, candy, icing);
  // Icing dots flanking the peppermint.
  for (const sgn of [-1, 1]) {
    for (let i = 1; i <= 3; i++) {
      pipeDot(ctx, { x: lerpPt(f.browMid, f.foreheadMid, 0.55).x + sgn * E * (0.08 + i * 0.055), y: lerpPt(f.browMid, f.foreheadMid, 0.55).y + E * 0.01 * i }, E * (0.014 - i * 0.002), icing);
    }
  }
}

/** A raised icing dot. */
function pipeDot(ctx: PaintContext, p: Pt, r: number, icing: string): void {
  ctx.fillStyle = 'rgba(60,25,5,0.4)';
  dot(ctx, { x: p.x, y: p.y + r * 0.4 }, r * 1.05);
  ctx.fill();
  ctx.fillStyle = icing;
  dot(ctx, p, r);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  dot(ctx, { x: p.x - r * 0.3, y: p.y - r * 0.35 }, r * 0.35);
  ctx.fill();
}

function gumdrop(ctx: PaintContext, f: FaceFrame, p: Pt, r: number, col: string): void {
  soft(ctx, col, edge(f, 0.6));
  ctx.fillStyle = col;
  ellipseAt(ctx, p, r, r * 0.85);
  ctx.fill();
  hard(ctx);
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = '#ffffff';
  ellipseAt(ctx, { x: p.x - r * 0.3, y: p.y - r * 0.35 }, r * 0.3, r * 0.16, -0.5);
  ctx.fill();
  ctx.restore();
}

function peppermint(ctx: PaintContext, f: FaceFrame, p: Pt, r: number, red: string, white: string): void {
  soft(ctx, white, edge(f, 0.8));
  ctx.fillStyle = white;
  dot(ctx, p, r);
  ctx.fill();
  hard(ctx);
  // Pinwheel: six curved red vanes.
  ctx.fillStyle = red;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const b = a + Math.PI / 6;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo(p.x + Math.cos(a + 0.35) * r * 0.75, p.y + Math.sin(a + 0.35) * r * 0.75, p.x + Math.cos(a) * r * 0.94, p.y + Math.sin(a) * r * 0.94);
    ctx.arc(p.x, p.y, r * 0.94, a, b);
    ctx.quadraticCurveTo(p.x + Math.cos(b + 0.35) * r * 0.75, p.y + Math.sin(b + 0.35) * r * 0.75, p.x, p.y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(80,0,8,0.35)';
  ctx.lineWidth = r * 0.06;
  dot(ctx, p, r * 0.97);
  ctx.stroke();
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.8;
  ellipseAt(ctx, { x: p.x - r * 0.38, y: p.y - r * 0.42 }, r * 0.3, r * 0.12, -0.7);
  ctx.fill();
  ctx.restore();
  // A holly sprig tucked behind the mint.
  for (const [rot, dx] of [[-0.5, -1], [0.5, 1]] as [number, number][]) {
    withTransform(ctx, { x: p.x + dx * r * 1.25, y: p.y - r * 0.55 }, rot + (dx < 0 ? Math.PI : 0), () => {
      soft(ctx, '#1f6b3a', edge(f, 0.5));
      ctx.fillStyle = '#2a7a44';
      hollyLeafPath(ctx, r * 0.7, r * 0.32);
      ctx.fill();
      hard(ctx);
      ctx.strokeStyle = 'rgba(200,255,210,0.5)';
      ctx.lineWidth = r * 0.05;
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, 0);
      ctx.lineTo(r * 0.6, 0);
      ctx.stroke();
    });
  }
  for (const [dx, dy] of [[-0.18, -1.05], [0.16, -1.1], [0, -0.92]]) {
    gumdrop(ctx, f, { x: p.x + dx * r, y: p.y + dy * r }, r * 0.17, red);
  }
}

/* ── helpers for the second wave ───────────────────────────────────────── */

type Seg = [Pt, Pt, Pt, Pt];

function cubicPt([p0, p1, p2, p3]: Seg, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, cc = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * p1.x + cc * p2.x + d * p3.x, y: a * p0.y + b * p1.y + cc * p2.y + d * p3.y };
}

function quadPt(a: Pt, ctrl: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x, y: u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y };
}

/** A closed shape made of cubic segments (each starts where the last ended). */
function segPath(ctx: PaintContext, segs: Seg[]): void {
  ctx.beginPath();
  ctx.moveTo(segs[0][0].x, segs[0][0].y);
  for (const [, c1, c2, p3] of segs) ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
  ctx.closePath();
}

/** Soft, translucent wash — blush, frost, a muzzle hint. Leaves alpha at 1. */
function wash(ctx: PaintContext, f: FaceFrame, color: string, alpha: number, blur: number, shape: () => void): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  soft(ctx, color, edge(f, blur));
  shape();
  ctx.restore();
  hard(ctx);
}

/* ── everyday, round two ───────────────────────────────────────────────── */

function butterfly(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const wing = c(colors, 0, '#d4a017');
  const inner = c(colors, 1, '#f3d47a');
  const ink = c(colors, 2, '#161616');
  const C = lerpPt(f.noseBridge, f.browMid, 0.3);
  const P = (o: number, dx: number, dy: number): Pt => ({ x: C.x + o * dx * E, y: C.y + dy * E });

  for (const s of SIDES) {
    const o = sided(f, s).out;
    const upper: Seg[] = [
      [P(o, 0, 0), P(o, 0.1, -0.35), P(o, 0.55, -0.55), P(o, 0.78, -0.2)],
      [P(o, 0.78, -0.2), P(o, 0.92, 0.05), P(o, 0.75, 0.25), P(o, 0.45, 0.24)],
      [P(o, 0.45, 0.24), P(o, 0.25, 0.23), P(o, 0.08, 0.16), P(o, 0, 0.12)],
    ];
    const lower: Seg[] = [
      [P(o, 0, 0.12), P(o, 0.3, 0.17), P(o, 0.64, 0.22), P(o, 0.56, 0.5)],
      [P(o, 0.56, 0.5), P(o, 0.48, 0.7), P(o, 0.16, 0.56), P(o, 0.05, 0.3)],
    ];
    for (const segs of [upper, lower]) {
      // Base colour, then a lighter inner panel (the same wing, shrunk toward its middle).
      soft(ctx, wing, edge(f, 0.6));
      ctx.fillStyle = wing;
      segPath(ctx, segs);
      ctx.fill();
      hard(ctx);
      const mid = cubicPt(segs[0], 1);
      const centre = lerpPt(C, mid, 0.55);
      ctx.save();
      ctx.translate(centre.x, centre.y);
      ctx.scale(0.58, 0.58);
      ctx.translate(-centre.x, -centre.y);
      ctx.fillStyle = inner;
      segPath(ctx, segs);
      ctx.fill();
      ctx.restore();
      // Outline + veins.
      ctx.strokeStyle = ink;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = E * 0.02;
      segPath(ctx, segs);
      ctx.stroke();
      ctx.lineWidth = E * 0.01;
      for (const seg of segs.slice(0, segs.length - 1)) {
        for (const t of [0.35, 0.8]) {
          const p = cubicPt(seg, t);
          const q = lerpPt(C, p, 0.92);
          ctx.beginPath();
          ctx.moveTo(C.x, C.y + E * 0.05);
          ctx.quadraticCurveTo(lerpPt(C, q, 0.5).x, lerpPt(C, q, 0.5).y - E * 0.03, q.x, q.y);
          ctx.stroke();
        }
      }
      // White dots inside the border, monarch style.
      ctx.fillStyle = '#ffffff';
      for (const seg of segs.slice(0, segs.length - 1)) {
        for (const t of [0.2, 0.45, 0.7]) {
          dot(ctx, lerpPt(cubicPt(seg, t), C, 0.07), E * 0.011);
          ctx.fill();
        }
      }
    }
  }

  // Body down the bridge of the nose, head and antennae on the brow.
  ctx.fillStyle = ink;
  soft(ctx, ink, edge(f, 0.4));
  const head = { x: C.x, y: C.y - E * 0.13 };
  ellipseAt(ctx, { x: C.x, y: C.y + E * 0.08 }, E * 0.035, E * 0.19);
  ctx.fill();
  dot(ctx, head, E * 0.04);
  ctx.fill();
  hard(ctx);
  ctx.strokeStyle = ink;
  ctx.lineWidth = E * 0.012;
  ctx.lineCap = 'round';
  for (const o of [-1, 1]) {
    const end = { x: head.x + o * E * 0.16, y: head.y - E * 0.28 };
    ctx.beginPath();
    ctx.moveTo(head.x, head.y);
    ctx.quadraticCurveTo(head.x + o * E * 0.02, head.y - E * 0.24, end.x, end.y);
    ctx.stroke();
    dot(ctx, end, E * 0.022);
    ctx.fill();
  }
}

function heroMask(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const mask = c(colors, 0, '#d4a017');
  const trim = c(colors, 1, '#ffffff');
  const top = { x: f.browMid.x, y: f.browMid.y + E * 0.12 };
  const P = (o: number, dx: number, dy: number): Pt => ({ x: top.x + o * dx * E, y: top.y + dy * E });
  // Left half top→tip→under-eye→bridge, then the right half back up.
  const half = (o: number): Seg[] => [
    [P(o, 0, 0), P(o, 0.15, -0.08), P(o, 0.35, -0.12), P(o, 0.55, -0.06)],
    [P(o, 0.55, -0.06), P(o, 0.7, -0.03), P(o, 0.8, -0.04), P(o, 0.88, 0.0)],
    [P(o, 0.88, 0.0), P(o, 0.8, 0.16), P(o, 0.64, 0.3), P(o, 0.4, 0.29)],
    [P(o, 0.4, 0.29), P(o, 0.22, 0.28), P(o, 0.1, 0.15), P(o, 0, 0.15)],
  ];
  const left = half(-1);
  const right = half(1).map(([a, b, cc, d]) => [d, cc, b, a] as Seg).reverse();
  const outline = (): void => {
    ctx.beginPath();
    ctx.moveTo(left[0][0].x, left[0][0].y);
    for (const [, c1, c2, p3] of [...left, ...right]) ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
    ctx.closePath();
    for (const s of SIDES) {
      const k = sided(f, s);
      const eye = eyeCentre(f, s);
      const rot = angleOf(k.eyeInner, k.eyeOuter) + (s === 'L' ? Math.PI : 0);
      ctx.moveTo(eye.x + Math.cos(rot) * E * 0.2, eye.y + Math.sin(rot) * E * 0.2);
      ctx.ellipse(eye.x, eye.y, E * 0.2, E * 0.095, rot, 0, Math.PI * 2);
    }
  };
  soft(ctx, mask, edge(f, 0.7));
  ctx.fillStyle = mask;
  outline();
  ctx.fill('evenodd');
  hard(ctx);
  ctx.strokeStyle = trim;
  ctx.lineWidth = E * 0.012;
  ctx.lineJoin = 'round';
  outline();
  ctx.stroke();
  // A painted shine across the top edge.
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = E * 0.018;
  ctx.lineCap = 'round';
  for (const o of [-1, 1]) {
    const a = P(o, 0.22, -0.035), b = P(o, 0.5, -0.03);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo((a.x + b.x) / 2, a.y - E * 0.025, b.x, b.y);
    ctx.stroke();
  }
}

const RAINBOW = ['#e63946', '#f4a261', '#f9d74a', '#52b788', '#4895ef', '#9b5de5'];

function rainbow(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const cloud = c(colors, 0, '#ffffff');
  const sparkle = c(colors, 1, '#f3d47a');
  const R = sided(f, 'R');
  const centre = lerpPt(R.cheekbone, R.cheek, 0.45);
  const at = { x: centre.x, y: centre.y + E * 0.05 };
  const outerR = E * 0.25;
  const band = E * 0.027;
  withTransform(ctx, at, 0.18, () => {
    ctx.lineCap = 'butt';
    for (let i = 0; i < RAINBOW.length; i++) {
      ctx.strokeStyle = RAINBOW[i];
      soft(ctx, RAINBOW[i], edge(f, 0.3));
      ctx.lineWidth = band + 0.8;
      ctx.beginPath();
      ctx.arc(0, 0, outerR - band * (i + 0.5), Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    hard(ctx);
    // A cloud at each foot, with a soft cool shadow.
    const footR = outerR - band * RAINBOW.length / 2;
    for (const sx of [-1, 1]) {
      const foot = { x: sx * footR, y: E * 0.012 };
      ctx.fillStyle = 'rgba(150,170,195,0.45)';
      withTransform(ctx, { x: foot.x, y: foot.y + E * 0.012 }, 0, () => {
        cloudPath(ctx, E * 0.09);
        ctx.fill();
      });
      soft(ctx, cloud, edge(f, 0.6));
      ctx.fillStyle = cloud;
      withTransform(ctx, foot, 0, () => {
        cloudPath(ctx, E * 0.09);
        ctx.fill();
      });
      hard(ctx);
    }
  });
  ctx.fillStyle = sparkle;
  glint(ctx, lerpPt(R.eyeOuter, R.temple, 0.4), E * 0.04, 0.1);
  glint(ctx, lerpPt(R.cheekbone, R.side, 0.4), E * 0.025);
  ctx.fillStyle = cloud;
  glint(ctx, lerpPt(R.underEye, R.eyeOuter, 0.2), E * 0.02, 0.3);
}

function lightningBolt(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const bolt = c(colors, 0, '#e63946');
  const rim = c(colors, 1, '#4895ef');
  const shine = c(colors, 2, '#ffffff');
  const R = sided(f, 'R');
  const at = { x: eyeCentre(f, 'R').x, y: eyeCentre(f, 'R').y + E * 0.04 };
  const W = E * 0.46;
  const H = E * 0.92;
  // The rock-star bolt, unit coords (x across, y down), centred on the eye.
  const unit: [number, number][] = [[0.18, 0], [0.66, 0], [0.45, 0.37], [0.76, 0.37], [0.22, 1], [0.37, 0.53], [0.06, 0.53]];
  const pts = unit.map(([x, y]) => ({ x: (x - 0.42) * W, y: (y - 0.5) * H }));
  const shape = (grow: number) => {
    const cx = 0, cy = 0;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const k = 1 + grow;
      const x = cx + p.x * k, y = cy + p.y * k;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  };
  withTransform(ctx, at, R.out * 0.12, () => {
    ctx.lineJoin = 'round';
    // Coloured rim (the Aladdin Sane edge), then the bolt, then a shine stripe.
    soft(ctx, rim, edge(f, 0.6));
    ctx.fillStyle = rim;
    shape(0.09);
    ctx.fill();
    soft(ctx, bolt, edge(f, 0.4));
    ctx.fillStyle = bolt;
    shape(0);
    ctx.fill();
    hard(ctx);
    ctx.strokeStyle = shine;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = E * 0.014;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x + W * 0.1, pts[0].y + H * 0.05);
    ctx.lineTo(pts[6].x + W * 0.12, pts[6].y - H * 0.06);
    ctx.stroke();
    ctx.globalAlpha = 1;
  });
  ctx.fillStyle = shine;
  glint(ctx, lerpPt(R.eyeOuter, R.temple, 0.45), E * 0.035, 0.2);
  glint(ctx, lerpPt(R.cheekbone, R.cheek, 0.4), E * 0.022);
}

const PASTEL_MINT = '#a7f3d0';

function unicorn(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const pink = c(colors, 0, '#f9a8d4');
  const lilac = c(colors, 1, '#c4b5fd');
  const star = c(colors, 2, '#f3d47a');
  // Pastel arcs framing the outer corner of each eye, ending in a curl.
  ctx.lineCap = 'round';
  for (const s of SIDES) {
    const k = sided(f, s);
    const eye = eyeCentre(f, s);
    const bands: [string, number][] = [[pink, 0.27], [lilac, 0.32], [PASTEL_MINT, 0.37]];
    for (const [col, rr] of bands) {
      const r = E * rr;
      soft(ctx, col, edge(f, 0.6));
      ctx.strokeStyle = col;
      ctx.lineWidth = E * 0.04;
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const th = (-95 + (i / 24) * 150) * (Math.PI / 180);
        const x = eye.x + k.out * Math.cos(th) * r;
        const y = eye.y + Math.sin(th) * r * 0.92;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // The curl at the bottom of the arcs, on the cheekbone.
    const th = 55 * (Math.PI / 180);
    const end = { x: eye.x + k.out * Math.cos(th) * E * 0.32, y: eye.y + Math.sin(th) * E * 0.32 * 0.92 };
    soft(ctx, lilac, edge(f, 0.5));
    ctx.strokeStyle = lilac;
    ctx.lineWidth = E * 0.022;
    ctx.beginPath();
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const a = Math.PI * 0.5 + t * Math.PI * 2.2;
      const rr = E * 0.07 * (1 - t * 0.8);
      const x = end.x - k.out * Math.cos(a) * rr + k.out * E * 0.02;
      const y = end.y + E * 0.07 + Math.sin(a) * rr - E * 0.07;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    hard(ctx);
    // Dotted glitter trail down the cheek.
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      dot(ctx, { x: end.x - k.out * E * (0.05 + i * 0.035), y: end.y + E * (0.1 + i * 0.03) }, E * (0.014 - i * 0.002));
      ctx.fill();
    }
  }
  // The forehead star (the horn's sparkle), with a white heart-light.
  const fc = lerpPt(f.browMid, f.foreheadMid, 0.55);
  soft(ctx, star, edge(f, 1.2));
  ctx.fillStyle = star;
  withTransform(ctx, fc, 0, () => {
    starPath(ctx, E * 0.11, E * 0.05);
    ctx.fill();
  });
  hard(ctx);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  dot(ctx, { x: fc.x - E * 0.02, y: fc.y - E * 0.02 }, E * 0.016);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  for (const [dx, dy, r] of [[-0.17, -0.06, 0.03], [0.16, 0.05, 0.025], [0.1, -0.12, 0.02]] as const) {
    glint(ctx, { x: fc.x + dx * E, y: fc.y + dy * E }, E * r);
  }
}

function cat(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const ink = c(colors, 0, '#161616');
  const nose = c(colors, 1, '#f28fb0');
  const stripe = c(colors, 2, '#161616');

  // Cheek stripes: tapered strokes driven in from the sides. They start a
  // little inside the face edge, which the mesh layer feathers away.
  soft(ctx, stripe, edge(f, 0.4));
  ctx.fillStyle = stripe;
  for (const s of SIDES) {
    const k = sided(f, s);
    for (const [from, toward, len, w] of [
      [lerpPt(lerpPt(k.side, k.temple, 0.25), k.underEye, 0.22), k.underEye, 0.55, 0.065],
      [lerpPt(lerpPt(k.side, k.cheekLow, 0.2), k.cheek, 0.22), k.cheek, 0.5, 0.06],
    ] as [Pt, Pt, number, number][]) {
      taperPath(ctx, from, lerpPt(from, toward, len), E * w, 0.1 * k.out);
      ctx.fill();
    }
    // Cat-eye flick.
    taperPath(ctx, k.eyeOuter, { x: k.eyeOuter.x + k.out * E * 0.17, y: k.eyeOuter.y - E * 0.08 }, E * 0.04, 0);
    ctx.fill();
  }

  // Nose: a rounded inverted triangle on the tip, outlined.
  const nt = lerpPt(f.noseTip, f.mouthTop, 0.08);
  const noseShape = () => {
    ctx.beginPath();
    ctx.moveTo(nt.x - E * 0.08, nt.y - E * 0.045);
    ctx.quadraticCurveTo(nt.x, nt.y - E * 0.075, nt.x + E * 0.08, nt.y - E * 0.045);
    ctx.quadraticCurveTo(nt.x + E * 0.03, nt.y + E * 0.04, nt.x, nt.y + E * 0.05);
    ctx.quadraticCurveTo(nt.x - E * 0.03, nt.y + E * 0.04, nt.x - E * 0.08, nt.y - E * 0.045);
    ctx.closePath();
  };
  soft(ctx, nose, edge(f, 0.4));
  ctx.fillStyle = nose;
  noseShape();
  ctx.fill();
  hard(ctx);
  ctx.strokeStyle = ink;
  ctx.lineWidth = E * 0.014;
  ctx.lineJoin = 'round';
  noseShape();
  ctx.stroke();
  // Philtrum down to the lip.
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(nt.x, nt.y + E * 0.05);
  ctx.lineTo(f.mouthTop.x, lerpPt(nt, f.mouthTop, 0.85).y);
  ctx.stroke();

  // Whiskers: three fine curved strokes per side, plus the whisker dots.
  ctx.lineWidth = E * 0.01;
  for (const s of SIDES) {
    const k = sided(f, s);
    // Pads sit up toward the nose, and the low whisker stays shallow, so a wide
    // laugh does not drag ink across the mouth corners.
    const pad = lerpPt(lerpPt(f.mouthTop, k.mouth, 0.55), f.noseTip, 0.42);
    for (const [dy, tilt] of [[-0.04, -0.12], [0, -0.02], [0.04, 0.06]] as const) {
      const a = { x: pad.x + k.out * E * 0.09, y: pad.y + dy * E };
      const b = { x: a.x + k.out * E * 0.34, y: a.y + tilt * E * 1.1 };
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - E * 0.03, b.x, b.y);
      ctx.stroke();
    }
    ctx.fillStyle = ink;
    for (const [dx, dy] of [[0.03, -0.03], [0.07, 0.0], [0.035, 0.03]]) {
      dot(ctx, { x: pad.x + k.out * dx * E, y: pad.y + dy * E }, E * 0.01);
      ctx.fill();
    }
  }
}

function neonTribal(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const a = c(colors, 0, '#ff2bd6');
  const b = c(colors, 1, '#18ffff');
  const cc = c(colors, 2, '#c6ff00');
  /** A neon dot: a wide same-colour glow under a bright core. */
  const glowDot = (at: Pt, r: number, col: string) => {
    soft(ctx, col, r * 2.2);
    ctx.fillStyle = col;
    dot(ctx, at, r);
    ctx.fill();
  };
  ctx.lineCap = 'round';
  for (const s of SIDES) {
    const k = sided(f, s);
    // A row of dots arching over the brow, shrinking outward.
    const inner = lerpPt(f.browMid, k.brow, 0.45);
    const ctrl = { x: k.brow.x, y: k.brow.y - E * 0.1 };
    const outer = { x: k.browOuter.x, y: k.browOuter.y - E * 0.04 };
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const p = quadPt({ x: inner.x, y: inner.y - E * 0.06 }, ctrl, outer, t);
      glowDot(p, E * (0.02 - t * 0.009), i % 2 === 0 ? a : cc);
    }
    // Two glowing lines along the cheekbone, a dot row beneath them.
    for (const [off, col] of [[0, b], [0.05, a]] as const) {
      const p0 = { x: lerpPt(k.underEye, k.eyeBot, 0.35).x, y: lerpPt(k.underEye, k.eyeBot, 0.35).y + off * E };
      const p1 = { x: k.cheekbone.x, y: k.cheekbone.y - E * 0.05 + off * E };
      soft(ctx, col, E * 0.03);
      ctx.strokeStyle = col;
      ctx.lineWidth = E * 0.013;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo((p0.x + p1.x) / 2, Math.max(p0.y, p1.y) + E * 0.03, p1.x, p1.y);
      ctx.stroke();
    }
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const p = lerpPt(lerpPt(k.underEye, k.cheek, 0.35), lerpPt(k.cheekbone, k.cheekLow, 0.3), t);
      glowDot(p, E * 0.012, cc);
    }
    // A chevron on the temple.
    const tc = lerpPt(k.eyeOuter, k.temple, 0.45);
    soft(ctx, b, E * 0.03);
    ctx.strokeStyle = b;
    ctx.lineWidth = E * 0.013;
    ctx.beginPath();
    ctx.moveTo(tc.x - k.out * E * 0.03, tc.y - E * 0.06);
    ctx.lineTo(tc.x + k.out * E * 0.03, tc.y);
    ctx.lineTo(tc.x - k.out * E * 0.03, tc.y + E * 0.06);
    ctx.stroke();
  }
  // Third-eye diamond on the forehead with a dot drop above it.
  const fc = lerpPt(f.browMid, f.foreheadMid, 0.4);
  soft(ctx, b, E * 0.035);
  ctx.strokeStyle = b;
  ctx.lineWidth = E * 0.014;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(fc.x, fc.y - E * 0.07);
  ctx.lineTo(fc.x + E * 0.045, fc.y);
  ctx.lineTo(fc.x, fc.y + E * 0.07);
  ctx.lineTo(fc.x - E * 0.045, fc.y);
  ctx.closePath();
  ctx.stroke();
  glowDot(fc, E * 0.016, a);
  for (let i = 1; i <= 3; i++) glowDot({ x: fc.x, y: fc.y - E * (0.07 + i * 0.045) }, E * (0.014 - i * 0.002), i % 2 === 0 ? a : cc);
  hard(ctx);
}

/* ── flags ─────────────────────────────────────────────────────────────── */

/**
 * Where a ray from `o` along `d` leaves the texture square, and that exit's
 * position along the square's perimeter, walked clockwise from the top-left
 * corner (canvas y down): top 0..S, right S..2S, bottom 2S..3S, left 3S..4S.
 */
function exitPoint(o: Pt, d: Pt, S: number): { p: Pt; t: number } {
  let best = Infinity;
  if (d.x > 1e-9) best = Math.min(best, (S - o.x) / d.x);
  if (d.x < -1e-9) best = Math.min(best, -o.x / d.x);
  if (d.y > 1e-9) best = Math.min(best, (S - o.y) / d.y);
  if (d.y < -1e-9) best = Math.min(best, -o.y / d.y);
  const k = Number.isFinite(best) ? Math.max(0, best) : 0;
  const p = { x: Math.min(S, Math.max(0, o.x + d.x * k)), y: Math.min(S, Math.max(0, o.y + d.y * k)) };
  const eps = S * 1e-6;
  let t: number;
  if (p.y <= eps) t = p.x;
  else if (p.x >= S - eps) t = S + p.y;
  else if (p.y >= S - eps) t = 3 * S - p.x;
  else t = 4 * S - p.y;
  return { p, t };
}

/** Fills the wedge of the texture between two rays from `o`, sweeping clockwise from `a` to `b`. */
function wedge(ctx: PaintContext, o: Pt, a: Pt, b: Pt, S: number): void {
  const A = exitPoint(o, { x: a.x - o.x, y: a.y - o.y }, S);
  const B = exitPoint(o, { x: b.x - o.x, y: b.y - o.y }, S);
  const corners: [number, Pt][] = [[0, { x: 0, y: 0 }], [S, { x: S, y: 0 }], [2 * S, { x: S, y: S }], [3 * S, { x: 0, y: S }]];
  const span = (B.t - A.t + 4 * S) % (4 * S);
  ctx.beginPath();
  ctx.moveTo(o.x, o.y);
  ctx.lineTo(A.p.x, A.p.y);
  for (const [t, p] of [...corners, ...corners.map(([t2, p2]) => [t2 + 4 * S, p2] as [number, Pt])]) {
    const along = t - A.t;
    if (along > 0 && along < span) ctx.lineTo(p.x, p.y);
  }
  ctx.lineTo(B.p.x, B.p.y);
  ctx.closePath();
}

/** The four arms of a diagonal-cross flag on the face: the centre and its four rays' far points. */
function saltireArms(f: FaceFrame): { o: Pt; tl: Pt; tr: Pt; bl: Pt; br: Pt } {
  const E = f.eyeSpan;
  const o = lerpPt(f.noseBridge, f.noseTip, 0.35);
  const L = sided(f, 'L');
  const R = sided(f, 'R');
  // Up through the temples, down through the jaw corners.
  const tl = { x: L.temple.x, y: L.temple.y - E * 0.15 };
  const tr = { x: R.temple.x, y: R.temple.y - E * 0.15 };
  return { o, tl, tr, bl: L.jaw, br: R.jaw };
}

/** Diagonal-cross flag over the whole face (Jamaica by default). */
function saltireFace(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const S = f.size;
  const E = f.eyeSpan;
  const tri = c(colors, 0, '#009b3a');
  const side = c(colors, 1, '#111111');
  const cross = c(colors, 2, '#fed100');
  const { o, tl, tr, bl, br } = saltireArms(f);
  hard(ctx);
  // Hoist and fly first (they fill the whole sweep), then the top and bottom.
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = tri;
  soft(ctx, tri, edge(f, 0.5));
  wedge(ctx, o, tl, tr, S);
  ctx.fill();
  wedge(ctx, o, br, bl, S);
  ctx.fill();
  // The cross: two broad bands meeting on the bridge of the nose.
  soft(ctx, cross, edge(f, 0.5));
  ctx.strokeStyle = cross;
  ctx.lineWidth = E * 0.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  for (const [a, b] of [[tl, br], [tr, bl]] as [Pt, Pt][]) {
    const A = exitPoint(o, { x: a.x - o.x, y: a.y - o.y }, S).p;
    const B = exitPoint(o, { x: b.x - o.x, y: b.y - o.y }, S).p;
    polylinePath(ctx, [A, o, B]);
    ctx.stroke();
  }
  hard(ctx);
}

/** Three upright bands over the whole face (Nigeria by default). */
function tricolourFace(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const S = f.size;
  const E = f.eyeSpan;
  const left = c(colors, 0, '#008751');
  const mid = c(colors, 1, '#ffffff');
  const right = c(colors, 2, left);
  const cx = lerpPt(f.noseBridge, f.noseTip, 0.4).x;
  const xl = Math.max(0, cx - E * 0.3);
  const xr = Math.min(S, cx + E * 0.3);
  hard(ctx);
  ctx.fillStyle = mid;
  ctx.fillRect(0, 0, S, S);
  soft(ctx, left, edge(f, 0.5));
  ctx.fillStyle = left;
  ctx.fillRect(0, 0, xl, S);
  soft(ctx, right, edge(f, 0.5));
  ctx.fillStyle = right;
  ctx.fillRect(xr, 0, S - xr, S);
  hard(ctx);
}

/** A gently waving flag outline centred on (0,0): wavy top/bottom, straight hoist. */
function wavingFlagPath(ctx: PaintContext, w: number, h: number): void {
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.bezierCurveTo(-w / 6, -h / 2 - h * 0.12, w / 6, -h / 2 + h * 0.12, w / 2, -h / 2);
  ctx.lineTo(w / 2, h / 2);
  ctx.bezierCurveTo(w / 6, h / 2 + h * 0.12, -w / 6, h / 2 - h * 0.12, -w / 2, h / 2);
  ctx.closePath();
}

/** One saltire flag on the screen-left cheek, one tricolour on the right: a house divided, happily. */
function rivalFlags(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const jaGreen = c(colors, 0, '#009b3a');
  const jaGold = c(colors, 1, '#fed100');
  const ngGreen = c(colors, 2, '#008751');
  const w = E * 0.46;
  const h = E * 0.3;
  for (const s of SIDES) {
    const k = sided(f, s);
    const centre = lerpPt(lerpPt(k.cheek, k.cheekbone, 0.45), k.underEye, 0.25);
    withTransform(ctx, centre, -k.out * 0.1, () => {
      ctx.save();
      wavingFlagPath(ctx, w, h);
      soft(ctx, s === 'L' ? jaGreen : ngGreen, edge(f, 0.8));
      ctx.fillStyle = s === 'L' ? '#111111' : '#ffffff';
      ctx.fill();
      ctx.clip();
      hard(ctx);
      if (s === 'L') {
        saltireFlagBody(ctx, w, h, jaGreen, '#111111', jaGold);
      } else {
        ctx.fillStyle = ngGreen;
        ctx.fillRect(-w / 2, -h, w / 3, h * 2);
        ctx.fillRect(w / 6, -h, w / 3 + 0.5, h * 2);
      }
      ctx.restore();
      // A fine light edge, so the flag reads as painted, not printed.
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = E * 0.008;
      wavingFlagPath(ctx, w, h);
      ctx.stroke();
    });
  }
  // A small gold heart on the bridge of the nose: one face, both teams.
  withTransform(ctx, lerpPt(f.noseBridge, f.noseTip, 0.3), 0, () => {
    soft(ctx, jaGold, edge(f, 0.5));
    ctx.fillStyle = jaGold;
    heartPath(ctx, E * 0.045);
    ctx.fill();
  });
  hard(ctx);
}

/**
 * The body of a diagonal-cross flag (Jamaica's layout) centred on (0,0), to be
 * drawn inside an already-clipped w x h flag outline: field triangles above and
 * below, the side colour at the hoist and fly, and a cross running corner to
 * corner. The triangles and the cross share the same diagonals, so the colours
 * meet on the cross's centre line however wide the flag is.
 */
function saltireFlagBody(ctx: PaintContext, w: number, h: number, field: string, side: string, cross: string): void {
  // Past the corners, so the waving edges (which bulge beyond ±h/2) stay covered.
  const k = 1.6;
  const X = (w / 2) * k;
  const Y = (h / 2) * k;
  ctx.fillStyle = side;
  ctx.fillRect(-X, -Y, X * 2, Y * 2);
  ctx.fillStyle = field;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-X, -Y);
  ctx.lineTo(X, -Y);
  ctx.closePath();
  ctx.moveTo(0, 0);
  ctx.lineTo(X, Y);
  ctx.lineTo(-X, Y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = cross;
  ctx.lineWidth = h * 0.19;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(-X, -Y);
  ctx.lineTo(X, Y);
  ctx.moveTo(X, -Y);
  ctx.lineTo(-X, Y);
  ctx.stroke();
}

/** A waving diagonal-cross flag on each cheek (Jamaica by default). */
function saltireCheeks(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const field = c(colors, 0, '#009b3a');
  const side = c(colors, 1, '#111111');
  const cross = c(colors, 2, '#fed100');
  // Close to the real flag's 1:2, but deep enough that the cross reads on a cheek.
  const w = E * 0.48;
  const h = E * 0.28;
  for (const s of SIDES) {
    const k = sided(f, s);
    const centre = lerpPt(lerpPt(k.cheek, k.cheekbone, 0.45), k.underEye, 0.25);
    withTransform(ctx, centre, -k.out * 0.08, () => {
      ctx.save();
      wavingFlagPath(ctx, w, h);
      soft(ctx, field, edge(f, 0.8));
      ctx.fillStyle = side;
      ctx.fill();
      ctx.clip();
      hard(ctx);
      saltireFlagBody(ctx, w, h, field, side, cross);
      ctx.restore();
      // A fine light edge, so a dark flag still reads on dark skin.
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = E * 0.008;
      wavingFlagPath(ctx, w, h);
      ctx.stroke();
    });
  }
  hard(ctx);
}

/* ── celebration ───────────────────────────────────────────────────────── */

/** Two linked gold rings on the cheekbone, a diamond glint and a trail of tiny hearts. */
function weddingRings(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const gold = c(colors, 0, '#e2b65a');
  const heart = c(colors, 1, '#d9573b');
  const shine = c(colors, 2, '#ffffff');
  const R = sided(f, 'R');
  const at = lerpPt(R.cheekbone, R.cheek, 0.5);
  const r = E * 0.14;
  const lw = E * 0.036;
  withTransform(ctx, at, 0.18, () => {
    const a = { x: -r * 0.55, y: 0 };
    const b = { x: r * 0.55, y: r * 0.12 };
    soft(ctx, gold, edge(f, 0.4));
    ctx.strokeStyle = gold;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.stroke();
    // Re-lay a short arc of the first ring over the second: they interlock.
    hard(ctx);
    ctx.beginPath();
    ctx.arc(a.x, a.y, r, -0.55, 0.15);
    ctx.stroke();
    // Polished highlights on the upper-left of each band.
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = lw * 0.28;
    ctx.lineCap = 'round';
    for (const p of [a, b]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 1.02, Math.PI * 1.08, Math.PI * 1.42);
      ctx.stroke();
    }
    // The stone: a four-point glint sat on top of the first ring.
    ctx.fillStyle = shine;
    glint(ctx, { x: a.x, y: a.y - r - lw * 0.6 }, E * 0.07, 0);
    ctx.fill();
  });
  // Tiny hearts drifting up toward the eye.
  const trail = [[0.45, 0.045, -0.2], [0.66, 0.035, 0.25], [0.84, 0.026, -0.1]] as const;
  const from = { x: at.x + E * 0.14, y: at.y - E * 0.04 };
  for (const [t, sz, rot] of trail) {
    const p = lerpPt(from, R.temple, t);
    withTransform(ctx, p, rot, () => {
      soft(ctx, heart, edge(f, 0.4));
      ctx.fillStyle = heart;
      heartPath(ctx, E * sz);
      ctx.fill();
    });
  }
  hard(ctx);
  ctx.fillStyle = shine;
  const rand = rng(0x71e6d1);
  for (let i = 0; i < 7; i++) {
    dot(ctx, { x: at.x + (rand() - 0.5) * E * 0.36, y: at.y + (rand() - 0.5) * E * 0.3 }, E * (0.005 + rand() * 0.006));
    ctx.fill();
  }
}

/** Gold filigree scalloped along each lower lash line and up to the brow, beaded with pearls. */
function gildedLace(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const gold = c(colors, 0, '#e2b65a');
  const pearl = c(colors, 1, '#fff6e6');
  const accent = c(colors, 2, '#c8962e');
  for (const s of SIDES) {
    const k = sided(f, s);
    const eye = eyeCentre(f, s);
    const start = { x: k.eyeInner.x - k.out * E * 0.01, y: k.eyeBot.y + E * 0.07 };
    const outer = { x: k.eyeOuter.x + k.out * E * 0.13, y: k.eyeOuter.y + E * 0.04 };
    const end = lerpPt(k.browOuter, k.temple, 0.25);
    const pts = cubicPts(start, { x: lerpPt(start, outer, 0.55).x, y: start.y + E * 0.035 }, { x: outer.x + k.out * E * 0.03, y: outer.y - E * 0.08 }, end, 28);
    const N = polyNormals(pts);
    // Normals that point away from the eye: the scallops open outward.
    const sign = (N[Math.floor(pts.length / 2)].x * (pts[Math.floor(pts.length / 2)].x - eye.x)
      + N[Math.floor(pts.length / 2)].y * (pts[Math.floor(pts.length / 2)].y - eye.y)) >= 0 ? 1 : -1;
    // The spine.
    soft(ctx, gold, edge(f, 0.3));
    ctx.strokeStyle = gold;
    ctx.lineWidth = E * 0.018;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    polylinePath(ctx, pts);
    ctx.stroke();
    // Scallops: small half-loops hung off the spine every few points.
    ctx.lineWidth = E * 0.012;
    for (let i = 2; i < pts.length - 2; i += 3) {
      const a = pts[i];
      const b = pts[i + 3] ?? pts[pts.length - 1];
      const n = N[i + 1] ?? N[i];
      const mid = lerpPt(a, b, 0.5);
      const ctl = { x: mid.x + n.x * sign * E * 0.1, y: mid.y + n.y * sign * E * 0.1 };
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(ctl.x, ctl.y, b.x, b.y);
      ctx.stroke();
      // A seed of accent in each scallop's heart.
      hard(ctx);
      ctx.fillStyle = accent;
      dot(ctx, { x: mid.x + n.x * sign * E * 0.035, y: mid.y + n.y * sign * E * 0.035 }, E * 0.012);
      ctx.fill();
      soft(ctx, gold, edge(f, 0.3));
    }
    hard(ctx);
    // Pearls where the scallops meet.
    for (let i = 2; i < pts.length - 2; i += 3) {
      ctx.fillStyle = pearl;
      dot(ctx, pts[i], E * 0.02);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      dot(ctx, { x: pts[i].x - E * 0.006, y: pts[i].y - E * 0.006 }, E * 0.007);
      ctx.fill();
    }
    // A closing curl at the brow end, and a drop pearl beneath the outer corner.
    const tip = pts[pts.length - 1];
    ctx.strokeStyle = gold;
    ctx.lineWidth = E * 0.015;
    polylinePath(ctx, spiralPts(tip, E * 0.06, E * 0.01, Math.PI / 2, 1.2, s === 'L' ? -1 : 1, 24));
    ctx.stroke();
    ctx.fillStyle = pearl;
    dot(ctx, { x: outer.x, y: outer.y + E * 0.09 }, E * 0.03);
    ctx.fill();
  }
  hard(ctx);
}

/** A hibiscus in bloom by the eye, with two leaves and a scatter of pollen. */
function hibiscusBloom(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const petal = c(colors, 0, '#d9573b');
  const pollen = c(colors, 1, '#f3c24e');
  const leafCol = c(colors, 2, '#2f7f73');
  const L = sided(f, 'L');
  const at = lerpPt(L.cheekbone, L.cheek, 0.3);
  const k = (E * 0.3) / 80;
  // One petal, ~80 units long, pointing up from (0,0).
  const petalPath = (sc: number): void => {
    const q = (x: number, y: number): [number, number] => [x * k * sc, y * k * sc];
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(...q(-20, -8), ...q(-46, -32), ...q(-38, -58));
    ctx.bezierCurveTo(...q(-32, -76), ...q(-13, -81), ...q(-4, -70));
    ctx.bezierCurveTo(...q(-1, -77), ...q(3, -78), ...q(6, -72));
    ctx.bezierCurveTo(...q(15, -82), ...q(36, -75), ...q(40, -56));
    ctx.bezierCurveTo(...q(46, -32), ...q(20, -8), 0, 0);
    ctx.closePath();
  };
  // Leaves behind the flower.
  soft(ctx, leafCol, edge(f, 0.5));
  ctx.fillStyle = leafCol;
  for (const [ang, len] of [[2.5, 0.36], [1.7, 0.3]] as const) {
    const tip = { x: at.x + Math.cos(ang) * E * len, y: at.y + Math.sin(ang) * E * len };
    taperPath(ctx, at, tip, E * 0.07, 0.25);
    ctx.fill();
  }
  // Five petals, a darker throat, then the stamen.
  withTransform(ctx, at, -0.25, () => {
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 5);
      soft(ctx, petal, edge(f, 0.5));
      ctx.fillStyle = petal;
      petalPath(i % 2 === 0 ? 1 : 0.94);
      ctx.fill();
      hard(ctx);
      // A light paper edge keeps each petal distinct on darker skin.
      ctx.strokeStyle = 'rgba(255,226,180,0.8)';
      ctx.lineWidth = E * 0.007;
      ctx.stroke();
      ctx.fillStyle = 'rgba(90,20,10,0.28)';
      petalPath(0.42);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = E * 0.005;
      ctx.beginPath();
      ctx.moveTo(0, -E * 0.03);
      ctx.lineTo(0, -E * 0.11);
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = pollen;
    ctx.lineWidth = E * 0.012;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(E * 0.03, -E * 0.08, E * 0.07, -E * 0.13);
    ctx.stroke();
    ctx.fillStyle = pollen;
    for (const [dx, dy] of [[0.07, -0.13], [0.085, -0.12], [0.06, -0.145], [0.08, -0.145], [0.093, -0.135]]) {
      dot(ctx, { x: dx * E, y: dy * E }, E * 0.009);
      ctx.fill();
    }
  });
  // Pollen drifting down the cheek.
  hard(ctx);
  ctx.fillStyle = pollen;
  const rand = rng(0x41b15c);
  for (let i = 0; i < 9; i++) {
    const p = lerpPt(at, L.cheek, 0.35 + rand() * 0.55);
    dot(ctx, { x: p.x + (rand() - 0.5) * E * 0.14, y: p.y }, E * (0.006 + rand() * 0.006));
    ctx.fill();
  }
}

/* ── Christmas, second wave ────────────────────────────────────────────
 * Five more holiday looks. Like the first set they start in fixed festive
 * colours (never the event theme) and every slot stays recolourable. */

/** A glossy holly leaf centred on `at`, long axis at `rot`, length 2·len. */
function hollyLeaf(ctx: PaintContext, f: FaceFrame, at: Pt, len: number, rot: number, green: string): void {
  withTransform(ctx, at, rot, () => {
    const wid = len * 0.44;
    soft(ctx, green, edge(f, 0.5));
    ctx.fillStyle = green;
    hollyLeafPath(ctx, len, wid);
    ctx.fill();
    hard(ctx);
    // The leaf folds along its midrib: one half in shadow, the other catching light.
    ctx.save();
    hollyLeafPath(ctx, len, wid);
    ctx.clip();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = '#05220f';
    ctx.fillRect(-len * 1.1, 0, len * 2.2, wid * 1.3);
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = '#ffffff';
    ellipseAt(ctx, { x: -len * 0.1, y: -wid * 0.42 }, len * 0.6, wid * 0.14, -0.04);
    ctx.fill();
    ctx.restore();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(214,255,196,0.6)';
    ctx.lineWidth = len * 0.05;
    ctx.beginPath();
    ctx.moveTo(-len * 0.9, 0);
    ctx.quadraticCurveTo(0, -len * 0.06, len * 0.9, 0);
    ctx.stroke();
    ctx.lineWidth = len * 0.025;
    ctx.beginPath();
    for (const t of [-0.5, -0.1, 0.3]) {
      for (const s of [-1, 1]) {
        ctx.moveTo(t * len, -len * 0.03);
        ctx.lineTo((t + 0.24) * len, s * wid * 0.55);
      }
    }
    ctx.stroke();
  });
}

/** A glossy berry: a cast shadow, the berry, a shaded side, a catch-light and the calyx. */
function berry(ctx: PaintContext, f: FaceFrame, p: Pt, r: number, red: string): void {
  ctx.fillStyle = 'rgba(40,0,6,0.35)';
  dot(ctx, { x: p.x + r * 0.18, y: p.y + r * 0.28 }, r * 1.02);
  ctx.fill();
  soft(ctx, red, edge(f, 0.4));
  ctx.fillStyle = red;
  dot(ctx, p, r);
  ctx.fill();
  hard(ctx);
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = '#3a0008';
  ellipseAt(ctx, { x: p.x + r * 0.25, y: p.y + r * 0.3 }, r * 0.7, r * 0.55, -0.6);
  ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#ffffff';
  ellipseAt(ctx, { x: p.x - r * 0.35, y: p.y - r * 0.38 }, r * 0.26, r * 0.15, -0.7);
  ctx.fill();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = '#2b1a10';
  dot(ctx, { x: p.x + r * 0.42, y: p.y + r * 0.42 }, r * 0.1);
  ctx.fill();
  ctx.restore();
}

/** A torn flake of gold leaf: an irregular foil shard with a crease of light. */
function goldLeaf(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, gold: string, rand: () => number): void {
  withTransform(ctx, at, rot, () => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + (rand() - 0.5) * 0.5;
      const rr = r * (0.55 + rand() * 0.6);
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.75);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.75);
    }
    ctx.closePath();
    soft(ctx, gold, edge(f, 0.3));
    ctx.fillStyle = gold;
    ctx.fill();
    hard(ctx);
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = '#fff6d6';
    ellipseAt(ctx, { x: -r * 0.15, y: -r * 0.12 }, r * 0.5, r * 0.1, 0.4);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#7a4e0c';
    ellipseAt(ctx, { x: r * 0.2, y: r * 0.22 }, r * 0.45, r * 0.08, 0.4);
    ctx.fill();
    ctx.restore();
  });
}

function hollySprig(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const green = c(colors, 0, '#1f7a3e');
  const red = c(colors, 1, '#c8102e');
  const gold = c(colors, 2, '#d9a93a');
  const sprig = (s: Side, at: Pt, scale: number, seed: number) => {
    const o = sided(f, s).out;
    const len = E * 0.085 * scale;
    const rand = rng(seed);
    // Gold leaf first, so the sprig sits on top of it: flecks thrown up and out toward the temple.
    const flakes: Pt[] = [];
    for (let i = 0; i < Math.round(10 * scale); i++) {
      const a = -Math.PI / 2 + o * (0.2 + rand() * 1.1);
      const d = len * (1.5 + rand() * 1.7);
      const p = { x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d };
      flakes.push(p);
      goldLeaf(ctx, f, p, E * (0.012 + rand() * 0.018) * scale, rand() * Math.PI, gold, rand);
    }
    // Three leaves: up and out, out and a touch down, down and in.
    const leaves = [
      { a: -Math.PI / 2 + o * 0.75, d: 1.0 },
      { a: o > 0 ? 0.25 : Math.PI - 0.25, d: 0.95 },
      { a: Math.PI / 2 + o * 0.5, d: 0.82 },
    ];
    for (const lf of leaves) {
      hollyLeaf(ctx, f, { x: at.x + Math.cos(lf.a) * len * lf.d, y: at.y + Math.sin(lf.a) * len * lf.d }, len * lf.d, lf.a, green);
    }
    const r = E * 0.03 * scale;
    for (const [dx, dy] of [[-0.9, 0.15], [0.8, 0.3], [-0.05, -0.75]]) {
      berry(ctx, f, { x: at.x + dx * r * o, y: at.y + dy * r }, r, red);
    }
    // The light catching the foil.
    ctx.fillStyle = '#ffffff';
    flakes.filter((_, i) => i % 3 === 0).forEach((p, i) => glint(ctx, p, E * 0.018 * scale, i * 0.4));
  };
  const R = sided(f, 'R');
  const at = lerpPt(R.underEye, R.cheek, 0.45);
  sprig('R', { x: at.x + R.out * E * 0.05, y: at.y }, 1.3, 0x4011f);
  const L = sided(f, 'L');
  const echo = lerpPt(L.eyeOuter, L.browOuter, 0.55);
  sprig('L', { x: echo.x + L.out * E * 0.02, y: echo.y }, 0.6, 0x4012f);
}

/** Cellophane twisted shut beside a wrapped sweet: pinched at the knot, crinkled at the edge. */
function cellophaneTwist(ctx: PaintContext, r: number, side: 1 | -1): void {
  const x0 = side * r * 0.92;
  const xk = side * r * 1.12;
  const x1 = side * r * 1.75;
  ctx.beginPath();
  ctx.moveTo(x0, -r * 0.35);
  ctx.lineTo(xk, -r * 0.12);
  ctx.lineTo(x1, -r * 0.6);
  for (let j = 1; j <= 6; j++) ctx.lineTo(x1 - side * r * (j % 2 === 1 ? 0.12 : 0), -r * 0.6 + (j * r * 1.2) / 6);
  ctx.lineTo(xk, r * 0.12);
  ctx.lineTo(x0, r * 0.35);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = r * 0.035;
  ctx.stroke();
  ctx.beginPath();
  for (const y of [-0.35, 0, 0.32]) {
    ctx.moveTo(xk, y * 0.2 * r);
    ctx.lineTo(x1 - side * r * 0.1, y * r);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ellipseAt(ctx, { x: xk, y: 0 }, r * 0.07, r * 0.15);
  ctx.fill();
}

/** A wrapped peppermint: swirl vanes winding `dir`, pinstripes, a glossy dome. */
function swirlMint(ctx: PaintContext, f: FaceFrame, p: Pt, r: number, tilt: number, dir: number, red: string, white: string): void {
  withTransform(ctx, p, tilt, () => {
    cellophaneTwist(ctx, r, 1);
    cellophaneTwist(ctx, r, -1);
  });
  soft(ctx, white, edge(f, 0.8));
  ctx.fillStyle = white;
  dot(ctx, p, r);
  ctx.fill();
  hard(ctx);
  ctx.save();
  dot(ctx, p, r * 0.97);
  ctx.clip();
  const vanes = 7;
  const sweep = 1.5 * dir;
  const w = (Math.PI * 2) / vanes / 2;
  const on = (a: number, rr: number): Pt => ({ x: p.x + Math.cos(a) * rr, y: p.y + Math.sin(a) * rr });
  ctx.fillStyle = red;
  for (let i = 0; i < vanes; i++) {
    const a0 = (i / vanes) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    for (let j = 1; j <= 12; j++) { const q = on(a0 + sweep * (j / 12), r * (j / 12)); ctx.lineTo(q.x, q.y); }
    for (let j = 12; j >= 1; j--) { const q = on(a0 + w * (j / 12) + sweep * (j / 12), r * 1.02 * (j / 12)); ctx.lineTo(q.x, q.y); }
    ctx.closePath();
    ctx.fill();
  }
  // A fine pinstripe in the middle of every white gap.
  ctx.strokeStyle = red;
  ctx.lineWidth = r * 0.03;
  ctx.beginPath();
  for (let i = 0; i < vanes; i++) {
    const a0 = (i / vanes) * Math.PI * 2 + w * 1.5;
    for (let j = 3; j <= 12; j++) {
      const q = on(a0 + sweep * (j / 12) + (w * 0.5 * j) / 12, r * (j / 12));
      if (j === 3) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    }
  }
  ctx.stroke();
  // Domed shading: the lower side of the sweet turns away from the light.
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = '#5a0a10';
  dot(ctx, { x: p.x + r * 0.32, y: p.y + r * 0.38 }, r * 0.95);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(90,0,10,0.35)';
  ctx.lineWidth = r * 0.05;
  dot(ctx, p, r * 0.98);
  ctx.stroke();
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.85;
  ellipseAt(ctx, { x: p.x - r * 0.38, y: p.y - r * 0.45 }, r * 0.32, r * 0.13, -0.7);
  ctx.fill();
  ctx.globalAlpha = 0.7;
  dot(ctx, { x: p.x - r * 0.06, y: p.y - r * 0.66 }, r * 0.06);
  ctx.fill();
  ctx.globalAlpha = 0.95;
  dot(ctx, p, r * 0.11);
  ctx.fill();
  ctx.restore();
}

function peppermintSwirl(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const red = c(colors, 0, '#d4141f');
  const white = c(colors, 1, '#fbf8f3');
  const blush = c(colors, 2, '#f08aa0');
  for (const s of SIDES) {
    const k = sided(f, s);
    const at = lerpPt(k.cheek, k.cheekbone, 0.3);
    const r = E * 0.09;
    softBlob(ctx, at, r * 1.75, r * 1.4, blush, 0.45, 10, -k.out * 0.2);
    swirlMint(ctx, f, at, r, -k.out * 0.3, k.out, red, white);
    // Sugar sparkle round the sweet.
    ctx.fillStyle = '#ffffff';
    const rand = rng(s === 'L' ? 0x9e91 : 0x9e92);
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + k.out * (0.4 + i * 0.5) + (rand() - 0.5) * 0.3;
      glint(ctx, { x: at.x + Math.cos(a) * r * 1.45, y: at.y + Math.sin(a) * r * 1.35 }, E * (0.012 + rand() * 0.008));
    }
  }
}

/** One C7 Christmas bulb hanging from (0,0) of the current transform: socket, glow, glass. */
function bulb(ctx: PaintContext, f: FaceFrame, s: number, col: string): void {
  softBlob(ctx, { x: 0, y: s * 1.4 }, s * 2.3, s * 2.3, col, 0.5, 8);
  ctx.fillStyle = '#26332b';
  ctx.beginPath();
  ctx.rect(-s * 0.28, 0, s * 0.56, s * 0.55);
  ctx.fill();
  ctx.fillStyle = 'rgba(200,220,200,0.45)';
  ctx.beginPath();
  ctx.rect(-s * 0.2, s * 0.08, s * 0.08, s * 0.4);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-s * 0.36, s * 0.5);
  ctx.bezierCurveTo(-s * 0.78, s * 1.0, -s * 0.46, s * 2.0, 0, s * 2.35);
  ctx.bezierCurveTo(s * 0.46, s * 2.0, s * 0.78, s * 1.0, s * 0.36, s * 0.5);
  ctx.closePath();
  soft(ctx, col, edge(f, 1.4));
  ctx.fillStyle = col;
  ctx.fill();
  hard(ctx);
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = '#ffffff';
  ellipseAt(ctx, { x: 0, y: s * 1.35 }, s * 0.2, s * 0.5);
  ctx.fill();
  ctx.globalAlpha = 0.9;
  ellipseAt(ctx, { x: -s * 0.24, y: s * 1.0 }, s * 0.08, s * 0.26, 0.3);
  ctx.fill();
  ctx.restore();
}

function fairyLights(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const bulbs = [c(colors, 0, '#ffc94d'), c(colors, 1, '#ff4f6a'), c(colors, 2, '#47c8ff')];
  const L = sided(f, 'L');
  const R = sided(f, 'R');
  const H = f.browMid.y - f.foreheadTop.y;
  const pinY = f.browMid.y - H * 0.5;
  // The string is pinned at both temples and twice across the forehead, and
  // swags down between the pins to sit just above the brows.
  const pins: Pt[] = [
    lerpPt(L.temple, L.browOuter, 0.3),
    { x: lerpPt(L.browOuter, f.browMid, 0.5).x, y: pinY },
    { x: f.browMid.x, y: f.browMid.y - H * 0.55 },
    { x: lerpPt(R.browOuter, f.browMid, 0.5).x, y: pinY },
    lerpPt(R.temple, R.browOuter, 0.3),
  ];
  const browTop = Math.min(L.brow.y, R.brow.y, L.browOuter.y, R.browOuter.y);
  const swags = pins.slice(0, -1).map((a, i) => {
    const b = pins[i + 1];
    const low = Math.min((a.y + b.y) / 2 + E * 0.09, browTop - E * 0.06);
    const ctrl = { x: (a.x + b.x) / 2, y: 2 * low - (a.y + b.y) / 2 };
    return { a, b, ctrl };
  });
  const wire = swags.flatMap((sw, i) => quadPts(sw.a, sw.ctrl, sw.b, 18).slice(i === 0 ? 0 : 1));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1d2b22';
  ctx.lineWidth = E * 0.012;
  polylinePath(ctx, wire);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150,180,150,0.5)';
  ctx.lineWidth = E * 0.003;
  polylinePath(ctx, offsetPts(wire, -E * 0.002));
  ctx.stroke();
  ctx.fillStyle = '#1d2b22';
  for (const p of pins) {
    dot(ctx, p, E * 0.009);
    ctx.fill();
  }
  const rand = rng(0xf417);
  let n = 0;
  swags.forEach((sw) => {
    for (const t of [0.22, 0.5, 0.78]) {
      const p = quadPt(sw.a, sw.ctrl, sw.b, t);
      withTransform(ctx, p, (rand() - 0.5) * 0.5, () => bulb(ctx, f, E * 0.042, bulbs[n++ % 3]));
    }
  });
}

function nutcracker(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const cheeks = c(colors, 0, '#d3263a');
  const ink = c(colors, 1, '#1a1414');
  const gold = c(colors, 2, '#d9a93a');
  for (const s of SIDES) {
    const k = sided(f, s);
    const o = k.out;
    // A bold painted brow above the real one, arched high like a toy soldier's.
    const inner = lerpPt(f.browMid, k.brow, 0.55);
    const a = { x: inner.x, y: inner.y - E * 0.02 };
    const b = { x: k.browOuter.x + o * E * 0.02, y: k.browOuter.y - E * 0.03 };
    const cc = { x: k.brow.x + o * E * 0.02, y: k.brow.y - E * 0.1 };
    soft(ctx, ink, edge(f, 0.5));
    ctx.fillStyle = ink;
    ribbonPath(ctx, quadPts(a, cc, b, 26), (t) => E * 0.05 * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.9))));
    ctx.fill();
    hard(ctx);

    // Rosy circle cheeks, crisp like lacquered wood, ringed in gold.
    const at = lerpPt(k.cheek, k.cheekbone, 0.3);
    const r = E * 0.078;
    soft(ctx, cheeks, edge(f, 0.6));
    ctx.fillStyle = cheeks;
    dot(ctx, at, r);
    ctx.fill();
    hard(ctx);
    ctx.save();
    dot(ctx, at, r);
    ctx.clip();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#5c0010';
    dot(ctx, { x: at.x + r * 0.35, y: at.y + r * 0.4 }, r);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#ffffff';
    ellipseAt(ctx, { x: at.x - r * 0.35, y: at.y - r * 0.4 }, r * 0.3, r * 0.13, -0.6);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = gold;
    ctx.lineWidth = E * 0.011;
    dot(ctx, at, r * 1.2);
    ctx.stroke();
    ctx.fillStyle = gold;
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      dot(ctx, { x: at.x + Math.cos(ang) * r * 1.42, y: at.y + Math.sin(ang) * r * 1.42 }, E * 0.007);
      ctx.fill();
    }

    // Handlebar moustache: from the philtrum, out over the lip, curling up at the tip.
    const m = lerpPt(f.mouthTop, f.noseTip, 0.42);
    const tip = { x: k.mouth.x + o * E * 0.1, y: m.y - E * 0.005 };
    const arc = cubicPts(
      { x: m.x + o * E * 0.005, y: m.y },
      { x: m.x + o * E * 0.06, y: m.y + E * 0.05 },
      { x: tip.x - o * E * 0.03, y: tip.y + E * 0.05 },
      tip,
      26,
    );
    const curl = curlFrom(arc, E * 0.025, { x: tip.x, y: tip.y - E }, 0.75, 16);
    const path = [...arc, ...curl.pts];
    const width = (t: number) => E * 0.055 * (t < 0.15 ? 0.6 + (t / 0.15) * 0.4 : Math.max(0.12, 1 - ((t - 0.15) / 0.85) * 0.95));
    soft(ctx, ink, edge(f, 0.5));
    ctx.fillStyle = ink;
    ribbonPath(ctx, path, width);
    ctx.fill();
    hard(ctx);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#9a9a9a';
    ribbonPath(ctx, offsetPts(path.slice(2, 24), -o * E * 0.012), (t) => E * 0.009 * Math.sin(Math.PI * t));
    ctx.fill();
    ctx.restore();
  }
}

function northStar(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const gold = c(colors, 0, '#e3a72f');
  const glitter = c(colors, 1, '#ffe9a8');
  const sparkle = c(colors, 2, '#ffffff');
  const R = sided(f, 'R');
  const L = sided(f, 'L');
  const above = lerpPt(R.brow, R.browOuter, 0.55);
  const S = { x: above.x, y: above.y - E * 0.13 };
  // A comet tail of glitter sweeping from the star down along the cheekbone:
  // dense and fine by the star, scattering and fading toward the cheek.
  const tail = quadPts(S, { x: R.eyeOuter.x + R.out * E * 0.12, y: R.eyeOuter.y }, lerpPt(R.cheekbone, R.cheek, 0.5), 30);
  const rand = rng(0x57a12);
  const palette = [glitter, gold, sparkle];
  for (let i = 0; i < 90; i++) {
    const t = rand() ** 1.6;
    const p = tail[Math.round(t * 30)];
    const spread = E * (0.012 + t * 0.05);
    const at = { x: p.x + (rand() - 0.5) * spread * 2, y: p.y + (rand() - 0.5) * spread * 2 };
    const col = palette[i % 3];
    soft(ctx, col, edge(f, 0.3));
    ctx.fillStyle = col;
    ctx.globalAlpha = (0.95 - t * 0.5) * (0.6 + rand() * 0.4);
    dot(ctx, at, E * (0.014 - t * 0.007) * (0.5 + rand()));
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  hard(ctx);
  softBlob(ctx, S, E * 0.2, E * 0.2, glitter, 0.55, 10);
  // Eight points, the vertical pair long like the star over the stable.
  const rays = [0.22, 0.11, 0.16, 0.11, 0.25, 0.11, 0.16, 0.11].map((k) => k * E);
  const inner = E * 0.062;
  const tipOf = (i: number): Pt => {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    return { x: S.x + Math.cos(a) * rays[i], y: S.y + Math.sin(a) * rays[i] };
  };
  const notch = (i: number, side: 1 | -1): Pt => {
    const a = -Math.PI / 2 + (i * Math.PI) / 4 + (side * Math.PI) / 8;
    return { x: S.x + Math.cos(a) * inner, y: S.y + Math.sin(a) * inner };
  };
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const t = tipOf(i);
    const nn = notch(i, 1);
    if (i === 0) ctx.moveTo(t.x, t.y);
    else ctx.lineTo(t.x, t.y);
    ctx.lineTo(nn.x, nn.y);
  }
  ctx.closePath();
  soft(ctx, gold, edge(f, 1.2));
  ctx.fillStyle = gold;
  ctx.fill();
  hard(ctx);
  ctx.strokeStyle = 'rgba(122,74,8,0.7)';
  ctx.lineWidth = E * 0.005;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Bevelled facets: each ray lit on one flank, shaded on the other.
  ctx.save();
  for (let i = 0; i < 8; i++) {
    const t = tipOf(i);
    for (const side of [-1, 1] as const) {
      const nn = notch(i, side);
      ctx.globalAlpha = side === -1 ? 0.4 : 0.22;
      ctx.fillStyle = side === -1 ? '#fff8dc' : '#6b4205';
      ctx.beginPath();
      ctx.moveTo(S.x, S.y);
      ctx.lineTo(t.x, t.y);
      ctx.lineTo(nn.x, nn.y);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
  softBlob(ctx, S, E * 0.04, E * 0.04, '#ffffff', 0.8, 6);
  ctx.fillStyle = sparkle;
  dot(ctx, S, E * 0.012);
  ctx.fill();
  // Little stars keeping it company.
  const small: [Pt, number][] = [
    [{ x: S.x - R.out * E * 0.16, y: S.y - E * 0.04 }, 0.022],
    [{ x: S.x + R.out * E * 0.11, y: S.y + E * 0.1 }, 0.016],
    [tail[24], 0.018],
    [tail[14], 0.013],
    [{ x: L.eyeOuter.x - E * 0.07, y: L.eyeOuter.y - E * 0.03 }, 0.02],
  ];
  small.forEach(([p, r], i) => glint(ctx, p, E * r, i * 0.3));
}

/* ── Travel (ports of call) ────────────────────────────────────────────
 * Six destination looks, painted in layers: a base fill, a lit heart, a dark
 * rim, fine veins and a catch-light. Fixed colours (a lotus is pink whatever
 * the event's accent is); every slot stays recolourable. None is a full-face
 * mask: eyes, nose and mouth stay clear. */

/** +1 when a polyline's left-of-travel normal points away from `from` at its middle, else −1. */
function awaySign(pts: Pt[], from: Pt): 1 | -1 {
  const i = Math.floor(pts.length / 2);
  const n = polyNormals(pts)[i];
  return n.x * (pts[i].x - from.x) + n.y * (pts[i].y - from.y) >= 0 ? 1 : -1;
}

/** A petal from (0,0) pointing UP, `len` long, half-width `wid`: `round` 0 = pointed, 1 = paddle. */
function petalPath(ctx: PaintContext, len: number, wid: number, round = 0): void {
  const sx = wid * (0.72 + round * 0.5);
  const sy = len * (0.7 + round * 0.3);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-wid, -len * 0.2, -sx, -sy, 0, -len);
  ctx.bezierCurveTo(sx, -sy, wid, -len * 0.2, 0, 0);
  ctx.closePath();
}

interface PetalLook { fill: string; heart: string; heartAlpha: number; rim: string; vein: string }

/** One hand-painted petal: pigment, a lit heart at its base, a dark rim and three fine veins. */
function paintedPetal(ctx: PaintContext, f: FaceFrame, len: number, wid: number, round: number, look: PetalLook): void {
  soft(ctx, look.fill, edge(f, 0.35));
  ctx.fillStyle = look.fill;
  petalPath(ctx, len, wid, round);
  ctx.fill();
  hard(ctx);
  ctx.save();
  petalPath(ctx, len, wid, round);
  ctx.clip();
  softBlob(ctx, { x: 0, y: -len * 0.05 }, wid * 1.5, len * 0.62, look.heart, look.heartAlpha, 6);
  ctx.restore();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = look.rim;
  ctx.lineWidth = len * 0.03;
  petalPath(ctx, len, wid, round);
  ctx.stroke();
  ctx.strokeStyle = look.vein;
  ctx.lineWidth = len * 0.018;
  ctx.beginPath();
  ctx.moveTo(0, -len * 0.12);
  ctx.lineTo(0, -len * 0.82);
  for (const s of [-1, 1]) {
    ctx.moveTo(0, -len * 0.14);
    ctx.quadraticCurveTo(s * wid * 0.5, -len * 0.4, s * wid * 0.3, -len * 0.72);
  }
  ctx.stroke();
}

/** A bead of dew: a faint cast shadow, the drop, a rim and a catch-light. */
function dewDrop(ctx: PaintContext, p: Pt, r: number): void {
  ctx.fillStyle = 'rgba(20,10,30,0.22)';
  dot(ctx, { x: p.x + r * 0.25, y: p.y + r * 0.35 }, r);
  ctx.fill();
  ctx.fillStyle = 'rgba(236,250,255,0.6)';
  dot(ctx, p, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = r * 0.22;
  dot(ctx, p, r);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  dot(ctx, { x: p.x - r * 0.32, y: p.y - r * 0.34 }, r * 0.34);
  ctx.fill();
}

/** A lotus in profile, rooted at `at`, opening UP along `rot`: three fanned rows and a cupped heart. */
function lotusBloom(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, pink: string, gold: string): void {
  const look: PetalLook = { fill: pink, heart: '#fff6f9', heartAlpha: 0.85, rim: 'rgba(150,24,84,0.6)', vein: 'rgba(255,255,255,0.5)' };
  withTransform(ctx, at, rot, () => {
    softBlob(ctx, { x: 0, y: -r * 0.4 }, r * 1.4, r * 1.2, pink, 0.24, 6);
    const rows: [number, number, number, number][] = [[1.42, 0.82, 0.3, 0.3], [0.98, 0.98, 0.33, 0.18], [0.52, 1.1, 0.35, 0.08]];
    for (const [a, len, wid, shade] of rows) {
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.rotate(a * s);
        paintedPetal(ctx, f, r * len, r * wid, 0, look);
        // Back rows sit in the bloom's own shadow.
        ctx.globalAlpha = shade;
        ctx.fillStyle = '#8a1350';
        petalPath(ctx, r * len, r * wid, 0);
        ctx.fill();
        ctx.restore();
      }
    }
    paintedPetal(ctx, f, r * 1.12, r * 0.38, 0, look);
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.rotate(s * 0.3);
      paintedPetal(ctx, f, r * 0.72, r * 0.3, 0.15, look);
      ctx.restore();
    }
    // Gold stamens peeping over the cup.
    ctx.fillStyle = gold;
    for (let i = -2; i <= 2; i++) {
      dot(ctx, { x: i * r * 0.1, y: -r * (0.06 + (2 - Math.abs(i)) * 0.035) }, r * 0.04);
      ctx.fill();
    }
  });
}

/** A lotus bud: three closed petals on a green calyx. */
function lotusBud(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, pink: string, green: string): void {
  const look: PetalLook = { fill: pink, heart: '#fff6f9', heartAlpha: 0.7, rim: 'rgba(150,24,84,0.6)', vein: 'rgba(255,255,255,0.45)' };
  withTransform(ctx, at, rot, () => {
    for (const a of [-0.28, 0.28, 0]) {
      ctx.save();
      ctx.rotate(a);
      paintedPetal(ctx, f, r, r * 0.3, 0, look);
      ctx.restore();
    }
    ctx.fillStyle = green;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.rotate(s * 0.75);
      petalPath(ctx, r * 0.34, r * 0.14, 0);
      ctx.fill();
      ctx.restore();
    }
  });
}

/** A lily pad seen at a slant: a notched disc, a shaded half, radial veins. */
function lotusPad(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, green: string): void {
  withTransform(ctx, at, rot, () => {
    ctx.scale(1, 0.62);
    const disc = (): void => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, -Math.PI / 2 + 0.24, Math.PI * 1.5 - 0.24);
      ctx.closePath();
    };
    soft(ctx, green, edge(f, 0.5));
    ctx.fillStyle = green;
    disc();
    ctx.fill();
    hard(ctx);
    ctx.save();
    disc();
    ctx.clip();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#06301a';
    ctx.fillRect(-r, 0, r * 2, r);
    ctx.restore();
    softBlob(ctx, { x: -r * 0.3, y: -r * 0.38 }, r * 0.5, r * 0.34, '#dcffc8', 0.42, 5);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(224,255,204,0.6)';
    ctx.lineWidth = r * 0.035;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + 0.55 + (i * (Math.PI * 2 - 1.1)) / 7;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(10,60,30,0.6)';
    ctx.lineWidth = r * 0.045;
    disc();
    ctx.stroke();
  });
}

function lotusGarland(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const pink = c(colors, 0, '#f48fb1');
  const green = c(colors, 1, '#3f8f5a');
  const gold = c(colors, 2, '#e2b65a');
  const L = sided(f, 'L');
  const R = sided(f, 'R');
  const rand = rng(0x10705);
  const top = lerpPt(L.temple, L.browOuter, 0.45);
  const bigAt = shift(f, L.cheekbone, 0.01, -0.02);
  const smallAt = shift(f, lerpPt(L.cheek, L.cheekLow, 0.5), 0.08, 0.01);
  const budAt = shift(f, L.eyeOuter, -0.3, 0.04);
  const stem = flowPts([shift(f, top, 0.05, -0.12), top, budAt, bigAt, shift(f, L.cheek, -0.04, 0.11), smallAt, shift(f, smallAt, 0.1, -0.03)], 10);
  const echoAt = shift(f, R.cheekbone, -0.02, -0.1);
  const echoStem = flowPts([shift(f, echoAt, 0.08, -0.2), shift(f, echoAt, 0.1, -0.08), echoAt, shift(f, echoAt, -0.1, 0.07)], 10);

  // Pads first: everything else floats over them.
  const pads: [Pt, number, number][] = [
    [shift(f, bigAt, -0.09, 0.1), 0.085, -0.3],
    [shift(f, top, -0.07, 0.1), 0.06, 0.2],
    [shift(f, smallAt, -0.03, 0.075), 0.055, 0.4],
    [shift(f, budAt, -0.02, 0.1), 0.045, -0.5],
    [shift(f, echoAt, 0.07, 0.07), 0.06, 0.3],
  ];
  for (const [p, r, rot] of pads) lotusPad(ctx, f, p, E * r, rot, green);

  // The stem, with a light edge and a curl at each end.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [line, curlDir] of [[stem, 1], [echoStem, -1]] as const) {
    ctx.strokeStyle = green;
    ctx.lineWidth = E * 0.013;
    polylinePath(ctx, line);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(214,255,196,0.55)';
    ctx.lineWidth = E * 0.004;
    polylinePath(ctx, offsetPts(line, E * 0.003));
    ctx.stroke();
    ctx.strokeStyle = green;
    ctx.lineWidth = E * 0.009;
    const tip = line[line.length - 1];
    polylinePath(ctx, spiralPts({ x: tip.x, y: tip.y - E * 0.03 }, E * 0.03, E * 0.006, Math.PI / 2, 1.2, curlDir, 22));
    ctx.stroke();
  }

  lotusBud(ctx, f, budAt, E * 0.075, -1.05, pink, green);
  lotusBud(ctx, f, shift(f, smallAt, 0.1, -0.03), E * 0.05, 1.2, pink, green);
  lotusBud(ctx, f, shift(f, echoAt, 0.08, -0.2), E * 0.055, 0.5, pink, green);
  lotusBloom(ctx, f, top, E * 0.11, -0.2, pink, gold);
  lotusBloom(ctx, f, smallAt, E * 0.088, 0.5, pink, gold);
  lotusBloom(ctx, f, bigAt, E * 0.16, -0.32, pink, gold);
  lotusBloom(ctx, f, echoAt, E * 0.095, 0.3, pink, gold);

  // Gold leaf drifting along the garland, then dew.
  const LS = arcLengths(stem);
  for (let i = 0; i < 13; i++) {
    const { p } = along(stem, LS, 0.04 + (i / 12) * 0.92);
    const q = { x: p.x - E * (0.05 + rand() * 0.1), y: p.y + (rand() - 0.5) * E * 0.14 };
    goldLeaf(ctx, f, q, E * (0.012 + rand() * 0.012), rand() * Math.PI, gold, rand);
  }
  for (let i = 0; i < 4; i++) {
    const q = { x: echoAt.x + E * (0.04 + rand() * 0.12), y: echoAt.y + (rand() - 0.6) * E * 0.2 };
    goldLeaf(ctx, f, q, E * (0.01 + rand() * 0.01), rand() * Math.PI, gold, rand);
  }
  for (const [base, dx, dy] of [[bigAt, 0.12, -0.02], [bigAt, -0.13, 0.02], [top, 0.1, 0.01], [smallAt, -0.07, -0.05], [echoAt, -0.09, -0.02]] as const) {
    dewDrop(ctx, shift(f, base, dx, dy), E * 0.011);
  }
  hard(ctx);
}

type LanternShape = 'round' | 'oval' | 'drop';

/** One lit silk lantern hanging from (0,0) of the current transform, half-width `s`. */
function silkLantern(ctx: PaintContext, f: FaceFrame, s: number, col: string, shape: LanternShape, gold: string, tassel: boolean): void {
  const top = s * 0.45;
  const rx = shape === 'oval' ? s * 0.72 : s;
  const h = shape === 'round' ? s * 1.75 : s * 2.3;
  const y0 = top + s * 0.22;
  const cy = y0 + h / 2;
  const body = (k = 1): void => {
    if (shape === 'drop') {
      ctx.beginPath();
      ctx.moveTo(-s * 0.3 * k, y0);
      ctx.bezierCurveTo(-s * 1.3 * k, y0 + h * 0.22, -s * 1.0 * k, y0 + h * 0.78, -s * 0.22 * k, y0 + h);
      ctx.lineTo(s * 0.22 * k, y0 + h);
      ctx.bezierCurveTo(s * 1.0 * k, y0 + h * 0.78, s * 1.3 * k, y0 + h * 0.22, s * 0.3 * k, y0);
      ctx.closePath();
    } else {
      ellipseAt(ctx, { x: 0, y: cy }, rx * k, h / 2);
    }
  };
  softBlob(ctx, { x: 0, y: cy }, s * 2.5, s * 2.5, col, 0.5, 8);
  softBlob(ctx, { x: 0, y: cy }, s * 1.5, s * 1.5, '#ffe9a8', 0.3, 5);
  ctx.lineCap = 'round';
  ctx.strokeStyle = gold;
  ctx.lineWidth = s * 0.08;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, top);
  ctx.stroke();
  soft(ctx, col, edge(f, 1.2));
  ctx.fillStyle = col;
  body();
  ctx.fill();
  hard(ctx);
  // The candle inside: a warm core, a shaded foot, then the bamboo ribs.
  ctx.save();
  body();
  ctx.clip();
  softBlob(ctx, { x: 0, y: cy + h * 0.06 }, rx * 0.8, h * 0.42, '#fff3c2', 0.75, 6);
  ctx.globalAlpha = 0.26;
  ctx.fillStyle = '#3a0612';
  ctx.fillRect(-s * 1.4, cy + h * 0.28, s * 2.8, h * 0.3);
  ctx.restore();
  ctx.strokeStyle = 'rgba(70,8,20,0.42)';
  ctx.lineWidth = s * 0.05;
  for (const k of [0.36, 0.7]) {
    body(k);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, y0);
  ctx.lineTo(0, y0 + h);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(60,6,16,0.55)';
  ctx.lineWidth = s * 0.06;
  body();
  ctx.stroke();
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = '#ffffff';
  ellipseAt(ctx, { x: -rx * 0.46, y: cy - h * 0.14 }, rx * 0.11, h * 0.2, 0.16);
  ctx.fill();
  ctx.restore();
  // Brass caps and a silk tassel.
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.rect(-s * 0.34, top, s * 0.68, s * 0.26);
  ctx.fill();
  ctx.beginPath();
  ctx.rect(-s * 0.27, y0 + h - s * 0.05, s * 0.54, s * 0.2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,250,220,0.7)';
  ctx.beginPath();
  ctx.rect(-s * 0.34, top, s * 0.68, s * 0.07);
  ctx.fill();
  if (!tassel) return;
  const b = y0 + h + s * 0.15;
  ctx.strokeStyle = gold;
  ctx.lineWidth = s * 0.07;
  ctx.beginPath();
  ctx.moveTo(0, b);
  ctx.lineTo(0, b + s * 0.3);
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(-s * 0.1, b + s * 0.3);
  ctx.lineTo(s * 0.1, b + s * 0.3);
  ctx.lineTo(s * 0.2, b + s * 0.95);
  ctx.lineTo(-s * 0.2, b + s * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = gold;
  dot(ctx, { x: 0, y: b + s * 0.3 }, s * 0.11);
  ctx.fill();
}

function lanternFestival(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const cols = [c(colors, 0, '#e23a2e'), c(colors, 1, '#ffb347'), c(colors, 2, '#2ec4c6')];
  const gold = '#f0cf7a';
  const L = sided(f, 'L');
  const R = sided(f, 'R');
  const browTop = Math.min(L.brow.y, R.brow.y);
  const low = browTop - E * 0.24;
  const pinY = low - E * 0.07;
  const pins: Pt[] = [
    lerpPt(L.temple, L.browOuter, 0.3),
    { x: lerpPt(L.browOuter, f.browMid, 0.42).x, y: pinY },
    { x: f.browMid.x, y: pinY - E * 0.02 },
    { x: lerpPt(R.browOuter, f.browMid, 0.42).x, y: pinY },
    lerpPt(R.temple, R.browOuter, 0.3),
  ];
  const swags = pins.slice(0, -1).map((a, i) => {
    const b = pins[i + 1];
    const end = i === 0 || i === pins.length - 2;
    const dip = end ? (a.y + b.y) / 2 + E * 0.03 : low;
    return { a, b, ctrl: { x: (a.x + b.x) / 2, y: 2 * dip - (a.y + b.y) / 2 }, end };
  });
  // The strand runs on down the right temple to the cheekbone.
  const drop = flowPts([pins[4], shift(f, R.browOuter, 0.25, 0.02), shift(f, R.eyeOuter, 0.34, 0.06), shift(f, R.eyeOuter, 0.28, 0.24), shift(f, R.cheekbone, -0.03, 0.02)], 12);
  const wire = swags.flatMap((sw, i) => quadPts(sw.a, sw.ctrl, sw.b, 18).slice(i === 0 ? 0 : 1));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const line of [wire, drop]) {
    ctx.strokeStyle = '#5a3418';
    ctx.lineWidth = E * 0.011;
    polylinePath(ctx, line);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,226,160,0.65)';
    ctx.lineWidth = E * 0.0035;
    polylinePath(ctx, offsetPts(line, -E * 0.002));
    ctx.stroke();
  }
  ctx.fillStyle = gold;
  for (const p of pins) {
    dot(ctx, p, E * 0.011);
    ctx.fill();
  }
  const rand = rng(0x1a47e2);
  const shapes: LanternShape[] = ['drop', 'round', 'oval'];
  let n = 0;
  swags.forEach((sw) => {
    const stops: [number, number][] = sw.end ? [[0.42, 0.045], [0.78, 0.04]] : [[0.2, 0.041], [0.52, 0.051], [0.83, 0.043]];
    for (const [t, s] of stops) {
      const p = quadPt(sw.a, sw.ctrl, sw.b, t);
      const i = n++;
      withTransform(ctx, p, (rand() - 0.5) * 0.22, () => silkLantern(ctx, f, E * s, cols[i % 3], shapes[(i * 2) % 3], gold, true));
    }
  });
  // Three lanterns threaded on the temple strand, like beads.
  const DL = arcLengths(drop);
  [0.2, 0.5, 0.8].forEach((t, j) => {
    const { p, i } = along(drop, DL, t);
    const rot = angleOf(drop[i - 1], drop[i]) - Math.PI / 2;
    const s = E * (0.056 - j * 0.004);
    withTransform(ctx, p, rot, () => {
      ctx.translate(0, -s * 1.6);
      silkLantern(ctx, f, s, cols[(j + 1) % 3], shapes[j % 3], gold, false);
    });
  });
  // The strand's own tassel, and embers drifting up from the lights.
  const tip = drop[drop.length - 1];
  ctx.fillStyle = cols[0];
  taperPath(ctx, { x: tip.x, y: tip.y + E * 0.07 }, tip, E * 0.04, 0);
  ctx.fill();
  ctx.fillStyle = gold;
  dot(ctx, tip, E * 0.011);
  ctx.fill();
  ctx.fillStyle = '#fff1c4';
  for (let i = 0; i < 9; i++) {
    const { p } = along(wire, arcLengths(wire), 0.08 + rand() * 0.84);
    glint(ctx, { x: p.x + (rand() - 0.5) * E * 0.1, y: p.y - E * (0.03 + rand() * 0.07) }, E * (0.008 + rand() * 0.008), rand());
  }
  hard(ctx);
}

/** A moth orchid face-on: three sepals, two broad petals, a deep lip and a gold throat. */
function orchid(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, petal: string, lip: string, pale: boolean): void {
  const look: PetalLook = pale
    ? { fill: petal, heart: lip, heartAlpha: 0.34, rim: 'rgba(110,60,150,0.5)', vein: 'rgba(140,80,180,0.32)' }
    : { fill: petal, heart: '#ffffff', heartAlpha: 0.5, rim: 'rgba(60,10,90,0.6)', vein: 'rgba(255,255,255,0.42)' };
  withTransform(ctx, at, rot, () => {
    softBlob(ctx, { x: 0, y: 0 }, r * 1.25, r * 1.25, petal, pale ? 0.1 : 0.2, 5);
    for (const a of [0, 2.15, -2.15]) {
      ctx.save();
      ctx.rotate(a);
      paintedPetal(ctx, f, r, r * 0.3, 0.3, look);
      ctx.restore();
    }
    for (const a of [-1.2, 1.2]) {
      ctx.save();
      ctx.rotate(a);
      paintedPetal(ctx, f, r * 0.96, r * 0.54, 1, look);
      ctx.restore();
    }
    // The lip points down: two side lobes, a long middle lobe, then the throat.
    ctx.save();
    ctx.rotate(Math.PI);
    soft(ctx, lip, edge(f, 0.3));
    ctx.fillStyle = lip;
    for (const [a, len, wid] of [[-0.95, 0.3, 0.15], [0.95, 0.3, 0.15], [0, 0.52, 0.2]] as const) {
      ctx.save();
      ctx.rotate(a);
      petalPath(ctx, r * len, r * wid, 0.7);
      ctx.fill();
      if (!pale) {
        ctx.globalAlpha = 0.38;
        ctx.fillStyle = '#35004d';
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = lip;
    }
    hard(ctx);
    ctx.fillStyle = '#ffd54a';
    ellipseAt(ctx, { x: 0, y: -r * 0.16 }, r * 0.07, r * 0.11);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,20,60,0.85)';
    for (const [dx, dy] of [[-0.03, -0.14], [0.03, -0.19], [0, -0.24], [-0.04, -0.3], [0.04, -0.33]]) {
      dot(ctx, { x: dx * r, y: dy * r }, r * 0.014);
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(40,10,60,0.3)';
    dot(ctx, { x: r * 0.015, y: r * 0.03 }, r * 0.1);
    ctx.fill();
    ctx.fillStyle = '#fffaf0';
    dot(ctx, { x: 0, y: 0 }, r * 0.085);
    ctx.fill();
  });
}

function orchidVine(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const purple = c(colors, 0, '#9b4fd1');
  const white = c(colors, 1, '#fbf4ff');
  const green = c(colors, 2, '#3d8b5f');
  const L = sided(f, 'L');
  const R = sided(f, 'R');
  const bigAt = shift(f, R.eyeOuter, 0.3, -0.13);
  const whiteAt = shift(f, R.cheekbone, -0.01, -0.04);
  const smallAt = shift(f, R.cheek, 0.02, 0.07);
  const vine = flowPts([shift(f, R.browOuter, -0.04, -0.21), shift(f, R.browOuter, 0.12, -0.13), bigAt, shift(f, R.eyeOuter, 0.36, 0.1), whiteAt, shift(f, R.cheek, 0.1, 0.09), smallAt, shift(f, R.cheek, -0.1, 0.1)], 10);
  const curl = curlFrom(vine, E * 0.04, shift(f, R.cheek, -0.1, -0.1), 0.85);
  const echoAt = shift(f, L.cheekbone, 0.03, -0.1);
  const echo = flowPts([shift(f, echoAt, -0.1, -0.2), shift(f, echoAt, -0.12, -0.08), echoAt, shift(f, echoAt, 0.09, 0.09)], 10);
  const echoCurl = curlFrom(echo, E * 0.032, shift(f, echoAt, 0.2, 0), 0.8);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Leaves first, then the vine over their stalks.
  const leaves: [Pt, number, number][] = [
    [shift(f, R.eyeOuter, 0.36, 0.1), 0.16, 0.9],
    [shift(f, R.cheek, 0.1, 0.09), 0.13, 1.9],
    [shift(f, R.browOuter, 0.12, -0.13), 0.1, -0.9],
    [shift(f, echoAt, -0.12, -0.08), 0.1, 2.4],
  ];
  for (const [p, len, ang] of leaves) {
    const tip = { x: p.x + Math.cos(ang) * E * len, y: p.y + Math.sin(ang) * E * len };
    soft(ctx, green, edge(f, 0.4));
    ctx.fillStyle = green;
    taperPath(ctx, p, tip, E * len * 0.34, 0.22);
    ctx.fill();
    hard(ctx);
    ctx.strokeStyle = 'rgba(214,255,206,0.6)';
    ctx.lineWidth = E * 0.004;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(lerpPt(p, tip, 0.85).x, lerpPt(p, tip, 0.85).y);
    ctx.stroke();
  }
  for (const line of [[...vine, ...curl.pts], [...echo, ...echoCurl.pts]]) {
    ctx.strokeStyle = green;
    ctx.lineWidth = E * 0.012;
    polylinePath(ctx, line);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(214,255,206,0.5)';
    ctx.lineWidth = E * 0.0035;
    polylinePath(ctx, offsetPts(line, E * 0.003));
    ctx.stroke();
  }
  // Fine tendrils spiralling off the vine.
  ctx.strokeStyle = green;
  ctx.lineWidth = E * 0.006;
  const VL = arcLengths(vine);
  for (const [t, dir] of [[0.3, 1], [0.6, -1], [0.82, 1]] as const) {
    const { p } = along(vine, VL, t);
    polylinePath(ctx, spiralPts({ x: p.x + E * 0.03, y: p.y + dir * E * 0.02 }, E * 0.035, E * 0.004, Math.PI, 1.3, dir, 22));
    ctx.stroke();
  }
  // Buds at the growing tip, smallest last.
  const budLook: PetalLook = { fill: purple, heart: '#ffffff', heartAlpha: 0.45, rim: 'rgba(60,10,90,0.6)', vein: 'rgba(255,255,255,0.35)' };
  for (const [t, r, rot] of [[0, 0.04, -0.9], [0.07, 0.05, -0.2], [0.14, 0.06, 0.5]] as const) {
    const { p } = along(vine, VL, t);
    withTransform(ctx, p, rot, () => {
      paintedPetal(ctx, f, E * r, E * r * 0.42, 0.8, budLook);
      ctx.fillStyle = green;
      dot(ctx, { x: 0, y: 0 }, E * r * 0.2);
      ctx.fill();
    });
  }
  orchid(ctx, f, smallAt, E * 0.078, 0.5, purple, purple, false);
  orchid(ctx, f, whiteAt, E * 0.105, 0.25, white, purple, true);
  orchid(ctx, f, bigAt, E * 0.125, -0.2, purple, purple, false);
  orchid(ctx, f, echoAt, E * 0.07, -0.3, white, purple, true);
  const rand = rng(0x0c41d);
  const dewAt: Pt[] = [
    shift(f, bigAt, -0.07, 0.15), shift(f, bigAt, 0.1, 0.13), shift(f, whiteAt, 0.12, 0.05), shift(f, whiteAt, -0.12, 0.08),
    shift(f, smallAt, 0.08, -0.07), shift(f, smallAt, -0.02, 0.1), shift(f, R.browOuter, 0.02, -0.12), shift(f, echoAt, 0.08, -0.03), shift(f, echoAt, -0.06, 0.1),
  ];
  for (const p of dewAt) dewDrop(ctx, p, E * (0.008 + rand() * 0.007));
  hard(ctx);
}

/** A flaming pearl: a glow, three licks of flame, the pearl and its catch-light. */
function flamePearl(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, lean: number, pearl: string, red: string): void {
  softBlob(ctx, at, r * 2.6, r * 2.6, '#ffb347', 0.5, 7);
  for (const [a, len, col] of [[-1.9 + lean, 2.6, red], [-1.3 + lean, 3.1, red], [-0.8 + lean, 2.2, red], [-1.45 + lean, 2.0, '#ffb347']] as const) {
    const tip = { x: at.x + Math.cos(a) * r * len, y: at.y + Math.sin(a) * r * len };
    soft(ctx, col, edge(f, 0.5));
    ctx.fillStyle = col;
    taperPath(ctx, at, tip, r * 1.3, 0.28);
    ctx.fill();
  }
  soft(ctx, pearl, edge(f, 0.6));
  ctx.fillStyle = pearl;
  dot(ctx, at, r);
  ctx.fill();
  hard(ctx);
  ctx.strokeStyle = 'rgba(150,90,10,0.55)';
  ctx.lineWidth = r * 0.12;
  polylinePath(ctx, spiralPts(at, r * 0.7, r * 0.1, 0.4, 1.1, 1, 18));
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  dot(ctx, { x: at.x - r * 0.34, y: at.y - r * 0.36 }, r * 0.26);
  ctx.fill();
}

function goldenDragon(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const gold = c(colors, 0, '#e3a72f');
  const red = c(colors, 1, '#d6282f');
  const pearl = c(colors, 2, '#fff3c4');
  const ink = 'rgba(104,52,4,0.8)';
  const L = sided(f, 'L');
  const eye = eyeCentre(f, 'L');
  // Tail under the eye, round the outer corner, over the brow; the head looks to the forehead's centre.
  const spine = flowPts([
    shift(f, L.eyeInner, -0.12, 0.21), shift(f, L.eyeBot, -0.08, 0.23), shift(f, L.eyeOuter, -0.2, 0.2),
    shift(f, L.eyeOuter, -0.36, 0.02), shift(f, L.browOuter, -0.2, -0.11), shift(f, L.browOuter, 0.0, -0.25),
    shift(f, L.brow, -0.02, -0.21), shift(f, L.brow, 0.14, -0.19),
  ], 14);
  const SL = arcLengths(spine);
  const total = SL[SL.length - 1] || 1;
  const N = polyNormals(spine);
  const out = awaySign(spine, eye);
  const widthAt = (t: number): number => E * (0.014 + 0.086 * Math.min(1, t / 0.55) ** 0.8) * (t > 0.9 ? 1 - (t - 0.9) * 1.5 : 1);
  const body = (): void => ribbonPath(ctx, spine, (t) => widthAt(t));
  const station = (t: number): { p: Pt; n: Pt; h: number; hw: number } => {
    const { p, i } = along(spine, SL, t);
    return { p, n: { x: N[i].x * out, y: N[i].y * out }, h: angleOf(spine[i - 1], spine[i]), hw: widthAt(t) / 2 };
  };

  // A warm haze under the whole beast.
  ctx.save();
  ctx.globalAlpha = 0.3;
  soft(ctx, gold, edge(f, 3));
  ctx.fillStyle = gold;
  body();
  ctx.fill();
  ctx.restore();
  hard(ctx);

  // Dorsal fins, raked back toward the tail.
  soft(ctx, red, edge(f, 0.3));
  ctx.fillStyle = red;
  for (let t = 0.08; t < 0.9; t += (E * 0.042) / total) {
    const { p, n, h, hw } = station(t);
    const k = Math.min(1, t / 0.3);
    const base = { x: p.x + n.x * hw * 0.7, y: p.y + n.y * hw * 0.7 };
    const fwd = { x: Math.cos(h), y: Math.sin(h) };
    ctx.beginPath();
    ctx.moveTo(base.x + fwd.x * E * 0.02, base.y + fwd.y * E * 0.02);
    ctx.lineTo(base.x + n.x * (hw * 0.3 + E * 0.036 * k) - fwd.x * E * 0.018, base.y + n.y * (hw * 0.3 + E * 0.036 * k) - fwd.y * E * 0.018);
    ctx.lineTo(base.x - fwd.x * E * 0.016, base.y - fwd.y * E * 0.016);
    ctx.closePath();
    ctx.fill();
  }
  // The tail's flame tuft.
  const tail = station(0.001);
  for (const a of [-0.5, 0, 0.5]) {
    const ang = tail.h + Math.PI + a;
    taperPath(ctx, tail.p, { x: tail.p.x + Math.cos(ang) * E * 0.07, y: tail.p.y + Math.sin(ang) * E * 0.07 }, E * 0.03, 0.3 * (a || 0.4));
    ctx.fill();
  }
  hard(ctx);

  // Two legs on the inside of the curl, each with three claws.
  for (const t of [0.34, 0.7]) {
    const { p, n, h, hw } = station(t);
    const knee = { x: p.x - n.x * (hw + E * 0.03) + Math.cos(h) * E * 0.02, y: p.y - n.y * (hw + E * 0.03) + Math.sin(h) * E * 0.02 };
    const foot = { x: knee.x - n.x * E * 0.012 + Math.cos(h) * E * 0.035, y: knee.y - n.y * E * 0.012 + Math.sin(h) * E * 0.035 };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = E * 0.03;
    polylinePath(ctx, [p, knee, foot]);
    ctx.stroke();
    ctx.strokeStyle = gold;
    ctx.lineWidth = E * 0.022;
    polylinePath(ctx, [p, knee, foot]);
    ctx.stroke();
    ctx.fillStyle = pearl;
    for (const a of [-0.6, 0, 0.6]) {
      const ang = h + a - out * 0.5;
      taperPath(ctx, foot, { x: foot.x + Math.cos(ang) * E * 0.03, y: foot.y + Math.sin(ang) * E * 0.03 }, E * 0.012, 0.3);
      ctx.fill();
    }
  }

  // The body: gold, a pale belly, a shaded back, then the scales.
  soft(ctx, gold, edge(f, 0.4));
  ctx.fillStyle = gold;
  body();
  ctx.fill();
  hard(ctx);
  ctx.save();
  body();
  ctx.clip();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = '#fff0b8';
  ribbonPath(ctx, offsetPts(spine, (t) => -out * widthAt(t) * 0.36), (t) => widthAt(t) * 0.3);
  ctx.fill();
  ctx.globalAlpha = 0.32;
  ctx.fillStyle = '#7a3a00';
  ribbonPath(ctx, offsetPts(spine, (t) => out * widthAt(t) * 0.4), (t) => widthAt(t) * 0.24);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineCap = 'round';
  let row = 0;
  for (let t = 0.05; t < 0.95; t += (E * 0.026) / total) {
    const { p, h, hw } = station(t);
    const lanes = hw < E * 0.014 ? [0] : row % 2 === 0 ? [-0.62, 0, 0.62] : [-0.31, 0.31];
    const rr = Math.max(hw * 0.36, E * 0.006);
    withTransform(ctx, p, h, () => {
      ctx.strokeStyle = ink;
      ctx.lineWidth = E * 0.0055;
      for (const k of lanes) {
        ctx.beginPath();
        ctx.arc(0, k * hw, rr, Math.PI / 2, Math.PI * 1.5);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,246,205,0.7)';
      for (const k of lanes) {
        dot(ctx, { x: -rr * 0.35, y: k * hw - rr * 0.25 }, rr * 0.2);
        ctx.fill();
      }
    });
    row++;
  }
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = E * 0.006;
  ctx.lineJoin = 'round';
  body();
  ctx.stroke();

  // The head.
  const n = spine.length;
  const headAt = spine[n - 1];
  const u = E * 0.085;
  withTransform(ctx, headAt, angleOf(spine[n - 5], headAt), () => {
    ctx.translate(-u * 0.2, 0);
    const q = (x: number, y: number): Pt => ({ x: x * u, y: y * u });
    // Mane and beard behind the skull.
    soft(ctx, red, edge(f, 0.3));
    ctx.fillStyle = red;
    for (const [fx, fy, tx, ty] of [[-0.3, -0.5, -1.9, -1.15], [-0.5, -0.1, -2.1, -0.35], [-0.5, 0.3, -1.8, 0.55], [0.1, 0.5, -0.5, 1.25], [0.5, 0.45, 0.35, 1.1]]) {
      taperPath(ctx, q(fx, fy), q(tx, ty), u * 0.55, 0.22);
      ctx.fill();
    }
    hard(ctx);
    // Antlers.
    ctx.fillStyle = pearl;
    for (const [fx, fy, tx, ty, w] of [[-0.2, -0.6, -1.3, -1.65, 0.24], [-0.75, -1.15, -0.55, -1.75, 0.14], [0.1, -0.65, -0.35, -1.6, 0.2]]) {
      taperPath(ctx, q(fx, fy), q(tx, ty), u * w, -0.14);
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = u * 0.035;
      ctx.stroke();
    }
    // Open mouth, lower jaw, skull.
    ctx.fillStyle = '#8f0f1c';
    ctx.beginPath();
    ctx.moveTo(q(0.35, 0.25).x, q(0.35, 0.25).y);
    ctx.lineTo(q(1.7, 0.0).x, q(1.7, 0.0).y);
    ctx.lineTo(q(1.45, 0.5).x, q(1.45, 0.5).y);
    ctx.closePath();
    ctx.fill();
    const jaw = (): void => {
      ctx.beginPath();
      ctx.moveTo(q(0.3, 0.3).x, q(0.3, 0.3).y);
      ctx.bezierCurveTo(q(0.8, 0.42).x, q(0.8, 0.42).y, q(1.2, 0.5).x, q(1.2, 0.5).y, q(1.5, 0.4).x, q(1.5, 0.4).y);
      ctx.bezierCurveTo(q(1.35, 0.68).x, q(1.35, 0.68).y, q(0.6, 0.8).x, q(0.6, 0.8).y, q(-0.3, 0.62).x, q(-0.3, 0.62).y);
      ctx.closePath();
    };
    const skull = (): void => {
      ctx.beginPath();
      ctx.moveTo(q(-0.85, -0.5).x, q(-0.85, -0.5).y);
      ctx.bezierCurveTo(q(-0.3, -0.9).x, q(-0.3, -0.9).y, q(0.3, -0.85).x, q(0.3, -0.85).y, q(0.6, -0.52).x, q(0.6, -0.52).y);
      ctx.bezierCurveTo(q(0.95, -0.42).x, q(0.95, -0.42).y, q(1.25, -0.55).x, q(1.25, -0.55).y, q(1.55, -0.45).x, q(1.55, -0.45).y);
      ctx.bezierCurveTo(q(1.85, -0.4).x, q(1.85, -0.4).y, q(1.9, -0.05).x, q(1.9, -0.05).y, q(1.65, 0.03).x, q(1.65, 0.03).y);
      ctx.bezierCurveTo(q(1.2, 0.08).x, q(1.2, 0.08).y, q(0.8, 0.1).x, q(0.8, 0.1).y, q(0.4, 0.3).x, q(0.4, 0.3).y);
      ctx.bezierCurveTo(q(0.1, 0.55).x, q(0.1, 0.55).y, q(-0.5, 0.65).x, q(-0.5, 0.65).y, q(-0.9, 0.45).x, q(-0.9, 0.45).y);
      ctx.closePath();
    };
    for (const shape of [jaw, skull]) {
      soft(ctx, gold, edge(f, 0.3));
      ctx.fillStyle = gold;
      shape();
      ctx.fill();
      hard(ctx);
      ctx.strokeStyle = ink;
      ctx.lineWidth = u * 0.06;
      shape();
      ctx.stroke();
    }
    ctx.save();
    skull();
    ctx.clip();
    softBlob(ctx, q(0.2, -0.6), u * 0.8, u * 0.3, '#fff0b8', 0.6, 5);
    softBlob(ctx, q(-0.3, 0.4), u * 0.8, u * 0.35, '#7a3a00', 0.35, 5);
    ctx.restore();
    // Teeth, nostril, the eye under a red brow.
    ctx.fillStyle = '#ffffff';
    for (const x of [0.75, 1.05, 1.35]) {
      ctx.beginPath();
      ctx.moveTo(q(x - 0.08, 0.08).x, q(x - 0.08, 0.08).y);
      ctx.lineTo(q(x + 0.08, 0.06).x, q(x + 0.08, 0.06).y);
      ctx.lineTo(q(x + 0.02, 0.26).x, q(x + 0.02, 0.26).y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(70,30,0,0.85)';
    ellipseAt(ctx, q(1.62, -0.22), u * 0.07, u * 0.045, -0.4);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ellipseAt(ctx, q(0.42, -0.36), u * 0.2, u * 0.15, 0.2);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = u * 0.04;
    ctx.stroke();
    ctx.fillStyle = '#1a0d00';
    dot(ctx, q(0.47, -0.35), u * 0.09);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    dot(ctx, q(0.44, -0.39), u * 0.03);
    ctx.fill();
    ctx.fillStyle = red;
    taperPath(ctx, q(0.85, -0.52), q(-0.25, -0.9), u * 0.26, -0.2);
    ctx.fill();
    // Whiskers: one swept up and forward, one trailing down.
    ctx.lineCap = 'round';
    for (const [cx, cy, ex, ey] of [[2.6, 0.2, 2.9, -1.0], [2.3, 0.35, 2.2, 1.05]]) {
      for (const [col, w] of [[ink, 0.13], [gold, 0.08]] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = u * w;
        ctx.beginPath();
        ctx.moveTo(q(1.6, -0.12).x, q(1.6, -0.12).y);
        ctx.quadraticCurveTo(q(cx, cy).x, q(cx, cy).y, q(ex, ey).x, q(ex, ey).y);
        ctx.stroke();
      }
    }
  });

  // The pearl it chases, two smaller ones, and gold dust in its wake.
  const headDir = angleOf(spine[n - 5], headAt);
  const pearlAt = { x: headAt.x + Math.cos(headDir) * u * 2.9 + Math.sin(headDir) * u * 0.9, y: headAt.y + Math.sin(headDir) * u * 2.9 - Math.cos(headDir) * u * 0.9 };
  flamePearl(ctx, f, pearlAt, E * 0.03, 0, pearl, red);
  flamePearl(ctx, f, shift(f, L.cheekbone, 0.04, 0.09), E * 0.016, -0.3, pearl, red);
  flamePearl(ctx, f, shift(f, L.temple, 0.08, -0.02), E * 0.014, 0.2, pearl, red);
  const rand = rng(0xd7a60);
  ctx.fillStyle = '#ffe9a8';
  for (let i = 0; i < 12; i++) {
    const { p, n: nn } = station(0.05 + rand() * 0.85);
    const d = E * (0.07 + rand() * 0.06);
    glint(ctx, { x: p.x + nn.x * d, y: p.y + nn.y * d }, E * (0.007 + rand() * 0.008), rand());
  }
  hard(ctx);
}

type Roof = 'flat' | 'step' | 'spire' | 'slant' | 'mast';
/** [width, height, roof] of each tower, inner cheek to outer; heights in eye-spans. */
const HARBOUR_SKYLINE: [number, number, Roof][] = [
  [0.05, 0.022, 'flat'], [0.07, 0.05, 'flat'], [0.05, 0.038, 'step'], [0.08, 0.08, 'mast'], [0.06, 0.05, 'flat'],
  [0.09, 0.108, 'slant'], [0.05, 0.066, 'flat'], [0.1, 0.118, 'spire'], [0.07, 0.058, 'step'], [0.08, 0.086, 'mast'],
  [0.06, 0.04, 'flat'], [0.07, 0.06, 'slant'], [0.06, 0.024, 'flat'],
];

/** A tube of neon along a polyline: a wide haze, the coloured glass, a white-hot core. */
function neonLine(ctx: PaintContext, f: FaceFrame, pts: Pt[], col: string, w: number): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.strokeStyle = col;
  ctx.lineWidth = w * 3.2;
  polylinePath(ctx, pts);
  ctx.stroke();
  ctx.restore();
  soft(ctx, col, edge(f, 1.6));
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  polylinePath(ctx, pts);
  ctx.stroke();
  hard(ctx);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = w * 0.34;
  polylinePath(ctx, pts);
  ctx.stroke();
}

function harbourNeon(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const magenta = c(colors, 0, '#ff2bd6');
  const cyan = c(colors, 1, '#18e8ff');
  const lights = c(colors, 2, '#ffd166');
  const sum = HARBOUR_SKYLINE.reduce((a, [w]) => a + w, 0);
  for (const s of SIDES) {
    const k = sided(f, s);
    const col = s === 'L' ? magenta : cyan;
    const other = s === 'L' ? cyan : magenta;
    const rand = rng(s === 'L' ? 0x4a7b01 : 0x4a7b02);
    const a = { x: k.eyeInner.x + k.out * E * 0.01, y: k.eyeBot.y + E * 0.205 };
    const b = { x: k.eyeOuter.x + k.out * E * 0.2, y: k.eyeBot.y + E * 0.14 };
    const ctrl = { x: (a.x + b.x) / 2, y: a.y + E * 0.03 };
    const at = (u: number, h: number): Pt => {
      const q = quadPt(a, ctrl, b, u);
      return { x: q.x, y: q.y - h * E };
    };
    // City glow behind the skyline.
    softBlob(ctx, at(0.55, 0.03), E * 0.3, E * 0.1, col, 0.3, 8);
    softBlob(ctx, at(0.55, -0.1), E * 0.26, E * 0.1, other, 0.14, 6);

    // Walk the towers once: the outline, their windows, masts and reflections.
    const line: Pt[] = [at(-0.04, 0), at(0, 0)];
    const masts: [Pt, Pt][] = [];
    const towers: { u0: number; u1: number; h: number }[] = [];
    let u = 0;
    for (const [w, h, roof] of HARBOUR_SKYLINE) {
      const u0 = u;
      const u1 = u + w / sum;
      const um = (u0 + u1) / 2;
      const d = (u1 - u0) * 0.25;
      if (roof === 'step') line.push(at(u0, h * 0.78), at(u0 + d, h * 0.78), at(u0 + d, h), at(u1 - d, h), at(u1 - d, h * 0.78), at(u1, h * 0.78));
      else if (roof === 'spire') line.push(at(u0, h * 0.86), at(u0 + d, h), at(um, h + 0.03), at(u1 - d, h), at(u1, h * 0.86));
      else if (roof === 'slant') line.push(at(u0, h), at(u1, h * 0.72));
      else line.push(at(u0, h), at(u1, h));
      if (roof === 'mast') masts.push([at(um, h), at(um, h + 0.035)]);
      if (roof === 'spire') masts.push([at(um, h + 0.03), at(um, h + 0.045)]);
      towers.push({ u0, u1, h });
      u = u1;
    }
    line.push(at(1, 0), at(1.05, 0));

    // Lit windows, drawn under the tubes.
    soft(ctx, lights, edge(f, 0.5));
    ctx.fillStyle = lights;
    const ww = E * 0.0065;
    for (const t of towers) {
      const colsN = Math.max(1, Math.round(((t.u1 - t.u0) * Math.hypot(b.x - a.x, b.y - a.y)) / (E * 0.02)) - 1);
      const rowsN = Math.floor((t.h * 0.72) / 0.017);
      for (let r = 0; r < rowsN; r++) {
        for (let i = 0; i < colsN; i++) {
          if (rand() > 0.55) continue;
          const p = at(t.u0 + ((i + 1) / (colsN + 1)) * (t.u1 - t.u0), 0.012 + r * 0.017);
          ctx.beginPath();
          ctx.rect(p.x - ww / 2, p.y - ww * 0.7, ww, ww * 1.4);
          ctx.fill();
        }
      }
    }
    hard(ctx);

    neonLine(ctx, f, quadPts(at(-0.06, -0.012), { x: ctrl.x, y: ctrl.y + E * 0.012 }, at(1.07, -0.012), 20), other, E * 0.006);
    neonLine(ctx, f, line, col, E * 0.0095);
    for (const [p0, p1] of masts) {
      neonLine(ctx, f, [p0, p1], col, E * 0.006);
      softBlob(ctx, p1, E * 0.02, E * 0.02, lights, 0.7, 5);
      ctx.fillStyle = '#ffffff';
      dot(ctx, p1, E * 0.005);
      ctx.fill();
    }

    // Reflections: broken dashes on the water, fading down the cheek.
    ctx.lineCap = 'round';
    towers.forEach((t, i) => {
      const rows = 1 + Math.round(t.h / 0.024);
      const tint = i % 4 === 3 ? lights : i % 5 === 2 ? other : col;
      const half = ((t.u1 - t.u0) * Math.hypot(b.x - a.x, b.y - a.y)) / 2;
      for (let r = 0; r < rows; r++) {
        const p = at((t.u0 + t.u1) / 2, -(0.034 + r * 0.023));
        const len = half * (0.85 - r * 0.1) * (0.6 + rand() * 0.5);
        const dx = (rand() - 0.5) * half * 0.4;
        ctx.save();
        ctx.globalAlpha = Math.max(0.12, 0.78 - r * 0.12);
        soft(ctx, tint, edge(f, 0.8));
        ctx.strokeStyle = tint;
        ctx.lineWidth = E * 0.0075;
        ctx.beginPath();
        ctx.moveTo(p.x + dx - len, p.y);
        ctx.lineTo(p.x + dx + len, p.y);
        ctx.stroke();
        ctx.restore();
      }
    });
    hard(ctx);

    // Harbour lights out of focus, low on the cheek.
    for (let i = 0; i < 7; i++) {
      const p = at(0.08 + rand() * 0.86, -(0.2 + rand() * 0.1));
      const tint = [col, other, lights][i % 3];
      const r = E * (0.014 + rand() * 0.014);
      softBlob(ctx, p, r * 1.8, r * 1.8, tint, 0.55, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      dot(ctx, p, r * 0.22);
      ctx.fill();
    }
  }
  hard(ctx);
}

/** A kranok, the flame leaf of Thai ornament: base at (0,0), tip UP at about (0.2h, −h). `flip` mirrors it. */
function kranokPath(ctx: PaintContext, h: number, flip: 1 | -1): void {
  const q = (x: number, y: number): [number, number] => [x * h * flip, y * h];
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(...q(-0.36, -0.04), ...q(-0.5, -0.42), ...q(-0.2, -0.66));
  ctx.bezierCurveTo(...q(-0.06, -0.78), ...q(0.02, -0.9), ...q(0.2, -1.0));
  ctx.bezierCurveTo(...q(0.12, -0.86), ...q(0.2, -0.74), ...q(0.26, -0.6));
  ctx.bezierCurveTo(...q(0.3, -0.52), ...q(0.42, -0.56), ...q(0.5, -0.7));
  ctx.bezierCurveTo(...q(0.48, -0.5), ...q(0.4, -0.36), ...q(0.28, -0.3));
  ctx.bezierCurveTo(...q(0.36, -0.16), ...q(0.22, -0.02), 0, 0);
  ctx.closePath();
}

const GILT_INK = 'rgba(104,58,6,0.82)';

/** One gilded kranok: leaf, a lit shoulder and shaded heel, an ink outline, the inner scroll and a highlight. */
function kranok(ctx: PaintContext, f: FaceFrame, at: Pt, h: number, rot: number, flip: 1 | -1, gold: string): void {
  withTransform(ctx, at, rot, () => {
    const q = (x: number, y: number): [number, number] => [x * h * flip, y * h];
    soft(ctx, gold, edge(f, 0.5));
    ctx.fillStyle = gold;
    kranokPath(ctx, h, flip);
    ctx.fill();
    hard(ctx);
    ctx.save();
    kranokPath(ctx, h, flip);
    ctx.clip();
    softBlob(ctx, { x: -0.22 * h * flip, y: -0.5 * h }, h * 0.2, h * 0.3, '#fff3c0', 0.65, 5);
    softBlob(ctx, { x: 0.22 * h * flip, y: -0.18 * h }, h * 0.25, h * 0.25, '#7a4a08', 0.38, 5);
    ctx.restore();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = GILT_INK;
    ctx.lineWidth = h * 0.028;
    kranokPath(ctx, h, flip);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(...q(-0.04, -0.1));
    ctx.bezierCurveTo(...q(-0.3, -0.2), ...q(-0.3, -0.5), ...q(-0.08, -0.66));
    ctx.quadraticCurveTo(...q(0.02, -0.74), ...q(0.1, -0.86));
    ctx.stroke();
    polylinePath(ctx, spiralPts({ x: 0.07 * h * flip, y: -0.32 * h }, h * 0.13, h * 0.02, Math.PI / 2, 1.15, flip === 1 ? 1 : -1, 20));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,248,214,0.9)';
    ctx.lineWidth = h * 0.02;
    ctx.beginPath();
    ctx.moveTo(...q(-0.3, -0.28));
    ctx.quadraticCurveTo(...q(-0.35, -0.48), ...q(-0.17, -0.63));
    ctx.stroke();
  });
}

/** A gilt scroll line: ink underneath, gold, then a hairline of light. */
function giltLine(ctx: PaintContext, pts: Pt[], w: number, gold: string): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [col, k] of [[GILT_INK, 1.7], [gold, 1], ['rgba(255,248,214,0.85)', 0.28]] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w * k;
    polylinePath(ctx, pts);
    ctx.stroke();
  }
}

function siamGold(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const gold = c(colors, 0, '#e6b422');
  const ruby = c(colors, 1, '#c8102e');
  const emerald = c(colors, 2, '#1fa37a');
  const leaf: PetalLook = { fill: gold, heart: '#fff3c0', heartAlpha: 0.6, rim: GILT_INK, vein: 'rgba(104,58,6,0.55)' };
  const jewel = (p: Pt, r: number, col: string): void => {
    ctx.fillStyle = gold;
    dot(ctx, p, r * 1.5);
    ctx.fill();
    ctx.strokeStyle = GILT_INK;
    ctx.lineWidth = r * 0.16;
    ctx.stroke();
    rhinestone(ctx, f, p, r, col, 'rgba(255,255,255,0.55)');
  };
  const bead = (p: Pt, r: number): void => {
    ctx.fillStyle = gold;
    dot(ctx, p, r);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,248,214,0.9)';
    dot(ctx, { x: p.x - r * 0.3, y: p.y - r * 0.3 }, r * 0.35);
    ctx.fill();
  };

  // Centre forehead: a crest of flames fanned from one jewel.
  const B = shift(f, f.browMid, 0, -0.075);
  softBlob(ctx, shift(f, B, 0, -0.1), E * 0.26, E * 0.2, gold, 0.22, 7);
  for (const s of [-1, 1] as const) {
    const arm = flowPts([B, shift(f, B, s * 0.08, 0.012), shift(f, B, s * 0.16, -0.012), shift(f, B, s * 0.2, -0.05)], 8);
    giltLine(ctx, arm, E * 0.011, gold);
    giltLine(ctx, spiralPts(shift(f, B, s * 0.2, -0.078), E * 0.028, E * 0.005, Math.PI / 2, 1.2, s === 1 ? -1 : 1, 20), E * 0.008, gold);
    kranok(ctx, f, shift(f, B, s * 0.13, -0.005), E * 0.12, s * 1.05, s, gold);
    kranok(ctx, f, shift(f, B, s * 0.045, -0.02), E * 0.19, s * 0.5, s, gold);
  }
  withTransform(ctx, shift(f, B, 0, -0.02), 0, () => {
    paintedPetal(ctx, f, E * 0.27, E * 0.062, 0, leaf);
    paintedPetal(ctx, f, E * 0.15, E * 0.036, 0, leaf);
  });
  jewel(B, E * 0.022, ruby);
  for (const s of [-1, 1]) jewel(shift(f, B, s * 0.105, 0.004), E * 0.012, emerald);
  [0.3, 0.34, 0.372].forEach((dy, i) => bead(shift(f, B, 0, -dy - 0.02), E * (0.011 - i * 0.003)));
  [0.045, 0.078, 0.104].forEach((dy, i) => bead(shift(f, B, 0, dy), E * (0.01 - i * 0.0025)));

  // Each temple: a scroll round the outer eye, flames licking outward along it.
  for (const s of SIDES) {
    const k = sided(f, s);
    const o = k.out;
    const scroll = flowPts([
      shift(f, k.browOuter, o * -0.03, -0.17), shift(f, k.browOuter, o * 0.13, -0.07), shift(f, k.eyeOuter, o * 0.3, 0.0),
      shift(f, k.eyeOuter, o * 0.28, 0.2), shift(f, k.cheekbone, o * -0.03, 0.0),
    ], 12);
    const SL = arcLengths(scroll);
    const N = polyNormals(scroll);
    const out = awaySign(scroll, eyeCentre(f, s));
    softBlob(ctx, shift(f, k.eyeOuter, o * 0.32, 0.06), E * 0.16, E * 0.24, gold, 0.2, 7);
    const flames: [number, number][] = [[0.08, 0.085], [0.27, 0.13], [0.48, 0.155], [0.69, 0.125], [0.88, 0.085]];
    flames.forEach(([t, h], j) => {
      const { p, i } = along(scroll, SL, t);
      const tan = angleOf(scroll[i - 1], scroll[i]);
      const d = { x: N[i].x * out * 0.85 + Math.cos(tan) * 0.5, y: N[i].y * out * 0.85 + Math.sin(tan) * 0.5 };
      kranok(ctx, f, p, E * h, Math.atan2(d.y, d.x) + Math.PI / 2, (out * (j % 2 === 0 ? 1 : -1)) as 1 | -1, gold);
    });
    giltLine(ctx, scroll, E * 0.012, gold);
    for (const end of [scroll[0], scroll[scroll.length - 1]]) {
      const cx = { x: end.x - o * E * 0.03, y: end.y };
      giltLine(ctx, spiralPts(cx, E * 0.03, E * 0.005, o === 1 ? 0 : Math.PI, 1.25, end === scroll[0] ? (o === 1 ? -1 : 1) : (o === 1 ? 1 : -1), 20), E * 0.008, gold);
    }
    for (const [t, r, col] of [[0.27, 0.013, emerald], [0.48, 0.018, ruby], [0.69, 0.013, emerald]] as const) {
      const { p, i } = along(scroll, SL, t);
      jewel({ x: p.x - N[i].x * out * E * 0.035, y: p.y - N[i].y * out * E * 0.035 }, E * r, col);
    }
    for (const t of [0.17, 0.375, 0.585, 0.79]) {
      const { p, i } = along(scroll, SL, t);
      bead({ x: p.x - N[i].x * out * E * 0.028, y: p.y - N[i].y * out * E * 0.028 }, E * 0.007);
    }
  }
  hard(ctx);
}

/* ── voyage, second wave: porcelain, the reef, midnight ───────────────── */

/** A cobalt peony painted on glaze: two rings of round petals round a stippled heart. */
function cobaltPeony(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, blue: string, pale: string): void {
  const outer: PetalLook = { fill: blue, heart: pale, heartAlpha: 0.75, rim: 'rgba(10,28,92,0.85)', vein: 'rgba(10,28,92,0.6)' };
  const inner: PetalLook = { fill: pale, heart: blue, heartAlpha: 0.7, rim: 'rgba(10,28,92,0.8)', vein: 'rgba(24,60,160,0.6)' };
  for (let i = 0; i < 7; i++) withTransform(ctx, at, rot + (i / 7) * Math.PI * 2, () => paintedPetal(ctx, f, r, r * 0.42, 1, outer));
  for (let i = 0; i < 5; i++) withTransform(ctx, at, rot + 0.4 + (i / 5) * Math.PI * 2, () => paintedPetal(ctx, f, r * 0.62, r * 0.28, 1, inner));
  ctx.fillStyle = 'rgba(10,28,92,0.9)';
  for (let i = 0; i < 6; i++) {
    const a = rot + (i / 6) * Math.PI * 2;
    dot(ctx, { x: at.x + Math.cos(a) * r * 0.13, y: at.y + Math.sin(a) * r * 0.13 }, r * 0.045);
    ctx.fill();
  }
}

/** Blue-and-white porcelain sweeping round each eye, mended with seams of gold. */
function bluePorcelain(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const blue = c(colors, 0, '#1f4fb0');
  const glaze = c(colors, 1, '#f6f8ff');
  const gold = c(colors, 2, '#d9a83a');
  const rand = rng(0xb1e0);
  for (const s of SIDES) {
    const k = sided(f, s);
    const o = k.out;
    const full = s === 'L';
    // The glaze: one sweep from over the brow, round the outer eye, onto the cheek.
    const spine = flowPts([
      shift(f, k.browOuter, -o * 0.3, -0.22), shift(f, k.browOuter, o * 0.04, -0.17), shift(f, k.eyeOuter, o * 0.27, -0.03),
      shift(f, k.cheekbone, o * 0.04, 0.08), shift(f, k.cheek, o * 0.05, full ? 0.3 : 0.2), shift(f, k.cheekLow, -o * (full ? 0.12 : 0.05), full ? 0.1 : -0.04),
    ], 14);
    const wide = (t: number): number => E * (full ? 0.34 : 0.27) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.72);
    soft(ctx, glaze, edge(f, 0.5));
    ctx.fillStyle = glaze;
    ribbonPath(ctx, spine, wide);
    ctx.fill();
    hard(ctx);
    ctx.save();
    ribbonPath(ctx, spine, wide);
    ctx.clip();
    const L = arcLengths(spine);
    const N = polyNormals(spine);
    // Fired glaze pools a little blue at its rim.
    ctx.strokeStyle = blue;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = E * 0.06;
    ribbonPath(ctx, spine, wide);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Scrolling vines, curling to alternate sides.
    ctx.lineCap = 'round';
    ctx.strokeStyle = blue;
    ctx.lineWidth = E * 0.012;
    polylinePath(ctx, offsetPts(spine, (t) => Math.sin(t * Math.PI * 5) * E * 0.05));
    ctx.stroke();
    for (let i = 0; i < 9; i++) {
      const { p, i: j } = along(spine, L, 0.1 + i * 0.1);
      const side = i % 2 === 0 ? 1 : -1;
      const q = { x: p.x + N[j].x * side * E * 0.085, y: p.y + N[j].y * side * E * 0.085 };
      ctx.lineWidth = E * 0.0085;
      polylinePath(ctx, spiralPts(q, E * 0.045, E * 0.006, rand() * 6, 1.35, side as 1 | -1, 24));
      ctx.stroke();
      ctx.fillStyle = blue;
      withTransform(ctx, { x: q.x + N[j].x * side * E * 0.03, y: q.y + N[j].y * side * E * 0.03 }, rand() * Math.PI * 2, () => {
        petalPath(ctx, E * 0.055, E * 0.017, 0);
        ctx.fill();
      });
    }
    ctx.restore();
    const peonies: [number, number][] = full ? [[0.27, 0.08], [0.54, 0.135], [0.79, 0.085]] : [[0.28, 0.07], [0.6, 0.11], [0.82, 0.06]];
    for (const [t, r] of peonies) cobaltPeony(ctx, f, along(spine, L, t).p, E * r, rand() * 2, blue, glaze);
    // A double line round the glaze, the way a plate's edge is banded.
    ctx.strokeStyle = blue;
    ctx.lineWidth = E * 0.012;
    ribbonPath(ctx, spine, wide);
    ctx.stroke();
    ctx.lineWidth = E * 0.005;
    ribbonPath(ctx, spine, (t) => Math.max(0, wide(t) - E * 0.035));
    ctx.stroke();
    // Kintsugi: a seam of gold where the plate once cracked, with two hairline forks.
    const seam = (t: number, dir: 1 | -1): void => {
      const { p, i } = along(spine, L, t);
      const w = wide(t) * 0.49;
      const n = N[i];
      const pts: Pt[] = [];
      for (let m = 0; m <= 6; m++) {
        const u = -1 + (m / 6) * 2;
        const jit = m === 0 || m === 6 ? 0 : (rand() - 0.5) * E * 0.055;
        pts.push({ x: p.x + n.x * u * w - n.y * jit * dir, y: p.y + n.y * u * w + n.x * jit * dir });
      }
      giltLine(ctx, pts, E * 0.013, gold);
      const fork = pts[3];
      giltLine(ctx, [fork, { x: fork.x - n.y * dir * E * 0.06, y: fork.y + n.x * dir * E * 0.06 }, { x: fork.x - n.y * dir * E * 0.1 + n.x * E * 0.03, y: fork.y + n.x * dir * E * 0.1 + n.y * E * 0.03 }], E * 0.008, gold);
    };
    seam(0.41, 1);
    seam(full ? 0.68 : 0.73, -1);
    // Three gold beads under the inner eye.
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = gold;
      dot(ctx, shift(f, k.eyeInner, o * (0.03 + i * 0.075), 0.105 + i * 0.022), E * (0.014 - i * 0.0025));
      ctx.fill();
    }
  }
  hard(ctx);
}

/** One fan of branching coral growing from `at`, tips lit. */
function coralFan(ctx: PaintContext, f: FaceFrame, at: Pt, len: number, rot: number, col: string, rand: () => number): void {
  const E = f.eyeSpan;
  const tips: Pt[] = [];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const grow = (p: Pt, a: number, l: number, w: number, depth: number): void => {
    const bend = a + (rand() - 0.5) * 0.35;
    const m = { x: p.x + Math.cos(a) * l * 0.55, y: p.y + Math.sin(a) * l * 0.55 };
    const q = { x: m.x + Math.cos(bend) * l * 0.5, y: m.y + Math.sin(bend) * l * 0.5 };
    for (const [stroke, k] of [['rgba(92,16,30,0.45)', 1.45], [col, 1], ['rgba(255,226,206,0.5)', 0.28]] as const) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w * k;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(m.x, m.y, q.x, q.y);
      ctx.stroke();
    }
    if (depth === 0) { tips.push(q); return; }
    const n = depth > 1 ? 3 : 2;
    for (let i = 0; i < n; i++) grow(q, bend + (i - (n - 1) / 2) * (0.62 + rand() * 0.2), l * (0.68 + rand() * 0.12), w * 0.68, depth - 1);
  };
  grow(at, rot, len, E * 0.03, 3);
  ctx.fillStyle = 'rgba(255,240,226,0.95)';
  for (const t of tips) { dot(ctx, t, E * 0.0095); ctx.fill(); }
}

/** A little reef fish swimming toward `rot`: body, two white bands, fins and an eye. */
function reefFish(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, rot: number, flip: 1 | -1, col: string): void {
  withTransform(ctx, at, rot, () => {
    ctx.save();
    ctx.scale(flip, 1);
    const ink = 'rgba(34,18,12,0.85)';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = r * 0.075;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-r * 0.8, 0);
    ctx.quadraticCurveTo(-r * 1.25, -r * 0.2, -r * 1.5, -r * 0.55);
    ctx.quadraticCurveTo(-r * 1.3, 0, -r * 1.5, r * 0.55);
    ctx.quadraticCurveTo(-r * 1.25, r * 0.2, -r * 0.8, 0);
    ctx.moveTo(-r * 0.45, -r * 0.45);
    ctx.quadraticCurveTo(0, -r * 1.12, r * 0.5, -r * 0.42);
    ctx.moveTo(-r * 0.35, r * 0.45);
    ctx.quadraticCurveTo(-r * 0.1, r * 0.95, r * 0.25, r * 0.46);
    ctx.fill();
    ctx.stroke();
    const body = (): void => {
      ctx.beginPath();
      ctx.moveTo(r * 1.05, 0);
      ctx.bezierCurveTo(r * 0.7, -r * 0.72, -r * 0.45, -r * 0.7, -r * 0.92, 0);
      ctx.bezierCurveTo(-r * 0.45, r * 0.7, r * 0.7, r * 0.72, r * 1.05, 0);
      ctx.closePath();
    };
    body();
    ctx.fill();
    ctx.save();
    body();
    ctx.clip();
    softBlob(ctx, { x: 0, y: -r * 0.5 }, r * 0.9, r * 0.4, '#fff4c8', 0.55, 5);
    for (const [x, w] of [[r * 0.34, r * 0.22], [-r * 0.3, r * 0.2]] as const) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = w * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, -r);
      ctx.quadraticCurveTo(x + r * 0.16, 0, x, r);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = w;
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = ink;
    ctx.lineWidth = r * 0.075;
    body();
    ctx.stroke();
    ctx.fillStyle = '#161016';
    dot(ctx, { x: r * 0.72, y: -r * 0.12 }, r * 0.11);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    dot(ctx, { x: r * 0.75, y: -r * 0.16 }, r * 0.04);
    ctx.fill();
    ctx.restore();
  });
}

/** Mermaid scales at the temples, coral growing over the cheekbones and a few fish among the bubbles. */
function coralReef(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const coral = c(colors, 0, '#ff6f5e');
  const fish = c(colors, 1, '#ffa62b');
  const sea = c(colors, 2, '#14b8c8');
  const rand = rng(0xc0a1);
  for (const s of SIDES) {
    const k = sided(f, s);
    const o = k.out;
    const eye = eyeCentre(f, s);
    // Water light, then rows of overlapping scales fading out toward the cheek.
    softBlob(ctx, shift(f, k.eyeOuter, o * 0.2, 0.06), E * 0.32, E * 0.44, sea, 0.34, 18);
    const at = shift(f, k.eyeOuter, o * 0.24, 0.02);
    const r = E * 0.058;
    for (let row = -7; row <= 8; row++) {
      for (let col = -5; col <= 5; col++) {
        const p = { x: at.x + (col + (row & 1 ? 0.5 : 0)) * r * 1.5, y: at.y + row * r * 0.92 };
        const d = Math.hypot((p.x - at.x) / (E * 0.3), (p.y - at.y) / (E * 0.44));
        const nearEye = Math.hypot(p.x - eye.x, (p.y - eye.y) * 1.25);
        if (d > 1 || nearEye < E * 0.32) continue;
        ctx.globalAlpha = Math.min(1, (1 - d) * 1.9);
        ctx.fillStyle = (row + col) % 3 === 0 ? '#6fe6d8' : (row + col) % 3 === 1 ? sea : '#5f8df0';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0.06 * Math.PI, 0.94 * Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(226,255,250,0.85)';
        ctx.lineWidth = r * 0.12;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // Coral from the edge of the cheek, reaching up and in.
    const root = shift(f, lerpPt(k.cheekbone, k.side, 0.55), 0, 0.34);
    const up = o === 1 ? Math.PI : 0;
    coralFan(ctx, f, root, E * 0.16, up + o * 0.95, coral, rand);
    if (s === 'L') coralFan(ctx, f, shift(f, root, -o * 0.05, 0.12), E * 0.1, up + o * 0.3, '#c55bd6', rand);
    else coralFan(ctx, f, shift(f, root, -o * 0.02, 0.1), E * 0.085, up + o * 0.35, '#ffb35c', rand);
  }
  // Fish swimming across the cheeks, bubbles rising from them.
  const L = sided(f, 'L');
  const R = sided(f, 'R');
  reefFish(ctx, f, shift(f, L.cheek, 0.1, -0.08), E * 0.085, -0.25, 1, fish);
  reefFish(ctx, f, shift(f, L.cheek, 0.29, 0.05), E * 0.05, -0.15, 1, fish);
  reefFish(ctx, f, shift(f, R.cheek, -0.1, -0.03), E * 0.07, 0.25, -1, '#3f6df2');
  for (const [base, dx, dy] of [[L.underEye, 0.12, 0.1], [L.underEye, 0.2, 0.02], [L.underEye, 0.15, -0.0], [R.underEye, -0.12, 0.12], [R.underEye, -0.19, 0.04], [f.browMid, -0.06, -0.2], [f.browMid, 0.05, -0.3], [f.browMid, 0.0, -0.42], [L.browOuter, 0.0, -0.24], [R.browOuter, -0.02, -0.26]] as const) {
    dewDrop(ctx, shift(f, base, dx, dy), E * (0.012 + rand() * 0.014));
  }
  hard(ctx);
}

/** One painted firework: tapered rays from a dark heart, a spark at each tip and a second, finer ring. */
function fireworkBurst(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, n: number, col: string, tip: string, rand: () => number): void {
  softBlob(ctx, at, r * 0.85, r * 0.85, col, 0.26, 14);
  for (const [ring, m, w] of [[1, n, 0.05], [0.6, Math.round(n * 0.7), 0.035]] as const) {
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2 + ring * 0.7;
      const len = r * ring * (0.84 + rand() * 0.26);
      const p0 = { x: at.x + Math.cos(a) * len * 0.2, y: at.y + Math.sin(a) * len * 0.2 };
      // Every ray droops a little, the way a real burst falls.
      const p1 = { x: at.x + Math.cos(a) * len, y: at.y + Math.sin(a) * len + len * 0.07 };
      ctx.fillStyle = ring === 1 ? col : tip;
      taperPath(ctx, p1, p0, r * w, 0.06);
      ctx.fill();
      ctx.fillStyle = tip;
      dot(ctx, p1, r * (ring === 1 ? 0.036 : 0.024));
      ctx.fill();
    }
  }
  glint(ctx, at, r * 0.2, 0.2);
}

/** Fireworks bursting at the temples, their sparks falling over the cheekbones like gold dust. */
function midnightFireworks(ctx: PaintContext, f: FaceFrame, colors: string[]): void {
  const E = f.eyeSpan;
  const gold = c(colors, 0, '#f6c453');
  const silver = c(colors, 1, '#fdf6e6');
  const violet = c(colors, 2, '#8f6bff');
  const rand = rng(0x2027);
  for (const s of SIDES) {
    const k = sided(f, s);
    const o = k.out;
    const eye = eyeCentre(f, s);
    // A smoky midnight wing behind the lights.
    softBlob(ctx, shift(f, k.eyeOuter, o * 0.2, -0.02), E * 0.3, E * 0.25, '#1b1550', 0.42, 20, o * -0.35);
    // Gold along the lower lash line, flicking out.
    const wing = flowPts([shift(f, k.eyeInner, o * 0.06, 0.085), shift(f, k.eyeBot, 0, 0.085), shift(f, k.eyeOuter, o * 0.06, 0.05), shift(f, k.eyeOuter, o * 0.24, -0.1)], 10);
    soft(ctx, gold, edge(f, 0.3));
    ctx.fillStyle = gold;
    ribbonPath(ctx, wing, (t) => E * 0.034 * Math.pow(Math.sin(Math.PI * (0.06 + 0.9 * t)), 0.8));
    ctx.fill();
    hard(ctx);
    const main = shift(f, k.eyeOuter, o * 0.22, -0.15);
    const mini = shift(f, k.cheekbone, o * -0.02, 0.06);
    fireworkBurst(ctx, f, shift(f, k.browOuter, -o * 0.24, -0.29), E * 0.13, 13, violet, silver, rand);
    fireworkBurst(ctx, f, mini, E * (s === 'L' ? 0.17 : 0.14), 15, s === 'L' ? violet : gold, silver, rand);
    fireworkBurst(ctx, f, main, E * (s === 'L' ? 0.23 : 0.25), 20, gold, silver, rand);
    // Sparks falling from the burst over the cheek, thinning as they go.
    for (let i = 0; i < 46; i++) {
      const t = Math.pow(rand(), 0.8);
      const p = { x: main.x - o * E * (0.02 + t * 0.42 + (rand() - 0.5) * 0.2), y: main.y + E * (0.18 + t * 0.66) };
      if (Math.hypot(p.x - eye.x, (p.y - eye.y) * 1.3) < E * 0.34) continue;
      ctx.fillStyle = i % 4 === 0 ? silver : gold;
      ctx.globalAlpha = 0.95 - t * 0.35;
      if (i % 5 === 0) withTransform(ctx, p, rand() * 1.2, () => { starPath(ctx, E * 0.016 * (1.2 - t * 0.5), E * 0.006, 4); ctx.fill(); });
      else { dot(ctx, p, E * (0.004 + rand() * 0.007) * (1.25 - t * 0.5)); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }
  // Midnight on the brow: one bright star over three falling lights.
  const star = shift(f, f.browMid, 0, -0.2);
  softBlob(ctx, star, E * 0.12, E * 0.12, gold, 0.4, 6);
  ctx.fillStyle = gold;
  withTransform(ctx, star, 0, () => { starPath(ctx, E * 0.085, E * 0.017, 4); ctx.fill(); });
  withTransform(ctx, star, Math.PI / 4, () => { starPath(ctx, E * 0.045, E * 0.013, 4); ctx.fill(); });
  glint(ctx, star, E * 0.035);
  ctx.fillStyle = silver;
  [0.12, 0.165, 0.2].forEach((dy, i) => { dot(ctx, shift(f, star, 0, dy), E * (0.0105 - i * 0.0025)); ctx.fill(); });
  hard(ctx);
}

const draw = { gameDay, flagCheeks, eyeBlack, glitterFreckles, hearts, stars, tiger, sugarSkull, candyCane, rudolph, snowflakes, frostQueen, gingerbread };

/** A living paint's registry row: `draw` alone paints its rest coat. */
function live(
  id: FacePaintDesignId, name: string, blurb: string, category: FacePaintCategory,
  slots: [label: string, source: `#${string}`, material: PaintMaterial][], paint: LiveDraw, coat?: SpreadFrom,
): FacePaintDesign {
  return {
    id, name, blurb, category,
    slots: slots.map(([label, source]) => ({ label, source })),
    draw: (ctx, f, colors) => paint(ctx, f, colors, 'rest', 'colour'),
    live: { draw: paint, slots: slots.map((x) => x[2]), ...(coat ? { coat } : {}) },
  };
}

export const FACE_PAINT_DESIGNS: readonly FacePaintDesign[] = [
  { id: 'game-day', name: 'Game Day', blurb: 'Team stripes under the eyes', slots: [{ label: 'Stripe 1', source: 'accent' }, { label: 'Stripe 2', source: '#ffffff' }], draw: draw.gameDay },
  { id: 'flag-cheeks', name: 'Flag Cheeks', blurb: 'A waving three-band flag on each cheek', slots: [{ label: 'Band 1', source: 'accent' }, { label: 'Band 2', source: '#ffffff' }, { label: 'Band 3', source: 'accent3' }], draw: draw.flagCheeks },
  { id: 'eye-black', name: 'Eye Black', blurb: 'The classic athlete smear', slots: [{ label: 'Paint', source: '#121212' }], draw: draw.eyeBlack },
  { id: 'glitter-freckles', name: 'Glitter Freckles', blurb: 'Sparkling freckles across the nose', slots: [{ label: 'Glitter 1', source: 'accent2' }, { label: 'Glitter 2', source: 'accent' }, { label: 'Glitter 3', source: '#ffffff' }], draw: draw.glitterFreckles },
  { id: 'hearts', name: 'Hearts', blurb: 'A heart on the cheek and a little trail', slots: [{ label: 'Hearts', source: '#e8336f' }, { label: 'Accent', source: '#ffffff' }], draw: draw.hearts },
  { id: 'stars', name: 'Stars', blurb: 'A star cluster by the eye', slots: [{ label: 'Big star', source: 'accent2' }, { label: 'Small stars', source: '#ffffff' }, { label: 'Accent', source: 'accent' }], draw: draw.stars },
  { id: 'tiger', name: 'Tiger', blurb: 'Full-face tiger with whisker pads', slots: [{ label: 'Coat', source: '#f2851f' }, { label: 'Stripes', source: '#151515' }, { label: 'Muzzle', source: '#f7f2e8' }], draw: draw.tiger, fullFace: true },
  { id: 'sugar-skull', name: 'Sugar Skull', blurb: 'Día de Muertos calavera, petals and stitches', slots: [{ label: 'Base', source: '#f4f0e8' }, { label: 'Petals', source: 'accent' }, { label: 'Detail', source: '#161616' }], draw: draw.sugarSkull, fullFace: true },
  { id: 'candy-cane', name: 'Candy Cane', blurb: 'Glossy candy-cane stripes along each cheekbone', slots: [{ label: 'Stripes', source: '#d4141f' }, { label: 'Candy', source: '#fbf8f3' }], draw: draw.candyCane, category: 'holiday' },
  { id: 'rudolph', name: 'Rudolph', blurb: 'A shiny red nose, rosy cheeks and freckles', slots: [{ label: 'Nose', source: '#d0101c' }, { label: 'Cheeks', source: '#e5566b' }, { label: 'Freckles', source: '#7b4a2f' }], draw: draw.rudolph, category: 'holiday' },
  { id: 'snowflakes', name: 'Snowflakes', blurb: 'Crisp snowflakes by the eye in a drift of frost glitter', slots: [{ label: 'Flakes', source: '#ffffff' }, { label: 'Frost', source: '#7cc6f2' }, { label: 'Glitter', source: '#cfeaff' }], draw: draw.snowflakes, category: 'holiday', shimmer: true },
  { id: 'frost-queen', name: 'Frost Queen', blurb: 'Icy swirls framing the eyes, crystals and shimmer', slots: [{ label: 'Ice', source: '#5fb8f0' }, { label: 'Frost', source: '#ffffff' }, { label: 'Crystals', source: '#bfe8ff' }], draw: draw.frostQueen, category: 'holiday', shimmer: true },
  { id: 'gingerbread', name: 'Gingerbread', blurb: 'A full gingerbread face with piped white icing', slots: [{ label: 'Cookie', source: '#b4692e' }, { label: 'Icing', source: '#fffaf2' }, { label: 'Candy', source: '#d4141f' }], draw: draw.gingerbread, fullFace: true, category: 'holiday' },
  // Party (year-round), second wave
  { id: 'butterfly', name: 'Butterfly', blurb: 'Painted wings spread around the eyes', slots: [{ label: 'Wings', source: 'accent' }, { label: 'Inner', source: 'accent2' }, { label: 'Outline', source: '#161616' }], draw: butterfly, category: 'party' },
  { id: 'hero-mask', name: 'Hero Mask', blurb: 'A painted superhero mask around the eyes', slots: [{ label: 'Mask', source: 'accent' }, { label: 'Trim', source: '#ffffff' }], draw: heroMask, category: 'party' },
  { id: 'rainbow', name: 'Rainbow', blurb: 'A rainbow arc on the cheek between two clouds', slots: [{ label: 'Clouds', source: '#ffffff' }, { label: 'Sparkle', source: 'accent2' }], draw: rainbow, category: 'party' },
  { id: 'lightning-bolt', name: 'Lightning Bolt', blurb: 'A rock-star bolt across one eye', slots: [{ label: 'Bolt', source: '#e63946' }, { label: 'Edge', source: '#4895ef' }, { label: 'Shine', source: '#ffffff' }], draw: lightningBolt, category: 'party' },
  { id: 'unicorn', name: 'Unicorn', blurb: 'Pastel swirls round the eyes and a forehead star', slots: [{ label: 'Swirl 1', source: '#f9a8d4' }, { label: 'Swirl 2', source: '#c4b5fd' }, { label: 'Star', source: 'accent2' }], draw: unicorn, category: 'party', shimmer: true },
  { id: 'cat', name: 'Cat', blurb: 'Button nose, whiskers and cheek stripes', slots: [{ label: 'Ink', source: '#161616' }, { label: 'Nose', source: '#f28fb0' }, { label: 'Stripes', source: '#161616' }], draw: cat, category: 'party' },
  { id: 'neon-tribal', name: 'Neon Festival', blurb: 'Glowing festival dots and lines on brows and cheekbones', slots: [{ label: 'Neon 1', source: '#ff2bd6' }, { label: 'Neon 2', source: '#18ffff' }, { label: 'Neon 3', source: '#c6ff00' }], draw: neonTribal, category: 'party', shimmer: true },
  { id: 'saltire-face', name: 'Saltire Flag', blurb: 'A full-face diagonal-cross flag (Jamaica to start)', slots: [{ label: 'Top and bottom', source: '#009b3a' }, { label: 'Sides', source: '#111111' }, { label: 'Cross', source: '#fed100' }], draw: saltireFace, fullFace: true, category: 'flags' },
  { id: 'tricolour-face', name: 'Tricolour Flag', blurb: 'A full-face three-band flag (Nigeria to start)', slots: [{ label: 'Left band', source: '#008751' }, { label: 'Middle band', source: '#ffffff' }, { label: 'Right band', source: '#008751' }], draw: tricolourFace, fullFace: true, category: 'flags' },
  { id: 'rival-flags', name: 'Rival Flags', blurb: 'Jamaica on one cheek, Nigeria on the other, a gold heart between', slots: [{ label: 'Jamaica green', source: '#009b3a' }, { label: 'Jamaica gold', source: '#fed100' }, { label: 'Nigeria green', source: '#008751' }], draw: rivalFlags, category: 'flags' },
  { id: 'saltire-cheeks', name: 'Saltire Cheeks', blurb: 'A waving diagonal-cross flag on each cheek (Jamaica to start)', slots: [{ label: 'Top and bottom', source: '#009b3a' }, { label: 'Sides', source: '#111111' }, { label: 'Cross', source: '#fed100' }], draw: saltireCheeks, category: 'flags' },
  { id: 'wedding-rings', name: 'Wedding Rings', blurb: 'Two linked gold rings with a diamond glint and tiny hearts', slots: [{ label: 'Rings', source: 'accent2' }, { label: 'Hearts', source: '#d9573b' }, { label: 'Sparkle', source: '#ffffff' }], draw: weddingRings, category: 'celebration', shimmer: true, foilSlot: 0 },
  { id: 'gilded-lace', name: 'Gilded Lace', blurb: 'Gold filigree and pearls framing the eyes', slots: [{ label: 'Lace', source: 'accent2' }, { label: 'Pearls', source: '#fff6e6' }, { label: 'Accent', source: 'accent' }], draw: gildedLace, category: 'celebration', shimmer: true, foilSlot: 0 },
  { id: 'hibiscus-bloom', name: 'Hibiscus Bloom', blurb: 'A hibiscus in bloom by the eye, leaves and pollen', slots: [{ label: 'Petals', source: '#d9573b' }, { label: 'Pollen', source: '#f3c24e' }, { label: 'Leaves', source: '#2f7f73' }], draw: hibiscusBloom, category: 'celebration' },
  // Christmas, second wave — fixed festive colours like the first set.
  { id: 'holly-sprig', name: 'Holly Sprig', blurb: 'A glossy holly sprig and berries on the cheekbone, flecked with gold leaf', slots: [{ label: 'Leaves', source: '#1f7a3e' }, { label: 'Berries', source: '#c8102e' }, { label: 'Gold leaf', source: '#d9a93a' }], draw: hollySprig, category: 'holiday', shimmer: true },
  { id: 'peppermint-swirl', name: 'Peppermint Swirl', blurb: 'Wrapped peppermint swirls on rosy cheeks', slots: [{ label: 'Swirl', source: '#d4141f' }, { label: 'Candy', source: '#fbf8f3' }, { label: 'Blush', source: '#f08aa0' }], draw: peppermintSwirl, category: 'holiday' },
  { id: 'fairy-lights', name: 'Fairy Lights', blurb: 'A string of glowing Christmas bulbs draped across the brow', slots: [{ label: 'Bulb 1', source: '#ffc94d' }, { label: 'Bulb 2', source: '#ff4f6a' }, { label: 'Bulb 3', source: '#47c8ff' }], draw: fairyLights, category: 'holiday', shimmer: true },
  { id: 'nutcracker', name: 'Nutcracker', blurb: 'Toy-soldier rosy cheeks, painted brows and a curled moustache', slots: [{ label: 'Cheeks', source: '#d3263a' }, { label: 'Paint', source: '#1a1414' }, { label: 'Trim', source: '#d9a93a' }], draw: nutcracker, category: 'holiday' },
  { id: 'north-star', name: 'North Star', blurb: 'A radiant gold star by the eye with a glitter comet tail', slots: [{ label: 'Star', source: '#e3a72f' }, { label: 'Glitter', source: '#ffe9a8' }, { label: 'Sparkle', source: '#ffffff' }], draw: northStar, category: 'holiday', shimmer: true, foilSlot: 0 },
  // Travel (ports of call) — fixed colours, like the holiday sets.
  { id: 'lotus-garland', name: 'Lotus Garland', blurb: 'Pink lotus blooms on green pads sweeping from the temple along the cheekbone, flecked with gold leaf', slots: [{ label: 'Petals', source: '#f48fb1' }, { label: 'Pads', source: '#3f8f5a' }, { label: 'Gold leaf', source: '#e2b65a' }], draw: lotusGarland, category: 'travel', shimmer: true },
  { id: 'lantern-festival', name: 'Lantern Festival', blurb: 'A string of glowing silk lanterns across the brow and down one temple', slots: [{ label: 'Lantern 1', source: '#e23a2e' }, { label: 'Lantern 2', source: '#ffb347' }, { label: 'Lantern 3', source: '#2ec4c6' }], draw: lanternFestival, category: 'travel', shimmer: true },
  { id: 'orchid-vine', name: 'Orchid Vine', blurb: 'Purple and white orchids on a fine vine curling round the eye, beaded with dew', slots: [{ label: 'Orchids', source: '#9b4fd1' }, { label: 'White orchids', source: '#fbf4ff' }, { label: 'Vine', source: '#3d8b5f' }], draw: orchidVine, category: 'travel' },
  { id: 'golden-dragon', name: 'Golden Dragon', blurb: 'A scaled gold dragon curling round one eye and over the brow, chasing a flaming pearl', slots: [{ label: 'Dragon', source: '#e3a72f' }, { label: 'Flames', source: '#d6282f' }, { label: 'Pearls', source: '#fff3c4' }], draw: goldenDragon, category: 'travel', shimmer: true, foilSlot: 0 },
  { id: 'harbour-neon', name: 'Harbour Neon', blurb: 'A glowing neon skyline under each eye with lights reflected down the cheeks', slots: [{ label: 'Neon 1', source: '#ff2bd6' }, { label: 'Neon 2', source: '#18e8ff' }, { label: 'Lights', source: '#ffd166' }], draw: harbourNeon, category: 'travel', shimmer: true },
  { id: 'thai-gold', name: 'Siam Gold', blurb: 'Gold flame filigree on the forehead and temples, set with small jewels', slots: [{ label: 'Gold', source: '#e6b422' }, { label: 'Rubies', source: '#c8102e' }, { label: 'Emeralds', source: '#1fa37a' }], draw: siamGold, category: 'travel', shimmer: true, foilSlot: 0 },
  { id: 'blue-porcelain', name: 'Blue Porcelain', blurb: 'White glaze and cobalt peonies sweeping round each eye, mended with seams of gold', slots: [{ label: 'Cobalt', source: '#1f4fb0' }, { label: 'Glaze', source: '#f6f8ff' }, { label: 'Gold seams', source: '#d9a83a' }], draw: bluePorcelain, category: 'travel', shimmer: true, foilSlot: 2 },
  { id: 'coral-reef', name: 'Coral Reef', blurb: 'Mermaid scales at the temples, branching coral and little fish among the bubbles', slots: [{ label: 'Coral', source: '#ff6f5e' }, { label: 'Fish', source: '#ffa62b' }, { label: 'Sea', source: '#14b8c8' }], draw: coralReef, category: 'travel', shimmer: true },
  { id: 'midnight-fireworks', name: 'Midnight Fireworks', blurb: 'Fireworks at the temples, with gold sparks falling over the cheekbones', slots: [{ label: 'Gold', source: '#f6c453' }, { label: 'Sparks', source: '#fdf6e6' }, { label: 'Second burst', source: '#8f6bff' }], draw: midnightFireworks, category: 'travel', shimmer: true, foilSlot: 0 },
  // Living paints
  live('midas-gold', 'Midas Gold', 'Molten gold poured over the brow. Open your mouth and it floods your whole face', 'party', [['Gold', '#e8b23a', 'foil']], midasGold, 'brow'),
  live('festival-gems', 'Festival Gems', 'Cut gems and loose glitter sweeping under both eyes', 'party', [['Glitter', '#ff8ad4', 'glitter'], ['Second glitter', '#8fe3ff', 'glitter'], ['Gems', '#dfe9ff', 'matte']], festivalGems),
  live('galaxy-veil', 'Galaxy Veil', 'Deep space across the eyes. Smile and the stars light up and join into constellations', 'party', [['Nebula', '#7b3cff', 'glow'], ['Stardust', '#ff4fa8', 'glow'], ['Stars', '#fff4d6', 'glitter']], galaxyVeil, 'brow'),
  live('molten-lava', 'Molten Lava', 'Black rock at the temples. Open your mouth and it splits open and burns', 'party', [['Rock', '#231d1c', 'matte'], ['Lava', '#ff6a14', 'glow'], ['Heart of the fire', '#ffe07a', 'glow']], moltenLava, 'mouth'),
  live('jack-frost', 'Jack Frost', 'Fern frost at the temples. Open your mouth and ice races across your face', 'holiday', [['Frost', '#e9f7ff', 'matte'], ['Ice', '#7cc4ee', 'matte'], ['Sparkle', '#ffffff', 'glitter']], jackFrost, 'edges'),
  live('light-the-tree', 'Light the Tree', 'An evergreen garland round the eyes. Smile and every lamp and the star come on', 'holiday', [['Evergreen', '#1c6b3a', 'matte'], ['Lamps and star', '#ffc65a', 'glow'], ['Second lamps', '#e02338', 'glow']], lightTheTree, 'brow'),
  live('nordic-knit', 'Nordic Knit', 'A Christmas jumper knitted across the cheeks, stitch by stitch', 'holiday', [['Wool', '#a81c2c', 'matte'], ['Pattern', '#f7f1e6', 'matte'], ['Trim', '#1f4d3a', 'matte']], nordicKnit),
  live('midnight-clock', 'Midnight Clock', 'A gold clock round one eye at five to midnight. Open your mouth and it strikes twelve', 'celebration', [['Dial', '#0d1638', 'matte'], ['Gold', '#e6b64a', 'foil'], ['Fireworks', '#ff5d8f', 'glow']], midnightClock, 'brow'),
  live('champagne-pop', 'Champagne Pop', 'Gold bubbles rising up both cheeks. Smile and the cork is out', 'celebration', [['Gold', '#e8b84a', 'foil'], ['Champagne', '#ffe9b0', 'matte'], ['Fizz', '#fff1c4', 'glitter']], champagnePop, 'mouth'),
  live('jade-scales', 'Jade Scales', 'Dragon scales rimmed in gold. Open your mouth and they close over your whole face', 'travel', [['Scales', '#0f8f6a', 'foil'], ['Rims', '#e3b04b', 'foil'], ['Fire', '#ff8a2b', 'glow']], jadeScales, 'edges'),
  live('ocean-glow', 'Ocean Glow', 'A night sea on the cheeks. Smile and the waves light up blue', 'travel', [['Sea', '#0a3a5c', 'matte'], ['Glow', '#2ff3ff', 'glow'], ['Foam', '#e8fbff', 'glitter']], oceanGlow, 'edges'),
];

export const FACE_PAINT_DESIGN_MAP: Record<string, FacePaintDesign> = Object.fromEntries(
  FACE_PAINT_DESIGNS.map((d) => [d.id, d]),
);

/** Resolve a design's default colours from the event theme. */
export function defaultColorsFor(designId: string, theme: ThemeColors = DEFAULT_THEME): string[] {
  const d = FACE_PAINT_DESIGN_MAP[designId];
  if (!d) return [];
  return d.slots.map((s) => (s.source.startsWith('#') ? s.source : theme[s.source as keyof ThemeColors]).toLowerCase());
}
