import { describe, expect, it } from 'vitest';
import type { TripStory } from '../lib/photoAi/spec';
import type { GalleryItem } from './gallery';
import type { MapPin, MapPost } from './geo';
import { dayParts, photoRows, placeList, storyDay, storyDays, storyPath, storyProblem, storyShots, storyStops, wallLayout } from './storyView';

const item = (id: string, city: string, place = ''): GalleryItem => ({
  placeKey: city, indexInPlace: 0, city, country: 'Vietnam', cc: 'VN',
  media: {
    id, kind: 'image', title: '', description: '', url: '', poster: null, width: null, height: null,
    durationS: null, seenAt: '', place, credit: '', tags: [], mine: false,
  },
});
const story = (stops: TripStory['body']['stops']): TripStory => ({ day: '2026-12-24', title: 'T', body: { intro: '', stops, closing: '' }, photoCount: 3 });

describe('days', () => {
  it('reads the map rows as the server does: the pin says where, the post says when', () => {
    const pins = [
      { post_id: 'a', lng: 108, place: 'Golden Bridge', city: 'Da Nang', country: 'Vietnam' },
      { post_id: 'b', lng: 108, place: '', city: 'Hue', country: 'Vietnam' },
      { post_id: 'gone', lng: 108, place: '', city: 'Hue', country: 'Vietnam' },
    ] as MapPin[];
    const posts = [{ id: 'a', created_at: '2026-12-24T01:00:00Z' }, { id: 'b', created_at: '2026-12-24T02:00:00Z' }] as MapPost[];
    expect(storyShots(pins, posts)).toEqual([
      { id: 'a', createdAt: '2026-12-24T01:00:00Z', lng: 108, place: 'Golden Bridge' },
      { id: 'b', createdAt: '2026-12-24T02:00:00Z', lng: 108, place: 'Hue' },
    ]);
  });
  it('takes only a real day from a link', () => {
    expect(storyDay('2026-12-24')).toBe('2026-12-24');
    for (const bad of [null, '', '2026-02-31', '2026-13-01', '24-12-2026', '2026-12-24x', '<b>']) expect(storyDay(bad), String(bad)).toBeNull();
  });
  it('keeps a linked day with too few photos in its place, and adds nothing twice', () => {
    const shots = ['24', '24', '24', '22', '22', '22', '23'].map((d) => ({ createdAt: `2026-12-${d}T05:00:00Z`, lng: 0, place: 'Hue' }));
    expect(storyDays(shots, null).map((d) => d.day)).toEqual(['2026-12-24', '2026-12-22']);
    expect(storyDays(shots, '2026-12-23').map((d) => d.day)).toEqual(['2026-12-24', '2026-12-23', '2026-12-22']);
    expect(storyDays(shots, '2026-12-24')).toHaveLength(2);
  });
  it('names a day the same for every reader', () => {
    expect(dayParts('2026-12-24')).toEqual({ weekday: 'Thursday', date: '24', month: 'December' });
    expect(dayParts('2026-03-01')).toMatchObject({ date: '1', month: 'March' });
  });
  it('lists places the way people say them', () => {
    expect(placeList([])).toBe('');
    expect(placeList(['Hue'])).toBe('Hue');
    expect(placeList(['Hue', 'Da Nang'])).toBe('Hue and Da Nang');
    expect(placeList(['A', 'B', 'C'])).toBe('A, B and C');
    expect(placeList(['A', 'B', 'C', 'D', 'E'])).toBe('A, B and 3 more');
  });
});

describe('stops', () => {
  const items = [item('p1', 'Da Nang', 'Golden Bridge'), item('p2', 'Hue'), item('p3', 'Đà Lạt')];
  it('shows only photos still on the map, in the story order', () => {
    const [s] = storyStops(story([{ place: 'Golden Bridge', text: 'x', postIds: ['gone', 'p2', 'p1'] }]), items);
    expect(s.photos.map((p) => p.media.id)).toEqual(['p2', 'p1']);
    expect(s.flyTo?.media.id).toBe('p2');
  });
  it('still leads somewhere when its photos are gone, by landmark, then city; nowhere when nothing is left', () => {
    const stops = storyStops(story([
      { place: 'Golden Bridge', text: '', postIds: ['gone'] },
      { place: 'da lat', text: '', postIds: [] },
      { place: 'Atlantis', text: '', postIds: [] },
    ]), items);
    expect(stops.map((s) => [s.photos.length, s.flyTo?.media.id ?? null])).toEqual([[0, 'p1'], [0, 'p3'], [0, null]]);
  });
});

