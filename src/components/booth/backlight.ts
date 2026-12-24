/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The second half of the booth's bright-background handling (the first is the
 * camera's exposure, lib/boothPicture.ts): light for the faces and shadows,
 * none for the sky. It is what a phone's HDR does with a picture exposed for
 * the highlights, done with plain canvas blends so it costs no WebGL context,
 * no pixel readback and no package:
 *
 *   light  = (1 - blurred brightness)²     dark areas near 1, a bright sky near 0
 *   result = screen(picture, picture x light x strength)
 *
 * Screen can lighten but never clip, and the light map is far coarser than a
 * face, so features keep their own contrast.
 */

/** Kept above the size under which browsers move a canvas to the CPU (a readback per frame). */
const MAP_W = 270;
const MAP_H = 480;
/** The light map itself: one cell is about a third of a face. */
const CELL_W = 34;
const CELL_H = 60;

function canvas2d(w: number, h: number): CanvasRenderingContext2D | null {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d');
}

function lift(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number, map: CanvasRenderingContext2D, copy: CanvasRenderingContext2D) {
  // The picture, shrunk in steps (one big step would sample single pixels and shimmer).
  map.globalCompositeOperation = 'source-over';
  map.drawImage(ctx.canvas, 0, 0, MAP_W, MAP_H);
  map.drawImage(map.canvas, 0, 0, MAP_W, MAP_H, 0, 0, MAP_W / 2, MAP_H / 2);
  map.drawImage(map.canvas, 0, 0, MAP_W / 2, MAP_H / 2, 0, 0, MAP_W / 4, MAP_H / 4);
  map.drawImage(map.canvas, 0, 0, MAP_W / 4, MAP_H / 4, 0, 0, CELL_W, CELL_H);
  // Grey, turned over, squared.
  map.globalCompositeOperation = 'saturation';
  map.fillStyle = '#808080';
  map.fillRect(0, 0, CELL_W, CELL_H);
  map.globalCompositeOperation = 'difference';
  map.fillStyle = '#ffffff';
  map.fillRect(0, 0, CELL_W, CELL_H);
  map.globalCompositeOperation = 'multiply';
  map.drawImage(map.canvas, 0, 0, CELL_W, CELL_H, 0, 0, CELL_W, CELL_H);
  // Back up in two steps: smooth, without the cells showing.
  map.globalCompositeOperation = 'copy';
  map.drawImage(map.canvas, 0, 0, CELL_W, CELL_H, 0, 0, MAP_W, MAP_H);

  copy.globalCompositeOperation = 'copy';
  copy.drawImage(ctx.canvas, 0, 0);
  copy.globalCompositeOperation = 'multiply';
  copy.drawImage(map.canvas, 0, 0, w, h);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = strength;
  ctx.drawImage(copy.canvas, 0, 0);
  ctx.restore();
}

/** The live preview's lift. Its canvases are made the first time it is needed. */
export class BacklightLift {
  /** The strength on screen now: it glides, so a new exposure is not seen as a jump. */
  now = 0;
  private map: CanvasRenderingContext2D | null = null;
  private copy: CanvasRenderingContext2D | null = null;

  ease(target: number) {
    this.now += (target - this.now) * 0.1;
    if (Math.abs(target - this.now) < 0.01) this.now = target;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
    if (this.now <= 0) return;
    this.map ??= canvas2d(MAP_W, MAP_H);
    this.copy ??= canvas2d(w, h);
    if (this.map && this.copy) lift(ctx, w, h, this.now, this.map, this.copy);
  }
}

/** The same for one full-size photo. */
export function drawLiftOnce(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number) {
  if (strength <= 0) return;
  const map = canvas2d(MAP_W, MAP_H);
  const copy = canvas2d(w, h);
  if (map && copy) lift(ctx, w, h, strength, map, copy);
}
