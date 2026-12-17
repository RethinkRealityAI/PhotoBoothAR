/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * popupPaint — the Pop-up card's surfaces, painted on canvases that the 3D
 * scene (popupScene.tsx) wears as textures: the front cover, the two inside
 * panels with everyone's signatures, the arch backdrop and the title banner
 * that pop up from the crease.
 *
 * Canvas rather than DOM because the signatures live ON the paper in 3D, and
 * because a canvas can await the handwriting faces (document.fonts.load)
 * before it paints, so a note never flashes in a fallback face.
 *
 * Layout comes from the pure lib/popupCard.ts (slots, tilt, clipping);
 * this file only draws. Browser-only; never imported by tests.
 */
import type { CardViewContribution } from '../../../lib/cards';
import type { CardDesign } from '../../../lib/cardDesigns';
import {
  attachmentKinds,
  effectiveInk,
  normalizeSignStyle,
  signFont,
  signatureLine,
  spreadPlacements,
  type AttachmentKind,
  type NotePlacement,
  type SignInk,
} from '../../../lib/popupCard';

/** Panel canvas size: 1 : 1.4, the card's own proportion. */
export const PANEL_PX_W = 1024;
export const PANEL_PX_H = 1434;

/** Images a panel draws (photos, drawn signatures), keyed by URL. */
export type ImageBag = ReadonlyMap<string, HTMLImageElement>;

const PAPER = '#FBF6EC';
const PAPER_EDGE = '#EFE4CF';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  return [c, ctx];
}

function rgba(rgb: string, a: number): string {
  return `rgba(${rgb}, ${a})`;
}

