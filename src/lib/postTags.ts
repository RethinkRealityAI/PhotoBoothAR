/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Photo tags: the people in a photo (free-text names, Instagram-style) and its
 * hashtags (#afterparty, the host's #ForeverWeDO), plus the live wall's search
 * over them. PURE (no React, no Supabase, no storage) so every rule is tested
 * in node.
 *
 * Storage: `posts.people text[]` and `posts.tags text[]` (migration 061).
 * Hashtags are stored WITHOUT the '#' and in the case the guest typed
 * ("ForeverWeDO" reads better than "foreverwedo"); every comparison goes
 * through `tagKey`, so "#foreverwedo" and "#ForeverWeDO" are one tag.
 *
 * MIRRORED in supabase/functions/submit-post/index.ts (`cleanPeople`,
 * `cleanTags`, `nameKey`): Deno cannot import from src/, so the caps and the
 * character rules below are the contract both halves are written against.
 * Change one, change the other.
 */
/** At most this many names on one photo. */
export const MAX_POST_PEOPLE = 10;
/** At most this many hashtags on one photo. */
export const MAX_POST_TAGS = 10;
/** One tagged name, in characters. */
export const PERSON_NAME_MAX = 40;
/** One hashtag, in characters (the same cap as a magazine cover's). */
export const HASHTAG_MAX = 30;
/** Host preset hashtags for an event. */
export const MAX_EVENT_HASHTAGS = 8;

export interface PostTagging {
  people: string[];
  tags: string[];
}

export const EMPTY_TAGGING: PostTagging = { people: [], tags: [] };

/**
 * One name as a guest typed it → as stored. Control characters out, a leading
 * "@" or "#" dropped (people type "@ada" out of habit), whitespace collapsed,
 * capped. '' = not a name.
 */
export function normalizePersonName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFC')
    // Control characters and the bidi overrides that can make a name render
    // backwards on someone else's wall.
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, '')
    .replace(/^[\s@#]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PERSON_NAME_MAX)
    .trim();
}

/** One hashtag → as stored (no '#', letters/digits/underscore only). The
 *  same rule as a cover's hashtag (cover/spec normalizeHashtag, pinned by the
 *  test); kept here so the event runtime does not pull in cover templates. */
export function normalizeTag(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, HASHTAG_MAX);
}

/**
 * The comparison key: lower case, accents folded, spaces collapsed. "Adé" and
 * "ade" are the same person to a guest searching on a phone keyboard.
 */
