import { describe, expect, it } from 'vitest';
import { LANDMARKS } from './landmarkData';
import {
  agoLabel, buildFeed, distanceKm, flagEmoji, isValidPlace, landmarkPlace, nearbyFirst, nearestCity,
  nearestLandmarks, normalizeRoute, passportStamps, photoSpot, placeHintLandmarks, placeKey, placeTag, searchCities, searchLandmarks, stampDate,
  type CityRow, type MapPin, type MapPost,
} from './geo';

const post = (id: string, at: string, extra: Partial<MapPost> = {}): MapPost => ({
  id, created_at: at, image_url: `https://x/${id}.jpg`, media_type: 'image', duration_ms: null,
  message: null, guest_name: null, width: 1080, height: 1920, ...extra,
});
const pin = (id: string, lat: number, lng: number, place: string, city: string, cc: string): MapPin => ({
  post_id: id, event_id: 'e', lat, lng, place, city, country: cc, cc, created_at: '2026-12-17T00:00:00Z',
});

describe('landmark list', () => {
  it('has unique ids, sane coordinates and two-letter country codes', () => {
    const ids = new Set(LANDMARKS.map((l) => l.id));
    expect(ids.size).toBe(LANDMARKS.length);
    for (const l of LANDMARKS) {
      expect(Math.abs(l.lat), l.id).toBeLessThanOrEqual(90);
      expect(Math.abs(l.lng), l.id).toBeLessThanOrEqual(180);
      expect(l.cc, l.id).toMatch(/^[A-Z]{2}$/);
      expect(isValidPlace(landmarkPlace(l)), l.id).toBe(true);
      expect(l.name.length, l.id).toBeLessThanOrEqual(80);
    }
  });
  it('covers every port of the holiday voyage', () => {
    for (const city of ['Singapore', 'Ko Samui', 'Laem Chabang', 'Bangkok', 'Phu My', 'Ho Chi Minh City', 'Chan May', 'Hue', 'Da Nang', 'Ha Long', 'Hong Kong']) {
      expect(LANDMARKS.some((l) => l.city === city), city).toBe(true);
    }
  });
});

describe('distance and nearest', () => {
  it('measures Johor Bahru to Singapore at about 20 km', () => {
    const km = distanceKm(1.4927, 103.7414, 1.2838, 103.8591);
    expect(km).toBeGreaterThan(20);
    expect(km).toBeLessThan(30);
  });
  it('snaps a phone in Johor Bahru to a Johor Bahru landmark first', () => {
    const near = nearestLandmarks(1.4584, 103.7480);
    expect(near.length).toBeGreaterThan(0);
    expect(near[0].landmark.city).toBe('Johor Bahru');
    expect(near[0].km).toBeLessThan(5);
    expect(near.map((n) => n.km)).toEqual([...near.map((n) => n.km)].sort((a, b) => a - b));
  });
  it('lists the places around a position first, and leaves the list alone without one', () => {
    const list = nearbyFirst(LANDMARKS, { lat: 9.53, lng: 100.06 });
    expect(list[0].id).toBe('chaweng-beach');
    expect(list).toHaveLength(LANDMARKS.length);
    expect(nearbyFirst(LANDMARKS, null)).toEqual(LANDMARKS);
  });
  it('returns nothing in the middle of the Pacific', () => {
    expect(nearestLandmarks(0, -150)).toEqual([]);
  });
  it('prefers the metropolis over a nearer suburb', () => {
    const cities: CityRow[] = [['Big', '', 'MY', 1.5, 103.7, 1_000_000], ['Tiny', '', 'MY', 1.52, 103.72, 800]];
    expect(nearestCity(1.53, 103.73, cities)?.[0]).toBe('Big');
    expect(nearestCity(50, 10, cities)).toBeNull();
  });
});

