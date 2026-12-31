/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Draws a family's name into a Frame's plaque or cinema board
 * (lib/familyLettering). The letters are built once per name and size on their
 * own small canvas and then only copied, because the booth's preview redraws
 * every picture.
 */
import { familyWords, type LetteringBox, type LetteringFinish } from './familyLettering';

const FACES: Record<LetteringFinish, { family: string; weight: string; file: string; fallback: string }> = {
  gold: { family: 'Family Gold', weight: '700', file: 'cinzel-latin-700-normal.woff2', fallback: 'Georgia, serif' },
  marquee: { family: 'Family Marquee', weight: '400', file: 'anton-latin-400-normal.woff2', fallback: '"Arial Narrow", Impact, sans-serif' },
};
const fontCss = (f: LetteringFinish, px: number) => `${FACES[f].weight} ${px}px "${FACES[f].family}", ${FACES[f].fallback}`;

const loads = new Map<LetteringFinish, Promise<void>>();
const ready = new Set<LetteringFinish>();

/** Loads the finish's typeface once. Never rejects: the fallback face still reads. */
export function loadFamilyFont(finish: LetteringFinish): Promise<void> {
  let p = loads.get(finish);
  if (!p) {
    const f = FACES[finish];
    p = (async () => {
      if (typeof FontFace === 'undefined') return;
      const face = new FontFace(f.family, `url(/fonts/cover/${f.file}) format("woff2")`, { weight: f.weight });
      await face.load();
      document.fonts.add(face);
      ready.add(finish);
    })().catch((e) => {
      loads.delete(finish); // the next Frame tries again
      console.warn('[lettering] family font failed to load', e);
    });
    loads.set(finish, p);
  }
  return p;
}

/** Font size that fills the row without running out of it. */
function fitPx(g: CanvasRenderingContext2D, finish: LetteringFinish, text: string, w: number, h: number, track: number): number {
  g.font = fontCss(finish, 100);
  const m = g.measureText(text);
  const cap = (m.actualBoundingBoxAscent || 72) + Math.max(0, m.actualBoundingBoxDescent || 0);
  const wide = m.width + 100 * track * Math.max(0, [...text].length - 1);
  return Math.min((w / Math.max(1, wide)) * 100, (h / cap) * 100);
}

interface Run { ch: string; x: number }
function layout(g: CanvasRenderingContext2D, text: string, cx: number, spacing: number): Run[] {
  // Whole-prefix widths keep the typeface's own kerning.
  const chars = [...text];
  const total = g.measureText(text).width + spacing * (chars.length - 1);
  let prefix = '';
  return chars.map((ch, i) => {
    const x = cx - total / 2 + g.measureText(prefix + ch).width - g.measureText(ch).width + spacing * i;
    prefix += ch;
    return { ch, x };
  });
}

/** Raised gold letters: a bronze side, a polished face and a thin bright rim. */
function goldLine(g: CanvasRenderingContext2D, text: string, cx: number, base: number, px: number, deep: number, track: number) {
  g.font = fontCss('gold', px);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const run = layout(g, text, cx, px * track);
  const m = g.measureText('H');
  const top = base - (m.actualBoundingBoxAscent || px * 0.7);
  const each = (fn: (r: Run) => void) => run.forEach(fn);
  if (deep > 0.4) {
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.7)';
    g.shadowBlur = px * 0.12;
    g.shadowOffsetY = px * 0.06;
    g.fillStyle = '#3a2208';
    each((r) => g.fillText(r.ch, r.x + deep * 0.35, base + deep));
    g.restore();
    for (let d = deep; d > 0; d -= 0.75) {
      const t = d / deep;
      g.fillStyle = `rgb(${Math.round(142 - 70 * t)},${Math.round(92 - 50 * t)},${Math.round(30 - 18 * t)})`;
      each((r) => g.fillText(r.ch, r.x + d * 0.35, base + d));
    }
  }
  const face = g.createLinearGradient(0, top, 0, base);
  face.addColorStop(0, '#fff6d2');
  face.addColorStop(0.3, '#f1cd76');
  face.addColorStop(0.5, '#c98f34');
  face.addColorStop(0.56, '#f7dc92');
  face.addColorStop(0.82, '#e0ac4c');
  face.addColorStop(1, '#a86f20');
  g.fillStyle = face;
  each((r) => g.fillText(r.ch, r.x, base));
  const rim = g.createLinearGradient(0, top, 0, base);
  rim.addColorStop(0, 'rgba(255,252,232,0.95)');
  rim.addColorStop(0.6, 'rgba(255,236,178,0.35)');
  rim.addColorStop(1, 'rgba(110,66,14,0.55)');
  g.strokeStyle = rim;
  g.lineWidth = Math.max(0.6, px * 0.012);
  g.lineJoin = 'round';
  each((r) => g.strokeText(r.ch, r.x, base));
}

