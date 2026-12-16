/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * popupCard — the pure half of the Pop-up card keepsake: a 3D folded card
 * whose occasion art pops up as it opens, signed inside by everyone who
 * contributed, in their own handwriting and ink.
 *
 * Everything here is DOM-free and deterministic (node-testable): which
 * designs are included vs showpieces, the signing inks and faces, the
 * signature style a contributor stores, and where each signature sits on the
 * card's inside panels.
 *
 * PACKAGING (Dapo, 2026-12-16, decision card "Defaults included, showpieces
 * premium"): one pop-up design per major occasion comes with every card
 * (cards are already an Event Pass / Plus feature); the other designs and the
 * foil inks are a SHOWPIECE upgrade, unlocked per card for credits. Signers
 * never pay. A locked showpiece never breaks a card: it renders as its
 * occasion's included design instead (`popupDesignFor`).
 */
import { CARD_DESIGN_IDS, type CardDesignChoice, type CardDesignId } from './cardDesigns';

/* ------------------------------------------------------------------ */
/* Occasions and designs                                               */
/* ------------------------------------------------------------------ */

export type PopupOccasionId = 'birthday' | 'wedding' | 'holiday' | 'farewell' | 'baby' | 'congrats';

export interface PopupOccasion {
  id: PopupOccasionId;
  label: string;
  /** The included pop-up design for this occasion. */
  design: CardDesignId;
}

/** Included with every card, in the order hosts see them. */
export const POPUP_OCCASIONS: readonly PopupOccasion[] = [
  { id: 'birthday', label: 'Birthday', design: 'showtime' },
  { id: 'wedding', label: 'Wedding', design: 'garden-gate' },
  { id: 'holiday', label: 'Holiday', design: 'christmas-eve' },
  { id: 'farewell', label: 'Farewell & retirement', design: 'golden-hour' },
  { id: 'baby', label: 'New baby', design: 'cloud-nine' },
  { id: 'congrats', label: 'Congrats & graduation', design: 'grand-hall' },
];

/** What a pop-up card with no design chosen wears: the birthday marquee. */
export const DEFAULT_POPUP_DESIGN: CardDesignId = 'showtime';

const INCLUDED: ReadonlySet<CardDesignId> = new Set(POPUP_OCCASIONS.map((o) => o.design));

/**
 * Every SHOWPIECE design and the included design it falls back to while the
 * card has not unlocked it. Typed as a full Record so a design added to
 * cardDesigns.ts without a fallback here goes red at typecheck (the included
 * six map to themselves).
 */
export const POPUP_FALLBACK: Readonly<Record<CardDesignId, CardDesignId>> = {
  'garden-gate': 'garden-gate',
  'balloon-bash': 'showtime',
  'gala-night': 'grand-hall',
  owambe: 'garden-gate',
  'city-lights': 'showtime',
  'moon-gate': 'golden-hour',
  'cloud-nine': 'cloud-nine',
  'grand-hall': 'grand-hall',
  'island-sunset': 'garden-gate',
  'love-notes': 'garden-gate',
  'festival-of-lights': 'christmas-eve',
  'crescent-night': 'golden-hour',
  'golden-hour': 'golden-hour',
  'jungle-party': 'showtime',
  'winter-glow': 'christmas-eve',
  'balloon-release': 'cloud-nine',
  showtime: 'showtime',
  'pop-party': 'showtime',
  'jewel-box': 'garden-gate',
  'deep-blue': 'golden-hour',
  'christmas-eve': 'christmas-eve',
  'holiday-sparkle': 'christmas-eve',
};

export type PopupDesignTier = 'included' | 'showpiece';

export function popupDesignTier(id: CardDesignId): PopupDesignTier {
  return INCLUDED.has(id) ? 'included' : 'showpiece';
}

/** Showpiece designs, in the host-facing design order. */
export const POPUP_SHOWPIECE_DESIGNS: readonly CardDesignId[] = CARD_DESIGN_IDS.filter((id) => !INCLUDED.has(id));

/** Credits that unlock every showpiece design and the foil inks on ONE card. */
export const SHOWPIECE_UNLOCK_CREDITS = 40;

/**
 * The design a pop-up card actually renders. 'none' → the default; a
 * showpiece on a card that has not unlocked it → its occasion's included
 * design, so the card always opens, beautifully, whatever was stored.
 */
export function popupDesignFor(choice: CardDesignChoice, unlocked: boolean): CardDesignId {
  if (choice === 'none') return DEFAULT_POPUP_DESIGN;
  if (unlocked || INCLUDED.has(choice)) return choice;
  return POPUP_FALLBACK[choice];
}

/* ------------------------------------------------------------------ */
/* Inks and handwriting                                                */
/* ------------------------------------------------------------------ */

export type SignInkId =
  | 'midnight'
  | 'black'
  | 'crimson'
  | 'berry'
  | 'forest'
  | 'ocean'
  | 'violet'
  | 'gold'
  | 'silver'
  | 'rose-gold';

export interface SignInk {
  id: SignInkId;
  label: string;
  hex: string;
  /** Foil: drawn with a metallic sheen; showpiece cards only. */
  foil: boolean;
}

export const SIGN_INKS: readonly SignInk[] = [
  { id: 'midnight', label: 'Midnight blue', hex: '#1B2550', foil: false },
  { id: 'black', label: 'Black', hex: '#17151F', foil: false },
  { id: 'crimson', label: 'Crimson', hex: '#B3203A', foil: false },
  { id: 'berry', label: 'Berry', hex: '#8E2C6E', foil: false },
  { id: 'forest', label: 'Forest', hex: '#1F5E3B', foil: false },
  { id: 'ocean', label: 'Ocean', hex: '#0F5F8C', foil: false },
  { id: 'violet', label: 'Violet', hex: '#5B3FA8', foil: false },
  { id: 'gold', label: 'Gold foil', hex: '#C9962E', foil: true },
  { id: 'silver', label: 'Silver foil', hex: '#9AA3AE', foil: true },
  { id: 'rose-gold', label: 'Rose gold foil', hex: '#C47A6A', foil: true },
];

export const DEFAULT_SIGN_INK: SignInkId = 'midnight';

export type SignFontId = 'caveat' | 'kalam' | 'patrick-hand' | 'permanent-marker' | 'homemade-apple' | 'sacramento';

export interface SignFont {
  id: SignFontId;
  /** Host- and signer-facing name: how it feels, not the typeface. */
  label: string;
  /** CSS font-family (self-hosted in public/fonts/fonts.css). */
  family: string;
  weight: number;
  /** Size multiplier so every face reads at the same apparent size. */
  scale: number;
}

export const SIGN_FONTS: readonly SignFont[] = [
  { id: 'caveat', label: 'Easy', family: "'Caveat', cursive", weight: 600, scale: 1.18 },
  { id: 'kalam', label: 'Friendly', family: "'Kalam', cursive", weight: 400, scale: 1 },
  { id: 'patrick-hand', label: 'Neat', family: "'Patrick Hand', cursive", weight: 400, scale: 1.08 },
  { id: 'permanent-marker', label: 'Marker', family: "'Permanent Marker', cursive", weight: 400, scale: 0.92 },
  { id: 'homemade-apple', label: 'Scrawl', family: "'Homemade Apple', cursive", weight: 400, scale: 0.8 },
  { id: 'sacramento', label: 'Script', family: "'Sacramento', cursive", weight: 400, scale: 1.45 },
];

export const DEFAULT_SIGN_FONT: SignFontId = 'caveat';

export function signInk(id: SignInkId): SignInk {
  return SIGN_INKS.find((i) => i.id === id) ?? SIGN_INKS[0];
}
export function signFont(id: SignFontId): SignFont {
  return SIGN_FONTS.find((f) => f.id === id) ?? SIGN_FONTS[0];
}

/** Inks a signer may pick on this card. */
export function availableInks(showpiece: boolean): readonly SignInk[] {
  return showpiece ? SIGN_INKS : SIGN_INKS.filter((i) => !i.foil);
}

/* ------------------------------------------------------------------ */
/* The stored signature style (card_contributions.style)               */
/* ------------------------------------------------------------------ */

/** 'type' = their words set in a handwriting face; 'ink' = drawn by hand
 *  (the drawing is the contribution's ink image). */
export type SignKind = 'type' | 'ink';

export interface SignStyle {
  v: 1;
  kind: SignKind;
  ink: SignInkId;
  font: SignFontId;
}

export const DEFAULT_SIGN_STYLE: Readonly<SignStyle> = Object.freeze({
  v: 1,
  kind: 'type',
  ink: DEFAULT_SIGN_INK,
  font: DEFAULT_SIGN_FONT,
});

const INK_IDS = new Set<string>(SIGN_INKS.map((i) => i.id));
const FONT_IDS = new Set<string>(SIGN_FONTS.map((f) => f.id));

/**
 * TOTAL parser for a stored or submitted style. Unknown or missing keys take
 * the default, so a contribution from before pop-up cards (style null) still
 * signs the card, in the default hand.
 */
export function normalizeSignStyle(raw: unknown): SignStyle {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    v: 1,
    kind: o.kind === 'ink' ? 'ink' : 'type',
    ink: typeof o.ink === 'string' && INK_IDS.has(o.ink) ? (o.ink as SignInkId) : DEFAULT_SIGN_INK,
    font: typeof o.font === 'string' && FONT_IDS.has(o.font) ? (o.font as SignFontId) : DEFAULT_SIGN_FONT,
  };
}

