/**
 * Wanderwall, the live global photo map: the pure half.
 *
 * Turns an event's pinned posts (`map_pins`, migration 063, joined to `posts`)
 * into the feed the globe draws (./globe/globe.js `setFeed`), and holds the
 * place maths: distance, the landmarks nearest a phone, city search.
 *
 * No React, no Supabase, no three.js: tested in geo.test.ts.
 */
import { LANDMARKS, type Landmark } from './landmarkData';

export interface MapPin {
  post_id: string;
  /** The event the photo was taken at. */
  event_id: string;
  /** The event whose map shows the pin (migration 065; absent on rows read before it). */
  map_id?: string;
  lat: number;
  lng: number;
  /** The landmark or venue the guest picked; '' for a city-only pin. */
  place: string;
  city: string;
  country: string;
  /** ISO 3166-1 alpha-2, upper case. */
  cc: string;
  created_at: string;
}

/** The post fields the map needs (a subset of types.ts `Post`). */
export interface MapPost {
  id: string;
  created_at: string;
  image_url: string;
  media_type: 'image' | 'video';
  duration_ms: number | null;
  message: string | null;
  guest_name: string | null;
  width: number | null;
  height: number | null;
  tags?: string[] | null;
  /** Photo AI's search words (migration 068). */
  ai_tags?: string[] | null;
}

/** What a guest picks in "Where was this?". */
export interface PickedPlace {
  lat: number;
  lng: number;
  place: string;
  city: string;
  country: string;
  cc: string;
}

/** One photo or clip on the globe (globe.js reads kind, url, poster, place, mine). */
export interface FeedMedia {
  id: string;
  kind: 'image' | 'video';
  title: string;
  description: string;
  url: string;
  poster: string | null;
  width: number | null;
  height: number | null;
  durationS: number | null;
  seenAt: string;
  place: string;
  credit: string;
  tags: string[];
  /** Photo AI's words for what is in the picture: for search only, never shown as the guest's own. */
  things?: string[];
  mine: boolean;
}

export interface FeedPlace {
  key: string;
  city: string;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
  /** Newest first. */
  media: FeedMedia[];
  /** > 0 draws a sparkle with no pin: a stop on the route nobody has shot yet. */
  events: number;
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface MapFeed {
  /** Places with photos first (newest photo first), then empty route stops. */
  places: FeedPlace[];
  /** Keys of places with photos, in the order they were first visited. */
  journey: string[];
  /** Every country code with a photo. */
  countries: string[];
  stats: { places: number; countries: number; media: number; km: number };
}

/** A stop on a planned route (a cruise's ports), shown before any photo lands. */
export interface RouteStop {
  name: string;
  country: string;
  cc: string;
  lat: number;
  lng: number;
}

const D2R = Math.PI / 180;

/** Great-circle distance in kilometres. */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = (bLat - aLat) * D2R;
  const dLng = (bLng - aLng) * D2R;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * D2R) * Math.cos(bLat * D2R) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Lower case, no accents, single spaces: how names are compared. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // đ has no decomposition (Đà Nẵng)
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** One pin per city on the globe: photos at different landmarks of a city share it. */
export function placeKey(cc: string, city: string, place: string): string {
  return `${cc.toUpperCase()}:${fold(city || place).replace(/ /g, '-') || 'somewhere'}`;
}

/** "#KoSamui" from "Ko Samui": the tag a place's photos are grouped under. */
export function placeTag(city: string): string {
  const words = fold(city).split(' ').filter(Boolean);
  return words.length ? `#${words.map((w) => w[0].toUpperCase() + w.slice(1)).join('')}` : '';
}

export function isValidPlace(p: PickedPlace | null | undefined): p is PickedPlace {
  return (
    !!p &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180 &&
    /^[A-Z]{2}$/.test(p.cc) &&
    (p.city.trim() !== '' || p.place.trim() !== '')
  );
}

export function landmarkPlace(l: Landmark): PickedPlace {
  return { lat: l.lat, lng: l.lng, place: l.name, city: l.city, country: l.country, cc: l.cc };
}

/** The landmarks nearest a position, nearest first, each with its distance. */
export function nearestLandmarks(
  lat: number,
  lng: number,
  limit = 6,
  withinKm = 150,
  list: readonly Landmark[] = LANDMARKS,
): { landmark: Landmark; km: number }[] {
  return list
    .map((landmark) => ({ landmark, km: distanceKm(lat, lng, landmark.lat, landmark.lng) }))
    .filter((x) => x.km <= withinKm)
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}

