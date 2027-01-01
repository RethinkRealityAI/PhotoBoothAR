import { describe, expect, it } from 'vitest';
import {
  addHandled, authHref, byEvent, chunks, countLabel, FOLLOW_MS, guestMeta, INTENT_MS, keepable, parseMyPhotos,
  photosOnDevice, readFollow, readHandled, readKeepIntent, readKeepParam, setFollow, setKeepIntent, unanswered,
} from './keepPhotos';
import type { SavedPhoto } from '../types';

const T = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;
function memory(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); },
    key: (i) => [...m.keys()][i] ?? null, clear: () => m.clear(), get length() { return m.size; },
  };
}
const shot = (id: string, createdAt: number, over: Partial<SavedPhoto> = {}): SavedPhoto =>
  ({ id, image_url: `https://x/${id}.jpg`, createdAt, deleteToken: T(1), ...over });

describe('photos on this phone', () => {
  it('only takes photos the phone can prove are its own', () => {
    expect(keepable('party', [shot('a', 1), shot('b', 2, { deleteToken: undefined }), shot('c', 3, { deleteToken: 'nope' })]).map((p) => p.id)).toEqual(['a']);
  });
  it('never offers the private demo', () => {
    expect(keepable('demo', [shot('a', 1)])).toEqual([]);
  });
  it('reads every event, newest first, and survives junk', () => {
    const s = memory({
      'pbar.new-year-2027.gallery': JSON.stringify([shot('a', 1)]),
      'pbar.ash-35.gallery': JSON.stringify([shot('b', 9, { media_type: 'video' })]),
      'pbar.broken.gallery': '{oops', 'pbar.odd.gallery': '[null,3]', 'pbar.ash-35.session': 'x',
    });
    expect(photosOnDevice(s).map((p) => [p.slug, p.id, p.isVideo])).toEqual([['ash-35', 'b', true], ['new-year-2027', 'a', false]]);
    expect(photosOnDevice(null)).toEqual([]);
  });
});

describe('shared phones', () => {
  it('forgets "keep" after an hour, so the next person is asked', () => {
    const s = memory();
    setKeepIntent(s, 'party', 1000);
    expect(readKeepIntent(s, 1000 + INTENT_MS - 1)).toBe('party');
    expect(readKeepIntent(s, 1000 + INTENT_MS)).toBeNull();
    expect(readKeepIntent(s, 0)).toBeNull();
  });
  it('new photos follow at that one event, for a day', () => {
    const s = memory();
    setFollow(s, 'u1', 'party', 0);
    expect(readFollow(s, 'party', FOLLOW_MS - 1)).toBe('u1');
    expect(readFollow(s, 'party', FOLLOW_MS)).toBeNull();
    expect(readFollow(s, 'other', 1)).toBeNull();
  });
  it('"not mine" is remembered per person, not per phone', () => {
    const s = memory();
    const photos = keepable('party', [shot('a', 1), shot('b', 2)]);
    addHandled(s, 'u1', ['a']);
    expect(unanswered(photos, readHandled(s, 'u1')).map((p) => p.id)).toEqual(['b']);
    expect(unanswered(photos, readHandled(s, 'u2'))).toHaveLength(2);
  });
});

describe('sign-in links and guest accounts', () => {
  it('only carries a plain event slug', () => {
    expect(readKeepParam(authHref('/signup', 'new-year-2027').slice('/signup'.length))).toBe('new-year-2027');
    expect(authHref('/login', null)).toBe('/login');
    for (const bad of ['?keep=//evil.com', '?keep=', '?keep=A%20B', '']) expect(readKeepParam(bad)).toBeNull();
  });
  it('reads the metadata a guest sign-up leaves', () => {
    expect(guestMeta({ signup_intent: 'guest', photo_code: T(2) })).toEqual({ guest: true, code: T(2) });
    expect(guestMeta({ photo_code: 'x' })).toEqual({ guest: false, code: null });
    expect(guestMeta(null)).toEqual({ guest: false, code: null });
  });
});

describe('the account', () => {
  const row = (id: string, event: string, takenAt: string) => ({ id, url: 'u', kind: 'image', event, eventName: event.toUpperCase(), takenAt, onWall: true, eventOpen: true, token: T(1), message: null });
  it('groups by event, newest event first', () => {
    const all = parseMyPhotos([row('1', 'a', '2027-01-01T00:00:00Z'), row('2', 'b', '2027-01-03T00:00:00Z'), row('3', 'a', '2027-01-02T00:00:00Z'), null, { id: 4 }]);
    expect(byEvent(all).map((g) => [g.name, g.photos.map((p) => p.id)])).toEqual([['B', ['2']], ['A', ['3', '1']]]);
    expect(parseMyPhotos('no')).toEqual([]);
  });
  it('words and batches', () => {
    expect([[false], [false, false], [true], [true, false]].map((l) => countLabel(l.map((isVideo) => ({ isVideo }))))).toEqual(['1 photo', '2 photos', '1 clip', '2 photos and clips']);
    expect(chunks([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});
