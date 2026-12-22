/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Name in Lights": the event's name as a neon sign on a 2:1 canvas. The line
 * breaking is pure and tested; the drawing needs a DOM.
 */
type Rgb = readonly [number, number, number];

export const NAME_MAX = 40;
/** Self-hosted (public/fonts): one flowing line, like bent glass tube. */
export const NEON_FACE = 'Sacramento';

/** One or two lines, broken where they balance best. */
export function neonLines(name: string): string[] {
  const t = name.replace(/\s+/g, ' ').trim();
  const s = t.length > NAME_MAX ? `${t.slice(0, NAME_MAX - 1).trimEnd()}…` : t;
  if (s.length <= 11) return s === '' ? [] : [s];
  const words = s.split(' ');
  if (words.length === 1) return [s];
  let best = [s], score = s.length;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const longest = Math.max(a.length, b.length);
    if (longest < score) { score = longest; best = [a, b]; }
  }
  return best;
}

const css = (c: Rgb, k = 1) => `rgb(${c.map((v) => Math.round(Math.min(1, v * k) * 255)).join(',')})`;

export function drawNameInLights(name: string, colors: readonly [Rgb, Rgb]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const x = c.getContext('2d');
  const lines = neonLines(name);
  if (!x || lines.length === 0) return c;
  const face = (px: number) => `${px}px ${NEON_FACE}, "Snell Roundhand", cursive`;
  let px = 330;
  for (; px > 60; px -= 6) {
    x.font = face(px);
    if (Math.max(...lines.map((l) => x.measureText(l).width)) < 880 && px * 1.12 * lines.length < 420) break;
  }
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineJoin = 'round';
  lines.forEach((l, i) => {
    const y = 256 + (i - (lines.length - 1) / 2) * px * 1.08;
    const col = i === 0 || lines.length === 1 ? colors[0] : colors[1];
    // The glow on the wall, then the coloured tube, then the hot core.
    for (const [blur, w, a] of [[70, 10, 0.55], [32, 9, 0.8], [12, 8, 1]] as const) {
      x.save();
      x.shadowColor = css(col);
      x.shadowBlur = blur;
      x.globalAlpha = a;
      x.strokeStyle = css(col, 1.1);
      x.lineWidth = w;
      x.strokeText(l, 512, y);
      x.restore();
    }
    x.strokeStyle = 'rgba(255,255,255,0.96)';
    x.lineWidth = 2.6;
    x.strokeText(l, 512, y);
    x.fillStyle = css([col[0] * 0.5 + 0.5, col[1] * 0.5 + 0.5, col[2] * 0.5 + 0.5]);
    x.globalAlpha = 0.9;
    x.fillText(l, 512, y);
    x.globalAlpha = 1;
  });
  return c;
}