/** Black plastic letters hung on a lit board: each a hair off straight, as they are. */
function marqueeLine(g: CanvasRenderingContext2D, text: string, cx: number, base: number, px: number, track: number) {
  g.font = fontCss('marquee', px);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  layout(g, text, cx, px * track).forEach((r, i) => {
    if (r.ch === ' ') return;
    const k = Math.sin((i + 1) * 12.9898 + text.length * 4.1) * 43758.5453;
    const j = (k - Math.floor(k)) - 0.5;
    g.save();
    g.translate(r.x, base + j * px * 0.018);
    g.rotate(j * 0.022);
    g.shadowColor = 'rgba(74,40,8,0.5)';
    g.shadowBlur = px * 0.05;
    g.shadowOffsetX = px * 0.022;
    g.shadowOffsetY = px * 0.03;
    g.fillStyle = '#17110f';
    g.fillText(r.ch, 0, 0);
    g.restore();
  });
}

function build(finish: LetteringFinish, stored: string, w: number, h: number, pad: number): HTMLCanvasElement | null {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w + pad * 2);
  cv.height = Math.ceil(h + pad * 2);
  const g = cv.getContext('2d');
  if (!g) return null;
  const words = familyWords(stored);
  const lead = words.lead.toUpperCase();
  const name = words.name.toUpperCase();
  const cx = pad + w / 2;
  const leadTrack = finish === 'gold' ? 0.22 : 0.08;
  const nameTrack = finish === 'gold' ? 0.02 : 0.045;
  const leadRow = h * (finish === 'gold' ? 0.16 : 0.24);
  const leadPx = fitPx(g, finish, lead, w * 0.7, leadRow, leadTrack);
  const nameRow = h * (finish === 'gold' ? 0.56 : 0.58);
  const namePx = fitPx(g, finish, name, w, nameRow, nameTrack);
  g.font = fontCss(finish, namePx);
  const nm = g.measureText(name);
  const nameH = nm.actualBoundingBoxAscent || nameRow;
  // A long name is a shorter line: keep the pair together, centred in the box.
  const gap = h * 0.12;
  const top = pad + (h - leadRow - gap - nameH) / 2;
  const leadBase = top + leadRow;
  const nameBase = leadBase + gap + nameH;
  if (finish === 'gold') {
    goldLine(g, lead, cx, leadBase, leadPx, 0, leadTrack);
    goldLine(g, name, cx, nameBase, namePx, namePx * 0.07, nameTrack);
  } else {
    marqueeLine(g, lead, cx, leadBase, leadPx, leadTrack);
    marqueeLine(g, name, cx, nameBase, namePx, nameTrack);
  }
  return cv;
}

const cache = new Map<string, HTMLCanvasElement>();

/** Letter `stored` into the box (fractions of the w×h picture). */
export function drawFamilyLettering(
  ctx: CanvasRenderingContext2D, w: number, h: number, box: LetteringBox, finish: LetteringFinish, stored: string,
) {
  void loadFamilyFont(finish);
  const bw = Math.round(box.w * w);
  const bh = Math.round(box.h * h);
  const pad = Math.ceil(bh * 0.2);
  const key = `${finish}|${ready.has(finish) ? 1 : 0}|${bw}x${bh}|${stored}`;
  let art = cache.get(key);
  if (!art) {
    const made = build(finish, stored, bw, bh, pad);
    if (!made) return;
    // The preview and the photo, for a couple of names, is all that is ever needed.
    if (cache.size >= 6) cache.delete(cache.keys().next().value as string);
    cache.set(key, made);
    art = made;
  }
  ctx.drawImage(art, Math.round(box.x * w) - pad, Math.round(box.y * h) - pad);
}
