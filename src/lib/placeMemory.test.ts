import { describe, expect, it } from 'vitest';
import { parseRememberedPlace, PLACE_FRESH_MS, suggestPlace, type RememberedPlace } from './placeMemory';
import type { PickedPlace } from '../wanderwall/geo';

const at = (place: string, city: string): PickedPlace => ({ lat: 9.5, lng: 100, place, city, country: 'Thailand', cc: 'TH' });
const chaweng = at('Chaweng Beach', 'Ko Samui');
const lamai = at('Lamai Beach', 'Ko Samui');
const NOW = 1_800_000_000_000;
const last = (place: PickedPlace, ageMs: number, hint = ''): RememberedPlace => ({ place, atMs: NOW - ageMs, hint });

describe('suggestPlace', () => {
  it('asks when nothing is known', () => {
    expect(suggestPlace({ hint: null, hinted: [], last: null, nowMs: NOW })).toBeNull();
  });
  it('offers the place the Frame names over a place chosen with another Frame', () => {
    expect(suggestPlace({ hint: 'Chaweng', hinted: [chaweng], last: last(lamai, 1000, 'Fire Show'), nowMs: NOW })).toBe(chaweng);
  });
  it('keeps the guest\'s own correction for the same Frame', () => {
    expect(suggestPlace({ hint: ' chaweng ', hinted: [chaweng], last: last(lamai, 1000, 'Chaweng'), nowMs: NOW })).toBe(lamai);
  });
  it('repeats a recent place for a Frame that names none', () => {
    expect(suggestPlace({ hint: 'Flamingo', hinted: [], last: last(chaweng, 60_000, 'Chaweng'), nowMs: NOW })).toBe(chaweng);
  });
  it('never repeats yesterday\'s port', () => {
    expect(suggestPlace({ hint: null, hinted: [], last: last(chaweng, PLACE_FRESH_MS), nowMs: NOW })).toBeNull();
    expect(suggestPlace({ hint: 'Chaweng', hinted: [chaweng], last: last(lamai, PLACE_FRESH_MS, 'Chaweng'), nowMs: NOW })).toBe(chaweng);
  });
});

describe('parseRememberedPlace', () => {
  it('reads a place saved before the time was recorded as old', () => {
    const r = parseRememberedPlace(JSON.stringify(chaweng));
    expect(r?.place).toEqual(chaweng);
    expect(r?.atMs).toBe(0);
  });
  it('drops anything unreadable', () => {
    for (const raw of [null, '', '{', 'null', '{"lat":"1"}']) expect(parseRememberedPlace(raw)).toBeNull();
  });
});
