/**
 * The place the next photo will be pinned to, on an event whose photos go only
 * to the map (Wanderwall). Rules: lib/placeMemory. The landmark list loads on
 * its own chunk, and only for these events.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PickedPlace } from '../../wanderwall/geo';
import { readLastPlace, rememberPlace, suggestPlace } from '../../lib/placeMemory';

type Geo = typeof import('../../wanderwall/geo');

export interface MapPlace {
  /** Null = ask before sending. */
  place: PickedPlace | null;
  choose: (place: PickedPlace) => void;
  /** Where the map keeps this place (`?at=`). '' until the list has loaded. */
  keyOf: (place: PickedPlace) => string;
}

/** `phase` re-reads the suggestion for every new photo (a place goes stale on a trip). */
export function useMapPlace(enabled: boolean, frameName: string | null, phase: string): MapPlace {
  const [geo, setGeo] = useState<Geo | null>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let off = false;
    import('../../wanderwall/geo').then((m) => { if (!off) setGeo(m); }).catch(() => { /* the last place still works */ });
    return () => { off = true; };
  }, [enabled]);
  const place = useMemo(
    () => (enabled
      ? suggestPlace({
          hint: frameName,
          hinted: geo ? geo.placeHintLandmarks(frameName).map(geo.landmarkPlace) : [],
          last: readLastPlace(),
          nowMs: Date.now(),
        })
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, frameName, geo, phase, rev],
  );
  const choose = useCallback((p: PickedPlace) => { rememberPlace(p, frameName); setRev((n) => n + 1); }, [frameName]);
  const keyOf = useCallback((p: PickedPlace) => (geo ? geo.placeKey(p.cc, p.city, p.place) : ''), [geo]);
  return { place, choose, keyOf };
}
