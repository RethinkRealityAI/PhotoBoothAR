/** Server half of keeping photos in an account (migration 074, lib/keepPhotos). */
import { supabase } from './supabase';
import { safeLocalStorage } from './guestFlow';
import { getSavedPhotos } from './session';
import { isDeleteToken } from './postDelete';
import {
  addHandled, chunks, clearKeepIntent, guestMeta, keepable, parseMyPhotos, readFollow, readHandled, readKeepIntent,
  setFollow, unanswered, type KeepItem, type MyPhoto,
} from './keepPhotos';

const wire = (items: readonly KeepItem[]) => items.map(({ id, token }) => ({ id, token }));
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export interface SaveResult {
  ok: boolean;
  saved: string[];
  /** Another account holds these. */
  taken: string[];
}

/** Save photos this phone can prove are its own. Safe to repeat. */
export async function savePhotosToAccount(userId: string, items: readonly KeepItem[]): Promise<SaveResult> {
  const out: SaveResult = { ok: true, saved: [], taken: [] };
  for (const part of chunks(items)) {
    const { data, error } = await supabase.rpc('save_posts_to_account', { p_items: wire(part) });
    if (error) {
      console.error('[keep] save', error);
      out.ok = false;
      break;
    }
    const res = (data ?? {}) as { saved?: unknown; taken?: unknown };
    out.saved.push(...ids(res.saved));
    out.taken.push(...ids(res.taken));
    // Also the ones the server did not know (deleted since): nothing to ask.
    addHandled(safeLocalStorage(), userId, part.map((p) => p.id));
  }
  return out;
}

/** Keep everything this phone took at one event, and what it takes there next. */
export async function keepEvent(userId: string, slug: string): Promise<SaveResult> {
  const res = await savePhotosToAccount(userId, keepable(slug, getSavedPhotos(slug)));
  if (res.ok) setFollow(safeLocalStorage(), userId, slug, Date.now());
  return res;
}

/** Before a sign-up: put the event's photos aside under a code, so they are
 *  there even if the confirmation email opens in another browser. Null is
 *  fine: the phone still holds them. */
export async function holdEvent(slug: string): Promise<string | null> {
  const items = keepable(slug, getSavedPhotos(slug)).slice(0, 200);
  if (items.length === 0) return null;
  const ask = supabase.rpc('hold_posts', { p_items: wire(items) }).then(({ data }) => (isDeleteToken(data) ? data : null), () => null);
  return Promise.race([ask, new Promise<null>((r) => { setTimeout(() => r(null), 5000); })]);
}

/** Codes already tried on this page load, so a failed one never traps anybody
 *  between /host and /photos. */
const tried = new Set<string>();

/** Whether this sign-in came to keep photos: /host sends them on to /photos. */
export function landsOnPhotos(user: { user_metadata?: unknown }): boolean {
  const { code } = guestMeta(user.user_metadata);
  return readKeepIntent(safeLocalStorage(), Date.now()) !== null || (code !== null && !tried.has(code));
}

/**
 * What a sign-in owes this person: the event they tapped "Keep in my account"
 * on, and the photos put aside before they signed up. Null when nothing was
 * waiting. On `ok: false` the phone still has its photos and the page asks about
 * them; a code is tried again on the next visit.
 */
export async function settleAfterSignIn(user: { id: string; created_at?: string; app_metadata?: { provider?: string }; user_metadata?: unknown }): Promise<{ ok: boolean; saved: number } | null> {
  const store = safeLocalStorage();
  const slug = readKeepIntent(store, Date.now());
  const { code, guest } = guestMeta(user.user_metadata);
  if (slug === null && code === null) return null;
  const got = new Set<string>();
  let ok = true;
  if (code !== null) {
    tried.add(code);
    const { data, error } = await supabase.rpc('claim_held_posts', { p_code: code });
    if (error) { console.error('[keep] claim', error); ok = false; }
    ids(data).forEach((id) => got.add(id));
    addHandled(store, user.id, [...got]);
  }
  if (slug !== null) {
    const res = await keepEvent(user.id, slug);
    ok = ok && res.ok;
    res.saved.forEach((id) => got.add(id));
    clearKeepIntent(store);
  }
  // Spend the code, and mark an account Google has just made for a guest (it
  // never saw our sign-up form), so it is not taken for a new host's.
  const newGuest = !guest && slug !== null && user.app_metadata?.provider === 'google'
    && Date.now() - Date.parse(user.created_at ?? '') < 10 * 60_000;
  const data = { ...(ok && code !== null ? { photo_code: null } : {}), ...(newGuest ? { signup_intent: 'guest' } : {}) };
  if (Object.keys(data).length > 0) {
    const { error } = await supabase.auth.updateUser({ data });
    if (error) console.error('[keep] metadata', error);
  }
  return { ok, saved: got.size };
}

/** A new photo was taken: it follows the others into the account when this
 *  person asked for that at this event and is still the one signed in. */
export async function followNewPhotos(slug: string): Promise<void> {
  const store = safeLocalStorage();
  const userId = readFollow(store, slug, Date.now());
  if (userId === null) return;
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id !== userId) return;
  const fresh = unanswered(keepable(slug, getSavedPhotos(slug)), readHandled(store, userId));
  if (fresh.length > 0) await savePhotosToAccount(userId, fresh);
}

/** Null on a failed read: never "you have no photos". */
export async function fetchAccountPhotos(): Promise<MyPhoto[] | null> {
  const { data, error } = await supabase.rpc('my_saved_posts');
  if (error) {
    console.error('[keep] mine', error);
    return null;
  }
  return parseMyPhotos(data);
}

export async function dropFromAccount(photoIds: readonly string[]): Promise<boolean> {
  const { error } = await supabase.rpc('drop_saved_posts', { p_ids: photoIds });
  if (error) console.error('[keep] drop', error);
  return error === null;
}