/**
 * A foil ink on a card that has not unlocked showpieces renders in the
 * default ink, so the card never shows a perk that was not paid for, and the
 * signer's words still read.
 */
export function effectiveInk(style: SignStyle, showpiece: boolean): SignInk {
  const ink = signInk(style.ink);
  return ink.foil && !showpiece ? signInk(DEFAULT_SIGN_INK) : ink;
}

/* ------------------------------------------------------------------ */
/* What a signer left                                                  */
/* ------------------------------------------------------------------ */

export type AttachmentKind = 'photo' | 'video' | 'voice';

/** The small icons beside a signature, in a fixed order. */
export function attachmentKinds(c: {
  mediaType: string;
  url?: string | null;
  voiceUrl?: string | null;
}): AttachmentKind[] {
  const out: AttachmentKind[] = [];
  if (c.mediaType === 'photo' && c.url) out.push('photo');
  if (c.mediaType === 'video' && c.url) out.push('video');
  if (c.voiceUrl) out.push('voice');
  return out;
}

/** Characters of a typed note written on the card; the rest is in the modal. */
export const SIGN_LINE_MAX = 110;

/**
 * The handwritten line on the card: the message clipped at a word boundary
 * with an ellipsis. `clipped` tells the card to hint there is more.
 */
export function signatureLine(message: string | null | undefined, max = SIGN_LINE_MAX): {
  line: string;
  clipped: boolean;
} {
  const text = (message ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return { line: text, clipped: false };
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  const base = (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.–—-]+$/u, '');
  return { line: `${base}…`, clipped: true };
}

