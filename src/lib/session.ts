/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Anonymous guest session + local gallery so attendees can re-download
 * their own photos later on the same device, with no login required.
 *
 * Keys are event-scoped (`pbar.<eventId>.*`) so one device can attend many
 * events. The original single-tenant builds used un-scoped `hopegala.*` keys;
 * those are migrated one-time (read old → copy to new) for the legacy events
 * so existing guests keep their session id, gallery and progress.
 */
import { SavedPhoto } from '../types';
import { isPrivateTry, privateGallery, setPrivateGallery } from './privateTry';

const LEGACY_EVENT_IDS = new Set(['hope-gala', 'jenna-jake', 'detola-wuyi']);

type KeySuffix =
  | 'session'
  | 'gallery'
  | 'guestName'
  | 'guestInitials'
  | 'familyName'
  | 'familyNameAsked'
  | 'completedChallenges'
  | 'guestNameSkipped'
  | 'keepsakeOptIn'
  | 'coverNames'
  | 'coverNamesAsked'
  | 'taggedNames';

function scopedKey(eventId: string, suffix: KeySuffix): string {
  return `pbar.${eventId}.${suffix}`;
}

/** Read an event-scoped value, migrating the legacy un-scoped key if needed. */
function readKey(eventId: string, suffix: KeySuffix): string | null {
  const key = scopedKey(eventId, suffix);
  let value = localStorage.getItem(key);
  if (value === null && LEGACY_EVENT_IDS.has(eventId)) {
    const legacy = localStorage.getItem(`hopegala.${suffix}`);
    if (legacy !== null) {
      localStorage.setItem(key, legacy);
      value = legacy;
    }
  }
  return value;
}

/** Stable per-device id used to tag a guest's submissions. */
export function getSessionId(eventId: string): string {
  try {
    let id = readKey(eventId, 'session');
    if (!id) {
      id = (crypto.randomUUID?.() ?? `s_${Math.random().toString(36).slice(2)}_${performance.now()}`);
      localStorage.setItem(scopedKey(eventId, 'session'), id);
    }
    return id;
  } catch {
    return 'ephemeral';
  }
}

export function getSavedPhotos(eventId: string): SavedPhoto[] {
  // The private demo keeps its gallery in memory: its object URLs die with the
  // page, so a stored copy would come back as broken photos (lib/privateTry).
  if (isPrivateTry(eventId)) return privateGallery(eventId);
  try {
    const raw = readKey(eventId, 'gallery');
    return raw ? (JSON.parse(raw) as SavedPhoto[]) : [];
  } catch {
    return [];
  }
}

export function savePhoto(eventId: string, photo: SavedPhoto): void {
  try {
    const all = getSavedPhotos(eventId);
    if (all.some((p) => p.id === photo.id)) return;
    all.unshift(photo);
    if (isPrivateTry(eventId)) setPrivateGallery(eventId, all.slice(0, 100));
    else localStorage.setItem(scopedKey(eventId, 'gallery'), JSON.stringify(all.slice(0, 100)));
    window.dispatchEvent(new CustomEvent('gallery:changed'));
  } catch {
    /* storage may be unavailable in private mode; non-fatal */
  }
}

/** The guest changed the caption on their own photo: this device's copy says the same. */
export function setSavedPhotoMessage(eventId: string, id: string, message: string): void {
  try {
    const all = getSavedPhotos(eventId);
    if (!all.some((p) => p.id === id)) return;
    const next = all.map((p) => (p.id === id ? { ...p, message: message || undefined } : p));
    if (isPrivateTry(eventId)) setPrivateGallery(eventId, next);
    else localStorage.setItem(scopedKey(eventId, 'gallery'), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('gallery:changed'));
  } catch {
    /* non-fatal: the server holds the caption */
  }
}

/**
 * Drop these ids from this device's gallery in ONE write and one
 * `gallery:changed` (a bulk removal used to rewrite the list once per photo).
 */
export function forgetSavedPhotos(eventId: string, ids: readonly string[]): void {
  try {
    const drop = new Set(ids);
    const all = getSavedPhotos(eventId);
    const kept = all.filter((p) => !drop.has(p.id));
    if (kept.length === all.length) return;
    if (isPrivateTry(eventId)) setPrivateGallery(eventId, kept);
    else localStorage.setItem(scopedKey(eventId, 'gallery'), JSON.stringify(kept));
    window.dispatchEvent(new CustomEvent('gallery:changed'));
  } catch {
    /* non-fatal */
  }
}

export function clearGallery(eventId: string): void {
  try {
    if (isPrivateTry(eventId)) setPrivateGallery(eventId, []);
    else localStorage.removeItem(scopedKey(eventId, 'gallery'));
    window.dispatchEvent(new CustomEvent('gallery:changed'));
  } catch {
    /* non-fatal */
  }
}

/* ── Guest name (saved once for challenge mode, reused thereafter) ── */

export function getGuestName(eventId: string): string {
  try {
    return readKey(eventId, 'guestName') ?? '';
  } catch {
    return '';
  }
}

export function setGuestName(eventId: string, name: string): void {
  const n = name.trim().slice(0, 60);
  if (!n) return;
  try {
    localStorage.setItem(scopedKey(eventId, 'guestName'), n);
  } catch {
    /* non-fatal */
  }
}

/**
 * Initials for a 3D piece that engraves them (a masquerade mask's crest).
 * Stored apart from the name: "DW" typed for a crest must never become the
 * name shown on the guest's wall posts. Callers clean the value with
 * assetTemplate.normalizeInitials; an empty string clears it.
 */
export function getGuestInitials(eventId: string): string {
  try {
    return localStorage.getItem(scopedKey(eventId, 'guestInitials')) ?? '';
  } catch {
    return '';
  }
}

