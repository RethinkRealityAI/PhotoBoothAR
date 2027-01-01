/**
 * Keeping a guest's photos in an account (migration 074): what this phone
 * holds, who may have it, and when it is taken without asking. PURE: storage
 * is passed in; lib/keepPhotosClient talks to the server.
 *
 * The rule for shared phones: photos go into an account by themselves ONLY
 * when the person asked for it on that event's My photos page ("Keep in my
 * account"). Any other sign-in on a phone holding photos asks first.
 */
import type { SavedPhoto } from '../types';
import { isDeleteToken } from './postDelete';
import { PRIVATE_TRY_SLUGS } from './privateTry';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type ListStore = Pick<Storage, 'getItem' | 'key' | 'length'>;

export interface KeepItem { id: string; token: string }
export interface KeepPhoto extends KeepItem { slug: string; url: string; isVideo: boolean; createdAt: number }

const MINUTE = 60_000;
/** "Keep in my account" was tapped and sign-in is next. Short: a later person
 *  signing in on the same phone must be asked, not handed these photos. */
export const INTENT_MS = 60 * MINUTE;
/** After keeping an event's photos, new ones taken there follow for this long. */
export const FOLLOW_MS = 24 * 60 * MINUTE;
/** The server reads at most this many per call. */
export const MAX_ITEMS = 200;

const INTENT_KEY = 'beamwall.keep.intent.v1';
const FOLLOW_KEY = 'beamwall.keep.follow.v1';
const handledKey = (userId: string) => `beamwall.keep.handled.v1:${userId}`;

