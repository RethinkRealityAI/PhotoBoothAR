/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Photo AI, the edits people make by hand: the platform's list of chosen
 * events and daily limit, and the words of a trip story. Pure.
 */
import { mapHref } from '../guestFlow';
import type { PhotoAiPlatform, TripStory } from './spec';

export function withEvent(p: PhotoAiPlatform, slug: string, on: boolean): PhotoAiPlatform {
  const rest = p.events.filter((s) => s !== slug);
  return { ...p, events: on ? [...rest, slug] : rest };
}

export const DAILY_MAX_LIMIT = 1_000_000;

/** A whole number of AI calls, or null for anything else. 0 is allowed: photos go up unchecked. */
export function readDailyMax(text: string): number | null {
  const clean = text.replace(/[\s,]/g, '');
  if (!/^\d{1,7}$/.test(clean)) return null;
  const n = Number(clean);
  return n <= DAILY_MAX_LIMIT ? n : null;
}

/** The map, opened on that day's story. */
export function storyHref(mapId: string, day: string): string {
  return `${mapHref(mapId)}?story=${encodeURIComponent(day)}`;
}

// ── Editing a story ─────────────────────────────────────────────────────────

/** The same lengths the writer keeps to (photo-ai/story.ts readStory), so an edit fits the page. */
export const STORY_LIMITS = { title: 80, intro: 300, stop: 400, closing: 300 } as const;

export interface StoryDraft { title: string; body: TripStory['body'] }

/** The story in pages, one on screen at a time. `stop` is the index in body.stops. */
export type StoryPage = { id: string; label: string; stop: number | null };

export function storyPages(body: TripStory['body']): StoryPage[] {
  return [
    { id: 'opening', label: 'Opening', stop: null },
    ...body.stops.map((s, i) => ({ id: `stop-${i}`, label: s.place || `Stop ${i + 1}`, stop: i })),
    { id: 'closing', label: 'Ending', stop: null },
  ];
}

/** Tidied and ready to save, or the page that still needs words. */
export function finishStory(draft: StoryDraft): { ok: true; value: StoryDraft } | { ok: false; page: string; problem: string } {
  const tidy = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);
  const title = tidy(draft.title, STORY_LIMITS.title);
  if (title === '') return { ok: false, page: 'opening', problem: 'Give the day a title.' };
  const stops = draft.body.stops.map((s) => ({ ...s, text: tidy(s.text, STORY_LIMITS.stop) }));
  const empty = stops.findIndex((s) => s.text === '');
  if (empty >= 0) return { ok: false, page: `stop-${empty}`, problem: `Write a line for ${stops[empty].place || 'this stop'}.` };
  return {
    ok: true,
    value: {
      title,
      body: { intro: tidy(draft.body.intro, STORY_LIMITS.intro), stops, closing: tidy(draft.body.closing, STORY_LIMITS.closing) },
    },
  };
}

export function sameStory(a: StoryDraft, b: StoryDraft): boolean {
  return a.title === b.title && JSON.stringify(a.body) === JSON.stringify(b.body);
}
