/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * realMoments — the real guest photos and clips the homepage shows. Pure
 * data, tested in node (every file must ship in public/home/real).
 *
 * WHO MAY BE IN HERE: the repo and every preview are public. Only shots from
 * events the owner cleared (ForeverWeDO, the cruise map, Detola & Wuyi, the
 * SCAGO gala) and only the owner himself, scenery, or people seen from
 * behind. Anyone else recognisable needs the owner's yes first. Never from
 * new-year-2027, brendan-39 or ash-35, and never a child.
 *
 * Every shot is used as the booth made it (its Frame and Props are in the
 * picture), 540x960; a clip is a silent 4 s H.264 loop whose first picture is
 * its `photo`.
 */

export interface RealMoment {
  id: string;
  photo: string;
  clip?: string;
  /** What the picture shows, for screen readers and as the caption. */
  alt: string;
}

const DIR = '/home/real/';
const m = (id: string, alt: string, clip = false): RealMoment => ({
  id, alt, photo: `${DIR}${id}.webp`, ...(clip ? { clip: `${DIR}${id}.mp4` } : {}),
});

export interface TripStop {
  id: string;
  city: string;
  country: string;
  /** The city's painted sticker (the map's own art). */
  sticker: string;
  /** Three shots: the first stands in the middle. */
  moments: [RealMoment, RealMoment, RealMoment];
}

/** The Wanderwall trip, in the order it was travelled. */
export const TRIP: TripStop[] = [
  { id: 'ko-samui', city: 'Ko Samui', country: 'Thailand', sticker: '/wanderwall/stickers/ko-samui.webp', moments: [
    m('samui-view', 'A selfie clip over the sea at Lad Koh View Point', true),
    m('samui-terrace', 'Standing at the viewpoint railing above the bay'),
    m('samui-sea', 'Turquoise water below the viewpoint', true),
  ] },
  { id: 'ho-chi-minh-city', city: 'Ho Chi Minh City', country: 'Vietnam', sticker: '/wanderwall/stickers/ho-chi-minh-city.webp', moments: [
    m('saigon-street', 'A selfie clip on a street in a 3D leaf hat', true),
    m('saigon-post-office', 'The old post office, in the same 3D leaf hat'),
    m('saigon-breakfast', 'A table of pho inside a breakfast Frame'),
  ] },
  { id: 'ha-long', city: 'Ha Long Bay', country: 'Vietnam', sticker: '/wanderwall/stickers/ha-long.webp', moments: [
    m('halong-monkeys', 'A kayak selfie with monkeys around the Frame'),
    m('halong-sunset', 'The sun going down over Ha Long Bay', true),
    m('halong-climb', 'A silhouette at the top of Ti Top mountain'),
  ] },
  { id: 'hong-kong', city: 'Hong Kong', country: 'Hong Kong', sticker: '/wanderwall/stickers/hong-kong.webp', moments: [
    m('hongkong-lion', 'A selfie clip in a 3D lion dance head above the city', true),
    m('hongkong-nye', 'The harbour on New Year’s Eve', true),
    m('hongkong-clouds', 'A cable car selfie in the clouds'),
  ] },
];

/** Real parties, under the trip. */
export const PARTIES: RealMoment[] = [
  m('wedding-cover', 'A wedding guest on his own magazine cover'),
  m('wedding-sparks', 'Cold sparks on a wedding dance floor', true),
  m('gala-portrait', 'A guest in a gold gala Frame'),
  m('wedding-garden', 'A seaside ceremony, seen from the last row', true),
  m('gala-room', 'A ballroom full of gala tables', true),
  m('wedding-table', 'A wedding place setting'),
];

/** The homepage walls' real shots (small copies, 320 wide, so a wall stays light; LiveWall adds the party pictures). */
export const REAL_WALL: string[] = [
  'samui-view', 'wedding-sparks', 'halong-sunset', 'wedding-cover', 'saigon-breakfast', 'gala-room',
  'hongkong-nye', 'wedding-garden', 'singapore-river', 'gala-portrait', 'halong-climb', 'golden-hour',
].map((id) => `${DIR}${id}-s.webp`);

/** The keepsake step's album. */
export const REAL_ALBUM: string[] = ['wedding-sparks', 'wedding-cover', 'wedding-garden', 'wedding-table', 'golden-hour', 'gala-room'].map((id) => `${DIR}${id}.webp`);

/**
 * The section's words. The counts are the map's own on 2 January 2027 (235 shown
 * pins: Vietnam, Hong Kong, Thailand, Singapore, mainland China, Malaysia),
 * rounded well down because guests can remove shots.
 */
export const WILD_COPY = {
  eyebrow: 'Real photos, real places',
  heading: 'Already out in the wild',
  line: 'More than 200 photos and clips from one trip, pinned to a live map as it happened.',
  cta: 'Open the live map',
  parties: 'And on real dance floors',
  partiesLine: 'Weddings and galas, straight from guests’ phones.',
  beamy: 'These are all real. I was there for every one!',
} as const;
