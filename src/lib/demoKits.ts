/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Themed "try it" kits for the sales decks' live demo (/try/:kit). Each kit is
 * a curated set of real platform assets: 2D frames from the public guide pack
 * (public/guides/frames, transparent 1080×1920) or made for our own events, built-in shader effects and
 * the HD 3D props (studio/bundledProps or KIT_PROPS below — never a procedural
 * piece or a retired prop: these booths are what prospects judge us on). Pure data, so
 * a test can check every id resolves.
 *
 * Nothing a prospect captures in a kit leaves their device: the demo never
 * posts, uploads or stores a photo.
 */

import type { BundledProp } from './studio/bundledProps';

export interface DemoKitFrame {
  id: string;
  name: string;
  /** Orb accent. */
  hue: string;
  /** Full-size transparent overlay, same-origin. */
  src: string;
  /** Small preview for the orb / carousels. */
  thumb: string;
}

export interface DemoKitChoice {
  id: string;
  name: string;
  hue: string;
  /** Small preview for the orb (props: the model's own product shot). */
  thumb?: string;
}

export interface DemoKit {
  id: string;
  /** "Wedding" — used in "Try the wedding booth". */
  label: string;
  /** Short line under the title. */
  blurb: string;
  frames: DemoKitFrame[];
  /** SHADER_MAP ids. */
  effects: DemoKitChoice[];
  /** BUNDLED_PROP_MAP (studio/bundledProps) or KIT_PROPS ids. */
  props: DemoKitChoice[];
}

/** A bundled HD prop as an orb choice; its product shot is the orb thumb. */
const P = (id: string, name: string, hue: string): DemoKitChoice => ({
  id: `prop-${id}`,
  name,
  hue,
  thumb: `/models/props/${id}.webp`,
});

const F = (id: string, name: string, hue: string): DemoKitFrame => ({
  id,
  name,
  hue,
  src: `/guides/frames/${id}.png`,
  thumb: `/guides/frames/thumb/${id}.webp`,
});

/** A Frame made for one of our events (public/events/<set>/frames, with its -thumb). */
const E = (set: string, id: string, name: string, hue: string): DemoKitFrame => ({
  id: `${set}-${id}`,
  name,
  hue,
  src: `/events/${set}/frames/${id}.webp`,
  thumb: `/events/${set}/frames/${id}-thumb.webp`,
});

/**
 * Textured HD Props made for real events, offered in the demo kits only (the
 * shared library's bundled list stays as it is). Placements are the ones the
 * live events use, so they are v2 anchors (`anchorVersion: 2`).
 */
export interface KitProp extends BundledProp { hue: string; }
const kp = (id: string, name: string, hue: string, url: string, thumb: string, anchor: BundledProp['anchor'], offset: BundledProp['offset'], rotX: number, scale: number): KitProp =>
  ({ id: `kit-${id}`, name, hue, url, thumb, anchor, offset, rotation: [rotX, 0, 0], scale, finish: 'original', occlude: true });
export const KIT_PROPS: Record<string, KitProp> = Object.fromEntries([
  kp('new-year-hat', 'New Year hat', '#D4AF37', '/events/newyear/models/new-year-hat-black-gold.glb', '/events/newyear/models/new-year-hat.webp', 'crown', [0, -2.2, -1.2], -0.16, 1),
  kp('captains-cap', 'Captain’s cap', '#EEF3FF', '/events/voyage/models/captains-cap.glb', '/events/voyage/models/captains-cap.webp', 'crown', [0, 1.4, -1], -0.08, 0.92),
  kp('sunset-aviators', 'Sunset aviators', '#FB923C', '/events/voyage/models/sunset-aviators.glb', '/events/voyage/models/sunset-aviators.webp', 'noseBridge', [0, -1.6, 0], 0, 0.97),
  kp('lion-dance', 'Lion dance', '#E5484D', '/events/voyage/models/lion-dance.glb', '/events/voyage/models/lion-dance.webp', 'crown', [0, 0.4, -3], -0.08, 0.97),
].map((p) => [p.id, p]));
const K = (id: string, name: string): DemoKitChoice => ({ id: `kit-${id}`, name, hue: KIT_PROPS[`kit-${id}`].hue, thumb: KIT_PROPS[`kit-${id}`].thumb });