describe('search', () => {
  it('finds landmarks by name, city and country, name matches first', () => {
    expect(searchLandmarks('petronas')[0].id).toBe('petronas-twin-towers');
    expect(searchLandmarks('hong kong').length).toBeGreaterThan(3);
    expect(searchLandmarks('')).toEqual([]);
  });
  it('finds cities ignoring accents, biggest first', () => {
    const cities: CityRow[] = [['Đà Nẵng', '', 'VN', 16, 108, 1_000_000], ['Danane', '', 'CI', 7, -8, 50_000]];
    expect(searchCities('da n', cities).map((c) => c[2])).toEqual(['VN']);
    expect(searchCities('d', cities)).toEqual([]);
  });
});

describe('keys and tags', () => {
  it('groups a city under one key whatever the landmark', () => {
    expect(placeKey('sg', 'Singapore', 'Merlion')).toBe(placeKey('SG', 'Singapore', 'Marina Bay Sands'));
    expect(placeKey('VN', '', 'Hạ Long Bay')).toBe('VN:ha-long-bay');
  });
  it('makes a hashtag from a city', () => {
    expect(placeTag('Ko Samui')).toBe('#KoSamui');
    expect(placeTag('Hồ Chí Minh City')).toBe('#HoChiMinhCity');
    expect(placeTag('')).toBe('');
  });
  it('turns a country code into a flag', () => {
    expect(flagEmoji('my')).toBe('🇲🇾');
    expect(flagEmoji('x')).toBe('');
  });
});

describe('buildFeed', () => {
  const pins = [
    pin('a', 1.4584, 103.748, 'Sultan Abu Bakar State Mosque', 'Johor Bahru', 'MY'),
    pin('b', 1.2838, 103.8591, 'Marina Bay Sands', 'Singapore', 'SG'),
    pin('c', 1.2868, 103.8545, 'Merlion', 'Singapore', 'SG'),
    pin('gone', 13.7437, 100.4889, 'Wat Arun', 'Bangkok', 'TH'),
  ];
  const posts = [post('a', '2026-12-16T10:00:00Z'), post('b', '2026-12-18T10:00:00Z', { guest_name: 'Dapo' }), post('c', '2026-12-18T12:00:00Z', { media_type: 'video', duration_ms: 4000 })];
  const feed = buildFeed(pins, posts, { mine: new Set(['c']) });

  it('drops pins without a visible post', () => {
    expect(feed.places.map((p) => p.city)).toEqual(['Singapore', 'Johor Bahru']);
    expect(feed.stats).toMatchObject({ places: 2, countries: 2, media: 3 });
  });
  it('orders photos newest first and the journey oldest first', () => {
    expect(feed.places[0].media.map((m) => m.id)).toEqual(['c', 'b']);
    expect(feed.journey).toEqual(['MY:johor-bahru', 'SG:singapore']);
    expect(feed.stats.km).toBeGreaterThan(15);
    expect(feed.stats.km).toBeLessThan(35);
  });
  it('carries what the globe reads', () => {
    const m = feed.places[0].media[0];
    expect(m).toMatchObject({ kind: 'video', place: 'Merlion', mine: true, durationS: 4 });
    expect(feed.places[0].media[1].credit).toBe('Dapo');
    expect(feed.countries.sort()).toEqual(['MY', 'SG']);
  });
  it('shows a route stop as a sparkle until a photo lands there', () => {
    const route = normalizeRoute([
      { name: 'Singapore', country: 'Singapore', cc: 'sg', lat: 1.2664, lng: 103.8609 },
      { name: 'Hong Kong', country: 'Hong Kong', cc: 'HK', lat: 22.3066, lng: 114.2129 },
      { name: 'Broken', cc: 'HK', lat: 'x', lng: 1 },
    ]);
    expect(route).toHaveLength(2);
    const f = buildFeed(pins, posts, { route });
    const stops = f.places.filter((p) => p.media.length === 0);
    expect(stops.map((s) => s.city)).toEqual(['Hong Kong']);
    expect(stops[0].events).toBe(1);
    expect(f.stats.places).toBe(2);
  });
  it('counts a port as visited by its city name, however far out the ship docks', () => {
    const route = normalizeRoute([{ name: 'Bangkok', country: 'Thailand', cc: 'TH', lat: 13.08, lng: 100.91 }]);
    const f = buildFeed([pin('z', 13.75, 100.5, '', 'Bangkok', 'TH')], [post('z', '2026-12-25T12:00:00Z')], { route });
    expect(f.places).toHaveLength(1);
  });
  it('is empty, not broken, with no pins', () => {
    expect(buildFeed([], [])).toEqual({ places: [], journey: [], countries: [], stats: { places: 0, countries: 0, media: 0, km: 0 } });
  });
});

