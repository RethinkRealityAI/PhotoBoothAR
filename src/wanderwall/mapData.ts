/**
 * Wanderwall's data access: the event, its pinned posts, live updates, and
 * the one write (pin a post to a place). Pure logic lives in ./geo.
 */
import { supabase } from '../lib/supabase';
import { getSavedPhotos, getSessionId } from '../lib/session';
import { isValidPlace, normalizeRoute, type MapPin, type MapPost, type PickedPlace, type RouteStop } from './geo';
import { readMapBooth, readMapWall } from '../lib/photoDestination';
import { LANDMARKS } from './landmarkData';
import { readSticker, stickerFor, type PaintedSticker } from './tripMap';
import { readFindAnswer, readFound, type FindStatus, type FoundPlace } from './placeFinder';

/** The map opens on this event when the URL names none. */
export const DEFAULT_MAP_EVENT = 'wanderwall';

export interface MapEvent {
  slug: string;
  name: string;
  tagline: string;
  enabled: boolean;
  /** Slug of the map this event's photos land on, when it is another event's (config.map.wall). */
  wall: string | null;
  /** Slug of the event whose booth this map opens by default (config.map.booth). */
  booth: string | null;
  live: boolean;
  route: RouteStop[];
  accents: string[];
}

export type MapEventLoad = { event: MapEvent; error: null } | { event: null; error: 'missing' | 'unreachable' };

export async function fetchMapEvent(slug: string): Promise<MapEventLoad> {
  const { data, error } = await supabase.from('events').select('slug, name, status, config').eq('slug', slug).maybeSingle();
  if (error) {
    console.error('[wanderwall] fetchMapEvent', error);
    return { event: null, error: 'unreachable' };
  }
  if (!data) return { event: null, error: 'missing' };
  const cfg = (data.config ?? {}) as Record<string, unknown>;
  const map = (cfg.map ?? {}) as Record<string, unknown>;
  const copy = (cfg.copy ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : '');
  return {
    event: {
      slug: data.slug as string,
      name: str(map.title) || str(copy.eventName) || str(data.name) || 'Wanderwall',
      tagline: str(map.tagline),
      enabled: map.enabled === true,
      wall: readMapWall(map, data.slug as string),
      booth: readMapBooth(map, data.slug as string),
      live: data.status === 'live',
      route: normalizeRoute(map.route),
      accents: Array.isArray(cfg.accentHexes) ? (cfg.accentHexes as unknown[]).filter((h): h is string => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h)) : [],
    },
    error: null,
  };
}

export interface MapRows {
  pins: MapPin[];
  posts: MapPost[];
  failed: boolean;
}

const POST_COLS = 'id, created_at, image_url, media_type, duration_ms, message, guest_name, width, height, tags, ai_tags';

/** Every pin on this map (its own event's and every linked event's) with its post. Posts RLS decides what a visitor may see. */
export async function fetchMapRows(slug: string): Promise<MapRows> {
  const { data: pins, error } = await supabase
    .from('map_pins')
    .select('post_id, event_id, map_id, lat, lng, place, city, country, cc, created_at')
    .eq('map_id', slug)
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) {
    console.error('[wanderwall] pins', error);
    return { pins: [], posts: [], failed: true };
  }
  const ids = (pins ?? []).map((p) => p.post_id as string);
  const posts: MapPost[] = [];
  // an `in` list rides the URL: 150 uuids a request stays well under its limit
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error: postErr } = await supabase
      .from('posts')
      .select(POST_COLS)
      .in('id', ids.slice(i, i + 150))
      .eq('approved', true)
      .eq('hidden', false);
    if (postErr) {
      console.error('[wanderwall] posts', postErr);
      return { pins: [], posts: [], failed: true };
    }
    posts.push(...((data ?? []) as MapPost[]));
  }
  return { pins: (pins ?? []) as MapPin[], posts, failed: false };
}

