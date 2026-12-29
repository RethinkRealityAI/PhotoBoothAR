/**
 * Decorate mode: the pieces a guest can place in the room and paint, and the
 * stamps they can press onto them. Pure data + pure helpers (node-tested).
 *
 * A guest picks a piece from the booth's Decor tab. That opens the AR page
 * (`?ar=decor:<pieceId>`, lib/world/arSession.ts), where 8th Wall's floor
 * tracking puts the piece on the floor and the guest sprays, brushes, stamps
 * or erases it (components/booth/DecorStage.tsx, lib/decor/painter.ts). The
 * shutter, timer and review are the booth's own.
 *
 * The models are CC0 photo-scans from Poly Haven (polyhaven.com, no
 * attribution required, credited on /licences anyway). Each GLB carries a
 * second UV set (TEXCOORD_1) that is a non-overlapping atlas over all its
 * parts, made offline with xatlas: the painter draws into that atlas, so
 * paint never lands twice where a model reuses texture space.
 *
 * Which events get which pieces is a per-event switch, `events.config.decor`
 * = `{ sets: ['foreverwedo'] }`. A set can hold the couple's own stamps, so a
 * set never shows anywhere it was not switched on.
 */
import type { Experience } from '../../types';
import { isWorldLook, worldLookArSet, worldLookCharacter, worldLookFrameUrl } from '../world/worldLooks';
import { STANDEE_HEIGHT_M } from '../world/placement';

export interface DecorPiece {
  id: string;
  name: string;
  /** GLB under /public (base on the floor, centred, metres, TEXCOORD_1 atlas). */
  url: string;
  thumb: string;
  /** Height it stands at when first placed (m); pinch takes it 0.5x to 2x. */
  h: number;
  /** One line for the intro card. */
  blurb: string;
  /** A standing AR Frame, not a model: `url` is the frame's art (a board, never painted). */
  frame?: boolean;
}

export interface DecorStamp {
  id: string;
  name: string;
  url: string;
}

export interface DecorSet {
  id: string;
  pieces: readonly string[];
  stamps: readonly DecorStamp[];
  /** Spray colours that lead the palette (the event's own colours follow). */
  colors: readonly string[];
}

const M = '/decor/models/';
const T = '/decor/thumbs/';

