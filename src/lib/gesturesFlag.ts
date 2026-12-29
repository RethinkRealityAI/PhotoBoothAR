/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The platform-wide "Gestures" flag (migration 072, `feature_flags.gestures`,
 * switched on /admin/features). Off = the booth never reacts to a face or a
 * hand, never hints at it and has no hand button; the wizard does not offer
 * gestures. Events keep their stored choices, so On brings them back.
 *
 * Fails OFF: until the answer arrives, and whenever the read fails, gestures
 * stay off. A guest losing a sparkle is better than an effect nobody wanted.
 *
 * Read once per page: an open booth picks a change up when it is next loaded.
 */
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export const GESTURES_FLAG = 'gestures';

/** `event_features` answer → are gestures on? Only a literal `true` is yes. */
export function gesturesFromFeatures(data: unknown, error: unknown): boolean {
  if (error !== null && error !== undefined) return false;
  return data !== null && typeof data === 'object' && (data as Record<string, unknown>)[GESTURES_FLAG] === true;
}

/** Are gestures switched on for this event? `null` slug (legacy booths) = no read, off. */
export function useGesturesFlag(slug: string | null): boolean {
  const [onFor, setOnFor] = useState<string | null>(null);
  useEffect(() => {
    if (slug === null) return;
    let alive = true;
    supabase.rpc('event_features', { p_slug: slug }).then(
      ({ data, error }) => {
        if (error) console.error('[gesturesFlag] event_features', error);
        if (alive) setOnFor(gesturesFromFeatures(data, error) ? slug : null);
      },
      (e: unknown) => {
        console.error('[gesturesFlag] event_features threw', e);
        if (alive) setOnFor(null);
      },
    );
    return () => { alive = false; };
  }, [slug]);
  return slug !== null && onFor === slug;
}
