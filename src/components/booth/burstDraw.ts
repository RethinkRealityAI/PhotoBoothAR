/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Drawing for the trigger-burst particles (lib/burstFx.ts owns the physics).
 * TriggerEffects calls `drawBurst` once per frame on its 720×1280 canvas.
 *
 * Every piece is a photograph of a real material: strips rendered offline
 * (scripts/fx-atlas → public/fx), coloured once per event colour
 * (lib/fxSprites.ts) and stamped with drawImage after that. Pieces close to the
 * lens use a softened copy (out of focus), fast ones are stamped twice along
 * their path (motion blur), and light is additive. Until the sheets arrive, or
 * when they cannot, simple shapes stand in, so a gesture always answers.
 */
import type { FxParticle } from '../../lib/burstFx';
import { FX_CELL, FX_SHEET_URLS, FX_STRIPS, parseRgb, stripCell, tintPixels, type FxSheet, type FxStrip, type FxStripId } from '../../lib/fxSprites';

type Ctx = CanvasRenderingContext2D;

/* ── sheets and strips ───────────────────────────────────────────────── */

const sheets = new Map<FxSheet, HTMLImageElement>();
const loading = new Map<FxSheet, Promise<void>>();

function loadSheet(id: FxSheet): Promise<void> {
  const had = loading.get(id);
  if (had) return had;
  const p = new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => { sheets.set(id, img); resolve(); };
    // Offline: forget it, so the next event page visit or gesture tries again.
    img.onerror = () => { loading.delete(id); resolve(); };
    img.src = FX_SHEET_URLS[id];
  });
  loading.set(id, p);
  return p;
}

/** Fetch the sheets a burst may need (idempotent). `festive` only when asked. */
export function preloadBurstArt(festive: boolean): Promise<unknown> {
  return Promise.all((['neutral', 'light', 'bubble', ...(festive ? ['festive' as const] : [])] as FxSheet[]).map(loadSheet));
}

/** Pixels a frame is kept at: small pieces never need the sheet's full 128. */
const KEEP: Partial<Record<FxStripId, number>> = { foil: 64, fleck: 32, ribbon: 96 };
interface Strip { img: HTMLCanvasElement; cell: number }
const strips = new Map<string, Strip>();
/** Colouring time left this frame, ms: a burst in five new colours must not stall one frame. */
let budgetMs = 0;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx | null] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/** Soften a strip by shrinking it hard and drawing it back up twice. */
function soften(src: Strip, frames: number): Strip {
  const step = (from: Strip, cell: number): Strip => {
    const [c, g] = makeCanvas(frames * cell, cell);
    if (g) {
      g.imageSmoothingQuality = 'high';
      for (let f = 0; f < frames; f++) g.drawImage(from.img, f * from.cell, 0, from.cell, from.cell, f * cell, 0, cell, cell);
    }
    return { img: c, cell };
  };
  return step(step(step(src, 32), 11), 40);
}

function strip(id: FxStripId, color: string, blur = false): Strip | null {
  const spec: FxStrip = FX_STRIPS[id];
  const key = `${id}:${spec.tint ? color : ''}:${blur ? 'b' : ''}`;
  const had = strips.get(key);
  if (had) return had;
  const sheet = sheets.get(spec.sheet);
  if (!sheet || budgetMs <= 0) return null;
  const t0 = performance.now();
  let out: Strip;
  if (blur) {
    const sharp = strip(id, color);
    if (sharp === null) return null;
    out = soften(sharp, spec.frames);
  } else {
    const cell = KEEP[id] ?? FX_CELL;
    const [c, g] = makeCanvas(spec.frames * cell, cell);
    if (!g) return null;
    g.imageSmoothingQuality = 'high';
    for (let f = 0; f < spec.frames; f++) {
      const at = stripCell(id, f);
      g.drawImage(sheet, at.x, at.y, FX_CELL, FX_CELL, f * cell, 0, cell, cell);
    }
    if (spec.tint) {
      const px = g.getImageData(0, 0, c.width, c.height);
      tintPixels(px.data, parseRgb(color), spec.tint);
      g.putImageData(px, 0, 0);
    }
    out = { img: c, cell };
  }
  strips.set(key, out);
  budgetMs -= performance.now() - t0;
  return out;
}

