/**
 * The flat trip map's maths: which stops there are and in what order, where
 * they sit on a flat map, how their stickers keep out of each other's way, the
 * dotted trail between them, and what the camera looks at. Pure; the screen is
 * ./TripMap.tsx, the coastlines are public/wanderwall/flat.bin (built by
 * scripts/build-flat-map.mjs).
 */
import { stickerKey } from '../../supabase/functions/find-place/stickers';
import { distanceKm, type FeedPlace, type MapFeed, type RouteStop } from './geo';

export interface Pt { x: number; y: number }

/* ── stops ─────────────────────────────────────────────────────────────────── */

export interface TripStop {
  key: string;
  /** 1-based position in the trip. */
  n: number;
  place: FeedPlace;
  /** Somebody has photographed it. */
  done: boolean;
}

/** The trip in order: places with photos as they were first visited, then the
 *  planned stops still ahead, in the order they are planned. */
export function tripStops(feed: MapFeed, route: readonly RouteStop[] = []): TripStop[] {
  const at = new Map(feed.places.map((p) => [p.key, p]));
  const done = feed.journey.flatMap((k) => at.get(k) ?? []);
  const planned = (p: FeedPlace) => {
    const i = route.findIndex((s) => distanceKm(s.lat, s.lng, p.lat, p.lng) < 1);
    return i < 0 ? route.length : i;
  };
  const ahead = feed.places.filter((p) => p.media.length === 0).sort((a, b) => planned(a) - planned(b));
  return [...done, ...ahead].map((place, i) => ({ key: place.key, n: i + 1, place, done: place.media.length > 0 }));
}

/* ── stickers ──────────────────────────────────────────────────────────────── */

const STICKERS: readonly { id: string; lat: number; lng: number; km: number }[] = [
  { id: 'singapore', lat: 1.3, lng: 103.84, km: 30 },
  { id: 'johor-bahru', lat: 1.49, lng: 103.75, km: 40 },
  { id: 'ko-samui', lat: 9.52, lng: 100.03, km: 60 },
  { id: 'bangkok', lat: 13.75, lng: 100.52, km: 60 },
  { id: 'ho-chi-minh-city', lat: 10.78, lng: 106.69, km: 60 },
  { id: 'da-nang', lat: 16.2, lng: 107.9, km: 90 },
  { id: 'ha-long', lat: 20.95, lng: 107.05, km: 70 },
  { id: 'hong-kong', lat: 22.3, lng: 114.17, km: 45 },
];

/** A town's own sticker reaches its photos this far from the centre. */
const OWN_TOWN_KM = 60;

/** A sticker the server painted (a `map_stickers` row): any city that is not one of the eight above. */
export interface PaintedSticker { key: string; lat: number; lng: number; km: number; url: string }

/** The illustrated sticker of a place, or null when nobody has drawn it yet:
 *  the one painted for its own town, else the nearest one that reaches it. */
export function stickerFor(
  at: { lat: number; lng: number; city?: string; countryCode?: string }, painted: readonly PaintedSticker[] = [],
): string | null {
  if (at.city && at.countryCode) {
    const key = stickerKey(at.countryCode, at.city);
    // two towns of one country may share a name
    const own = painted.find((s) => s.key === key && distanceKm(at.lat, at.lng, s.lat, s.lng) <= OWN_TOWN_KM);
    if (own) return own.url;
  }
  let best: { url: string; km: number } | null = null;
  for (const s of [...STICKERS.map((b) => ({ ...b, url: `/wanderwall/stickers/${b.id}.webp` })), ...painted]) {
    const km = distanceKm(at.lat, at.lng, s.lat, s.lng);
    if (km <= s.km && (best === null || km < best.km)) best = { url: s.url, km };
  }
  return best === null ? null : best.url;
}

/** A `map_stickers` row the map may show, or null. Only our own files and public storage. */
export function readSticker(row: Record<string, unknown>): PaintedSticker | null {
  const { key, lat, lng, km, picture_url: url } = row;
  if (typeof key !== 'string' || typeof lat !== 'number' || typeof lng !== 'number' || typeof km !== 'number' || typeof url !== 'string') return null;
  return url.startsWith('/wanderwall/') || url.startsWith('https://') ? { key, lat, lng, km, url } : null;
}

/* ── projection: Mercator, in degrees of longitude ─────────────────────────── */

const R2D = 180 / Math.PI;

export function project(lat: number, lng: number): Pt {
  const phi = Math.max(-82, Math.min(82, lat)) / R2D;
  return { x: lng, y: -Math.log(Math.tan(Math.PI / 4 + phi / 2)) * R2D };
}

