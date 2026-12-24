/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * How the booth tells guests that a Look reacts to them WITHOUT covering the
 * picture — PURE (no React, no DOM).
 *
 * The "Try this" card used to open by itself on every Look with different
 * gestures (Dapo, Dec 24 2026: "a bit distracting and annoying"). Now:
 *  - one note per event per device says some Looks react and shows the hand
 *    button to look for;
 *  - picking a Look that brings its own gestures makes that button glow;
 *  - a one-line nudge ("Smile big for a surprise") fades in and out, once per
 *    gesture per visit;
 *  - the card opens only when the guest taps the button (or the nudge).
 */
import { coachResult, type CoachStep, type GestureCoach } from './gestureCoach';
import type { TriggerSource } from './studio/triggers';

type KV = Pick<Storage, 'getItem' | 'setItem'>;

/** How long the one-time note stays up on its own, ms. */
export const GESTURE_NOTE_MS = 8000;
/** A Look has to stay on this long before its nudge shows (swiping through the row stays quiet). */
export const GESTURE_NUDGE_SETTLE_MS = 900;
/** How long the nudge stays up, ms. */
export const GESTURE_NUDGE_MS = 3600;
/** How long the hand button glows, ms (three pulses, see `.gesture-glow`). */
export const GESTURE_GLOW_MS = 4800;

export function gestureNoteKey(eventId: string): string {
  return `beamwall.booth.gestureNote.v1.${eventId}`;
}

/** Storage missing or throwing reads as NOT seen: one short note per visit beats never. */
export function gestureNoteSeen(storage: KV | null, eventId: string): boolean {
  if (storage === null) return false;
  try {
    return storage.getItem(gestureNoteKey(eventId)) !== null;
  } catch {
    return false;
  }
}

export function markGestureNoteSeen(storage: KV | null, eventId: string): void {
  if (storage === null) return;
  try {
    storage.setItem(gestureNoteKey(eventId), '1');
  } catch {
    /* non-fatal: the note may show once more */
  }
}

export interface GestureNudge {
  source: TriggerSource;
  glyph: string;
  text: string;
}

/**
 * The nudge for the Look that is on: its first gesture this guest has not been
 * nudged about (or done) yet, or null when they know them all. Keeps the
 * result a surprise; the card names it. Changing Frame is a control, not a
 * surprise, so that one says what it does.
 */
export function gestureNudge(coach: GestureCoach | null, known: ReadonlySet<TriggerSource>): GestureNudge | null {
  const step: CoachStep | undefined = coach?.steps.find((s) => !known.has(s.source));
  if (!step) return null;
  const why = step.result === coachResult({ type: 'nextFrame' }) ? 'to change Frame' : 'for a surprise';
  return { source: step.source, glyph: step.glyph, text: `${step.doThis} ${why}` };
}

/** Did this change of Looks bring in a Look that reacts? (Taking one off does not count.) */
export function bringsGestures(before: readonly string[], after: readonly string[]): boolean {
  return after.some((id) => !before.includes(id));
}
