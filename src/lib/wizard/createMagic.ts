/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * createMagic — the words, order and particle field behind quick create's
 * "your event is being made" moment and its reveal (pages/host/wizard/
 * QuickCreate). Owner, 2026-12-01: the page was "so bland … no platform logo,
 * no Beamy, no preview of their actual event … when we're setting it up it
 * should have Beamy, perhaps some effect like snow, sparkles, light glimmers,
 * anything cool and exciting to build the anticipation".
 *
 * Honesty rule: a step is only ever ticked when the work behind it has
 * finished. Creation is two network calls (create the row; dress + go live),
 * so the list has exactly the steps those calls can vouch for.
 *
 * PURE: no React, no DOM, no supabase. Tested in createMagic.test.ts.
 */

/** Where creation has got to. 'done' = the booth is dressed (and live, or not). */
export type MagicPhase = 'creating' | 'setup' | 'done';

export type StepState = 'todo' | 'active' | 'done';

export interface MagicStep {
  id: 'create' | 'dress' | 'live';
  label: string;
  state: StepState;
}

/** What the steps need to know about the template (a slice of EventKit). */
export interface MagicKit {
  id: string;
  /** The kit's name ("Christmas"); unused for the plain brand look. */
  label: string;
  /** True when the kit dresses the event in a theme pack. */
  themed: boolean;
}

const quoted = (name: string): string => `“${name.trim() || 'your event'}”`;

/**
 * The checklist under Beamy. `create` is the event row; `dress` (theme +
 * Looks) and `live` are one call, so they tick together when it returns.
 */
export function creationSteps(kit: MagicKit, eventName: string, looks: number, phase: MagicPhase): MagicStep[] {
  const dressLabel = kit.themed
    ? `Dressing it for ${kit.label} with ${looks} Looks`
    : `Adding ${looks} Looks to your booth`;
  const states: Record<MagicPhase, [StepState, StepState, StepState]> = {
    creating: ['active', 'todo', 'todo'],
    setup: ['done', 'active', 'active'],
    done: ['done', 'done', 'done'],
  };
  const [a, b, c] = states[phase];
  return [
    { id: 'create', label: `Creating ${quoted(eventName)}`, state: a },
    { id: 'dress', label: dressLabel, state: b },
    { id: 'live', label: 'Switching on your live wall', state: c },
  ];
}

/** Beamy's line for each moment (≤ 60 characters: two lines of a phone bubble). */
export function beamyLine(kitId: string, phase: MagicPhase): string {
  if (phase === 'done') return 'Ta-da! Your booth is live.';
  if (phase === 'setup') return 'Packing the Looks and warming up the wall…';
  switch (kitId) {
    case 'christmas': return 'Ooh, Christmas! Let it snow…';
    case 'holiday-party': return 'A holiday party! Polishing the sparkle…';
    case 'birthday': return 'A birthday! Blowing up the balloons…';
    case 'wedding': return 'A wedding! Scattering the petals…';
    default: return 'Hi! I’m making your booth right now…';
  }
}

/**
 * How long the finished checklist stays on screen before the reveal, so the
 * host sees every tick land. Short: the work is already done.
 */
export const REVEAL_HOLD_MS = 1100;

/** One particle: x (%), size scale, fall seconds, start delay (s, negative = mid-fall), sway. */
export type MagicParticle = readonly [x: number, size: number, dur: number, delay: number, sway: number];

/**
 * A deterministic field (no Math.random: every render, test and screenshot
 * is identical). `count` is clamped to 1..60.
 */
export function magicField(count: number): MagicParticle[] {
  const n = Math.max(1, Math.min(60, Math.round(count)));
  return Array.from({ length: n }, (_, i) => {
    const a = (i * 41) % 100;
    const b = ((i * 59) % 19) / 19;
    const c = ((i * 31) % 13) / 13;
    const x = Math.max(0, Math.min(100, a + (b - 0.5) * 4));
    return [x, 0.5 + b * 1.1, 7 + c * 8, -((i * 1.3) % 15), (c - 0.5) * 2] as const;
  });
}

/**
 * The quick-create preview (`/host/new?preview=<kit>`) renders a fake event
 * with no sign-in and no database writes, so reviewers can see the flow on a
 * deploy preview. It must never run on the production site.
 */
export function previewAllowed(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'beamwall.app' || h === 'www.beamwall.app' || h === 'beamwall.netlify.app') return false;
  // Deploy previews have two addresses: Netlify's own, and (since 2026-12-16)
  // deploy-preview-N.preview.beamwall.app, which networks that filter
  // *.netlify.app still reach.
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    /^deploy-preview-\d+--beamwall\.netlify\.app$/.test(h) ||
    /^deploy-preview-\d+\.preview\.beamwall\.app$/.test(h)
  );
}

/**
 * Sample guest shots for the live-wall preview, picked to suit each kit
 * (public/starters; never the Santa hat/beard or elf hat, which the owner
 * keeps off the platform).
 */
const WALL_SAMPLES: Record<string, readonly string[]> = {
  christmas: ['snow-queen', 'deck-the-halls', 'rudolph', 'gingerbread', 'oh-christmas-tree', 'confetti-party'],
  'holiday-party': ['confetti-party', 'deck-the-halls', 'gold-classic', 'snow-queen', 'fiesta', 'equalizer-live'],
  birthday: ['confetti-party', 'equalizer-live', 'fiesta', 'hero-visor', 'game-day', 'gold-classic'],
  wedding: ['game-day', 'soft-portrait', 'gold-classic', 'fiesta', 'confetti-party', 'snow-queen'],
  general: ['confetti-party', 'fiesta', 'equalizer-live', 'gold-classic', 'game-day', 'hero-visor'],
};

/** Six root-relative sample photos for a kit's wall preview. */
export function wallSamples(kitId: string): string[] {
  return (WALL_SAMPLES[kitId] ?? WALL_SAMPLES.general).map((n) => `/starters/${n}.webp`);
}