export const DECOR_PIECES: readonly DecorPiece[] = [
  { id: 'conch-shell', name: 'Giant Conch', url: `${M}conch-shell.glb`, thumb: `${T}conch-shell.webp`, h: 0.22, blurb: 'A Caribbean queen conch, blown up' },
  { id: 'celebration-cake', name: 'Party Cake', url: `${M}celebration-cake.glb`, thumb: `${T}celebration-cake.webp`, h: 0.22, blurb: 'Strawberries on top, paint the rest' },
  { id: 'brass-goblets', name: 'Toast Goblets', url: `${M}brass-goblets.glb`, thumb: `${T}brass-goblets.webp`, h: 0.6, blurb: 'Three brass goblets for a toast' },
  { id: 'candle-trio', name: 'Candlelight', url: `${M}candle-trio.glb`, thumb: `${T}candle-trio.webp`, h: 0.84, blurb: 'Brass candleholders, lit' },
  { id: 'island-lantern', name: 'Island Lantern', url: `${M}island-lantern.glb`, thumb: `${T}island-lantern.webp`, h: 0.7, blurb: 'A wooden lantern for the evening' },
  { id: 'marble-bust', name: 'Marble Bust', url: `${M}marble-bust.glb`, thumb: `${T}marble-bust.webp`, h: 0.7, blurb: 'A blank marble canvas. Make it fabulous' },
  { id: 'treasure-chest', name: 'Treasure Chest', url: `${M}treasure-chest.glb`, thumb: `${T}treasure-chest.webp`, h: 0.62, blurb: 'Island treasure, ready for gold' },
  { id: 'ukulele', name: 'Ukulele', url: `${M}ukulele.glb`, thumb: `${T}ukulele.webp`, h: 0.9, blurb: 'Strum-sized or stage-sized' },
  { id: 'ceramic-vase', name: 'Ceramic Vase', url: `${M}ceramic-vase.glb`, thumb: `${T}ceramic-vase.webp`, h: 0.6, blurb: 'An antique vase to repaint' },
  { id: 'bronze-whale', name: 'Bronze Whale', url: `${M}bronze-whale.glb`, thumb: `${T}bronze-whale.webp`, h: 1.0, blurb: 'A leaping whale from the sea' },
  // Occasion pieces (Wedding, Birthday, Holiday, New Year). CC0 from Poly Haven
  // and BlenderKit (cc_zero only); source page, author and any change we made
  // per piece: scripts/decor/occasion-sources.json.
  { id: 'ornate-mirror', name: 'Ornate Mirror', url: `${M}ornate-mirror.glb`, thumb: `${T}ornate-mirror.webp`, h: 0.75, blurb: 'A gilded mirror for the aisle' },
  { id: 'trumpet-vase', name: 'Brass Trumpet Vase', url: `${M}trumpet-vase.glb`, thumb: `${T}trumpet-vase.webp`, h: 0.7, blurb: 'Tall, polished and ready for flowers' },
  { id: 'engraved-urn', name: 'Engraved Urn', url: `${M}engraved-urn.glb`, thumb: `${T}engraved-urn.webp`, h: 0.5, blurb: 'Hand-chased brass, an heirloom look' },
  { id: 'high-tea-set', name: 'High Tea', url: `${M}high-tea-set.glb`, thumb: `${T}high-tea-set.webp`, h: 0.22, blurb: 'Teapot, cups and saucers in fine china' },
  { id: 'champagne-bottle', name: 'Champagne', url: `${M}champagne-bottle.glb`, thumb: `${T}champagne-bottle.webp`, h: 0.6, blurb: 'Pop it for the toast' },
  { id: 'gilded-lantern', name: 'Gilded Lantern', url: `${M}gilded-lantern.glb`, thumb: `${T}gilded-lantern.webp`, h: 0.6, blurb: 'Gold filigree, candle glowing' },
  { id: 'chamberstick', name: 'Chamberstick', url: `${M}chamberstick.glb`, thumb: `${T}chamberstick.webp`, h: 0.35, blurb: 'A brass candle holder, lit for the night' },
  { id: 'garden-lantern', name: 'Garden Lantern', url: `${M}garden-lantern.glb`, thumb: `${T}garden-lantern.webp`, h: 1.6, blurb: 'A paper lantern on a cedar post' },
  { id: 'potted-greenery', name: 'Potted Greenery', url: `${M}potted-greenery.glb`, thumb: `${T}potted-greenery.webp`, h: 0.85, blurb: 'Lush leaves in a terracotta pot' },
  { id: 'pocket-watch', name: 'Pocket Watch', url: `${M}pocket-watch.glb`, thumb: `${T}pocket-watch.webp`, h: 0.4, blurb: 'Something old, supersized' },
  { id: 'party-gift', name: 'Party Gift', url: `${M}party-gift.glb`, thumb: `${T}party-gift.webp`, h: 0.45, blurb: 'Wrapped and ready to unwrap' },
  { id: 'birthday-gift', name: 'Blue Gift', url: `${M}birthday-gift.glb`, thumb: `${T}birthday-gift.webp`, h: 0.45, blurb: 'A big blue present with a silver bow' },
  { id: 'frosted-cake', name: 'Frosted Cake', url: `${M}frosted-cake.glb`, thumb: `${T}frosted-cake.webp`, h: 0.3, blurb: 'Cream cheese frosting, crumbs on top' },
  { id: 'penguin-pal', name: 'Penguin Pal', url: `${M}penguin-pal.glb`, thumb: `${T}penguin-pal.webp`, h: 0.6, blurb: 'Rosy cheeks, ready for a hug' },
  { id: 'toy-train', name: 'Toy Train', url: `${M}toy-train.glb`, thumb: `${T}toy-train.webp`, h: 0.35, blurb: 'A wooden engine, full steam ahead' },
  { id: 'rubber-duck', name: 'Rubber Duck', url: `${M}rubber-duck.glb`, thumb: `${T}rubber-duck.webp`, h: 0.35, blurb: 'Squeak, but giant' },
  { id: 'chocolate-unicorn', name: 'Chocolate Unicorn', url: `${M}chocolate-unicorn.glb`, thumb: `${T}chocolate-unicorn.webp`, h: 0.5, blurb: 'Milk chocolate with candy hearts' },
  { id: 'chocolate-bunny', name: 'Chocolate Bunny', url: `${M}chocolate-bunny.glb`, thumb: `${T}chocolate-bunny.webp`, h: 0.6, blurb: 'Bow tie and all' },
  { id: 'chocolate-dino', name: 'Chocolate Dino', url: `${M}chocolate-dino.glb`, thumb: `${T}chocolate-dino.webp`, h: 0.5, blurb: 'A sweet little T-rex' },
  { id: 'holiday-gift', name: 'Holiday Gift', url: `${M}holiday-gift.glb`, thumb: `${T}holiday-gift.webp`, h: 0.45, blurb: 'Green paper, red bow' },
  { id: 'snowy-cottage', name: 'Snowy Cottage', url: `${M}snowy-cottage.glb`, thumb: `${T}snowy-cottage.webp`, h: 0.8, blurb: 'A little house in fresh snow' },
  { id: 'hurricane-lantern', name: 'Hurricane Lantern', url: `${M}hurricane-lantern.glb`, thumb: `${T}hurricane-lantern.webp`, h: 0.5, blurb: 'Copper and glass, warm and cosy' },
  { id: 'diya-lantern', name: 'Brass Diya Lantern', url: `${M}diya-lantern.glb`, thumb: `${T}diya-lantern.webp`, h: 0.35, blurb: 'Pierced brass for festive light' },
  { id: 'wooden-candlestick', name: 'Wooden Candlestick', url: `${M}wooden-candlestick.glb`, thumb: `${T}wooden-candlestick.webp`, h: 0.45, blurb: 'Turned wood, beeswax candle' },
  { id: 'snowdrops', name: 'Snowdrops', url: `${M}snowdrops.glb`, thumb: `${T}snowdrops.webp`, h: 0.3, blurb: 'The first flowers of winter' },
  { id: 'grandfather-clock', name: 'Grandfather Clock', url: `${M}grandfather-clock.glb`, thumb: `${T}grandfather-clock.webp`, h: 1.9, blurb: 'Count down to midnight' },
  { id: 'mantel-clock', name: 'Mantel Clock', url: `${M}mantel-clock.glb`, thumb: `${T}mantel-clock.webp`, h: 0.35, blurb: 'Polished wood, ticking to twelve' },
  { id: 'wall-phone-clock', name: 'Retro Phone Clock', url: `${M}wall-phone-clock.glb`, thumb: `${T}wall-phone-clock.webp`, h: 0.6, blurb: 'Ring in the new year' },
  { id: 'alarm-clock', name: 'Alarm Clock', url: `${M}alarm-clock.glb`, thumb: `${T}alarm-clock.webp`, h: 0.4, blurb: 'Wake up, it’s next year' },
  { id: 'cellar-bottles', name: 'Cellar Bottles', url: `${M}cellar-bottles.glb`, thumb: `${T}cellar-bottles.webp`, h: 0.45, blurb: 'Four bottles for the party' },
  // Gold foil number balloons, one piece per digit so guests can spell an age or a year.
  ...Array.from({ length: 10 }, (_, d): DecorPiece => ({
    id: `gold-number-${d}`, name: `Gold ${d}`, url: `${M}gold-number-${d}.glb`, thumb: `${T}gold-number-${d}.webp`, h: 0.9, blurb: 'A foil number balloon',
  })),
];

