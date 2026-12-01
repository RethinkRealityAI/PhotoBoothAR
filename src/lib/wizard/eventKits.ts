/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Event kits — the templates a host picks on quick create (/host/new). Owner,
 * 2026-11-30: "when you create an event, you should have templates for
 * birthdays, weddings, Christmas, holiday parties, etc., that already have all
 * the branding and everything, and the correct frames appropriate to those
 * kinds of celebrations … We'll just do the major ones for now."
 *
 * A kit is the WHOLE starting event in one pick:
 *   - the look: a full theme pack (lib/themePacks: colours, chrome, fonts and
 *     a painted backdrop on the welcome page, booth splash and live wall), or
 *     the Beamwall brand look for General
 *   - the Looks guests get (the wizard's own LookPicks, written by applyPicks,
 *     so the host sees them ticked in the Looks step and can change them)
 *   - the live wall's style (glass tiles glowing in the kit's colour)
 *   - the keepsake defaults new cards start from (an illustrated design and a
 *     card style)
 *   - the guest copy's tagline
 * Everything is an ordinary setting afterwards: "They can go and customize as
 * usual."
 *
 * General is exactly #158's default booth (December's Christmas Looks
 * included), so picking nothing changes nothing.
 *
 * PURE: no React, no supabase. Library ids are rows of the LIVE shared library
 * (`experiences`, is_global); a retired one fails soft in applyPicks.
 */
import type { LookPicks } from './looks';
import type { TemplateId } from '../eventTemplates';
import type { CardDesignChoice } from '../cardDesigns';
import type { CardTemplateId } from '../cardTemplates';
import type { WallLook } from '../sceneThemes';
import { themePackById } from '../themePacks';
import { christmasBuiltins, defaultBoothPicks, isDecember } from './defaultBooth';

export type EventKitId = 'general' | 'birthday' | 'wedding' | 'christmas' | 'holiday-party';

/** One shared-library row a kit offers (the name is for people and the test). */
export interface KitLibraryLook {
  id: string;
  name: string;
  tab: 'frames' | 'props' | 'effects';
}

/** The wall styling a kit sets. Layout, grid size and captions are never touched. */
export type KitWallLook = Pick<WallLook, 'card' | 'glow' | 'corners' | 'beam' | 'ambient'> & { glowColor?: string };

export interface EventKit {
  id: EventKitId;
  label: string;
  /** One line under the tile. */
  blurb: string;
  /** The name field's example for this kit. */
  placeholder: string;
  /** Occasion behind it: the events.event_type and the welcome copy. */
  occasion: TemplateId;
  /** Theme pack id (lib/themePacks), or null for the Beamwall brand look. */
  pack: string | null;
  /** Picker tile art (public path), or null for the brand-look tile. */
  thumb: string | null;
  tagline: string;
  wall: KitWallLook | null;
  card: { design: CardDesignChoice; template: CardTemplateId };
  /** Built-in Frames / Effects / Paints / classics + shared-library rows. */
  frames: readonly string[];
  effects: readonly string[];
  paints: readonly string[];
  classics: readonly string[];
  library: readonly KitLibraryLook[];
  /** Also take every Christmas Look that exists (built-in + the Christmas shelf). */
  allChristmas: boolean;
}

/* ── Shared-library rows the kits draw on (live `experiences` ids) ───── */