describe('photo rows', () => {
  const opts = { gap: 8, target: 240, maxHeight: 420 };
  const P = 9 / 16;
  it('keeps every photo once, in order, inside the width', () => {
    for (const width of [320, 560, 800]) {
      for (let n = 1; n <= 12; n++) {
        const ratios = Array.from({ length: n }, (_, i) => [P, 4 / 3, 1][i % 3]);
        const rows = photoRows(ratios, width, opts);
        expect(rows.flatMap((r) => r.at)).toEqual(ratios.map((_, i) => i));
        for (const r of rows) {
          expect(r.height).toBeLessThanOrEqual(opts.maxHeight);
          expect(r.width).toBeLessThanOrEqual(width);
        }
      }
    }
  });
  it('fills the width with rows of one height', () => {
    const [row] = photoRows([P, P, P], 560, opts);
    expect(row.at).toHaveLength(3);
    expect(Math.abs(row.width - 560)).toBeLessThanOrEqual(1);
  });
  it('does not blow a lone portrait up to the full width', () => {
    const [row] = photoRows([P], 800, opts);
    expect(row.height).toBe(420);
    expect(row.width).toBe(Math.round(420 * P));
  });
  it('leaves no photo alone under a full row', () => {
    expect(photoRows([P, P, P, P], 350, opts).map((r) => r.at.length)).toEqual([2, 2]);
  });
  it('survives no photos, no width and nonsense ratios', () => {
    expect(photoRows([], 300, opts)).toEqual([]);
    expect(photoRows([1], 0, opts)).toEqual([]);
    expect(photoRows([NaN, 0, -1], 300, opts).flatMap((r) => r.at)).toEqual([0, 1, 2]);
  });
});

describe('words and links', () => {
  it('has its own words for every reason, and a safe default', () => {
    const known = ['few_photos', 'hidden', 'off', 'rate_limited', 'ai_failed', 'network'];
    expect(new Set(known.map((k) => storyProblem(k).title)).size).toBe(known.length);
    expect(storyProblem('none')).toEqual(storyProblem('ai_failed'));
    expect(storyProblem('constructor')).toEqual(storyProblem('ai_failed'));
    for (const k of known) expect(`${storyProblem(k).title} ${storyProblem(k).body}`).not.toMatch(/[-–—]/);
  });
  it('links the default map without its slug', () => {
    expect(storyPath('wanderwall', 'wanderwall', '2026-12-24')).toBe('/wanderwall?story=2026-12-24');
    expect(storyPath('solstice', 'wanderwall', '2026-12-24')).toBe('/wanderwall/solstice?story=2026-12-24');
  });
});

describe('wallLayout', () => {
  const P = 9 / 16;
  const opts = { gap: 6, target: 205, maxHeight: 330, band: 430 };
  const no = (n: number) => Array<boolean>(n).fill(false);
  const order = (blocks: ReturnType<typeof wallLayout>) => blocks.flatMap((b) => (b.kind === 'row' ? b.at : b.columns.flatMap((c) => c.at)));

  it('shows every photo once and fills the width with each band, on any screen', () => {
    for (const width of [328, 380, 642, 1132]) {
      for (const n of [1, 2, 3, 4, 7, 10, 11, 50]) {
        for (const ratios of [Array<number>(n).fill(P), Array.from({ length: n }, (_, i) => [P, 4 / 3, 0.75, 1, 16 / 9][i % 5])]) {
          const blocks = wallLayout(ratios, no(n), width, opts);
          expect(order(blocks).sort((a, b) => a - b)).toEqual(ratios.map((_, i) => i));
          for (const b of blocks) {
            if (b.kind === 'row') { expect(b.width).toBeLessThanOrEqual(width); continue; }
            expect(b.columns.reduce((w, c) => w + c.width, 0) + opts.gap * (b.columns.length - 1)).toBeCloseTo(width, 3);
            // nothing is cropped: a column's photos and the gap between them make up the height
            for (const c of b.columns) expect(c.at.reduce((h, i) => h + c.width / ratios[i], 0) + opts.gap * (c.at.length - 1)).toBeCloseTo(b.height, 3);
          }
        }
      }
    }
  });
  it('opens with one tall photo beside two, and turns the next band round', () => {
    const bands = wallLayout(Array<number>(20).fill(P), no(20), 380, opts).filter((b) => b.kind === 'band');
    expect(bands[0].columns.map((c) => c.at)).toEqual([[0], [1, 2]]);
    expect(bands[1].columns.map((c) => c.at.length)).toEqual([2, 1]);
  });
  it('gives the tall spot to a photo before a clip', () => {
    const [band] = wallLayout([P, P, P], [true, true, false], 380, opts);
    expect(band.kind === 'band' && band.columns.map((c) => c.at)).toEqual([[2], [0, 1]]);
    const [clips] = wallLayout([P, P, P], [true, true, true], 380, opts);
    expect(clips.kind === 'band' && clips.columns[0].at).toEqual([0]);
  });
  it('survives no photos, no width and nonsense ratios', () => {
    expect(wallLayout([], [], 300, opts)).toEqual([]);
    expect(wallLayout([1], [false], 0, opts)).toEqual([]);
    expect(order(wallLayout([NaN, 0, -1], no(3), 380, opts)).sort()).toEqual([0, 1, 2]);
  });
});