const GOLD_NUMBERS = Array.from({ length: 10 }, (_, d) => `gold-number-${d}`);

const S = '/decor/stamps/foreverwedo/';

export const DECOR_SETS: readonly DecorSet[] = [
  {
    id: 'foreverwedo',
    pieces: ['conch-shell', 'celebration-cake', 'brass-goblets', 'candle-trio', 'island-lantern', 'treasure-chest', 'marble-bust', 'ukulele', 'ceramic-vase', 'bronze-whale'],
    stamps: [
      { id: 'monogram', name: 'M & P heart', url: `${S}monogram.webp` },
      { id: 'hibiscus', name: 'Hibiscus', url: `${S}hibiscus.webp` },
      { id: 'bouquet', name: 'Bouquet', url: `${S}bouquet.webp` },
      { id: 'jamaica-stamp', name: 'Jamaica stamp', url: `${S}jamaica-stamp.webp` },
      { id: 'flags', name: 'Jamaica x Naija', url: `${S}flags.webp` },
      { id: 'cheers', name: 'Cheers', url: `${S}cheers.webp` },
      { id: 'lovebirds', name: 'Love birds', url: `${S}lovebirds.webp` },
      { id: 'arrived', name: 'Arrived', url: `${S}arrived.webp` },
      { id: 'departed', name: 'Departed', url: `${S}departed.webp` },
    ],
    // Gold, hibiscus, coral, sunset, Jamaica gold and green, sea, ivory, night.
    colors: ['#d4af37', '#d7263d', '#ff6f61', '#ff9f43', '#fed100', '#009b3a', '#1fb5ad', '#fff8e7', '#1c1c22'],
  },
  // Occasion sets: CC0 pieces (scripts/decor/occasion-sources.json). Best piece first.
  {
    id: 'wedding',
    pieces: ['champagne-bottle', 'gilded-lantern', 'ornate-mirror', 'trumpet-vase', 'high-tea-set', 'chamberstick', 'potted-greenery', 'garden-lantern', 'engraved-urn', 'pocket-watch'],
    stamps: [],
    // Gold, ivory, blush, rose gold, linen, night.
    colors: ['#d4af37', '#fff8e7', '#f4c2c2', '#b76e79', '#e8e0d0', '#1c1c22'],
  },
  {
    id: 'birthday',
    pieces: ['party-gift', 'frosted-cake', 'penguin-pal', 'birthday-gift', 'chocolate-unicorn', 'rubber-duck', 'toy-train', 'chocolate-bunny', 'chocolate-dino', ...GOLD_NUMBERS],
    stamps: [],
    // Pink, sunshine, aqua, violet, tangerine, white.
    colors: ['#ff4d8d', '#ffd23f', '#3ec1d3', '#7b5cff', '#ff8c42', '#ffffff'],
  },
  {
    id: 'holiday',
    pieces: ['holiday-gift', 'snowy-cottage', 'toy-train', 'penguin-pal', 'hurricane-lantern', 'diya-lantern', 'wooden-candlestick', 'snowdrops', 'party-gift'],
    stamps: [],
    // Holly red, pine, gold, snow, ice blue, night.
    colors: ['#c8102e', '#0b6e3f', '#d4af37', '#ffffff', '#7fb7e6', '#1c1c22'],
  },
  {
    id: 'new-year',
    pieces: ['grandfather-clock', 'champagne-bottle', 'mantel-clock', 'alarm-clock', 'wall-phone-clock', 'cellar-bottles', 'pocket-watch', 'gilded-lantern', ...GOLD_NUMBERS],
    stamps: [],
    // Gold, silver, night, white, violet, pink.
    colors: ['#d4af37', '#c0c0c0', '#1c1c22', '#ffffff', '#7b5cff', '#ff4d8d'],
  },
];

