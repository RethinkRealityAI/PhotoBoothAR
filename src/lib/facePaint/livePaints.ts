/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Living paints: Face Paint made of a real material (gold leaf, glitter, light)
 * and, for most of them, a second coat that spreads across the face when the
 * guest smiles or opens their mouth (reactions.ts says which).
 *
 * Every paint draws up to four pictures with the SAME code:
 *   coat 'rest' | 'react'  ×  mode 'colour' | 'material'
 * In 'material' mode the colour slots arrive already swapped for a channel each
 * (red = foil, green = glitter, blue = glowing light, black = plain pigment;
 * see painter.ts) and `pen.ink` is false, so painted shadows and highlights are
 * skipped: the shader in FacePaintLayer lights those parts for real.
 *
 * Seeded like every other design: the same spec paints the same calls.
 */
import { lerpPt, type FaceFrame, type Pt } from './features';
import { SIDES, c, edge, eyeCentre, flowPts, glint, shift, sided, withTransform } from './kit';
import { dot, ellipseAt, hard, polylinePath, ribbonPath, rng, soft, softBlob, starPath, type PaintContext } from './shapes';

export type PaintCoat = 'rest' | 'react';
export type PaintMode = 'colour' | 'material';
export type LiveDraw = (ctx: PaintContext, f: FaceFrame, colors: string[], coat: PaintCoat, mode: PaintMode) => void;

/* ── the pen: one drawing, two pictures ─────────────────────────────── */