export const DEMO_KITS: Record<string, DemoKit> = {
  wedding: {
    id: 'wedding',
    label: 'Wedding',
    blurb: 'Monogram, owanbe arch, magazine cover. Pick a look and take a photo.',
    frames: [
      F('wedding-monogram-drop', 'Monogram', '#D4AF37'),
      F('cultural-asoebi-arch', 'Owanbe', '#2F5BD8'),
      F('wedding-magazine-cover', 'Cover', '#EEF3FF'),
      F('wedding-arch-mask', 'Roses', '#F2A7B8'),
    ],
    effects: [
      { id: 'champagne-sparkle', name: 'Sparkle', hue: '#E8C766' },
      { id: 'golden-hour-bloom', name: 'Golden', hue: '#FB923C' },
      { id: 'velvet-film', name: 'Film', hue: '#E879F9' },
    ],
    props: [
      P('snowflake-tiara', 'Tiara', '#C8D7EA'),
      P('royal-crown', 'Crown', '#D4AF37'),
    ],
  },
  christmas: {
    id: 'christmas',
    label: 'Christmas party',
    blurb: 'Office party, end-of-year dinner, Detty December. Pick a look and take a photo.',
    frames: [
      F('christmas-santa-cover', 'Santa', '#D7142F'),
      F('christmas-elf-hands', 'Elf', '#1F6B34'),
      F('corporate-badge-mask', 'Team', '#7C6CF7'),
      F('gala-magazine-cover', 'Gala', '#E8C766'),
    ],
    effects: [
      { id: 'snowfall-glow', name: 'Snow', hue: '#C8D7EA' },
      { id: 'champagne-sparkle', name: 'Sparkle', hue: '#E8C766' },
      { id: 'aurora-lumina', name: 'Aurora', hue: '#34D399' },
    ],
    props: [
      // 2026-11-30: the original Santa and elf hats were retired (owner: "it
      // looks terrible"); the HD Meshy hat and the elf ears replace them.
      P('santa-hat-hd', 'Santa', '#D7142F'),
      P('reindeer-antlers', 'Antlers', '#B45309'),
      P('elf-ears', 'Elf', '#1F6B34'),
    ],
  },
  newyear: {
    id: 'newyear',
    label: 'New Year party',
    blurb: 'Kick off 2027. Pick a look and take a photo.',
    frames: [
      E('newyear', 'cheers', 'Cheers', '#E8C766'),
      E('newyear', 'disco', 'Disco', '#C084FC'),
      E('newyear', 'skyline', 'Skyline', '#38BDF8'),
      E('newyear', 'midnight', 'Midnight', '#D4AF37'),
    ],
    effects: [
      { id: 'champagne-sparkle', name: 'Sparkle', hue: '#E8C766' },
      { id: 'prismatic-holo', name: 'Prismatic', hue: '#38BDF8' },
      { id: 'laser-sparkle', name: 'Laser', hue: '#22D3EE' },
    ],
    props: [
      K('new-year-hat', 'Hat'),
      K('captains-cap', 'Captain'),
      P('royal-crown', 'Crown', '#D4AF37'),
    ],
  },
  travel: {
    id: 'travel',
    label: 'Travel',
    blurb: 'Trips, cruises, destination parties. Pick a look and take a photo.',
    frames: [
      E('voyage', 'halong3d', 'Ha Long', '#34D399'),
      E('voyage', 'samui3d', 'Samui', '#38BDF8'),
      E('voyage', 'hongkong3d', 'Hong Kong', '#E879F9'),
      E('voyage', 'singapore3d', 'Singapore', '#C084FC'),
    ],
    effects: [
      { id: 'golden-hour-bloom', name: 'Golden', hue: '#FB923C' },
      { id: 'aurora-lumina', name: 'Aurora', hue: '#34D399' },
      { id: 'velvet-film', name: 'Film', hue: '#E879F9' },
    ],
    props: [
      K('sunset-aviators', 'Aviators'),
      K('lion-dance', 'Lion'),
      K('captains-cap', 'Captain'),
    ],
  },
  party: {
    id: 'party',
    label: 'Birthday & launch',
    blurb: 'Birthdays, launches, countdowns. Pick a look and take a photo.',
    frames: [
      F('birthday-monogram-corner', 'Birthday', '#F2A7B8'),
      F('birthday-character-hands', 'Flamingo', '#FB7185'),
      F('launch-product-side', 'Launch', '#E8C766'),
      F('nye-countdown', 'Countdown', '#D4AF37'),
    ],
    effects: [
      { id: 'neon-pulse', name: 'Neon', hue: '#E879F9' },
      { id: 'prismatic-holo', name: 'Prismatic', hue: '#38BDF8' },
      { id: 'laser-sparkle', name: 'Laser', hue: '#22D3EE' },
    ],
    props: [
      P('royal-crown', 'Crown', '#D4AF37'),
      P('snowflake-tiara', 'Tiara', '#C8D7EA'),
    ],
  },
};

