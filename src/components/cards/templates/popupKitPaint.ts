/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * popupKitPaint — the surfaces of a BRANDED pop-up card (lib/popupKit.ts):
 * each of the kit's painted pieces with its lettering set on top in foil or
 * flat ink, the cover, the stage floor between two sheets of the kit's
 * stationery, and the podium box. popupScene.tsx wears these as textures.
 *
 * Lettering is drawn here rather than baked into the art, so one kit letters
 * every card for its event ({title}, {name}) and a host's wording is never
 * an image we have to regenerate.
 *
 * Browser-only; never imported by tests (the kit's rules are in popupKit.ts).
 */
import { kitTextFill, type KitFont, type KitText, type PopupKit } from '../../../lib/popupKit';

export interface KitFonts {
  display: string;
  script: string;
  text: string;
}

/** Who the card is for: fills {title} and {name} in the kit's lettering. */
export interface KitWords {
  title: string;
  name: string | null;
}

type Drawable = CanvasImageSource & { width: number; height: number };

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  return [c, ctx];
}

function coverFit(ctx: CanvasRenderingContext2D, img: Drawable, x: number, y: number, w: number, h: number, focusY = 0.5): void {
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

/** Mix a #RRGGBB colour toward white (k > 0) or black (k < 0). */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const to = k >= 0 ? 255 : 0;
  const a = Math.abs(k);
  const ch = (v: number) => Math.round(v + (to - v) * a);
  return `rgb(${ch((n >> 16) & 255)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
}

/** The kit's faces, falling back to the card's own. */
export function kitFonts(kit: PopupKit, fallbackDisplay: string, fallbackText: string): KitFonts {
  return {
    display: kit.fonts.display ? `${kit.fonts.display}, ${fallbackDisplay}` : fallbackDisplay,
    script: kit.fonts.script ? `${kit.fonts.script}, ${fallbackDisplay}` : fallbackDisplay,
    text: fallbackText,
  };
}

/**
 * Load the kit's stylesheet and faces before anything is painted, so no
 * lettering is ever set in a fallback face. Never rejects, and gives up after
 * 4 s: a slow font must not hold the card closed.
 */
export async function loadKitFonts(kit: PopupKit): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const href = kit.fonts.href;
  if (href && !document.querySelector(`link[data-popup-kit-fonts="${href}"]`)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.popupKitFonts = href;
    const loaded = new Promise<void>((resolve) => {
      link.onload = () => resolve();
      link.onerror = () => resolve();
    });
    document.head.appendChild(link);
    await Promise.race([loaded, new Promise<void>((r) => window.setTimeout(r, 2500))]);
  }
  const first = (family: string | null) => family?.split(',')[0]?.trim() ?? null;
  const wants: string[] = [];
  const d = first(kit.fonts.display);
  const s = first(kit.fonts.script);
  if (d) wants.push(`700 48px ${d}`, `italic 700 48px ${d}`, `400 48px ${d}`);
  if (s) wants.push(`400 48px ${s}`);
  const all = Promise.all(wants.map((w) => document.fonts.load(w).catch(() => undefined)));
  await Promise.race([all, new Promise<void>((r) => window.setTimeout(r, 4000))]);
}

function family(font: KitFont, fonts: KitFonts): string {
  return font === 'script' ? fonts.script : font === 'text' ? fonts.text : fonts.display;
}

/** One line, letter by letter when tracked (canvas letterSpacing is not on every phone). */
function lineWidth(ctx: CanvasRenderingContext2D, t: string, track: number): number {
  if (track === 0) return ctx.measureText(t).width;
  let w = 0;
  for (const ch of t) w += ctx.measureText(ch).width + track;
  return w - track;
}

function drawLine(ctx: CanvasRenderingContext2D, t: string, track: number, mode: 'fill' | 'stroke'): void {
  const w = lineWidth(ctx, t, track);
  if (track === 0) {
    if (mode === 'fill') ctx.fillText(t, -w / 2, 0);
    else ctx.strokeText(t, -w / 2, 0);
    return;
  }
  let x = -w / 2;
  for (const ch of t) {
    if (mode === 'fill') ctx.fillText(ch, x, 0);
    else ctx.strokeText(ch, x, 0);
    x += ctx.measureText(ch).width + track;
  }
}

/**
 * Set the kit's lettering on a W x H surface. Foil is a raking metal gradient
 * in the kit's accent over a pressed shadow, with a hairline of light on the
 * upper edge, the way hot foil sits in card stock.
 */
export function drawKitTexts(
  ctx: CanvasRenderingContext2D,
  texts: readonly KitText[],
  W: number,
  H: number,
  kit: PopupKit,
  fonts: KitFonts,
  words: KitWords,
): void {
  for (const tx of texts) {
    const t = kitTextFill(tx.t, words);
    if (t === '') continue;
    let px = tx.size * H;
    const fam = family(tx.font, fonts);
    const face = (size: number) => `${tx.italic ? 'italic ' : ''}${Math.round(tx.weight)} ${size}px ${fam}`;
    ctx.font = face(px);
    const max = tx.maxW * W;
    const w0 = lineWidth(ctx, t, tx.tracking * px);
    if (w0 > max) {
      px *= max / w0;
      ctx.font = face(px);
    }
    const track = tx.tracking * px;
    ctx.save();
    ctx.translate(tx.x * W, tx.y * H);
    ctx.rotate((tx.rotate * Math.PI) / 180);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (tx.foil) {
      const a = kit.palette.accent;
      // A wide soft halo first, so fine foil still reads on busy art.
      ctx.shadowColor = 'rgba(16, 6, 30, 0.6)';
      ctx.shadowBlur = px * 0.4;
      ctx.fillStyle = 'rgba(16, 6, 30, 0.35)';
      drawLine(ctx, t, track, 'fill');
      // Pressed into the stock: a soft dark seat under the metal.
      ctx.shadowColor = 'rgba(20, 8, 30, 0.55)';
      ctx.shadowBlur = px * 0.12;
      ctx.shadowOffsetY = px * 0.045;
      ctx.fillStyle = shade(a, -0.55);
      drawLine(ctx, t, track, 'fill');
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = shade(a, -0.45);
      ctx.lineWidth = Math.max(1.5, px * 0.035);
      drawLine(ctx, t, track, 'stroke');
      const g = ctx.createLinearGradient(0, -px * 0.52, px * 0.2, px * 0.5);
      g.addColorStop(0, shade(a, 0.7));
      g.addColorStop(0.22, a);
      g.addColorStop(0.45, shade(a, -0.28));
      g.addColorStop(0.58, shade(a, 0.55));
      g.addColorStop(0.8, a);
      g.addColorStop(1, shade(a, -0.4));
      ctx.fillStyle = g;
      drawLine(ctx, t, track, 'fill');
      // The light catching the upper edge.
      ctx.save();
      ctx.translate(0, -Math.max(1, px * 0.012));
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255, 250, 225, 0.35)';
      ctx.lineWidth = Math.max(0.8, px * 0.008);
      drawLine(ctx, t, track, 'stroke');
      ctx.restore();
    } else {
      // Light ink gets a dark seat; dark ink a pale one (print on satin or paper).
      const n = parseInt(tx.color.slice(1), 16);
      const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
      ctx.shadowColor = lum > 0.5 ? 'rgba(15, 6, 28, 0.6)' : 'rgba(255, 250, 240, 0.55)';
      ctx.shadowBlur = px * (lum > 0.5 ? 0.18 : 0.06);
      ctx.shadowOffsetY = px * (lum > 0.5 ? 0.03 : 0.02);
      ctx.fillStyle = tx.color;
      drawLine(ctx, t, track, 'fill');
    }
    ctx.restore();
  }
}

/** Longest side a painted piece keeps (a phone holds ten of these). */
const PIECE_MAX = 1400;

/**
 * One stage layer: the kit's art, rounded into an arch when asked (with a
 * foil rule on the cut edge), then its lettering.
 */
export function paintKitPiece(
  img: Drawable,
  opts: { arch: boolean; texts: readonly KitText[] },
  kit: PopupKit,
  fonts: KitFonts,
  words: KitWords,
): HTMLCanvasElement {
  const k = Math.min(1, PIECE_MAX / Math.max(img.width, img.height));
  const W = img.width * k;
  const H = img.height * k;
  const [c, ctx] = canvas(W, H);
  if (opts.arch) {
    const inset = W * 0.012;
    const r = W / 2 - inset;
    const path = new Path2D();
    path.moveTo(inset, H);
    path.lineTo(inset, r + inset);
    path.arc(W / 2, r + inset, r, Math.PI, 0);
    path.lineTo(W - inset, H);
    path.closePath();
    ctx.save();
    ctx.clip(path);
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = W * 0.02;
    ctx.stroke(path);
    ctx.strokeStyle = kit.palette.accent;
    ctx.lineWidth = W * 0.014;
    ctx.stroke(path);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = Math.max(1, W * 0.003);
    ctx.stroke(path);
  } else {
    ctx.drawImage(img, 0, 0, W, H);
  }
  drawKitTexts(ctx, opts.texts, c.width, c.height, kit, fonts, words);
  return c;
}

/** The cover: the kit's panorama across the whole closed card, lettered. */
export function paintKitCover(
  img: Drawable | null,
  kit: PopupKit,
  fonts: KitFonts,
  words: KitWords,
  width: number,
  height: number,
): HTMLCanvasElement {
  const [c, ctx] = canvas(width, height);
  ctx.fillStyle = kit.palette.bg;
  ctx.fillRect(0, 0, c.width, c.height);
  if (img) coverFit(ctx, img, 0, 0, c.width, c.height);
  // A kit with no cover lettering still names the card.
  const texts: readonly KitText[] =
    kit.cover.texts.length > 0
      ? kit.cover.texts
      : [{ t: '{title}', x: 0.5, y: 0.42, size: 0.16, font: 'display', color: '#FFFFFF', foil: true, italic: false, weight: 700, tracking: 0, maxW: 0.6, rotate: 0 }];
  drawKitTexts(ctx, texts, c.width, c.height, kit, fonts, words);
  return c;
}

/** The wall behind the stage. */
export function paintKitWall(img: Drawable | null, kit: PopupKit): HTMLCanvasElement {
  const [c, ctx] = canvas(512, 652);
  ctx.fillStyle = kit.palette.bg;
  ctx.fillRect(0, 0, c.width, c.height);
  if (img) coverFit(ctx, img, 0, 0, c.width, c.height, 0.2);
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, 'rgba(0,0,0,0.1)');
  g.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * The floor page: the kit's stationery either side of its painted stage
 * floor, with a line of lettering on each sheet. The canvas's top edge is the
 * fold (the wall), its foot the card's front edge.
 */
export function paintKitFloor(
  images: { paper: Drawable | null; floor: Drawable | null },
  kit: PopupKit,
  fonts: KitFonts,
  words: KitWords,
  stageFrac: number,
): HTMLCanvasElement {
  const W = 2048;
  const H = 928;
  const [c, ctx] = canvas(W, H);
  const sw = W * stageFrac;
  const sx = (W - sw) / 2;
  ctx.fillStyle = '#FBF6EC';
  ctx.fillRect(0, 0, W, H);
  if (images.paper) {
    coverFit(ctx, images.paper, 0, 0, sx, H);
    coverFit(ctx, images.paper, sx + sw, 0, sx, H);
  }
  ctx.fillStyle = shade(kit.palette.bg, -0.3);
  ctx.fillRect(sx, 0, sw, H);
  if (images.floor) coverFit(ctx, images.floor, sx, 0, sw, H);
  // Light pooling at the fold, and the stage's foil edge.
  const fold = ctx.createLinearGradient(0, 0, 0, H * 0.22);
  fold.addColorStop(0, 'rgba(30, 14, 50, 0.4)');
  fold.addColorStop(1, 'rgba(30, 14, 50, 0)');
  ctx.fillStyle = fold;
  ctx.fillRect(0, 0, W, H * 0.22);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 12;
  ctx.strokeRect(sx, -20, sw, H + 40);
  ctx.strokeStyle = kit.palette.accent;
  ctx.lineWidth = 7;
  ctx.strokeRect(sx, -20, sw, H + 40);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(sx, -20, sw, H + 40);

  // Each sheet letters in its own frame, so positions read like any piece.
  const sheet = (x0: number, texts: readonly KitText[]) => {
    ctx.save();
    ctx.translate(x0, 0);
    drawKitTexts(ctx, texts, sx, H, kit, fonts, words);
    ctx.restore();
  };
  sheet(0, kit.floorTexts.left);
  sheet(sx + sw, kit.floorTexts.right);
  return c;
}

/** The podium box: lacquer in the kit's ground colour, foil rules, its label. */
export function paintKitBox(kit: PopupKit, face: 'front' | 'top' | 'side', fonts: KitFonts, ratio: number): HTMLCanvasElement {
  const H = 256;
  const W = Math.round(H * Math.max(0.3, Math.min(6, ratio)));
  const [c, ctx] = canvas(W, H);
  const bg = kit.palette.bg;
  const a = kit.palette.accent;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  if (face === 'top') {
    g.addColorStop(0, shade(bg, 0.16));
    g.addColorStop(1, shade(bg, 0.3));
  } else if (face === 'side') {
    g.addColorStop(0, shade(bg, 0.02));
    g.addColorStop(1, shade(bg, -0.35));
  } else {
    g.addColorStop(0, shade(bg, 0.22));
    g.addColorStop(1, shade(bg, -0.1));
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const m = H * 0.09;
  ctx.strokeStyle = a;
  ctx.lineWidth = H * 0.035;
  ctx.strokeRect(m, m, W - 2 * m, H - 2 * m);
  ctx.strokeStyle = shade(a, 0.5);
  ctx.lineWidth = Math.max(1, H * 0.008);
  ctx.strokeRect(m * 1.9, m * 1.9, W - 3.8 * m, H - 3.8 * m);
  if (face === 'front' && kit.box && kit.box.label !== '') {
    drawKitTexts(
      ctx,
      [{ t: kit.box.label, x: 0.5, y: 0.53, size: 0.6, font: 'display', color: '#FFFFFF', foil: true, italic: false, weight: 700, tracking: 0.04, maxW: 0.7, rotate: 0 }],
      W,
      H,
      kit,
      fonts,
      { title: '', name: null },
    );
  }
  return c;
}

/** A foil star for a thread (ornaments with no art of their own). */
export function paintKitStar(kit: PopupKit): HTMLCanvasElement {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  const a = kit.palette.accent;
  ctx.translate(S / 2, S / 2);
  const path = new Path2D();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? S * 0.46 : S * 0.19;
    const t = (Math.PI * i) / 5 - Math.PI / 2;
    if (i === 0) path.moveTo(Math.cos(t) * r, Math.sin(t) * r);
    else path.lineTo(Math.cos(t) * r, Math.sin(t) * r);
  }
  path.closePath();
  const g = ctx.createLinearGradient(-S / 2, -S / 2, S / 2, S / 2);
  g.addColorStop(0, shade(a, 0.7));
  g.addColorStop(0.5, a);
  g.addColorStop(1, shade(a, -0.4));
  ctx.fillStyle = g;
  ctx.fill(path);
  ctx.strokeStyle = shade(a, -0.5);
  ctx.lineWidth = 2;
  ctx.stroke(path);
  return c;
}

/** A soft diagonal band of light: the sheen that crosses the closed cover. */
export function paintSheen(): HTMLCanvasElement {
  const [c, ctx] = canvas(256, 8);
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0.34, 'rgba(255,255,255,0)');
  g.addColorStop(0.47, 'rgba(255,244,214,0.2)');
  g.addColorStop(0.5, 'rgba(255,250,235,0.55)');
  g.addColorStop(0.53, 'rgba(255,244,214,0.2)');
  g.addColorStop(0.66, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 8);
  return c;
}
