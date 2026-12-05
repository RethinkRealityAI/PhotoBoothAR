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
import { isWorldLook, worldLookFrameUrl } from '../world/worldLooks';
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
];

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
    if (url === null || !isWorldLook(e)) { rest.push(e); continue; }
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
