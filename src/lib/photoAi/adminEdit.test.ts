import { describe, expect, it } from 'vitest';
import { finishStory, readDailyMax, sameStory, storyHref, storyPages, withEvent } from './adminEdit';
import { readPlatform } from './spec';
import { readStory } from '../../../supabase/functions/photo-ai/story.ts';

describe('platform edits', () => {
  it('adds an event once and takes it out, leaving the rest alone', () => {
    const p = readPlatform({ mode: 'selected', events: ['a'], story: false });
    expect(withEvent(withEvent(p, 'b', true), 'b', true).events).toEqual(['a', 'b']);
    expect(withEvent(p, 'a', false)).toEqual({ ...p, events: [] });
  });
  it('reads a daily limit, zero included', () => {
    expect(readDailyMax('5,000')).toBe(5000);
    expect(readDailyMax(' 0 ')).toBe(0);
    for (const bad of ['', '-1', '1.5', 'lots', '9999999']) expect(readDailyMax(bad)).toBeNull();
  });
  it('opens the map on the day', () => {
    expect(storyHref('wanderwall', '2026-12-24')).toBe('/wanderwall?story=2026-12-24');
    expect(storyHref('koh-samui', '2026-12-24')).toBe('/wanderwall/koh-samui?story=2026-12-24');
  });
});

describe('editing a story', () => {
  const body = { intro: ' Hello ', stops: [{ place: 'Lad Koh', text: 'Up  early.', postIds: ['1'] }, { place: '', text: 'Lunch.', postIds: [] }], closing: '' };
  it('has a page per stop between opening and ending', () => {
    expect(storyPages(body).map((p) => p.label)).toEqual(['Opening', 'Lad Koh', 'Stop 2', 'Ending']);
  });
  it('tidies the words and keeps the photos', () => {
    const r = finishStory({ title: '  A day  out ', body });
    expect(r).toEqual({ ok: true, value: { title: 'A day out', body: { intro: 'Hello', stops: [{ ...body.stops[0], text: 'Up early.' }, body.stops[1]], closing: '' } } });
  });
  it('names the page that is still empty', () => {
    expect(finishStory({ title: ' ', body })).toMatchObject({ ok: false, page: 'opening' });
    const gap = { ...body, stops: [body.stops[0], { ...body.stops[1], text: ' ' }] };
    expect(finishStory({ title: 'x', body: gap })).toMatchObject({ ok: false, page: 'stop-1' });
  });
  it('keeps the lengths the writer keeps', () => {
    const long = 'a'.repeat(900);
    const stop = { place: 'p', where: '', when: 'morning' as const, postIds: [], tags: [], notes: [] };
    const written = readStory({ title: long, intro: long, stops: [long], closing: long }, [stop]);
    const edited = finishStory({ title: long, body: { intro: long, stops: [{ place: 'p', text: long, postIds: [] }], closing: long } });
    expect(edited).toEqual({ ok: true, value: written });
  });
  it('knows when nothing changed', () => {
    expect(sameStory({ title: 'x', body }, { title: 'x', body: structuredClone(body) })).toBe(true);
    expect(sameStory({ title: 'x', body }, { title: 'y', body })).toBe(false);
  });
});
