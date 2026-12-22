/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Scenes, part 3: where the guest is in the picture. MediaPipe's selfie
 * segmenter (Apache-2.0, 250 KB, vendored at /models), one 256x256 mask per
 * camera picture. CPU delegate for the reason faceTracking.ts gives: the GPU
 * one fights the booth's own WebGL contexts and loses.
 */
import { ImageSegmenter } from '@mediapipe/tasks-vision';
import { resolveModelUrl, visionFileset } from '../faceTracking';
import { maskCover, settleMask } from './sceneMath';

export const MASK_SIZE = 256;
const LOCAL_MODEL = '/models/selfie_segmenter.tflite';
const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

export class PersonMask {
  /** The settled mask, 0..255, MASK_SIZE squared, row 0 = top of the picture. */
  readonly bytes = new Uint8Array(MASK_SIZE * MASK_SIZE);
  /** Share of the picture that is a person. */
  cover = 0;
  private prev = new Float32Array(MASK_SIZE * MASK_SIZE);
  private first = true;
  private lastTs = 0;
  private readonly input: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private constructor(private readonly segmenter: ImageSegmenter) {
    this.input = document.createElement('canvas');
    this.input.width = MASK_SIZE;
    this.input.height = MASK_SIZE;
    const ctx = this.input.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d context for the person mask');
    this.ctx = ctx;
  }

  static async create(): Promise<PersonMask> {
    const [vision, modelAssetPath] = await Promise.all([visionFileset(), resolveModelUrl(LOCAL_MODEL, REMOTE_MODEL)]);
    const segmenter = await ImageSegmenter.createFromOptions(vision, {
      baseOptions: { modelAssetPath, delegate: 'CPU' },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
    return new PersonMask(segmenter);
  }

  /** Forget the last picture's mask (another camera, a still photo). */
  reset(): void { this.first = true; }

  /**
   * Find the guest in the crop (sx, sy, sw, sh) of `src`. Returns what it cost
   * in ms. Throws when MediaPipe does; the caller decides what that means.
   */
  update(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): number {
    const t0 = performance.now();
    this.ctx.drawImage(src, sx, sy, sw, sh, 0, 0, MASK_SIZE, MASK_SIZE);
    // MediaPipe wants strictly rising timestamps.
    this.lastTs = Math.max(this.lastTs + 1, Math.round(t0));
    this.segmenter.segmentForVideo(this.input, this.lastTs, (res) => {
      const m = res.confidenceMasks?.[0];
      if (!m) return;
      settleMask(m.getAsFloat32Array(), this.prev, this.bytes, this.first);
      this.first = false;
    });
    this.cover = maskCover(this.bytes);
    return performance.now() - t0;
  }

  close(): void {
    try { this.segmenter.close(); } catch { /* its context may already be gone */ }
  }
}
