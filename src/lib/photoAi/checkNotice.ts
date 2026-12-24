/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What a guest is told before they send, when Photo AI looks at new photos:
 * one line by the button, and the three points behind it. Only what is really
 * switched on for this event is named. No React.
 */
import type { PhotoAiFeatures } from './spec';

export interface CheckNotice {
  line: string;
  points: readonly string[];
}

/** Null = nothing looks at the photo, so there is nothing to say. */
export function checkNotice(f: PhotoAiFeatures, noun: 'photo' | 'video' | 'photos' = 'photo'): CheckNotice | null {
  if (!f.safety && !f.search && !f.highlights && !f.captions) return null;
  const many = noun === 'photos';
  const it = many ? 'them' : 'it';
  const photo = `your ${noun}`;
  const jobs = [
    ...(f.safety ? [`makes sure ${many ? 'they suit' : 'it suits'} a family screen`] : []),
    ...(f.highlights ? ['helps pick the best shots for the album'] : []),
    ...(f.search ? [`notes what is in ${it}, like beach or cake, so people can find ${it}`] : []),
    ...(f.captions && !f.safety && !f.search && !f.highlights ? ['thinks up caption ideas for you'] : []),
  ];
  const listed = jobs.length === 1 ? jobs[0] : `${jobs.slice(0, -1).join(', ')} and ${jobs[jobs.length - 1]}`;
  return {
    line: f.safety ? `An AI check looks at ${photo} first` : `An AI takes a quick look at ${photo}`,
    points: [
      `Google’s Gemini looks at ${photo} for a couple of seconds.`,
      `It ${listed}.`,
      `It never recognises who is in ${it}.`,
    ],
  };
}
