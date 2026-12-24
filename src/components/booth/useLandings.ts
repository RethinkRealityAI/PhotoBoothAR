/**
 * Follows photos Photo AI is still looking at until they are on the wall or
 * map, or with the host (rules and timing: lib/photoAi/landing). Stops when the
 * screen goes away.
 */
import { useEffect, useRef, useState } from 'react';
import { fetchPhotoIdeas } from '../../lib/photoAi/client';
import { followLanding, type Landing, type LandingAnswer } from '../../lib/photoAi/landing';

export interface SentPhoto {
  id: string;
  /** Null = this phone cannot ask about it (it was given no proof). */
  token: string | null;
}

export async function lookAtPhoto(id: string, token: string | null): Promise<LandingAnswer | null> {
  if (token === null) return null;
  const res = await fetchPhotoIdeas(id, token);
  return res.ok === true ? res.value : null;
}

/** Where each of `photos` stands, by id. A photo without an entry is still being looked at. */
export function useLandings(photos: readonly SentPhoto[]): ReadonlyMap<string, Landing> {
  const [landed, setLanded] = useState<ReadonlyMap<string, Landing>>(() => new Map());
  const stops = useRef(new Map<string, () => void>());
  useEffect(() => {
    for (const p of photos) {
      if (stops.current.has(p.id)) continue;
      stops.current.set(p.id, followLanding(
        () => lookAtPhoto(p.id, p.token),
        (l) => setLanded((cur) => new Map(cur).set(p.id, l)),
      ));
    }
  }, [photos]);
  useEffect(() => {
    const all = stops.current;
    return () => { all.forEach((stop) => stop()); all.clear(); };
  }, []);
  return landed;
}
