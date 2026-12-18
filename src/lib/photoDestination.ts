/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Where an event's photos go: its live wall, a Wanderwall map, or both.
 * Stored in `events.config.map` (no table of its own):
 *
 *   { enabled: true, mode: 'both' | 'map', wall: '<slug>', route, title, tagline }
 *
 * - no map, or `enabled` not true  -> 'wall'  (every event before Wanderwall)
 * - `enabled`, mode absent/'both'  -> 'both'  (send to the wall, then pin it)
 * - `enabled`, mode 'map'          -> 'map'   (capture goes straight to the map)
 *
 * `wall` names the map the photos land on when it is not the event's own
 * (several events feeding one Wanderwall; migration 065 checks the link).
 * Pure: no React, no storage, so every rule is unit-tested.
 */

export type PhotoDestination = 'wall' | 'map' | 'both';

export const PHOTO_DESTINATIONS: readonly { id: PhotoDestination; label: string; helper: string }[] = [
  { id: 'wall', label: 'Live wall', helper: 'Photos go to the live wall, as on every event.' },
  { id: 'both', label: 'Both', helper: 'Photos go to the live wall, then guests can pin them on the map.' },
  { id: 'map', label: 'Wanderwall', helper: 'Photos go straight to the map. Guests pick the place right after the shot.' },
];

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** The destination an event's `config.map` asks for. Anything unreadable = 'wall'. */
export function readDestination(mapCfg: unknown): PhotoDestination {
  const map = asRecord(mapCfg);
  if (map.enabled !== true) return 'wall';
  return map.mode === 'map' ? 'map' : 'both';
}

/**
 * The slug of the map this event posts to, when it is another event's map.
 * Null for its own map, a missing or malformed link, or a link to itself.
 */
export function readMapWall(mapCfg: unknown, ownSlug: string): string | null {
  const wall = asRecord(mapCfg).wall;
  if (typeof wall !== 'string') return null;
  const slug = wall.trim().toLowerCase();
  return SLUG.test(slug) && slug !== ownSlug ? slug : null;
}

/**
 * The event whose booth a map opens when the visitor did not arrive from a
 * booth (`config.map.booth`): a map fed by a branded event can lead with that
 * event's booth. Null = the map's own booth.
 */
export function readMapBooth(mapCfg: unknown, ownSlug: string): string | null {
  const booth = asRecord(mapCfg).booth;
  if (typeof booth !== 'string') return null;
  const slug = booth.trim().toLowerCase();
  return SLUG.test(slug) && slug !== ownSlug ? slug : null;
}

/**
 * The `config.map` to save for a destination. Everything else the map holds
 * (route, title, tagline, the link to another map) is kept, so switching the
 * map off and on again loses nothing.
 */
export function destinationPatch(mapCfg: unknown, destination: PhotoDestination): Record<string, unknown> {
  const { mode: _mode, ...rest } = asRecord(mapCfg);
  if (destination === 'wall') return { ...rest, enabled: false };
  return { ...rest, enabled: true, ...(destination === 'map' ? { mode: 'map' } : {}) };
}

/**
 * The map a host means when they paste a link or type a name into "another
 * organisation's map": a Wanderwall link (`…/wanderwall`, `…/wanderwall/<slug>`),
 * an event link (`…/e/<slug>/…`) or the bare slug. Null when it is none of those.
 */
export function parseMapTarget(input: string): string | null {
  const raw = input.trim().toLowerCase();
  if (raw === '') return null;
  const path = raw.replace(/^(?:[a-z]+:\/\/[^/]+|[^/]+\.[^/]+(?=\/))/, '').split(/[?#]/)[0].replace(/\/+$/, '');
  const viaMap = /^\/?wanderwall(?:\/([^/]+))?$/.exec(path);
  if (viaMap) return viaMap[1] === undefined ? 'wanderwall' : SLUG.test(viaMap[1]) ? viaMap[1] : null;
  const viaEvent = /^\/?e\/([^/]+)(?:\/.*)?$/.exec(path);
  if (viaEvent) return SLUG.test(viaEvent[1]) ? viaEvent[1] : null;
  return SLUG.test(path) ? path : null;
}
