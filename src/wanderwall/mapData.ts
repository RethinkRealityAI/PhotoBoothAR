/**
 * Wanderwall's data access: the event, its pinned posts, live updates, and
 * the one write (pin a post to a place). Pure logic lives in ./geo.
 */
import { supabase } from '../lib/supabase';
import { getSavedPhotos } from '../lib/session';
import { isValidPlace, normalizeRoute, type MapPin, type MapPost, type PickedPlace, type RouteStop } from './geo';

/** The map opens on this event when the URL names none. */
export const DEFAULT_MAP_EVENT = 'wanderwall';

export interface MapEvent {
  slug: string;
  name: string;
  tagline: string;
  enabled: boolean;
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

const POST_COLS = 'id, created_at, image_url, media_type, duration_ms, message, guest_name, width, height, tags';

/** Every pin of the event with its post. Posts RLS decides what a visitor may see. */
export async function fetchMapRows(slug: string): Promise<MapRows> {
  const { data: pins, error } = await supabase
    .from('map_pins')
    .select('post_id, event_id, lat, lng, place, city, country, cc, created_at')
    .eq('event_id', slug)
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
      { event: '*', schema: 'public', table: 'map_pins', filter: `event_id=eq.${slug}` },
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

export function myShots(slug: string): MyShot[] {
  return getSavedPhotos(slug)
    .filter((p) => typeof p.deleteToken === 'string' && p.deleteToken !== '')
    .map((p) => ({ id: p.id, imageUrl: p.image_url, isVideo: p.media_type === 'video', token: p.deleteToken as string, createdAt: p.createdAt }));
}

export type PinResult = { ok: true; pin: MapPin } | { ok: false; error: 'not_yours' | 'map_off' | 'bad_place' | 'network' };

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
  return { ok: true, pin: data as MapPin };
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