interface Pen {
  /** False while drawing the material map: skip painted light and shade. */
  ink: boolean;
  /** Slot colour, pushed `t` of the way to another colour (material: the channel, untouched). */
  tone: (i: number, toward: string, t: number) => string;
}

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Two `#rrggbb` colours mixed, `t` of the way to `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const x = hexRgb(a), y = hexRgb(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

function penFor(colors: string[], mode: PaintMode): Pen {
  const ink = mode === 'colour';
  return { ink, tone: (i, toward, t) => (ink && t > 0 ? mixHex(c(colors, i, '#ffffff'), toward, t) : c(colors, i, '#ffffff')) };
}

/* ── where on the face ──────────────────────────────────────────────── */

/** 0 at the middle of the face, 1 on its outline (the uv face is close to an ellipse). */
function faceD(f: FaceFrame, p: Pt): number {
  const cx = (f.sideL.x + f.sideR.x) / 2;
  const cy = (f.foreheadTop.y + f.chin.y) / 2;
  return Math.hypot((p.x - cx) / ((f.sideR.x - f.sideL.x) / 2), (p.y - cy) / ((f.chin.y - f.foreheadTop.y) / 2));
}

/** Eye-spans to the nearer eye's middle (squashed: an eye is wider than tall). */
function eyeD(f: FaceFrame, p: Pt): number {
  return Math.min(...SIDES.map((s) => { const e = eyeCentre(f, s); return Math.hypot((p.x - e.x) * 0.72, p.y - e.y) / f.eyeSpan; }));
}

/** True on the lips, which most paints leave to the guest. */
function onLips(f: FaceFrame, p: Pt, grow = 1): boolean {
  const cx = (f.mouthL.x + f.mouthR.x) / 2, cy = (f.mouthTop.y + f.mouthBottom.y) / 2;
  return Math.hypot((p.x - cx) / ((f.mouthR.x - f.mouthL.x) * 0.56 * grow), (p.y - cy) / ((f.mouthBottom.y - f.mouthTop.y) * 0.62 * grow)) < 1;
}

/** `p` moved in just far enough that a mark of radius `r` stays on the texture. */
function fit(f: FaceFrame, p: Pt, r: number): Pt {
  return { x: Math.max(r, Math.min(f.size - r, p.x)), y: Math.max(r, Math.min(f.size - r, p.y)) };
}

interface Blob { at: Pt; r: number; sx?: number }
/** How deep a point is inside a set of patches: 1 at a middle, 0 at the edge, negative outside. */
function inside(f: FaceFrame, blobs: readonly Blob[], p: Pt): number {
  let w = -1;
  for (const b of blobs) w = Math.max(w, 1 - Math.hypot((p.x - b.at.x) / (b.sx ?? 1), p.y - b.at.y) / (b.r * f.eyeSpan));
  return w;
}

/** Temples, the ends of the brows and the tops of the cheekbones: where a rest coat lives. */
function winged(f: FaceFrame, r = 0.3): Blob[] {
  return SIDES.flatMap((s) => {
    const k = sided(f, s), o = k.out;
    return [
      { at: shift(f, k.eyeOuter, o * 0.2, -0.1), r: r * 1.05 },
      { at: shift(f, k.browOuter, -o * 0.04, -0.16), r: r * 0.85 },
      { at: shift(f, k.cheekbone, o * 0.02, 0.02), r: r * 0.95 },
    ];
  });
}

/** Cracked plates: a jittered grid's Voronoi cells, each clipped by its neighbours. */
export function crackedCells(f: FaceFrame, size: number, rand: () => number): { at: Pt; poly: Pt[] }[] {
  const x0 = f.sideL.x - size, y0 = f.foreheadTop.y - size;
  const cols = Math.ceil((f.sideR.x - f.sideL.x) / size) + 3;
  const rows = Math.ceil((f.chin.y - f.foreheadTop.y) / size) + 3;
  const seeds: Pt[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) seeds.push({ x: x0 + (i + 0.1 + rand() * 0.8) * size, y: y0 + (j + 0.1 + rand() * 0.8) * size });
  return seeds.map((at, k) => {
    const i = k % cols, j = Math.floor(k / cols);
    const h = size * 1.6;
    let poly: Pt[] = [{ x: at.x - h, y: at.y - h }, { x: at.x + h, y: at.y - h }, { x: at.x + h, y: at.y + h }, { x: at.x - h, y: at.y + h }];
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const a = i + di, b = j + dj;
      if ((di === 0 && dj === 0) || a < 0 || b < 0 || a >= cols || b >= rows) continue;
      const q = seeds[b * cols + a];
      const mx = (at.x + q.x) / 2, my = (at.y + q.y) / 2, nx = q.x - at.x, ny = q.y - at.y;
      const side = (p: Pt) => (p.x - mx) * nx + (p.y - my) * ny;
      const next: Pt[] = [];
      poly.forEach((p, n) => {
        const e = poly[(n + 1) % poly.length], sp = side(p), se = side(e);
        if (sp <= 0) next.push(p);
        if (sp * se < 0) next.push(lerpPt(p, e, sp / (sp - se)));
      });
      poly = next;
    }
    return { at, poly: poly.map((p) => fit(f, p, 0)) };
  });
}

function polyPath(ctx: PaintContext, pts: readonly Pt[]): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

/** Loose glitter: tiny square flakes scattered where `weight` says, thinning at its edge. */
function glitterDust(ctx: PaintContext, f: FaceFrame, n: number, rand: () => number, colors: readonly string[], weight: (p: Pt) => number, size = 1): void {
  const E = f.eyeSpan;
  for (let i = 0; i < n; i++) {
    const p = { x: f.sideL.x + rand() * (f.sideR.x - f.sideL.x), y: f.foreheadTop.y + rand() * (f.chin.y - f.foreheadTop.y) };
    const keep = rand(), r = E * (0.003 + rand() ** 4 * 0.0085) * size, turn = rand() * 3;
    if (weight(p) <= keep) continue;
    ctx.fillStyle = colors[i % colors.length];
    withTransform(ctx, p, turn, () => ctx.fillRect(-r, -r, r * 2, r * 2));
  }
}

/** A cut stone: a dark ring, eight facets that each catch a different colour, and a split table. */
function gem(ctx: PaintContext, pen: Pen, i: number, p: Pt, r: number, rand: () => number): void {
  const facet = (a: number, b: number, l: number) => {
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + Math.cos(a) * r * l, p.y + Math.sin(a) * r * l);
    ctx.lineTo(p.x + Math.cos(b) * r * l, p.y + Math.sin(b) * r * l);
    ctx.closePath();
    ctx.fill();
  };
  const turn = rand() * 0.8;
  const at = (k: number) => turn + (k / 8) * Math.PI * 2;
  ctx.fillStyle = pen.tone(i, '#1b2233', 0.7);
  dot(ctx, p, r);
  ctx.fill();
  const fire = ['#1d3a78', '#ffffff', '#7fd4ff', '#2a3350', '#ffffff', '#ff9fd8', '#24406e', '#ffe2a0'];
  for (let k = 0; k < 8; k++) {
    ctx.fillStyle = pen.tone(i, fire[k], 0.5 + rand() * 0.25);
    facet(at(k), at(k + 1), 0.92);
  }
  for (let k = 0; k < 8; k++) {
    ctx.fillStyle = pen.tone(i, k < 3 ? '#ffffff' : k < 6 ? '#5f7fb4' : '#cfe0ff', 0.6);
    facet(at(k + 0.5), at(k + 1.5), 0.52);
  }
  if (!pen.ink) return;
  ctx.fillStyle = '#ffffff';
  glint(ctx, { x: p.x - r * 0.34, y: p.y - r * 0.38 }, r * 0.62, 0.3);
}

/** Light bleeding into the skin round a lamp or a crack. */
function halo(ctx: PaintContext, p: Pt, r: number, color: string, alpha = 0.55): void {
  softBlob(ctx, p, r, r, color, alpha, 12);
}

/* ── party ──────────────────────────────────────────────────────────── */

/** Molten gold poured over the brow. Rest: it has run as far as the eyes. React: the whole face. */
export const midasGold: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x601d);
  const gold = c(colors, 0, '#e8b23a');
  soft(ctx, gold, edge(f, 0.4));
  ctx.fillStyle = gold;
  if (coat === 'react') {
    ctx.fillRect(0, 0, f.size, f.size);
    hard(ctx);
    if (!pen.ink) return;
    for (let i = 0; i < 90; i++) {
      const p = { x: f.sideL.x + rand() * (f.sideR.x - f.sideL.x), y: f.foreheadTop.y + rand() * (f.chin.y - f.foreheadTop.y) };
      softBlob(ctx, fit(f, p, E * 0.21), E * (0.05 + rand() * 0.16), E * (0.03 + rand() * 0.07), i % 2 ? '#fff1b8' : '#8a5a12', 0.2, 6, rand() * 3);
    }
    return;
  }
  // The poured edge: runs of different lengths, each ending in a hanging bead.
  const x0 = Math.max(0, f.sideL.x - E * 0.05), x1 = Math.min(f.size, f.sideR.x + E * 0.05), n = 23;
  const top = 0;
  const runs = Array.from({ length: n }, (_, i) => {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0);
    const mid = Math.abs(x - f.browMid.x) / E;
    const long = i % 4 === 1 ? 0.12 + rand() * 0.26 : rand() * 0.12 - 0.05;
    // Over the eyes it stops at the brow; down the nose and the temples it runs on.
    const cap = mid < 0.09 ? 0.44 : mid > 0.62 ? 0.62 : 0.075;
    return { x, y: f.browMid.y - E * 0.16 + E * Math.min(cap, long * (mid < 0.09 || mid > 0.62 ? 2 : 1)), w: ((x1 - x0) / n) * (0.36 + rand() * 0.16) };
  });
  ctx.beginPath();
  ctx.moveTo(x0, top);
  runs.forEach((r, i) => {
    const up = f.browMid.y - E * (0.2 + (i % 2) * 0.03);
    const l = x0 + (i / n) * (x1 - x0);
    ctx.lineTo(l, up);
    ctx.bezierCurveTo(r.x - r.w, up, r.x - r.w * 0.8, up, r.x - r.w * 0.8, r.y - r.w);
    ctx.bezierCurveTo(r.x - r.w * 1.05, r.y + r.w, r.x + r.w * 1.05, r.y + r.w, r.x + r.w * 0.8, r.y - r.w);
    ctx.bezierCurveTo(r.x + r.w * 0.8, up, r.x + r.w, up, x0 + ((i + 1) / n) * (x1 - x0), up);
  });
  ctx.lineTo(x1, top);
  ctx.closePath();
  ctx.fill();
  // Splashes: gold leaf that landed on the cheekbones, thickest in the middle.
  for (const s of SIDES) {
    const k = sided(f, s);
    for (let i = 0; i < 26; i++) {
      const a = rand() * 6.28, d = rand() ** 1.6 * 0.24;
      ellipseAt(ctx, shift(f, k.cheekbone, k.out * 0.02 + Math.cos(a) * d * 1.2, -0.03 + Math.sin(a) * d * 0.7), E * (0.006 + rand() ** 2 * 0.032) * (1.2 - d * 3), E * (0.005 + rand() ** 2 * 0.022) * (1.2 - d * 3), rand() * 3);
      ctx.fill();
    }
  }
  hard(ctx);
  if (!pen.ink) return;
  for (const r of runs) {
    ctx.fillStyle = 'rgba(255,246,206,0.85)';
    ellipseAt(ctx, { x: r.x - r.w * 0.3, y: r.y - r.w * 0.7 }, r.w * 0.16, r.w * 0.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,72,8,0.35)';
    ellipseAt(ctx, { x: r.x + r.w * 0.45, y: r.y - r.w * 0.5 }, r.w * 0.16, r.w * 0.6);
    ctx.fill();
  }
};

/** Festival gems: a sweep of cut stones under each eye over a bed of loose glitter. */
export const festivalGems: LiveDraw = (ctx, f, colors, _coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x6e35);
  const beds = SIDES.map((s) => { const k = sided(f, s); return { at: shift(f, lerpPt(k.eyeBot, k.cheekbone, 0.5), k.out * 0.03, 0.02), r: 0.27, sx: 1.5 }; });
  const lids = SIDES.map((s) => { const k = sided(f, s); return { at: shift(f, k.eyeTop, k.out * 0.05, -0.05), r: 0.12, sx: 1.9 }; });
  glitterDust(ctx, f, 15000, rand, [c(colors, 0, '#ff8ad4'), pen.tone(0, '#ffffff', 0.5), c(colors, 1, '#8fe3ff'), pen.tone(1, '#ffffff', 0.4)],
    (p) => Math.max(inside(f, beds, p) * 1.25, inside(f, lids, p) * 1.6));
  for (const s of SIDES) {
    const k = sided(f, s), o = k.out;
    const arc = flowPts([shift(f, k.eyeInner, o * 0.0, 0.12), shift(f, k.eyeBot, 0, 0.145), shift(f, k.eyeOuter, o * 0.03, 0.12), shift(f, k.eyeOuter, o * 0.17, -0.02), shift(f, k.eyeOuter, o * 0.23, -0.18)], 10);
    const size = [0.018, 0.024, 0.032, 0.04, 0.046, 0.04, 0.032, 0.025, 0.019];
    size.forEach((r, i) => gem(ctx, pen, i % 3 === 1 ? 1 : 2, arc[Math.round((i / (size.length - 1)) * (arc.length - 1))], E * r, rand));
    // Three tears falling from the arc.
    for (const [dx, dy, r] of [[-0.02, 0.26, 0.03], [0.02, 0.36, 0.022], [0.0, 0.44, 0.015]] as const) gem(ctx, pen, 2, shift(f, k.eyeBot, o * (dx + 0.04), dy), E * r, rand);
  }
  gem(ctx, pen, 1, shift(f, f.browMid, 0, -0.12), E * 0.04, rand);
  for (const [dx, dy, r] of [[-0.07, -0.15, 0.022], [0.07, -0.15, 0.022], [0, -0.22, 0.024], [0, -0.035, 0.018]] as const) gem(ctx, pen, 2, shift(f, f.browMid, dx, dy), E * r, rand);
};

/** Deep space across the eyes. React: the stars burn and the constellations join up. */
export const galaxyVeil: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x9a1a);
  const star = c(colors, 2, '#fff4d6');
  // A band from temple to temple, dipping over the nose.
  const band = (p: Pt): number => {
    const x = (p.x - f.browMid.x) / E;
    const mid = f.eyeBotL.y + E * (0.02 + 0.05 * Math.cos(x * 5) - 0.16 * x * x);
    return 1 - Math.abs(p.y - mid) / (E * (0.24 + 0.16 * Math.abs(x)));
  };
  const spot = (): Pt => ({ x: f.sideL.x + rand() * (f.sideR.x - f.sideL.x), y: f.foreheadTop.y + rand() * (f.chin.y - f.foreheadTop.y) });
  if (coat === 'rest') {
    const clouds: [number, string, number, number][] = [[260, '#0a0a2e', 0.42, 0.13], [150, c(colors, 0, '#7b3cff'), 0.34, 0.11], [110, c(colors, 1, '#ff4fa8'), 0.24, 0.09], [46, pen.tone(1, '#ffffff', 0.55), 0.2, 0.05]];
    clouds.forEach(([n, col, alpha, r], layer) => {
      for (let i = 0; i < n; i++) {
        const p = spot(), k = band(p) - layer * 0.16, size = 0.5 + rand(), turn = rand() * 3;
        // The material map stays clear of the cloud: it is pigment, only its stars shine.
        if (k < 0.05 || (!pen.ink && layer > 0)) continue;
        softBlob(ctx, fit(f, p, E * r * size * 1.5), E * r * size * 1.5, E * r * size * 0.8, pen.ink ? col : '#000000', alpha * Math.min(1, k * 2.4), 14, turn);
      }
    });
    glitterDust(ctx, f, 5200, rand, [star], (p) => band(p) * 0.6, 0.75);
    return;
  }
  // The guest's own stars: bright, with light round them, joined by fine lines.
  const pts: Pt[] = [];
  for (let i = 0; i < 900 && pts.length < 30; i++) {
    const p = spot();
    if (band(p) > 0.12 && eyeD(f, p) > 0.17 && pts.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > E * 0.13)) pts.push(p);
  }
  ctx.strokeStyle = pen.tone(0, '#ffffff', 0.72);
  ctx.lineWidth = E * 0.0065;
  ctx.globalAlpha = 0.8;
  for (const p of pts) {
    const near = pts.filter((q) => q.x > p.x).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (near && Math.hypot(near.x - p.x, near.y - p.y) < E * 0.3) { polylinePath(ctx, [p, near]); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  pts.forEach((p, i) => {
    halo(ctx, p, E * (i % 4 === 0 ? 0.085 : 0.05), i % 2 ? c(colors, 1, '#ff4fa8') : c(colors, 0, '#7b3cff'), 0.7);
    ctx.fillStyle = star;
    dot(ctx, p, E * (i % 4 === 0 ? 0.016 : 0.01));
    ctx.fill();
    if (i % 4 === 0) glint(ctx, p, E * 0.06);
  });
  glitterDust(ctx, f, 5200, rand, [star], (p) => band(p) * 1.1, 0.8);
};

/** Cooling rock over embers. React: it cracks open and burns, right across the face. */
export const moltenLava: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x1a7a);
  const lit = coat === 'react';
  const wings = winged(f, 0.34);
  const cells = crackedCells(f, E * 0.115, rand);
  const heat = lit ? c(colors, 1, '#ff7a1a') : pen.tone(1, '#3a0d04', 0.55);
  for (const { at, poly } of cells) {
    const jag = rand() * 0.3, tone = rand(), hot = rand();
    const depth = lit ? 1.02 - faceD(f, at) : inside(f, wings, at) - jag * 0.7;
    if (depth <= 0 || onLips(f, at, 1.15) || (lit && eyeD(f, at) < 0.13)) continue;
    // Embers first, then the plate that has shrunk back from its neighbours.
    ctx.fillStyle = heat;
    if (lit) soft(ctx, c(colors, 1, '#ff7a1a'), edge(f, 1.2));
    polyPath(ctx, poly);
    ctx.fill();
    hard(ctx);
    const gap = lit ? 0.14 + hot * 0.12 : 0.07 + hot * 0.08;
    const plate = poly.map((p) => lerpPt(p, at, gap));
    if (lit) {
      ctx.fillStyle = pen.tone(2, '#ffffff', 0.1);
      polyPath(ctx, poly.map((p) => lerpPt(p, at, gap * 0.45)));
      ctx.fill();
      ctx.fillStyle = heat;
      polyPath(ctx, poly.map((p) => lerpPt(p, at, gap * 0.72)));
      ctx.fill();
    }
    ctx.fillStyle = pen.tone(0, tone > 0.5 ? '#6b625e' : '#050404', Math.abs(tone - 0.5) * 0.7);
    polyPath(ctx, plate);
    ctx.fill();
    if (!pen.ink) continue;
    // Rough stone: a lit upper edge and a few pits.
    ctx.strokeStyle = 'rgba(176,160,150,0.35)';
    ctx.lineWidth = E * 0.004;
    polylinePath(ctx, plate.filter((p) => p.y < at.y).sort((a, b) => a.x - b.x));
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.4)' : 'rgba(150,136,128,0.28)';
      dot(ctx, fit(f, { x: at.x + (rand() - 0.5) * E * 0.07, y: at.y + (rand() - 0.5) * E * 0.07 }, 0), E * (0.002 + rand() * 0.005));
      ctx.fill();
    }
  }
};

/* ── holiday ────────────────────────────────────────────────────────── */

/** One frost fern: a bending stem whose side shoots carry their own shoots. */
function fern(ctx: PaintContext, from: Pt, angle: number, len: number, bend: number, w: number, rand: () => number, depth = 2): void {
  const pts: Pt[] = [];
  const n = 9;
  let p = from, a = angle;
  for (let i = 0; i <= n; i++) {
    pts.push(p);
    a += bend / n;
    p = { x: p.x + Math.cos(a) * (len / n), y: p.y + Math.sin(a) * (len / n) };
  }
  ribbonPath(ctx, pts, (t) => w * (1.1 - t));
  ctx.fill();
  if (depth === 0) return;
  for (let i = 1; i < n; i++) {
    const t = i / n, dir = angle + bend * t;
    for (const side of [-1, 1]) fern(ctx, pts[i], dir + side * (0.95 + rand() * 0.12), len * (depth === 2 ? 0.46 : 0.34) * (1.12 - t) * (0.8 + rand() * 0.4), -side * 0.3, w * 0.55, rand, depth - 1);
  }
}

/** Frost at the temples. React: ice races in across the whole face. */
export const jackFrost: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0xf205);
  const ice = c(colors, 0, '#e9f7ff'), blue = c(colors, 1, '#7cc4ee');
  const lit = coat === 'react';
  for (const s of SIDES) {
    const k = sided(f, s), o = k.out;
    const inward = o > 0 ? Math.PI : 0;
    // A cold bloom under the crystals.
    if (pen.ink) {
      softBlob(ctx, fit(f, shift(f, k.eyeOuter, o * 0.24, -0.08), E * (lit ? 0.44 : 0.36)), E * (lit ? 0.4 : 0.32), E * (lit ? 0.44 : 0.36), blue, lit ? 0.62 : 0.5, 16);
      if (lit) softBlob(ctx, fit(f, shift(f, k.cheek, 0, 0.12), E * 0.42), E * 0.42, E * 0.36, blue, 0.5, 14);
    }
    const roots: [Pt, number, number, number][] = lit
      ? [
        [shift(f, k.side, 0, 0.04), inward + o * -0.25, 0.62, o * 0.35], [shift(f, k.side, -o * 0.02, 0.26), inward + o * 0.1, 0.6, o * -0.3],
        [shift(f, k.jaw, 0, 0), inward + o * 0.45, 0.62, o * 0.25], [shift(f, k.chinSide, 0, 0.02), inward + o * 1.1, 0.46, o * -0.4],
        [shift(f, k.temple, 0, 0), inward - o * 0.1, 0.6, o * -0.35], [shift(f, f.foreheadTop, o * 0.2, 0.02), Math.PI / 2 + o * 0.25, 0.42, o * -0.3],
      ]
      : [
        [shift(f, k.side, -o * 0.01, -0.1), inward + o * 0.5, 0.36, o * -0.4], [shift(f, k.temple, 0, 0.05), inward - o * 0.25, 0.4, o * -0.5],
        [shift(f, k.side, -o * 0.02, 0.12), inward - o * 0.15, 0.3, o * 0.5],
      ];
    ctx.fillStyle = ice;
    soft(ctx, blue, edge(f, 0.5));
    for (const [at, a, len, bend] of roots) fern(ctx, at, a, E * len, bend, E * 0.013, rand);
    hard(ctx);
  }
  const wings = winged(f, 0.36);
  glitterDust(ctx, f, lit ? 9000 : 4200, rand, [c(colors, 2, '#ffffff'), ice, blue], (p) => (onLips(f, p) ? 0 : lit ? 0.75 : inside(f, wings, p) * 1.2), 0.75);
  // Hoarfrost on the brows and lashes.
  for (const s of SIDES) {
    const k = sided(f, s);
    const brow = flowPts([shift(f, k.eyeInner, 0, -0.2), k.brow, k.browOuter], 14);
    ctx.fillStyle = c(colors, 2, '#ffffff');
    for (let i = 0; i < (lit ? 90 : 48); i++) {
      const b = brow[Math.floor(rand() * brow.length)];
      dot(ctx, { x: b.x + (rand() - 0.5) * E * 0.05, y: b.y + (rand() - 0.5) * E * 0.045 }, E * (0.003 + rand() * 0.006));
      ctx.fill();
    }
  }
};

/** Evergreen round the eyes, hung with lamps. React: somebody finds the switch. */
export const lightTheTree: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x7ee5);
  const bough = SIDES.map((s) => {
    const k = sided(f, s), o = k.out;
    return flowPts([shift(f, f.browMid, o * 0.03, -0.17), shift(f, k.brow, 0, -0.1), shift(f, k.browOuter, o * 0.06, -0.06), shift(f, k.eyeOuter, o * 0.21, 0.02), shift(f, k.cheekbone, o * 0.0, 0.1), shift(f, k.cheekLow, o * 0.04, 0.1)], 14);
  });
  const lampAt = [6, 15, 24, 33, 42, 51, 60, 67];
  const lampSpot = (path: Pt[], n: number, j: number): Pt => {
    const p = path[Math.min(path.length - 1, n)];
    return { x: p.x + (j % 2 ? 0.024 : -0.02) * E, y: p.y + (j % 2 ? 0.03 : -0.012) * E };
  };
  const star = shift(f, f.browMid, 0, -0.27);
  const tones = [c(colors, 1, '#ffc65a'), c(colors, 2, '#e02338')];
  if (coat === 'rest') {
    for (const path of bough) {
      path.forEach((p, i) => {
        const taper = Math.min(1, (path.length - i) / 14 + 0.35);
        const q = path[Math.min(path.length - 1, i + 1)], dir = Math.atan2(q.y - p.y, q.x - p.x);
        for (let n = 0; n < 15; n++) {
          const side = n % 2 ? 1 : -1, a = dir + side * (0.45 + rand() * 0.85), len = E * (0.045 + rand() * 0.05) * taper, v = rand();
          const from = { x: p.x + (rand() - 0.5) * E * 0.02, y: p.y + (rand() - 0.5) * E * 0.02 };
          ctx.fillStyle = v > 0.6 ? pen.tone(0, '#9fd6a0', (v - 0.6) * 1.1) : pen.tone(0, '#04160c', (0.6 - v) * 0.95);
          ribbonPath(ctx, [from, { x: from.x + Math.cos(a) * len * 0.5, y: from.y + Math.sin(a) * len * 0.5 }, { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }], (t) => E * 0.0085 * (1 - t * 0.8));
          ctx.fill();
        }
      });
      lampAt.forEach((n, j) => {
        const p = lampSpot(path, n, j), r = E * 0.021;
        ctx.fillStyle = pen.tone(j % 2 ? 1 : 2, '#241a1a', 0.35);
        dot(ctx, p, r);
        ctx.fill();
        if (pen.ink) { ctx.fillStyle = 'rgba(255,255,255,0.75)'; dot(ctx, { x: p.x - r * 0.3, y: p.y - r * 0.35 }, r * 0.2); ctx.fill(); }
      });
    }
    ctx.fillStyle = pen.tone(1, '#5a3a08', 0.3);
    withTransform(ctx, star, 0, () => { starPath(ctx, E * 0.095, E * 0.042, 5); ctx.fill(); });
    return;
  }
  bough.forEach((path) => lampAt.forEach((n, j) => {
    const p = lampSpot(path, n, j), col = tones[(j + 1) % 2];
    halo(ctx, p, E * 0.13, col, 0.75);
    ctx.fillStyle = col;
    dot(ctx, p, E * 0.026);
    ctx.fill();
    ctx.fillStyle = pen.tone(j % 2 ? 1 : 2, '#ffffff', 0.82);
    dot(ctx, p, E * 0.014);
    ctx.fill();
  }));
  halo(ctx, star, E * 0.24, tones[0], 0.85);
  ctx.fillStyle = pen.tone(1, '#ffffff', 0.45);
  withTransform(ctx, star, 0, () => { starPath(ctx, E * 0.1, E * 0.044, 5); ctx.fill(); });
  ctx.fillStyle = pen.tone(1, '#ffffff', 0.85);
  withTransform(ctx, star, 0, () => { starPath(ctx, E * 0.052, E * 0.024, 5); ctx.fill(); });
};

/** A knitted yoke, one stitch a character: `.` ground, `o` motif, `+` accent. Reads left-right, 18 wide. */
const KNIT = [
  '++++++++++++++++++',
  '..................',
  'o..o..o..o..o..o..',
  '.o.....ooo.....o..',
  'ooo...o.o.o...ooo.',
  '.o..o..ooo..o..o..',
  '...ooooo+ooooo....',
  '.o..o..ooo..o..o..',
  'ooo...o.o.o...ooo.',
  '.o.....ooo.....o..',
  'o..o..o..o..o..o..',
  '..................',
  '++++++++++++++++++',
] as const;

/** A Fair Isle jumper across the cheeks and nose, every stitch its own pair of strands. */
export const nordicKnit: LiveDraw = (ctx, f, colors, _coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x4a17);
  const w = E * 0.036, h = E * 0.033;
  const cx = f.noseTip.x, top = f.eyeBotL.y + E * 0.1;
  const half = Math.ceil((f.sideR.x - cx) / w);
  const slot = { '.': 0, o: 1, '+': 2 } as const;
  KNIT.forEach((row, j) => {
    for (let i = -half; i <= half; i++) {
      const ch = row[((i + 8) % 18 + 18) % 18] as keyof typeof slot;
      // The rows lift towards the ears, the way fabric lies over a cheek.
      const x = cx + i * w, y = top + j * h - E * 0.13 * ((x - cx) / (E * 0.75)) ** 2;
      if (onLips(f, { x, y }, 1.12) || x < w * 0.6 || x > f.size - w * 0.6) continue;
      const v = rand();
      for (const side of [-1, 1]) withTransform(ctx, { x: x + side * w * 0.23, y }, side * -0.42, () => {
        if (pen.ink) {
          ctx.fillStyle = pen.tone(slot[ch], '#140c0c', 0.55);
          ellipseAt(ctx, { x: 0, y: h * 0.07 }, w * 0.29, h * 0.74);
          ctx.fill();
        }
        ctx.fillStyle = v > 0.5 ? pen.tone(slot[ch], '#ffffff', (v - 0.5) * 0.22) : pen.tone(slot[ch], '#140c0c', (0.5 - v) * 0.3);
        ellipseAt(ctx, { x: 0, y: 0 }, w * 0.24, h * 0.66);
        ctx.fill();
        if (!pen.ink) return;
        // The yarn's twist.
        ctx.strokeStyle = pen.tone(slot[ch], '#ffffff', 0.4);
        ctx.lineWidth = w * 0.045;
        ctx.globalAlpha = 0.7;
        polylinePath(ctx, [{ x: -w * 0.12, y: h * 0.2 }, { x: w * 0.1, y: -h * 0.12 }]);
        ctx.stroke();
        polylinePath(ctx, [{ x: -w * 0.1, y: -h * 0.12 }, { x: w * 0.08, y: -h * 0.42 }]);
        ctx.stroke();
        ctx.globalAlpha = 1;
      });
    }
  });
};

/* ── New Year ───────────────────────────────────────────────────────── */

/** Roman numerals as strokes in a 1×1 box: I, V and X are all a clock needs. */
const ROMAN = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'] as const;
function numeral(ctx: PaintContext, text: string, h: number, w: number): void {
  const widths = [...text].map((ch) => (ch === 'I' ? 0.3 : 0.72) * h);
  let x = -widths.reduce((s, v) => s + v, 0) / 2;
  ctx.lineWidth = w;
  [...text].forEach((ch, i) => {
    const a = x + widths[i] * 0.12, b = x + widths[i] * 0.88, m = x + widths[i] / 2, y = h / 2;
    ctx.beginPath();
    if (ch === 'I') { ctx.moveTo(m, -y); ctx.lineTo(m, y); }
    else if (ch === 'V') { ctx.moveTo(a, -y); ctx.lineTo(m, y); ctx.lineTo(b, -y); }
    else { ctx.moveTo(a, -y); ctx.lineTo(b, y); ctx.moveTo(b, -y); ctx.lineTo(a, y); }
    ctx.stroke();
    x += widths[i];
  });
}

/** A painted firework: thin rays thickening to a bright head, in two rings. */
function burstRays(ctx: PaintContext, f: FaceFrame, at: Pt, r: number, n: number, col: string, head: string, rand: () => number): void {
  halo(ctx, at, r * 0.8, col, 0.5);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.16, l = r * (i % 2 ? 0.62 : 1) * (0.86 + rand() * 0.2);
    const tip = { x: at.x + Math.cos(a) * l, y: at.y + Math.sin(a) * l + r * 0.08 };
    ctx.fillStyle = col;
    ribbonPath(ctx, [lerpPt(at, tip, 0.2), lerpPt(at, tip, 0.6), tip], (t) => f.eyeSpan * 0.009 * t);
    ctx.fill();
    ctx.fillStyle = head;
    dot(ctx, tip, f.eyeSpan * 0.008);
    ctx.fill();
  }
}

/** Five to midnight round one eye. React: twelve strikes and the sky goes up. */
export const midnightClock: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x2400);
  const lit = coat === 'react';
  const at = shift(f, eyeCentre(f, 'R'), 0.01, -0.005), R = E * 0.345;
  const gold = c(colors, 1, '#e6b64a');
  // The dial: midnight enamel between two gold rings.
  ctx.fillStyle = c(colors, 0, '#0d1638');
  soft(ctx, c(colors, 0, '#0d1638'), edge(f, 0.8));
  dot(ctx, at, R);
  ctx.fill();
  hard(ctx);
  if (pen.ink) { softBlob(ctx, shift(f, at, -0.06, -0.08), R * 0.9, R * 0.8, '#3a55b8', lit ? 0.75 : 0.45, 14); }
  ctx.strokeStyle = gold;
  for (const [r, w] of [[1, 0.03], [0.93, 0.007], [0.6, 0.012]] as const) { ctx.lineWidth = E * w; dot(ctx, at, R * r); ctx.stroke(); }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, r0 = i % 5 ? 0.9 : 0.87;
    ctx.lineWidth = E * (i % 5 ? 0.0035 : 0.008);
    polylinePath(ctx, [{ x: at.x + Math.cos(a) * R * r0, y: at.y + Math.sin(a) * R * r0 }, { x: at.x + Math.cos(a) * R * 0.93, y: at.y + Math.sin(a) * R * 0.93 }]);
    ctx.stroke();
  }
  ROMAN.forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    withTransform(ctx, { x: at.x + Math.cos(a) * R * 0.745, y: at.y + Math.sin(a) * R * 0.745 }, a + Math.PI / 2, () => numeral(ctx, n, R * 0.17, E * 0.0065));
  });
  // The hands start clear of the lashes, so the eye itself is the spindle.
  const hand = (hours: number, r1: number, w: number) => {
    const a = (hours / 12) * Math.PI * 2 - Math.PI / 2;
    const p = (r: number) => ({ x: at.x + Math.cos(a) * R * r, y: at.y + Math.sin(a) * R * r });
    ctx.fillStyle = pen.tone(1, '#ffffff', lit ? 0.65 : 0.4);
    ribbonPath(ctx, [p(0.3), p(0.3 + (r1 - 0.3) * 0.55), p(r1)], (t) => E * w * (t < 0.55 ? 0.5 + t : 1.9 * (1 - t) + 0.05));
    ctx.fill();
  };
  hand(lit ? 12 : 11, 0.88, 0.03);
  hand(lit ? 0 : 11.92, 0.66, 0.042);
  const L = sided(f, 'L');
  const stars: [Pt, number][] = [[shift(f, L.eyeOuter, -0.13, -0.16), 0.075], [shift(f, L.cheekbone, 0.0, -0.02), 0.052], [shift(f, L.browOuter, 0.1, -0.2), 0.042], [shift(f, L.cheek, -0.02, 0.1), 0.032], [shift(f, f.browMid, -0.06, -0.24), 0.034]];
  if (!lit) {
    // Star dust drifting off the other cheek.
    ctx.fillStyle = gold;
    for (const [p, r] of stars) glint(ctx, p, E * r, 0);
    const trail: Blob[] = [{ at: shift(f, L.cheekbone, 0.02, -0.02), r: 0.3 }, { at: shift(f, L.eyeOuter, -0.12, -0.14), r: 0.22 }];
    glitterDust(ctx, f, 4200, rand, [gold, pen.tone(1, '#ffffff', 0.5)], (p) => inside(f, trail, p) * 0.9, 0.85);
    return;
  }
  const spark = c(colors, 2, '#ff5d8f');
  const show: [Pt, number, number][] = [[shift(f, L.eyeOuter, -0.13, -0.14), 0.27, 0], [shift(f, L.cheek, -0.02, 0.06), 0.22, 1], [shift(f, f.cheekLowR, 0.02, 0.02), 0.2, 1], [shift(f, f.jawR, -0.12, -0.06), 0.2, 1], [shift(f, f.foreheadMid, 0.3, 0.05), 0.13, 0]];
  for (const [p, r, k] of show) burstRays(ctx, f, p, E * r, 26, k ? spark : gold, pen.tone(k ? 2 : 1, '#ffffff', 0.7), rand);
  glitterDust(ctx, f, 6500, rand, [gold, spark, pen.tone(1, '#ffffff', 0.6)], (p) => (onLips(f, p) || Math.hypot(p.x - at.x, p.y - at.y) < R ? 0 : 0.35), 0.85);
};

/** A bubble of champagne: a gold rim, a clear middle and two reflections. */
function fizz(ctx: PaintContext, pen: Pen, p: Pt, r: number): void {
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = pen.tone(1, '#ffffff', 0);
  dot(ctx, p, r);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = pen.tone(0, '#fff6dc', 0.4);
  ctx.lineWidth = Math.max(r * 0.2, 0.6);
  dot(ctx, p, r * 0.9);
  ctx.stroke();
  if (pen.ink) {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ellipseAt(ctx, { x: p.x - r * 0.36, y: p.y - r * 0.38 }, r * 0.23, r * 0.13, -0.7);
    ctx.fill();
    dot(ctx, { x: p.x + r * 0.4, y: p.y + r * 0.42 }, r * 0.08);
    ctx.fill();
  }
  ctx.restore();
}

/** Champagne rising up both cheeks. React: the cork is out. */
export const champagnePop: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0xc0c0);
  const lit = coat === 'react';
  for (const s of SIDES) {
    const k = sided(f, s), o = k.out;
    const rise = flowPts([shift(f, k.jaw, -o * 0.06, 0.02), shift(f, k.cheekLow, o * 0.02, 0), shift(f, k.cheekbone, -o * 0.04, 0), shift(f, k.eyeOuter, o * 0.2, -0.04), shift(f, k.temple, -o * 0.08, 0.02)], 16);
    // Torn gold leaf pressed along the cheekbone, where the light finds it.
    ctx.fillStyle = c(colors, 0, '#e8b84a');
    const bone = flowPts([shift(f, k.cheek, 0, -0.06), shift(f, k.cheekbone, -o * 0.05, -0.03), shift(f, k.eyeOuter, o * 0.2, 0.06)], 12);
    for (let i = 0; i < (lit ? 150 : 95); i++) {
      const t = rand(), q = bone[Math.floor(t * (bone.length - 1))], far = (rand() + rand() - 1) * (0.03 + 0.07 * Math.sin(Math.PI * t));
      const r = E * (0.006 + rand() ** 2 * 0.034) * (1.15 - Math.abs(far) * 7), n = 5 + Math.floor(rand() * 3), turn = rand() * 6.28;
      polyPath(ctx, Array.from({ length: n }, (_, j) => {
        const a = turn + (j / n) * Math.PI * 2, l = r * (0.55 + rand() * 0.6);
        return { x: q.x + (rand() - 0.5) * E * 0.004 + Math.cos(a) * l * 1.35, y: q.y + far * E + Math.sin(a) * l };
      }));
      ctx.fill();
    }
    const placed: { p: Pt; r: number }[] = [];
    const want = lit ? 170 : 74;
    for (let i = 0; i < want * 9 && placed.length < want; i++) {
      const t = rand(), q = rise[Math.floor(t * (rise.length - 1))];
      const spread = E * (lit ? 0.26 : 0.09 + t * 0.06);
      const p = { x: q.x + (rand() + rand() - 1) * spread, y: q.y + (rand() + rand() - 1) * spread };
      const r = E * (0.008 + rand() ** 2 * (0.02 + t * 0.044));
      if (eyeD(f, p) < 0.15 || onLips(f, p, 1.1) || placed.some((b) => Math.hypot(b.p.x - p.x, b.p.y - p.y) < (b.r + r) * 1.02)) continue;
      placed.push({ p, r });
      fizz(ctx, pen, p, r);
    }
  }
  const mist: Blob[] = winged(f, 0.34);
  glitterDust(ctx, f, lit ? 11000 : 2600, rand, [c(colors, 2, '#fff1c4'), c(colors, 0, '#e8b84a')], (p) => (onLips(f, p) ? 0 : lit ? 0.5 : inside(f, mist, p) * 0.7), 0.8);
};

/* ── travel ─────────────────────────────────────────────────────────── */

/** Dragon skin: overlapping scales with gold rims. React: they close over the whole face. */
export const jadeScales: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0xd2a6);
  const lit = coat === 'react';
  const patches: Blob[] = [...winged(f, 0.33), { at: shift(f, f.browMid, 0, -0.2), r: 0.2, sx: 0.8 }, { at: shift(f, f.noseBridge, 0, 0), r: 0.13, sx: 0.7 }];
  const s = E * 0.062;
  const rows = Math.ceil((f.chin.y - f.foreheadTop.y) / (s * 0.82)) + 2;
  const cols = Math.ceil((f.sideR.x - f.sideL.x) / (s * 1.5)) + 2;
  // Bottom row first, so each scale lies over the one below it.
  for (let j = rows; j >= 0; j--) for (let i = -1; i <= cols; i++) {
    const p = { x: f.sideL.x + (i + (j % 2) / 2) * s * 1.5, y: f.foreheadTop.y + j * s * 0.82 };
    const v = rand(), stray = rand();
    const depth = lit ? 1.03 - faceD(f, p) : inside(f, patches, p) - stray * 0.22;
    if (depth <= 0 || onLips(f, p, 1.08)) continue;
    const k = s * (lit ? 1 : 0.55 + Math.min(0.45, depth * 1.6));
    const scale = (g: number) => {
      ctx.beginPath();
      ctx.moveTo(-k * 0.8 * g, -k * 0.55 * g);
      ctx.bezierCurveTo(-k * 0.92 * g, k * 0.35 * g, -k * 0.4 * g, k * 0.82 * g, 0, k * 1.02 * g);
      ctx.bezierCurveTo(k * 0.4 * g, k * 0.82 * g, k * 0.92 * g, k * 0.35 * g, k * 0.8 * g, -k * 0.55 * g);
      ctx.closePath();
    };
    withTransform(ctx, fit(f, p, k * 1.05), (p.x - f.noseTip.x) / E * 0.25, () => {
      if (pen.ink) { ctx.fillStyle = 'rgba(2,20,16,0.55)'; ctx.translate(0, k * 0.1); scale(1.05); ctx.fill(); ctx.translate(0, -k * 0.1); }
      ctx.fillStyle = pen.tone(1, v > 0.5 ? '#fff3c4' : '#7a4d08', Math.abs(v - 0.5) * 0.6);
      scale(1);
      ctx.fill();
      ctx.fillStyle = v > 0.55 ? pen.tone(0, '#c8ffe6', (v - 0.55) * 0.9) : pen.tone(0, '#02251d', (0.55 - v) * 0.95);
      scale(0.86);
      ctx.fill();
      if (pen.ink) {
        ctx.fillStyle = pen.tone(0, '#eafff6', 0.62);
        ctx.globalAlpha = 0.55;
        ellipseAt(ctx, { x: -k * 0.2, y: k * 0.34 }, k * 0.34, k * 0.12, 0.62);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    });
  }
  if (!lit) return;
  // Fire behind the scales, up from the throat.
  for (let i = 0; i < 26; i++) {
    const p = shift(f, f.mouthBottom, (rand() - 0.5) * 0.7, 0.02 + rand() * 0.34);
    if (onLips(f, p, 1.15)) continue;
    halo(ctx, p, E * (0.05 + rand() * 0.06), c(colors, 2, '#ff8a2b'), 0.42);
  }
};

/** A night sea on the cheeks. React: the waves light up blue, the way they do off Ha Long Bay. */
export const oceanGlow: LiveDraw = (ctx, f, colors, coat, mode) => {
  const E = f.eyeSpan, pen = penFor(colors, mode), rand = rng(0x0cea);
  const lit = coat === 'react';
  const glow = c(colors, 1, '#2ff3ff');
  for (const s of SIDES) {
    const k = sided(f, s), o = k.out;
    for (let w = 0; w < 6; w++) {
      // Each swell runs from beside the nose out to the ear, cresting under the eye.
      const y = w * 0.082;
      const crest = flowPts([shift(f, k.eyeInner, o * (0.02 + (w % 3) * 0.06), 0.2 + y * 1.05), shift(f, k.eyeBot, o * 0.08, 0.2 + y), shift(f, k.eyeOuter, o * 0.1, 0.12 + y * 0.95), shift(f, k.eyeOuter, o * 0.32, -0.12 + y * 0.9)], 14)
        .map((p, i) => ({ x: p.x, y: p.y + Math.sin(i * 0.62 + w * 1.7) * E * 0.012 }));
      if (!lit) {
        ctx.fillStyle = w % 2 ? pen.tone(0, '#0b8a94', 0.42) : pen.tone(0, '#02101f', 0.25);
        ctx.globalAlpha = 0.94 - w * 0.07;
        ribbonPath(ctx, crest, (t) => E * 0.098 * Math.sin(Math.PI * Math.min(0.94, 0.01 + t)) ** 0.8);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      // Foam: a broken line of light along the crest.
      const line = crest.map((p) => ({ x: p.x, y: p.y - E * 0.034 }));
      if (lit) { ctx.save(); ctx.globalAlpha = 0.34; ctx.fillStyle = glow; ribbonPath(ctx, line, (t) => E * 0.075 * Math.sin(Math.PI * t)); ctx.fill(); ctx.restore(); soft(ctx, glow, edge(f, 1.6)); }
      ctx.fillStyle = lit ? pen.tone(1, '#ffffff', 0.55) : pen.tone(2, '#7fb7c4', 0.35);
      ribbonPath(ctx, line, (t) => E * (lit ? 0.015 : 0.008) * Math.sin(Math.PI * t) * (0.55 + 0.45 * Math.sin(t * 23 + w)));
      ctx.fill();
      hard(ctx);
    }
  }
  // Plankton: sparks thrown up by the swell.
  const sea: Blob[] = SIDES.flatMap((s) => { const k = sided(f, s); return [{ at: shift(f, k.cheekbone, -k.out * 0.1, 0.08), r: 0.42 }, { at: shift(f, k.eyeOuter, k.out * 0.16, -0.12), r: 0.27 }]; });
  glitterDust(ctx, f, lit ? 8000 : 3000, rand, [lit ? glow : pen.tone(1, '#0b3b55', 0.35), c(colors, 2, '#e8fbff')], (p) => (onLips(f, p) ? 0 : inside(f, sea, p) * (lit ? 0.9 : 0.55)), 0.75);
  if (!lit) return;
  for (let i = 0; i < 34; i++) {
    const b = sea[i % sea.length], a = rand() * 6.28, d = Math.sqrt(rand()) * b.r * 0.85;
    const p = shift(f, b.at, Math.cos(a) * d, Math.sin(a) * d);
    if (eyeD(f, p) < 0.14 || onLips(f, p, 1.1)) continue;
    halo(ctx, p, E * (0.02 + rand() * 0.035), glow, 0.8);
    ctx.fillStyle = pen.tone(1, '#ffffff', 0.8);
    dot(ctx, p, E * (0.004 + rand() * 0.006));
    ctx.fill();
  }
};
