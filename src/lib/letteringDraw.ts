/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Drawing a name Frame's lettering on a canvas. Moved out of StageCanvas
 * (unchanged) so the upload page can letter a Frame without loading the whole
 * booth stage. Every number is a FRACTION of w/h: the booth draws at 720×1280
 * for the preview and 1080×1920 for the capture.
 */
import type { GuestLetteringConfig } from '../types';
import { drawFamilyLettering } from './familyLetteringDraw';
import { fitLettering, regionForPlacement, MIN_FONT_PX, LETTERING_FONT_CSS } from './letteringFit';

/* The font table and its warm-up probes moved to lib/letteringFit.ts, which the
 * 3D engraving path (lib/studio/assetTemplate.ts -> assetDecal.ts) also reads.
 * They were two hand-maintained copies of the same four families; the probe
 * list is now DERIVED from the table rather than retyped beside it. */
const LETTERING_FONT = LETTERING_FONT_CSS;

export function drawGuestLettering(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  spec: GuestLetteringConfig,
  name: string,
) {
  if (spec.token === 'familyName') {
    // No name yet still reads as a finished Frame ("from All of Us"), never a blank plaque.
    const r = regionForPlacement(spec.placement, 1, 1);
    drawFamilyLettering(ctx, w, h, spec.box ?? r, spec.finish ?? 'gold', name);
    return;
  }
  const raw = spec.token === 'fixed' ? (spec.text ?? '') : name;
  if (!raw.trim()) return; // no name yet (guest skipped) → draw nothing
  // 'label' is tracked-out uppercase, so the case change happens BEFORE fitting
  // — uppercase is wider, and fitting the lowercase form would overflow.
  const isLabel = spec.style === 'label';
  const region = regionForPlacement(spec.placement, w, h);
  const { fontPx, text } = fitLettering(
    isLabel ? raw.toUpperCase() : raw,
    region.w, region.h, spec.style,
    // The legibility floor is defined at the 1080 capture width; scaling it
    // keeps the preview and the photo showing the SAME truncation.
    MIN_FONT_PX * (w / 1080),
  );
  if (fontPx <= 0 || !text) return;

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = LETTERING_FONT[spec.style](fontPx);
  ctx.fillStyle = spec.color;
  // Same lift the signature uses — a name over busy frame art is unreadable
  // without it (drawSignature: rgba(0,0,0,0.55), blur 12 at 1080).
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = w * 0.011;
  const cx = region.x + region.w / 2;
  const cy = region.y + region.h / 2;
  if (isLabel) {
    // Manual tracking means manual centring: measure the tracked run first.
    const spacing = fontPx * 0.18;
    ctx.textAlign = 'left';
    let total = -spacing;
    for (const ch of text) total += ctx.measureText(ch).width + spacing;
    drawTracked(ctx, text, cx - total / 2, cy, spacing);
  } else {
    ctx.textAlign = 'center';
    ctx.fillText(text, cx, cy);
  }
  ctx.restore();
}

/** Draws text with manual letter-spacing (for the small-caps eyebrow). */
export function drawTracked(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

