/**
 * Trip story: from a map's pins to the stops of one day, and back from the
 * model's words to the saved body. Pure and Deno-free (tested through
 * src/lib/photoAi/story.test.ts). The browser's own day list comes from
 * src/lib/photoAi/tripDays.ts, pinned to `localDay` by that test.
 */
import { cleanLine, fenced } from './prompt.ts';

export const STORY_MIN_PHOTOS = 3;
export const STORY_MAX_STOPS = 10;

export interface StoryPin {
  postId: string;
  createdAt: string;
  lat: number;
  lng: number;
  place: string;
  city: string;
  country: string;
  tags: string[];
  message: string;
}

export interface StoryStop {
  place: string;
  where: string;
  when: 'early morning' | 'morning' | 'afternoon' | 'evening' | 'night';
  postIds: string[];
  tags: string[];
  notes: string[];
}

export interface StoryBody {
  intro: string;
  stops: { place: string; text: string; postIds: string[] }[];
  closing: string;
}

/** Hours from UTC by longitude: close enough to put a photo on the right day anywhere at sea or on land. */
function localMs(createdAt: string, lng: number): number {
  return Date.parse(createdAt) + Math.round(lng / 15) * 3_600_000;
}

export function localDay(createdAt: string, lng: number): string {
  const ms = localMs(createdAt, lng);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '';
}

function partOfDay(hour: number): StoryStop['when'] {
  if (hour < 5) return 'night';
  if (hour < 8) return 'early morning';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'night';
}

/** The day's pins in time order, consecutive photos at one place as one stop. */
export function storyStops(pins: readonly StoryPin[], day: string): StoryStop[] {
  const today = pins
    .filter((p) => localDay(p.createdAt, p.lng) === day)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const stops: StoryStop[] = [];
  for (const p of today) {
    const place = p.place || p.city || p.country;
    let stop = stops[stops.length - 1];
    if (!stop || stop.place !== place) {
      stop = {
        place,
        where: [p.city, p.country].filter((x) => x && x !== place).join(', '),
        when: partOfDay(new Date(localMs(p.createdAt, p.lng)).getUTCHours()),
        postIds: [],
        tags: [],
        notes: [],
      };
      stops.push(stop);
    }
    stop.postIds.push(p.postId);
    for (const t of p.tags) if (!stop.tags.includes(t) && stop.tags.length < 12) stop.tags.push(t);
    if (p.message && stop.notes.length < 5) stop.notes.push(p.message.slice(0, 140));
  }
  if (stops.length <= STORY_MAX_STOPS) return stops;
  // too many hops: keep the places with the most photos, still in time order
  const keep = new Set([...stops].sort((a, b) => b.postIds.length - a.postIds.length).slice(0, STORY_MAX_STOPS));
  return stops.filter((s) => keep.has(s));
}

export function storyText(day: string, mapName: string, stops: readonly StoryStop[]): string {
  return [
    `Trip: ${fenced(mapName)}`,
    `Day: ${day}`,
    `Stops: ${stops.length}`,
    ...stops.map((s, i) =>
      [
        `${i + 1}. ${s.place}${s.where ? ` (${s.where})` : ''}, ${s.when}, ${s.postIds.length} photo${s.postIds.length === 1 ? '' : 's'}`,
        s.tags.length ? `   In the photos: ${s.tags.join(', ')}` : '',
        ...s.notes.map((n) => `   A guest wrote: ${fenced(n)}`),
      ].filter(Boolean).join('\n'),
    ),
  ].join('\n');
}

/** Null when the model's answer does not fit the day (wrong number of stops, no words). */
export function readStory(raw: unknown, stops: readonly StoryStop[]): { title: string; body: StoryBody } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const title = cleanLine(r.title, 80);
  const texts = Array.isArray(r.stops) ? r.stops.map((t) => cleanLine(t, 400)) : [];
  if (!title || texts.length !== stops.length || texts.some((t) => t === '')) return null;
  return {
    title,
    body: {
      intro: cleanLine(r.intro, 300),
      stops: stops.map((s, i) => ({ place: s.place, text: texts[i], postIds: s.postIds.slice(0, 12) })),
      closing: cleanLine(r.closing, 300),
    },
  };
}