const L = {
  // Frames
  birthdayBash: { id: 'e50360b9-c08b-4f8e-9d99-049a882aacd8', name: 'Birthday Bash', tab: 'frames' },
  neonGlow: { id: 'ee60e249-fca5-4eef-8601-81c8a070ac7a', name: 'Neon Glow', tab: 'frames' },
  cheers: { id: '16fdfe52-64ca-4285-b9a1-9efc47830129', name: 'Cheers', tab: 'frames' },
  starryNight: { id: '9ec00ccf-ed61-42a8-a2b2-73bd5724922d', name: 'Starry Night', tab: 'frames' },
  loveInBloom: { id: 'db748485-23ec-4cb9-b305-99a79e5e32b4', name: 'Love in Bloom', tab: 'frames' },
  // Gesture Effects
  confettiCannon: { id: 'dccdb946-f8e8-4e59-b2a2-18ba9810b1cb', name: 'Confetti Cannon', tab: 'effects' },
  neonFlash: { id: '61bd11d0-aefe-4fef-a49f-85f7a674e8e2', name: 'Neon Flash', tab: 'effects' },
  sparkleWink: { id: '3d83ca24-b831-4d6d-af4b-54dbd3071886', name: 'Sparkle Wink', tab: 'effects' },
  heartEyes: { id: 'a8d97558-c062-40b5-a8e9-943e8e45bbe7', name: 'Heart Eyes', tab: 'effects' },
  browFireworks: { id: '816b8722-a6e0-4652-ab09-d96306e41f89', name: 'Brow Fireworks', tab: 'effects' },
  // Props — hats
  topHat: { id: 'e1bb2076-0488-444f-9265-6f29a8ed0fb9', name: 'Classic Top Hat', tab: 'props' },
  partyTopHat: { id: '6edaea54-fb5e-4698-8338-fc16b13dab84', name: 'Striped Party Top Hat', tab: 'props' },
  paisleyFedora: { id: 'f80712fe-edd3-4fb0-8285-2f6cc6646cf4', name: 'Paisley Luxury Fedora', tab: 'props' },
  astralFedora: { id: '5cd4db5d-3418-4e94-a29d-f4fe8f5c729d', name: 'Astral Fedora', tab: 'props' },
  trilby: { id: '052ba158-104c-45e6-a3df-7521e73bf4d5', name: 'Vintage Trilby', tab: 'props' },
  trapper: { id: 'f805e68e-f17b-4451-aff0-96f14404c39e', name: 'Shearling Trapper Hat', tab: 'props' },
  alpine: { id: 'e4ebb165-2124-4d0e-9fca-73e3403721af', name: 'Feathered Alpine Hat', tab: 'props' },
  pirate: { id: '8850566c-8fb9-46a7-b325-15cb352cee7d', name: 'Pirate Captain Hat', tab: 'props' },
  // Props — eyewear
  aviators: { id: '6f05171b-bedd-46ad-98ef-71d8ce1bdd32', name: 'Black Aviator Sunglasses', tab: 'props' },
  wayfarers: { id: '9836bf04-7ab8-4a2b-aa16-49173f413921', name: 'Black Wayfarer Sunglasses', tab: 'props' },
  rainbowVisor: { id: '75a646a7-c9f2-4d6a-bd09-931e93d89f28', name: 'Rainbow Visor Shades', tab: 'props' },
  // Props — jewellery
  goldHoops: { id: 'f6180843-9103-4a80-8588-4ad5d1e1e772', name: 'Gold Crescent Hoops', tab: 'props' },
  filigreeNecklace: { id: '2a437be8-241d-4300-9cfb-7e833348f510', name: 'Gold Filigree Necklace', tab: 'props' },
  rubyCascade: { id: '54f4af41-4689-4c8b-8465-18c12aabd554', name: 'Ruby Cascade Earrings', tab: 'props' },
  moonlitChandeliers: { id: 'e6d5fa58-7182-4a89-9486-42044cc5ff01', name: 'Moonlit Crystal Chandeliers', tab: 'props' },
  goldFloralDrops: { id: '9454d077-0775-44c3-a7be-e0b26eef1b6a', name: 'Gold Floral Drop Earrings', tab: 'props' },
  amethystChandeliers: { id: '7888b715-5ccd-4ebb-9460-f233d2d89537', name: 'Amethyst Chandelier Earrings', tab: 'props' },
  emeraldNecklace: { id: 'da8aa921-4294-4ef8-8514-f1d9069f569a', name: 'Emerald Statement Necklace', tab: 'props' },
  // Props — masks + fun
  blackGoldMask: { id: 'be8ad624-1e53-41ff-a2d7-380c6b7aabb4', name: 'Black Gold Gala Mask', tab: 'props' },
  gildedVineMask: { id: 'ef0f79d2-8177-49e4-987c-25864b113588', name: 'Gilded Vine Mask', tab: 'props' },
  whiteGoldMask: { id: '41e3806f-411f-4c1b-9b91-6e3a1180c44f', name: 'White Gold Mask', tab: 'props' },
  catMask: { id: 'a9ea607a-a1c0-4f62-8b46-84d9354cabb1', name: 'Cat Masquerade Mask', tab: 'props' },
  angelEars: { id: '12a5e7e9-b874-4300-a03c-2aad11d1f2ec', name: 'Fluffy Angel Ears', tab: 'props' },
  spaceHelmet: { id: 'e8ac33d8-eb90-4c2e-9950-a122ab15eda2', name: 'Space Explorer Helmet', tab: 'props' },
} as const satisfies Record<string, KitLibraryLook>;

/* ── The kits ─────────────────────────────────────────────────────── */