export function tagKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function dedupe(values: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const k = tagKey(v);
    if (v === '' || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

/** A stored or typed list of names → clean, unique, capped. */
export function normalizePeople(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return dedupe(raw.map(normalizePersonName), MAX_POST_PEOPLE);
}

/** A stored or typed list of hashtags → clean, unique, capped. */
export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return dedupe(raw.map(normalizeTag), MAX_POST_TAGS);
}

export function normalizeTagging(raw: unknown): PostTagging {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { people: normalizePeople(r.people), tags: normalizeTags(r.tags) };
}

/** Both lists, the second's entries after the first's, still unique + capped. */
export function mergeTagging(a: PostTagging, b: PostTagging): PostTagging {
  return {
    people: normalizePeople([...a.people, ...b.people]),
    tags: normalizeTags([...a.tags, ...b.tags]),
  };
}

export function isEmptyTagging(t: PostTagging): boolean {
  return t.people.length === 0 && t.tags.length === 0;
}

/**
 * What a guest typed into the hashtag box → hashtags. A space, comma or '#'
 * ends a hashtag, as on every social app: "#after party, #Wedding" gives
 * ["after", "party", "Wedding"], and "#afterparty" stays one tag.
 */
export function parseHashtagInput(text: string): string[] {
  return normalizeTags(text.split(/[\s,#]+/));
}

/** A post's tags, whatever shape the row came in (older rows, the private demo). */
export function postTagging(post: { people?: unknown; tags?: unknown }): PostTagging {
  return { people: normalizePeople(post.people), tags: normalizeTags(post.tags) };
}

/** True when the two names are the same person for search: equal, or one is
 *  the other's first word(s) ("Ada" ⇄ "Ada Okafor"). */
export function namesMatch(a: string, b: string): boolean {
  const x = tagKey(a);
  const y = tagKey(b);
  if (x === '' || y === '') return false;
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

/**
 * The event's suggested hashtags, host's list first: `config.hashtags`
 * (the host's own), then any magazine-cover hashtag (a host who set
 * #ForeverWeDO on a cover already told us). Unique, capped.
 */
export function eventPresetHashtags(config: {
  hashtags?: unknown;
  arContent?: { covers?: unknown } | null;
}): string[] {
  const own = Array.isArray(config.hashtags) ? config.hashtags : [];
  const covers = Array.isArray(config.arContent?.covers) ? config.arContent.covers : [];
  const fromCovers = covers.map((c) => (c && typeof c === 'object' ? (c as { hashtag?: unknown }).hashtag : undefined));
  return dedupe([...own, ...fromCovers].map(normalizeTag), MAX_EVENT_HASHTAGS);
}

/* ── Search ───────────────────────────────────────────────────────────── */

export interface TagCount {
  /** As shown (first-seen spelling). */
  label: string;
  key: string;
  /** Photos carrying it. */
  count: number;
}

export interface TagStats {
  tags: TagCount[];
  people: TagCount[];
}

interface Searchable {
  people?: unknown;
  tags?: unknown;
  guest_name?: string | null;
  message?: string | null;
}

/** Everyone a photo names: its tagged people and whoever posted it. */
export function namesOn(post: Searchable): string[] {
  const own = normalizePersonName(post.guest_name ?? '');
  return dedupe([...normalizePeople(post.people), own], MAX_POST_PEOPLE + 1);
}

function bump(map: Map<string, TagCount>, label: string): void {
  const key = tagKey(label);
  if (key === '') return;
  const hit = map.get(key);
  if (hit) hit.count += 1;
  else map.set(key, { label, key, count: 1 });
}

const byCount = (a: TagCount, b: TagCount) => b.count - a.count || a.label.localeCompare(b.label);

/** Every hashtag and name on the wall, most used first. */
export function tagStats(posts: readonly Searchable[]): TagStats {
  const tags = new Map<string, TagCount>();
  const people = new Map<string, TagCount>();
  for (const p of posts) {
    for (const t of normalizeTags(p.tags)) bump(tags, t);
    for (const n of namesOn(p)) bump(people, n);
  }
  return { tags: [...tags.values()].sort(byCount), people: [...people.values()].sort(byCount) };
}

export type SearchQuery =
  | { kind: 'tag'; key: string; label: string }
  | { kind: 'person'; key: string; label: string }
  | { kind: 'text'; key: string; label: string }
  | { kind: 'none' };

/** "#after" → a hashtag, "@ada" → a person, "ada" → either. */
export function parseSearch(raw: string): SearchQuery {
  const t = raw.trim();
  if (t.startsWith('#')) {
    const label = normalizeTag(t);
    return label ? { kind: 'tag', key: tagKey(label), label } : { kind: 'none' };
  }
  if (t.startsWith('@')) {
    const label = normalizePersonName(t);
    return label ? { kind: 'person', key: tagKey(label), label } : { kind: 'none' };
  }
  const label = t.replace(/\s+/g, ' ').slice(0, 60);
  return label ? { kind: 'text', key: tagKey(label), label } : { kind: 'none' };
}

/** Does any word of `hay` (a name or hashtag key) start with `needle`? */
function wordPrefix(hay: string, needle: string): boolean {
  if (hay.startsWith(needle)) return true;
  return hay.split(' ').some((w) => w.startsWith(needle));
}

/**
 * The photos a query finds, in the wall's own order.
 *  - #tag: hashtags starting with it ("#after" finds #afterparty);
 *  - @name or plain words: a tagged name or the poster's name with a word
 *    starting with it ("tun" finds "Tunde Bello"); plain words also match
 *    hashtags and the photo's message.
 */
export function searchPosts<T extends Searchable>(posts: readonly T[], q: SearchQuery): T[] {
  if (q.kind === 'none') return [];
  return posts.filter((p) => {
    const tagHit = () => normalizeTags(p.tags).some((t) => tagKey(t).startsWith(q.key.replace(/^#/, '')));
    const nameHit = () => namesOn(p).some((n) => wordPrefix(tagKey(n), q.key));
    if (q.kind === 'tag') return tagHit();
    if (q.kind === 'person') return nameHit();
    return nameHit() || tagHit() || tagKey(p.message ?? '').includes(q.key);
  });
}

/** How many photos name this person (equal or first-name match). */
export function photosNaming<T extends Searchable>(posts: readonly T[], name: string): number {
  if (normalizePersonName(name) === '') return 0;
  return posts.filter((p) => namesOn(p).some((n) => namesMatch(n, name))).length;
}

export interface SearchSuggestions {
  /** The viewer themselves, when we know their name and photos name them. */
  you: (TagCount & { label: string }) | null;
  tags: TagCount[];
  people: TagCount[];
}

/**
 * What to offer under the search box. With nothing typed: the viewer first
 * (when photos name them), then the most-used hashtags and names. While
 * typing: only the chips that match, the viewer's own name still first.
 */
export function searchSuggestions<T extends Searchable>(
  posts: readonly T[],
  opts: { query?: string; viewerNames?: readonly string[]; limit?: number } = {},
): SearchSuggestions {
  const limit = opts.limit ?? 6;
  const stats = tagStats(posts);
  const q = parseSearch(opts.query ?? '');
  const needle = q.kind === 'none' ? '' : q.key;

  let you: SearchSuggestions['you'] = null;
  for (const raw of opts.viewerNames ?? []) {
    const name = normalizePersonName(raw);
    if (name === '' || q.kind === 'tag') continue;
    if (needle !== '' && !wordPrefix(tagKey(name), needle)) continue;
    const count = photosNaming(posts, name);
    if (count > 0) { you = { label: name, key: tagKey(name), count }; break; }
  }

  const tagMatch = (t: TagCount) => needle === '' || (q.kind !== 'person' && t.key.startsWith(needle));
  const personMatch = (p: TagCount) => needle === '' || (q.kind !== 'tag' && wordPrefix(p.key, needle));
  const notYou = (p: TagCount) => you === null || !namesMatch(p.label, you.label);

  return {
    you,
    tags: stats.tags.filter(tagMatch).slice(0, limit),
    people: stats.people.filter(personMatch).filter(notYou).slice(0, limit),
  };
}

/**
 * Remove one name from a photo's list (a guest taking their own name off, or
 * a host). Matching is by key, so the exact capitalisation does not matter.
 */
export function withoutPerson(people: readonly string[], name: string): string[] {
  const k = tagKey(normalizePersonName(name));
  return people.filter((p) => tagKey(p) !== k);
}

export function withoutTag(tags: readonly string[], tag: string): string[] {
  const k = tagKey(normalizeTag(tag));
  return tags.filter((t) => tagKey(t) !== k);
}
