/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The platform's words for what a guest can try on — ONE source, so the booth,
 * the host setup wizard, the library, Studio and the guides can never call the
 * same thing two different names.
 *
 *   Looks   — the umbrella: anything a guest can put on in the booth.
 *   Frames  — 2D borders and overlays drawn over the photo.
 *   Props   — 3D pieces worn on the head, face or hand (shades, hats, crowns).
 *   Paint   — face paint, painted onto the tracked face (it sits on the skin,
 *             so it is not "worn" like a prop, and guests look for it by name).
 *   Effects — whole-screen glow, sparkle and colour grades.
 *
 * "Filters" is deliberately NOT one of them: people use it for every kind of
 * AR, so it would blur the four apart. Dapo approved these terms 2026-11-23.
 */

export type LookTab = 'frames' | 'props' | 'paint' | 'effects';
/** The booth strip's tabs: the four Looks, Scenes, plus Decor where an event has it. */
export type BoothTab = LookTab | 'scenes' | 'decor';

export interface LookTabTerm {
  id: LookTab;
  /** The tab label — short enough that all four fit one phone row. */
  short: string;
  /** The longer name for headings and the setup wizard. */
  label: string;
  /** Singular, lower case, for sentences ("Pick a frame"). */
  noun: string;
}

/** Tab order everywhere: the host-made looks lead, generic effects come last. */
export const LOOK_TABS: readonly LookTabTerm[] = [
  { id: 'frames', short: 'Frames', label: 'Frames', noun: 'frame' },
  { id: 'props', short: 'Props', label: '3D props', noun: 'prop' },
  { id: 'paint', short: 'Paint', label: 'Face paint', noun: 'face paint' },
  { id: 'effects', short: 'Effects', label: 'Effects', noun: 'effect' },
];

/**
 * The booth strip's tabs. Decor (Decorate mode, Dapo 2026-12-02) is not a
 * Look a guest wears: it places pieces in the room and paints them on the AR
 * page, so it is a booth tab only (never in the wizard or the guides' Looks),
 * shown only when an event has a decor set switched on.
 *
 * Scenes (lib/scenes) change what is BEHIND the guest: a booth tab only too,
 * on every platform event that has not switched it off.
 */
export const BOOTH_TABS: readonly { id: BoothTab; short: string; label: string; noun: string }[] = [
  ...LOOK_TABS.slice(0, 1),
  { id: 'scenes', short: 'Scenes', label: 'Scenes', noun: 'scene' },
  ...LOOK_TABS.slice(1),
  { id: 'decor', short: 'Decor', label: 'Decorate', noun: 'piece' },
];

export const LOOK_TAB_SHORT = Object.fromEntries(BOOTH_TABS.map((t) => [t.id, t.short])) as Record<BoothTab, string>;
