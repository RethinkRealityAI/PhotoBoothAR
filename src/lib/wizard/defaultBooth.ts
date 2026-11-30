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
 *  - nothing seasonal (Christmas) — it would be wrong eleven months a year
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

/** The default booth as the wizard's picks. A fresh copy every call (callers may mutate). */
export function defaultBoothPicks(): LookPicks {
  return {
    frames: [...DEFAULT_FRAMES],
    effects: [...DEFAULT_EFFECTS],
    library: DEFAULT_LIBRARY.map((l) => l.id),
    classics: [],
    paints: [...DEFAULT_PAINTS],
  };
}

/** How many Looks a guest gets in the default booth (for the "N Looks ready" line). */
export function defaultBoothCount(): number {
  return DEFAULT_FRAMES.length + DEFAULT_EFFECTS.length + DEFAULT_PAINTS.length + DEFAULT_LIBRARY.length;
}
