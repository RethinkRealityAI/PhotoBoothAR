/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A Frame that signs the photo with the guest's FAMILY name: "Happy New Year /
 * from the / Filgianos". The Frame's art carries the greeting and a blank
 * plaque or lit board; the booth letters the family's name into that box
 * (config.lettering: token 'familyName' + box + finish).
 *
 * What the guest typed is stored as they would say it, "the Filgianos" or
 * "Dapo & Sarah", apart from their own name (session.ts familyName).
 *
 * Pure: no canvas, no DOM. Drawing is familyLetteringDraw.ts.
 */

/** A box on the Frame, as fractions of its width and height. */
export interface LetteringBox { x: number; y: number; w: number; h: number }

/** How the letters are made: raised gold, or black letters on a lit cinema board. */
export type LetteringFinish = 'gold' | 'marquee';

const FINISHES: ReadonlySet<string> = new Set<LetteringFinish>(['gold', 'marquee']);

export function parseLetteringFinish(v: unknown): LetteringFinish | null {
  return typeof v === 'string' && FINISHES.has(v) ? (v as LetteringFinish) : null;
}

/** A stored box, or null when it is not a real area inside the picture. */
export function parseLetteringBox(v: unknown): LetteringBox | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const { x, y, w, h } = v as Record<string, unknown>;
  const all = [x, y, w, h];
  if (!all.every((n): n is number => typeof n === 'number' && Number.isFinite(n))) return null;
  const b = { x, y, w, h } as LetteringBox;
  if (b.x < 0 || b.y < 0 || b.w <= 0.02 || b.h <= 0.01 || b.x + b.w > 1.0001 || b.y + b.h > 1.0001) return null;
  return b;
}

export const FAMILY_NAME_MAX = 28;
/** What the board says until a family has typed theirs. */
export const FAMILY_NAME_DEFAULT = 'All of Us';

/** The typed name without a leading "from" or "the" (the switch says those). */
export function cleanFamilyName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().replace(/^from\s+/i, '').replace(/^the\s+/i, '').slice(0, FAMILY_NAME_MAX).trim();
}

/** "the Filgianos" but "Dapo & Sarah": the first guess, the guest can switch it. */
export function guessThe(raw: string): boolean {
  if (/^\s*(from\s+)?the\s+/i.test(raw)) return true;
  const n = cleanFamilyName(raw);
  if (/&|\+|,|\band\b/i.test(n)) return /\bfamily$/i.test(n);
  return /(s|z|family|clan|crew|gang)$/i.test(n);
}

/** What is stored, and what the pill repeats back: "the Filgianos". */
export function familyLine(name: string, the: boolean): string {
  const n = cleanFamilyName(name);
  return n && the ? `the ${n}` : n;
}

/** The two lines on the Frame. Nothing typed yet reads "from / All of Us". */
export function familyWords(stored: string): { lead: string; name: string } {
  const name = cleanFamilyName(stored);
  if (!name) return { lead: 'from', name: FAMILY_NAME_DEFAULT };
  return { lead: /^\s*the\s+/i.test(stored) ? 'from the' : 'from', name };
}
