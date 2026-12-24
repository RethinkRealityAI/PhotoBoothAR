/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The guest's path from /welcome into the camera, and the screen after a send.
 * Pure (no React, no storage globals) so every rule here is unit-tested.
 *
 * Platform events only — every caller gates on a db-sourced event, so coded
 * legacy events keep their splash, five-step intro and footer exactly.
 */

/**
 * Where a map event's guest pages point back to: its Wanderwall map. The
 * event with the slug `wanderwall` owns the bare `/wanderwall` address.
 */
export function mapHref(eventId: string, wall?: string | null): string {
  const map = wall ?? eventId;
  const path = map === 'wanderwall' ? '/wanderwall' : `/wanderwall/${encodeURIComponent(map)}`;
  // A shared map is told which event the guest came from, so its camera
  // button leads back to THAT booth and it finds the photos they took there.
  return map === eventId ? path : `${path}?from=${encodeURIComponent(eventId)}`;
}

/** A shared map's address carrying on whatever the linked event's own address was opened for. */
export function linkedMapHref(to: string, search: string): string {
  const here = new URLSearchParams(search);
  const rest = ['pin', 'near', 'photo', 'story']
    .filter((k) => here.has(k))
    .map((k) => `${k}=${encodeURIComponent(here.get(k) ?? '')}`)
    .join('&');
  return rest === '' ? to : `${to}${to.includes('?') ? '&' : '?'}${rest}`;
}

/**
 * The map with its place picker open on one just-sent photo. `hint` is the
 * name of the Frame the guest shot with ("Ha Long Bay"): the picker offers
 * the places it names first, so a port Frame is one tap from pinned.
 */
export function pinHref(eventId: string, postId: string, wall?: string | null, hint?: string | null): string {
  const href = mapHref(eventId, wall);
  const near = hint !== undefined && hint !== null && hint.trim() !== '' ? `&near=${encodeURIComponent(hint.trim().slice(0, 60))}` : '';
  return `${href}${href.includes('?') ? '&' : '?'}pin=${encodeURIComponent(postId)}${near}`;
}

/** The map, flown to one place and open on one photo (`Wanderwall` reads `at` and `photo`). */
export function mapPhotoHref(eventId: string, wall: string | null | undefined, placeKey: string, postId: string | null): string {
  const href = mapHref(eventId, wall);
  const photo = postId !== null ? `&photo=${encodeURIComponent(postId)}` : '';
  return `${href}${href.includes('?') ? '&' : '?'}at=${encodeURIComponent(placeKey)}${photo}`;
}

/** The first-run camera hint, for an event whose photos go only to the map. */
export const CAMERA_HINT_COPY_MAP =
  'Tap a look below, then the big button. Your photo lands on the map and the camera stays open.';

/**
 * The line under "Sent!" while a map-only event's hosts review the photo
 * (nothing can be pinned until they approve it).
 */
export function mapPendingMessage(isVideo: boolean): string {
  return `Thanks! Your ${isVideo ? 'video' : 'photo'} goes on the map once the hosts approve it.`;
}

/** Router state the welcome page's booth CTA navigates with. */
export const FROM_WELCOME_STATE = Object.freeze({ fromWelcome: true as const });

/**
 * Skip the booth's "Step inside" splash? Only on a platform event, and only
 * when the guest arrived by tapping the welcome page's booth CTA (which shows
 * the same camera/privacy line). Opening /booth directly — a QR printed to
 * the booth, a bookmark, a shared link — still gets the splash.
 */
export function skipBoothSplash(platform: boolean, routerState: unknown): boolean {
  if (!platform) return false;
  if (typeof routerState !== 'object' || routerState === null) return false;
  return (routerState as { fromWelcome?: unknown }).fromWelcome === true;
}

/**
 * Has this guest already stepped inside this event's booth in this tab? Then
 * every way back to it (the nav's Booth button, the wall, challenges, the
 * send-off, the back button) opens the camera straight away instead of the
 * "Step inside" splash again. Per tab (sessionStorage): a fresh link opened in
 * a new tab, or tomorrow, still gets the splash. Per event, so a second event
 * on the same phone gets its own first splash.
 */
export const BOOTH_ENTERED_KEY = 'beamwall.booth.entered.v1:';

/** Missing or throwing storage reads as NOT entered: the splash is the safe default. */
export function boothEnteredThisVisit(storage: Pick<Storage, 'getItem'> | null, eventId: string): boolean {
  if (storage === null || eventId === '') return false;
  try {
    return storage.getItem(BOOTH_ENTERED_KEY + eventId) !== null;
  } catch {
    return false;
  }
}

/** Best effort: a failed write only means the splash shows again. */
export function markBoothEntered(storage: Pick<Storage, 'setItem'> | null, eventId: string): void {
  if (storage === null || eventId === '') return;
  try {
    storage.setItem(BOOTH_ENTERED_KEY + eventId, '1');
  } catch {
    /* non-fatal */
  }
}

/** `sessionStorage`, or null where touching it throws. */
export function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/* ── First-run camera hint (replaces the five-slide intro on platform) ── */

