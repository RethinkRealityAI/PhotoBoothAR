import { describe, expect, it } from 'vitest';
import type { FeedMedia, FeedPlace } from './geo';
import { filterItems, galleryFilters, galleryItems, groupByPlace, indexOfPhoto, saveable, stripWindow } from './gallery';

const media = (id: string, mine = false): FeedMedia => ({
  id, kind: 'image', title: '', description: '', url: `https://x/${id}.jpg`, poster: null, width: 9, height: 16,
  durationS: null, seenAt: '2026-12-24T00:00:00Z', place: '', credit: '', tags: [], mine,
});
const place = (city: string, cc: string, country: string, m: FeedMedia[]): FeedPlace => ({
  key: `${cc}:${city}`, city, country, countryCode: cc, lat: 0, lng: 0, media: m, events: 0, firstSeen: null, lastSeen: null,
});
const places = [
  place('Ko Samui', 'TH', 'Thailand', [media('a', true), media('b')]),
  place('Singapore', 'SG', 'Singapore', [media('c')]),
  place('Bangkok', 'TH', 'Thailand', [media('d')]),
];

describe('gallery', () => {
  const items = galleryItems(places);
  it('puts every photo in one row, place by place', () => {
    expect(items.map((i) => i.media.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(items[1]).toMatchObject({ placeKey: 'TH:Ko Samui', indexInPlace: 1 });
  });
  it('hands photos to the save sheet in its own words', () => {
    expect(saveable(items)[0]).toEqual({ id: 'a', image_url: 'https://x/a.jpg', media_type: 'image', guest_name: null, created_at: '2026-12-24T00:00:00Z' });
  });
  it('filters by country and by what this phone took', () => {
    expect(filterItems(items, 'TH').map((i) => i.media.id)).toEqual(['a', 'b', 'd']);
    expect(filterItems(items, 'mine').map((i) => i.media.id)).toEqual(['a']);
    expect(filterItems(items, 'all')).toHaveLength(4);
  });
  it('offers filters only when they tell photos apart', () => {
    expect(galleryFilters(items).map((f) => [f.id, f.count])).toEqual([['all', 4], ['mine', 1], ['TH', 3], ['SG', 1]]);
    expect(galleryFilters(galleryItems([places[1]]))).toEqual([]);
  });
  it('groups the grid by place and keeps each photo\'s position in the row', () => {
    expect(groupByPlace(items).map((g) => [g.city, g.start, g.items.length])).toEqual([['Ko Samui', 0, 2], ['Singapore', 2, 1], ['Bangkok', 3, 1]]);
  });
  it('finds a photo, or starts at the first', () => {
    expect(indexOfPhoto(items, 'c')).toBe(2);
    expect(indexOfPhoto(items, 'gone')).toBe(0);
    expect(indexOfPhoto([], null)).toBe(0);
  });
  it('keeps the small pictures to a window that never runs past either end', () => {
    expect(stripWindow(0, 100, 5)).toEqual({ from: 0, to: 5 });
    expect(stripWindow(50, 100, 5)).toEqual({ from: 48, to: 53 });
    expect(stripWindow(99, 100, 5)).toEqual({ from: 95, to: 100 });
    expect(stripWindow(1, 3, 5)).toEqual({ from: 0, to: 3 });
  });
});