/** Cover-fit `img` into the rect. `focusY` 0..1 picks which band of a tall
 *  image survives the crop (0 = top). */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource & { width: number; height: number },
  x: number,
  y: number,
  w: number,
  h: number,
  focusY = 0.5,
): void {
  const ir = img.width / img.height;
  const r = w / h;
  let sw = img.width;
  let sh = img.height;
  let sx = 0;
  let sy = 0;
  if (ir > r) {
    sw = img.height * r;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / r;
    sy = (img.height - sh) * focusY;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/** Seeded speckle so the paper has fibre, the same on every render. */
function paperGrain(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(120,96,60,0.05)' : 'rgba(255,255,255,0.35)';
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Ink fill: flat for plain inks, a raking metallic gradient for foil. */
function inkFill(ctx: CanvasRenderingContext2D, ink: SignInk, x: number, y: number, w: number, h: number) {
  if (!ink.foil) return ink.hex;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, ink.hex);
  g.addColorStop(0.38, '#FFF6DA');
  g.addColorStop(0.5, ink.hex);
  g.addColorStop(0.72, '#FFFFFF');
  g.addColorStop(1, ink.hex);
  return g;
}

/* ------------------------------------------------------------------ */
/* Icons beside a signature                                            */
/* ------------------------------------------------------------------ */

function icon(ctx: CanvasRenderingContext2D, kind: AttachmentKind, cx: number, cy: number, r: number, accentRgb: string) {
  ctx.save();
  ctx.fillStyle = rgba(accentRgb, 0.95);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = r * 0.16;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const k = r * 0.5;
  if (kind === 'video') {
    ctx.beginPath();
    ctx.moveTo(cx - k * 0.55, cy - k * 0.8);
    ctx.lineTo(cx + k * 0.9, cy);
    ctx.lineTo(cx - k * 0.55, cy + k * 0.8);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'photo') {
    ctx.strokeRect(cx - k, cy - k * 0.62, k * 2, k * 1.45);
    ctx.beginPath();
    ctx.arc(cx, cy + k * 0.1, k * 0.42, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Microphone.
    const w = k * 0.62;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy - k * 0.3);
    ctx.arc(cx, cy - k * 0.3, w / 2, Math.PI, 0);
    ctx.lineTo(cx + w / 2, cy + k * 0.05);
    ctx.arc(cx, cy + k * 0.05, w / 2, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy + k * 0.05, w * 0.95, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy + k * 0.62);
    ctx.lineTo(cx, cy + k * 0.95);
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* One signature                                                       */
/* ------------------------------------------------------------------ */

interface NoteCtx {
  accentRgb: string;
  showpiece: boolean;
  images: ImageBag;
  /** Display face for the "Be the first" placeholder. */
  fontText: string;
}

function drawSignature(
  ctx: CanvasRenderingContext2D,
  p: NotePlacement,
  c: CardViewContribution,
  side: 'left' | 'right',
  focused: boolean,
  nc: NoteCtx,
): void {
  const W = PANEL_PX_W;
  const H = PANEL_PX_H;
  const { slot } = p;
  // Panel u runs from the crease: on the left panel the crease is the RIGHT edge.
  const x0 = side === 'left' ? (1 - slot.u1) * W : slot.u0 * W;
  const x1 = side === 'left' ? (1 - slot.u0) * W : slot.u1 * W;
  const y0 = (1 - slot.v1) * H;
  const y1 = (1 - slot.v0) * H;
  const sw = x1 - x0;
  const sh = y1 - y0;
  const cx = x0 + sw / 2 + p.dx * sw;
  const cy = y0 + sh / 2 + p.dy * sh;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((p.tiltDeg * Math.PI) / 180);

  if (focused) {
    const g = ctx.createRadialGradient(0, 0, sh * 0.1, 0, 0, sw * 0.62);
    g.addColorStop(0, rgba(nc.accentRgb, 0.42));
    g.addColorStop(1, rgba(nc.accentRgb, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-sw * 0.7, -sh * 0.75, sw * 1.4, sh * 1.5);
    // A soft highlighter swipe under the lit signature, so it reads at a glance.
    ctx.fillStyle = rgba(nc.accentRgb, 0.14);
    ctx.beginPath();
    ctx.roundRect(-sw * 0.5, -sh * 0.5, sw, sh, sh * 0.12);
    ctx.fill();
  }

  const style = normalizeSignStyle(c.style);
  const ink = effectiveInk(style, nc.showpiece);
  const font = signFont(style.font);
  const kinds = attachmentKinds(c);

  // A photo peeks out from behind the words, tucked under the top corner.
  const hasPic = kinds.includes('photo') || kinds.includes('video');
  const pw = Math.min(sh * 0.74, sw * 0.3);
  // Words stop short of the photo's left edge (it sits at 0.5·sw − 0.62·pw, ±7°).
  const textRight = hasPic ? sw * 0.5 - pw * 1.2 : sw * 0.47;
  if (hasPic) {
    const ph = pw * 1.18;
    ctx.save();
    ctx.translate(sw * 0.5 - pw * 0.62, -sh * 0.05);
    ctx.rotate(((p.tiltDeg > 0 ? -1 : 1) * 7 * Math.PI) / 180);
    ctx.shadowColor = 'rgba(60,40,20,0.28)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
    ctx.shadowColor = 'transparent';
    const pad = pw * 0.08;
    const iw = pw - pad * 2;
    const ih = ph - pad * 3.2;
    const img = c.mediaType === 'photo' && c.url ? nc.images.get(c.url) : undefined;
    if (img) drawCover(ctx, img, -pw / 2 + pad, -ph / 2 + pad, iw, ih, 0.35);
    else {
      const g = ctx.createLinearGradient(0, -ph / 2, 0, ph / 2);
      g.addColorStop(0, rgba(nc.accentRgb, 0.55));
      g.addColorStop(1, rgba(nc.accentRgb, 0.2));
      ctx.fillStyle = g;
      ctx.fillRect(-pw / 2 + pad, -ph / 2 + pad, iw, ih);
    }
    if (c.mediaType === 'video') icon(ctx, 'video', 0, -ph / 2 + pad + ih / 2, pw * 0.2, nc.accentRgb);
    ctx.restore();
  }

  const left = -sw * 0.47;
  const maxW = textRight - left;
  if (style.kind === 'ink' && c.inkUrl && nc.images.get(c.inkUrl)) {
    // A drawn signature: contain it in the words' box.
    const img = nc.images.get(c.inkUrl)!;
    const boxH = sh * 0.66;
    const s = Math.min(maxW / img.width, boxH / img.height);
    const w = img.width * s;
    const h = img.height * s;
    ctx.drawImage(img, left, -sh * 0.42 + (boxH - h) / 2, w, h);
  } else {
    const { line } = signatureLine(c.message);
    const words = line || (c.mediaType === 'text' ? '' : 'Left you something ✦');
    if (words) {
      let size = sh * 0.3 * font.scale;
      let lines: string[] = [];
      for (let i = 0; i < 12; i++) {
        ctx.font = `${font.weight} ${size}px ${font.family}`;
        lines = wrap(ctx, words, maxW);
        if (lines.length <= 3 && (lines.length - 1) * size * 1.02 + size * 1.15 <= sh * 0.6) break;
        size *= 0.9;
      }
      lines = lines.slice(0, 3);
      ctx.fillStyle = inkFill(ctx, ink, left, -sh / 2, maxW, sh);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      const lh = size * 1.02;
      const top = -sh * 0.42 + size * 0.85;
      lines.forEach((l, i) => ctx.fillText(l, left, top + i * lh));
    }
  }

  // The signed name, then what they left.
  const name = `— ${c.contributorName?.trim() || 'A friend'}`;
  const nameY = sh * 0.42;
  const nameX = left + sw * 0.08;
  // A name shrinks (to 70%) before it is ever cut short.
  const fullName = sh * 0.19 * Math.max(0.85, Math.min(1.15, font.scale));
  let nameSize = fullName;
  const room = () => maxW - sw * 0.08 - kinds.length * nameSize * 1.12;
  ctx.font = `${font.weight} ${nameSize}px ${font.family}`;
  while (ctx.measureText(name).width > room() && nameSize > fullName * 0.7) {
    nameSize *= 0.93;
    ctx.font = `${font.weight} ${nameSize}px ${font.family}`;
  }
  ctx.fillStyle = inkFill(ctx, ink, left, 0, maxW, sh);
  ctx.textAlign = 'left';
  let shown = name;
  while (ctx.measureText(shown).width > room() && shown.length > 4) {
    shown = `${shown.slice(0, -2)}…`;
  }
  ctx.fillText(shown, nameX, nameY);
  let ix = nameX + ctx.measureText(shown).width + nameSize * 0.75;
  for (const k of kinds) {
    icon(ctx, k, ix, nameY - nameSize * 0.32, nameSize * 0.48, nc.accentRgb);
    ix += nameSize * 1.12;
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Surfaces                                                            */
/* ------------------------------------------------------------------ */

export interface InsideSpec {
  side: 'left' | 'right';
  contributions: readonly CardViewContribution[];
  spread: number;
  focus: number | null;
  design: CardDesign;
  showpiece: boolean;
  images: ImageBag;
  fontText: string;
  /** Total pages, for the small "1 / 2" at the outer foot. */
  spreads: number;
  /** A pop-up kit's own stationery: painted paper that replaces the plain sheet and its printed rule. */
  paper?: HTMLImageElement | null;
}

/** One inside panel, with its share of the spread's signatures. */
export function paintInside(spec: InsideSpec): HTMLCanvasElement {
  const W = PANEL_PX_W;
  const H = PANEL_PX_H;
  const [c, ctx] = canvas(W, H);
  const accentRgb = spec.design.palette.accentRgb;

  // Paper, warmed by the design's accent at the crease (light pooling in the fold).
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  if (spec.paper) drawCover(ctx, spec.paper, 0, 0, W, H);
  const creaseX = spec.side === 'left' ? W : 0;
  const fold = ctx.createLinearGradient(creaseX, 0, spec.side === 'left' ? W * 0.6 : W * 0.4, 0);
  fold.addColorStop(0, 'rgba(120,90,50,0.16)');
  fold.addColorStop(1, 'rgba(120,90,50,0)');
  ctx.fillStyle = fold;
  ctx.fillRect(0, 0, W, H);
  const tint = ctx.createRadialGradient(W / 2, H * 0.35, 0, W / 2, H * 0.35, W);
  tint.addColorStop(0, rgba(accentRgb, 0.06));
  tint.addColorStop(1, rgba(accentRgb, 0));
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, W, H);
  paperGrain(ctx, W, H, spec.side === 'left' ? 7 : 13);

  // A fine double rule in the design's accent: the printed border (a kit's
  // stationery carries its own).
  if (!spec.paper) {
    ctx.strokeStyle = rgba(accentRgb, 0.55);
    ctx.lineWidth = 3;
    ctx.strokeRect(34, 34, W - 68, H - 68);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(48, 48, W - 96, H - 96);
  }

  const ids = spec.contributions.map((x) => x.id);
  const placements = spreadPlacements(ids, spec.spread).filter((p) => p.panel === spec.side);
  const nc: NoteCtx = { accentRgb, showpiece: spec.showpiece, images: spec.images, fontText: spec.fontText };
  for (const p of placements) {
    drawSignature(ctx, p, spec.contributions[p.index], spec.side, spec.focus === p.index, nc);
  }

  if (spec.contributions.length === 0 && spec.side === 'right') {
    ctx.fillStyle = 'rgba(70,58,40,0.45)';
    ctx.font = `600 64px 'Caveat', cursive`;
    ctx.textAlign = 'center';
    ctx.fillText('Signatures appear here', W * 0.62, H * 0.16);
  }

  if (spec.spreads > 1) {
    ctx.fillStyle = rgba(accentRgb, 0.8);
    ctx.font = `500 30px ${spec.fontText}`;
    ctx.textAlign = 'right';
    if (spec.side === 'right') ctx.fillText(`${spec.spread + 1} / ${spec.spreads}`, W - 70, H - 64);
  }
  return c;
}

/** The front cover: the design's gate art with the card's title. */
export function paintCover(opts: {
  gate: HTMLImageElement | null;
  design: CardDesign;
  title: string;
  recipient: string | null;
  fontDisplay: string;
  fontText: string;
  /** Canvas size; defaults to one panel. */
  width?: number;
  height?: number;
}): HTMLCanvasElement {
  const W = opts.width ?? PANEL_PX_W;
  const H = opts.height ?? PANEL_PX_H;
  const [c, ctx] = canvas(W, H);
  const p = opts.design.palette;
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);
  if (opts.gate) drawCover(ctx, opts.gate, 0, 0, W, H, 0.4);
  const shade = ctx.createLinearGradient(0, H * 0.45, 0, H);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  // Gilt border.
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(40, 40, W - 80, H - 80);
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, W - 112, H - 112);
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18;
  let size = 108;
  let lines: string[] = [];
  for (let i = 0; i < 10; i++) {
    ctx.font = `600 ${size}px ${opts.fontDisplay}`;
    lines = wrap(ctx, opts.title || 'A card for you', W - 200);
    if (lines.length <= 3) break;
    size *= 0.9;
  }
  const base = H - 230 - (lines.length - 1) * size * 1.05;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, base + i * size * 1.05));
  // "for Ash" only when the title does not already name them.
  const who = opts.recipient?.trim() ?? '';
  if (who && !(opts.title ?? '').toLowerCase().includes(who.toLowerCase())) {
    ctx.font = `500 40px ${opts.fontText}`;
    ctx.fillStyle = p.glow;
    ctx.fillText(`for ${who}`.toUpperCase().split('').join(' '), W / 2, H - 140);
  }
  ctx.shadowColor = 'transparent';
  return c;
}

/** The back of a panel: plain card stock with a small maker's mark. */
export function paintBack(design: CardDesign, mark: boolean): HTMLCanvasElement {
  const [c, ctx] = canvas(256, 358);
  ctx.fillStyle = PAPER_EDGE;
  ctx.fillRect(0, 0, 256, 358);
  paperGrain(ctx, 256, 358, 3);
  if (mark) {
    ctx.fillStyle = rgba(design.palette.accentRgb, 0.7);
    ctx.font = `500 11px ui-sans-serif, system-ui`;
    ctx.textAlign = 'center';
    ctx.fillText('made with Beamwall', 128, 330);
  }
  return c;
}

/** Arch-topped backdrop: the design's scene, the first layer to pop up. */
export function paintArch(back: HTMLImageElement | null, design: CardDesign): HTMLCanvasElement {
  const W = 900;
  const H = 600;
  const [c, ctx] = canvas(W, H);
  const r = W / 2 - 14;
  const path = new Path2D();
  path.moveTo(14, H);
  path.lineTo(14, r + 14);
  path.arc(W / 2, r + 14, r, Math.PI, 0);
  path.lineTo(W - 14, H);
  path.closePath();
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = design.palette.bg;
  ctx.fillRect(0, 0, W, H);
  if (back) drawCover(ctx, back, 0, 0, W, H, 0.5);
  const glow = ctx.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, W * 0.6);
  glow.addColorStop(0, rgba(design.palette.accentRgb, 0.18));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  ctx.strokeStyle = design.palette.accent;
  ctx.lineWidth = 12;
  ctx.stroke(path);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke(path);
  return c;
}

/** The title on a gilt ribbon banner at the front of the pop-up. */
export function paintBanner(opts: { title: string; design: CardDesign; fontDisplay: string }): HTMLCanvasElement {
  const W = 1000;
  const H = 220;
  const [c, ctx] = canvas(W, H);
  const p = opts.design.palette;
  // Ribbon body with notched tails.
  const body = new Path2D();
  body.moveTo(0, 40);
  body.lineTo(W, 40);
  body.lineTo(W - 46, H / 2 + 20);
  body.lineTo(W, H - 20);
  body.lineTo(0, H - 20);
  body.lineTo(46, H / 2 + 20);
  body.closePath();
  const g = ctx.createLinearGradient(0, 40, 0, H - 20);
  g.addColorStop(0, p.accent);
  g.addColorStop(0.5, '#FFF3D0');
  g.addColorStop(0.55, p.accent);
  g.addColorStop(1, p.accent);
  ctx.fillStyle = g;
  ctx.fill(body);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 2;
  ctx.stroke(body);
  ctx.fillStyle = p.bg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 84;
  for (let i = 0; i < 12; i++) {
    ctx.font = `700 ${size}px ${opts.fontDisplay}`;
    if (ctx.measureText(opts.title).width <= W - 180) break;
    size *= 0.9;
  }
  ctx.fillText(opts.title, W / 2, H / 2 + 12);
  return c;
}

/** Every handwriting face a set of signatures uses, loaded before painting. */
export async function loadSignFonts(contributions: readonly CardViewContribution[]): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const used = new Set(contributions.map((c) => normalizeSignStyle(c.style).font));
  used.add('caveat');
  await Promise.all(
    [...used].map((id) => {
      const f = signFont(id);
      return document.fonts.load(`${f.weight} 48px ${f.family.split(',')[0]}`).catch(() => undefined);
    }),
  );
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

/** Load an image for canvas drawing (CORS-clean, so textures stay readable). */
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  const hit = imageCache.get(url);
  if (hit) return hit;
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageCache.set(url, p);
  return p;
}

