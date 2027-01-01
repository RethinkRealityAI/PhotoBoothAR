/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The hub's Features tab: every major thing Beamwall does, one card each, with
 * a real product picture and ONE line a rep can say out loud. The hub's other
 * cheat sheet (CHEAT_SHEET in salesContent.ts) is positioning and rules; this
 * one is "what can it do?" — the list a rep scans before a call.
 *
 * Pure data (no React, no asset imports) so the tests can hold the copy to
 * the house vocabulary: Looks / Frames / Props / Paint / Effects, never the
 * word for photo overlays that the platform retired. Pictures are named by
 * key; HubFeatures.tsx maps every key (typed, so a missing one is a compile
 * error). Claims stay honest: anything plan-gated says so in its tag.
 *
 * Upkeep (docs/HUB-UPKEEP.md): a branch that ships something a host, guest or
 * buyer can see adds or updates its card here in the same branch, with
 * `added` set to the day it goes live, and bumps HUB_UPDATED. The New badge
 * and the "What's new" strip run off `added`, so they never go stale.
 */

/** The lucide icon a card wears (mapped in HubFeatures.tsx). */
export type FeatureIcon =
  | 'qr' | 'frame' | 'crown' | 'paint' | 'sparkles' | 'box' | 'camera' | 'trophy' | 'eye' | 'zap'
  | 'monitor' | 'shield' | 'mail' | 'film' | 'gift' | 'wand' | 'library' | 'wizard' | 'bot' | 'studio'
  | 'handshake' | 'megaphone' | 'users' | 'smartphone' | 'album' | 'music';

/** Real product pictures. `phone` = a 9:16-ish phone screen, `wide` = desktop or a landscape still. */
export type FeatureImageKey =
  | 'guest-welcome' | 'guest-frame' | 'guest-crown' | 'guest-paint' | 'guest-effects' | 'guest-more-looks'
  | 'guest-scenes' | 'guest-doorway'
  | 'guest-challenges' | 'guest-send' | 'world-place' | 'photo-strips' | 'wall-grid' | 'wall-gallery'
  | 'setup-looks' | 'setup-launch' | 'setup-welcome' | 'setup-powerups' | 'studio-editor' | 'library-try-on'
  | 'ai-frame-maker' | 'card-designs' | 'keepsake-film' | 'beamy-reveals' | 'beamy-wave';

export type FeatureTag = 'New' | 'Paid plans' | 'Enterprise add-on' | 'Done for you' | 'Free plan' | 'Coming soon';

export interface Feature {
  id: string;
  title: string;
  /** The line to say. One sentence, plain words, ≤ 140 characters. */
  line: string;
  /** Optional proof point or detail for a follow-up question. ≤ 160 characters. */
  detail?: string;
  icon: FeatureIcon;
  image?: FeatureImageKey;
  /** A commercial tag. 'New' is never set by hand: it comes from `added`. */
  tag?: Exclude<FeatureTag, 'New'>;
  /** The day it went live (`YYYY-MM-DD`). Shows a New badge for NEW_FOR_DAYS. */
  added?: string;
  /** A live page the rep can open in front of the prospect (public, no sign-in). */
  demo?: { label: string; path: string };
}

export interface FeatureGroup {
  id: string;
  eyebrow: string;
  title: string;
  intro: string;
  features: Feature[];
}

/** The public demo event every "show them" link opens. */
export const DEMO_EVENT = 'the-winter-gala';