/** Where the flat map is cut open: the middle of the widest stretch of the world
 *  with no stops in it, so a trip over the Pacific stays in one piece. Every
 *  longitude is then read as `cut .. cut + 360`. */
export function seam(lngs: readonly number[]): number {
  if (lngs.length === 0) return -180;
  const s = [...lngs].sort((a, b) => a - b);
  let gap = s[0] + 360 - s[s.length - 1];
  let cut = (s[0] + s[s.length - 1] - 360) / 2;
  for (let i = 1; i < s.length; i++) {
    if (s[i] - s[i - 1] > gap) { gap = s[i] - s[i - 1]; cut = (s[i] + s[i - 1]) / 2; }
  }
  return cut;
}

export const unwrap = (lng: number, cut: number) => lng + 360 * Math.ceil((cut - lng) / 360);

/* ── coastlines ────────────────────────────────────────────────────────────── */

export interface LandRing {
  cc: string;
  /** Projected x, y pairs. */
  xy: Float32Array;
  box: [number, number, number, number];
}

/** Reads flat.bin (format: scripts/build-flat-map.mjs). Null when it is not one. */
export function readLand(buf: ArrayBuffer, cut = -180): LandRing[] | null {
  const b = new Uint8Array(buf);
  if (b.length < 6 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'BWFM') return null;
  let at = 4;
  const u16 = () => { const v = b[at] | (b[at + 1] << 8); at += 2; return v; };
  const step = () => {
    let z = 0;
    let shift = 0;
    for (;;) {
      if (at >= b.length) throw new RangeError('flat.bin ends early');
      const v = b[at++];
      z |= (v & 127) << shift;
      if (v < 128) break;
      shift += 7;
    }
    return z & 1 ? -((z + 1) >> 1) : z >> 1;
  };
  const out: LandRing[] = [];
  try {
    const countries = u16();
    for (let c = 0; c < countries; c++) {
      const cc = String.fromCharCode(b[at], b[at + 1]);
      at += 2;
      const rings = u16();
      for (let r = 0; r < rings; r++) {
        const n = u16();
        const xy = new Float32Array(n * 2);
        let x = 0;
        let y = 0;
        let shift: number | null = null;
        const box: LandRing['box'] = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i < n; i++) {
          x += step();
          y += step();
          const lng = x / 180;
          // the whole ring moves together, or a coast would tear at the seam
          shift ??= unwrap(lng, cut) - lng;
          const p = project(y / 180, lng + shift);
          xy[i * 2] = p.x;
          xy[i * 2 + 1] = p.y;
          box[0] = Math.min(box[0], p.x); box[1] = Math.min(box[1], p.y);
          box[2] = Math.max(box[2], p.x); box[3] = Math.max(box[3], p.y);
        }
        out.push({ cc, xy, box });
      }
    }
  } catch {
    return null;
  }
  return out;
}

/** The same ring without points closer together than `min` (for the zoomed-out view). */
export function thin(ring: LandRing, min: number): LandRing {
  const keep: number[] = [];
  for (let i = 0; i < ring.xy.length; i += 2) {
    const x = ring.xy[i];
    const y = ring.xy[i + 1];
    const n = keep.length;
    if (n === 0 || Math.abs(x - keep[n - 2]) + Math.abs(y - keep[n - 1]) >= min) keep.push(x, y);
  }
  return keep.length >= 6 ? { ...ring, xy: Float32Array.from(keep) } : ring;
}

/* ── layout ────────────────────────────────────────────────────────────────── */

/**
 * Where each sticker stands, in pixels: its true spot, eased away from any
 * neighbour closer than `min`. Two cities 25 km apart end up side by side
 * instead of on top of each other. Same input, same answer, at every zoom.
 */
export function spreadStops(spots: readonly Pt[], min: number): Pt[] {
  const p = spots.map((s) => ({ ...s }));
  for (let pass = 0; pass < 80; pass++) {
    let moved = 0;
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        let dx = p[j].x - p[i].x;
        let dy = p[j].y - p[i].y;
        let d = Math.hypot(dx, dy);
        if (d >= min - 0.5) continue;
        if (d < 1e-6) { dx = 0.6; dy = 0.8; d = 1; }
        const push = (min - Math.hypot(p[j].x - p[i].x, p[j].y - p[i].y)) / 2 / d;
        p[i].x -= dx * push; p[i].y -= dy * push;
        p[j].x += dx * push; p[j].y += dy * push;
        moved += Math.abs(push * d);
      }
    }
    if (moved < 0.5) break;
  }
  return p;
}

