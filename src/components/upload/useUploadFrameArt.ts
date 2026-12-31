/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Flattens a Frame into ONE 1080×1920 image for the upload page, the picture
 * the booth shows at rest: every visible 2D layer with its own transform and
 * opacity (lib/uploadFrames stillFrameLayers), then a name Frame's lettering.
 * A plain Frame (one full-bleed opaque image, no name) is returned as is, so
 * nothing is redrawn for it.
 *
 * The flattened art is what the stage, the thumbnails and the posted photo all
 * read, so they cannot disagree.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Experience } from '../../types';
import { FRAME_W, FRAME_H, loadImage } from '../booth/capture';
import { drawGuestLettering } from '../../lib/letteringDraw';
import { loadFamilyFont } from '../../lib/familyLetteringDraw';
import { LETTERING_FONT_CSS } from '../../lib/letteringFit';
import {
  frameIsPlainImage, frameLettering, layerPlacement, letteringText, stillFrameLayers, type LetteringContext,
} from '../../lib/uploadFrames';

/**
 * Draw the still and hand back an object URL (the caller revokes it), or null
 * when not one layer could be drawn (the caller keeps the plain asset). A
 * layer that fails to load is skipped, not fatal: the rest of the Frame still
 * beats no Frame.
 */
export async function renderFrameStill(exp: Experience, platform: boolean, ctx: LetteringContext): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = FRAME_W;
  canvas.height = FRAME_H;
  const g = canvas.getContext('2d');
  if (!g) return null;
  let drew = 0;
  for (const layer of stillFrameLayers(exp)) {
    try {
      const img = await loadImage(layer.url);
      const p = layerPlacement(layer.transform, FRAME_W, FRAME_H);
      g.save();
      g.globalAlpha = layer.opacity;
      g.translate(p.cx, p.cy);
      g.rotate(p.rad);
      g.scale(p.scale, p.scale);
      g.drawImage(img, -FRAME_W / 2, -FRAME_H / 2, FRAME_W, FRAME_H);
      g.restore();
      drew += 1;
    } catch (e) {
      console.warn('[upload] frame layer failed to load', layer.url, e);
    }
  }
  if (drew === 0) return null;
  const spec = frameLettering(exp, platform);
  if (spec) {
    const name = letteringText(spec, exp, ctx);
    if (spec.token === 'familyName') {
      await loadFamilyFont(spec.finish ?? 'gold');
      drawGuestLettering(g, FRAME_W, FRAME_H, spec, name);
    } else if (name) {
      // The face must be loaded before the canvas measures it, or the name is
      // fitted (and drawn) in the fallback font.
      try { await document.fonts?.load(LETTERING_FONT_CSS[spec.style](64)); } catch { /* fallback face is fine */ }
      drawGuestLettering(g, FRAME_W, FRAME_H, spec, name);
    }
  }
  try {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    return blob ? URL.createObjectURL(blob) : null;
  } catch (e) {
    // A cross-origin layer without CORS taints the canvas: keep the plain asset.
    console.warn('[upload] frame still could not be saved', exp.id, e);
    return null;
  }
}

/**
 * The Frames with each non-plain one's `asset_url` (and thumbnail) swapped for
 * its flattened still. Redrawn when the Frames or the name change; the
 * previous stills are revoked a little later, once the page has moved on.
 */
export function useUploadFrameArt(frames: Experience[], platform: boolean, ctx: LetteringContext): Experience[] {
  const [art, setArt] = useState<Record<string, string>>({});
  const todo = useMemo(() => frames.filter((f) => !frameIsPlainImage(f, platform)), [frames, platform]);
  // Only name Frames depend on the name: keep the key stable otherwise.
  const needsName = todo.some((f) => frameLettering(f, platform));
  const key = JSON.stringify([
    todo.map((f) => [f.id, f.asset_url, f.config ?? null]),
    platform,
    needsName ? ctx : null,
  ]);

  useEffect(() => {
    if (todo.length === 0) { setArt({}); return; }
    let alive = true;
    const made: string[] = [];
    // Typing a name redraws on a short pause, not per keystroke.
    const t = window.setTimeout(async () => {
      const next: Record<string, string> = {};
      for (const f of todo) {
        const url = await renderFrameStill(f, platform, ctx);
        if (!alive) { if (url) URL.revokeObjectURL(url); return; }
        if (url) { made.push(url); next[f.id] = url; }
      }
      if (alive) setArt(next);
    }, needsName ? 300 : 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
      window.setTimeout(() => made.forEach((u) => URL.revokeObjectURL(u)), 8000);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useMemo(
    () => frames.map((f) => (art[f.id] ? { ...f, asset_url: art[f.id], thumbnail_url: art[f.id] } : f)),
    [frames, art],
  );
}
