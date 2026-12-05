import { describe, expect, it } from 'vitest';
import { normalizeHashtag } from './cover/spec';
import {
  MAX_POST_PEOPLE, MAX_POST_TAGS, PERSON_NAME_MAX,
  eventPresetHashtags, mergeTagging, namesMatch, normalizePeople, normalizePersonName,
  normalizeTag, normalizeTagging, normalizeTags, parseHashtagInput, parseSearch, photosNaming,
  postTagging, searchPosts, searchSuggestions, tagKey, tagStats, withoutPerson, withoutTag,
} from './postTags';

const post = (o: { people?: string[]; tags?: string[]; guest_name?: string | null; message?: string | null; id?: string }) => ({
  id: o.id ?? Math.random().toString(36),
  people: o.people ?? [],
  tags: o.tags ?? [],
  guest_name: o.guest_name ?? null,
  message: o.message ?? null,
});

describe('normalizing', () => {
  it('cleans a name: @, spacing, control and bidi characters, length', () => {
    expect(normalizePersonName('  @Ada   Okafor ')).toBe('Ada Okafor');
    expect(normalizePersonName('Ada‮KO')).toBe('AdaKO');
    expect(normalizePersonName('x'.repeat(80))).toHaveLength(PERSON_NAME_MAX);
    expect(normalizePersonName(42)).toBe('');
    expect(normalizePersonName('   ')).toBe('');
  });

  it('keeps hashtags as typed, without # or punctuation, unique by key', () => {
    expect(normalizeTags(['#ForeverWeDO', 'foreverwedo', 'after-party', ''])).toEqual(['ForeverWeDO', 'afterparty']);
  });

  it('cleans a hashtag exactly like a cover hashtag', () => {
    for (const raw of ['#Forever We Do!', 'Ọmọ_2026', 'x'.repeat(50), '', 7]) {
      expect(normalizeTag(raw)).toBe(normalizeHashtag(raw));
    }
  });

  it('caps both lists', () => {
    const many = Array.from({ length: 30 }, (_, i) => `n${i}`);
    expect(normalizePeople(many)).toHaveLength(MAX_POST_PEOPLE);
    expect(normalizeTags(many)).toHaveLength(MAX_POST_TAGS);
  });

  it('folds accents and case in the key', () => {
    expect(tagKey('Adé  Ọla')).toBe('ade ola');
    expect(normalizePeople(['Adé', 'ade'])).toEqual(['Adé']);
  });

  it('splits typed hashtags on spaces, commas and #', () => {
    expect(parseHashtagInput('#after party, #Wedding#guests')).toEqual(['after', 'party', 'Wedding', 'guests']);
  });

  it('reads any row shape (missing, null, junk)', () => {
    expect(postTagging({})).toEqual({ people: [], tags: [] });
    expect(postTagging({ people: null, tags: 'x' })).toEqual({ people: [], tags: [] });
    expect(normalizeTagging({ people: ['Ada', 3], tags: ['#x'] })).toEqual({ people: ['Ada'], tags: ['x'] });
  });

  it('merges without duplicates', () => {
    expect(mergeTagging({ people: ['Ada'], tags: ['a'] }, { people: ['ada', 'Tunde'], tags: ['A', 'b'] }))
      .toEqual({ people: ['Ada', 'Tunde'], tags: ['a', 'b'] });
  });

  it('removes a name or tag by key', () => {
    expect(withoutPerson(['Ada Okafor', 'Tunde'], 'ada okafor')).toEqual(['Tunde']);
    expect(withoutTag(['ForeverWeDO', 'x'], '#foreverwedo')).toEqual(['x']);
  });
});

describe('event presets', () => {
  it('puts the host list first, then cover hashtags, unique', () => {
    expect(eventPresetHashtags({
      hashtags: ['#ForeverWeDO', 'Afterparty'],
      arContent: { covers: [{ template: 'x', hashtag: 'foreverwedo' }, { hashtag: 'MandP' }] },
    })).toEqual(['ForeverWeDO', 'Afterparty', 'MandP']);
    expect(eventPresetHashtags({})).toEqual([]);
  });
});

describe('search', () => {
  const posts = [
    post({ id: '1', people: ['Ada Okafor', 'Tunde'], tags: ['ForeverWeDO', 'afterparty'], guest_name: 'Kemi' }),
    post({ id: '2', people: ['Tunde Bello'], tags: ['foreverwedo'] }),
    post({ id: '3', tags: ['Dancefloor'], guest_name: 'Ada', message: 'first dance!' }),
    post({ id: '4' }),
  ];
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

  it('parses the query kind', () => {
    expect(parseSearch('#After')).toEqual({ kind: 'tag', key: 'after', label: 'After' });
    expect(parseSearch('@ada')).toMatchObject({ kind: 'person', key: 'ada' });
    expect(parseSearch(' ada ')).toMatchObject({ kind: 'text', key: 'ada' });
    expect(parseSearch('  ')).toEqual({ kind: 'none' });
    expect(parseSearch('#')).toEqual({ kind: 'none' });
  });

  it('finds hashtags by prefix, case-blind', () => {
    expect(ids(searchPosts(posts, parseSearch('#foreverwe')))).toEqual(['1', '2']);
    expect(ids(searchPosts(posts, parseSearch('#after')))).toEqual(['1']);
  });

  it('finds people by any word of the name, including the poster', () => {
    expect(ids(searchPosts(posts, parseSearch('@tun')))).toEqual(['1', '2']);
    expect(ids(searchPosts(posts, parseSearch('bello')))).toEqual(['2']);
    expect(ids(searchPosts(posts, parseSearch('@kemi')))).toEqual(['1']);
    expect(ids(searchPosts(posts, parseSearch('ada')))).toEqual(['1', '3']);
  });

  it('plain words also match hashtags and messages', () => {
    expect(ids(searchPosts(posts, parseSearch('dance')))).toEqual(['3']);
    expect(ids(searchPosts(posts, parseSearch('')))).toEqual([]);
  });

  it('counts tags and names, most used first', () => {
    const s = tagStats(posts);
    expect(s.tags[0]).toMatchObject({ label: 'ForeverWeDO', count: 2 });
    expect(s.people.map((p) => p.label)).toContain('Kemi');
  });

  it('matches first names to full names', () => {
    expect(namesMatch('Ada', 'Ada Okafor')).toBe(true);
    expect(namesMatch('Adaeze', 'Ada')).toBe(false);
    expect(photosNaming(posts, 'Ada')).toBe(2);
    expect(photosNaming(posts, '')).toBe(0);
  });

  it('suggests the viewer first when photos name them, and not twice', () => {
    const s = searchSuggestions(posts, { viewerNames: ['Tunde'] });
    expect(s.you).toMatchObject({ label: 'Tunde', count: 2 });
    expect(s.people.some((p) => namesMatch(p.label, 'Tunde'))).toBe(false);
    expect(s.tags[0].label).toBe('ForeverWeDO');
  });

  it('skips the viewer when no photo names them', () => {
    expect(searchSuggestions(posts, { viewerNames: ['Zainab'] }).you).toBeNull();
  });

  it('filters chips while typing, viewer still first when it matches', () => {
    const s = searchSuggestions(posts, { query: 'tu', viewerNames: ['Tunde'] });
    expect(s.you?.label).toBe('Tunde');
    expect(s.tags).toEqual([]);
    const t = searchSuggestions(posts, { query: '#dan', viewerNames: ['Tunde'] });
    expect(t.you).toBeNull();
    expect(t.tags.map((x) => x.label)).toEqual(['Dancefloor']);
    expect(t.people).toEqual([]);
  });
});
