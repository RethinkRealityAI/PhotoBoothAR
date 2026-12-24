/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Which days a map can tell a story about. Pure. `localDay` mirrors
 * supabase/functions/photo-ai/story.ts (Deno and the browser cannot share a
 * file); story.test.ts holds the two together.
 */

/** The same floor the server uses: fewer photos than this is not a day's story. */
export const TRIP_DAY_MIN_PHOTOS = 3;

export interface TripDay {
  /** Local calendar day at the place, YYYY-MM-DD. */
  day: string;
  photos: number;
  /** Place names in the order they were visited, no repeats. */
  places: string[];
}

/** The calendar day a photo was taken on, where it was taken (hours from UTC by longitude). */
export function localDay(createdAt: string, lng: number): string {
  const ms = Date.parse(createdAt) + Math.round(lng / 15) * 3_600_000;
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '';
}

/** Newest day first; only days with enough photos. */
export function tripDays(shots: readonly { createdAt: string; lng: number; place: string }[]): TripDay[] {
  const byDay = new Map<string, TripDay>();
  for (const s of [...shots].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
    const day = localDay(s.createdAt, s.lng);
    if (day === '') continue;
    const d = byDay.get(day) ?? { day, photos: 0, places: [] };
    d.photos += 1;
    if (s.place && !d.places.includes(s.place)) d.places.push(s.place);
    byDay.set(day, d);
  }
  return [...byDay.values()].filter((d) => d.photos >= TRIP_DAY_MIN_PHOTOS).sort((a, b) => b.day.localeCompare(a.day));
}

/** "Wed 24 Dec" for a YYYY-MM-DD day, whatever time zone the reader is in. */
export function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return day;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
}
