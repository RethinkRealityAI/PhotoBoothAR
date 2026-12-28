/**
 * find-place: which cities still need a painted sticker, and what the picture
 * model is told. Pure (tested from src/lib/mapStickers.test.ts).
 *
 * The work list is worked out from the maps themselves (cities somebody pinned
 * a photo in, plus planned stops), never from what a caller sends, and a name
 * reaches the picture model only after our own city list, or a place the
 * finder already checked, knows it.
 */
import { TOWN_KM, distanceKm, fold, townKey, type CityRow } from './place.ts';

export type StickerSource = 'bundled' | 'world' | 'trip';

/** A `map_stickers` row, as far as the painter needs it. */
export interface StickerRow {
  key: string;
  city: string;
  country: string;
  cc: string;
  lat: number;
  lng: number;
  /** Places this near wear this sticker when nothing carries their own name. */
  km: number;
  subject: string;
  source: StickerSource;
  art_state: 'queued' | 'painting' | 'ready' | 'failed';
  art_at: string | null;
  attempts: number;
}

export interface MapStop { city: string; cc: string; lat: number; lng: number; /** a planned stop, named by the host */ planned: boolean }

export type NewSticker = Pick<StickerRow, 'key' | 'city' | 'country' | 'cc' | 'lat' | 'lng'>;

/** A photographed place this near an existing sticker is a suburb of it. */
export const SUBURB_KM = 15;
/** A planned stop whose name the list does not know takes its biggest neighbour this near. */
export const PORT_KM = 30;
export const MAX_TRIES = 3;
/** A painting nobody finished (the function was stopped) may be taken again. */
const STALE_MS = 5 * 60_000;
/** Between two tries of the same city. */
const RETRY_MS = 10 * 60_000;

export function stickerKey(cc: string, city: string): string {
  return `${cc.toUpperCase()}:${townKey(city)}`.slice(0, 120);
}

function countryName(cc: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) ?? cc;
  } catch {
    return cc;
  }
}

/** The cities on the maps that have no sticker, painted or on its way. `checked` = keys of towns the finder has checked. */
export function missingStickers(
  stops: readonly MapStop[], rows: readonly Pick<StickerRow, 'key' | 'lat' | 'lng' | 'km'>[], cities: readonly CityRow[], checked: ReadonlySet<string>,
): NewSticker[] {
  const known = [...rows];
  const made: NewSticker[] = [];
  for (const s of stops) {
    const cc = s.cc.toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc) || !Number.isFinite(s.lat) || !Number.isFinite(s.lng) || fold(s.city) === '') continue;
    const has = (key: string) => known.some((r) => r.key === key);
    const own = stickerKey(cc, s.city);
    if (has(own)) continue;
    if (known.some((r) => distanceKm(s.lat, s.lng, r.lat, r.lng) <= (s.planned ? r.km : Math.min(r.km, SUBURB_KM)))) continue;

    const near = cities
      .filter((t) => t[2] === cc)
      .map((t) => ({ t, km: distanceKm(s.lat, s.lng, t[3], t[4]) }))
      .filter((x) => x.km <= TOWN_KM);
    const town = near.filter((x) => townKey(x.t[0]) === townKey(s.city)).sort((a, b) => a.km - b.km)[0]?.t
      ?? (s.planned ? near.filter((x) => x.km <= PORT_KM).sort((a, b) => b.t[5] - a.t[5])[0]?.t : undefined);
    if (town === undefined && !checked.has(own)) continue;
    const row: NewSticker = town !== undefined
      ? { key: stickerKey(cc, town[0]), city: town[0], country: countryName(cc), cc, lat: town[3], lng: town[4] }
      : { key: own, city: s.city, country: countryName(cc), cc, lat: s.lat, lng: s.lng };
    if (has(row.key)) continue;
    made.push(row);
    known.push({ ...row, km: 35 });
  }
  return made;
}

/** What to paint now: cities on a map before the ones painted ahead, oldest work first. */
export function nextToPaint<T extends Pick<StickerRow, 'source' | 'art_state' | 'art_at' | 'attempts'>>(
  rows: readonly T[], limit: number, opts: { now: number; tripLeftToday: number },
): T[] {
  const age = (r: T) => (r.art_at === null ? Infinity : opts.now - Date.parse(r.art_at));
  const due = rows.filter((r) => r.source !== 'bundled' && r.attempts < MAX_TRIES && (
    r.art_state === 'queued'
    || (r.art_state === 'painting' && age(r) > STALE_MS)
    || (r.art_state === 'failed' && age(r) > RETRY_MS)
  ));
  const trip = due.filter((r) => r.source === 'trip').slice(0, Math.max(0, opts.tripLeftToday));
  return [...trip, ...due.filter((r) => r.source === 'world')].slice(0, limit);
}

export function stickerPrompt(p: Pick<StickerRow, 'city' | 'country' | 'subject'>): string {
  const where = fold(p.city) === fold(p.country) ? p.city : `${p.city}, ${p.country}`;
  const what = p.subject !== ''
    ? p.subject
    : 'its two or three most recognisable real landmarks, true to how they look, with the trees, water or hills typical of the place at the base';
  return `One die-cut travel sticker of ${where}: ${what}, gathered into one compact cluster. `
    + 'Rich painterly storybook illustration with crisp shapes, warm golden-hour light, lush saturated colours, fine detail, gentle isometric depth. '
    + 'An even, thick, smooth white vinyl border follows the outline. The whole sticker is centred with a small margin. Fully transparent background. '
    + 'No text, no letters, no people, no flags, no drop shadow.';
}
