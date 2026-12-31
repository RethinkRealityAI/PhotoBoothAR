/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The camera picture beyond the 9:16 photo: the camera viewport is everything
 * above the controls, edge to edge, while the whole Frame shows (Dapo, Dec 31
 * 2026: "it should take the full space above the controls, the bottom can still
 * be the booth theme").
 *
 * Two layers, both lined up with the stage so the picture runs on over its edge:
 *   1. the whole camera, sharp: a 4:3 camera (Booth asks for one) is wider than
 *      the photo, so this is real picture on both sides of a phone.
 *   2. past the camera's own edges (an unfolded Fold, a laptop, a phone that
 *      only gives 16:9), the same picture mirrored outward and softened.
 * With an effect or a Scene on, the raw camera would not match, so the stage's
 * finished picture is mirrored outward instead.
 *
 * Display only: it is a separate canvas, never part of a photo or a clip.
 */
import { coversScreen, mirrorCopies, wholeCameraRect, type Rect } from '../../lib/studio/stageLayout';

export interface SurroundTarget {
  canvas: HTMLCanvasElement;
  /** The stage inside the canvas, in the canvas's own pixels. */
  box: Rect;
}

export interface SurroundPicture {
  camera: CanvasImageSource;
  vw: number;
  vh: number;
  mirror: boolean;
  zoom: number;
  /** Brightness, exactly as the stage applies it (-1..1). */
  tone: number;
  /** The camera is shown as it is (no effect, no Scene). */
  plain: boolean;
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

/** Costing more than this per draw, it is drawn on one stage picture in three. */
const SLOW_MS = 3;

export class CameraSurround {
  private ms = 0;
  private draws = 0;
  private soft: CanvasRenderingContext2D | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  /** `stage` holds the camera picture only: call before Props and Frame are drawn. */
  draw(target: SurroundTarget, stage: HTMLCanvasElement, p: SurroundPicture) {
    // Dressing must never cost the guest frames: a slow device gets fewer.
    if (++this.draws % 3 !== 0 && this.ms > SLOW_MS) return;
    const t = performance.now();
    this.paint(target, stage, p);
    if (this.draws > 10) this.ms += (performance.now() - t - this.ms) * 0.1;
  }

  private paint({ canvas, box }: SurroundTarget, stage: HTMLCanvasElement, p: SurroundPicture) {
    const W = canvas.width;
    const H = canvas.height;
    if (W < 2 || H < 2 || box.w < 2 || coversScreen(box, W, H)) return;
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

    // The picture that runs on past the edges: the whole camera, or the
    // stage's own when an effect or a Scene changed it.
    const whole = p.plain ? wholeCameraRect(box, p.vw, p.vh, p.zoom) : null;
    const r = whole ?? box;

    if (!coversScreen(r, W, H)) {
      // Shrunk in two steps (one big step samples single pixels and shimmers),
      // then back up in two, so the cells do not show.
      const c = soft.canvas;
      soft.save();
      if (whole && p.mirror) { soft.translate(MID_W, 0); soft.scale(-1, 1); }
      soft.drawImage(whole ? p.camera : stage, 0, 0, MID_W, MID_H);
      soft.restore();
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
    }

    if (!whole) return; // the soft copies came from the finished picture
    ctx.save();
    if (p.mirror) { ctx.translate(2 * r.x + r.w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(p.camera, r.x, r.y, r.w, r.h);
    ctx.restore();
    if (p.tone !== 0) {
      ctx.save();
      ctx.globalCompositeOperation = p.tone < 0 ? 'multiply' : 'screen';
      ctx.globalAlpha = Math.abs(p.tone);
      ctx.drawImage(canvas, 0, 0);
      ctx.restore();
    }
  }
}
