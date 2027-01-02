/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Showcase events: real, polished events the partnerships team can send to a
 * prospect as proof ("scan this, try the booth, see the wall"). Shown in the
 * hub's Showcase tab with a copyable link and a scannable / downloadable QR.
 *
 * Links are ABSOLUTE production URLs on purpose: collateral must point at the
 * live product even when the hub is opened on a deploy preview.
 *
 * Two kinds:
 *  - 'platform' — an event on beamwall.app (`/e/<slug>/…`).
 *  - 'legacy'   — one of the three original single-event sites frozen on the
 *                 `legacy-events` branch, each on its own Netlify domain.
 *
 * 'client' events are case studies: real clients' booths we built. Reps show
 * them in a meeting freely; sending the link on needs Dapo's OK (the hub says
 * so on the card). `proof` is the hub-only story a rep can tell.
 *
 * Never list test events here (salesShowcase.test.ts enforces it). Upkeep:
 * docs/HUB-UPKEEP.md (add a client event once it is live and worth showing).
 */

export const PLATFORM_ORIGIN = 'https://beamwall.app';

export type ShowcaseLinkId = 'booth' | 'wall';

export interface ShowcaseEvent {
  id: string;
  name: string;
  /** Short label shown above the name. */
  kind: string;
  /** One line on why this event sells. */
  pitch: string;
  /** Drives the badge. 'client' = a real client's event (a case study). */
  tier: 'flagship' | 'client' | 'legacy' | 'demo';
  /** Hub-only case-study line: what we built and how it went. Honest numbers only. */
  proof?: string;
  /** salesImages key for the card art. */
  image: string;
  /** Accent glow as "r, g, b". */
  rgb: string;
  /** True when the wall shows a real client's guests (needs the host's OK to share). */
  realGuests: boolean;
  links: Record<ShowcaseLinkId, string>;
}

function platformLinks(slug: string): Record<ShowcaseLinkId, string> {
  return {
    booth: `${PLATFORM_ORIGIN}/e/${slug}/welcome`,
    wall: `${PLATFORM_ORIGIN}/e/${slug}/wall`,
  };
}

function legacyLinks(site: string): Record<ShowcaseLinkId, string> {
  const origin = `https://${site}.netlify.app`;
  return { booth: `${origin}/booth`, wall: `${origin}/wall` };
}

export const SHOWCASE_LINK_LABEL: Record<ShowcaseLinkId, string> = {
  booth: 'Guest booth',
  wall: 'Live wall',
};

export const SHOWCASE_EVENTS: readonly ShowcaseEvent[] = [
  {
    id: 'lynxxx-birthday',
    name: 'Lynxxx’s Birthday',
    kind: 'Birthday',
    pitch: 'Our flagship: custom 3D shades, a matchday beanie, face paints and a neon-red live wall.',
    tier: 'flagship',
    image: 'beamy-crown',
    rgb: '255, 70, 90',
    realGuests: true,
    links: platformLinks('lynxxx-birthday'),
  },
  {
    id: 'foreverwedo',
    name: 'Mariba & Philip',
    kind: 'Destination wedding',
    pitch: 'A three-day wedding in Jamaica: island theme, couple-branded Frames, masks in both flags and “Be the Bride” face cut-outs.',
    tier: 'client',
    image: 'event-foreverwedo',
    rgb: '255, 150, 90',
    realGuests: true,
    proof: '178 photos and videos on the wall over the weekend, 41% of them video. Most came from one booth phone the couple’s team passed round, so a staffed phone works.',
    links: platformLinks('foreverwedo'),
  },
  {
    id: 'ollachi-40th',
    name: 'Ollachi’s 40th',
    kind: 'Birthday · magazine cover',
    pitch: 'Built from the client’s own cover designs: magazine Frames, her book quotes as 3D Props and a pink-and-gold theme.',
    tier: 'client',
    image: 'event-ollachi',
    rgb: '255, 20, 147',
    realGuests: false,
    proof: 'Turned around from her artwork in a few rounds of feedback. The party is in 2027, so show the booth, not the wall.',
    links: platformLinks('ollachi-40th'),
  },
  {
    id: 'eden-christmas',
    name: 'Eden Christmas Beach Party',
    kind: 'Christmas party',
    pitch: 'A 70s Riviera Christmas built from the host’s poster: five Frames, a sun hat and leopard Santa hat, and shades printed EDEN / XMAS.',
    tier: 'client',
    image: 'event-eden',
    rgb: '255, 170, 140',
    realGuests: true,
    proof: 'Ran Sun Dec 20 in Lagos with a printed QR flyer in the same art. 10 photos and a clip on the wall, all from one phone, so sell the build, not the numbers.',
    links: platformLinks('eden-christmas'),
  },
  {
    id: 'solstice-voyage',
    name: 'Holiday Voyage (cruise concept)',
    kind: 'Cruise and travel',
    pitch: 'A 15-night Asia cruise as one booth: 80 Frames for ports, beach days, caves, top sights and New Year’s Eve in Hong Kong, HD Props, gala masks guests recolour, living Paints, Santa’s sleigh in the sky, a boarding pass with each guest’s name.',
    tier: 'demo',
    image: 'event-voyage',
    rgb: '233, 199, 123',
    realGuests: true,
    proof: 'A concept we built to pitch a cruise line, now in use on the real sailing (Dec 18 to Jan 2): 264 photos and clips by Jan 2 from 6 phones, most from one. Its clips are on our homepage. The wall link opens the photo map. No cruise line logo.',
    links: platformLinks('solstice-voyage'),
  },
  {
    id: 'the-winter-gala',
    name: 'The Winter Gala',
    kind: 'Gala',
    pitch: 'The full demo: every Power-Up, 3D props, Christmas Looks, challenges and a gold-glow wall.',
    tier: 'demo',
    image: 'beamy-tophat',
    rgb: '214, 178, 92',
    realGuests: false,
    links: platformLinks('the-winter-gala'),
  },
  {
    id: 'hope-gala',
    name: 'SCAGO Hope Gala',
    kind: 'Charity gala',
    pitch: 'Our first client event: a charity gala and awards night with a branded booth and wall.',
    tier: 'legacy',
    image: 'beamy-gala',
    rgb: '120, 150, 255',
    realGuests: true,
    links: legacyLinks('galabooth'),
  },
  {
    id: 'detola-wuyi',
    name: 'Detola & Wuyi',
    kind: 'Wedding',
    pitch: 'A Nigerian wedding with its own crest, couple-branded frames and a guest photo wall.',
    tier: 'legacy',
    image: 'beamy-asoebi',
    rgb: '232, 196, 120',
    realGuests: true,
    links: legacyLinks('theadetoyis'),
  },
  {
    id: 'jenna-jake',
    name: 'Jenna & Jake',
    kind: 'Wedding',
    pitch: 'A romantic wedding booth with soft, couple-branded frames.',
    tier: 'legacy',
    image: 'beamy-wedding',
    rgb: '240, 170, 200',
    realGuests: true,
    links: legacyLinks('jennajake'),
  },
];

/** A file-safe name for a downloaded QR: `<event>-<link>-qr.png`. */
export function qrFileName(ev: Pick<ShowcaseEvent, 'id'>, link: ShowcaseLinkId): string {
  return `${ev.id}-${link}-qr.png`;
}

/** The message pasted with a link: what it is and what to do with it. */
export function showcaseShareText(ev: Pick<ShowcaseEvent, 'name'>, link: ShowcaseLinkId): string {
  return link === 'booth'
    ? `Try the ${ev.name} photo booth on your phone. No app needed:`
    : `See the ${ev.name} live photo wall:`;
}
