/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The giant book's shapes and print (pieces/book.ts): boards, rounded spine,
 * page block, and the cover painted sharp on a canvas from the set's words.
 *
 * Everything is made for a book ONE metre tall, spine to the left (-x), front
 * cover toward +z, standing on y = 0. The big book and the pile of copies
 * scale the same shapes.
 */
import * as THREE from 'three';
import { coverFontCss } from '../../../cover/templates';
import type { SetKit } from '../kit';

export const PINK = '#ff2e9a';
export const BOOK = {
  w: 0.665, t: 0.165,
  /** Board thickness, and how far the boards stand out past the pages. */
  board: 0.017, over: 0.017,
  /** Where the front board turns. */
  hingeX: -0.665 / 2 + 0.028,
} as const;
const BOARD_X = -BOOK.w / 2 + 0.043;
const BOARD_W = BOOK.w / 2 - BOARD_X;

export interface BookWords {
  /** The title, a line each; a line in `hot` is printed in pink. */
  title: string[]; hot: string;
  /** Small print, top right; words between * are pink. */
  blurb: string[];
  author: string;
}

/* ── Shapes ─────────────────────────────────────────────────────────── */

/** A flat outline in (x, z), stood up along y from 0 to `h`. */
function upright(points: THREE.Vector2[], h: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, -p.y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  return g;
}

function mapUv(g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => [number, number]): THREE.BufferGeometry {
  const p = g.getAttribute('position'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) uv.set(f(p.getX(i), p.getY(i), p.getZ(i)), i * 2);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** One board, its hinge side at x = 0, its back at z = 0. Its print is mapped over the whole face. */
export function boardGeometry(): THREE.BufferGeometry {
  const r = 0.007, w = BOARD_W, bev = 0.0035;
  const s = new THREE.Shape();
  const x0 = bev, x1 = w - bev, y0 = bev, y1 = 1 - bev;
  s.moveTo(x0, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1); s.lineTo(x0, y1); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: BOOK.board - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 5 });
  g.translate(0, 0, bev);
  return mapUv(g, (x, y) => [x / w, y]);
}

/** The cloth spine: a groove by each board, then a round back. Closed strip with real thickness. */
export function spineGeometry(): THREE.BufferGeometry {
  const T = BOOK.t / 2, left = -BOOK.w / 2, thick = 0.007;
  const half: THREE.Vector2[] = [
    new THREE.Vector2(BOARD_X + 0.004, T - 0.005), new THREE.Vector2(BOARD_X - 0.004, T - 0.006),
    new THREE.Vector2(BOARD_X - 0.012, T - 0.011), new THREE.Vector2(BOARD_X - 0.02, T - 0.012),
    new THREE.Vector2(BOARD_X - 0.028, T - 0.006),
  ];
  const outer = [...half];
  const N = 18;
  for (let i = 0; i <= N; i++) {
    const a = Math.PI / 2 - (Math.PI * i) / N;
    outer.push(new THREE.Vector2(left + 0.008 - Math.cos(a) * 0.034, Math.sin(a) * (T + 0.001)));
  }
  outer.push(...[...half].reverse().map((p) => new THREE.Vector2(p.x, -p.y)));
  const inner = outer.map((p) => new THREE.Vector2(p.x + thick * 0.8, p.y * (1 - thick / T))).reverse();
  // Smooth across the round back: weld, then average.
  const g = upright([...outer, ...inner], 1);
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getY(i)) > 0.5) continue;
    const x = p.getX(i), z = p.getZ(i);
    if (x > left + 0.006 || n.getX(i) > 0.2) continue;
    const v = new THREE.Vector3((x - left - 0.008) / 0.034 ** 2, 0, z / T ** 2).normalize();
    n.setXYZ(i, v.x, 0, v.z);
  }
  return mapUv(g, (_, y, z) => [(z + T) / (2 * T), y]);
}