/* ------------------------------------------------------------------ */
/* Stage layers: the paper pieces of the pop-up diorama                */
/* ------------------------------------------------------------------ */

/** The design's background hue as a rich paper colour at a given lightness. */
export function jewel(hex: string, light: number, sat = 0.62): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  if (max !== min) {
    const d = max - min;
    h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return `hsl(${Math.round(h * 360)}, ${Math.round(sat * 100)}%, ${Math.round(light * 100)}%)`;
}

/** Gilt edge: a thick accent stroke with a fine light line inside it. */
function gilt(ctx: CanvasRenderingContext2D, path: Path2D, accent: string, w: number): void {
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = w + 4;
  ctx.stroke(path);
  ctx.strokeStyle = accent;
  ctx.lineWidth = w;
  ctx.stroke(path);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1, w * 0.2);
  ctx.stroke(path);
}

/** A glowing marquee bulb. */
function bulb(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, glow: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, glow);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFDF2';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Back layer: the design's scene under a night sky, arch-topped. w:h = 1:1.18. */
export function paintBackdrop(back: HTMLImageElement | null, design: CardDesign): HTMLCanvasElement {
  const W = 800;
  const H = 944;
  const [c, ctx] = canvas(W, H);
  const r = W / 2 - 8;
  const path = new Path2D();
  path.moveTo(8, H);
  path.lineTo(8, r + 8);
  path.arc(W / 2, r + 8, r, Math.PI, 0);
  path.lineTo(W - 8, H);
  path.closePath();
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = design.palette.bg;
  ctx.fillRect(0, 0, W, H);
  if (back) drawCover(ctx, back, 0, 0, W, H, 0.45);
  const v = ctx.createRadialGradient(W / 2, H * 0.6, W * 0.2, W / 2, H * 0.6, W * 0.85);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 6;
  ctx.stroke(path);
  return c;
}

