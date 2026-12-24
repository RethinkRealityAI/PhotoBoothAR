/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The guest's favourites and most-used Looks for this event, on this device
 * (rules: lib/lookFavourites). Two things are deliberately NOT instant:
 *   · a new favourite moves to the front a beat after the heart lands, so the
 *     guest sees the heart fill on the tile they pressed before it goes;
 *   · "most used" is read once per visit, so taking a photo never shuffles the
 *     row under someone's thumb.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  countShot, moveFavourite, NO_LOOK_PREFS, readLookPrefs, toggleFavourite, writeLookPrefs, type LookPrefs,
} from '../../lib/lookFavourites';
import { safeLocalStorage } from '../../lib/guestFlow';
import { track } from '../../lib/telemetry';

/** How long the heart is seen on the tile before the row rearranges. */
const SETTLE_MS = 550;

export interface GuestLooks {
  /** Hearts, live. */
  favourites: ReadonlySet<string>;
  /** What the row is arranged by (settled favourites + usage at the visit's start). */
  order: LookPrefs;
  /** Returns true when the Look is now a favourite. */
  toggle: (id: string, via: 'hold' | 'name' | 'sheet') => boolean;
  move: (id: string, overId: string) => void;
  countShot: (ids: Iterable<string>) => void;
}

export function useLookPrefs(eventId: string, enabled: boolean): GuestLooks {
  const [prefs, setPrefs] = useState<LookPrefs>(() => (enabled ? readLookPrefs(safeLocalStorage(), eventId) : NO_LOOK_PREFS));
  const [usedAtOpen] = useState(prefs.used);
  const [settled, setSettled] = useState(prefs.favourites);
  const prefsRef = useRef(prefs);

  const save = useCallback((next: LookPrefs) => {
    prefsRef.current = next;
    setPrefs(next);
    writeLookPrefs(safeLocalStorage(), eventId, next);
  }, [eventId]);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(prefs.favourites), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [prefs.favourites]);

  const toggle = useCallback((id: string, via: 'hold' | 'name' | 'sheet') => {
    const next = toggleFavourite(prefsRef.current, id);
    const on = next.favourites.includes(id);
    save(next);
    track('look_favourite', { on, via, total: next.favourites.length });
    return on;
  }, [save]);
  const move = useCallback((id: string, overId: string) => {
    const next = moveFavourite(prefsRef.current, id, overId);
    if (next !== prefsRef.current) save(next);
  }, [save]);
  const count = useCallback((ids: Iterable<string>) => {
    if (enabled) save(countShot(prefsRef.current, ids));
  }, [enabled, save]);

  const favourites = useMemo(() => new Set(prefs.favourites), [prefs.favourites]);
  const order = useMemo(() => ({ favourites: settled, used: usedAtOpen }), [settled, usedAtOpen]);
  return useMemo(() => ({ favourites, order, toggle, move, countShot: count }), [favourites, order, toggle, move, count]);
}