/** The pages as one block: rounded at the back, hollow at the front edge. `v` runs across the leaves. */
export function blockGeometry(): THREE.BufferGeometry {
  const Z = BOOK.t / 2 - BOOK.board, left = -BOOK.w / 2 + 0.012, right = BOOK.w / 2 - BOOK.over;
  const pts: THREE.Vector2[] = [];
  const N = 12;
  for (let i = 0; i <= N; i++) { const s = 1 - (2 * i) / N; pts.push(new THREE.Vector2(left - Math.sqrt(1 - s * s) * 0.026, s * Z)); }
  for (let i = 0; i <= N; i++) { const s = -1 + (2 * i) / N; pts.push(new THREE.Vector2(right - (1 - s * s) * 0.014, s * Z)); }
  const g = upright(pts, 1 - BOOK.over * 2);
  g.translate(0, BOOK.over, 0);
  return mapUv(g, (x, y, z) => [(x + y) * 0.9, (z + Z) / (2 * Z)]);
}

/* ── Print ──────────────────────────────────────────────────────────── */

const DIDONE = (px: number) => `500 ${px}px "Bodoni Moda", "Cover Playfair", Didot, Georgia, serif`;
const TYPED = (px: number) => `700 ${px}px "Courier New", Courier, "Cutive Mono", monospace`;