export const EVENT_KITS: readonly EventKit[] = [
  {
    id: 'general',
    label: 'Any event',
    blurb: 'Our signature look and a bit of everything.',
    placeholder: 'Ada’s 30th',
    occasion: 'party',
    pack: null,
    thumb: null,
    tagline: '',
    wall: null,
    card: { design: 'none', template: 'storybook' },
    // The default booth is computed (December adds Christmas): see kitPicks.
    frames: [],
    effects: [],
    paints: [],
    classics: [],
    library: [],
    allChristmas: false,
  },
  {
    id: 'birthday',
    label: 'Birthday',
    blurb: 'Balloons, confetti and party Looks.',
    placeholder: 'Ada’s 30th',
    occasion: 'birthday',
    pack: 'balloon-party',
    thumb: '/theme-packs/balloon-party/thumb.webp',
    tagline: 'Let’s celebrate!',
    wall: { card: 'glass', glow: 'soft', glowColor: '#FFD166', corners: 'round', beam: 'sparkle', ambient: 'sparkle' },
    card: { design: 'balloon-bash', template: 'storybook' },
    frames: ['overlay-confetti', 'jj-neon-frame', 'jj-equalizer', 'sticker-crown-plain', 'frame-deco-plain', 'dw-corners'],
    effects: ['holo-bloom', 'laser-sparkle', 'prismatic-holo', 'champagne-sparkle', 'neon-pulse'],
    paints: ['glitter-freckles', 'stars', 'hearts', 'unicorn', 'rainbow', 'butterfly', 'lightning-bolt', 'neon-tribal', 'cat', 'hero-mask'],
    classics: [],
    library: [
      L.birthdayBash, L.neonGlow, L.cheers,
      L.confettiCannon, L.neonFlash, L.sparkleWink, L.heartEyes,
      L.partyTopHat, L.topHat, L.astralFedora, L.pirate, L.rainbowVisor, L.aviators, L.wayfarers,
      L.angelEars, L.spaceHelmet, L.catMask, L.goldHoops,
    ],
    allChristmas: false,
  },
  {
    id: 'wedding',
    label: 'Wedding',
    blurb: 'Garden florals, gold frames and jewellery.',
    placeholder: 'Ada & Tolu’s Wedding',
    occasion: 'wedding',
    pack: 'garden-romance',
    thumb: '/theme-packs/garden-romance/thumb.webp',
    tagline: 'Celebrate the moment.',
    wall: { card: 'glass', glow: 'soft', glowColor: '#FFD27A', corners: 'soft', beam: 'reveal', ambient: 'glow' },
    card: { design: 'garden-gate', template: 'storybook' },
    frames: ['dw-frame-classic', 'dw-corners', 'frame-classic-gold', 'frame-minimal-plain', 'frame-deco-plain', 'overlay-confetti'],
    effects: ['champagne-sparkle', 'golden-hour-bloom', 'aurora-lumina', 'velvet-film', 'aureate-god-rays', 'celestial-lens-flare'],
    paints: ['wedding-rings', 'gilded-lace', 'hearts', 'glitter-freckles', 'stars', 'butterfly'],
    classics: [],
    library: [
      L.loveInBloom, L.cheers, L.starryNight,
      L.heartEyes, L.sparkleWink, L.confettiCannon,
      L.topHat, L.paisleyFedora, L.trilby, L.aviators,
      L.goldHoops, L.filigreeNecklace, L.rubyCascade, L.moonlitChandeliers, L.goldFloralDrops, L.amethystChandeliers, L.emeraldNecklace,
      L.blackGoldMask, L.gildedVineMask, L.whiteGoldMask, L.angelEars,
    ],
    allChristmas: false,
  },
  {
    id: 'christmas',
    label: 'Christmas',
    blurb: 'Snowy village, festive Frames and Paints.',
    placeholder: 'Family Christmas',
    occasion: 'party',
    pack: 'christmas-village',
    thumb: '/theme-packs/christmas-village/thumb.webp',
    tagline: 'Merry Christmas!',
    wall: { card: 'glass', glow: 'soft', glowColor: '#FFD27A', corners: 'soft', beam: 'sparkle', ambient: 'sparkle' },
    card: { design: 'christmas-eve', template: 'storybook' },
    // Every Christmas Look that exists comes with allChristmas; these are the
    // year-round favourites that suit a Christmas party too.
    frames: ['dw-corners', 'overlay-confetti'],
    effects: ['champagne-sparkle', 'golden-hour-bloom'],
    paints: ['glitter-freckles', 'stars'],
    classics: [],
    library: [
      L.cheers, L.starryNight, L.sparkleWink, L.confettiCannon,
      L.trapper, L.alpine, L.topHat, L.partyTopHat, L.aviators, L.wayfarers, L.angelEars,
    ],
    allChristmas: true,
  },
  {
    id: 'holiday-party',
    label: 'Holiday party',
    blurb: 'Midnight sparkle for work and end-of-year parties.',
    placeholder: 'End of Year Party',
    occasion: 'party',
    pack: 'midnight-sparkle',
    thumb: '/theme-packs/midnight-sparkle/thumb.webp',
    tagline: 'Here’s to the year!',
    wall: { card: 'glass', glow: 'strong', glowColor: '#FFD27A', corners: 'soft', beam: 'beam', ambient: 'sparkle' },
    card: { design: 'holiday-sparkle', template: 'storybook' },
    // Holiday, not Christmas: "Happy Holidays" never "Merry Christmas", so a
    // work party of any faith can wear it.
    frames: ['xmas-lights', 'xmas-pine-garland', 'xmas-snowfall', 'xmas-banner-holidays', 'frame-deco-plain', 'dw-corners', 'overlay-confetti'],
    effects: ['snowfall-glow', 'champagne-sparkle', 'aureate-god-rays', 'laser-sparkle', 'prismatic-holo'],
    paints: ['snowflakes', 'frost-queen', 'glitter-freckles', 'stars'],
    classics: ['prop-reindeer-antlers', 'prop-snowflake-tiara'],
    library: [
      L.cheers, L.starryNight,
      L.browFireworks, L.confettiCannon, L.sparkleWink,
      L.topHat, L.partyTopHat, L.trapper, L.aviators, L.wayfarers,
      L.blackGoldMask, L.whiteGoldMask, L.goldHoops, L.angelEars,
    ],
    allChristmas: false,
  },
];

