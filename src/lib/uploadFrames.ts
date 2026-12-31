/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * uploadFrames — which Frames a guest can put around an UPLOADED photo, and
 * how each one is drawn as a single still.
 *
 * The booth draws a Frame live: magazine covers from art made on the device,
 * layered Frames as several images (each with its own transform and idle
 * motion), name Frames with the guest's name lettered over the art. The
 * upload page used to read only `asset_url`, so covers never appeared and a
 * layered or name Frame lost its extra layers and its name. Everything here
 * is pure (no canvas): the upload page flattens what `stillFrameLayers`
 * returns into one 1080×1920 image, the same picture the booth shows at rest.
 */
import type { Experience, GuestLetteringConfig, Transform2D } from '../types';
import { normalizeGuestLettering } from './letteringFit';
import { resolveFrameText } from './frameText';
import { isLayerVisible, parseTriggers, revealTargetIdsOf } from './studio/triggers';

export interface StillLayer {
  url: string;
  transform: Transform2D;
  opacity: number;
}

const IDENTITY: Transform2D = { scale: 1, x: 0, y: 0, rotation: 0 };

function isIdentity(t: Transform2D): boolean {
  return t.scale === 1 && t.x === 0 && t.y === 0 && t.rotation === 0;
}

/** A Frame the upload page can offer: a 2D look with art to draw. */
export function isUploadFrame(exp: Experience): boolean {
  if (exp.kind === 'border' || exp.kind === '2d_filter') {
    return !!exp.asset_url || stillFrameLayers(exp).length > 0;
  }
  return false;
}

/**
 * The 2D images to draw for this Frame at rest, bottom first, the way the
 * booth's stage draws them (StageCanvas step 4) with motion and entrances
 * settled. A surprise layer that a gesture reveals is shown: a still has no
 * gesture, so the guest gets the whole Look (the booth does the same when
 * gestures are off).
 */
export function stillFrameLayers(exp: Experience): StillLayer[] {
  const layers = exp.config?.layers;
  if (layers && layers.length > 0) {
    const targets = revealTargetIdsOf(parseTriggers(exp.config?.triggers));
    return layers
      .filter((l) => (l.kind === 'border' || l.kind === '2d_filter') && !!l.asset_url && isLayerVisible(l, targets, targets))
      .map((l) => ({ url: l.asset_url as string, transform: l.transform ?? IDENTITY, opacity: l.opacity ?? 1 }));
  }
  if (!exp.asset_url) return [];
  return [{ url: exp.asset_url, transform: exp.config?.transform ?? IDENTITY, opacity: exp.config?.opacity ?? 1 }];
}

/** The lettering this Frame prints, or null (platform events only). */
export function frameLettering(exp: Experience, platform: boolean): GuestLetteringConfig | null {
  return platform ? normalizeGuestLettering(exp.config?.lettering) : null;
}

export interface LetteringContext {
  guestName: string;
  /** The family name for a greeting Frame (lib/familyLettering). */
  familyName?: string;
  frameText: unknown;
  eventName: string;
}

/** The words a name Frame prints for this guest (mirrors the booth). */
export function letteringText(spec: GuestLetteringConfig, exp: Experience, ctx: LetteringContext): string {
  if (spec.token === 'fixed') return spec.text ?? '';
  if (spec.token === 'eventText') return resolveFrameText(ctx.frameText, exp.id, ctx.eventName, spec.text);
  if (spec.token === 'familyName') return (ctx.familyName ?? '').trim();
  return ctx.guestName.trim();
}

/**
 * Whether the Frame's single `asset_url` already IS the still (one image,
 * drawn edge to edge, fully opaque, no lettering). Anything else has to be
 * flattened before it can sit over an uploaded photo.
 */
export function frameIsPlainImage(exp: Experience, platform: boolean): boolean {
  if (frameLettering(exp, platform)) return false;
  const ls = stillFrameLayers(exp);
  return ls.length === 1 && ls[0].url === exp.asset_url && ls[0].opacity >= 1 && isIdentity(ls[0].transform);
}

/**
 * Where a still layer lands on a w×h canvas, matching StageCanvas: centre
 * offset by x/y percent of the frame, then rotated, then scaled.
 */
export function layerPlacement(t: Transform2D, w: number, h: number): { cx: number; cy: number; rad: number; scale: number } {
  return { cx: w / 2 + (t.x / 100) * w, cy: h / 2 + (t.y / 100) * h, rad: (t.rotation * Math.PI) / 180, scale: t.scale };
}

/**
 * The upload page's Frame list: the event's covers first (the host turned
 * them on, so they lead, as in the booth), then every other 2D Frame.
 */
export function uploadFrameChoices(catalog: readonly Experience[], covers: readonly Experience[]): Experience[] {
  const coverIds = new Set(covers.map((c) => c.id));
  return [...covers, ...catalog.filter((e) => !coverIds.has(e.id) && isUploadFrame(e))];
}