/** Colour the foil ahead of the first burst (called from an idle moment). */
export function warmBurstArt(palette: readonly string[]): void {
  budgetMs = 40;
  for (const c of palette) strip('foil', c);
  strip('ribbon', palette[0] ?? '255,255,255');
}

/** Stamp one frame of a strip centred on (x,y). False = its art is not here yet. */
function stamp(ctx: Ctx, id: FxStripId, color: string, frame: number, x: number, y: number, size: number, rot: number, blur = false, sx = 1, sy = 1): boolean {
  const s = strip(id, color, blur);
  if (s === null) return false;
  const n = FX_STRIPS[id].frames;
  const f = ((Math.floor(frame) % n) + n) % n;
  if (rot === 0 && sx === 1 && sy === 1) {
    ctx.drawImage(s.img, f * s.cell, 0, s.cell, s.cell, x - size / 2, y - size / 2, size, size);
    return true;
  }
  ctx.save();
  ctx.translate(x, y);
  if (rot !== 0) ctx.rotate(rot);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  ctx.drawImage(s.img, f * s.cell, 0, s.cell, s.cell, -size / 2, -size / 2, size, size);
  ctx.restore();
  return true;
}

/* ── light ───────────────────────────────────────────────────────────── */

/** One soft radial glow per colour, drawn once and stamped with drawImage
 *  (a gradient per particle per frame is what makes phones drop frames). */