/** `events.config.decor` → the set ids that exist. Anything else → []. */
export function normalizeDecorSets(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object') return [];
  const sets = (raw as { sets?: unknown }).sets;
  if (!Array.isArray(sets)) return [];
  const known = new Set(DECOR_SETS.map((s) => s.id));
  return [...new Set(sets.filter((s): s is string => typeof s === 'string' && known.has(s)))];
}

export function decorPiece(id: string | null | undefined): DecorPiece | null {
  return DECOR_PIECES.find((p) => p.id === id) ?? null;
}

/** Pieces of the switched-on sets, in set order, each once. */
export function decorPieces(sets: readonly string[]): DecorPiece[] {
  const ids: string[] = [];
  for (const s of DECOR_SETS) if (sets.includes(s.id)) for (const p of s.pieces) if (!ids.includes(p)) ids.push(p);
  return ids.map((id) => decorPiece(id)).filter((p): p is DecorPiece => p !== null);
}

export function decorStamps(sets: readonly string[]): DecorStamp[] {
  return DECOR_SETS.filter((s) => sets.includes(s.id)).flatMap((s) => s.stamps);
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Spray palette: the sets' colours, then the event's own, each once, at most 12. */
export function decorPalette(sets: readonly string[], accents: readonly string[] = []): string[] {
  const out: string[] = [];
  const add = (c: string) => { const k = c.toLowerCase(); if (HEX.test(k) && !out.includes(k)) out.push(k); };
  for (const s of DECOR_SETS) if (sets.includes(s.id)) s.colors.forEach(add);
  accents.forEach(add);
  if (out.length === 0) ['#d4af37', '#ff6f61', '#1fb5ad', '#ffffff', '#1c1c22'].forEach(add);
  return out.slice(0, 12);
}

/* ------------------------------------------------------------------ */
/* Booth tiles                                                          */
/* ------------------------------------------------------------------ */

/** Tile ids and the AR page's `?ar=` value share this prefix. */
export const DECOR_PREFIX = 'decor:';

const NOW = '2026-12-02T00:00:00.000Z';

/** One Decor tab tile per piece. RUNTIME ONLY: built in memory, never stored. */
export function decorExperiences(sets: readonly string[]): Experience[] {
  return decorPieces(sets).map((p, i): Experience => ({
    id: `${DECOR_PREFIX}${p.id}`,
    name: p.name,
    created_at: NOW,
    updated_at: NOW,
    is_published: true,
    featured: true,
    sort_order: 400 + i,
    thumbnail_url: p.thumb,
    kind: '3d_attachment',
    asset_url: null,
    config: { decor: { pieceId: p.id } },
  }));
}

/** `pieceId` prefix of a standing AR Frame shown in Decorate. */
export const DECOR_FRAME_PREFIX = 'frame:';

/**
 * Decorate events: the AR Frames (World mode's "3D" tiles) move into the
 * Decor tab, ahead of the pieces, and stand up in the same AR scene, so a
 * guest can put a Frame up and decorate around it without changing page.
 * Takes a catalog that already has its world looks (withWorldLooks) and
 * returns it without them, with one Decor tile per Frame before the pieces.
 */
export function withDecorFrames(catalog: readonly Experience[]): Experience[] {
  const frames: Experience[] = [];
  const rest: Experience[] = [];
  for (const e of catalog) {
    const url = worldLookFrameUrl(e);
    if (url === null || !isWorldLook(e) || worldLookCharacter(e) !== null || worldLookArSet(e) !== null) { rest.push(e); continue; }
    const frameId = e.config!.world!.frameId ?? e.id;
    frames.push({
      ...e,
      id: `${DECOR_PREFIX}${DECOR_FRAME_PREFIX}${frameId}`,
      name: e.name.replace(/ 3D$/, ''),
      thumbnail_url: e.thumbnail_url ?? url,
      sort_order: 390,
      config: { decor: { pieceId: `${DECOR_FRAME_PREFIX}${frameId}`, frameUrl: url } },
    });
  }
  if (frames.length === 0) return rest;
  const at = rest.findIndex((e) => isDecorLook(e));
  return at < 0 ? [...rest, ...frames] : [...rest.slice(0, at), ...frames, ...rest.slice(at)];
}

/** The piece a Decor tile puts in hand: a library piece, or a standing Frame. */
export function decorPieceOfLook(exp: Experience | null | undefined): DecorPiece | null {
  if (!isDecorLook(exp)) return null;
  const d = exp!.config!.decor!;
  if (typeof d.frameUrl === 'string' && d.pieceId.startsWith(DECOR_FRAME_PREFIX)) {
    return {
      id: d.pieceId, name: exp!.name, url: d.frameUrl, thumb: exp!.thumbnail_url ?? d.frameUrl,
      h: STANDEE_HEIGHT_M, blurb: 'Your event frame, life-size', frame: true,
    };
  }
  return decorPiece(d.pieceId);
}

export function isDecorLook(exp: Experience | null | undefined): boolean {
  return !!exp && exp.id.startsWith(DECOR_PREFIX) && typeof exp.config?.decor?.pieceId === 'string';
}

/** The piece a `?ar=` value asks for (`decor:<pieceId>`), or null. */
export function decorPieceIdFromAr(arId: string | null): string | null {
  if (arId === null || !arId.startsWith(DECOR_PREFIX)) return null;
  const id = arId.slice(DECOR_PREFIX.length);
  return decorPiece(id) ? id : null;
}

/** Is this `?ar=` value the decor page (any piece, known or not)? */
export function isDecorArId(arId: string | null): boolean {
  return arId !== null && arId.startsWith(DECOR_PREFIX);
}
