/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Photo AI, what the host's screens decide. Pure: where a guest's photo stands
 * right now, what the dashboard says, and why a switch that is on may still do
 * nothing. "Checking" and "held" come from the database (lib/photoAi/client);
 * a photo that is simply not approved waits for the host.
 */
import type { PhotoAiFeature } from './spec';

export type Standing =
  /** On the wall or the map. */
  | 'live'
  | 'hidden'
  /** The safety check held it back. */
  | 'held'
  /** The check is looking at it now; it moves on by itself. */
  | 'checking'
  /** Waits for the host's yes ("Approve first"). */
  | 'approval';

export interface OpenChecks {
  held: ReadonlySet<string>;
  checking: ReadonlySet<string>;
}

export const NO_CHECKS: OpenChecks = { held: new Set(), checking: new Set() };

export function standingOf(post: { id: string; approved: boolean; hidden: boolean }, checks: OpenChecks = NO_CHECKS): Standing {
  if (post.hidden) return 'hidden';
  if (post.approved) return 'live';
  if (checks.held.has(post.id)) return 'held';
  if (checks.checking.has(post.id)) return 'checking';
  return 'approval';
}

export const STANDING_LABEL: Record<Standing, string> = {
  live: 'Visible',
  hidden: 'Hidden',
  held: 'Held back',
  checking: 'Being checked',
  approval: 'Waiting',
};

/** "1 photo is waiting for you" */
export function waitingLine(n: number): string {
  return n === 1 ? '1 photo is waiting for you' : `${n} photos are waiting for you`;
}

/** What the dashboard shows: held photos always speak up, the hello only until it is dismissed. */
export function dashboardNote(s: { offered: boolean; dismissed: boolean; waiting: number }): 'waiting' | 'hello' | null {
  if (s.waiting > 0) return 'waiting';
  return s.offered && !s.dismissed ? 'hello' : null;
}

export const helloKey = (slug: string): string => `beamwall.photoAi.hello:${slug}`;

/**
 * Why a feature is not running although nobody switched it off here.
 * 'no_map' = Trip story without a map; 'elsewhere' = the photos go to another
 * event's map, so its host has the stories; 'paused' = off for the platform.
 */
export function whyNot(
  feature: PhotoAiFeature,
  s: { hostOn: boolean; effective: boolean; mapEnabled: boolean; mapWall?: string | null },
): 'no_map' | 'elsewhere' | 'paused' | null {
  if (feature === 'story' && !s.mapEnabled) return 'no_map';
  if (feature === 'story' && s.mapWall) return 'elsewhere';
  return s.hostOn && !s.effective ? 'paused' : null;
}
