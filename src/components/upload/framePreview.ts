/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * framePreview — the single source of truth for how an uploaded image is
 * positioned inside a frame, expressed as a CSS style. Both the interactive
 * CropStage and the static thumbnails (FramedThumb) render through this helper,
 * and it mirrors `compositeUpload`'s canvas math exactly — so every preview,
 * every thumbnail, and the final image baked to the wall are pixel-for-pixel
 * the same. What you see is what you get.
 *
 * The trick: position the image with *percentages* of the (fixed 9:16) frame
 * box. Because the preview box and the compositing canvas share the 9:16 aspect
 * of FRAME_W×FRAME_H, a percentage layout is exact at any on-screen size — no
 * measuring, no sub-pixel rounding, no distortion.
 *
 * The image keeps its own proportions at every zoom: only the box crops it.
 */
import type { CSSProperties } from 'react';
import { computeCropRect, FRAME_W, FRAME_H, UploadCrop } from '../booth/capture';

/**
 * Absolute-position style for the `<img>` inside a 9:16 frame box, reproducing
 * `compositeUpload`'s cover-fit + zoom + pan + quarter-turn rotation.
 */
export function cropImageStyle(
  crop: UploadCrop,
  imgW: number,
  imgH: number,
): CSSProperties {
  const r = computeCropRect(
    imgW || 1,
    imgH || 1,
    FRAME_W,
    FRAME_H,
    crop.zoom,
    crop.offsetX,
    crop.offsetY,
    crop.rotation,
  );
  return {
    position: 'absolute',
    left: `${(r.x / FRAME_W) * 100}%`,
    top: `${(r.y / FRAME_H) * 100}%`,
    width: `${(r.w / FRAME_W) * 100}%`,
    height: `${(r.h / FRAME_H) * 100}%`,
    // Tailwind's preflight gives every <img> `max-width: 100%; height: auto`.
    // A cover-fit photo is WIDER than its 9:16 box (any 3:4 or 4:3 phone
    // shot), so the cap clamped the width while the height held: the preview
    // squashed the photo sideways even though the posted canvas was right.
    maxWidth: 'none',
    maxHeight: 'none',
    transform: crop.rotation ? `rotate(${crop.rotation}deg)` : undefined,
    transformOrigin: 'center center',
  };
}

/* ── Crop math (pure; shared by the stage, the tools and their tests) ───── */

export const MAX_ZOOM = 4;

/**
 * The smallest zoom: the WHOLE photo inside the 9:16 box (contain), as a
 * fraction of the cover-fit scale. 1 for a 9:16 photo; below 1 for anything
 * else, which leaves bands the compositor fills with a soft blur of the photo.
 */
export function fitZoom(imgW: number, imgH: number, rotation = 0): number {
  const quarterTurned = ((Math.round(rotation / 90) % 2) + 2) % 2 === 1;
  const w = Math.max(1, quarterTurned ? imgH : imgW);
  const h = Math.max(1, quarterTurned ? imgW : imgH);
  const cover = Math.max(FRAME_W / w, FRAME_H / h);
  const contain = Math.min(FRAME_W / w, FRAME_H / h);
  return contain / cover;
}

/** True when the photo no longer covers the frame (zoomed out past cover). */
export function cropNeedsBackdrop(crop: UploadCrop): boolean {
  return crop.zoom < 1 - 1e-6;
}

/**
 * Keep the zoom between "whole photo" and MAX_ZOOM, and the pan inside the
 * photo: zoomed in, no edge can be dragged into view; zoomed out past cover,
 * the photo stays centred on the axis it no longer fills.
 */
export function clampCrop(crop: UploadCrop, imgW: number, imgH: number): UploadCrop {
  const zoom = Math.max(fitZoom(imgW, imgH, crop.rotation), Math.min(MAX_ZOOM, crop.zoom));
  // Use the rotated footprint so 90°/270° turns clamp against the right extents.
  const r = computeCropRect(imgW, imgH, FRAME_W, FRAME_H, zoom, 0, 0, crop.rotation);
  const quarterTurned = ((Math.round(crop.rotation / 90) % 2) + 2) % 2 === 1;
  const footW = quarterTurned ? r.h : r.w;
  const footH = quarterTurned ? r.w : r.h;
  const maxX = Math.max(0, (footW - FRAME_W) / 2 / FRAME_W);
  const maxY = Math.max(0, (footH - FRAME_H) / 2 / FRAME_H);
  return {
    ...crop,
    zoom,
    offsetX: Math.max(-maxX, Math.min(maxX, crop.offsetX)),
    offsetY: Math.max(-maxY, Math.min(maxY, crop.offsetY)),
  };
}

/**
 * Zoom to `nextZoom` keeping the point under the fingers (or cursor) still.
 * `px`/`py` are that point's distance from the box centre as fractions of the
 * box (-0.5..0.5). The photo's centre sits at `offset`; scaling about P moves
 * it to P + (offset − P) × (next / current).
 */
export function zoomAbout(crop: UploadCrop, nextZoom: number, px: number, py: number, imgW: number, imgH: number): UploadCrop {
  const lo = fitZoom(imgW, imgH, crop.rotation);
  const z1 = Math.max(lo, Math.min(MAX_ZOOM, nextZoom));
  const k = z1 / Math.max(crop.zoom, 1e-6);
  return clampCrop(
    { ...crop, zoom: z1, offsetX: px + (crop.offsetX - px) * k, offsetY: py + (crop.offsetY - py) * k },
    imgW, imgH,
  );
}


/**
 * CSS twin of capture.ts `drawSoftBackdrop`: the photo cover-fit behind
 * itself, blurred and dimmed, shown only when the guest zooms out to the
 * whole photo. `scale` hides the blur's soft edge.
 */
export const SOFT_BACKDROP_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  maxWidth: 'none',
  objectFit: 'cover',
  filter: 'blur(22px) brightness(0.65)',
  transform: 'scale(1.12)',
};