/** Curtain wings and a swagged valance, cut out with an open centre. w:h = 1.08:1.12. */
export function paintWings(design: CardDesign): HTMLCanvasElement {
  const W = 1080;
  const H = 1120;
  const [c, ctx] = canvas(W, H);
  const p = design.palette;
  const velvet = jewel(p.bg, 0.34);
  const deep = jewel(p.bg, 0.16);
  const drape = (x0: number, x1: number, inner: 'left' | 'right') => {
    const path = new Path2D();
    const bulge = (x1 - x0) * 0.55;
    if (inner === 'right') {
      path.moveTo(x0, 0);
      path.lineTo(x1, 0);
      path.bezierCurveTo(x1 - bulge * 0.2, H * 0.45, x1 - bulge, H * 0.7, x1 - bulge * 0.35, H);
      path.lineTo(x0, H);
    } else {
      path.moveTo(x1, 0);
      path.lineTo(x0, 0);
      path.bezierCurveTo(x0 + bulge * 0.2, H * 0.45, x0 + bulge, H * 0.7, x0 + bulge * 0.35, H);
      path.lineTo(x1, H);
    }
    path.closePath();
    ctx.save();
    ctx.clip(path);
    // Velvet folds: alternating light and shadow pleats.
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = x0 + ((x1 - x0) * i) / n;
      const b = x0 + ((x1 - x0) * (i + 1)) / n;
      const g = ctx.createLinearGradient(a, 0, b, 0);
      g.addColorStop(0, deep);
      g.addColorStop(0.45, velvet);
      g.addColorStop(1, deep);
      ctx.fillStyle = g;
      ctx.fillRect(a, 0, b - a + 1, H);
    }
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(0,0,0,0.35)');
    shade.addColorStop(0.3, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = shade;
    ctx.fillRect(x0, 0, x1 - x0, H);
    ctx.restore();
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 6;
    ctx.stroke(path);
    // Gold tie-back.
    const ty = H * 0.62;
    const tx = inner === 'right' ? x1 - bulge * 0.85 : x0 + bulge * 0.85;
    ctx.fillStyle = p.accent;
    ctx.beginPath();
    ctx.ellipse(tx, ty, 26, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  drape(0, W * 0.3, 'right');
  drape(W * 0.7, W, 'left');
  // Swagged valance across the top.
  const val = new Path2D();
  val.moveTo(0, 0);
  val.lineTo(W, 0);
  val.lineTo(W, 120);
  const swags = 5;
  for (let i = swags; i > 0; i--) {
    const xa = (W * i) / swags;
    const xb = (W * (i - 1)) / swags;
    val.quadraticCurveTo((xa + xb) / 2, 230, xb, 120);
  }
  val.closePath();
  const vg = ctx.createLinearGradient(0, 0, 0, 230);
  vg.addColorStop(0, deep);
  vg.addColorStop(0.6, velvet);
  vg.addColorStop(1, deep);
  ctx.fillStyle = vg;
  ctx.fill(val);
  gilt(ctx, val, p.accent, 7);
  // Fringe dots along the swags.
  for (let i = 0; i < swags; i++) {
    for (let k = 1; k < 10; k++) {
      const t = k / 10;
      const xa = (W * i) / swags;
      const xb = (W * (i + 1)) / swags;
      const x = xa + (xb - xa) * t;
      const y = 120 + 4 * t * (1 - t) * 110;
      ctx.fillStyle = p.accent;
      ctx.fillRect(x - 2, y, 4, 16);
    }
  }
  return c;
}

/** Proscenium: a gilt frame with an arched opening, marquee bulbs and a plaque. w:h = 1.1:0.95. */
export function paintProscenium(opts: { design: CardDesign; plaque: string; fontDisplay: string }): HTMLCanvasElement {
  const W = 1100;
  const H = 950;
  const [c, ctx] = canvas(W, H);
  const p = opts.design.palette;
  const frame = jewel(p.bg, 0.22, 0.45);
  const outer = new Path2D();
  outer.rect(0, 70, W, H - 70);
  // Pediment above the frame.
  outer.moveTo(W * 0.2, 70);
  outer.quadraticCurveTo(W / 2, -40, W * 0.8, 70);
  const ow = W * 0.66;
  const ox = (W - ow) / 2;
  const top = 250;
  const opening = new Path2D();
  opening.moveTo(ox, H);
  opening.lineTo(ox, top + ow / 2);
  opening.arc(W / 2, top + ow / 2, ow / 2, Math.PI, 0);
  opening.lineTo(ox + ow, H);
  opening.closePath();
  ctx.save();
  ctx.fillStyle = frame;
  ctx.fill(outer);
  // Pilaster flutes.
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = '#000';
  for (const x0 of [24, W - ox + 24]) {
    for (let k = 0; k < 4; k++) ctx.fillRect(x0 + k * ((ox - 60) / 4), 300, 8, H - 340);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill(opening);
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  gilt(ctx, opening, p.accent, 12);
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 80, W - 20, H - 90);
  // Marquee bulbs around the arch.
  const nb = 15;
  for (let i = 0; i <= nb; i++) {
    const a = Math.PI + (Math.PI * i) / nb;
    const rr = ow / 2 + 30;
    bulb(ctx, W / 2 + Math.cos(a) * rr, top + ow / 2 + Math.sin(a) * rr, 9, p.glow);
  }
  for (let y = top + ow / 2 + 50; y < H - 30; y += 62) {
    bulb(ctx, ox - 30, y, 9, p.glow);
    bulb(ctx, ox + ow + 30, y, 9, p.glow);
  }
  // Plaque on the pediment.
  const pw = W * 0.46;
  const ph = 96;
  const px = (W - pw) / 2;
  const py = 70;
  ctx.fillStyle = p.accent;
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = p.bg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 60;
  for (let i = 0; i < 12; i++) {
    ctx.font = `700 ${size}px ${opts.fontDisplay}`;
    if (ctx.measureText(opts.plaque).width <= pw - 50) break;
    size *= 0.9;
  }
  ctx.fillText(opts.plaque, W / 2, py + ph / 2 + 4);
  return c;
}

/** One face of the folding gift box. `top` paints the lid seen from above. */
export function paintGift(design: CardDesign, face: 'front' | 'top' | 'side'): HTMLCanvasElement {
  const W = 512;
  const H = face === 'front' ? 330 : 512;
  const [c, ctx] = canvas(W, H);
  const p = design.palette;
  const body = jewel(p.bg, face === 'side' ? 0.3 : 0.42, 0.55);
  ctx.fillStyle = body;
  ctx.fillRect(0, 0, W, H);
  // Polka dots.
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (let y = 20; y < H; y += 56) for (let x = (y / 56) % 2 ? 48 : 20; x < W; x += 56) {
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  // Ribbon.
  ctx.fillStyle = p.accent;
  if (face !== 'side') ctx.fillRect(W / 2 - 30, 0, 60, H);
  if (face === 'top') ctx.fillRect(0, H / 2 - 30, W, 60);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 8;
  ctx.strokeRect(0, 0, W, H);
  return c;
}

/** A bow that stands on the gift's lid. */
export function paintBow(design: CardDesign): HTMLCanvasElement {
  const [c, ctx] = canvas(256, 160);
  const p = design.palette;
  ctx.fillStyle = p.accent;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(128, 120);
    ctx.bezierCurveTo(128 + s * 40, 10, 128 + s * 125, 20, 128 + s * 110, 110);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 118, 22, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

/** The name banner on two gilt posts. w:h = 0.86:0.32. */
export function paintBannerStand(opts: { title: string; design: CardDesign; fontDisplay: string }): HTMLCanvasElement {
  const W = 1000;
  const H = 372;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = opts.design.palette.accent;
  ctx.fillRect(96, 120, 16, H - 120);
  ctx.fillRect(W - 112, 120, 16, H - 120);
  ctx.drawImage(paintBanner(opts), 0, 0);
  return c;
}

/** A strip of footlights at the stage's front edge. w:h = 1:0.09. */
export function paintFootlights(design: CardDesign): HTMLCanvasElement {
  const W = 1000;
  const H = 90;
  const [c, ctx] = canvas(W, H);
  const p = design.palette;
  ctx.fillStyle = jewel(p.bg, 0.14, 0.4);
  ctx.beginPath();
  ctx.roundRect(0, 30, W, H - 30, 10);
  ctx.fill();
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 4;
  ctx.stroke();
  for (let x = 40; x < W; x += 70) bulb(ctx, x, 40, 12, p.glow);
  return c;
}

/** A hanging ornament: a five-point star in the design's accent. */
export function paintStar(design: CardDesign, i: number): HTMLCanvasElement {
  const [c, ctx] = canvas(128, 128);
  const colors = [design.palette.accent, ...design.motif.colors];
  ctx.fillStyle = colors[i % colors.length];
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 24 : 58;
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    ctx.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 3;
  ctx.stroke();
  return c;
}

/** The card's inside floor: paper wings either side of a planked stage. */
export function paintFloor(design: CardDesign, stageFrac: number): HTMLCanvasElement {
  const W = 2048;
  const H = 928;
  const [c, ctx] = canvas(W, H);
  const p = design.palette;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  paperGrain(ctx, W, H, 21);
  const sw = W * stageFrac;
  const sx = (W - sw) / 2;
  for (let k = 0; k < 9; k++) {
    ctx.fillStyle = jewel(p.bg, k % 2 ? 0.2 : 0.24, 0.35);
    ctx.fillRect(sx, (H * k) / 9, sw, H / 9 + 1);
  }
  const g = ctx.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, sw * 0.6);
  g.addColorStop(0, rgba(p.accentRgb, 0.35));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(sx, 0, sw, H);
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(sx, -10, sw, H + 20);
  return c;
}

/** The wall behind the stage: a starry night in the design's colours. */
export function paintNight(design: CardDesign): HTMLCanvasElement {
  const [c, ctx] = canvas(512, 652);
  ctx.fillStyle = jewel(design.palette.bg, 0.1, 0.5);
  ctx.fillRect(0, 0, 512, 652);
  let s = 9;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(255,245,220,${0.3 + rnd() * 0.6})`;
    ctx.fillRect(rnd() * 512, rnd() * 652, 2, 2);
  }
  return c;
}