const glowCache = new Map<string, HTMLCanvasElement>();
function glow(color: string): HTMLCanvasElement {
  let c = glowCache.get(color);
  if (c) return c;
  let g: Ctx | null;
  [c, g] = makeCanvas(64, 64);
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${color},1)`);
    grad.addColorStop(0.12, `rgba(${color},0.6)`);
    grad.addColorStop(0.4, `rgba(${color},0.16)`);
    grad.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  glowCache.set(color, c);
  return c;
}

function drawComet(ctx: Ctx, p: FxParticle, a: number): void {
  const tx = p.x - p.vx * 0.2;
  const ty = p.y - p.vy * 0.2;
  ctx.lineCap = 'round';
  // A meteor: a hair-thin white line inside a wider faint one, no star on the end.
  for (const [width, alpha, color] of [[p.size * 1.1, 0.35, p.color], [p.size * 0.35, 0.95, '255,255,255']] as const) {
    const tail = ctx.createLinearGradient(p.x, p.y, tx, ty);
    tail.addColorStop(0, `rgba(${color},${a * alpha})`);
    tail.addColorStop(1, `rgba(${color},0)`);
    ctx.strokeStyle = tail;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }
  const gs = p.size * 6;
  ctx.drawImage(glow('255,250,235'), p.x - gs / 2, p.y - gs / 2, gs, gs);
}

/** Flame colours by age: white-hot, yellow, orange, deep red, then smoke. */
const FLAME: readonly [until: number, color: string][] = [[0.14, '255,240,196'], [0.34, '255,190,74'], [0.62, '255,112,28'], [1, '196,40,10']];

function drawFire(ctx: Ctx, p: FxParticle): boolean {
  const age = 1 - p.life / p.maxLife;
  const i = FLAME.findIndex(([u]) => age <= u);
  const at = i < 0 ? FLAME.length - 1 : i;
  const alpha = Math.min(1, age * 14) * (1 - age) ** 1.15 * 0.62;
  if (alpha <= 0.01) return true;
  if (age < 0.4) {
    // The hot core lights the whole tongue, so the lips end glows instead of smoking.
    const gs = p.size * 1.5;
    ctx.globalAlpha = alpha * (1 - age / 0.4) * 0.75;
    ctx.drawImage(glow(age < 0.12 ? '255,226,150' : '255,160,50'), p.x - gs / 2, p.y - gs / 2, gs, gs);
  }
  ctx.globalAlpha = alpha;
  return stamp(ctx, 'fire', FLAME[at][1], p.variant ?? 0, p.x, p.y, p.size, p.rot);
}

/** A fleck of glitter is a tiny mirror: dull, bright, and for an instant blazing. */
function drawFleck(ctx: Ctx, p: FxParticle, a: number): void {
  const face = Math.abs(Math.cos(p.tumble ?? 0));
  const frame = face > 0.95 ? 2 : face > 0.6 ? 1 : 0;
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = a * (frame === 0 ? 0.8 : 1);
  if (!stamp(ctx, 'fleck', p.color, frame, p.x, p.y, p.size * 1.7, p.rot)) {
    ctx.fillStyle = `rgb(${p.color})`;
    ctx.fillRect(p.x - p.size / 4, p.y - p.size / 4, p.size / 2, p.size / 2);
  }
  if (frame === 2) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a * ((face - 0.95) / 0.05);
    const s = p.size * 5;
    if (!stamp(ctx, 'glint', '255,244,214', 0, p.x, p.y, s, 0)) ctx.drawImage(glow('255,244,214'), p.x - s / 2, p.y - s / 2, s, s);
  }
}

const TAU = Math.PI * 2;

/** The rendered frame a tumbling piece shows. */
function tumbleFrame(p: FxParticle, frames: number): number {
  return ((p.tumble ?? p.rot) / TAU) * frames;
}

/** 0 → 3 → 0: the few angles a hanging piece was rendered at, back and forth. */
function rockFrame(t: number, p: FxParticle): number {
  return Math.round(1.5 + 1.5 * Math.sin(t * 5 + p.x * 0.03));
}

/** A piece with a rendered strip: motion-blurred when fast, a plain shape until its art lands. */
function drawPiece(ctx: Ctx, p: FxParticle, a: number, id: FxStripId, frame: number, size: number, rot: number): void {
  const speed = Math.hypot(p.vx, p.vy);
  const blur = p.blur === true;
  const travel = speed * 0.02;
  if (travel > size * 0.4 && travel > 18 && !blur) {
    // One shutter's worth of travel, in stamps close enough to run together.
    const n = Math.min(7, Math.max(2, Math.ceil(travel / (size * 0.13))));
    ctx.globalAlpha = a * (0.85 / n) ** 0.8;
    for (let i = n; i > 0; i--) if (!stamp(ctx, id, p.color, frame, p.x - p.vx * 0.02 * (i / n), p.y - p.vy * 0.02 * (i / n), size, rot)) break;
  } else {
    ctx.globalAlpha = blur ? a * 0.8 : a;
  }
  if (stamp(ctx, id, p.color, frame, p.x, p.y, size, rot, blur)) return;
  ctx.globalAlpha = a;
  ctx.fillStyle = `rgb(${p.color})`;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.3, size * 0.2 * (0.25 + 0.75 * Math.abs(Math.cos(p.tumble ?? p.rot))), 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBubble(ctx: Ctx, p: FxParticle, t: number, a: number): void {
  const img = sheets.get('bubble');
  const wob = 0.035 * Math.sin(t * 5.2 + p.x * 0.02);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.scale(1 + wob, 1 - wob);
  ctx.globalAlpha = p.blur ? a * 0.6 : a * 0.95;
  if (img) {
    ctx.drawImage(p.blur ? softBubble(img) : img, -p.size / 2, -p.size / 2, p.size, p.size);
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, p.size * 0.46, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}
let bubbleSoft: HTMLCanvasElement | null = null;
function softBubble(img: HTMLImageElement): HTMLCanvasElement {
  if (bubbleSoft) return bubbleSoft;
  const [small, g1] = makeCanvas(24, 24);
  g1?.drawImage(img, 0, 0, 24, 24);
  const [c, g2] = makeCanvas(96, 96);
  if (g2) { g2.imageSmoothingQuality = 'high'; g2.drawImage(small, 0, 0, 96, 96); }
  bubbleSoft = c;
  return c;
}

/** Colour → which of the four gift papers / two sweets / two metals it was rendered in. */
function hueRow(color: string, rows: number): number {
  let h = 0;
  for (let i = 0; i < color.length; i++) h = (h * 31 + color.charCodeAt(i)) >>> 0;
  return h % rows;
}
function isGreen(color: string): boolean { const [r, g] = parseRgb(color); return g > r; }
function isSilver(color: string): boolean { const [r, , b] = parseRgb(color); return b >= r * 0.92; }

/* ── the frame ───────────────────────────────────────────────────────── */

/** Clear the canvas and draw every live particle; `t` is the loop clock (s). */
export function drawBurst(ctx: Ctx, particles: readonly FxParticle[], t: number, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  budgetMs = 7;
  for (const p of particles) {
    if (p.delay > 0 || p.kind === 'jet') continue;
    // Full strength until the last third of its life, then gone.
    let a = Math.min(1, p.life / (p.maxLife * 0.32));
    if (p.fadeIn !== undefined) a *= Math.min(1, (p.maxLife - p.life) / p.fadeIn);
    if (p.flicker) a *= 0.35 + 0.65 * Math.abs(Math.sin(t * 17 + p.x * 0.7));
    if (a <= 0.01) continue;
    ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
    ctx.globalAlpha = a;
    switch (p.kind) {
      case 'rect': drawPiece(ctx, p, a, 'foil', tumbleFrame(p, 16), p.size * 1.2, p.rot); break;
      case 'ribbon': drawPiece(ctx, p, a, 'ribbon', tumbleFrame(p, 8), p.size, Math.sin(p.rot) * 0.7); break;
      case 'petal': drawPiece(ctx, p, a, 'petal', tumbleFrame(p, 8), p.size * 1.15, p.rot); break;
      case 'heart': drawPiece(ctx, p, a, 'heart', tumbleFrame(p, 8), p.size * 1.2, p.rot); break;
      case 'butterfly': drawPiece(ctx, p, a, 'butterfly', tumbleFrame(p, 8), p.size, p.rot); break;
      case 'gift': drawPiece(ctx, p, a, 'gift', hueRow(p.color, 4) * 2 + (p.size > 90 ? 1 : 0), p.size * 1.35, p.rot); break;
      case 'cane': drawPiece(ctx, p, a, 'cane', (isGreen(p.color) ? 4 : 0) + rockFrame(t, p), p.size * 1.35, p.rot); break;
      case 'mint': drawPiece(ctx, p, a, 'mint', (isGreen(p.color) ? 4 : 0) + rockFrame(t, p), p.size * 1.35, p.rot); break;
      case 'bell': drawPiece(ctx, p, a, 'bell', (isSilver(p.color) ? 4 : 0) + rockFrame(t, p), p.size * 1.4, p.rot + Math.sin(t * 12 + p.x * 0.05) * (p.wobble ?? 0)); break;
      case 'star': drawPiece(ctx, p, a, 'star', tumbleFrame(p, 8), p.size * 2.4, p.rot); break;
      case 'flake': {
        // Near snow is soft clumps; only a few small ones catch the light as crystals.
        const crystal = p.size > 9 && p.size < 17;
        const id: FxStripId = crystal ? 'ice' : 'snow';
        if (!stamp(ctx, id, p.color, Math.floor(p.maxLife * 97), p.x, p.y, p.size * 2.4, p.rot, p.size > 26)) {
          const s = p.size * 2;
          ctx.drawImage(glow(p.color), p.x - s / 2, p.y - s / 2, s, s);
        }
        break;
      }
      case 'fleck': drawFleck(ctx, p, a); break;
      case 'bubble': drawBubble(ctx, p, t, a); break;
      case 'fire': {
        if (!drawFire(ctx, p)) ctx.drawImage(glow('255,120,30'), p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        break;
      }
      case 'mist': {
        const age = 1 - p.life / p.maxLife;
        ctx.globalAlpha = a * (1 - age) * 0.2;
        stamp(ctx, 'mist', p.color, p.variant ?? 0, p.x, p.y, p.size, p.rot);
        break;
      }
      case 'bokeh': {
        ctx.globalAlpha = a * (0.16 + 0.16 * Math.sin(t * 1.8 + (p.phase ?? 0)) ** 2);
        stamp(ctx, 'bokeh', p.color, 0, p.x, p.y, p.size, 0);
        break;
      }
      case 'flash': {
        const life = p.life / p.maxLife; // 1 → 0
        const s = p.size * (1.2 - life * 0.6);
        ctx.globalAlpha = life * 0.85;
        ctx.drawImage(glow(p.color), p.x - s / 2, p.y - s / 2, s, s);
        break;
      }
      case 'comet': drawComet(ctx, p, a); break;
      default: drawStar(ctx, p, a, t);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * dot / rocket / spark: a burning star. A thin trail that sags behind it, a
 * tight glow and a white-hot point, cooling to ember orange as it dies.
 */
function drawStar(ctx: Ctx, p: FxParticle, a: number, t: number): void {
  const left = p.life / p.maxLife;
  const color = p.trail && p.kind === 'dot' && left < 0.3 ? '255,170,92' : p.color;
  if (p.trail) {
    const len = p.kind === 'rocket' ? 0.12 : 0.085;
    const bx = p.x - p.vx * len;
    const by = p.y - p.vy * len;
    ctx.lineCap = 'round';
    for (const [k, width, alpha] of [[1, p.size * 0.8, 0.22], [0.5, p.size * 0.55, 0.6]] as const) {
      ctx.strokeStyle = `rgba(${color},${a * alpha})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      // Falling stars bend: the far end of the trail was higher up.
      ctx.quadraticCurveTo(p.x + (bx - p.x) * k * 0.5, p.y + (by - p.y) * k * 0.5 - 3, p.x + (bx - p.x) * k, p.y + (by - p.y) * k);
      ctx.stroke();
    }
  }
  if (p.kind === 'spark') {
    // A glint, not a drawn cross.
    const s = p.size * 4.6 * (0.7 + 0.3 * Math.sin(t * 13 + p.x));
    if (stamp(ctx, 'glint', p.color, 0, p.x, p.y, s, 0)) return;
  }
  const gs = p.size * 4.6;
  ctx.drawImage(glow(color), p.x - gs / 2, p.y - gs / 2, gs, gs);
  ctx.fillStyle = 'rgb(255,255,255)';
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.size * 0.38, 0, TAU);
  ctx.fill();
}

