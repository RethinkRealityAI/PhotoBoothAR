/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Scenes, part 1: which ones exist and how the booth reaches them. PURE (no
 * DOM, no WebGL), so it is unit-tested in node.
 *
 * WHAT: the booth cuts the guest out of the camera picture as they move and
 * changes what is BEHIND them. Two kinds:
 *   · worlds: a real 360 degree place (a beach, a ballroom, a snowy square)
 *     that turns with the phone, so the guest is standing in it;
 *   · moods: the room stays, and something happens to it (it blurs, loses its
 *     colour, lights up with the event's name, fills with fireworks).
 * They have their own tab and their own slot, so a scene combines with one
 * frame, one prop, one paint and one effect.
 *
 * The same worlds are the far side of the AR doorway (PortalScene): the guest
 * stands a doorway up in the room and walks through it.
 *
 * WHERE: platform events only. An event can add its own places, hide ours, or
 * switch the tab off: `events.config.scenes` (normalizeEventScenes).
 */
import type { Experience } from '../../types';
import { resolveSceneImageUrl } from '../sceneThemes';

/** What drifts past in front of the guest. */
export type SceneFront = 'none' | 'snow' | 'dust' | 'confetti' | 'petals';
export const SCENE_FRONTS: readonly SceneFront[] = ['none', 'snow', 'dust', 'confetti', 'petals'];

export interface SceneWorld {
  kind: 'world';
  id: string;
  name: string;
  /** One line for the guides. */
  blurb: string;
  /** The panorama (equirectangular when span is 360, else a wide picture). */
  image: string;
  thumb: string;
  /** How much of the horizon the picture covers, in degrees. */
  span: number;
  /** Where in the picture the guest stands in front of: 0 (left) to 1. */
  heading: number;
  front: SceneFront;
}

export const MOOD_IDS = ['blur', 'pop', 'aura', 'name', 'fireworks', 'trail'] as const;
export type MoodId = typeof MOOD_IDS[number];

export interface SceneMood {
  kind: 'mood';
  id: MoodId;
  name: string;
  blurb: string;
  thumb: string;
}

export type Scene = SceneWorld | SceneMood;

const world = (
  id: string, name: string, heading: number, front: SceneFront, blurb: string,
): SceneWorld => ({
  kind: 'world', id, name, blurb, heading, front, span: 360,
  image: `/worlds/${id}.webp`, thumb: `/worlds/thumbs/${id}.webp`,
});

/** Our own places: Poly Haven panoramas (CC0), built by scripts/worlds/build.py. */
export const SCENE_WORLDS: readonly SceneWorld[] = [
  world('sunset', 'Fiery Sunset', 0.63, 'dust', 'A rocky shore under a sky on fire.'),
  world('city', 'City Lights', 0.63, 'none', 'A neon skyline across the river at night.'),
  world('ballroom', 'Ballroom', 0.47, 'dust', 'A gilded hall under a chandelier.'),
  world('beach', 'Hidden Cove', 0.5, 'none', 'Clear shallows and smooth boulders in the sun.'),
  world('snow-village', 'Snow Village', 0.5, 'snow', 'A lit Christmas tree on a snowy square at night.'),
  world('arena', 'Centre Stage', 0.51, 'confetti', 'The middle of an arena with every light on.'),
  world('milky-way', 'Milky Way', 0.47, 'dust', 'The desert under a sky full of stars.'),
  world('waterfall', 'Waterfall', 0.36, 'none', 'A hidden pool in the forest.'),
  world('golden-sea', 'Golden Sea', 0.58, 'dust', 'The sun going down over open water.'),
  world('snow-forest', 'Winter Walk', 0.41, 'snow', 'A white path between tall winter trees.'),
];

const mood = (id: MoodId, name: string, blurb: string): SceneMood => ({ kind: 'mood', id, name, blurb, thumb: `/worlds/thumbs/mood-${id}.webp` });

export const SCENE_MOODS: readonly SceneMood[] = [
  mood('name', 'Name in Lights', 'The event name glowing in neon behind you.'),
  mood('fireworks', 'Fireworks', 'Fireworks in the event colours, right behind you.'),
  mood('aura', 'Neon Aura', 'A glowing outline that follows every move.'),
  mood('trail', 'Motion Trail', 'Move, and copies of you follow in the event colours.'),
  mood('blur', 'Portrait Blur', 'The room melts away behind you.'),
  mood('pop', 'Colour Pop', 'You in colour, everything else in black and white.'),
];

/* ------------------------------------------------------------------ */
/* An event's own places                                                */
/* ------------------------------------------------------------------ */

export interface EventScenes {
  /** No Scenes tab at all. */
  off: boolean;
  /** Ids of our scenes this event does not want. */
  hidden: readonly string[];
  /** The event's own places. They lead the row. */
  custom: readonly SceneWorld[];
}

export const MAX_CUSTOM_SCENES = 16;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/**
 * Total coercion of `events.config.scenes`:
 *   { off?: true, hidden?: string[], custom?: [{ id, name, image, thumb?,
 *     span?, heading?, front?, blurb? }] }
 * An image must be one of our own files or a public storage object, like every
 * other scene image (lib/sceneThemes). Anything invalid is dropped.
 */
export function normalizeEventScenes(raw: unknown): EventScenes | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const hidden = Array.isArray(r.hidden) ? r.hidden.filter((h): h is string => typeof h === 'string').slice(0, 60) : [];
  const custom: SceneWorld[] = [];
  const taken = new Set<string>([...SCENE_WORLDS, ...SCENE_MOODS].map((s) => s.id));
  for (const c of Array.isArray(r.custom) ? r.custom : []) {
    if (custom.length >= MAX_CUSTOM_SCENES) break;
    if (!c || typeof c !== 'object') continue;
    const o = c as Record<string, unknown>;
    const image = resolveSceneImageUrl(o.image);
    if (typeof o.id !== 'string' || !ID_RE.test(o.id) || taken.has(o.id) || !image) continue;
    const name = typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, 32) : '';
    if (name === '') continue;
    taken.add(o.id);
    custom.push({
      kind: 'world',
      id: o.id,
      name,
      blurb: typeof o.blurb === 'string' ? o.blurb.trim().slice(0, 140) : '',
      image,
      thumb: resolveSceneImageUrl(o.thumb) ?? image,
      span: num(o.span, 60, 360, 120),
      heading: num(o.heading, 0, 1, 0.5),
      front: SCENE_FRONTS.includes(o.front as SceneFront) ? (o.front as SceneFront) : 'none',
    });
  }
  const off = r.off === true;
  if (!off && hidden.length === 0 && custom.length === 0) return undefined;
  return { off, hidden, custom };
}

