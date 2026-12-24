/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Suggest a caption": what the little panel shows at each moment, and the
 * words for everything that can go wrong. An answer that never comes must never
 * stand between a guest and Send, so a problem is one quiet line. No React.
 */

/** The booth's own limit for a guest's message (and the server's, CAPTION_MAX). */
export const MESSAGE_MAX = 100;

export interface IdeasState {
  phase: 'idle' | 'thinking' | 'shown';
  ideas: readonly string[];
  /** Why there are no new ideas; '' = nothing to say. */
  note: string;
  /** Counts the asks, so an answer to an older one is dropped. */
  ask: number;
}

export const NO_IDEAS: IdeasState = { phase: 'idle', ideas: [], note: '', ask: 0 };

/** The guest tapped. Ideas already on screen make room for the new ones. */
export function askIdeas(s: IdeasState): IdeasState {
  return s.phase === 'thinking' ? s : { phase: 'thinking', ideas: s.ideas, note: '', ask: s.ask + 1 };
}

/** The answer to ask number `ask`. Without new ideas the old ones come back, with a line. */
export function answerIdeas(s: IdeasState, ask: number, res: { ok: true; value: readonly string[] } | { ok: false; error: string }): IdeasState {
  if (s.phase !== 'thinking' || s.ask !== ask) return s;
  if (res.ok === true && res.value.length > 0) return { ...s, phase: 'shown', ideas: res.value.map((c) => c.slice(0, MESSAGE_MAX)), note: '' };
  return { ...s, phase: 'shown', note: noIdeasLine(res.ok === true ? 'empty' : res.error) };
}

export function noIdeasLine(error: string): string {
  return error === 'rate_limited'
    ? 'That was a lot of ideas! Try again later, or write your own.'
    : 'No ideas this time. Your own words are the best ones.';
}

/** The button's words. */
export function ideasButton(s: IdeasState): string {
  if (s.phase === 'thinking') return 'Finding words…';
  return s.ideas.length > 0 ? 'New ideas' : 'Suggest a caption';
}

/** Words for each answer `editCaption` can give in My photos. */
export function captionErrorLine(error: string, hasIdeas: boolean): string {
  switch (error) {
    case 'not_suitable': return 'That one may not suit a family screen. Try other words.';
    case 'host_approves': return hasIdeas
      ? 'This host reads new captions first, so your own words cannot change now. The ideas here still can.'
      : 'This host reads captions before they show, so this one cannot change now.';
    case 'held': return 'The host is taking a look at this one. You can edit it once it is up.';
    case 'rate_limited': return 'You have changed this one a lot. Try again in an hour.';
    case 'off': return 'Captions cannot be changed at this event right now.';
    case 'network': return 'We could not reach the event. Your words are still here, so try again.';
    default: return 'That did not save. Please try again.';
  }
}

/** Where the guest's own photo stands, for My photos. Null = on the wall, nothing to say. */
export function ownPhotoLine(p: { status: string; approved: boolean } | null): string | null {
  if (p === null || p.approved) return null;
  switch (p.status) {
    case 'flagged': return 'The host is taking a look';
    case 'checking': return 'Up in a moment';
    default: return 'Waiting for the host';
  }
}

/** Where a photo was taken, as one line for the caption writer. */
export function placeLine(p: { place: string; city: string; country: string } | null): string {
  if (p === null) return '';
  const parts = [p.place, p.city, p.country].map((s) => s.trim()).filter((s) => s !== '');
  return parts.filter((s, i) => parts.indexOf(s) === i).join(', ').slice(0, 120);
}