/** A gently bent path between two stops: the point at `t` (0 to 1). Legs bow to alternating sides. */
export function legPoint(a: Pt, b: Pt, leg: number, t: number): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const bow = (leg % 2 === 0 ? 1 : -1) * 0.2;
  const cx = (a.x + b.x) / 2 - dy * bow;
  const cy = (a.y + b.y) / 2 + dx * bow;
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * cx + t * t * b.x, y: u * u * a.y + 2 * u * t * cy + t * t * b.y };
}

/** Evenly spaced dots along a leg, each with how far along the leg it is. */
export function legDots(a: Pt, b: Pt, leg: number, gap: number): (Pt & { t: number })[] {
  const steps = 48;
  const out: (Pt & { t: number })[] = [];
  let prev = legPoint(a, b, leg, 0);
  let left = gap;
  for (let i = 1; i <= steps; i++) {
    const next = legPoint(a, b, leg, i / steps);
    const len = Math.hypot(next.x - prev.x, next.y - prev.y);
    while (len > 0 && left <= len) {
      const f = left / len;
      out.push({ x: prev.x + (next.x - prev.x) * f, y: prev.y + (next.y - prev.y) * f, t: (i - 1 + f) / steps });
      left += gap;
    }
    left -= len;
    prev = next;
  }
  return out;
}

/* ── camera ────────────────────────────────────────────────────────────────── */

/** What the screen looks at: a map position (degrees) and pixels per degree. */
export interface TripCam { x: number; y: number; k: number }
export interface Insets { top: number; right: number; bottom: number; left: number }

const MAX_K = 240;

/** Everything in view: all stops with their stickers, inside the free part of the screen. */
export function overviewCam(spots: readonly Pt[], w: number, h: number, pad: Insets, sticker: number): TripCam {
  const roomW = Math.max(60, w - pad.left - pad.right - sticker);
  const roomH = Math.max(60, h - pad.top - pad.bottom - sticker);
  const cam = (x: number, y: number, k: number): TripCam => ({
    // the middle of the free part, not of the screen
    x: x - (pad.left - pad.right) / 2 / k,
    y: y - (pad.top - pad.bottom) / 2 / k,
    k,
  });
  if (spots.length === 0) return cam(0, 0, 4);
  const box = (p: readonly Pt[]) => ({
    x0: Math.min(...p.map((q) => q.x)), x1: Math.max(...p.map((q) => q.x)),
    y0: Math.min(...p.map((q) => q.y)), y1: Math.max(...p.map((q) => q.y)),
  });
  const b = box(spots);
  let k = Math.min(MAX_K / 6, roomW / Math.max(b.x1 - b.x0, 1e-6), roomH / Math.max(b.y1 - b.y0, 1e-6));
  // spreading the stickers takes room of its own
  let spread = b;
  for (let i = 0; i < 6; i++) {
    const s = box(spreadStops(spots.map((p) => ({ x: p.x * k, y: p.y * k })), sticker));
    spread = { x0: s.x0 / k, x1: s.x1 / k, y0: s.y0 / k, y1: s.y1 / k };
    const over = Math.max((s.x1 - s.x0) / roomW, (s.y1 - s.y0) / roomH);
    if (over <= 1.01) break;
    k /= Math.min(1.25, over);
  }
  return cam((spread.x0 + spread.x1) / 2, (spread.y0 + spread.y1) / 2, k);
}

/** How close the camera goes for one stop, given the map's overview. */
export const stopZoom = (overview: number) => Math.min(MAX_K, overview * 2.1);

/** Which side of a sticker is freer for the balloon: 1 = right, -1 = left. */
export function openSide(at: readonly Pt[], i: number, size: number): 1 | -1 {
  const room = (side: number) =>
    Math.min(Infinity, ...at.filter((_, j) => j !== i).map((p) => Math.hypot(p.x - at[i].x - side * size * 0.5, p.y - at[i].y + size * 0.3)));
  return room(-1) > room(1) + size * 0.1 ? -1 : 1;
}

/** Seconds a leg takes to fly: longer legs take longer, none drags. */
export const legSeconds = (km: number) => Math.min(4.2, 1.9 + km / 900);

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** "18 Dec", or "18 to 20 Dec" / "30 Dec to 2 Jan" for a longer stay. '' without dates. */
export function stayLabel(first: string | null, last: string | null, lng: number): string {
  if (!first || !last) return '';
  // the place's own calendar, near enough: 15 degrees is an hour
  const local = (iso: string) => new Date(Date.parse(iso) + Math.round(lng / 15) * 3_600_000);
  const a = local(first);
  const b = local(last);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return '';
  const month = (d: Date) => d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  const end = `${b.getUTCDate()} ${month(b)}`;
  if (a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)) return end;
  return `${a.getUTCDate()}${a.getUTCMonth() === b.getUTCMonth() ? '' : ` ${month(a)}`} to ${end}`;
}
