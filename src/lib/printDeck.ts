/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What the front door's deck of prints holds (welcome page and booth splash,
 * components/theme/PrintDeck): finished photos from THIS event's booth, the
 * opening Look first. Never a guest's photo from the wall (Dapo, 2026-11-23),
 * unless we put it there by hand for its owner (`events.config.deck`).
 *
 * Pure: no React, no DOM.
 */
import type { Experience } from '../types';
import type { BoothScreen } from './scenePage';
import { resolveSceneImageUrl } from './sceneThemes';

export interface Print {
  id: string;
  photo: string;
  /** Frame art drawn over the photo. */
  frame?: string;
  /** A silent clip that plays while this print is in front; `photo` is its
   *  first picture, shown until the clip runs. */
  video?: string;
}

/** One in front, one each side, and at most two waiting behind. */
export const MAX_PRINTS = 5;
/** Frame art is the heavy part of a print, so fewer of those. */
export const MAX_FRAMED_PRINTS = 3;

/** Finished booth Looks for an event with no Frame and no photos of its own. */
export const SAMPLE_PRINTS: readonly string[] = ['/starters/soft-portrait.webp', '/starters/game-day.webp'];

/**
 * Finished prints chosen by hand (events.config.deck): booth photos and clips
 * with their Frame already in the picture, so nothing is drawn over them.
 * They replace the whole deck. `[{ photo, video? }]`, front one first; URLs
 * are checked like scene images and a print without a good photo is dropped.
 */
export function normalizeDeck(raw: unknown): Print[] {
  if (!Array.isArray(raw)) return [];
  const out: Print[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const { photo: p, video: v } = item as { photo?: unknown; video?: unknown };
    const photo = resolveSceneImageUrl(p);
    if (!photo || out.some((o) => o.photo === photo)) continue;
    const video = resolveSceneImageUrl(v);
    out.push({ id: photo, photo, ...(video ? { video } : {}) });
    if (out.length === MAX_PRINTS) break;
  }
  return out;
}

/** The art that stands for a Frame outside the booth. A family-name Frame is a
 *  blank plaque until the booth letters it, so its tile picture (the same art,
 *  lettered with a sample) stands in. */
export function frameShowUrl(e: Experience): string | null | undefined {
  return e.config?.lettering?.token === 'familyName' && e.thumbnail_url ? e.thumbnail_url : e.asset_url;
}

/** The event's own Frame art, in booth order. Built-in (`data:`) Frames are
 *  skipped: that shared set carries other events' artwork. */
export function ownFrameUrls(catalog: readonly Experience[]): string[] {
  const out: string[] = [];
  for (const e of catalog) {
    const u = frameShowUrl(e);
    if (e.kind !== 'border' || typeof u !== 'string') continue;
    if (!u.startsWith('https://') && !/^\/(?!\/)/.test(u)) continue;
    if (!out.includes(u)) out.push(u);
  }
  return out;
}

/**
 * The prints, front one first. `screen` is the booth's opening shot; behind it:
 *  - the honouree's own photos in the event's Frames, when the host gave us several;
 *  - else their one photo in the event's other Frames;
 *  - else other party guests (`people`) in the event's Frames;
 *  - else, with no Frame at all, two finished sample Looks.
 */
export function deckPrints({ screen, frames, own, splash = [], people }: {
  screen: BoothScreen;
  frames: readonly string[];
  /** The guest of honour's photo (scenePage.honoureePhoto). */
  own?: string;
  splash?: readonly string[];
  people: readonly string[];
}): Print[] {
  const front: Print = { id: 'front', photo: screen.photo, frame: screen.frame };
  const others = frames.filter((f) => f !== screen.frame);
  let rest: Print[];
  if (splash.length > 0) {
    // At most MAX_FRAMED_PRINTS different Frames, so no more art than that to load.
    const pool = [...others.slice(0, MAX_FRAMED_PRINTS - 1), ...(screen.frame ? [screen.frame] : [])];
    rest = splash.filter((p) => p !== screen.photo).map((photo, i) => (
      pool.length > 0 ? { id: photo, photo, frame: pool[i % pool.length] } : { id: photo, photo }
    ));
  } else if (own) {
    rest = others.slice(0, MAX_FRAMED_PRINTS - 1).map((frame) => ({ id: frame, photo: own, frame }));
  } else if (screen.frame) {
    const pool = others.length > 0 ? others : [screen.frame];
    rest = people.slice(0, MAX_FRAMED_PRINTS - 1).map((photo, i) => ({ id: photo, photo, frame: pool[i % pool.length] }));
  } else {
    rest = SAMPLE_PRINTS.map((photo) => ({ id: photo, photo }));
  }
  return [front, ...rest].slice(0, MAX_PRINTS);
}

export type PrintSlot = 'front' | 'right' | 'left' | 'back';

/** Where print `i` sits while `active` is in front. */
export function printSlot(i: number, active: number, n: number): PrintSlot {
  if (n <= 1) return 'front';
  const rel = (((i - active) % n) + n) % n;
  if (rel === 0) return 'front';
  if (rel === 1) return 'right';
  return rel === n - 1 ? 'left' : 'back';
}

/** How far an event's name steps down in size on the front door: 0 = the
 *  largest, 2 = the smallest. One long word ("#ForeverWeDO") cannot wrap, so
 *  it counts as a longer name. */
export function frontNameTier(name: string): 0 | 1 | 2 {
  const words = name.trim().split(/\s+/);
  const n = Math.max(name.trim().length, Math.max(...words.map((w) => w.length)) > 10 ? 21 : 0);
  return n > 28 ? 2 : n > 20 ? 1 : 0;
}