export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: 'booth',
    eyebrow: 'The booth',
    title: 'A virtual photo booth in every pocket',
    intro: 'Guests scan a QR code and the booth opens in their phone’s browser. Everything they try on is a Look.',
    features: [
      {
        id: 'no-app',
        title: 'Scan and shoot, no app',
        line: 'Guests scan one QR code and the booth opens in their browser: no app, no sign-in, no queue, no hardware to hire.',
        detail: 'Think Snapchat and Instagram, in the browser. Works on any modern iPhone or Android, and every guest shoots at once, so there is never a line.',
        icon: 'qr',
        image: 'guest-welcome',
        demo: { label: 'Open the demo booth', path: `/e/${DEMO_EVENT}/welcome` },
      },
      {
        id: 'fast-return',
        title: 'Quick to reopen',
        line: 'After a guest’s first visit the booth is saved on their phone, so it reopens fast and leans far less on venue wifi.',
        detail: 'The camera tracking, Looks and event art stay on the phone. Updates arrive on their own, so nobody is left on an old version.',
        icon: 'zap',
        added: '2026-11-27',
      },
      {
        id: 'slow-wifi',
        title: 'Made for slow venue wifi',
        line: 'On weak venue wifi the booth keeps going: a tapped 3D prop counts up to 100% on its own tile, and Frames work straight away.',
        detail: 'First visits need some connection. With one-tap sending, a shot that could not go out stays on the phone and goes the next time the booth is opened.',
        icon: 'zap',
        added: '2026-12-22',
      },
      {
        id: 'favourites',
        title: 'Favourites come first',
        line: 'Guests tap the heart on the Looks they love and those lead every row, so a booth with dozens of Looks stays quick to use.',
        detail: 'Favourites can be dragged into any order, and the Looks a guest photographs most follow. It is saved on their own phone, with no sign-in.',
        icon: 'sparkles',
        added: '2026-12-23',
      },
      {
        id: 'frames',
        title: 'Frames',
        line: 'Branded 2D frames around every shot, so the event’s name, colours and logo travel with every photo. Some print each guest’s name.',
        detail: 'Hosts pick from the library; for a custom one, our team designs it with AI in minutes.',
        icon: 'frame',
        image: 'guest-frame',
      },
      {
        id: 'props',
        title: 'Props',
        line: 'Realistic 3D props that follow every face: crowns, hats, masks, jewellery, lit like the room they are in.',
        detail: 'Up to three faces in one shot each get their own prop. Guests pick colourways, like Jamaica and Nigeria flags on masks and shades, and add engraved names.',
        icon: 'crown',
        image: 'guest-crown',
      },
      {
        id: 'paint',
        title: 'Paint',
        line: 'Face paint that moves with every smile: tigers, butterflies, flags, wedding and travel designs, or a logo on a cheek.',
        detail: 'Travel designs include blue-and-white porcelain, a coral reef, midnight fireworks, lotus garlands and a golden dragon.',
        icon: 'paint',
        image: 'guest-paint',
      },
      {
        id: 'living-paint',
        title: 'Paint that reacts',
        line: 'Open your mouth and your face floods with liquid gold, splits into lava or closes into dragon scales.',
        detail: 'Eleven paints with gold leaf, glitter and light that shift as the head turns. Nine answer a smile or open mouth, Christmas and New Year’s ones too.',
        icon: 'paint',
        added: '2026-12-23',
      },
      {
        id: 'effects',
        title: 'Effects',
        line: 'Whole-screen gold glitter, snow, disco lights, soft golden lights and colour grades that layer over any Look.',
        icon: 'sparkles',
        image: 'guest-effects',
      },
      {
        id: 'family-frames',
        title: 'Family name Frames',
        line: 'Guests type their family name and the Frame says it in gold: Happy New Year from the Garcias.',
        detail: 'The name is lettered to fit, stays on their phone, and shows on photos, clips and uploads. We set the Frame up for the event.',
        icon: 'sparkles',
        tag: 'Done for you',
        added: '2026-12-31',
      },
      {
        id: 'animated-frames',
        title: 'Animated frames',
        line: 'Frames that come alive: balloons rise, stars twinkle, petals sway, and the motion is saved in every video.',
        detail: 'Each piece animates in, then keeps moving gently. Guests tap Replay to restart the entrance right before they record.',
        icon: 'film',
        added: '2026-11-26',
      },
      {
        id: 'gesture-looks',
        title: 'Looks that react',
        line: 'Breathe fire, blow a kiss, wink for butterflies, smile for gold glitter: the booth answers your face.',
        detail: 'Switched off on every event for now, so do not demo or promise it. We can turn it back on in one tap.',
        icon: 'sparkles',
        added: '2026-11-26',
      },
      {
        id: 'mix',
        title: 'Mix and match',
        line: 'Guests mix a frame, a prop and an effect into their own Look, or tap a ready-made combo the host built.',
        icon: 'smartphone',
        image: 'guest-more-looks',
      },
      {
        id: 'world',
        title: 'World mode: 3D frames in the room',
        line: 'Flip to the back camera and a life-size frame stands in the room, so friends can step inside it together.',
        detail: 'Point at the floor, tap to place, pinch to resize. Flip back and the face Looks carry on as before.',
        icon: 'box',
        image: 'world-place',
        added: '2026-11-25',
      },
      {
        id: 'scenes',
        title: 'Scenes: be somewhere else',
        line: 'The booth cuts guests out live, no green screen, and puts them on a beach, in a ballroom or on stage in an arena.',
        detail: 'Ten real 360° places that turn with the phone, plus the event name in neon, fireworks and more. We can add the client’s own place.',
        icon: 'camera',
        image: 'guest-scenes',
        added: '2026-12-22',
      },
      {
        id: 'clone-me',
        title: 'Clone me',
        line: 'Strike a pose, tap Clone me, move over and do it again: up to five of the same guest in one photo.',
        detail: 'Works in every scene, in photos and videos, with frames and props on top.',
        icon: 'users',
        added: '2026-12-22',
      },
      {
        id: 'doorway',
        title: 'Doorway: walk into another world',
        line: 'A glowing, life-size door stands in the venue, and guests walk through it into another place.',
        detail: 'The event name glows above it. Once through, the place is all around them, and the venue is back through the door. Uses the back camera.',
        icon: 'box',
        image: 'guest-doorway',
        added: '2026-12-22',
      },
      {
        id: 'ar-sets',
        title: 'AR sets: a scene that builds itself around the guest',
        line: 'Tap the floor and solid 3D pieces fly in and build a scene: a giant book, a cinema front, a skyline. Guests stand in the middle.',
        detail: 'Made for the event, in its own words. Fits an ordinary room and replays with a tap, even on video. Also for launches and brand stands. Back camera.',
        icon: 'sparkles',
        tag: 'Done for you',
        added: '2026-12-27',
      },
      {
        id: 'character',
        title: 'A 3D character to pose with',
        line: 'A mascot jumps into the room life-size, waves, dances when tapped and strikes a pose when the timer runs.',
        detail: 'We build it from the client’s own mascot or a design we make for the event. Guests place it with the back camera and stand beside it.',
        icon: 'users',
        tag: 'Done for you',
        added: '2026-12-22',
      },
      {
        id: 'sky',
        title: 'Sky effects for outdoor events',
        line: 'Point the back camera up and the sky becomes fireworks, a sunset, northern lights or the couple’s names in stars.',
        detail: 'In the Effects tab, in the event colours, with themed sets: Santa’s sleigh or a whale of stars for a cruise. People and buildings stay in front.',
        icon: 'sparkles',
        added: '2026-11-27',
      },
      {
        id: 'decorate',
        title: 'Decorate: paint real 3D pieces in the room',
        line: 'Guests stand a life-size cake, shell, lantern or bust on the floor, then spray-paint, brush or stamp it before they snap.',
        detail: 'About 50 photo-real pieces in sets for weddings, birthdays, the holidays and New Year, including gold number balloons. We switch it on per event.',
        icon: 'wand',
        tag: 'Done for you',
        added: '2026-12-05',
      },
      {
        id: 'modes',
        title: 'Photos, videos and strips',
        line: 'Photos, short videos with sound, and 2-, 3- or 4-shot photo strips laid out in the event’s colours.',
        detail: 'Tap for a photo, hold or double tap for a video. Switch cameras while it records. Videos run up to 30 seconds on Free, 90 on the Event Pass or Beamwall Plus.',
        icon: 'camera',
        image: 'photo-strips',
      },
      {
        id: 'flash',
        title: 'Flash for dark venues',
        line: 'A flash button lights faces in a dark room: the screen glows for selfies, and the phone’s light comes on for the back camera.',
        detail: 'Off, Auto or On. Auto only fires when it’s dark. Videos get a ring light around the screen. The back light works on Android.',
        icon: 'zap',
        added: '2026-12-05',
      },
      {
        id: 'zoom-brightness',
        title: 'Zoom and brightness',
        line: 'Pinch to zoom, go wide with .5× for the whole group, and slide to brighten or darken, like the camera guests already know.',
        detail: '.5× shows on the back camera where the browser allows the wide lens. In bright sun, Auto keeps colour in the sky (mainly Android) and lights faces.',
        icon: 'camera',
        added: '2026-12-22',
      },
      {
        id: 'challenges',
        title: 'Challenges and a leaderboard',
        line: 'Photo missions with points and a leaderboard keep guests shooting all night, and AI checks each shot fits.',
        detail: 'Tap a challenge and the camera opens on it; after sending, guests see their points and the next mission.',
        icon: 'trophy',
        image: 'guest-challenges',
        demo: { label: 'See the challenges', path: `/e/${DEMO_EVENT}/challenges` },
      },
      {
        id: 'surprise',
        title: 'Surprise me',
        line: 'One tap dresses a guest in a random frame, prop and effect, so nobody gets stuck choosing.',
        detail: 'It only picks Looks that work together and never repeats the one already on.',
        icon: 'wand',
        added: '2026-11-27',
      },
      {
        id: 'powerups',
        title: 'Power-Ups',
        line: 'Seven face gestures a host switches on for every Look, from gold glitter to fire breath, plus coloured contacts that follow every glance.',
        detail: 'The face gestures are switched off on every event for now. The contacts still work.',
        icon: 'zap',
        image: 'setup-powerups',
      },
      {
        id: 'booth-intro',
        title: 'Beamy shows guests around',
        line: 'First time in the booth, Beamy gives a ten-second tour in the event’s colours, covering only what that event has.',
        detail: 'It points at the real buttons and ends on a live wall in the event’s name. Hosts can reword it, swap pictures or turn it off.',
        icon: 'smartphone',
        image: 'beamy-wave',
        added: '2026-11-27',
      },
    ],
  },
  {
    id: 'wall',
    eyebrow: 'The big screen',
    title: 'Every shot, live on the wall',
    intro: 'The moment a guest taps Send, their photo beams onto the venue screen. That is the wow in the room.',
    features: [
      {
        id: 'live-wall',
        title: 'Live wall',
        line: 'Every photo beams onto the venue screen the moment it is sent, with a QR code so the whole room joins in.',
        detail: 'Runs on any screen with a browser. Layout, QR codes and sharing sit in one Display menu.',
        icon: 'monitor',
        image: 'wall-grid',
        demo: { label: 'Open the demo wall', path: `/e/${DEMO_EVENT}/wall` },
      },
      {
        id: 'install-wall',
        title: 'Install the wall as an app',
        line: 'Staff can install the live wall on the venue laptop or tablet, so it opens full screen from its own icon, like an app.',
        detail: 'Hosts can install their dashboard the same way. Guests are never asked to install anything: they just open the link.',
        icon: 'smartphone',
        added: '2026-11-27',
      },
      {
        id: 'wall-styles',
        title: 'Wall styles',
        line: 'Grid, gallery, 3D carousel or a wall + leaderboard split screen, with arrival effects styled to match the event.',
        icon: 'sparkles',
        image: 'wall-gallery',
      },
      {
        id: 'wall-album',
        title: 'Album mode',
        line: 'The wall becomes a photo album: shots stamped on the pages at a slight tilt, and the book turns a page every few seconds.',
        detail: 'New photos start new pages. The wall can also rotate between layouts on its own, with a crossfade, flip, wipe or spotlight.',
        icon: 'album',
        added: '2026-11-27',
        demo: { label: 'Open the album wall', path: '/e/guest-magic-test/wall' },
      },
      {
        id: 'wall-browse',
        title: 'Flip through the wall',
        line: 'Anyone at the screen can swipe or tap arrows to page through every wall style, newest photos first, then it carries on by itself.',
        detail: 'Works on touch screens, laptops and with arrow keys. Arrows only show when someone touches the screen.',
        icon: 'monitor',
        added: '2026-12-05',
        demo: { label: 'Try it on the demo wall', path: '/e/guest-magic-test/wall' },
      },
      {
        id: 'wall-music',
        title: 'Music for the room',
        line: 'Hosts pick a mood (ambient, chill, lounge or upbeat) and the venue screen plays it, crossfading song to song.',
        detail: 'Every song is public domain (CC0): no licence fee, no credit needed, fine at paid events. Never plays on guests’ phones.',
        icon: 'music',
        added: '2026-11-27',
      },
      {
        id: 'send',
        title: 'One tap to send',
        line: 'Guests add a name or note and send in one tap; they keep a copy on their phone too.',
        icon: 'users',
        image: 'guest-send',
      },
      {
        id: 'quick-send',
        title: 'Snap, send, keep shooting',
        line: 'One tap sends the photo to the live wall in the background, and the camera is ready again for the next shot.',
        detail: 'We switch it on per event. A small tray shows each photo going up, and one the phone cuts off mid-send tries again by itself.',
        icon: 'zap',
        tag: 'Done for you',
        added: '2026-12-27',
      },
      {
        id: 'upload',
        title: 'Upload from the camera roll',
        line: 'Guests post photos they already took, in any of the event’s Frames, magazine covers included, cropped to fit with a pinch.',
        detail: 'Photos keep their natural shape, never stretched: drag, pinch, or show the whole photo. Open on every new event; hosts can set a passcode or close it.',
        icon: 'album',
        added: '2026-12-08',
      },
      {
        id: 'keep-shot',
        title: 'Download or share, your pick',
        line: 'Separate Download and Share buttons hand guests the real photo or clip: straight to their phone, or on to Instagram and WhatsApp.',
        detail: 'Every share carries the event’s name, so each post is free reach for the host.',
        icon: 'smartphone',
        added: '2026-11-30',
      },
      {
        id: 'touch-up',
        title: 'Touch up looks',
        line: 'Guests pick a colour look before sending: Natural Fix, Event Glow or Crisp Pop. A real photo grade, never an AI redraw.',
        detail: 'Live previews of their own photo, Natural Fix by default, the Frame left exactly as designed. The chosen look is what gets saved, shared and put on the wall.',
        icon: 'camera',
        added: '2026-12-13',
      },
      {
        id: 'reactions',
        title: 'Live reactions',
        line: 'Guests tap a heart or a laugh on any photo and it floats up from that photo on the big screen.',
        detail: 'A big “See the live wall” button on the “Sent!” screen, in a colour picked to complement the event’s theme, opens the whole wall with the guest’s photo first.',
        icon: 'sparkles',
        added: '2026-11-27',
      },
      {
        id: 'moderation',
        title: 'Moderation',
        line: 'Hosts approve or hide any photo from their phone, so nothing lands on the wall they would not want there.',
        icon: 'shield',
      },
      {
        id: 'photo-check',
        title: 'Photo safety check',
        line: 'AI looks at every new photo before it reaches the big screen, and holds anything unsuitable for the host to decide.',
        detail: 'Takes a couple of seconds. A helper, not a guarantee: if it cannot look, the photo goes up. Hosts can switch it off. No face recognition.',
        icon: 'shield',
        tag: 'Coming soon',
      },
      {
        id: 'guest-remove',
        title: 'Guests control their own photos',
        line: 'Guests can take their own photos off the wall, one or all at once, with a few seconds to undo.',
        detail: 'Only the phone that took a photo can remove it, so nobody can delete someone else’s.',
        icon: 'smartphone',
        added: '2026-11-27',
      },
      {
        id: 'me-event-photos',
        title: 'One link, everyone’s photos',
        line: 'Send friends the My photos link after the party and they see the night’s photos, even if they never used the booth.',
        detail: 'Guests who took photos on their own phone still see theirs first. Everyone else gets the newest ones and a button to the full wall.',
        icon: 'smartphone',
        added: '2026-12-25',
      },
      {
        id: 'guest-accounts',
        title: 'Guests keep their photos',
        line: 'One tap saves a guest’s photos to a free account, and they can open them on any phone, from every event they have been to.',
        detail: 'No sign-in is ever needed to use the booth. On a shared phone we ask whose photos they are before saving anything.',
        icon: 'smartphone',
        added: '2027-01-01',
      },
      {
        id: 'tags-search',
        title: 'Tag friends, search the wall',
        line: 'Guests tag who is in a photo and add hashtags like #afterparty, then search the wall to find every photo of a friend.',
        detail: 'The host’s own hashtags are one tap. Search puts the guest’s own photos first. Anyone can take their name off a photo, and hosts can remove any tag.',
        icon: 'users',
        added: '2026-12-05',
      },
      {
        id: 'smart-search',
        title: 'Search by what is in the photo',
        line: 'Type beach, cake or dancing and the wall finds those photos, even when nobody tagged them. It works on the photo map too.',
        detail: 'Part of Photo AI. It names things and places, never people.',
        icon: 'eye',
        tag: 'Coming soon',
      },
      {
        id: 'caption-ideas',
        title: 'Caption ideas',
        line: 'Stuck for words? The booth suggests captions for the photo a guest just took, and they can change them or write their own.',
        detail: 'Guests can edit their caption later from My photos. Part of Photo AI.',
        icon: 'wand',
        tag: 'Coming soon',
      },
      {
        id: 'trip-story',
        title: 'Trip story',
        line: 'Each day on the photo map becomes a short illustrated diary, written from the places and photos guests pinned.',
        detail: 'Made for cruises, tours and retreats. The host can rewrite or hide any day. Part of Photo AI.',
        icon: 'album',
        tag: 'Coming soon',
      },
      {
        id: 'wall-save',
        title: 'Save the whole wall',
        line: 'Guests and hosts pick as many photos and clips off the wall as they like, or all of them, and save them in one go.',
        detail: 'Straight to Photos on an iPhone, or one .zip. Search results save in one tap. Never shown on the projected venue screen.',
        icon: 'smartphone',
        added: '2026-12-06',
        demo: { label: 'Try it on the demo wall', path: '/e/guest-magic-test/wall' },
      },
      {
        id: 'wanderwall',
        title: 'Wanderwall: a live photo map',
        line: 'Every photo pinned on a live 3D globe, an illustrated trip map you can play, and a photo wall for every destination.',
        detail: 'Free on every plan. Hosts pick wall, map or both in Settings. Snap or upload, save one photo or all. AI adds places and city stickers. beamwall.app/wanderwall',
        icon: 'sparkles',
        added: '2026-12-17',
      },
    ],
  },
  {
    id: 'after',
    eyebrow: 'After the night',
    title: 'Keepsakes people actually keep',
    intro: 'The event keeps working after the lights go up. Everything here is digital, nothing to print or post.',
    features: [
      {
        id: 'album',
        title: 'Digital album by email',
        line: 'Next morning, guests get a digital album by email, with a recap page of the whole night.',
        icon: 'mail',
      },
      {
        id: 'highlights',
        title: 'Highlights',
        line: 'The best photos of the night lead the album on their own, and the host can swap any of them.',
        detail: 'Picked for light, sharpness and the moment, never for how anyone looks. Part of Photo AI.',
        icon: 'sparkles',
        tag: 'Coming soon',
      },
      {
        id: 'film',
        title: 'Keepsake film',
        line: 'A short highlight film of the night, made from the guests’ own photos and sent with the next-morning album email.',
        detail: 'About 40 seconds, set to music. Included with the Event Pass and Beamwall Plus.',
        icon: 'film',
        image: 'keepsake-film',
        tag: 'Paid plans',
      },
      {
        id: 'cards',
        title: 'Birthday and celebration cards',
        line: 'Friends anywhere add a photo, video or note to one digital card, and it arrives on the day, right on time.',
        detail: '22 animated designs, including Christmas Eve and Holiday sparkle. Friends can record their message in the AR booth.',
        icon: 'gift',
        image: 'card-designs',
        demo: { label: 'Browse card designs', path: '/card-designs' },
      },
      {
        id: 'popup-cards',
        title: 'Pop-up signing card',
        line: 'A real-feeling 3D card that opens with a pop-up scene. Everyone signs inside in their own hand, with a photo, video or voice note.',
        detail: 'One design per occasion is included; showpieces and foil inks are 40 credits a card. Signers never pay. Events we build get a card painted for them.',
        icon: 'gift',
        added: '2026-12-17',
      },
    ],
  },
  {
    id: 'hosts',
    eyebrow: 'For hosts',
    title: 'Set up in minutes, not days',
    intro: 'A host goes from sign-up to a live event on their phone without calling anyone.',
    features: [
      {
        id: 'quick-start',
        title: 'Live in seconds',
        line: 'A host types the event name and watches Beamy build it in their theme: live booth, QR code and live wall in seconds.',
        detail: 'The starter booth has gold frames, HD 3D props, face paint and effects, none with another client’s name on them.',
        icon: 'sparkles',
        image: 'setup-launch',
        added: '2026-12-02',
      },
      {
        id: 'event-templates',
        title: 'Event templates',
        line: 'Pick Birthday, Wedding, Christmas or Holiday party and the whole event is dressed in one tap: theme, Looks, live wall and cards.',
        detail: 'Each template brings a painted backdrop, matching Looks, a styled live wall and a card design. The theme and Beamy then follow hosts and guests on every screen.',
        icon: 'wand',
        image: 'setup-launch',
        added: '2026-12-01',
      },
      {
        id: 'wizard',
        title: 'Host setup wizard',
        line: 'A guided setup takes a host from name and date to Looks, challenges, live wall and launch in minutes.',
        icon: 'wizard',
        image: 'setup-looks',
      },
      {
        id: 'ai-frames',
        title: 'AI frame maker',
        line: 'Describe a vibe and our team’s AI designs custom frames in the event’s colours in minutes.',
        detail: 'Hosts can’t run it themselves yet (it is being refined), so offer it as part of done-for-you.',
        icon: 'wand',
        tag: 'Done for you',
        image: 'ai-frame-maker',
      },
      {
        id: 'design-match',
        title: 'Frames from the client’s own designs',
        line: 'Send us the client’s invite or cover art and we turn it into booth Frames that match it, plus a full event theme in their colours.',
        detail: 'Example: a 40th styled as a magazine cover, one Frame per quote, her book cover redrawn crisp, a Pink Noir theme and a custom 3D tiara.',
        icon: 'wand',
        tag: 'Done for you',
        image: 'ai-frame-maker',
      },
      {
        id: 'library',
        title: 'Shared library',
        line: 'A growing library of ready Looks for weddings, galas, birthdays and festive nights; try any on before adding it.',
        icon: 'library',
        image: 'library-try-on',
      },
      {
        id: 'welcome',
        title: 'Branded welcome page',
        line: 'Each event gets its own welcome page: its colours, its name, and a stack of photos wearing its own Frames.',
        icon: 'qr',
        image: 'setup-welcome',
      },
      {
        id: 'copilot',
        title: 'AI assistant',
        line: 'Soon hosts can ask an assistant in plain words to build or change their event: “add a toast challenge”.',
        detail: 'Not open to hosts yet. Don’t promise it as live; the setup wizard covers the same ground today.',
        icon: 'bot',
        tag: 'Coming soon',
      },
      {
        id: 'launch',
        title: 'Go live and share',
        line: 'One tap to go live, with a printable QR sign and a share link ready to send.',
        icon: 'megaphone',
        image: 'setup-launch',
      },
      {
        id: 'qr-signs',
        title: 'Printable QR signs',
        line: 'Hosts pick one of 24 designed QR signs and table cards, add their own words, and print a crisp PDF at any size.',
        detail: 'Designs for every occasion, words placed where they read on the art. Anyone can try it, no sign-in: beamwall.app/qr-cards/try/demo',
        icon: 'qr',
        added: '2026-11-25',
      },
      {
        id: 'holiday-plans',
        title: 'First party free, then $29',
        line: 'Every feature for everyone: first party free, then a $29 Event Pass ($19 until Jan 6) or Plus at $10 a month.',
        detail: 'Free: 1 event, 500 photos & videos, kept 30 days. Plus is for personal use; businesses hosting for clients go to Signature or Partner.',
        icon: 'gift',
        added: '2026-12-01',
      },
    ],
  },
  {
    id: 'premium',
    eyebrow: 'Premium and services',
    title: 'When they want it custom',
    intro: 'For brands, agencies and planners who want their own pieces, or want us to do it all.',
    features: [
      {
        id: 'studio',
        title: 'Studio',
        line: 'A pro editor to build bespoke 3D Props, scenes and Looks from scratch, for agencies and brands.',
        detail: 'Our team runs it for enterprise clients and done-for-you work; hosts set up through the wizard and never open it themselves.',
        icon: 'studio',
        image: 'studio-editor',
        tag: 'Enterprise add-on',
      },
      {
        id: 'dfy',
        title: 'Done for you',
        line: 'We build the whole event remotely: custom frames, 3D Props, challenges, wall and keepsakes. You get the link.',
        detail: 'Fully remote. Nothing for us to do on the day, no venue visit needed.',
        icon: 'handshake',
        image: 'beamy-wave',
        tag: 'Done for you',
      },
      {
        id: 'guest-of-honour',
        title: 'Starring the guest of honour',
        line: 'We build the booth around the person being celebrated: their own photos on the welcome page, their words as 3D Props.',
        detail: 'Examples: photo masks so every guest can wear the birthday face, a 40th with her book quotes in 3D, “Be the Bride” face cut-outs at a wedding.',
        icon: 'crown',
        tag: 'Done for you',
        added: '2026-12-16',
      },
      {
        id: 'reveals',
        title: 'Beamy reveal emails',
        line: 'Customers hear about new features and offers through playful emails they unlock with Beamy.',
        detail: 'Our own marketing, not a customer tool. Good proof of the polish they are buying.',
        icon: 'megaphone',
        image: 'beamy-reveals',
      },
    ],
  },
];

