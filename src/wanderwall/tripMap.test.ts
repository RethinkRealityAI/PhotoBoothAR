import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildFeed, type MapPin, type MapPost, type RouteStop } from './geo';
import {
  legDots, legPoint, openSide, overviewCam, project, readLand, readSticker, seam, spreadStops, stayLabel, stickerFor, thin, tripStops, unwrap,
} from './tripMap';

const ROUTE: RouteStop[] = [
  { name: 'Johor Bahru', country: 'Malaysia', cc: 'MY', lat: 1.49, lng: 103.74 },
  { name: 'Singapore', country: 'Singapore', cc: 'SG', lat: 1.29, lng: 103.85 },
  { name: 'Ko Samui', country: 'Thailand', cc: 'TH', lat: 9.51, lng: 100.01 },
  { name: 'Bangkok', country: 'Thailand', cc: 'TH', lat: 13.75, lng: 100.5 },
  { name: 'Ho Chi Minh City', country: 'Vietnam', cc: 'VN', lat: 10.78, lng: 106.7 },
  { name: 'Da Nang', country: 'Vietnam', cc: 'VN', lat: 16.05, lng: 108.2 },
  { name: 'Ha Long Bay', country: 'Vietnam', cc: 'VN', lat: 20.91, lng: 107.18 },
  { name: 'Hong Kong', country: 'Hong Kong', cc: 'HK', lat: 22.3, lng: 114.17 },
];
const pin = (id: string, s: RouteStop, at: string): { pin: MapPin; post: MapPost } => ({
  pin: { post_id: id, event_id: 'e', lat: s.lat, lng: s.lng, place: '', city: s.name, country: s.country, cc: s.cc, created_at: at },
  post: { id, created_at: at, image_url: 'u', media_type: 'image', duration_ms: null, message: null, guest_name: null, width: 9, height: 16 },
});
const feedOf = (list: ReturnType<typeof pin>[]) => buildFeed(list.map((x) => x.pin), list.map((x) => x.post), { route: ROUTE });