/** Versioned so a reworded hint can be shown again without clearing anything. */
export const CAMERA_HINT_KEY = 'beamwall.booth.cameraHint.v1';
export const CAMERA_HINT_COPY =
  'Tap a look below, then the big button. Your photo goes to the live wall when you send it.';

/**
 * Has this device already seen the hint? Storage that is missing or throws
 * (private mode, blocked site data, some webviews) reads as NOT seen: it is
 * one dismissible line, and showing it once per visit beats never.
 */
export function cameraHintSeen(storage: Pick<Storage, 'getItem'> | null): boolean {
  if (storage === null) return false;
  try {
    return storage.getItem(CAMERA_HINT_KEY) !== null;
  } catch {
    return false;
  }
}

/** Best effort: a failed write only means the hint may show once more. */
export function markCameraHintSeen(storage: Pick<Storage, 'setItem'> | null): void {
  if (storage === null) return;
  try {
    storage.setItem(CAMERA_HINT_KEY, '1');
  } catch {
    /* non-fatal */
  }
}

/** `localStorage`, or null where touching it throws. */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/* ── Send-off footer ─────────────────────────────────────────────────── */

/**
 * The lines under the "Sent!" screen. A platform event's eyebrow defaults to
 * the event's own name (events/runtime.ts), so printing both showed the name
 * twice. Same text (ignoring case and spacing) = one line; a host who set a
 * distinct eyebrow keeps both. Blank lines are dropped.
 */
export function sendOffFooterLines(eyebrow: string, eventName: string): string[] {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const a = eyebrow.trim();
  const b = eventName.trim();
  if (a === '') return b === '' ? [] : [b];
  if (b === '' || norm(a) === norm(b)) return [a];
  return [a, b];
}

/**
 * The one line under "Sent!" on a platform event: the host's thank-you, then
 * where the shot went, once. The old copy said "on its way to the live wall"
 * and then the host's thank-you, which often ALSO mentioned the wall (and said
 * "photo" for a video). So: keep the first sentence of the thank-you that does
 * not talk about the wall, end it with "!", and add the one wall sentence with
 * the right noun. No usable thank-you = "Thanks for celebrating!".
 */
export function sentMessage(
  thankYou: string | null | undefined,
  isVideo: boolean,
  pendingApproval: boolean,
  /** Photo AI: where the shot really is, when it is not up yet (photoAi/landing.sentLandingLine). */
  landingLine: string | null = null,
): string {
  const noun = isVideo ? 'video' : 'photo';
  const sentences = (thankYou ?? '')
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter((x) => x !== '' && !/\bwall\b/i.test(x));
  const thanks = sentences.length > 0 ? sentences[0].replace(/[.!?\s]+$/, '') + '!' : 'Thanks for celebrating!';
  return pendingApproval
    ? `${thanks} Your ${noun} joins the live wall once the hosts approve it.`
    : landingLine !== null ? `${thanks} ${landingLine}`
    : `${thanks} Your ${noun} is on the live wall.`;
}

/* ── Challenge hand-off (/challenges → booth → Sent!) ────────────────── */

/** Router state a challenge row navigates to the booth with. Only the id
 *  travels; the booth re-reads the challenge from its own loaded list, so a
 *  stale or hand-written state can never tag a post with something that is
 *  not a live challenge of this event. */
export function challengeLinkState(challengeId: string): { challengeId: string } {
  return { challengeId };
}

/** Structural minimum of a Challenge this module needs (keeps it pure). */
export interface ChallengeLike {
  id: string;
  active: boolean;
  sort_order: number;
  points?: number;
}

/**
 * The challenge to preselect when the booth opens, or null. Platform only,
 * only for an ACTIVE challenge this guest has not already completed, and
 * only when the host has challenges switched on.
 */
export function challengeFromRouterState<C extends ChallengeLike>(
  platform: boolean,
  routerState: unknown,
  challenges: readonly C[],
  completedIds: readonly string[],
  challengesOn: boolean,
): C | null {
  if (!platform || !challengesOn) return null;
  if (typeof routerState !== 'object' || routerState === null) return null;
  const id = (routerState as { challengeId?: unknown }).challengeId;
  if (typeof id !== 'string' || id === '') return null;
  if (completedIds.includes(id)) return null;
  return challenges.find((c) => c.id === id && c.active) ?? null;
}

/**
 * The next challenge to suggest after a send: the first active, not-yet-done
 * one in the host's order (ties broken by id so it is stable), never the one
 * just completed. Null when there is nothing left — the screen then
 * celebrates instead of nagging.
 */
export function nextChallenge<C extends ChallengeLike>(
  challenges: readonly C[],
  completedIds: readonly string[],
  justDoneId: string | null,
): C | null {
  const done = new Set(completedIds);
  if (justDoneId) done.add(justDoneId);
  const open = challenges
    .filter((c) => c.active && !done.has(c.id))
    .sort((a, b) => (a.sort_order - b.sort_order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return open[0] ?? null;
}

/** "+25 pts" — a missing, zero or negative value says nothing at all. */
export function pointsLabel(points: number | null | undefined): string | null {
  if (typeof points !== 'number' || !Number.isFinite(points) || points <= 0) return null;
  const n = Math.round(points);
  return `+${n} ${n === 1 ? 'pt' : 'pts'}`;
}
