/**
 * Search on the map: which photos a typed word finds, best first, and what to
 * offer before anything is typed. Pure; the screen is ./MapSearch.tsx.
 *
 * A photo is found by its place, city or country, by who took it, by its
 * hashtags and message and, with smart search on, by what the AI noted in the
 * picture. What people said ranks before what the AI saw.
 */
import { parseSearch, queryWords, tagKey, thingMatches, thingsIn } from '../lib/postTags';
import type { GalleryItem } from './gallery';
import { HINT_ALIASES, placeTag } from './geo';

export interface MapSearchOptions {
  /** Smart search is on for this map: words also find what is in the pictures. */
  things: boolean;
}

/** How names are compared here: no accents, no punctuation (đ has no accent to drop: Đà Nẵng). */
const key = (s: string) => tagKey(s).replace(/đ/g, 'd').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const wordsOf = (s: string) => key(s).split(' ').filter(Boolean);

/** One photo, ready to be compared with what is typed. */
export interface IndexedPhoto {
  item: GalleryItem;
  where: string[];
  who: string[];
  tags: string[];
  said: string[];
  things: string[];
}

/** Other names a city goes by ("Saigon"). */
function aliasesOf(city: string): string[] {
  const c = key(city);
  return Object.entries(HINT_ALIASES).filter(([, listed]) => listed === c).map(([other]) => other);
}

export function indexPhotos(items: readonly GalleryItem[], opts: MapSearchOptions): IndexedPhoto[] {
  return items.map((item) => ({
    item,
    where: wordsOf([item.media.place, item.city, item.country, ...aliasesOf(item.city)].join(' ')),
    who: wordsOf(item.media.credit),
    // the place's own tag counts: the card shows it ("#KoSamui")
    tags: [...item.media.tags, placeTag(item.city)].map((t) => key(t).replace(/ /g, '')).filter(Boolean),
    said: wordsOf(item.media.description),
    things: opts.things ? thingsIn(item.media.things) : [],
  }));
}

/** 0 = place, 1 = who or hashtag, 2 = message, 3 = in the picture. Null = nowhere. */
function wordRank(p: IndexedPhoto, word: string): number | null {
  const starts = (list: readonly string[]) => list.some((w) => w.startsWith(word));
  if (starts(p.where)) return 0;
  if (starts(p.who) || starts(p.tags)) return 1;
  if (starts(p.said)) return 2;
  return p.things.some((t) => thingMatches(t, word)) ? 3 : null;
}

/** Null when a word is found nowhere; otherwise the weakest place any word was found. */
function photoRank(p: IndexedPhoto, raw: string): number | null {
  const q = parseSearch(raw);
  if (q.kind === 'none') return null;
  if (q.kind === 'tag') return p.tags.some((t) => t.startsWith(key(q.label).replace(/ /g, ''))) ? 1 : null;
  const words = queryWords(key(q.label));
  if (words.length === 0) return null;
  if (q.kind === 'person') return words.every((w) => p.who.some((n) => n.startsWith(w))) ? 1 : null;
  let worst = 0;
  for (const w of words) {
    const r = wordRank(p, w);
    if (r === null) return null;
    worst = Math.max(worst, r);
  }
  return worst;
}

/** The photos a query finds: places first, then people and hashtags, messages, and things last. */
export function findPhotos(index: readonly IndexedPhoto[], query: string): GalleryItem[] {
  return index
    .map((p) => ({ item: p.item, rank: photoRank(p, query) }))
    .filter((x): x is { item: GalleryItem; rank: number } => x.rank !== null)
    .sort((a, b) => a.rank - b.rank) // stable: the map's own order inside a rank
    .map((x) => x.item);
}

/** A city on the map to fly to. */
export interface PlaceHit { key: string; city: string; country: string; cc: string; count: number; sample: GalleryItem }

function byCity(items: readonly GalleryItem[]): PlaceHit[] {
  const out = new Map<string, PlaceHit>();
  for (const i of items) {
    const p = out.get(i.placeKey);
    if (p) p.count += 1;
    else out.set(i.placeKey, { key: i.placeKey, city: i.city, country: i.country, cc: i.cc, count: 1, sample: i });
  }
  return [...out.values()];
}

/** Cities the query itself names (the city, its other name or its country), to fly straight to. */
export function findCities(index: readonly IndexedPhoto[], query: string, limit = 3): PlaceHit[] {
  const q = parseSearch(query);
  if (q.kind !== 'text') return [];
  const words = queryWords(key(q.label));
  if (words.length === 0) return [];
  const named = (text: string) => { const have = wordsOf(text); return words.every((w) => have.some((h) => h.startsWith(w))); };
  return byCity(index.map((p) => p.item))
    .map((p) => ({ p, rank: named([p.city, ...aliasesOf(p.city)].join(' ')) ? 0 : named(p.country) ? 1 : null }))
    .filter((x): x is { p: PlaceHit; rank: number } => x.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((x) => x.p);
}

export interface Idea {
  label: string;
  query: string;
  count: number;
  cc: string | null;
  /** A photo that shows it, for the chip's little picture. */
  sample: GalleryItem;
}

export interface MapIdeas {
  /** Newest place first, as on the map. */
  places: Idea[];
  /** Things in the pictures, most seen first. Empty without smart search. */
  things: Idea[];
  /** Who has been taking photos, most first. */
  people: Idea[];
}

/** What to offer before anything is typed. Every count is what a tap finds. */
export function mapIdeas(index: readonly IndexedPhoto[], limits = { places: 8, things: 10, people: 6 }): MapIdeas {
  const found = (query: string) => findPhotos(index, query).length;
  const tally = (words: (p: IndexedPhoto) => readonly string[], max: number) => {
    const n = new Map<string, { label: string; count: number; sample: GalleryItem }>();
    for (const p of index) {
      for (const label of words(p)) {
        const k = key(label);
        const hit = n.get(k);
        if (!hit) { if (k !== '') n.set(k, { label, count: 1, sample: p.item }); continue; }
        hit.count += 1;
        // a still draws faster than a clip
        if (hit.sample.media.kind === 'video' && p.item.media.kind === 'image') hit.sample = p.item;
      }
    }
    return [...n.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, max);
  };
  const taker = (p: IndexedPhoto) => { const name = p.item.media.credit.trim(); return name === '' ? [] : [name]; };
  return {
    places: byCity(index.map((p) => p.item)).slice(0, limits.places)
      .map((p) => ({ label: p.city, query: p.city, count: found(p.city), cc: p.cc, sample: p.sample })),
    things: tally((p) => p.things, limits.things)
      .map((t) => ({ ...t, query: t.label, count: found(t.label), cc: null })),
    people: tally(taker, limits.people)
      .map((t) => ({ ...t, query: `@${t.label}`, count: found(`@${t.label}`), cc: null })),
  };
}