describe('agoLabel', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  it('reads naturally', () => {
    expect(agoLabel('2026-12-17T11:59:40Z', now)).toBe('just now');
    expect(agoLabel('2026-12-17T11:30:00Z', now)).toBe('30 min ago');
    expect(agoLabel('2026-12-17T07:00:00Z', now)).toBe('5 h ago');
    expect(agoLabel('2026-12-16T07:00:00Z', now)).toBe('yesterday');
    expect(agoLabel('2026-12-10T07:00:00Z', now)).toBe('7 days ago');
  });
});

describe('passportStamps', () => {
  const route = [
    { name: 'Singapore', country: 'Singapore', cc: 'SG', lat: 1.29, lng: 103.85 },
    { name: 'Bangkok', country: 'Thailand', cc: 'TH', lat: 13.75, lng: 100.5 },
    { name: 'Ko Samui', country: 'Thailand', cc: 'TH', lat: 9.51, lng: 100.01 },
    { name: 'Hong Kong', country: 'Hong Kong', cc: 'HK', lat: 22.29, lng: 114.17 },
  ];
  const feed = buildFeed(
    [
      pin('a', 1.2868, 103.8545, 'Merlion', 'Singapore', 'SG'),
      pin('b', 1.4584, 103.748, '', 'Johor Bahru', 'MY'),
      pin('c', 3.1579, 101.7116, 'Petronas Twin Towers', 'Kuala Lumpur', 'MY'),
      pin('d', 3.1579, 101.7116, 'Petronas Twin Towers', 'Kuala Lumpur', 'MY'),
    ],
    [post('a', '2026-12-18T12:00:00Z'), post('b', '2026-12-16T12:00:00Z'), post('c', '2026-12-17T12:00:00Z'), post('d', '2026-12-17T13:00:00Z')],
    { route },
  );
  const stamps = passportStamps(feed);
  it('stamps each country once, in the order the trip reached them', () => {
    expect(stamps.filter((s) => s.stamped).map((s) => s.cc)).toEqual(['MY', 'SG']);
    const my = stamps[0];
    expect(my.places).toBe(2);
    expect(my.photos).toBe(3);
    expect(my.firstSeen).toBe('2026-12-16T12:00:00Z');
    // the newest place in Malaysia is the one a tap opens
    expect(my.openKey).toBe(placeKey('MY', 'Kuala Lumpur', 'Petronas Twin Towers'));
  });
  it('lists the countries still ahead once each, after the stamped ones', () => {
    expect(stamps.filter((s) => !s.stamped).map((s) => s.cc)).toEqual(['TH', 'HK']);
    expect(stamps.at(-1)).toMatchObject({ places: 0, photos: 0, firstSeen: null, openKey: null });
  });
  it('is empty with no pins and no route', () => {
    expect(passportStamps(buildFeed([], []))).toEqual([]);
  });
  it('formats a stamp date and survives a bad one', () => {
    expect(stampDate('2026-12-17T12:00:00Z')).toBe('17 Dec');
    expect(stampDate(null)).toBe('');
    expect(stampDate('nonsense')).toBe('');
  });
});

