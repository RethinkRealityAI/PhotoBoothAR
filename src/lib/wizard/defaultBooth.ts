/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The default booth — what a brand-new event offers guests the moment a host
 * names it (quick create, /host/new). Owner, 2026-11-30: "a default booth that
 * just has all the non-branded event stuff that anyone can use … so long as it
 * doesn't have the event name on it".
 *
 * Expressed as the wizard's own LookPicks, so it is written by the same
 * `applyPicks` the Looks step saves through and the host sees it ticked there
 * when they open the wizard later. Pure data: no React, no supabase.
 *
 * Rules for what goes in (tested in defaultBooth.test.ts):
 *  - no event, couple or client names, no occasion-specific words
 *    ("Happy Birthday", "Forever & Always" stay out — a work party would wear them)
 *  - nothing seasonal in the year-round set — Christmas joins in December only
 *    (see the December section below)
 *  - no low-fidelity programmatic 3D: props are the HD shared-library models
 *    only (the bundled procedural pieces stay off — `headPieceIds` is set to
 *    none by picksConfigPatch)
 *  - nothing scary (Halloween masks, goblins) — a default has to suit a wedding
 *
 * Library ids are rows of the LIVE shared library (`experiences`, is_global).
 * If one is later retired or deleted, linking it fails soft (applyPicks counts
 * it as one failure; every other Look still lands).
 */
import type { LookPicks } from './looks';
import { GENERIC_FRAMES } from '../borders';
import { FILTER_SHADERS } from '../shaders';
import { lookSeason } from '../themeMatch';
import { FACE_PAINT_DESIGNS, categoryOf } from '../facePaint/designs';
import { offeredBundledProps } from '../studio/bundledProps';

/** One library row in the default set (the name is for people reading this, and the test). */
export interface DefaultLibraryLook {
  id: string;
  name: string;
  tab: 'frames' | 'props' | 'effects';
}

/** Built-in Frames, drawn in the event's own colour. Gold first. */
export const DEFAULT_FRAMES: readonly string[] = [
  'dw-frame-classic', // Classic Gold Border
  'dw-corners', // Gold Corner Flourishes
  'frame-classic-gold', // Classic Gold
  'overlay-confetti', // Gold Confetti
  'frame-deco-plain', // Art Deco
  'frame-minimal-plain', // Minimal Inset
  'frame-hexagon-plain', // Hexagon
  'sticker-crown-plain', // Golden Crown
];

/** Built-in Effects (whole-screen glow / sparkle / grade). */
export const DEFAULT_EFFECTS: readonly string[] = [
  'champagne-sparkle',
  'golden-hour-bloom',
  'aureate-god-rays',
  'velvet-film',
  'prismatic-holo',
  'laser-sparkle',
];

/** Face Paint designs (painted on the tracked face, zero credits). */
export const DEFAULT_PAINTS: readonly string[] = [
  'hearts',
  'stars',
  'glitter-freckles',
  'gilded-lace',
  'butterfly',
  'unicorn',
  'rainbow',
  'lightning-bolt',
];

/** HD shared-library Looks (props are Meshy models; frames/effects are animated). */
export const DEFAULT_LIBRARY: readonly DefaultLibraryLook[] = [
  // Props — hats
  { id: 'e1bb2076-0488-444f-9265-6f29a8ed0fb9', name: 'Classic Top Hat', tab: 'props' },
  { id: '6edaea54-fb5e-4698-8338-fc16b13dab84', name: 'Striped Party Top Hat', tab: 'props' },
  { id: 'f80712fe-edd3-4fb0-8285-2f6cc6646cf4', name: 'Paisley Luxury Fedora', tab: 'props' },
  { id: '5cd4db5d-3418-4e94-a29d-f4fe8f5c729d', name: 'Astral Fedora', tab: 'props' },
  { id: '8850566c-8fb9-46a7-b325-15cb352cee7d', name: 'Pirate Captain Hat', tab: 'props' },
  { id: 'e4ebb165-2124-4d0e-9fca-73e3403721af', name: 'Feathered Alpine Hat', tab: 'props' },
  // Props — eyewear
  { id: '6f05171b-bedd-46ad-98ef-71d8ce1bdd32', name: 'Black Aviator Sunglasses', tab: 'props' },
  { id: '9836bf04-7ab8-4a2b-aa16-49173f413921', name: 'Black Wayfarer Sunglasses', tab: 'props' },
  { id: '75a646a7-c9f2-4d6a-bd09-931e93d89f28', name: 'Rainbow Visor Shades', tab: 'props' },
  // Props — jewellery
  { id: 'f6180843-9103-4a80-8588-4ad5d1e1e772', name: 'Gold Crescent Hoops', tab: 'props' },
  { id: '2a437be8-241d-4300-9cfb-7e833348f510', name: 'Gold Filigree Necklace', tab: 'props' },
  { id: '54f4af41-4689-4c8b-8465-18c12aabd554', name: 'Ruby Cascade Earrings', tab: 'props' },
  // Props — masquerade + fun
  { id: 'be8ad624-1e53-41ff-a2d7-380c6b7aabb4', name: 'Black Gold Gala Mask', tab: 'props' },
  { id: 'ef0f79d2-8177-49e4-987c-25864b113588', name: 'Gilded Vine Mask', tab: 'props' },
  { id: 'a9ea607a-a1c0-4f62-8b46-84d9354cabb1', name: 'Cat Masquerade Mask', tab: 'props' },
  { id: '12a5e7e9-b874-4300-a03c-2aad11d1f2ec', name: 'Fluffy Angel Ears', tab: 'props' },
  { id: 'e8ac33d8-eb90-4c2e-9950-a122ab15eda2', name: 'Space Explorer Helmet', tab: 'props' },
  // Animated Frames with generic words only
  { id: '16fdfe52-64ca-4285-b9a1-9efc47830129', name: 'Cheers', tab: 'frames' },
  { id: '9ec00ccf-ed61-42a8-a2b2-73bd5724922d', name: 'Starry Night', tab: 'frames' },
  { id: 'ee60e249-fca5-4eef-8601-81c8a070ac7a', name: 'Neon Glow', tab: 'frames' },
  // Gesture Effects (smile / wink / open mouth / raised brows set them off)
  { id: 'dccdb946-f8e8-4e59-b2a2-18ba9810b1cb', name: 'Confetti Cannon', tab: 'effects' },
  { id: '3d83ca24-b831-4d6d-af4b-54dbd3071886', name: 'Sparkle Wink', tab: 'effects' },
  { id: 'a8d97558-c062-40b5-a8e9-943e8e45bbe7', name: 'Heart Eyes', tab: 'effects' },
  { id: '816b8722-a6e0-4652-ab09-d96306e41f89', name: 'Brow Fireworks', tab: 'effects' },
];