/** Voice notes: recorded in the browser, capped at a minute. */
export const VOICE_MAX_SEC = 60;
export const VOICE_MAX_BYTES = 4 * 1024 * 1024;
/** A drawn signature is a small transparent PNG. */
export const INK_MAX_BYTES = 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Where each signature sits                                           */
/* ------------------------------------------------------------------ */

/**
 * Panel-local coordinates: u runs from the crease (0) to the outer edge (1),
 * v from the bottom (0) to the top (1). The pop-up stands at the crease in
 * the lower middle, so no slot sits there: two wide bands across the top,
 * then a column down the outer side.
 */
export interface SlotRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export const PANEL_SLOTS: readonly SlotRect[] = [
  { u0: 0.1, u1: 0.92, v0: 0.8, v1: 0.96 },
  { u0: 0.1, u1: 0.92, v0: 0.63, v1: 0.79 },
  { u0: 0.52, u1: 0.96, v0: 0.44, v1: 0.62 },
  { u0: 0.52, u1: 0.96, v0: 0.24, v1: 0.43 },
  { u0: 0.52, u1: 0.96, v0: 0.05, v1: 0.23 },
];

/** Signatures that fit one opening of the card (both panels). */
export const NOTES_PER_SPREAD = PANEL_SLOTS.length * 2;

