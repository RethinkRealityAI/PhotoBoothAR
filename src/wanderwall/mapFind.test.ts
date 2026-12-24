import { describe, expect, it } from 'vitest';
import type { FeedMedia } from './geo';
import type { GalleryItem } from './gallery';
import { findCities, findPhotos, indexPhotos, mapIdeas } from './mapFind';

const item = (id: string, city: string, cc: string, country: string, m: Partial<FeedMedia> = {}): GalleryItem => ({
  placeKey: `${cc}:${city}`, indexInPlace: 0, city, country, cc,
  media: {
    id, kind: 'image', title: '', description: '', url: `https://x/${id}.jpg`, poster: null, width: 9, height: 16,
    durationS: null, seenAt: '2026-12-24T00:00:00Z', place: '', credit: '', tags: [], things: [], mine: false, ...m,
  },
});
const items = [
  item('peak', 'Hong Kong', 'HK', 'Hong Kong', { place: 'Victoria Peak', credit: 'Ada', things: ['skyline', 'sunset'] }),
  item('post', 'Ho Chi Minh City', 'VN', 'Vietnam', { place: 'Saigon Central Post Office', credit: 'Tobi', things: ['post office'] }),
  item('market', 'Ho Chi Minh City', 'VN', 'Vietnam', { place: 'Ben Thanh Market', credit: 'Ada', tags: ['StreetFood'], things: ['noodle', 'market'] }),
  item('bridge', 'Đà Nẵng', 'VN', 'Vietnam', { place: 'Golden Bridge', description: 'Sunset with the hands!', things: ['bridge'] }),
  item('beach', 'Ko Samui', 'TH', 'Thailand', { place: 'Chaweng Beach', credit: 'Sunny', things: ['beach', 'palm tree'] }),
  item('sand', 'Pattaya', 'TH', 'Thailand', { things: ['beach', 'dog'] }),
];
const on = indexPhotos(items, { things: true });
const off = indexPhotos(items, { things: false });
const ids = (q: string, index = on) => findPhotos(index, q).map((i) => i.media.id);

describe('map search', () => {
  it('finds a place by its landmark, city, other name or country, accents and all', () => {
    expect(ids('victoria')).toEqual(['peak']);
    expect(ids('ho chi')).toEqual(['post', 'market']);
    expect(ids('saig')).toEqual(['post', 'market']);
    expect(ids('da nang')).toEqual(['bridge']);
    expect(ids('vietnam')).toEqual(['post', 'market', 'bridge']);
  });
  it('ranks places, then people and hashtags, then messages, then things', () => {
    expect(ids('sun')).toEqual(['beach', 'bridge', 'peak']);
    expect(ids('beaches')).toEqual(['beach', 'sand']);
    expect(ids('beach')).toEqual(['beach', 'sand']);
  });
  it('works without smart search, only without the things', () => {
    expect(ids('sun', off)).toEqual(['beach', 'bridge']);
    expect(ids('dog', off)).toEqual([]);
    expect(ids('vietnam', off)).toHaveLength(3);
    expect(mapIdeas(off).things).toEqual([]);
  });
  it('needs every word, wherever it is said', () => {
    expect(ids('ada vietnam')).toEqual(['market']);
    expect(ids('noodles in saigon')).toEqual(['market']);
    expect(ids('ada dog')).toEqual([]);
  });
  it('keeps # to hashtags and @ to names', () => {
    expect(ids('#street')).toEqual(['market']);
    expect(ids('#KoSamui')).toEqual(['beach']);
    expect(ids('#sunset')).toEqual([]);
    expect(ids('@ada')).toEqual(['peak', 'market']);
    expect(ids('@skyline')).toEqual([]);
  });
  it('finds nothing for nothing', () => {
    for (const q of ['', '  ', '#', '@', '!!']) expect(ids(q), q).toEqual([]);
  });
  it('names the cities to fly to, the city itself before its country', () => {
    expect(findCities(on, 'saigon').map((c) => [c.city, c.count])).toEqual([['Ho Chi Minh City', 2]]);
    expect(findCities(on, 'thai').map((c) => c.city)).toEqual(['Ko Samui', 'Pattaya']);
    expect(findCities(on, 'market')).toEqual([]);
    expect(findCities(on, '@hong')).toEqual([]);
  });
  it('offers places first with their flags, then things, each with the count a tap finds', () => {
    const ideas = mapIdeas(on);
    expect(ideas.places.map((p) => p.label)).toEqual(['Hong Kong', 'Ho Chi Minh City', 'Đà Nẵng', 'Ko Samui', 'Pattaya']);
    expect(ideas.places[1]).toMatchObject({ label: 'Ho Chi Minh City', query: 'Ho Chi Minh City', count: 2, cc: 'VN' });
    expect(ideas.things[0]).toMatchObject({ label: 'beach', query: 'beach', count: 2, cc: null });
    expect(ideas.things[0].sample.media.id).toBe('beach');
    expect(ideas.people[0]).toMatchObject({ label: 'Ada', query: '@Ada', count: 2, cc: null });
    for (const i of [...ideas.places, ...ideas.things, ...ideas.people]) expect(ids(i.query), i.label).toHaveLength(i.count);
  });
});
