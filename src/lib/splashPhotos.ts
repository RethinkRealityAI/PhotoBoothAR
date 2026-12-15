/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The honouree's own photos pinned around the welcome page's phone
 * (events.config.splashPhotos): a birthday girl's favourite shots as a
 * polaroid collage, so the page feels like her party before anyone snaps.
 * Pure: no React, no DOM. SplashCollage (components/theme) draws it.
 */
import { resolveSceneImageUrl } from './sceneThemes';

/** More than this crowds the phone and slows the first paint. */
export const MAX_SPLASH_PHOTOS = 5;

/**
 * Total coercion of a stored `events.config.splashPhotos`: an array of URLs
 * (or `{ url }`), each validated like a scene image (root-relative or the
 * public storage bucket only, so a stored value can never inject markup
 * into CSS), de-duplicated, capped. Anything else = no collage.
 */
export function normalizeSplashPhotos(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const candidate = typeof item === 'object' && item !== null ? (item as { url?: unknown }).url : item;
    const url = resolveSceneImageUrl(candidate);
    if (url && !out.includes(url)) out.push(url);
    if (out.length === MAX_SPLASH_PHOTOS) break;
  }
  return out;
}

/** Where one polaroid sits, in percent of the phone's own box. */
export interface CollageSlot {
  side: 'left' | 'right';
  /** How far it sticks out past the phone's edge, % of the phone's width. */
  out: number;
  /** The same on desktop, where the left side holds the page's own column
   *  (title, QR, cards), so the left polaroids tuck in closer. */
  outLg: number;
  /** Top of the polaroid, % of the phone's height. */
  top: number;
  /** Degrees. */
  rotate: number;
  /** Seconds after the page appears. */
  delay: number;
}

const SLOTS: readonly CollageSlot[] = [
  { side: 'left', out: 48, outLg: 22, top: 6, rotate: -9, delay: 0.25 },
  { side: 'right', out: 46, outLg: 46, top: 24, rotate: 8, delay: 0.45 },
  { side: 'left', out: 44, outLg: 20, top: 52, rotate: 6, delay: 0.65 },
  { side: 'right', out: 50, outLg: 50, top: 62, rotate: -7, delay: 0.85 },
  { side: 'left', out: 30, outLg: 14, top: 80, rotate: -4, delay: 1.05 },
];

/** The slots for `n` photos: alternating sides, top to bottom, fixed (no
 *  randomness) so every guest and every screenshot sees the same collage. */
export function collageSlots(n: number): CollageSlot[] {
  const count = Math.max(0, Math.min(MAX_SPLASH_PHOTOS, Math.floor(n)));
  return SLOTS.slice(0, count);
}
