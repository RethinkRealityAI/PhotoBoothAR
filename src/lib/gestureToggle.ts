/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The guest's "gestures on / off" switch in the booth's top bar — PURE (no
 * React, no DOM), so the rules and the copy are tested beside each other.
 *
 * Gesture Looks (smile → sparkles, open mouth → hearts, power-ups…) are
 * delightful until a guest wants a calm photo and every grin sets off a burst.
 * Off means: the trigger engine does not run, no "Try this" card, no bursts or
 * beams. A Look whose pieces appear ON a gesture (a `reveal` trigger) shows
 * them straight away instead, so the guest still gets the whole Look, just
 * without the surprise.
 *
 * Remembered per event for the tab (sessionStorage): a guest who switched it
 * off does not have to do it again after a reload, and a fresh visit starts
 * with the host's design (on).
 */
import type { TriggerConfig } from './studio/triggers';
import type { GestureCoach } from './gestureCoach';

export const GESTURES_OFF_KEY = 'beamwall.booth.gesturesOff.v1:';

const NO_TRIGGERS: readonly TriggerConfig[] = Object.freeze([]);

/** Storage-shaped (sessionStorage, or a stub in tests). */
type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Has this guest switched gestures off for this event in this tab? Unreadable storage = on. */
export function readGesturesOn(storage: KV | null, eventId: string): boolean {
  if (!storage || !eventId) return true;
  try {
    return storage.getItem(GESTURES_OFF_KEY + eventId) !== '1';
  } catch {
    return true;
  }
}

/** Remember the choice. Only "off" is stored; "on" clears it (the default). */
export function writeGesturesOn(storage: KV | null, eventId: string, on: boolean): void {
  if (!storage || !eventId) return;
  try {
    if (on) storage.removeItem(GESTURES_OFF_KEY + eventId);
    else storage.setItem(GESTURES_OFF_KEY + eventId, '1');
  } catch {
    /* private mode / blocked site data: the switch still works for this visit */
  }
}

/**
 * The triggers the booth should run: all of them, or none while gestures are
 * off. Returns the SAME array when on, so memoised consumers do not re-run.
 */
export function effectiveTriggers(all: TriggerConfig[], on: boolean): TriggerConfig[] {
  return on ? all : (NO_TRIGGERS as TriggerConfig[]);
}

/**
 * Should the booth show the gesture button (side rail; its card holds the
 * on/off switch)? When the Look (or the event's
 * power-ups) react to a gesture, and also whenever the guest has turned
 * gestures off, so they can always see the state and turn them back on.
 */
export function showGestureToggle(platform: boolean, hasGestures: boolean, on: boolean): boolean {
  return platform && (hasGestures || !on);
}

export interface GestureToast {
  title: string;
  line: string;
}

/**
 * What the little toast says when the switch flips. "On" names the first
 * gesture the current Look listens for, so the guest knows what to try.
 */
export function gestureToastCopy(on: boolean, coach: GestureCoach | null): GestureToast {
  if (!on) return { title: 'Gestures off', line: 'Pose freely, no surprises. Tap the hand button to bring them back.' };
  const step = coach?.steps[0];
  if (!step) return { title: 'Gestures on', line: 'Make a face for a surprise.' };
  const result = step.result.charAt(0).toLowerCase() + step.result.slice(1);
  return { title: 'Gestures on', line: `${step.doThis} ${step.glyph} and ${result}.` };
}

/** Accessible label for the switch: says what a tap will do. */
export function gestureToggleLabel(on: boolean): string {
  return on ? 'Gesture effects on. Tap to turn off' : 'Gesture effects off. Tap to turn on';
}