/** Repeatable noise, so every phone prints the same book. */
function rng(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** The lettering only: used for the print, for its own light, and pressed into the cloth. */
function coverWords(g: CanvasRenderingContext2D, w: number, h: number, words: BookWords, white: string, pink: string): void {
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  // Small print, top right, then its pink rule.
  const bp = h * 0.0235, bx = w * 0.475;
  g.font = TYPED(bp);
  words.blurb.forEach((line, i) => {
    let x = bx;
    line.split('*').forEach((part, k) => {
      g.fillStyle = k % 2 === 1 ? pink : white;
      for (const ch of part.toUpperCase()) { g.fillText(ch, x, h * 0.082 + i * bp * 1.5); x += g.measureText(ch).width * 1.04; }
    });
  });
  g.fillStyle = pink;
  g.fillRect(bx, h * 0.082 + words.blurb.length * bp * 1.5 + h * 0.004, w * 0.36, h * 0.0052);
  // The title: narrow Didone, set tight, as on her cover.
  const n = Math.max(1, words.title.length), lead = (h * 0.545) / n, px = lead * 1.13, squeeze = 0.86;
  g.font = DIDONE(px);
  const widest = Math.max(...words.title.map((l) => g.measureText(l).width)) * squeeze;
  const fit = Math.min(1, (w * 0.84) / Math.max(1, widest));
  words.title.forEach((line, i) => {
    g.save();
    g.translate(w * 0.085, h * 0.375 + lead * i);
    g.scale(squeeze * fit, 1);
    g.fillStyle = g.strokeStyle = line === words.hot ? pink : white;
    g.lineWidth = px * 0.012; g.lineJoin = 'round';
    g.fillText(line, 0, 0); g.strokeText(line, 0, 0); // a hair heavier: thin strokes vanish at three metres
    g.restore();
  });
  // The author, across the foot.
  const ap = h * 0.0285;
  g.font = TYPED(ap); g.fillStyle = pink;
  const chars = [...words.author.toUpperCase()], step = g.measureText('M').width * 1.12;
  let x = Math.max(w * 0.06, w * 0.93 - chars.length * step);
  const sx = Math.min(1, (w * 0.87) / (chars.length * step));
  for (const ch of chars) { g.save(); g.translate(x, h * 0.942); g.scale(sx, 1); g.fillText(ch, 0, 0); g.restore(); x += step * sx; }
}

function spineWords(g: CanvasRenderingContext2D, w: number, h: number, words: BookWords, white: string, pink: string): void {
  g.save();
  g.translate(w / 2, 0); g.rotate(Math.PI / 2);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const px = w * 0.62;
  g.font = DIDONE(px);
  const gap = px * 0.24, all = words.title.reduce((s, l) => s + g.measureText(l).width + gap, -gap);
  const k = Math.min(0.92, (h * 0.62) / all);
  let x = h * 0.055;
  for (const l of words.title) {
    g.save(); g.translate(x, 0); g.scale(k, 1);
    g.fillStyle = l === words.hot ? pink : white; g.fillText(l, 0, 0);
    g.restore();
    x += (g.measureText(l).width + gap) * k;
  }
  const last = words.author.trim().split(/\s+/).pop() ?? '';
  g.font = TYPED(w * 0.3); g.textAlign = 'right'; g.fillStyle = pink;
  g.fillText(last.toUpperCase(), h * 0.955, 0);
  g.restore();
}

export interface BookArt {
  /** Front board: [face, edges]. */
  cover: THREE.Material[];
  /** Plain black boards. */
  cloth: THREE.MeshPhysicalMaterial;
  spine: THREE.MeshPhysicalMaterial;
  pages: THREE.MeshStandardMaterial;
  endpaper: THREE.MeshStandardMaterial;
  /** Where the band of light on the front cover is, about -0.5 to 2. */
  sweep: { value: number };
}

const made = new WeakMap<SetKit, Promise<BookArt>>();

/** The book's materials, painted once per set (the big book and the pile share them). */
export function bookArt(kit: SetKit, words: BookWords): Promise<BookArt> {
  let p = made.get(kit);
  if (!p) { p = paintArt(kit, words); made.set(kit, p); }
  return p;
}

async function paintArt(kit: SetKit, words: BookWords): Promise<BookArt> {
  await kit.fonts(['playfair']);
  // Bodoni Moda is one of the site's own faces (public/fonts/fonts.css); without it Playfair stands in.
  await document.fonts.load('500 100px "Bodoni Moda"').catch(() => []);
  const W = 1024, H = Math.round(W / BOARD_W);
  const front = kit.paint(W, H, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0, '#322b34'); s.addColorStop(0.3, '#151217'); s.addColorStop(0.62, '#0a080b'); s.addColorStop(1, '#1c1019');
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    coverWords(g, w, h, words, '#ffffff', PINK);
  });
  const lit = kit.paint(W, H, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); coverWords(g, w, h, words, '#ffffff', PINK); });
  const bump = kit.paint(512, 768, (g, w, h) => {
    linen(g, w, h);
    g.globalAlpha = 0.9; coverWords(g, w, h, words, '#ffffff', '#ffffff');
  });
  bump.colorSpace = THREE.NoColorSpace;
  const cloth = kit.mat('satin', '#0c0a0d');
  cloth.roughness = 0.42; cloth.clearcoat = 0.3; cloth.clearcoatRoughness = 0.25; cloth.specularIntensity = 0.55;
  const face = kit.own(cloth.clone());
  face.color.set('#ffffff'); face.map = front; face.bumpMap = bump; face.bumpScale = 1.4;
  face.emissive.set('#ffffff'); face.emissiveMap = lit; face.emissiveIntensity = 0.85;
  // Black lacquer straight on mirrors nothing and turns into a hole in the picture: give it
  // the scene's own pink along two edges, and a slow band of light.
  const sweep = { value: -0.5 };
  face.onBeforeCompile = (sh) => {
    sh.uniforms.uSweep = sweep;
    sh.fragmentShader = `uniform float uSweep;\n${sh.fragmentShader}`.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float band = exp(-pow((vMapUv.x + (1. - vMapUv.y) * .55 - uSweep) * 5.5, 2.));
      totalEmissiveRadiance *= 1. + band * .6;
      totalEmissiveRadiance += vec3(.16, .11, .15) * band + vec3(.34, .02, .16) * (exp(-(1. - vMapUv.x) * 9.) * .55 + exp(-vMapUv.y * 8.) * .5);`);
  };
  const spineMap = (base: string) => kit.paint(150, 1024, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    spineWords(g, w, h, words, '#ffffff', PINK);
    g.fillStyle = '#e2ac48'; // gold tooling at head and foot
    for (const y of [0.018, 0.028, 0.972, 0.982]) g.fillRect(0, h * y - 2, w, 4);
  });
  const spine = kit.own(cloth.clone());
  spine.color.set('#ffffff'); spine.map = spineMap('#0c0a0d');
  spine.emissive.set('#ffffff'); spine.emissiveMap = spineMap('#000000'); spine.emissiveIntensity = 0.62;
  const leaves = kit.paint(256, 256, (g, w, h) => {
    const r = rng(77);
    g.fillStyle = '#f3ead8'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      const sig = y % 32 < 3 ? 0.32 : 0; // the folded sections a sewn book is made of
      g.fillStyle = `rgba(96,70,44,${(0.04 + r() * 0.2 + sig).toFixed(3)})`;
      g.fillRect(0, y, w, 1 + r());
    }
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(255,250,238,${(r() * 0.4).toFixed(2)})`; g.fillRect(r() * w, r() * h, 20 + r() * 80, 1); }
  });
  leaves.wrapS = leaves.wrapT = THREE.RepeatWrapping;
  const pages = kit.own(new THREE.MeshStandardMaterial({ map: leaves, roughness: 0.82, emissive: '#ffffff', emissiveMap: leaves, emissiveIntensity: 0.12 }));
  const paper = kit.paint(256, 384, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, w, 0);
    s.addColorStop(0, '#ff0f86'); s.addColorStop(1, '#ff4fae');
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,214,140,.75)'; g.lineWidth = 1.6; // a gold fan pattern, as good endpapers have
    const R = 32;
    for (let y = 0, row = 0; y < h + R; y += R / 2, row++) for (let x = (row % 2) * R; x < w + R; x += R * 2) {
      for (const k of [1, 0.66, 0.33]) { g.beginPath(); g.arc(x, y, R * k, Math.PI, 0); g.stroke(); }
    }
  });
  const endpaper = kit.own(new THREE.MeshStandardMaterial({ map: paper, roughness: 0.5, emissive: '#ffffff', emissiveMap: paper, emissiveIntensity: 0.35, side: THREE.DoubleSide, forceSinglePass: true }));
  return { cover: [face, cloth], cloth, spine, pages, endpaper, sweep };
}