describe('placeHintLandmarks', () => {
  it('finds the places a Frame is named for', () => {
    expect(placeHintLandmarks('Lad Koh')[0].id).toBe('lad-koh-viewpoint');
    expect(placeHintLandmarks('Luon Cave')[0].id).toBe('luon-cave');
    expect(placeHintLandmarks('NYE Harbour')[0].id).toBe('tsim-sha-tsui-clock-tower');
    expect(placeHintLandmarks('Mong Kok')[0].id).toBe('ladies-market');
    expect(placeHintLandmarks('Cable Car')[0].id).toBe('tian-tan-buddha');
    expect(placeHintLandmarks('Sung Sot')[0].id).toBe('sung-sot-cave');
    expect(placeHintLandmarks('The Climb')[0].id).toBe('ti-top-island');
    expect(placeHintLandmarks('Ha Long Bay')[0].id).toBe('ha-long-bay');
    expect(placeHintLandmarks('Singapore').every((l) => l.city === 'Singapore')).toBe(true);
    expect(placeHintLandmarks('Singapore')).toHaveLength(3);
    expect(placeHintLandmarks('Saigon Nights').every((l) => l.cc === 'VN')).toBe(true);
    expect(placeHintLandmarks('Saigon Nights').length).toBeGreaterThan(0);
  });
  it('guesses nothing for a Frame named for no place', () => {
    expect(placeHintLandmarks('Voyage')).toEqual([]);
    expect(placeHintLandmarks('Neon Harbour')).toEqual([]);
    expect(placeHintLandmarks('')).toEqual([]);
    expect(placeHintLandmarks(null)).toEqual([]);
  });
  it('knows the sights the cruise Frames are named for', () => {
    const first = (name: string) => placeHintLandmarks(name)[0]?.id;
    expect(first('Chaweng')).toBe('chaweng-beach');
    expect(first('Post Office')).toBe('saigon-central-post-office');
    expect(first('Bến Thành')).toBe('ben-thanh-market');
    expect(first('Notre-Dame')).toBe('notre-dame-saigon');
    expect(first('Peak Tram')).toBe('victoria-peak');
    expect(first('Ang Thong')).toBe('ang-thong');
    // a sight's own Frame gives that sight alone, not every spot in its city
    expect(placeHintLandmarks('Chaweng')).toHaveLength(1);
    // a Frame that could be anywhere stays silent
    for (const name of ['Santa Sands', 'Tiki Bar', 'Splash', 'Snow Globe', 'State']) expect(placeHintLandmarks(name), name).toEqual([]);
  });
});

describe('photoSpot', () => {
  const feed = buildFeed(
    [pin('a', 10.78, 106.7, 'Saigon Central Post Office', 'Ho Chi Minh City', 'VN'), pin('b', 10.77, 106.69, 'Ben Thanh Market', 'Ho Chi Minh City', 'VN'), pin('c', 9.53, 100.06, 'Chaweng Beach', 'Ko Samui', 'TH')],
    [post('a', '2026-12-20T00:00:00Z'), post('b', '2026-12-21T00:00:00Z'), post('c', '2026-12-24T00:00:00Z')],
  );
  it('finds the photo, whatever place the link names', () => {
    expect(photoSpot(feed, 'a', null)).toEqual({ key: 'VN:ho-chi-minh-city', index: 1 });
    expect(photoSpot(feed, 'a', 'TH:ko-samui')).toEqual({ key: 'VN:ho-chi-minh-city', index: 1 });
  });
  it('falls back to the place, then to nothing', () => {
    expect(photoSpot(feed, 'gone', 'TH:ko-samui')).toEqual({ key: 'TH:ko-samui', index: 0 });
    expect(photoSpot(feed, 'gone', 'SG:singapore')).toBeNull();
    expect(photoSpot(feed, null, null)).toBeNull();
  });
});
