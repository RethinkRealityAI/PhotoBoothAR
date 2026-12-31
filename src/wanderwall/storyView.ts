/**
 * The trip story's reading half: which days there are, which photos belong to
 * each stop, how they sit in rows, and the words for a day without a story.
 * Pure; the screen is ./TripStory.tsx, the writing is the photo-ai function.
 */
import type { TripStory } from '../lib/photoAi/spec';
import { tripDays, type TripDay } from '../lib/photoAi/tripDays';
import type { GalleryItem } from './gallery';
import { fold, type MapPin, type MapPost } from './geo';

/** What tripDays reads, from the map's own rows: a photo's place is the pin's, as on the server. */
export function storyShots(pins: readonly MapPin[], posts: readonly MapPost[]): { id: string; createdAt: string; lng: number; place: string }[] {
  const taken = new Map(posts.map((p) => [p.id, p.created_at]));
  return pins.flatMap((p) => {
    const createdAt = taken.get(p.post_id);
    return createdAt === undefined ? [] : [{ id: p.post_id, createdAt, lng: p.lng, place: p.place || p.city || p.country }];
  });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A `?story=` value that is a real day, or null. */
export function storyDay(raw: string | null): string | null {
  if (raw === null || !DAY.test(raw)) return null;
  const t = Date.parse(`${raw}T12:00:00Z`);
  // "2026-02-31" must not become 3 March
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === raw ? raw : null;
}

/** Every day to page through, newest first. A linked day stays reachable even when it has too few photos here. */
export function storyDays(shots: Parameters<typeof tripDays>[0], asked: string | null): TripDay[] {
  const days = tripDays(shots);
  if (asked === null || days.some((d) => d.day === asked)) return days;
  return [...days, { day: asked, photos: 0, places: [] }].sort((a, b) => b.day.localeCompare(a.day));
}

/** "Wednesday", "24", "December" for a YYYY-MM-DD day, whatever time zone the reader is in. */
export function dayParts(day: string): { weekday: string; date: string; month: string } {
  const d = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return { weekday: '', date: day, month: '' };
  const say = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  return { weekday: say({ weekday: 'long' }), date: String(d.getUTCDate()), month: say({ month: 'long' }) };
}

/** "Hong Kong, Da Nang and Hue"; longer lists end in "and 3 more". */
export function placeList(places: readonly string[], max = 3): string {
  if (places.length <= max) return places.length < 2 ? places.join('') : `${places.slice(0, -1).join(', ')} and ${places[places.length - 1]}`;
  return `${places.slice(0, max - 1).join(', ')} and ${places.length - max + 1} more`;
}

export interface StoryStopView {
  place: string;
  text: string;
  /** Only photos still on the map. */
  photos: GalleryItem[];
  /** Where a tap flies to; null when nothing of this place is on the map any more. */
  flyTo: GalleryItem | null;
}

/** The story's stops with the photos a visitor can still see, in the order they were taken. */
export function storyStops(story: TripStory, items: readonly GalleryItem[]): StoryStopView[] {
  const byId = new Map(items.map((i) => [i.media.id, i]));
  return story.body.stops.map((s) => {
    const photos = s.postIds.flatMap((id) => byId.get(id) ?? []);
    const name = fold(s.place);
    const same = name === '' ? undefined
      : items.find((i) => fold(i.media.place) === name) ?? items.find((i) => fold(i.city) === name);
    return { place: s.place, text: s.text, photos, flyTo: photos[0] ?? same ?? null };
  });
}

/** Portrait, like a booth photo, until the picture says otherwise. */
export const DEFAULT_RATIO = 9 / 16;

export interface PhotoRow {
  /** Positions in the list the row was made from. */
  at: number[];
  /** One height for the whole row, so every photo keeps its own shape. */
  height: number;
  width: number;
}

/**
 * Photos in rows of one height each, at their own proportions: nothing is
 * cropped or stretched. Rows fill the width unless that would make a photo
 * taller than `maxHeight`. No photo is left alone under a full row.
 */
export function photoRows(ratios: readonly number[], width: number, opts: { gap: number; target: number; maxHeight: number }): PhotoRow[] {
  const n = ratios.length;
  if (n === 0 || width <= 0) return [];
  const ok = ratios.map((r) => (Number.isFinite(r) && r > 0 ? Math.min(4, Math.max(0.3, r)) : DEFAULT_RATIO));
  const sum = (from: number, to: number) => ok.slice(from, to).reduce((a, b) => a + b, 0);
  const fill = (from: number, to: number) => (width - opts.gap * (to - from - 1)) / sum(from, to);
  // best[i] = the calmest way to break the first i photos into rows: each row's
  // cost is how far its height is from the one we would like
  const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }];
  for (let to = 1; to <= n; to++) {
    best[to] = { cost: Infinity, from: to - 1 };
    for (let from = Math.max(0, to - 8); from < to; from++) {
      const cost = best[from].cost + Math.log(Math.max(1, fill(from, to)) / opts.target) ** 2;
      if (cost < best[to].cost) best[to] = { cost, from };
    }
  }
  const rows: PhotoRow[] = [];
  for (let to = n; to > 0; to = best[to].from) {
    const from = best[to].from;
    const height = Math.min(opts.maxHeight, fill(from, to));
    rows.unshift({
      at: Array.from({ length: to - from }, (_, i) => from + i),
      height: Math.round(height),
      width: Math.min(width, Math.round(height * sum(from, to) + opts.gap * (to - from - 1))),
    });
  }
  return rows;
}