describe('tripStops', () => {
  it('goes by first visit, then what is still ahead in planned order', () => {
    const feed = feedOf([
      pin('a', ROUTE[1], '2026-12-19T00:00:00Z'), pin('b', ROUTE[4], '2026-12-22T00:00:00Z'),
      pin('c', ROUTE[2], '2026-12-24T00:00:00Z'), pin('d', ROUTE[0], '2026-12-18T00:00:00Z'),
      pin('e', ROUTE[1], '2026-12-27T00:00:00Z'),
    ]);
    const stops = tripStops(feed, ROUTE);
    expect(stops.map((s) => s.place.city)).toEqual(['Johor Bahru', 'Singapore', 'Ho Chi Minh City', 'Ko Samui', 'Bangkok', 'Da Nang', 'Ha Long Bay', 'Hong Kong']);
    expect(stops.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(stops.filter((s) => s.done)).toHaveLength(4);
  });
  it('has nothing to show for an empty map without a route', () => {
    expect(tripStops(buildFeed([], []))).toEqual([]);
  });
});

describe('stickers', () => {
  it('every stop of the route has a drawing that exists', () => {
    for (const s of ROUTE) {
      const src = stickerFor(s);
      expect(src, s.name).not.toBeNull();
      expect(existsSync(`public${src}`), String(src)).toBe(true);
    }
  });
  it('tells neighbours apart and leaves the rest of the world without one', () => {
    expect(stickerFor(ROUTE[0])).toContain('johor-bahru');
    expect(stickerFor(ROUTE[1])).toContain('singapore');
    expect(stickerFor({ lat: 48.85, lng: 2.35 })).toBeNull();
  });
  const paris = { key: 'FR:paris', lat: 48.86, lng: 2.35, km: 35, url: 'https://x.test/paris.webp' };
  const versailles = { key: 'FR:versailles', lat: 48.8, lng: 2.13, km: 35, url: 'https://x.test/versailles.webp' };
  it('shows a painted sticker for its own town, and for its suburbs', () => {
    expect(stickerFor({ lat: 48.82, lng: 2.2, city: 'Paris', countryCode: 'FR' }, [versailles, paris])).toBe(paris.url);
    expect(stickerFor({ lat: 48.89, lng: 2.24, city: 'Puteaux', countryCode: 'FR' }, [versailles, paris])).toBe(paris.url);
    expect(stickerFor({ lat: 43.3, lng: 5.37, city: 'Marseille', countryCode: 'FR' }, [versailles, paris])).toBeNull();
  });
  it('does not give a town the sticker of a far one with the same name', () => {
    const springfield = { key: 'US:springfield', lat: 39.8, lng: -89.65, km: 35, url: 'https://x.test/s.webp' };
    expect(stickerFor({ lat: 42.1, lng: -72.59, city: 'Springfield', countryCode: 'US' }, [springfield])).toBeNull();
  });
  it('reads a row, and refuses a picture from somewhere odd', () => {
    const row = { key: 'FR:paris', lat: 48.86, lng: 2.35, km: 35, picture_url: 'https://x.test/paris.webp' };
    expect(readSticker(row)).toEqual(paris);
    expect(readSticker({ ...row, picture_url: null })).toBeNull();
    expect(readSticker({ ...row, picture_url: 'javascript:alert(1)' })).toBeNull();
  });
});

describe('projection', () => {
  it('puts north up and the equator at zero', () => {
    expect(project(0, 10).y).toBeCloseTo(0);
    expect(project(20, 10).y).toBeLessThan(project(10, 10).y);
  });
  it('keeps a trip across the Pacific in one piece', () => {
    const lngs = [139.7, 179, -157.8, -122.4];
    const cut = seam(lngs);
    const flat = lngs.map((l) => unwrap(l, cut));
    expect(Math.max(...flat) - Math.min(...flat)).toBeCloseTo(97.9);
    expect(flat).toEqual([...flat].sort((a, b) => a - b));
  });
  it('leaves an ordinary trip where it is, give or take a whole turn', () => {
    const flat = [103.7, 100, 114.2].map((l) => unwrap(l, seam([103.7, 100, 114.2])));
    expect(flat[2] - flat[1]).toBeCloseTo(14.2);
  });
});

describe('coastlines', () => {
  const file = readFileSync('public/wanderwall/flat.bin');
  const buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  it('reads the file we ship, with every country of the route in it', () => {
    const land = readLand(buf)!;
    expect(land.length).toBeGreaterThan(1500);
    for (const s of ROUTE) {
      const at = project(s.lat, s.lng);
      const near = land.some((r) => r.cc === s.cc && r.box[0] - 0.3 < at.x && r.box[2] + 0.3 > at.x && r.box[1] - 0.3 < at.y && r.box[3] + 0.3 > at.y);
      expect(near, s.name).toBe(true);
    }
  });
  it('refuses anything else (a missing file is answered with a web page)', () => {
    expect(readLand(new TextEncoder().encode('<!doctype html><html></html>').buffer as ArrayBuffer)).toBeNull();
    expect(readLand(buf.slice(0, 4000))).toBeNull();
    expect(readLand(new ArrayBuffer(0))).toBeNull();
  });
  it('thins a coast without losing an islet', () => {
    const land = readLand(buf)!;
    const big = land.reduce((a, b) => (b.xy.length > a.xy.length ? b : a));
    const small = land.reduce((a, b) => (b.xy.length < a.xy.length ? b : a));
    expect(thin(big, 0.5).xy.length).toBeLessThan(big.xy.length / 2);
    expect(thin(small, 5)).toBe(small);
  });
});

describe('spreadStops', () => {
  const near = (p: { x: number; y: number }[]) => {
    let d = Infinity;
    p.forEach((a, i) => p.slice(i + 1).forEach((b) => { d = Math.min(d, Math.hypot(a.x - b.x, a.y - b.y)); }));
    return d;
  };
  it('moves only what overlaps', () => {
    const spots = [{ x: 0, y: 0 }, { x: 500, y: 0 }];
    expect(spreadStops(spots, 90)).toEqual(spots);
  });
  it('separates places on top of each other, even at exactly one spot', () => {
    const p = spreadStops([{ x: 10, y: 10 }, { x: 10, y: 10 }, { x: 12, y: 11 }], 80);
    expect(near(p)).toBeGreaterThan(72);
  });
  it.each([[412, 900], [690, 829], [844, 390], [1440, 900]])('shows the whole route apart and on screen at %i x %i', (w, h) => {
    const spots = ROUTE.map((s) => project(s.lat, s.lng));
    const pad = { top: 70, right: 12, bottom: h < 520 ? 80 : 190, left: 12 };
    const size = h < 520 ? 56 : 84;
    const cam = overviewCam(spots, w, h, pad, size);
    const at = spreadStops(spots.map((p) => ({ x: p.x * cam.k, y: p.y * cam.k })), size)
      .map((p) => ({ x: p.x - cam.x * cam.k + w / 2, y: p.y - cam.y * cam.k + h / 2 }));
    expect(near(at)).toBeGreaterThan(size * 0.85);
    for (const p of at) {
      expect(p.x - size / 2).toBeGreaterThan(pad.left - 4);
      expect(p.x + size / 2).toBeLessThan(w - pad.right + 4);
      expect(p.y - size / 2).toBeGreaterThan(pad.top - 4);
      expect(p.y + size / 2).toBeLessThan(h - pad.bottom + 4);
    }
  });
});

describe('the trail', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 300, y: 40 };
  it('starts and ends on the stops', () => {
    expect(legPoint(a, b, 0, 0)).toEqual(a);
    expect(legPoint(a, b, 1, 1)).toEqual(b);
  });
  it('spaces its dots evenly, in order', () => {
    const dots = legDots(a, b, 0, 12);
    expect(dots.length).toBeGreaterThan(24);
    for (let i = 1; i < dots.length; i++) {
      expect(Math.hypot(dots[i].x - dots[i - 1].x, dots[i].y - dots[i - 1].y)).toBeCloseTo(12, 0);
      expect(dots[i].t).toBeGreaterThan(dots[i - 1].t);
    }
  });
  it('draws nothing between two stops at one spot', () => {
    expect(legDots(a, a, 0, 12)).toEqual([]);
  });
});

describe('openSide', () => {
  it('puts the balloon where the next sticker is not', () => {
    expect(openSide([{ x: 0, y: 0 }, { x: 90, y: -30 }], 0, 100)).toBe(-1);
    expect(openSide([{ x: 0, y: 0 }, { x: -90, y: -30 }], 0, 100)).toBe(1);
  });
  it('stays on the right when nothing is near', () => {
    expect(openSide([{ x: 0, y: 0 }], 0, 100)).toBe(1);
  });
});

describe('stayLabel', () => {
  it('reads the day where the photo was taken', () => {
    // 18:00 in London is already the 19th in Singapore
    expect(stayLabel('2026-12-18T18:00:00Z', '2026-12-18T18:00:00Z', 103.8)).toBe('19 Dec');
  });
  it('gives a stay from its first to its last photo', () => {
    expect(stayLabel('2026-12-18T04:00:00Z', '2026-12-20T04:00:00Z', 103.8)).toBe('18 to 20 Dec');
    expect(stayLabel('2026-12-30T04:00:00Z', '2027-01-02T04:00:00Z', 103.8)).toBe('30 Dec to 2 Jan');
    expect(stayLabel(null, null, 0)).toBe('');
  });
});
