/**
 * Every photo on the map as one row to swipe through. Pure: the screen is
 * ./Gallery.tsx.
 */
import type { SaveablePhoto } from '../components/wall/WallSaveSheet';
import type { FeedMedia, FeedPlace } from './geo';

export interface GalleryItem {
  media: FeedMedia;
  placeKey: string;
  /** Position inside its place (what the globe's card counts with). */
  indexInPlace: number;
  city: string;
  country: string;
  cc: string;
}

/** 'all', 'mine', or a country code. */
export type GalleryFilter = string;

/** Place by place (newest place first), newest photo first inside each. */
export function galleryItems(places: readonly FeedPlace[]): GalleryItem[] {
  return places.flatMap((p) =>
    p.media.map((media, indexInPlace) => ({ media, placeKey: p.key, indexInPlace, city: p.city, country: p.country, cc: p.countryCode })));
}

/** The same photos as the live wall's save sheet wants them. */
export function saveable(items: readonly GalleryItem[]): SaveablePhoto[] {
  return items.map(({ media: m }) => ({
    id: m.id, image_url: m.url, media_type: m.kind, guest_name: m.credit === '' ? null : m.credit, created_at: m.seenAt,
  }));
}

export function filterItems(items: readonly GalleryItem[], filter: GalleryFilter): GalleryItem[] {
  if (filter === 'all') return [...items];
  if (filter === 'mine') return items.filter((i) => i.media.mine);
  return items.filter((i) => i.cc === filter);
}

/** The filter buttons worth showing: none when there is nothing to tell apart. */
export function galleryFilters(items: readonly GalleryItem[]): { id: GalleryFilter; label: string; cc: string | null; count: number }[] {
  const countries = new Map<string, { label: string; count: number }>();
  for (const i of items) {
    const c = countries.get(i.cc);
    if (c) c.count += 1;
    else countries.set(i.cc, { label: i.country, count: 1 });
  }
  const mine = items.filter((i) => i.media.mine).length;
  const rest = [
    ...(mine > 0 && mine < items.length ? [{ id: 'mine', label: 'Yours', cc: null, count: mine }] : []),
    ...(countries.size > 1 ? [...countries].map(([cc, c]) => ({ id: cc, label: c.label, cc, count: c.count })) : []),
  ];
  return rest.length > 0 ? [{ id: 'all', label: 'All', cc: null, count: items.length }, ...rest] : [];
}

/** Consecutive photos of one place, for the grid's headings. `start` = position of the first in `items`. */
export function groupByPlace(items: readonly GalleryItem[]): { key: string; city: string; country: string; cc: string; start: number; items: GalleryItem[] }[] {
  const out: ReturnType<typeof groupByPlace> = [];
  items.forEach((item, i) => {
    const last = out[out.length - 1];
    if (last && last.key === item.placeKey) last.items.push(item);
    else out.push({ key: item.placeKey, city: item.city, country: item.country, cc: item.cc, start: i, items: [item] });
  });
  return out;
}

/** Where a photo is in the row; 0 when it is not there (a filter, or it was removed). */
export function indexOfPhoto(items: readonly GalleryItem[], id: string | null): number {
  return Math.max(0, items.findIndex((i) => i.media.id === id));
}

/** The positions around `at` to draw small pictures for: `size` of them, or all when there are fewer. */
export function stripWindow(at: number, total: number, size = 41): { from: number; to: number } {
  const from = Math.max(0, Math.min(at - Math.floor(size / 2), total - size));
  return { from, to: Math.min(total, from + size) };
}