/** Woven cloth, for a bump map: mid grey with a fine over-and-under. */
function linen(g: CanvasRenderingContext2D, w: number, h: number): void {
  const r = rng(9);
  g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(255,255,255,${(r() * 0.16).toFixed(3)})`; g.fillRect(0, y, w, 1); }
  for (let x = 0; x < w; x += 2) { g.fillStyle = `rgba(0,0,0,${(r() * 0.18).toFixed(3)})`; g.fillRect(x, 0, 1, h); }
}

/**
 * The loose pages, four cells in one picture (2 x 2): three right-hand pages
 * with a line of hers in large italics, and a left-hand page. Light from the
 * fold is painted in, strongest at the gutter.
 */
export function pageAtlas(kit: SetKit, quotes: string[]): THREE.CanvasTexture {
  return kit.paint(1024, 1536, (g, W, H) => {
    const w = W / 2, h = H / 2;
    for (let i = 0; i < 4; i++) {
      g.save();
      g.translate((i % 2) * w, Math.floor(i / 2) * h);
      g.beginPath(); g.rect(0, 0, w, h); g.clip();
      g.fillStyle = '#fff4e0'; g.fillRect(0, 0, w, h);
      const left = i === 3;
      const s = g.createLinearGradient(left ? w : 0, 0, left ? 0 : w, 0);
      s.addColorStop(0, 'rgba(255,40,150,.85)'); s.addColorStop(0.16, 'rgba(255,90,175,.42)'); s.addColorStop(0.6, 'rgba(255,150,205,.1)'); s.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = s; g.fillRect(0, 0, w, h);
      if (left) {
        g.fillStyle = '#d99a2b'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        g.font = coverFontCss('playfair', h * 0.5); g.fillText('“', w * 0.47, h * 0.68);
      } else {
        const words = (quotes[i % Math.max(1, quotes.length)] ?? '').split(' ');
        const lines: string[] = [];
        for (const x of words) { const l = lines[lines.length - 1]; if (l !== undefined && (l + x).length < 9) lines[lines.length - 1] = `${l} ${x}`; else lines.push(x); }
        g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.font = coverFontCss('playfair', 100, { italic: true });
        const px = Math.min(104, (100 * w * 0.74) / Math.max(1, ...lines.map((l) => g.measureText(l).width)));
        g.font = g.font.replace('100px', `${Math.round(px)}px`);
        const y0 = h * 0.5 - (lines.length * px * 1.1) / 2 + px * 0.6;
        lines.forEach((l, k) => { g.fillStyle = k === lines.length - 1 ? '#f0128a' : '#17131a'; g.fillText(l, w * 0.16, y0 + k * px * 1.1); });
        g.fillStyle = '#f0128a'; g.fillRect(w * 0.16, y0 + lines.length * px * 1.1 - px * 0.55, w * 0.42, 6);
      }
      g.restore();
    }
  });
}

/** Top of a round stage: black, a soft sheen, gold inlay, lettering let in along the edge (read from the front). */
export async function stageTop(kit: SetKit, ring: string): Promise<{ map: THREE.CanvasTexture; lit: THREE.CanvasTexture }> {
  await kit.fonts(['playfair']);
  const S = ring === '' ? 512 : 1536, words = ring.toUpperCase();
  const inlay = (g: CanvasRenderingContext2D) => {
    const c = S / 2;
    g.strokeStyle = '#eab24c'; g.fillStyle = '#f2c46d';
    for (const [k, lw] of [[0.965, 5], [0.845, 2.5]] as const) { g.lineWidth = lw * (S / 1536); g.beginPath(); g.arc(c, c, c * k, 0, Math.PI * 2); g.stroke(); }
    if (words === '') return;
    const px = c * 0.078, rad = c * 0.884;
    g.font = `700 ${px}px "Cover Playfair", Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    // As many whole repeats as fit, spread evenly; one starts centred at the front.
    const text = `${words}  ✦  `, wide = [...text].reduce((s, ch) => s + g.measureText(ch).width + px * 0.16, 0);
    const n = Math.max(1, Math.floor((Math.PI * 2 * rad) / wide)), k = (Math.PI * 2) / (n * wide);
    let a = ([...words].reduce((s, ch) => s + g.measureText(ch).width + px * 0.16, 0) * k) / 2;
    for (let i = 0; i < n; i++) for (const ch of text) {
      const adv = (g.measureText(ch).width + px * 0.16) * k;
      a -= adv / 2;
      g.save(); g.translate(c + Math.sin(a) * rad * -1, c + Math.cos(a) * rad); g.rotate(a); g.fillText(ch, 0, px * 0.34); g.restore();
      a -= adv / 2;
    }
  };
  const map = kit.paint(S, S, (g) => {
    const c = S / 2, s = g.createRadialGradient(c, c * 0.8, S * 0.03, c, c, c);
    s.addColorStop(0, '#2b1523'); s.addColorStop(0.5, '#120b10'); s.addColorStop(1, '#0a070a');
    g.fillStyle = s; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(255,255,255,.025)'; g.lineWidth = 1;
    for (let r = 6; r < c * 0.84; r += 5) { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); }
    inlay(g);
  });
  const lit = kit.paint(S, S, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.globalAlpha = 0.75; inlay(g); });
  return { map, lit };
}
