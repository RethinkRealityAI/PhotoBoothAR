/**
 * "Can't find it? Add it": the pure half. A guest types a place the list does
 * not have, the `find-place` edge function answers, and this turns the answer
 * into rows the picker can show. Network calls live in ./mapData.
 */
import { LANDMARKS, type Landmark } from './landmarkData';
import { fold, isValidPlace, type PickedPlace } from './geo';

export type FindStatus = 'ok' | 'private' | 'unsafe' | 'unclear' | 'not_found' | 'busy' | 'failed';

/** A place guests added (a `map_places` row), or one of our landmarks when the answer names it. */
export interface FoundPlace {
  id: string;
  place: PickedPlace;
  emoji: string;
  blurb: string;
  /** The exact spot is not known: the pin sits on its town. */
  approx: boolean;
  /** A drawn cut-out and, later, a 3D model for the globe. */
  pictureUrl: string | null;
  modelUrl: string | null;
}

/** What the picker says when there is nothing to show. */
export const FIND_LINE: Readonly<Record<Exclude<FindStatus, 'ok'>, string>> = {
  private: 'That looks like a home address. For privacy, pick the town or a place nearby instead.',
  unsafe: 'That one can\'t go on the map. Try another place.',
  unclear: 'I need a little more to go on. Add the town or the kind of place, like "Rung cafe, Ko Samui".',
  not_found: 'I couldn\'t find that one. Add the town after it, or pick the nearest city.',
  busy: 'Lots of places are being added right now. Try again in a minute, or pick the nearest city.',
  failed: 'That did not go through. Check your connection and try again.',
};

/** Our own landmark of the same name in the same country: its position and 3D model beat an AI answer's. */
export function sameLandmark(name: string, cc: string, list: readonly Landmark[] = LANDMARKS): Landmark | null {
  const n = fold(name);
  if (n === '') return null;
  return list.find((l) => l.cc === cc && fold(l.name) === n) ?? null;
}

/** One row of the function's answer (or of the table), or null when it is unusable. */
export function readFound(raw: unknown): FoundPlace | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const url = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : null);
  const place = { lat: r.lat as number, lng: r.lng as number, place: str(r.name), city: str(r.city), country: str(r.country), cc: str(r.cc) };
  if (str(r.id) === '' || place.place === '' || !isValidPlace(place)) return null;
  return {
    id: str(r.id), place, emoji: str(r.emoji) || '📍', blurb: str(r.blurb), approx: r.approx === true,
    pictureUrl: url(r.picture_url), modelUrl: url(r.model_url),
  };
}

export function readFindAnswer(data: unknown): { status: FindStatus; places: FoundPlace[] } {
  const d = (data ?? {}) as { status?: unknown; places?: unknown };
  const places = Array.isArray(d.places) ? d.places.map(readFound).filter((p): p is FoundPlace => p !== null) : [];
  if (d.status === 'ok') return places.length > 0 ? { status: 'ok', places } : { status: 'not_found', places: [] };
  const known = d.status === 'private' || d.status === 'unsafe' || d.status === 'unclear' || d.status === 'not_found';
  return { status: known ? (d.status as FindStatus) : 'failed', places: [] };
}

/** Places guests added whose name or town matches what is typed; names first. */
export function searchFound(query: string, list: readonly FoundPlace[], limit = 6): FoundPlace[] {
  const q = fold(query);
  if (q === '') return [];
  return list
    .map((f) => {
      const n = fold(f.place.place);
      return { f, s: n.startsWith(q) ? 0 : n.includes(q) ? 1 : fold(f.place.city).startsWith(q) ? 2 : -1 };
    })
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s)
    .slice(0, limit)
    .map((x) => x.f);
}
