import { describe, expect, it } from 'vitest';
import { FLAG_REASONS } from '../../../supabase/functions/photo-ai/prompt.ts';
import {
  NO_PHOTO_AI, PHOTO_AI_FEATURES, anyPhotoAi, falseAlarmRate, heldReason, hostSwitchPatch, pickHighlight, readFeatures,
  readHostSwitches, readPicks, readPlatform, readTripStory,
} from './spec';

describe('switches', () => {
  it('reads the database answer, everything off when unreadable', () => {
    expect(readFeatures({ safety: true, search: 'yes' })).toEqual({ ...NO_PHOTO_AI, safety: true });
    expect(readFeatures(null)).toEqual(NO_PHOTO_AI);
    expect(anyPhotoAi(NO_PHOTO_AI)).toBe(false);
  });
  it('is on for a host until they turn it off, and stores only "off"', () => {
    expect(readHostSwitches({})).toEqual({ safety: true, search: true, highlights: true, captions: true, story: true });
    const off = hostSwitchPatch({ photoAi: { story: false } }, 'safety', false);
    expect(off).toEqual({ photoAi: { story: false, safety: false } });
    expect(readHostSwitches(off).safety).toBe(false);
    expect(hostSwitchPatch(off, 'safety', true)).toEqual({ photoAi: { story: false } });
  });
  it('reads the platform switch, off when unreadable', () => {
    expect(readPlatform(undefined)).toMatchObject({ mode: 'off', events: [], dailyMax: 5000, safety: true });
    expect(readPlatform({ mode: 'selected', events: ['a', 'a', 'B!', 3], dailyMax: 0, story: false })).toMatchObject({ mode: 'selected', events: ['a'], dailyMax: 0, story: false });
  });
  it('names each feature once', () => {
    expect(new Set(PHOTO_AI_FEATURES.map((f) => f.id))).toEqual(new Set(Object.keys(NO_PHOTO_AI)));
  });
});

describe('held photos', () => {
  it('has words for every reason the check can give', () => {
    for (const r of [...FLAG_REASONS.filter((x) => x !== 'other'), 'blocked']) expect(heldReason(r)).not.toBe(heldReason('other'));
    expect(heldReason('toString')).toBe(heldReason(null));
  });
  it('has no false alarm rate before a decision', () => {
    expect(falseAlarmRate({ decided: 0, falseAlarms: 0 })).toBeNull();
    expect(falseAlarmRate({ decided: 4, falseAlarms: 1 })).toBe(0.25);
  });
});

describe('highlight picks', () => {
  it('keeps a photo in one list only', () => {
    const a = pickHighlight(readPicks(null), 'p1', true);
    expect(a).toEqual({ pinned: ['p1'], removed: [] });
    expect(pickHighlight(a, 'p1', false)).toEqual({ pinned: [], removed: ['p1'] });
    expect(readPicks({ pinned: ['x', 'x', 4], removed: 'no' })).toEqual({ pinned: ['x'], removed: [] });
  });
});

describe('trip story', () => {
  it('reads both the function answer and the table row', () => {
    const body = { intro: 'i', stops: [{ place: 'P', text: 't', postIds: ['a', 1] }], closing: 'c' };
    expect(readTripStory({ day: '2026-12-24', title: 'T', body, photoCount: 3 })?.photoCount).toBe(3);
    expect(readTripStory({ day: '2026-12-24', title: 'T', body, photo_count: 4 })).toMatchObject({ photoCount: 4, body: { stops: [{ postIds: ['a'] }] } });
    expect(readTripStory({ day: '2026-12-24', title: 'T', body: {} })).toBeNull();
    expect(readTripStory(null)).toBeNull();
  });
});