/* ── December: the Christmas Looks join the default booth ─────────────
 * Owner, 2026-11-30: Christmas Looks in the default booth for December only.
 * Decided when the event is CREATED (the host's local month): an event made in
 * December starts with them, one made in any other month never does. They are
 * ordinary picks, so a host can untick them in Looks at any time.
 * Whatever Christmas Looks exist are taken (built-in seasonal Frames/Effects,
 * holiday Paints, the offered Christmas classics, and shared-library rows on
 * the Christmas shelf), so a new Christmas pack joins without a code change. */

/** Christmas classics the owner rejected (2026-11-30: the Santa hat, the
 *  candy-cane Elf Hat, and the beard a better one is replacing). Retired props
 *  are already dropped by offeredBundledProps. */
export const DECEMBER_EXCLUDED_PROPS: readonly string[] = ['prop-santa-hat', 'prop-santa-beard', 'prop-elf-hat'];

/** December in the host's local calendar. */
export function isDecember(now: Date): boolean {
  return now.getMonth() === 11;
}

/** The built-in Christmas Looks (no library rows — see christmasLibraryIds). */
export function christmasBuiltins(): Pick<LookPicks, 'frames' | 'effects' | 'paints' | 'classics'> {
  return {
    frames: GENERIC_FRAMES.map((f) => f.id).filter((id) => lookSeason('frame', id) === 'christmas'),
    effects: FILTER_SHADERS.filter((f) => f.seasonal === 'christmas').map((f) => f.id),
    paints: FACE_PAINT_DESIGNS.filter((d) => categoryOf(d) === 'holiday').map((d) => d.id),
    classics: offeredBundledProps()
      .filter((p) => p.collection === 'christmas' && !DECEMBER_EXCLUDED_PROPS.includes(p.id))
      .map((p) => p.id),
  };
}

/**
 * Shared-library rows on the Christmas shelf (category named "Christmas", or a
 * subcategory under it) that can be picked one at a time: props, frames and
 * effects. Whole-look composites are filters, not picks, and drafts are never
 * offered — the same rules as the wizard's catalogue.
 */
export function christmasLibraryIds(
  rows: readonly { id: string; kind: string; is_published?: boolean | null; config?: unknown; library_category_id?: string | null }[],
  categoryNames: ReadonlyMap<string, string>,
): string[] {
  const pickable = new Set(['3d_attachment', 'border', '2d_filter', 'shader']);
  return rows.filter((r) => {
    if (!pickable.has(r.kind) || r.is_published === false) return false;
    const cfg = r.config !== null && typeof r.config === 'object' ? (r.config as Record<string, unknown>) : {};
    const lib = cfg.library !== null && typeof cfg.library === 'object' ? (cfg.library as Record<string, unknown>) : {};
    if (lib.draft === true) return false;
    const name = r.library_category_id ? categoryNames.get(r.library_category_id) : undefined;
    return typeof name === 'string' && /christmas/i.test(name);
  }).map((r) => r.id);
}

/**
 * The default booth as the wizard's picks. A fresh copy every call (callers
 * may mutate). In December the Christmas Looks are added after the year-round
 * set; pass the Christmas library ids found in the live library.
 */
export function defaultBoothPicks(opts: { now?: Date; christmasLibrary?: readonly string[] } = {}): LookPicks {
  const picks: LookPicks = {
    frames: [...DEFAULT_FRAMES],
    effects: [...DEFAULT_EFFECTS],
    library: DEFAULT_LIBRARY.map((l) => l.id),
    classics: [],
    paints: [...DEFAULT_PAINTS],
  };
  if (!isDecember(opts.now ?? new Date())) return picks;
  const x = christmasBuiltins();
  const add = (list: string[], more: readonly string[]) => { for (const id of more) if (!list.includes(id)) list.push(id); };
  add(picks.frames, x.frames);
  add(picks.effects, x.effects);
  add(picks.paints, x.paints);
  add(picks.classics, x.classics);
  add(picks.library, opts.christmasLibrary ?? []);
  return picks;
}

/** How many Looks the picks offer (for the "Adding N Looks" line). */
export function countPicks(p: LookPicks): number {
  return p.frames.length + p.effects.length + p.paints.length + p.library.length + p.classics.length;
}

/** How many Looks the year-round default booth offers. */
export function defaultBoothCount(): number {
  return DEFAULT_FRAMES.length + DEFAULT_EFFECTS.length + DEFAULT_PAINTS.length + DEFAULT_LIBRARY.length;
}
