/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The guest's own order for the booth's Looks (Dapo, 2026-12-23: "set favorite
 * or maybe reorganize the frames, props ... commonly used ones will show
 * first, so we don't have to navigate through a lot").
 *
 * Inside every tab the row reads: their favourites (in the order they put
 * them), then the few Looks they photograph most, then the host's order. It
 * is one person's order on one device: the list never leaves it, and the
 * host's order never changes for anyone else.
 *
 * Pure rules plus a total reader, so a hand-edited or half-written record can
 * only ever mean "no favourites yet".
 */
import type { LookItem } from './lookStrip';
import type { BoothTab } from './lookTerms';

export interface LookPrefs {
  /** Experience ids, in the guest's order. One list; each tab shows its own. */
  favourites: string[];
  /** Photos and clips taken with each Look on. */
  used: Record<string, number>;
}

export const NO_LOOK_PREFS: LookPrefs = { favourites: [], used: {} };

/** A Look photographed once may have been a try; twice is a habit. */
export const USED_MIN_SHOTS = 2;
/** How many "most used" Looks lead a tab after the favourites. */
export const USED_PER_TAB = 4;
const MAX_FAVOURITES = 200;
const MAX_USED = 300;

const KEY_PREFIX = 'beamwall.booth.looks.v1:';

/** Whatever was stored, as valid prefs. Never throws. */
export function parseLookPrefs(raw: string | null): LookPrefs {
  if (raw === null) return NO_LOOK_PREFS;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return NO_LOOK_PREFS; }
  if (typeof data !== 'object' || data === null) return NO_LOOK_PREFS;
  const { favourites, used } = data as { favourites?: unknown; used?: unknown };
  const favs = Array.isArray(favourites)
    ? [...new Set(favourites.filter((x): x is string => typeof x === 'string' && x !== ''))].slice(0, MAX_FAVOURITES)
    : [];
  const counts = typeof used === 'object' && used !== null && !Array.isArray(used)
    ? Object.entries(used).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0)
    : [];
  return { favourites: favs, used: Object.fromEntries(counts.slice(0, MAX_USED)) };
}

export function readLookPrefs(storage: Pick<Storage, 'getItem'> | null, eventId: string): LookPrefs {
  try { return parseLookPrefs(storage?.getItem(KEY_PREFIX + eventId) ?? null); } catch { return NO_LOOK_PREFS; }
}

/** Best effort: with storage blocked the order still holds until the page closes. */
export function writeLookPrefs(storage: Pick<Storage, 'setItem'> | null, eventId: string, prefs: LookPrefs): void {
  try { storage?.setItem(KEY_PREFIX + eventId, JSON.stringify(prefs)); } catch { /* blocked or full */ }
}

/** Heart on / heart off. A new favourite joins the end, so the ones already
 *  arranged stay where the guest's thumb expects them. */
export function toggleFavourite(prefs: LookPrefs, id: string): LookPrefs {
  const favourites = prefs.favourites.includes(id)
    ? prefs.favourites.filter((x) => x !== id)
    : [...prefs.favourites, id].slice(-MAX_FAVOURITES);
  return { ...prefs, favourites };
}

/** Put `id` in `overId`'s place; the ones between shift by one. */
export function moveFavourite(prefs: LookPrefs, id: string, overId: string): LookPrefs {
  const from = prefs.favourites.indexOf(id);
  const to = prefs.favourites.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return prefs;
  const favourites = prefs.favourites.filter((x) => x !== id);
  favourites.splice(to, 0, id);
  return { ...prefs, favourites };
}

/** One photo or clip was taken with these Looks on. */
export function countShot(prefs: LookPrefs, ids: Iterable<string>): LookPrefs {
  const used = { ...prefs.used };
  for (const id of ids) used[id] = (used[id] ?? 0) + 1;
  const entries = Object.entries(used);
  if (entries.length <= MAX_USED) return { ...prefs, used };
  // Full: the least used go first.
  return { ...prefs, used: Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_USED)) };
}

/** The most photographed Looks of each tab, favourites aside, busiest first. */
export function mostUsedIds(strip: readonly LookItem[], prefs: LookPrefs): string[] {
  const favs = new Set(prefs.favourites);
  const perTab = new Map<BoothTab, number>();
  return strip
    .map((item, i) => ({ item, i, n: prefs.used[item.exp.id] ?? 0 }))
    .filter((x) => x.n >= USED_MIN_SHOTS && !favs.has(x.item.exp.id))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .filter(({ item }) => {
      const n = perTab.get(item.tab) ?? 0;
      perTab.set(item.tab, n + 1);
      return n < USED_PER_TAB;
    })
    .map((x) => x.item.exp.id);
}

/**
 * The strip in this guest's order. Tabs keep their order and every Look stays
 * in its own tab; ids that are not in the strip (a Look the host took away)
 * are simply skipped, and come back in place if the Look does.
 */
export function arrangeLooks(strip: readonly LookItem[], prefs: LookPrefs): LookItem[] {
  const rank = new Map<string, number>();
  for (const id of [...prefs.favourites, ...mostUsedIds(strip, prefs)]) rank.set(id, rank.size);
  if (rank.size === 0) return [...strip];
  const tabAt = new Map<BoothTab, number>();
  for (const i of strip) if (!tabAt.has(i.tab)) tabAt.set(i.tab, tabAt.size);
  const place = (i: LookItem) => rank.get(i.exp.id) ?? rank.size;
  return strip
    .map((item, i) => ({ item, i }))
    .sort((a, b) => tabAt.get(a.item.tab)! - tabAt.get(b.item.tab)! || place(a.item) - place(b.item) || a.i - b.i)
    .map((x) => x.item);
}

/** How many Looks at the start of a tab's row are there because of the guest. */
export function ownLooksCount(visible: readonly LookItem[], prefs: LookPrefs): number {
  const own = new Set([...prefs.favourites, ...mostUsedIds(visible, prefs)]);
  return visible.filter((i) => own.has(i.exp.id)).length;
}