function readJson(store: Pick<Storage, 'getItem'> | null, key: string): unknown {
  try {
    const raw = store?.getItem(key) ?? null;
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}
function write(store: Store | null, key: string, value: unknown): void {
  try { store?.setItem(key, JSON.stringify(value)); } catch { /* full or blocked: we ask again next time */ }
}
function clear(store: Store | null, key: string): void {
  try { store?.removeItem(key); } catch { /* same */ }
}

/** The ones this phone can prove it took. Older photos carry no secret. */
export function keepable(slug: string, photos: readonly SavedPhoto[]): KeepPhoto[] {
  if (PRIVATE_TRY_SLUGS.has(slug)) return [];
  return photos.flatMap((p) => (p && typeof p.id === 'string' && isDeleteToken(p.deleteToken)
    ? [{ id: p.id, token: p.deleteToken, slug, url: p.image_url, isVideo: p.media_type === 'video', createdAt: p.createdAt }]
    : []));
}

/** Every keepable photo on this phone, from every event, newest first. */
export function photosOnDevice(store: ListStore | null): KeepPhoto[] {
  const out: KeepPhoto[] = [];
  try {
    for (let i = 0; i < (store?.length ?? 0); i++) {
      const slug = /^pbar\.(.+)\.gallery$/.exec(store!.key(i) ?? '')?.[1];
      if (slug === undefined) continue;
      const list = readJson(store, `pbar.${slug}.gallery`);
      if (Array.isArray(list)) out.push(...keepable(slug, list as SavedPhoto[]));
    }
  } catch { /* storage blocked */ }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

/* ── "Keep in my account" was tapped ── */

export function setKeepIntent(store: Store | null, slug: string, now: number): void {
  write(store, INTENT_KEY, { slug, at: now });
}
export function readKeepIntent(store: Store | null, now: number): string | null {
  const v = readJson(store, INTENT_KEY) as { slug?: unknown; at?: unknown } | null;
  if (v === null || typeof v.slug !== 'string' || typeof v.at !== 'number') return null;
  return now >= v.at && now - v.at < INTENT_MS ? v.slug : null;
}
export function clearKeepIntent(store: Store | null): void { clear(store, INTENT_KEY); }

/* ── New photos at that event follow ── */

export function setFollow(store: Store | null, userId: string, slug: string, now: number): void {
  write(store, FOLLOW_KEY, { userId, slug, until: now + FOLLOW_MS });
}
/** The user whose account new photos at `slug` go to, if anyone's. */
export function readFollow(store: Store | null, slug: string, now: number): string | null {
  const v = readJson(store, FOLLOW_KEY) as { userId?: unknown; slug?: unknown; until?: unknown } | null;
  if (v === null || v.slug !== slug || typeof v.userId !== 'string' || typeof v.until !== 'number') return null;
  return now < v.until ? v.userId : null;
}
export function clearFollow(store: Store | null): void { clear(store, FOLLOW_KEY); }

/* ── Photos this person already answered for (saved, or "not mine") ── */

export function readHandled(store: Store | null, userId: string): Set<string> {
  const v = readJson(store, handledKey(userId));
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
}
export function addHandled(store: Store | null, userId: string, ids: readonly string[]): void {
  if (ids.length === 0) return;
  write(store, handledKey(userId), [...new Set([...ids, ...readHandled(store, userId)])].slice(0, 2000));
}
/** Photos on this phone this person has not been asked about yet. */
export function unanswered(photos: readonly KeepPhoto[], handled: ReadonlySet<string>): KeepPhoto[] {
  return photos.filter((p) => !handled.has(p.id));
}

export function chunks<T>(list: readonly T[], size: number = MAX_ITEMS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** "1 photo", "3 clips", "4 photos and clips". */
export function countLabel(items: readonly { isVideo: boolean }[]): string {
  const clips = items.filter((i) => i.isVideo).length;
  const n = items.length;
  if (clips === 0) return `${n} ${n === 1 ? 'photo' : 'photos'}`;
  if (clips === n) return `${n} ${n === 1 ? 'clip' : 'clips'}`;
  return `${n} photos and clips`;
}

/* ── Guest accounts ── */

/** What a guest's sign-up leaves in their own user metadata. */
export interface GuestMeta { guest: boolean; code: string | null }
export function guestMeta(metadata: unknown): GuestMeta {
  const m = (typeof metadata === 'object' && metadata !== null ? metadata : {}) as Record<string, unknown>;
  return { guest: m.signup_intent === 'guest', code: isDeleteToken(m.photo_code) ? m.photo_code : null };
}

/** `?keep=<slug>` on the sign-in pages: a guest is here for their photos. */
export const KEEP_PARAM = 'keep';
/** Here for their photos, from no particular event (signed out on /photos). */
export const ANY_EVENT = 'photos';
export function readKeepParam(search: string): string | null {
  const v = new URLSearchParams(search).get(KEEP_PARAM);
  return v !== null && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v) ? v : null;
}
export function authHref(page: '/login' | '/signup', slug: string | null): string {
  return slug === null ? page : `${page}?${KEEP_PARAM}=${encodeURIComponent(slug)}`;
}

/* ── What the account holds ── */

export interface MyPhoto {
  id: string;
  url: string;
  isVideo: boolean;
  message: string | null;
  takenAt: number;
  slug: string;
  eventName: string;
  eventOpen: boolean;
  onWall: boolean;
  token: string | null;
}

export function parseMyPhotos(raw: unknown): MyPhoto[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r: Record<string, unknown> | null) => {
    if (r === null || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.url !== 'string' || typeof r.event !== 'string') return [];
    const at = Date.parse(String(r.takenAt));
    return [{
      id: r.id, url: r.url, isVideo: r.kind === 'video',
      message: typeof r.message === 'string' && r.message !== '' ? r.message : null,
      takenAt: Number.isFinite(at) ? at : 0,
      slug: r.event, eventName: typeof r.eventName === 'string' && r.eventName !== '' ? r.eventName : r.event,
      eventOpen: r.eventOpen === true, onWall: r.onWall === true,
      token: isDeleteToken(r.token) ? r.token : null,
    }];
  });
}

/** One group per event, the event with the newest photo first. */
export function byEvent(photos: readonly MyPhoto[]): { slug: string; name: string; open: boolean; photos: MyPhoto[] }[] {
  const groups = new Map<string, MyPhoto[]>();
  for (const p of [...photos].sort((a, b) => b.takenAt - a.takenAt)) {
    const g = groups.get(p.slug);
    if (g === undefined) groups.set(p.slug, [p]); else g.push(p);
  }
  return [...groups].map(([slug, list]) => ({ slug, name: list[0].eventName, open: list[0].eventOpen, photos: list }));
}