/** Calls back when a pin lands or moves on this event. Returns the unsubscribe. */
export function subscribeMapPins(slug: string, onChange: (pin: MapPin) => void): () => void {
  const channel = supabase
    .channel(`wanderwall:${slug}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'map_pins', filter: `map_id=eq.${slug}` },
      (payload) => {
        const row = payload.new as Partial<MapPin> | null;
        if (row && typeof row.post_id === 'string') onChange(row as MapPin);
      },
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** A shot this device took at the event: it holds the proof needed to pin it. */
export interface MyShot {
  id: string;
  imageUrl: string;
  isVideo: boolean;
  token: string;
  createdAt: number;
}

/** This device's shots at the map's own event and at every event it came to the map from, newest first. */
export function myShots(slug: string): MyShot[] {
  const seen = new Set<string>();
  return [slug, ...knownSources(slug)]
    .flatMap((s) => getSavedPhotos(s))
    .filter((p) => typeof p.deleteToken === 'string' && p.deleteToken !== '' && !seen.has(p.id) && seen.add(p.id))
    .map((p) => ({ id: p.id, imageUrl: p.image_url, isVideo: p.media_type === 'video', token: p.deleteToken as string, createdAt: p.createdAt }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/* ── Shared maps: the events this device has come to a map from ─────────
   A linked event (config.map.wall) sends its guests to another event's map
   with `?from=<its slug>`. The map remembers that on the device, so it can
   find the photos taken there (to pin them) and lead back to THAT booth. */
const SOURCE_SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const sourcesKey = (map: string) => `pbar.wanderwall.sources.${map}`;

/** A `?from=` value worth trusting as an event slug, or null. */
export function sourceSlug(raw: string | null, map: string): string | null {
  return raw !== null && SOURCE_SLUG.test(raw) && raw !== map ? raw : null;
}

/** Most recent first, at most 8. Unreadable storage = none. */
export function knownSources(map: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(sourcesKey(map)) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string' && SOURCE_SLUG.test(s) && s !== map).slice(0, 8) : [];
  } catch {
    return [];
  }
}

/** The event this VISIT came from (this tab only), or null. The booth link
 *  follows it; a fresh visit to the map leads to the map's own booth again,
 *  so one trip through a linked event does not re-point the map for good. */
export function visitSource(map: string): string | null {
  try {
    return sourceSlug(sessionStorage.getItem(`pbar.wanderwall.from.${map}`), map);
  } catch {
    return null;
  }
}

/** Best effort: a failed write only means the map forgets where the guest came from. */
export function rememberSource(map: string, source: string): void {
  try {
    sessionStorage.setItem(`pbar.wanderwall.from.${map}`, source);
  } catch {
    /* non-fatal */
  }
  try {
    localStorage.setItem(sourcesKey(map), JSON.stringify([source, ...knownSources(map).filter((s) => s !== source)].slice(0, 8)));
  } catch {
    /* non-fatal */
  }
}

export type PinResult = { ok: true; pin: MapPin } | { ok: false; error: 'not_yours' | 'map_off' | 'bad_place' | 'network' };

/** What a guest reads when a pin did not go through. */
export const PIN_PROBLEM: Readonly<Record<Extract<PinResult, { ok: false }>['error'], string>> = {
  not_yours: 'This photo was taken on another device, so it can only be pinned from there.',
  map_off: 'The map is switched off for this event.',
  bad_place: 'That place could not be read. Pick another one.',
  network: 'That did not go through. Check your connection and try again.',
};

/** Pin (or move) one of this device's posts. The server checks the token. */
export async function pinPost(shot: Pick<MyShot, 'id' | 'token'>, place: PickedPlace): Promise<PinResult> {
  if (!isValidPlace(place)) return { ok: false, error: 'bad_place' };
  const { data, error } = await supabase.rpc('pin_post_to_map', {
    p_post_id: shot.id,
    p_token: shot.token,
    p_lat: place.lat,
    p_lng: place.lng,
    p_place: place.place,
    p_city: place.city,
    p_country: place.country,
    p_cc: place.cc,
  });
  if (error || !data) {
    const msg = error?.message ?? '';
    console.error('[wanderwall] pinPost', error);
    return { ok: false, error: msg.includes('not_yours') ? 'not_yours' : msg.includes('map_off') ? 'map_off' : msg.includes('bad_place') ? 'bad_place' : 'network' };
  }
  if (place.place !== '') void drawAddedPlace(shot, place);
  void wantSticker(place);
  return { ok: true, pin: data as MapPin };
}

/* ── Places guests add ("Can't find it? Add it") ─────────────────────── */
// Column grants: `select *` is refused on this table.
const ADDED_COLS = 'id, name, city, country, cc, lat, lng, approx, emoji, blurb, picture_url, model_url, model_state';

/** Asks the AI where a place is. `near` = where the guest is by their last pick, never a phone's position. */
export async function findPlace(eventSlug: string, query: string, near: PickedPlace | null): Promise<{ status: FindStatus; places: FoundPlace[] }> {
  const { data, error } = await supabase.functions.invoke('find-place', {
    body: {
      op: 'find', eventSlug, query, sessionId: getSessionId(eventSlug),
      near: near ? { city: near.city, country: near.country, cc: near.cc } : undefined,
    },
  });
  if (error) {
    console.error('[wanderwall] findPlace', error);
    const status = (error as { context?: { status?: number } }).context?.status;
    return { status: status === 429 ? 'busy' : 'failed', places: [] };
  }
  return readFindAnswer(data);
}

/** Every place guests have added, newest first. A failed read = none (our own list still works). */
export async function fetchAddedPlaces(): Promise<(FoundPlace & { building: boolean })[]> {
  const { data, error } = await supabase.from('map_places').select(ADDED_COLS).order('created_at', { ascending: false }).limit(500);
  if (error) {
    console.error('[wanderwall] map_places', error);
    return [];
  }
  return ((data ?? []) as Record<string, unknown>[]).flatMap((row) => {
    const f = readFound(row);
    return f ? [{ ...f, building: row.model_state === 'building' }] : [];
  });
}

/** Moves a 3D build along (the server collects the finished model). */
export async function nudgeModel(placeId: string): Promise<void> {
  await supabase.functions.invoke('find-place', { body: { op: 'art', placeId } });
}

/** After a pin: has an added place's landmark drawn, once. The pin stands whatever happens here. */
async function drawAddedPlace(shot: Pick<MyShot, 'id' | 'token'>, place: PickedPlace): Promise<void> {
  if (LANDMARKS.some((l) => l.name === place.place && l.city === place.city)) return;
  try {
    const { data } = await supabase
      .from('map_places').select('id').eq('name', place.place).eq('city', place.city).eq('cc', place.cc).maybeSingle();
    if (!data) return;
    const { error } = await supabase.functions.invoke('find-place', { body: { op: 'art', placeId: data.id, postId: shot.id, token: shot.token } });
    if (error) console.warn('[wanderwall] landmark drawing', error);
  } catch (e) {
    console.warn('[wanderwall] landmark drawing', e);
  }
}

/* ── Painted city stickers (table map_stickers, painted by find-place) ─── */
/** Every sticker that is ready. A failed read = none (the eight in the site still show). */
export async function fetchStickers(): Promise<PaintedSticker[]> {
  // column grants: `select *` is refused on this table
  const { data, error } = await supabase.from('map_stickers').select('key, lat, lng, km, picture_url').eq('art_state', 'ready').limit(1000);
  if (error) {
    console.error('[wanderwall] map_stickers', error);
    return [];
  }
  return ((data ?? []) as Record<string, unknown>[]).flatMap((row) => readSticker(row) ?? []);
}

/** After a pin in a city with no sticker in the site: the server checks its own
 *  list and paints what is missing. Once a city a visit; a cron job is the net. */
const asked = new Set<string>();
async function wantSticker(place: PickedPlace): Promise<void> {
  const city = `${place.cc}:${place.city}`;
  if (place.city === '' || stickerFor(place) !== null || asked.has(city)) return;
  asked.add(city);
  const { error } = await supabase.functions.invoke('find-place', { body: { op: 'stickers' } });
  if (error) console.warn('[wanderwall] sticker', error);
}

/** The GeoNames city list (742 KB, fetched once, only when the picker needs it). */
let citiesPromise: Promise<import('./geo').CityRow[]> | null = null;
export function loadCities(): Promise<import('./geo').CityRow[]> {
  citiesPromise ??= fetch('/wanderwall/places.json')
    .then((r) => {
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error('places.json unavailable');
      return r.json() as Promise<import('./geo').CityRow[]>;
    })
    .catch((e) => {
      citiesPromise = null;
      throw e;
    });
  return citiesPromise;
}