/** Every scene an event offers, its own places first. */
export function eventScenes(cfg?: EventScenes | null): Scene[] {
  if (cfg?.off) return [];
  const hidden = new Set(cfg?.hidden ?? []);
  return [...(cfg?.custom ?? []), ...SCENE_WORLDS, ...SCENE_MOODS].filter((s) => !hidden.has(s.id));
}

export function eventWorlds(cfg?: EventScenes | null): SceneWorld[] {
  return eventScenes(cfg).filter((s): s is SceneWorld => s.kind === 'world');
}

/* ------------------------------------------------------------------ */
/* Tiles                                                                */
/* ------------------------------------------------------------------ */

export const SCENE_PREFIX = 'scene:';
/** The doorway's tile and its AR page id: `portal:<world id>`. */
export const PORTAL_PREFIX = 'portal:';
export const PORTAL_TILE_ID = `${SCENE_PREFIX}doorway`;

const NOW = '2026-01-01T00:00:00Z';

function tile(id: string, name: string, thumb: string, order: number, backdrop: NonNullable<Experience['config']['backdrop']>): Experience {
  return {
    id, name, created_at: NOW, updated_at: NOW, is_published: true, featured: true, sort_order: order,
    thumbnail_url: thumb, kind: '3d_attachment', asset_url: null, config: { backdrop },
  };
}

/**
 * The Scenes tab's tiles: the event's own places, then the doorway (phones
 * only: it needs the AR page), then our places, then the moods. `hidden` is
 * the event's list of switched-off built-ins, by tile id.
 */
export function sceneExperiences(cfg: EventScenes | undefined, opts: { doorway: boolean; hidden?: readonly string[] }): Experience[] {
  const scenes = eventScenes(cfg);
  if (scenes.length === 0) return [];
  const own = new Set((cfg?.custom ?? []).map((c) => c.id));
  const out: Experience[] = [];
  let order = 0;
  const push = (s: Scene) => out.push(tile(`${SCENE_PREFIX}${s.id}`, s.name, s.thumb, order++, { sceneId: s.id }));
  scenes.filter((s) => own.has(s.id)).forEach(push);
  const door = eventWorlds(cfg)[0];
  if (opts.doorway && door) out.push(tile(PORTAL_TILE_ID, 'Doorway', door.thumb, order++, { sceneId: door.id, portal: true }));
  scenes.filter((s) => !own.has(s.id)).forEach(push);
  const off = new Set(opts.hidden ?? []);
  return out.filter((e) => !off.has(e.id));
}

export function isSceneLook(exp: Experience | null | undefined): boolean {
  return typeof exp?.config?.backdrop?.sceneId === 'string';
}

export function isPortalLook(exp: Experience | null | undefined): boolean {
  return exp?.config?.backdrop?.portal === true;
}

export function sceneById(id: string | null | undefined, cfg?: EventScenes | null): Scene | null {
  return eventScenes(cfg).find((s) => s.id === id) ?? null;
}

/** The scene a tile opens (the doorway's is a world, handled apart). */
export function sceneOf(exp: Experience | null | undefined, cfg?: EventScenes | null): Scene | null {
  return isSceneLook(exp) ? sceneById(exp!.config.backdrop!.sceneId, cfg) : null;
}

/** `?ar=portal:<id>`: the world behind the doorway, or null for any other AR page. */
export function portalWorldOf(arId: string | null | undefined, cfg?: EventScenes | null): SceneWorld | null {
  if (typeof arId !== 'string' || !arId.startsWith(PORTAL_PREFIX)) return null;
  const s = sceneById(arId.slice(PORTAL_PREFIX.length), cfg);
  return s?.kind === 'world' ? s : null;
}

export function isPortalArId(arId: string | null | undefined): boolean {
  return typeof arId === 'string' && arId.startsWith(PORTAL_PREFIX);
}
