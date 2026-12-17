import { describe, expect, it } from 'vitest';
import { buildFeed, type MapPin, type MapPost } from './geo';
import { postcardPlan } from './postcard';

const post = (id: string, at: string, extra: Partial<MapPost> = {}): MapPost => ({
  id, created_at: at, image_url: `https://x/${id}.jpg`, media_type: 'image', duration_ms: null,
  message: null, guest_name: null, width: 1080, height: 1920, ...extra,
});
const pin = (id: string, lat: number, lng: number, place: string, city: string, cc: string): MapPin => ({
  post_id: id, event_id: 'e', lat, lng, place, city, country: cc, cc, created_at: '2026-12-17T00:00:00Z',
});

describe('postcardPlan', () => {
  const feed = buildFeed(
    [
      pin('a', 1.4584, 103.748, '', 'Johor Bahru', 'MY'),
      pin('b', 1.2868, 103.8545, 'Merlion', 'Singapore', 'SG'),
      pin('c', 13.7437, 100.4889, 'Wat Arun', 'Bangkok', 'TH'),
      pin('d', 10.7798, 106.699, 'Notre-Dame Cathedral Basilica', 'Ho Chi Minh City', 'VN'),
      pin('v', 10.7798, 106.699, 'Notre-Dame Cathedral Basilica', 'Ho Chi Minh City', 'VN'),
    ],
    [
      post('a', '2026-12-16T12:00:00Z'), post('b', '2026-12-18T12:00:00Z'), post('c', '2026-12-20T12:00:00Z'),
      post('d', '2026-12-22T12:00:00Z'), post('v', '2026-12-22T13:00:00Z', { media_type: 'video' }),
    ],
  );
  const plan = postcardPlan(feed, { title: ' Our voyage ', link: 'beamwall.app/wanderwall' });
  it('shows the three newest places, one still photo each, never a clip', () => {
    expect(plan.photos).toEqual([
      { url: 'https://x/d.jpg', caption: 'Notre-Dame Cathedral Basilica' },
      { url: 'https://x/c.jpg', caption: 'Wat Arun' },
      { url: 'https://x/b.jpg', caption: 'Merlion' },
    ]);
  });
  it('lists the places in the order the trip reached them', () => {
    expect(plan.trail).toBe('Johor Bahru  →  Singapore  →  Bangkok  →  Ho Chi Minh City');
  });
  it('states the numbers in plain words', () => {
    expect(plan.title).toBe('Our voyage');
    expect(plan.stats).toMatch(/^4 places {2}· {2}4 countries {2}· {2}5 photos {2}· {2}[\d,]+ km$/);
  });
  it('still makes a card for an empty map', () => {
    const empty = postcardPlan(buildFeed([], []), { title: '', link: 'x' });
    expect(empty).toMatchObject({ title: 'Wanderwall', photos: [], trail: '', stats: '0 places  ·  0 countries  ·  0 photos' });
  });
});
