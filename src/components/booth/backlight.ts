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
 *   result = the picture moved toward its square root by light x strength
 *
 * That is canvas 'soft-light': it can lighten but never clip, and it takes ONE
 * full-size pass a frame. Everything else happens on the small light map, which
 * is far coarser than a face, so features keep their own contrast.
 */
import { track } from '../../lib/telemetry';

/** Kept above the size under which browsers move a canvas to the CPU (a readback per frame); only its corner is used. */
const MAP_W = 270;
const MAP_H = 480;
const MID_W = 136;
const MID_H = 240;
/** The light map itself: one cell is about a third of a face. */
const CELL_W = 34;
const CELL_H = 60;

/** More than this on the main thread, per frame, and the preview does without. */
const MAX_MS = 3;
const WARM_UP_DRAWS = 10;

function canvas2d(w: number, h: number): CanvasRenderingContext2D | null {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d');
}

function lift(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number, map: CanvasRenderingContext2D) {
  const cells = (op: GlobalCompositeOperation, color: string) => {
    map.globalCompositeOperation = op;
    map.fillStyle = color;
    map.fillRect(0, 0, CELL_W, CELL_H);
  };
  // The picture, shrunk in two steps (one big step would sample single pixels and shimmer).
  map.globalCompositeOperation = 'source-over';
  map.drawImage(ctx.canvas, 0, 0, MID_W, MID_H);
  map.drawImage(map.canvas, 0, 0, MID_W, MID_H, 0, 0, CELL_W, CELL_H);
  // Grey, turned over, squared.
  cells('saturation', '#808080');
  cells('difference', '#ffffff');
  map.globalCompositeOperation = 'multiply';
  map.drawImage(map.canvas, 0, 0, CELL_W, CELL_H, 0, 0, CELL_W, CELL_H);
  // Mid-grey leaves soft-light's picture alone; from there up to white it lightens.
  cells('source-over', `rgba(0,0,0,${1 - strength / 2})`);
  cells('lighter', '#808080');
  // Back up in two steps: smooth, without the cells showing.
  map.globalCompositeOperation = 'source-over';
  map.drawImage(map.canvas, 0, 0, CELL_W, CELL_H, 0, 0, MID_W, MID_H);

  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.drawImage(map.canvas, 0, 0, MID_W, MID_H, 0, 0, w, h);
  ctx.restore();
}

/** The live preview's lift. Its canvas is made the first time it is needed. */
export class BacklightLift {
  /** The strength on screen now: it glides, so a new exposure is not seen as a jump. */
  now = 0;
  private map: CanvasRenderingContext2D | null = null;
  private draws = 0;
  private ms = 0;
  /** Too slow here: the preview goes without for this visit, so Props and Paint keep up. Photos still get it. */
  private off = false;

  ease(target: number) {
    this.now += (target - this.now) * 0.1;
    if (Math.abs(target - this.now) < 0.01) this.now = target;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
    if (this.now <= 0 || this.off) return;
    this.map ??= canvas2d(MAP_W, MAP_H);
    if (!this.map) return;
    const t = performance.now();
    lift(ctx, w, h, this.now, this.map);
    // A phone's graphics chip only queues these; a browser that draws on the
    // processor does the work right here, and it shows in this time.
    if (++this.draws <= WARM_UP_DRAWS) return;
    this.ms += (performance.now() - t - this.ms) * 0.1;
    if (this.draws > WARM_UP_DRAWS + 30 && this.ms > MAX_MS) {
      this.off = true;
      track('backlight_off', { ms: Math.round(this.ms * 10) / 10 });
    }
  }
}

/** The same for one full-size photo. */
export function drawLiftOnce(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number) {
  const map = strength > 0 ? canvas2d(MAP_W, MAP_H) : null;
  if (map) lift(ctx, w, h, strength, map);
}
