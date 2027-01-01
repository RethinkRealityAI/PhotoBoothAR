/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The product funnel's event names and props, in ONE place, so every call
 * site sends the same shape and PostHog funnels never split on a typo.
 *
 *   track(...photoCaptured('video', 4200));
 *
 * Each builder returns a `[name, props]` pair that spreads straight into
 * `track()` (lib/telemetry.ts stays the single path to PostHog). PURE: no
 * telemetry import, so the node tests can pin every shape.
 *
 * PRIVACY: props are counts, durations, enums and short machine codes only.
 * Nothing here takes a name, an email, a message or a URL, and every free
 * string goes through `safeCode`, which cannot carry an address (no `@`, no
 * `.`), so a caller passing the wrong value still sends nothing personal.
 */

/** Guest side. */
export const GUEST_FUNNEL = [
  'photo_captured',
  'post_send_started',
  'post_sent',
  'post_send_failed',
  'capture_downloaded',
  'capture_shared',
  'album_optin_shown',
  'album_optin_submitted',
  'post_handoff_opened',
  'keep_offered',
  'keep_started',
  'keep_saved',
] as const;

/** Host side. */
export const HOST_FUNNEL = [
  'host_signed_up',
  'event_created',
  'event_went_live',
  'checkout_started',
  'checkout_returned',
] as const;

export type FunnelEventName = (typeof GUEST_FUNNEL)[number] | (typeof HOST_FUNNEL)[number];
export type FunnelProps = Record<string, string | number | boolean>;
export type FunnelCall = readonly [FunnelEventName, FunnelProps];

/** What the shutter produced. A strip is several photos composed into one. */
export type FunnelMedia = 'photo' | 'video' | 'strip';
/** Where the album email offer was shown. */
export type OptInSurface = 'sent' | 'welcome' | 'me' | 'handoff';
/** How a guest kept a capture: a plain download, or iPhone's press-and-hold view. */
export type DownloadMethod = 'file' | 'hold';
export type ShareMethod = 'share_sheet';

const CODE_MAX = 40;

/**
 * A short machine code, or 'other'. Lower-case letters, digits and `_` only —
 * an email, a name with spaces or a URL can never pass, so nothing personal
 * rides an error code by accident.
 */
export function safeCode(raw: unknown): string {
  if (typeof raw !== 'string') return 'other';
  const v = raw.trim().toLowerCase();
  if (v === '' || v.length > CODE_MAX || !/^[a-z0-9_]+$/.test(v)) return 'other';
  return v;
}

/** A whole, non-negative millisecond count, or null when it is not a number. */
export function safeMs(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return Math.max(0, Math.round(raw));
}

export function photoCaptured(media: FunnelMedia, durationMs?: number | null): FunnelCall {
  const ms = media === 'video' ? safeMs(durationMs) : null;
  return ['photo_captured', ms === null ? { media } : { media, duration_ms: ms }];
}

export function postSendStarted(media: FunnelMedia): FunnelCall {
  return ['post_send_started', { media }];
}

export function postSent(media: FunnelMedia, ms: number, pendingApproval = false): FunnelCall {
  return ['post_sent', { media, ms: safeMs(ms) ?? 0, pending_approval: pendingApproval }];
}

export function postSendFailed(code: unknown, media: FunnelMedia): FunnelCall {
  return ['post_send_failed', { code: safeCode(code), media }];
}

export function captureDownloaded(media: FunnelMedia, method: DownloadMethod): FunnelCall {
  return ['capture_downloaded', { media, method }];
}

export function captureShared(media: FunnelMedia, method: ShareMethod): FunnelCall {
  return ['capture_shared', { media, method }];
}

export function albumOptinShown(surface: OptInSurface): FunnelCall {
  return ['album_optin_shown', { surface }];
}

export function albumOptinSubmitted(surface: OptInSurface, ok: boolean, error?: string | null): FunnelCall {
  return ['album_optin_submitted', ok || error === undefined || error === null
    ? { surface, ok }
    : { surface, ok, error: safeCode(error) }];
}

/** The "scan to get this photo" page opened, and what it found. */
export type HandoffState = 'ready' | 'missing' | 'failed';
export function postHandoffOpened(state: HandoffState): FunnelCall {
  return ['post_handoff_opened', { state }];
}

/** "Keep in my account" on My photos: shown, tapped while signed out, and done. */
export function keepOffered(signedIn: boolean): FunnelCall {
  return ['keep_offered', { signed_in: signedIn }];
}
export function keepStarted(): FunnelCall {
  return ['keep_started', {}];
}
/** event = the card · signin = on arriving from sign-in · asked = "Are these yours?" */
export function keepSaved(how: 'event' | 'signin' | 'asked', ok: boolean, saved: number, taken: number): FunnelCall {
  return ['keep_saved', { how, ok, saved, taken }];
}

export function hostSignedUp(method: 'email'): FunnelCall {
  return ['host_signed_up', { method }];
}

/** `template` is the event type the host picked (wedding, birthday…). */
export function eventCreated(template?: string | null): FunnelCall {
  return ['event_created', template === undefined || template === null || template === ''
    ? {}
    : { template: safeCode(template) }];
}

export function eventWentLive(): FunnelCall {
  return ['event_went_live', {}];
}

export function checkoutStarted(kind: string): FunnelCall {
  return ['checkout_started', { kind: safeCode(kind) }];
}

export function checkoutReturned(status: 'success' | 'cancelled', scope: string): FunnelCall {
  return ['checkout_returned', { status, scope: safeCode(scope) }];
}