export const DEFAULT_KIT_ID: EventKitId = 'general';

export function eventKitById(id: unknown): EventKit {
  return EVENT_KITS.find((k) => k.id === id) ?? EVENT_KITS[0];
}

export function isEventKitId(id: unknown): id is EventKitId {
  return typeof id === 'string' && EVENT_KITS.some((k) => k.id === id);
}

/**
 * The Looks a kit offers, as the wizard's picks. A fresh copy every call.
 * General is the default booth (with December's Christmas Looks); the
 * Christmas kit takes every Christmas Look that exists (christmasLibrary =
 * the Christmas shelf found in the live library).
 */
export function kitPicks(kit: EventKit, opts: { now?: Date; christmasLibrary?: readonly string[] } = {}): LookPicks {
  if (kit.id === 'general') return defaultBoothPicks(opts);
  const picks: LookPicks = {
    frames: [...kit.frames],
    effects: [...kit.effects],
    paints: [...kit.paints],
    classics: [...kit.classics],
    library: kit.library.map((l) => l.id),
  };
  if (kit.allChristmas) {
    const x = christmasBuiltins();
    // Christmas leads: its own Looks first, the year-round extras after.
    const lead = (list: string[], first: readonly string[]) => [...first, ...list.filter((id) => !first.includes(id))];
    picks.frames = lead(picks.frames, x.frames);
    picks.effects = lead(picks.effects, x.effects);
    picks.paints = lead(picks.paints, x.paints);
    picks.classics = lead(picks.classics, x.classics);
    picks.library = lead(picks.library, opts.christmasLibrary ?? []);
  }
  return picks;
}

/** Whether a kit needs the live Christmas shelf looked up before applying. */
export function kitNeedsChristmasShelf(kit: EventKit, now: Date): boolean {
  return kit.allChristmas || (kit.id === 'general' && isDecember(now));
}

/**
 * The events.config keys a kit sets on top of the occasion's starting config
 * (lib/wizard/occasions initialEventConfig). With a pack: the pack IS the look
 * (config.theme), the brand look and the plain welcome scene step aside, and
 * frames in "match my colour" mode take the pack's gold. Always: the card
 * defaults and which kit the event started from.
 */
export function kitConfigPatch(kit: EventKit, base: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base, kit: kit.id };
  out.default_card_template = kit.card.template;
  if (kit.card.design !== 'none') out.default_card_design = kit.card.design;
  const copy = (base.copy !== null && typeof base.copy === 'object' ? base.copy : {}) as Record<string, unknown>;
  if (kit.tagline) out.copy = { ...copy, tagline: kit.tagline };
  // The booth opens on the kit's lead Frame (the occasion's own default may
  // not be one of the kit's Frames, e.g. a party's neon frame at Christmas).
  const lead = kit.id === 'general' ? undefined : kitPicks(kit).frames[0];
  if (lead) out.defaultExperienceId = `builtin:border:${lead}`;
  const pack = kit.pack ? themePackById(kit.pack) : undefined;
  if (!pack) return out;
  out.theme = { pack: pack.id };
  out.look = null;
  delete out.scene;
  out.accentHexes = [pack.colors.accent, pack.colors.accent2, pack.colors.brandFg, pack.colors.accent3];
  const ar = (base.arContent !== null && typeof base.arContent === 'object' ? base.arContent : {}) as Record<string, unknown>;
  out.arContent = { ...ar, framePalette: { accent: pack.colors.accent, accent2: pack.colors.accent2 } };
  return out;
}