/** If you only have 30 seconds: the five lines that carry the pitch. */
export const FAST_FIVE: string[] = [
  'It is an immersive virtual photo booth: think Snapchat and Instagram, in the browser. No app, no sign-in.',
  'They try on Looks: branded Frames, 3D Props, face Paint and Effects.',
  'Every photo beams onto the venue’s big screen the moment it is sent.',
  'Challenges and a leaderboard keep the whole room shooting all night.',
  'Next morning everyone gets a digital album, plus a film on paid plans.',
];

/** Every feature, flat (search, tests). */
export const ALL_FEATURES: Feature[] = FEATURE_GROUPS.flatMap((g) => g.features);

/** Case-insensitive match over title, line and detail. Empty query = everything. */
export function searchFeatures(groups: FeatureGroup[], query: string): FeatureGroup[] {
  const q = query.trim().toLowerCase();
  if (q === '') return groups;
  return groups
    .map((g) => ({
      ...g,
      features: g.features.filter((f) => `${f.title} ${f.line} ${f.detail ?? ''} ${featureTags(f).join(' ')}`.toLowerCase().includes(q)),
    }))
    .filter((g) => g.features.length > 0);
}

// ── Freshness ──────────────────────────────────────────────────────────────

/** The day someone last checked this whole hub against what shipped. Bump it
 *  on every hub update; the Features tab shows it so reps know it is current. */
