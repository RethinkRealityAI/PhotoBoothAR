/**
 * Touch up, browser half: decode the capture, run a look (on the retouch
 * worker when it can, else here), encode the result. The maths is
 * lib/retouch.ts; this file only moves pixels in and out of canvases.
 */
import { downscale, runRetouch, type RetouchJob, type RetouchLookId } from '../../lib/retouch';
import type { CaptureLayers } from './StageCanvas';
import type { RetouchRequest, RetouchResponse } from './retouch.worker';

/** The pixels a look is computed from, decoded once per capture. */
export interface TouchUpSource {
  w: number;
  h: number;
  composite: Uint8ClampedArray;
  base: Uint8ClampedArray | null;
  mask: Uint8ClampedArray | null;
}

function pixelsOf(src: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('touch up: no 2d canvas');
  ctx.drawImage(src, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  c.width = 0;
  c.height = 0;
  return data;
}

/** Decodes the capture (and its layers, when the booth kept them). Layers of
 *  another size than the photo are ignored: the whole photo is graded. */
export async function loadTouchUpSource(dataUrl: string, layers: CaptureLayers | null): Promise<TouchUpSource> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('touch up: photo did not decode'));
    el.src = dataUrl;
  });
  const w = img.naturalWidth, h = img.naturalHeight;
  if (w === 0 || h === 0) throw new Error('touch up: empty photo');
  const composite = pixelsOf(img, w, h);
  const sized = layers !== null && layers.base.width === w && layers.base.height === h;
  return {
    w, h, composite,
    base: sized ? pixelsOf(layers.base, w, h) : null,
    mask: sized ? pixelsOf(layers.top, w, h) : null,
  };
}

/** A copy at 1/f size, for the look thumbnails. */
export function shrinkSource(src: TouchUpSource, f: number): TouchUpSource {
  const c = downscale(src.composite, src.w, src.h, f);
  return {
    w: c.w, h: c.h, composite: c.data,
    base: src.base ? downscale(src.base, src.w, src.h, f).data : null,
    mask: src.mask ? downscale(src.mask, src.w, src.h, f).data : null,
  };
}

export function encodeRgba(rgba: Uint8ClampedArray, w: number, h: number, quality = 0.9): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('touch up: no 2d canvas');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  // Same quality as the booth's own capture (StageCanvas.capturePhoto).
  const url = c.toDataURL('image/jpeg', quality);
  c.width = 0;
  c.height = 0;
  return url;
}

/* ── Worker client, main-thread fallback ────────────────────────────────── */

let worker: Worker | null | undefined;
let seq = 0;
const pending = new Map<number, (r: RetouchResponse | null) => void>();
const WORKER_TIMEOUT_MS = 20_000;

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  if (typeof Worker === 'undefined') { worker = null; return null; }
  try {
    const w = new Worker(new URL('./retouch.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<RetouchResponse>) => {
      const done = pending.get(e.data.id);
      if (done) { pending.delete(e.data.id); done(e.data); }
    };
    w.onerror = (ev) => {
      console.warn('[touch up] worker failed, using the main thread', ev.message);
      worker = null;
      for (const done of pending.values()) done(null);
      pending.clear();
      w.terminate();
    };
    worker = w;
  } catch (e) {
    console.warn('[touch up] worker unavailable', e);
    worker = null;
  }
  return worker;
}

function onWorker(job: RetouchJob): Promise<Uint8ClampedArray | null> {
  const w = getWorker();
  if (!w) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); resolve(null); }, WORKER_TIMEOUT_MS);
    pending.set(id, (r) => {
      clearTimeout(timer);
      if (r === null) { resolve(null); return; }
      if (r.ok === true) { resolve(r.rgba); return; }
      console.warn('[touch up] worker error, using the main thread', 'error' in r ? r.error : r);
      resolve(null);
    });
    // Copies go over (transferred), so the source stays usable for other looks.
    const msg: RetouchRequest = {
      id,
      job: {
        ...job,
        composite: job.composite.slice(),
        base: job.base ? job.base.slice() : null,
        mask: job.mask ? job.mask.slice() : null,
      },
    };
    const transfer: Transferable[] = [msg.job.composite.buffer];
    if (msg.job.base) transfer.push(msg.job.base.buffer);
    if (msg.job.mask) transfer.push(msg.job.mask.buffer);
    w.postMessage(msg, transfer);
  });
}

/** Runs one look on `src`; resolves to rgba of the same size. */
export async function gradeSource(src: TouchUpSource, lookId: RetouchLookId, scale = 1): Promise<Uint8ClampedArray> {
  const job: RetouchJob = { w: src.w, h: src.h, composite: src.composite, base: src.base, mask: src.mask, lookId, scale };
  const viaWorker = await onWorker(job);
  if (viaWorker) return viaWorker;
  // Let the busy state paint before the main thread is taken.
  await new Promise((r) => setTimeout(r, 30));
  return runRetouch(job);
}
