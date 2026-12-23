/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * How far a tapped Look has loaded, as ONE number.
 *
 * A Prop needs two downloads before anything shows on a face: its own 3D file
 * and, on a first visit, the face tracker. The guest waits for both, so they
 * are added up by size. (The first version counted only the tracker, and only
 * after 5 s, so a Prop that took a few seconds said nothing: Dapo, 2026-12-22.)
 */
import type { Experience } from '../types';

export interface LoadPart { loaded: number; total: number }

/** Nothing is written on a tile for loads shorter than this: a number that flashes is noise. */
export const TILE_PERCENT_AFTER_MS = 350;
/** The pill at the top of the picture waits a little longer than the tile. */
export const PILL_AFTER_MS = 1_200;

/** Is this file a 3D model (one the model loader reports progress for)? */
export function isModelUrl(url: string): boolean {
  return /\.(glb|gltf)(\?|#|$)/i.test(url);
}

/** Does this Look sit on a FACE, so that it also waits for the face tracker? A hand-only piece does not. */
export function wearsFace(exp: Experience | null | undefined): boolean {
  if (!exp || exp.config?.world) return false; // stands in the room
  const layers = exp.config?.layers;
  const worn = layers?.filter((l) => l.kind === '3d_attachment') ?? [];
  if (worn.length > 0) return worn.some((l) => l.handAnchor === undefined || l.handAnchor === null);
  return exp.kind === '3d_attachment';
}

/**
 * 0-99 while bytes are arriving, 100 once they are all here (the piece is being
 * put together), null when no part has said how big it is.
 */
export function lookPercent(parts: readonly LoadPart[]): number | null {
  let loaded = 0;
  let total = 0;
  for (const p of parts) {
    if (!(p.total > 0)) continue;
    total += p.total;
    loaded += Math.min(Math.max(p.loaded, 0), p.total);
  }
  if (total === 0) return null;
  return loaded >= total ? 100 : Math.min(99, Math.floor((loaded / total) * 100));
}

/** A second file joining late must not walk the number backwards in front of the guest. */
export function neverBackwards(shown: number | null, next: number | null): number | null {
  if (next === null) return shown;
  return shown === null ? next : Math.max(shown, next);
}