export const HUB_UPDATED = '2027-01-01';

/** How long a feature wears the New badge after it goes live. */
export const NEW_FOR_DAYS = 21;

/** `YYYY-MM-DD` → a whole-day number (UTC calendar days, so no DST drift).
 *  null for anything that is not a real date. */
export function isoDayNumber(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1; // JS months are 0-based
  const d = Number(m[3]);
  const t = Date.UTC(y, mo, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo || back.getUTCDate() !== d) return null;
  return Math.round(t / 86_400_000);
}

/** Today's whole-day number in the reader's local calendar. */
function localDayNumber(now: Date): number {
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);
}

/** How many days since the feature went live; null when it has no date.
 *  Traces: added 2026-01-31, today 2026-02-01 → 1; added 2026-12-31, today
 *  2027-01-01 → 1; added 2026-03-07, today 2026-03-09 (US DST switch) → 2. */
export function daysSinceAdded(f: Pick<Feature, 'added'>, now: Date = new Date()): number | null {
  if (f.added === undefined) return null;
  const day = isoDayNumber(f.added);
  return day === null ? null : localDayNumber(now) - day;
}

/** New = went live within the last NEW_FOR_DAYS days, window [0, NEW_FOR_DAYS). */
export function isNewFeature(f: Pick<Feature, 'added'>, now: Date = new Date()): boolean {
  const days = daysSinceAdded(f, now);
  return days !== null && days >= 0 && days < NEW_FOR_DAYS;
}

/** The badges a card shows: New (if fresh) first, then its commercial tag. */
export function featureTags(f: Pick<Feature, 'added' | 'tag'>, now: Date = new Date()): FeatureTag[] {
  const out: FeatureTag[] = [];
  if (isNewFeature(f, now)) out.push('New');
  if (f.tag !== undefined) out.push(f.tag);
  return out;
}

/** The newest features, newest first, for the "What's new" strip. */
export function whatsNew(now: Date = new Date(), limit = 8): Feature[] {
  return ALL_FEATURES
    .filter((f) => isNewFeature(f, now))
    .sort((a, b) => (isoDayNumber(b.added ?? '') ?? 0) - (isoDayNumber(a.added ?? '') ?? 0))
    .slice(0, limit);
}
