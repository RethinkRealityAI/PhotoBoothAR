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
  /** Photo AI's words for what is in the picture. Searched only when asked to (`things`). */
  ai_tags?: unknown;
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

/** A word as people may type it: "beach" and "beaches", "cherry" and "cherries", "leaf" and "leaves". */
function wordForms(w: string): string[] {
  if (w.length < 3) return [w];
  const forms = [w];
  // stored in the plural
  if (/[^s]s$/.test(w)) forms.push(w.slice(0, -1));
  if (/ies$/.test(w)) forms.push(`${w.slice(0, -3)}y`);
  if (/ves$/.test(w)) forms.push(`${w.slice(0, -3)}f`);
  // stored in the singular
  if (/(?:s|x|z|ch|sh|o)$/.test(w)) forms.push(`${w}es`);
  if (/[^aeiou]y$/.test(w)) forms.push(`${w.slice(0, -1)}ies`);
  if (/[^f]fe?$/.test(w)) forms.push(`${w.replace(/fe?$/, '')}ves`);
  forms.push(`${w}s`);
  return forms;
}

const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'in', 'of', 'on', 'the', 'with']);

/** The words of a query that say something ("sunset at the beach" → sunset, beach). */
export function queryWords(key: string): string[] {
  const all = key.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const telling = all.filter((w) => !SMALL_WORDS.has(w));
  return telling.length > 0 ? telling : all;
}

/** Does a typed word name this thing? By word start, like names, in the singular or the plural. */
export function thingMatches(thingKey: string, word: string): boolean {
  return thingKey.split(' ').some((w) => wordForms(w).some((f) => f.startsWith(word)));
}

/** What the AI noted in a photo, as keys. */
export function thingsIn(aiTags: unknown): string[] {
  if (!Array.isArray(aiTags)) return [];
  return [...new Set(aiTags.map((t) => (typeof t === 'string' ? tagKey(t) : '')).filter(Boolean))];
}

export interface SearchOptions {
  /** Smart search is on for this event: plain words also find what the AI noted in the picture. */
  things?: boolean;
}

/** What a photo is compared by. */
interface SearchKeys { names: string[]; tags: string[]; message: string; things: string[] }

function searchKeys(p: Searchable, opts: SearchOptions): SearchKeys {
  return {
    names: namesOn(p).map(tagKey),
    tags: normalizeTags(p.tags).map(tagKey),
    message: tagKey(p.message ?? ''),
    things: opts.things === true ? thingsIn(p.ai_tags) : [],
  };
}

/** 'own' = the guest's hashtags, names or message say it; 'thing' = only the picture does. */
function hitKind(k: SearchKeys, q: SearchQuery): 'own' | 'thing' | null {
  if (q.kind === 'none') return null;
  const tagHit = (w: string) => k.tags.some((t) => t.startsWith(w.replace(/^#/, '')));
  const nameHit = (w: string) => k.names.some((n) => wordPrefix(n, w));
  if (q.kind === 'tag') return tagHit(q.key) ? 'own' : null;
  if (q.kind === 'person') return nameHit(q.key) ? 'own' : null;
  if (nameHit(q.key) || tagHit(q.key) || k.message.includes(q.key)) return 'own';
  if (k.things.length === 0) return null;
  // Every word counts, wherever it is said: "ada beach" is Ada's beach photos.
  const words = queryWords(q.key);
  const seen = (w: string) => k.things.some((t) => thingMatches(t, w));
  return words.some(seen) && words.every((w) => seen(w) || nameHit(w) || tagHit(w)) ? 'thing' : null;
}

/**
 * The photos a query finds, in the wall's own order.
 *  - #tag: hashtags starting with it ("#after" finds #afterparty);
 *  - @name or plain words: a tagged name or the poster's name with a word
 *    starting with it ("tun" finds "Tunde Bello"); plain words also match
 *    hashtags and the photo's message;
 *  - with smart search (`things`), plain words also find what is IN the
 *    picture ("sun" finds a photo noted as sunset). Those come after the
 *    photos whose guests said it themselves.
 */
export function searchPosts<T extends Searchable>(posts: readonly T[], q: SearchQuery, opts: SearchOptions = {}): T[] {
  if (q.kind === 'none') return [];
  const own: T[] = [];
  const seen: T[] = [];
  for (const p of posts) {
    const hit = hitKind(searchKeys(p, opts), q);
    if (hit === 'own') own.push(p);
    else if (hit === 'thing') seen.push(p);
  }
  return [...own, ...seen];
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
  /** Things in the pictures ("beach"), smart search only: plain words, never a guest's hashtag. */
  things: TagCount[];
}

/**
 * The things most photos show, each counted as the photos searching for it
 * finds (so the number on a chip is the number a tap gives).
 */
function thingCounts(posts: readonly Searchable[], needle: string, limit: number): TagCount[] {
  const keys = posts.map((p) => searchKeys(p, { things: true }));
  const noted = new Map<string, number>();
  for (const k of keys) for (const t of k.things) noted.set(t, (noted.get(t) ?? 0) + 1);
  const words = queryWords(needle);
  return [...noted]
    .filter(([t]) => words.every((w) => thingMatches(t, w)))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key]) => ({ label: key, key, count: keys.filter((k) => hitKind(k, { kind: 'text', key, label: key }) !== null).length }))
    .sort(byCount);
}

/**
 * What to offer under the search box. With nothing typed: the viewer first
 * (when photos name them), then the most-used hashtags and names. While
 * typing: only the chips that match, the viewer's own name still first.
 */
export function searchSuggestions<T extends Searchable>(
  posts: readonly T[],
  opts: { query?: string; viewerNames?: readonly string[]; limit?: number } & SearchOptions = {},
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
    things: opts.things === true && (q.kind === 'text' || q.kind === 'none') ? thingCounts(posts, needle, limit) : [],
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
