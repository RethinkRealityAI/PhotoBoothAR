import { describe, expect, it } from 'vitest';
import { STORY_MAX_STOPS, STORY_MIN_PHOTOS, localDay as serverDay, readStory, storyStops, storyText, type StoryPin } from '../../../supabase/functions/photo-ai/story.ts';
import { TRIP_DAY_MIN_PHOTOS, dayLabel, localDay, tripDays } from './tripDays';

const pin = (id: string, createdAt: string, place: string, lng = 106.7, more: Partial<StoryPin> = {}): StoryPin => ({
  postId: id, createdAt, lat: 10.8, lng, place, city: 'Ho Chi Minh City', country: 'Vietnam', tags: [], message: '', ...more,
});

describe('the day a photo belongs to', () => {
  it('is the same in the browser and on the server', () => {
    expect(TRIP_DAY_MIN_PHOTOS).toBe(STORY_MIN_PHOTOS);
    for (const at of ['2026-12-23T16:59:59Z', '2026-12-23T17:00:00Z', '2026-12-31T23:30:00+00:00', 'nonsense']) {
      for (const lng of [-179.9, -122.4, -7.6, 0, 7.4, 106.7, 151.2, 180]) expect(localDay(at, lng)).toBe(serverDay(at, lng));
    }
  });
  it('follows the place, not UTC', () => {
    expect(localDay('2026-12-23T18:00:00Z', 106.7)).toBe('2026-12-24');
    expect(localDay('2026-12-23T18:00:00Z', -79.4)).toBe('2026-12-23');
  });
});

describe('tripDays', () => {
  it('lists days with enough photos, newest first, places in visiting order', () => {
    const at = (h: number, d = 23) => `2026-12-${d}T${String(h).padStart(2, '0')}:00:00Z`;
    const shots = [
      { createdAt: at(6), lng: 0, place: 'B' }, { createdAt: at(3), lng: 0, place: 'A' }, { createdAt: at(7), lng: 0, place: 'A' },
      { createdAt: at(1, 24), lng: 0, place: 'C' }, { createdAt: at(2, 24), lng: 0, place: 'C' }, { createdAt: at(4, 24), lng: 0, place: 'C' },
      { createdAt: at(1, 25), lng: 0, place: 'D' },
    ];
    expect(tripDays(shots)).toEqual([{ day: '2026-12-24', photos: 3, places: ['C'] }, { day: '2026-12-23', photos: 3, places: ['A', 'B'] }]);
  });
  it('labels a day the same everywhere', () => expect(dayLabel('2026-12-24')).toBe('Thu 24 Dec'));
});

describe('storyStops', () => {
  it('puts the day in order and joins photos taken at one place in a row', () => {
    const stops = storyStops([
      pin('c', '2026-12-24T05:00:00Z', 'Ben Thanh Market', 106.7, { tags: ['coffee'], message: 'so good' }),
      pin('a', '2026-12-24T01:00:00Z', 'Post Office', 106.7, { tags: ['arch'] }),
      pin('b', '2026-12-24T01:05:00Z', 'Post Office', 106.7, { tags: ['arch', 'clock'] }),
      pin('z', '2026-12-22T01:05:00Z', 'Elsewhere'),
    ], '2026-12-24');
    expect(stops.map((s) => [s.place, s.when, s.postIds, s.tags])).toEqual([
      ['Post Office', 'morning', ['a', 'b'], ['arch', 'clock']],
      ['Ben Thanh Market', 'afternoon', ['c'], ['coffee']],
    ]);
    const text = storyText('2026-12-24', 'Trip', stops);
    expect(text).toContain('1. Post Office (Ho Chi Minh City, Vietnam), morning, 2 photos');
    expect(text).toContain('<guest_text>so good</guest_text>');
  });
  it('keeps the busiest places when there are too many', () => {
    const many = Array.from({ length: 14 }, (_, i) => pin(`p${i}`, new Date(Date.UTC(2026, 11, 24, 1, i)).toISOString(), `Place ${i}`));
    const stops = storyStops([...many, pin('x', '2026-12-24T01:13:30Z', 'Place 13')], '2026-12-24');
    expect(stops).toHaveLength(STORY_MAX_STOPS);
    expect(stops.at(-1)?.place).toBe('Place 13');
  });
});

describe('readStory', () => {
  const stops = storyStops([pin('a', '2026-12-24T01:00:00Z', 'Post Office')], '2026-12-24');
  it('joins the words to the stops', () => {
    expect(readStory({ title: 'A day out', intro: 'We wake early.', stops: ['Under the arches.'], closing: 'Done.' }, stops)).toEqual({
      title: 'A day out',
      body: { intro: 'We wake early.', stops: [{ place: 'Post Office', text: 'Under the arches.', postIds: ['a'] }], closing: 'Done.' },
    });
  });
  it('refuses an answer that does not fit the day', () => {
    expect(readStory({ title: 'T', intro: '', stops: ['one', 'two'], closing: '' }, stops)).toBeNull();
    expect(readStory({ title: '', intro: '', stops: ['one'], closing: '' }, stops)).toBeNull();
    expect(readStory(null, stops)).toBeNull();
  });
});
