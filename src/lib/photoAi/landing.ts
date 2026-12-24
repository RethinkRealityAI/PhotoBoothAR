/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Where a photo a guest has just sent really is: on the wall or map, still being
 * looked at by Photo AI (2 to 3 seconds as a rule), or waiting for the host.
 * The rule is the server's (docs/PHOTO-AI.md); this decides when to ask again
 * and what the guest is told. Nobody is ever told why a photo waits.
 * No React, no Supabase.
 */
import { anyPhotoAi, type PhotoAiFeatures } from './spec';

/**
 * 'up' = on the wall or map · 'checking' = the look is under way ·
 * 'held' = the host decides · 'late' = we stopped asking without an answer.
 */
export type Landing = 'up' | 'checking' | 'held' | 'late';

/** What the server says about the photo (client.PhotoIdeas). */
export interface LandingAnswer {
  status: 'none' | 'checking' | 'ok' | 'flagged' | 'skipped';
  approved: boolean;
}

/** Waits before each look, in ms. A minute in all; a check never takes longer (photo_ai_sweep). */
export const LOOK_WAITS_MS: readonly number[] = [2500, 3000, 5000, 8000, 8000, 8000, 8000, 8000, 8000];

/** Null = no answer (bad connection): ask again later. */
export function readLanding(answer: LandingAnswer | null): Landing {
  if (answer === null) return 'checking';
  // The host may have said yes already, whatever the check thought.
  if (answer.approved) return 'up';
  return answer.status === 'checking' ? 'checking' : 'held';
}

/**
 * Is this photo out of sight until the look is done? `checking` comes with the
 * submit answer. Without the safety check the look only adds search words and
 * highlights: the photo is up already. Features we could not read = assume it waits.
 */
export function waitsForCheck(checking: boolean | undefined, features: PhotoAiFeatures): boolean {
  return checking === true && (features.safety || !anyPhotoAi(features));
}

/** Asks where the photo is until it settles, and says so once. Returns the way to stop. */
export function followLanding(look: () => Promise<LandingAnswer | null>, settled: (l: Landing) => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = (i: number) => {
    if (i >= LOOK_WAITS_MS.length) { settled('late'); return; }
    timer = setTimeout(() => {
      void look().catch(() => null).then((answer) => {
        if (stopped) return;
        const l = readLanding(answer);
        if (l === 'checking') next(i + 1);
        else settled(l);
      });
    }, LOOK_WAITS_MS[i]);
  };
  next(0);
  return () => { stopped = true; clearTimeout(timer); };
}

export const HELD_LINE = 'The host will take a look at this one first.';

/** Second sentence of the Sent screen while Photo AI is part of the story. Null = the usual words are true. */
export function sentLandingLine(l: Landing, isVideo: boolean, where: 'wall' | 'map'): string | null {
  const noun = isVideo ? 'video' : 'photo';
  const place = where === 'map' ? 'the map' : 'the live wall';
  switch (l) {
    case 'up': return null;
    case 'checking': return `Your ${noun} lands on ${place} in a moment.`;
    case 'held': return HELD_LINE;
    case 'late': return `Your ${noun} shows on ${place} as soon as it has been checked.`;
  }
}

/** A batch from the upload page: how many are up, on their way, or with the host. */
export interface BatchLanding { up: number; coming: number; held: number }

export function batchLanding(all: readonly Landing[]): BatchLanding {
  const count = (...which: Landing[]) => all.filter((l) => which.includes(l)).length;
  return { up: count('up'), coming: count('checking', 'late'), held: count('held') };
}

/** Beamy's line, the title and the sentence of the upload page's last step. Null = everything is up. */
export function batchWords(b: BatchLanding): { beamy: string; title: string; line: string } | null {
  const many = b.up + b.coming + b.held > 1;
  if (b.coming > 0) {
    return {
      beamy: many ? 'Your shots are on their way!' : 'Your shot is on its way!',
      title: 'On the way',
      line: b.up > 0
        ? `${b.up} on the wall, ${b.coming} landing in a moment.`
        : `${many ? 'They land' : 'It lands'} on the wall in a moment.`,
    };
  }
  if (b.held === 0) return null;
  const waiting = many ? `The host will take a look at ${b.held === 1 ? 'one of them' : `${b.held} of them`} first.` : HELD_LINE;
  return b.up > 0
    ? { beamy: 'Your shots are up on the wall!', title: 'On the wall', line: `${b.up} ${b.up === 1 ? 'is' : 'are'} live. ${waiting}` }
    : { beamy: many ? 'Got them, thank you!' : 'Got it, thank you!', title: 'Sent', line: many ? 'The host will take a look at these first.' : waiting };
}