export function setGuestInitials(eventId: string, initials: string): void {
  try {
    const v = initials.trim().slice(0, 8);
    if (v) localStorage.setItem(scopedKey(eventId, 'guestInitials'), v);
    else localStorage.removeItem(scopedKey(eventId, 'guestInitials'));
  } catch {
    /* non-fatal */
  }
}

/**
 * The family name a greeting Frame prints ("the Filgianos", lib/familyLettering).
 * Kept apart from the guest's own name: a family is not one guest's wall name.
 * An empty string clears it. Saving or skipping both count as having been asked.
 */
export function getFamilyName(eventId: string): string {
  try {
    return localStorage.getItem(scopedKey(eventId, 'familyName')) ?? '';
  } catch {
    return '';
  }
}

export function setFamilyName(eventId: string, name: string): void {
  try {
    const v = name.trim().slice(0, 40);
    if (v) localStorage.setItem(scopedKey(eventId, 'familyName'), v);
    else localStorage.removeItem(scopedKey(eventId, 'familyName'));
    localStorage.setItem(scopedKey(eventId, 'familyNameAsked'), '1');
  } catch {
    /* non-fatal */
  }
}

export function hasAskedFamilyName(eventId: string): boolean {
  try {
    return localStorage.getItem(scopedKey(eventId, 'familyNameAsked')) === '1';
  } catch {
    return false;
  }
}

/**
 * The guest declined to give a name for on-frame lettering. Remembered per
 * event so the booth asks ONCE — being re-asked at every shutter press would be
 * worse than the feature is good. Separate from `guestName` because "skipped"
 * and "not asked yet" must not look the same.
 */
export function hasSkippedGuestName(eventId: string): boolean {
  try {
    return readKey(eventId, 'guestNameSkipped') === '1';
  } catch {
    return false;
  }
}

export function skipGuestName(eventId: string): void {
  try {
    localStorage.setItem(scopedKey(eventId, 'guestNameSkipped'), '1');
  } catch {
    /* non-fatal */
  }
}

/* ── Magazine cover names (the guests in the shot, up to three) ── */

/**
 * The names a magazine cover Frame prints as its cover stars. Kept apart from
 * `guestName`: a group of three on one phone is not one guest's wall name.
 * `[]` = none given. Callers clean the list with cover/spec normalizeNames.
 */
export function getCoverNames(eventId: string): string[] {
  try {
    const raw = readKey(eventId, 'coverNames');
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

export function setCoverNames(eventId: string, names: string[]): void {
  try {
    localStorage.setItem(scopedKey(eventId, 'coverNames'), JSON.stringify(names.slice(0, 3)));
    localStorage.setItem(scopedKey(eventId, 'coverNamesAsked'), '1');
  } catch {
    /* non-fatal */
  }
}

/** Names this device has tagged at this event, most recent first: offered
 *  first the next time the guest tags a photo (lib/postTags). */
export function getTaggedNames(eventId: string): string[] {
  try {
    const raw = readKey(eventId, 'taggedNames');
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function rememberTaggedNames(eventId: string, names: string[]): void {
  if (names.length === 0) return;
  try {
    const seen = new Set<string>();
    const next = [...names, ...getTaggedNames(eventId)].filter((n) => {
      const k = n.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 12);
    localStorage.setItem(scopedKey(eventId, 'taggedNames'), JSON.stringify(next));
  } catch {
    /* non-fatal */
  }
}

/** Asked once per event (answered or skipped); the cover's name chip edits later. */
export function hasAskedCoverNames(eventId: string): boolean {
  try {
    return readKey(eventId, 'coverNamesAsked') === '1';
  } catch {
    return false;
  }
}

export function markCoverNamesAsked(eventId: string): void {
  try {
    localStorage.setItem(scopedKey(eventId, 'coverNamesAsked'), '1');
  } catch {
    /* non-fatal */
  }
}

/* ── Completed challenges (so finished ones drop off this device's list) ── */

export function getCompletedChallenges(eventId: string): string[] {
  try {
    const raw = readKey(eventId, 'completedChallenges');
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

/** Merge ids into the completed set (used to hydrate from the server too). */
export function addCompletedChallenges(eventId: string, ids: string[]): void {
  if (!ids.length) return;
  try {
    const set = new Set(getCompletedChallenges(eventId));
    ids.forEach((id) => id && set.add(id));
    localStorage.setItem(scopedKey(eventId, 'completedChallenges'), JSON.stringify([...set]));
    window.dispatchEvent(new CustomEvent('challenges:changed'));
  } catch {
    /* non-fatal */
  }
}

export function addCompletedChallenge(eventId: string, id: string): void {
  addCompletedChallenges(eventId, [id]);
}

/* ── Keepsake email opt-in (one post-event email, consented at the booth) ── */

/**
 * Whether this device already gave an address for this event's keepsake email.
 *
 * Only the FLAG is kept locally, never the address — a shared party phone must
 * not hand the next guest someone else's email, and the row itself is
 * write-only from the browser anyway (migration 034). Purpose is the same as
 * `hasSkippedGuestName`: ask once. Being asked again after saying yes reads as
 * "it didn't work", which is the fastest way to lose the guest's trust in the
 * thing we just promised to send them.
 */
export function hasKeepsakeOptIn(eventId: string): boolean {
  try {
    return readKey(eventId, 'keepsakeOptIn') === '1';
  } catch {
    return false;
  }
}

export function markKeepsakeOptIn(eventId: string): void {
  try {
    localStorage.setItem(scopedKey(eventId, 'keepsakeOptIn'), '1');
  } catch {
    /* non-fatal */
  }
}
