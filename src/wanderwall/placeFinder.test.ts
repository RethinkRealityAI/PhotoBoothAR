import { describe, expect, it } from 'vitest';
import { FIND_LINE, readFindAnswer, readFound, sameLandmark, searchFound } from './placeFinder';

const row = {
  id: 'a1', name: 'Coco Tam\'s', city: 'Ko Samui', country: 'Thailand', cc: 'TH', lat: 9.56, lng: 100.03,
  approx: false, emoji: '🔥', blurb: 'Fire shows on the sand.', picture_url: null, model_url: null,
};

describe('readFindAnswer', () => {
  it('reads places the function found', () => {
    const a = readFindAnswer({ status: 'ok', places: [row] });
    expect(a.status).toBe('ok');
    expect(a.places[0].place).toEqual({ lat: 9.56, lng: 100.03, place: 'Coco Tam\'s', city: 'Ko Samui', country: 'Thailand', cc: 'TH' });
  });
  it('drops unusable rows, and says not found when none is left', () => {
    expect(readFindAnswer({ status: 'ok', places: [{ ...row, lat: null }, { ...row, cc: 'Thai' }] })).toEqual({ status: 'not_found', places: [] });
  });
  it('keeps the refusals apart and treats anything else as failed', () => {
    expect(readFindAnswer({ status: 'private', places: [] }).status).toBe('private');
    expect(readFindAnswer(null).status).toBe('failed');
    expect(readFindAnswer({ status: 'whatever' }).status).toBe('failed');
  });
  it('has a line for every outcome that shows nothing', () => {
    for (const line of Object.values(FIND_LINE)) expect(line.length).toBeGreaterThan(20);
  });
});

describe('readFound', () => {
  it('only takes https pictures and models', () => {
    const f = readFound({ ...row, picture_url: 'javascript:alert(1)', model_url: 'https://x.co/m.glb' });
    expect(f?.pictureUrl).toBeNull();
    expect(f?.modelUrl).toBe('https://x.co/m.glb');
  });
});

describe('sameLandmark', () => {
  it('prefers our own landmark over an answer of the same name', () => {
    expect(sameLandmark('secret buddha garden', 'TH')?.city).toBe('Ko Samui');
    expect(sameLandmark('Secret Buddha Garden', 'VN')).toBeNull();
    expect(sameLandmark('', 'TH')).toBeNull();
  });
});

describe('searchFound', () => {
  const list = [readFound(row)!, readFound({ ...row, id: 'b', name: 'Tan Dinh Church', city: 'Ho Chi Minh City', cc: 'VN' })!];
  it('finds by name first, then by town, ignoring accents and marks', () => {
    expect(searchFound('coco', list).map((f) => f.id)).toEqual(['a1']);
    expect(searchFound('ho chi', list).map((f) => f.id)).toEqual(['b']);
    expect(searchFound('dinh', list).map((f) => f.id)).toEqual(['b']);
    expect(searchFound(' ', list)).toEqual([]);
  });
});