export interface NotePlacement {
  /** Contribution index (into the card's ordered list). */
  index: number;
  panel: 'left' | 'right';
  /** The slot it fills. */
  slot: SlotRect;
  /** Small seeded tilt, degrees, and nudge within the slot (fraction of the slot). */
  tiltDeg: number;
  dx: number;
  dy: number;
}

export function spreadCount(n: number): number {
  return Math.max(1, Math.ceil(n / NOTES_PER_SPREAD));
}

export function spreadOf(contributionIndex: number): number {
  return Math.max(0, Math.floor(contributionIndex / NOTES_PER_SPREAD));
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
function seeded(id: string, salt: number): number {
  let h = FNV_OFFSET ^ salt;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i) & 0xff;
    h = Math.imul(h, FNV_PRIME);
  }
  return ((h >>> 0) >>> 8) / 0x1000000;
}

export const NOTE_MAX_TILT_DEG = 4;

/**
 * The placements on one spread. Reading order alternates panels (left top,
 * right top, left second, …) so a half-full card looks balanced rather than
 * all on one side. Tilt and nudge are seeded from the contribution ID, so a
 * signature lands the same way on every render and after a host reorders.
 */
export function spreadPlacements(ids: readonly string[], spread: number): NotePlacement[] {
  const start = spread * NOTES_PER_SPREAD;
  const out: NotePlacement[] = [];
  for (let k = 0; k < NOTES_PER_SPREAD; k++) {
    const index = start + k;
    if (index >= ids.length) break;
    const id = ids[index];
    out.push({
      index,
      panel: k % 2 === 0 ? 'left' : 'right',
      slot: PANEL_SLOTS[Math.floor(k / 2)],
      tiltDeg: Math.round((seeded(id, 1) * 2 - 1) * NOTE_MAX_TILT_DEG * 100) / 100,
      dx: Math.round((seeded(id, 2) * 2 - 1) * 0.04 * 1000) / 1000,
      dy: Math.round((seeded(id, 3) * 2 - 1) * 0.06 * 1000) / 1000,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The fold                                                            */
/* ------------------------------------------------------------------ */

/** Fully open: the panels sit this far apart (degrees), not flat — a real
 *  pop-up card is read slightly folded, which is what makes layers stand. */
export const OPEN_ANGLE_DEG = 160;

/**
 * Pop-up layer lift for a card opened to `openDeg`. A V-fold layer glued
 * across the crease stands up as the card opens: flat while closed, upright
 * once the card is open past ~90°. Eased so the layer "springs" at the end.
 */
export function popupLift(openDeg: number): number {
  const t = Math.max(0, Math.min(1, openDeg / OPEN_ANGLE_DEG));
  const eased = 1 - Math.pow(1 - t, 3);
  return Math.round(eased * 10000) / 10000;
}

/* ------------------------------------------------------------------ */
/* Opening choreography                                                */
/* ------------------------------------------------------------------ */

/** Seconds from "Open the card" to the last pop-up layer settling. */
export const OPEN_SECONDS = 2.2;
/** Seconds the whole open card holds before a phone eases in to read. */
export const OPEN_HOLD_SECONDS = 1.1;
/** Closing runs the same timeline backwards, this much faster. */
export const CLOSE_SPEED = 1.8;
/** Longest frame step the timeline takes, so a stalled first frame (shader
 *  compile, texture upload) slows the opening instead of skipping it. */
export const MAX_STEP_SECONDS = 1 / 20;

const FOLD_SECONDS = 1.25;
const LIFT_START = 0.72;
const LIFT_STAGGER = 0.17;
const LIFT_SECONDS = 0.7;

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** Ease-out with a small overshoot past 1, so a layer springs up and settles. */
function easeOutBack(x: number, c1 = 1.45): number {
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export interface OpenPose {
  /** 0 closed .. 1 open: the cover's swing (eased). */
  fold: number;
  /** Per pop-up layer, 0 flat .. 1 standing; briefly above 1 as it springs. */
  lift: number[];
  /** Every layer has landed. */
  done: boolean;
}

/**
 * Where everything is `t` seconds into the opening: the cover swings first
 * (eased in and out over FOLD_SECONDS), and as it passes halfway each pop-up
 * layer, back to front, springs up a beat after the one behind it with a small
 * overshoot. Closing plays the same timeline backwards.
 */
export function openPose(t: number, layers: number): OpenPose {
  const time = Math.max(0, Math.min(OPEN_SECONDS, t));
  const fold = easeInOutCubic(Math.min(1, time / FOLD_SECONDS));
  const lift: number[] = [];
  for (let i = 0; i < layers; i++) {
    const x = (time - (LIFT_START + i * LIFT_STAGGER)) / LIFT_SECONDS;
    lift.push(x <= 0 ? 0 : x >= 1 ? 1 : easeOutBack(x));
  }
  return { fold, lift, done: time >= OPEN_SECONDS };
}

/** The pop-up's stand time for layer `i` (when its spring peaks), for a sparkle burst. */
export function liftPeakSeconds(i: number): number {
  return LIFT_START + i * LIFT_STAGGER + LIFT_SECONDS * 0.55;
}

/* ------------------------------------------------------------------ */
/* Voice-note waveform                                                 */
/* ------------------------------------------------------------------ */

/**
 * Bar heights (0..1) for a voice note's waveform: the peak of each of
 * `bars` equal slices, normalised to the loudest slice so a quiet recording
 * still draws a full-height shape. Silence (or no samples) gives a flat,
 * low line rather than nothing, so the player never looks broken.
 */
export function waveformPeaks(samples: ArrayLike<number>, bars: number): number[] {
  const n = Math.max(1, Math.floor(bars));
  const len = samples.length;
  if (len === 0) return new Array<number>(n).fill(0.08);
  const out: number[] = [];
  let max = 0;
  for (let b = 0; b < n; b++) {
    const from = Math.floor((b * len) / n);
    const to = Math.max(from + 1, Math.floor(((b + 1) * len) / n));
    let peak = 0;
    for (let i = from; i < to && i < len; i++) {
      const v = Math.abs(samples[i]);
      if (v > peak) peak = v;
    }
    out.push(peak);
    if (peak > max) max = peak;
  }
  if (max <= 0) return out.map(() => 0.08);
  return out.map((p) => Math.round(Math.max(0.08, p / max) * 1000) / 1000);
}

/* ------------------------------------------------------------------ */
/* Drawn signatures                                                    */
/* ------------------------------------------------------------------ */

/**
 * The box around every drawn pixel (alpha above `threshold`) in an RGBA
 * buffer, padded by `pad` and kept inside the image. Null when nothing was
 * drawn, so an empty pad never uploads a blank image.
 */
export function inkBounds(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  pad = 0,
  threshold = 8,
): { x: number; y: number; w: number; h: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  return { x, y, w: Math.min(width, maxX + pad + 1) - x, h: Math.min(height, maxY + pad + 1) - y };
}