export interface StoryProblem {
  title: string;
  body: string;
  /** Worth asking again. */
  retry: boolean;
  /** More photos would help: offer the booth. */
  snap: boolean;
}

const PROBLEMS: Readonly<Record<string, StoryProblem>> = {
  few_photos: { title: 'This day is just getting started', body: 'It takes three photos on the map to tell a day’s story. Pin a few more and Beamy will write it.', retry: false, snap: true },
  hidden: { title: 'This page stays closed', body: 'The host chose not to share this day’s story.', retry: false, snap: false },
  off: { title: 'Trip stories are off right now', body: 'This map is not telling its stories at the moment.', retry: false, snap: false },
  rate_limited: { title: 'Beamy’s hand needs a rest', body: 'A lot of stories were written today. Come back in a little while for this one.', retry: true, snap: false },
  ai_failed: { title: 'The ink ran dry', body: 'This story did not come out right. Give it another go.', retry: true, snap: false },
  network: { title: 'We lost the connection', body: 'Check your internet and try again.', retry: true, snap: false },
};

/** Why a day has no story, in words for a guest. Anything unknown reads as a story that failed. */
export function storyProblem(error: string): StoryProblem {
  return Object.hasOwn(PROBLEMS, error) ? PROBLEMS[error] : PROBLEMS.ai_failed;
}

/** The link that opens a map's story on a day. */
export function storyPath(slug: string, defaultSlug: string, day: string): string {
  return `${slug === defaultSlug ? '/wanderwall' : `/wanderwall/${slug}`}?story=${day}`;
}

/** A band on a place's wall: one photo stands tall, the others are stacked in pairs beside it. */
export interface PhotoBand {
  kind: 'band';
  height: number;
  /** Columns from left to right, each with its photos from top to bottom. */
  columns: { width: number; at: number[] }[];
}

/** Plain photos between two bands. */
const BETWEEN = 6;

/**
 * A place's wall: a band, some rows, a band the other way round, and so on.
 * Nothing is cropped: the sizes follow from the photos' own shapes. A clip
 * never takes the tall spot while a photo is there to take it.
 */
export function wallLayout(
  ratios: readonly number[], clips: readonly boolean[], width: number,
  opts: { gap: number; target: number; maxHeight: number; band: number },
): (PhotoBand | ({ kind: 'row' } & PhotoRow))[] {
  const n = ratios.length;
  if (n === 0 || width <= 0) return [];
  const ok = ratios.map((r) => (Number.isFinite(r) && r > 0 ? Math.min(4, Math.max(0.3, r)) : DEFAULT_RATIO));
  const { gap, band } = opts;
  /** Columns beside the tall photo: the height that fills the width exactly. */
  const fit = (big: number, rest: readonly number[]) => {
    const per: number[] = [];
    for (let i = 0; i < rest.length; i += 2) per.push(1 / (1 / ok[rest[i]] + 1 / ok[rest[i + 1]]));
    const sum = per.reduce((a, b) => a + b, 0);
    // width = height * big + each (height - gap) * per + the gaps between columns
    return { height: (width - gap * per.length + gap * sum) / (ok[big] + sum), per };
  };
  const out: ReturnType<typeof wallLayout> = [];
  let from = 0;
  let left = true;
  while (from < n) {
    let best: { height: number; columns: PhotoBand['columns']; used: number } | null = null;
    for (let used = 3; used <= Math.min(13, n - from); used += 2) {
      const all = Array.from({ length: used }, (_, i) => from + i);
      const big = all.find((i) => !clips[i]) ?? from;
      const rest = all.filter((i) => i !== big);
      const { height, per } = fit(big, rest);
      if (height < band * 0.6 || height > band * 1.35) continue;
      if (best !== null && Math.abs(Math.log(best.height / band)) <= Math.abs(Math.log(height / band))) continue;
      const tall = { width: height * ok[big], at: [big] };
      const pairs = per.map((p, c) => ({ width: (height - gap) * p, at: [rest[c * 2], rest[c * 2 + 1]] }));
      best = { height, used, columns: left ? [tall, ...pairs] : [...pairs, tall] };
    }
    if (best !== null) {
      out.push({ kind: 'band', height: best.height, columns: best.columns });
      from += best.used;
      left = !left;
    }
    // a wide wall fits more photos in the rows between two bands
    let to = Math.min(n, from + Math.max(BETWEEN, 2 * Math.floor(width / (opts.target * DEFAULT_RATIO + gap))));
    if (n - to < 3) to = n;
    const start = from;
    out.push(...photoRows(ok.slice(start, to), width, opts).map((r) => ({ kind: 'row' as const, ...r, at: r.at.map((i) => i + start) })));
    from = to;
  }
  return out;
}