/** The landmark list for someone at `at`: nearest first. No position = as listed. */
export function nearbyFirst(list: readonly Landmark[], at: { lat: number; lng: number } | null): readonly Landmark[] {
  if (at === null) return list;
  return [...list].sort((a, b) => distanceKm(at.lat, at.lng, a.lat, a.lng) - distanceKm(at.lat, at.lng, b.lat, b.lng));
}

/** A row of the GeoNames city list: [name, region, cc, lat, lng, population]. */
export type CityRow = [string, string, string, number, number, number];

/** The nearest city to a position (big cities win ties within a few km). */
export function nearestCity(lat: number, lng: number, cities: readonly CityRow[]): CityRow | null {
  let best: CityRow | null = null;
  let bestScore = Infinity;
  for (const c of cities) {
    // cheap reject: more than ~1 degree away in either axis
    if (Math.abs(c[3] - lat) > 1 || Math.abs(c[4] - lng) > 1.5) continue;
    const km = distanceKm(lat, lng, c[3], c[4]);
    // a metropolis 12 km away beats a suburb 4 km away
    const score = km - Math.min(10, Math.log10(Math.max(c[5], 1)) * 1.6);
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/** Landmarks whose name, city or country matches a typed query. */
export function searchLandmarks(query: string, limit = 12, list: readonly Landmark[] = LANDMARKS): Landmark[] {
  const q = fold(query);
  if (!q) return [];
  const scored: { l: Landmark; s: number }[] = [];
  for (const l of list) {
    const name = fold(l.name);
    const city = fold(l.city);
    const s = name.startsWith(q) ? 0 : city.startsWith(q) ? 1 : name.includes(q) ? 2 : city.includes(q) ? 3 : fold(`${l.region} ${l.country}`).includes(q) ? 4 : -1;
    if (s >= 0) scored.push({ l, s });
  }
  return scored.sort((a, b) => a.s - b.s).slice(0, limit).map((x) => x.l);
}

/** Names a Frame may use for a place the landmark list knows by another
 *  (both folded: no accents, lower case). Whole words only. */
export const HINT_ALIASES: Readonly<Record<string, string>> = {
  saigon: 'ho chi minh city', 'ha long bay': 'ha long', 'koh samui': 'ko samui',
};

/** Frames named for a sight in their own words ("Post Office", "Peak Tram"):
 *  the landmark they stand for, by id. Matched as whole words of the name. */
const HINT_LANDMARKS: Readonly<Record<string, string>> = {
  chaweng: 'chaweng-beach',
  'lad koh': 'lad-koh-viewpoint',
  'ang thong': 'ang-thong',
  'na muang': 'na-muang-waterfall',
  'post office': 'saigon-central-post-office',
  'ben thanh': 'ben-thanh-market',
  'fruit stall': 'ben-thanh-market',
  'silk stall': 'ben-thanh-market',
  'palace lawn': 'independence-palace',
  'state room': 'independence-palace',
  'notre dame': 'notre-dame-saigon',
  'ba na hills': 'golden-bridge',
  'gold bridge': 'golden-bridge',
  'surprise cave': 'sung-sot-cave',
  'sung sot': 'sung-sot-cave',
  explorer: 'sung-sot-cave',
  'luon cave': 'luon-cave',
  monkeys: 'luon-cave',
  'paddle out': 'luon-cave',
  'ti top': 'ti-top-island',
  'the climb': 'ti-top-island',
  'imperial hue': 'hue-imperial-city',
  'peak tram': 'victoria-peak',
  'harbour ferry': 'tsim-sha-tsui-clock-tower',
  'temple street': 'temple-street-night-market',
  'nye harbour': 'tsim-sha-tsui-clock-tower',
  'junk boat': 'tsim-sha-tsui-clock-tower',
  'mong kok': 'ladies-market',
  'cable car': 'tian-tan-buddha',
  'marina bay': 'marina-bay-sands',
  'jewel falls': 'jewel-rain-vortex',
  supertrees: 'supertree-grove',
};

/**
 * Landmarks a Frame's NAME points at ("Hong Kong", "Saigon Nights"): those
 * whose city or own name appears in it as whole words. A Frame named for
 * nothing on the map ("Voyage") gives none, so the picker shows no guess.
 */
export function placeHintLandmarks(hint: string | null | undefined, limit = 3, list: readonly Landmark[] = LANDMARKS): Landmark[] {
  let h = ` ${fold(hint ?? '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
  if (h.trim().length < 4) return [];
  for (const [from, to] of Object.entries(HINT_ALIASES)) h = h.replace(` ${from} `, ` ${to} `);
  const words = (s: string) => ` ${fold(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const known = Object.entries(HINT_LANDMARKS).filter(([name]) => h.includes(` ${name} `)).map(([, id]) => id);
  const byName = [
    ...list.filter((l) => known.includes(l.id)),
    ...list.filter((l) => !known.includes(l.id) && words(l.name).trim().length >= 4 && h.includes(words(l.name))),
  ];
  // a named sight is an answer: its neighbours by city would only be noise
  if (known.length > 0) return byName.slice(0, limit);
  const byCity = list.filter((l) => !byName.includes(l) && words(l.city).trim().length >= 4 && h.includes(words(l.city)));
  return [...byName, ...byCity].slice(0, limit);
}

/** Cities matching a typed query, biggest first among equal matches. */
export function searchCities(query: string, cities: readonly CityRow[], limit = 8): CityRow[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const starts: CityRow[] = [];
  const has: CityRow[] = [];
  for (const c of cities) {
    const n = fold(c[0]);
    if (n.startsWith(q)) starts.push(c);
    else if (q.length >= 3 && n.includes(q)) has.push(c);
  }
  const byPop = (a: CityRow, b: CityRow) => b[5] - a[5];
  return [...starts.sort(byPop), ...has.sort(byPop)].slice(0, limit);
}

/**
 * Pins + their posts → the globe's feed. A pin whose post is missing (hidden,
 * awaiting approval, deleted) is dropped: the map never shows a pin it cannot
 * show a photo for.
 */
export function buildFeed(
  pins: readonly MapPin[],
  posts: readonly MapPost[],
  opts: { mine?: ReadonlySet<string>; route?: readonly RouteStop[] } = {},
): MapFeed {
  const byId = new Map(posts.map((p) => [p.id, p]));
  const places = new Map<string, FeedPlace & { n: number; sumLat: number; sumLng: number }>();
  for (const pin of pins) {
    const post = byId.get(pin.post_id);
    if (!post || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) continue;
    const key = placeKey(pin.cc, pin.city, pin.place);
    let place = places.get(key);
    if (!place) {
      place = {
        key,
        city: pin.city || pin.place,
        country: pin.country,
        countryCode: pin.cc,
        lat: pin.lat,
        lng: pin.lng,
        media: [],
        events: 0,
        firstSeen: null,
        lastSeen: null,
        n: 0,
        sumLat: 0,
        sumLng: 0,
      };
      places.set(key, place);
    }
    place.n += 1;
    place.sumLat += pin.lat;
    place.sumLng += pin.lng;
    const seenAt = post.created_at;
    if (!place.firstSeen || seenAt < place.firstSeen) place.firstSeen = seenAt;
    if (!place.lastSeen || seenAt > place.lastSeen) place.lastSeen = seenAt;
    place.media.push({
      id: post.id,
      kind: post.media_type === 'video' ? 'video' : 'image',
      title: pin.place || pin.city,
      description: post.message ?? '',
      url: post.image_url,
      poster: null,
      width: post.width,
      height: post.height,
      durationS: post.duration_ms !== null && post.duration_ms !== undefined ? post.duration_ms / 1000 : null,
      seenAt,
      place: pin.place,
      credit: post.guest_name ?? '',
      tags: post.tags ?? [],
      things: post.ai_tags ?? [],
      mine: opts.mine?.has(post.id) ?? false,
    });
  }

  const withMedia = [...places.values()].map(({ n, sumLat, sumLng, ...p }) => ({
    ...p,
    // the pin stands at the middle of the city's photos
    lat: sumLat / n,
    lng: sumLng / n,
    media: p.media.sort((a, b) => (a.seenAt < b.seenAt ? 1 : a.seenAt > b.seenAt ? -1 : 0)),
  }));
  withMedia.sort((a, b) => ((a.lastSeen ?? '') < (b.lastSeen ?? '') ? 1 : -1));

  const journey = [...withMedia]
    .sort((a, b) => ((a.firstSeen ?? '') > (b.firstSeen ?? '') ? 1 : -1))
    .map((p) => p.key);

  let km = 0;
  const at = new Map(withMedia.map((p) => [p.key, p]));
  for (let i = 1; i < journey.length; i++) {
    const a = at.get(journey[i - 1])!;
    const b = at.get(journey[i])!;
    km += distanceKm(a.lat, a.lng, b.lat, b.lng);
  }

  // route stops nobody has photographed yet: a sparkle, no pin
  const stops: FeedPlace[] = [];
  for (const s of opts.route ?? []) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
    // a port can be far from its city (Bangkok's is 100 km away): the name counts too
    const near = withMedia.some((p) => distanceKm(p.lat, p.lng, s.lat, s.lng) < 60 || (p.countryCode === s.cc && fold(p.city) === fold(s.name)));
    if (near) continue;
    stops.push({
      key: `stop:${placeKey(s.cc, s.name, '')}`,
      city: s.name,
      country: s.country,
      countryCode: s.cc,
      lat: s.lat,
      lng: s.lng,
      media: [],
      events: 1,
      firstSeen: null,
      lastSeen: null,
    });
  }

  const countries = [...new Set(withMedia.map((p) => p.countryCode))];
  return {
    places: [...withMedia, ...stops],
    journey,
    countries,
    stats: {
      places: withMedia.length,
      countries: countries.length,
      media: withMedia.reduce((n, p) => n + p.media.length, 0),
      km: Math.round(km),
    },
  };
}

/** Where a linked photo sits: its place and its position there. Falls back to
 *  the place in the link; null when neither has photos on the map. */
export function photoSpot(feed: MapFeed, photoId: string | null, placeKeyHint: string | null): { key: string; index: number } | null {
  if (photoId !== null) {
    for (const p of feed.places) {
      const index = p.media.findIndex((m) => m.id === photoId);
      if (index >= 0) return { key: p.key, index };
    }
  }
  const p = placeKeyHint !== null ? feed.places.find((x) => x.key === placeKeyHint && x.media.length > 0) : undefined;
  return p ? { key: p.key, index: 0 } : null;
}

/** `events.config.map.route`, cleaned. Anything malformed is dropped. */
export function normalizeRoute(raw: unknown): RouteStop[] {
  if (!Array.isArray(raw)) return [];
  const out: RouteStop[] = [];
  for (const r of raw.slice(0, 40)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const lat = typeof o.lat === 'number' ? o.lat : NaN;
    const lng = typeof o.lng === 'number' ? o.lng : NaN;
    const cc = typeof o.cc === 'string' ? o.cc.toUpperCase() : '';
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 80) : '';
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !/^[A-Z]{2}$/.test(cc)) continue;
    out.push({ name, country: typeof o.country === 'string' ? o.country.trim().slice(0, 80) : '', cc, lat, lng });
  }
  return out;
}

/** "3 min ago", "2 days ago": how long since a photo landed. */
export function agoLabel(iso: string, now: number = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Country code → flag emoji. */
export function flagEmoji(cc: string): string {
  if (!/^[A-Za-z]{2}$/.test(cc)) return '';
  return String.fromCodePoint(...cc.toUpperCase().split('').map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** One passport stamp: a country on the map, or one still ahead on the route. */
export interface PassportStamp {
  cc: string;
  country: string;
  /** Places with photos in this country (0 while it is still ahead). */
  places: number;
  photos: number;
  /** The first photo taken there (ISO), null while it is still ahead. */
  firstSeen: string | null;
  /** The place to open when the stamp is tapped: the newest one with photos. */
  openKey: string | null;
  stamped: boolean;
}

/**
 * The trip as passport stamps: every country with a photo (in the order the
 * trip reached them), then the route's countries nobody has photographed yet.
 */
export function passportStamps(feed: MapFeed): PassportStamp[] {
  const got = new Map<string, PassportStamp>();
  const ahead = new Map<string, PassportStamp>();
  for (const p of feed.places) {
    if (!p.countryCode) continue;
    if (p.media.length === 0) {
      if (!ahead.has(p.countryCode)) {
        ahead.set(p.countryCode, { cc: p.countryCode, country: p.country, places: 0, photos: 0, firstSeen: null, openKey: null, stamped: false });
      }
      continue;
    }
    const s = got.get(p.countryCode);
    if (!s) {
      // feed.places lists the newest place first, so the first one seen is the one to open
      got.set(p.countryCode, { cc: p.countryCode, country: p.country, places: 1, photos: p.media.length, firstSeen: p.firstSeen, openKey: p.key, stamped: true });
    } else {
      s.places += 1;
      s.photos += p.media.length;
      if (p.firstSeen && (!s.firstSeen || p.firstSeen < s.firstSeen)) s.firstSeen = p.firstSeen;
    }
  }
  const stamped = [...got.values()].sort((a, b) => ((a.firstSeen ?? '') > (b.firstSeen ?? '') ? 1 : -1));
  return [...stamped, ...[...ahead.values()].filter((s) => !got.has(s.cc))];
}

/** "17 Dec" for a stamp's date, on the viewer's own calendar; '' when the date is missing or malformed. */
export function stampDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]}`;
}
