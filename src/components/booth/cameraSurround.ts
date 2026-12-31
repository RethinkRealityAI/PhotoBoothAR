/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The picture beyond the 9:16 photo. On a tall phone the photo reaches both
 * sides and none of this shows. On a shorter one the whole Frame does not fit
 * at full width above the controls, and the room beside it is filled by the
 * finished picture itself, Frame and all, carried on outward: mirrored at the
 * edge, so no line shows where the photo ends, then softer and darker the
 * further out it goes (Dapo, Dec 31 2026: no inner border where Frames stop).
 *
 * Display only: it is a separate canvas, never part of a photo or a clip.
 */
import { coversScreen, mirrorCopies, type Rect } from '../../lib/studio/stageLayout';

export interface SurroundTarget {
  canvas: HTMLCanvasElement;
  /** The stage inside the canvas, in the canvas's own pixels. */
  box: Rect;
  /** Canvas pixels per CSS pixel. */
  scale: number;
}

// Kept above the size under which browsers move a canvas to the CPU (see
// backlight.ts); only its corner is used.
const SOFT_W = 270;
const SOFT_H = 480;
const MID_W = 180;
const MID_H = 320;
const CELL_W = 45;
const CELL_H = 80;
const UP_W = 90;
const UP_H = 158;
const UP_Y = MID_H + 1;

/** How far past the edge the sharp mirrored picture lasts, in CSS px (short: a
 *  cover's lettering must not read a second time), and in how many steps it fades. */
const FADE = 26;
/** The shade takes this many times as long to come in. */
const SHADE = 2;
const FADE_STEPS = 12;
/** How dark it is that far out: enough to tell the photo from its surroundings. */
const DIM = 0.45;

/** Costing more than this per draw, it is drawn on one stage picture in three. */
const SLOW_MS = 3;

export class CameraSurround {
  private ms = 0;
  private draws = 0;
  private soft: CanvasRenderingContext2D | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  /** `stage` holds the finished picture. */
  draw(target: SurroundTarget, stage: HTMLCanvasElement) {
    // Dressing must never cost the guest frames: a slow device gets fewer.
    if (++this.draws % 3 !== 0 && this.ms > SLOW_MS) return;
    const t = performance.now();
    this.paint(target, stage);
    if (this.draws > 10) this.ms += (performance.now() - t - this.ms) * 0.1;
  }

  private paint({ canvas, box: r, scale }: SurroundTarget, stage: HTMLCanvasElement) {
    const W = canvas.width;
    const H = canvas.height;
    if (W < 2 || H < 2 || r.w < 2 || coversScreen(r, W, H)) return;
    if (this.ctx?.canvas !== canvas) this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.soft) {
      const c = document.createElement('canvas');
      c.width = SOFT_W;
      c.height = SOFT_H;
      this.soft = c.getContext('2d');
    }
    const ctx = this.ctx;
    const soft = this.soft;
    if (!ctx || !soft) return;

    // Shrunk in two steps (one big step samples single pixels and shimmers),
    // then back up in two, so the cells do not show.
    const c = soft.canvas;
    soft.drawImage(stage, 0, 0, MID_W, MID_H);
    soft.drawImage(c, 0, 0, MID_W, MID_H, 0, 0, CELL_W, CELL_H);
    soft.drawImage(c, 0, 0, CELL_W, CELL_H, 0, UP_Y, UP_W, UP_H);
    soft.drawImage(c, 0, UP_Y, UP_W, UP_H, 0, 0, MID_W, MID_H);
    const [left, right] = mirrorCopies(r.x, r.w, W);
    const [up, down] = mirrorCopies(r.y, r.h, H);
    for (let i = -left; i <= right; i++) {
      for (let j = -up; j <= down; j++) {
        if (i === 0 && j === 0) continue; // the picture itself stands there
        ctx.save();
        ctx.translate(r.x + (i + 0.5) * r.w, r.y + (j + 0.5) * r.h);
        ctx.scale(i % 2 === 0 ? 1 : -1, j % 2 === 0 ? 1 : -1);
        // A pixel over on each side, so no line shows between copies.
        ctx.drawImage(c, 1, 1, MID_W - 2, MID_H - 2, -r.w / 2 - 1, -r.h / 2 - 1, r.w + 2, r.h + 2);
        ctx.restore();
      }
    }

    const fade = Math.min(FADE * scale, r.w / 2);
    if (left > 0) this.side(ctx, stage, r, fade, -1, r.x, H);
    if (right > 0) this.side(ctx, stage, r, fade, 1, W - r.x - r.w, H);
  }

  /** The sharp picture mirrored over one edge, fading into the soft copy, and the shade over both. */
  private side(ctx: CanvasRenderingContext2D, stage: HTMLCanvasElement, r: Rect, fade: number, dir: -1 | 1, gap: number, H: number) {
    const edge = dir < 0 ? r.x : r.x + r.w;
    const step = Math.max(1, Math.ceil(fade / FADE_STEPS));
    const toStage = stage.width / r.w;
    ctx.save();
    // From here on, x counts outward from the edge.
    ctx.translate(edge, 0);
    ctx.scale(dir, 1);
    for (let x = 0; x < fade && x < gap; x += step) {
      const inX = dir < 0 ? x : r.w - x - step;
      ctx.save();
      ctx.globalAlpha = 1 - x / fade;
      // Outward of the edge is inward of the picture: turned over once more on the right.
      ctx.translate(x + step / 2, r.y);
      if (dir > 0) ctx.scale(-1, 1);
      ctx.drawImage(stage, inX * toStage, 0, step * toStage, stage.height, -step / 2, 0, step, r.h);
      ctx.restore();
    }
    const shade = ctx.createLinearGradient(0, 0, fade * SHADE, 0);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, `rgba(0,0,0,${DIM})`);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, gap, H);
    ctx.restore();
  }
}
