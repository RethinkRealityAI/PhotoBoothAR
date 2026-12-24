/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Which place a new photo is offered on a map event (Wanderwall), so a guest
 * can pin with one tap and keep shooting. Pure except the two storage helpers.
 *
 * The rule, first match wins:
 *   1. the place they last chose while wearing THIS Frame (their word beats ours)
 *   2. a place the Frame's own name points at ("Chaweng Beach")
 *   3. the last place they chose, if that was recent
 *   4. nothing: the booth asks before it sends
 *
 * "Recent" matters on a trip: yesterday's port must never be pinned silently.
 */
import type { PickedPlace } from '../wanderwall/geo';

export const LAST_PLACE_KEY = 'wanderwall.lastPlace';
/** A chosen place is offered again for this long. */
export const PLACE_FRESH_MS = 12 * 60 * 60 * 1000;

export interface RememberedPlace {
  place: PickedPlace;
  /** When it was chosen (epoch ms). 0 = saved before this was recorded. */
  atMs: number;
  /** Name of the Frame worn at the time; '' = none that names a place. */
  hint: string;
}

const norm = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function parseRememberedPlace(raw: string | null): RememberedPlace | null {
  if (raw === null) return null;
  try {
    const p = JSON.parse(raw) as Partial<PickedPlace> & { atMs?: unknown; hint?: unknown } | null;
    if (!p || typeof p.lat !== 'number' || typeof p.lng !== 'number' || typeof p.cc !== 'string') return null;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return {
      place: { lat: p.lat, lng: p.lng, place: str(p.place), city: str(p.city), country: str(p.country), cc: p.cc },
      atMs: typeof p.atMs === 'number' && Number.isFinite(p.atMs) ? p.atMs : 0,
      hint: str(p.hint),
    };
  } catch {
    return null;
  }
}

/** The place to offer for a photo shot with the Frame called `hint`, or null to ask. */
export function suggestPlace(opts: {
  hint: string | null | undefined;
  /** Places the Frame's name points at, best first (geo.placeHintLandmarks). */
  hinted: readonly PickedPlace[];
  last: RememberedPlace | null;
  nowMs: number;
}): PickedPlace | null {
  const { hinted, last, nowMs } = opts;
  const fresh = last !== null && nowMs - last.atMs < PLACE_FRESH_MS;
  if (last !== null && fresh && norm(last.hint) === norm(opts.hint)) return last.place;
  if (hinted.length > 0) return hinted[0];
  return last !== null && fresh ? last.place : null;
}

export function readLastPlace(): RememberedPlace | null {
  try {
    return parseRememberedPlace(localStorage.getItem(LAST_PLACE_KEY));
  } catch {
    return null;
  }
}

/** Best effort: a failed write only means the booth asks again. */
export function rememberPlace(place: PickedPlace, hint: string | null | undefined): void {
  try {
    localStorage.setItem(LAST_PLACE_KEY, JSON.stringify({ ...place, atMs: Date.now(), hint: (hint ?? '').trim() }));
  } catch {
    /* storage blocked */
  }
}