export const DEMO_KIT_IDS = Object.keys(DEMO_KITS);

/** Unknown / missing ids fall back to the wedding kit. */
export function demoKit(id: string | null | undefined): DemoKit {
  if (id !== null && id !== undefined && Object.prototype.hasOwnProperty.call(DEMO_KITS, id)) return DEMO_KITS[id];
  return DEMO_KITS.wedding;
}

export const TRY_BASE = '/try';

export function tryPath(kit: string): string {
  return `${TRY_BASE}/${encodeURIComponent(kit)}`;
}

/** Every themed frame in the pack, grouped for the "Custom AR frames" showcase. */
export const FRAME_THEMES: { theme: string; frames: DemoKitFrame[] }[] = [
  { theme: 'Wedding', frames: [F('wedding-monogram-drop', 'Monogram drop', ''), F('wedding-magazine-cover', 'Wedding cover', ''), F('wedding-arch-mask', 'Rose arch', '')] },
  { theme: 'Owanbe & culture', frames: [F('cultural-asoebi-arch', 'Owanbe arch', ''), F('cultural-mehndi-arch', 'Sangeet night', '')] },
  { theme: 'Christmas', frames: [F('christmas-santa-cover', 'North Pole Times', ''), F('christmas-elf-hands', 'Nice list', '')] },
  { theme: 'Birthday', frames: [F('birthday-monogram-corner', 'Balloon 30', ''), F('birthday-character-hands', 'Main character', '')] },
  { theme: 'Gala & corporate', frames: [F('gala-magazine-cover', 'Gala night', ''), F('gala-artdeco-mask', 'Midnight & gold', ''), F('corporate-badge-mask', 'Team page', '')] },
  { theme: 'Launch & New Year', frames: [F('launch-product-side', 'The reveal', ''), F('nye-countdown', '2027 countdown', '')] },
];

/**
 * The booth look a greeting-card contributor's camera opens on, read from the
 * card's own title ("Merry Christmas, Grandma" → christmas). Cards are mostly
 * birthdays and celebrations, so anything unrecognised opens on the party kit;
 * the contributor can still switch looks inside the booth.
 */
export function cardBoothLook(title: string | null | undefined): string {
  const t = (title ?? '').toLowerCase();
  if (/christmas|xmas|holiday|festive|noel|santa/.test(t)) return 'christmas';
  if (/wedding|bride|groom|marriage|anniversary|engage|honeymoon/.test(t)) return 'wedding';
  return 'party';
}

/**
 * Frames safe on ANY card: the demo kits also carry sample-personalised frames
 * ("30 · AVA", "Sarah & David · June 2026"), which would be wrong on a real
 * person's card. Only frames whose wording is generic are offered there.
 */
const CARD_SAFE_FRAMES: Record<string, readonly string[]> = {
  party: ['birthday-character-hands'],
  christmas: ['christmas-santa-cover', 'christmas-elf-hands'],
  wedding: [],
};

/** The pinned booth kit for a greeting card's contributors. */
export function cardBoothKit(title: string | null | undefined): DemoKit {
  const look = cardBoothLook(title);
  const base = demoKit(look);
  const safe = CARD_SAFE_FRAMES[look] ?? [];
  return { ...base, id: `card-${look}`, frames: base.frames.filter((f) => safe.includes(f.id)) };
}