/* ── the Sparkle tile ────────────────────────────────────────────────── */

/** Position, depth and turn of each fleck, from its index alone: the photo is the preview's own moment. */
const spread = (i: number, k: number): number => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const GOLDS = ['232,178,74', '250,214,140', '255,236,196'] as const;

/** Glitter drifting down for as long as Sparkle is on, over a few soft lights at the sides. */
export function drawGlitterFall(ctx: Ctx, w: number, h: number, t: number): void {
  budgetMs = 6;
  const u = w / 720;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : 0, r = (40 + 90 * spread(i, 1)) * u;
    const x = (side ? w : 0) + (side ? -1 : 1) * spread(i, 2) * w * 0.24 + Math.sin(t * 0.3 + i) * 10 * u;
    const y = ((spread(i, 3) + t * 0.012 * (0.5 + spread(i, 4))) % 1.2 - 0.1) * h;
    ctx.globalAlpha = 0.2 + 0.16 * Math.sin(t * (0.5 + spread(i, 5)) + i * 2);
    stamp(ctx, 'bokeh', GOLDS[i % 3], 0, x, y, r * 2, 0);
  }
  for (let i = 0; i < 130; i++) {
    const near = spread(i, 1) ** 2;
    const fall = 0.045 + near * 0.09;
    const y = ((spread(i, 2) + t * fall) % 1.1 - 0.05) * h;
    const x = (spread(i, 3) + 0.02 * Math.sin(t * (0.6 + spread(i, 4)) + i)) * w;
    drawFleck(ctx, {
      x, y, vx: 0, vy: 0, size: (7 + 17 * near) * u, life: 1, maxLife: 1, color: GOLDS[i % 3], kind: 'fleck',
      rot: spread(i, 5) * TAU + t * (spread(i, 6) - 0.5) * 3, vrot: 0, tumble: t * (1.2 + 3 * spread(i, 7)) + i,
    } as FxParticle, 0.9);
  }
  ctx.restore();
}
