/**
 * World mode, part 5: an animated 3D character that stands in the room.
 *
 * A `3d_attachment` row whose `config.character` names a rigged GLB is not worn
 * on a face: its Props tile opens the AR page and the character stands on the
 * floor, life-size, for guests to pose beside (components/booth/CharacterStand).
 *
 * The GLB says what the character can do, by the names of its clips:
 *   idle    loops whenever nothing else plays (required)
 *   hello   plays when it has just landed on its spot
 *   pose    held through the booth's countdown; the LAST frame is the pose
 *   any other clip is a move: each tap plays the next one
 * A node named "stand" is a plinth: it stays on the floor while the character leaps.
 *
 * Pure (no three, no DOM), so it is unit-tested in node.
 */
import { resolveSceneImageUrl } from '../sceneThemes';

export interface CharacterSpec {
  model: string;
  /** Head to toe with whatever it wears on its head (and its plinth), in metres, at normal size. */
  height: number;
  /** Mirror-like metal: it reflects a bright room, where the booth's own lights would leave it black. */
  polished?: true;
}

export const CHARACTER_HEIGHT_M = 1.5;

/** Total coercion of `config.character` (untrusted jsonb). null = not a character. */
export function normalizeCharacter(raw: unknown): CharacterSpec | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const model = resolveSceneImageUrl(r.model); // our own files or public storage only
  if (!model || !/\.glb$/i.test(model)) return null;
  const h = typeof r.height === 'number' && Number.isFinite(r.height) ? r.height : CHARACTER_HEIGHT_M;
  return { model, height: Math.min(3, Math.max(0.2, h)), ...(r.polished === true ? { polished: true as const } : {}) };
}

export interface CharacterClips {
  idle: string | null;
  hello: string | null;
  pose: string | null;
  moves: string[];
}

export function sortClips(names: readonly string[]): CharacterClips {
  const has = (n: string) => (names.includes(n) ? n : null);
  return {
    idle: has('idle'),
    hello: has('hello'),
    pose: has('pose'),
    moves: names.filter((n) => n !== 'idle' && n !== 'hello' && n !== 'pose'),
  };
}

/* ── The jump onto its spot ─────────────────────────────────────────── */

const CROUCH_S = 0.16;
const AIR_S = 0.62;
/** When its feet hit the floor: the burst, the buzz and the hello start here. */
export const LAND_S = CROUCH_S + AIR_S;
export const JUMP_S = LAND_S + 0.6;
const JUMP_H = 0.75;

export interface JumpPose { y: number; wide: number; tall: number; spin: number }

/** `t` seconds after it was placed: crouch, leap with one full turn, squash on landing. */
export function jumpPose(t: number): JumpPose {
  if (t <= 0 || t >= JUMP_S) return { y: 0, wide: 1, tall: 1, spin: 0 };
  if (t < CROUCH_S) {
    const k = Math.sin((t / CROUCH_S) * (Math.PI / 2)) * 0.16;
    return { y: 0, wide: 1 + k * 0.6, tall: 1 - k, spin: 0 };
  }
  if (t < LAND_S) {
    const u = (t - CROUCH_S) / AIR_S;
    const ease = u * u * (3 - 2 * u);
    // Stretched on the way up and down, level at the top; starts from the crouch.
    const stretch = 0.08 * Math.abs(1 - 2 * u) - 0.24 * Math.max(0, 1 - u * 6);
    return { y: 4 * JUMP_H * u * (1 - u), wide: 1 - stretch * 0.5, tall: 1 + stretch, spin: ease * Math.PI * 2 };
  }
  const u = t - LAND_S;
  const s = Math.exp(-7 * u) * Math.cos(17 * u) * 0.2;
  return { y: 0, wide: 1 + s * 0.6, tall: 1 - s, spin: 0 };
}

/* ── Eye contact ────────────────────────────────────────────────────── */

const YAW_MAX = 0.85;
const PITCH_MAX = 0.32;
/** Past this the phone is behind it: it faces forward again instead of twisting. */
const LOOK_GIVE_UP = 2.1;

/** Head turn toward the phone; (x, y, z) = from its head to the phone, in its own space (+z = forward). */
export function headAim(x: number, y: number, z: number): { yaw: number; pitch: number } {
  const flat = Math.hypot(x, z);
  if (flat < 0.05) return { yaw: 0, pitch: 0 };
  const yaw = Math.atan2(x, z);
  if (Math.abs(yaw) > LOOK_GIVE_UP) return { yaw: 0, pitch: 0 };
  const clamp = (v: number, m: number) => Math.min(m, Math.max(-m, v));
  return { yaw: clamp(yaw, YAW_MAX), pitch: clamp(-Math.atan2(y, flat), PITCH_MAX) };
}

/* ── Stars and confetti thrown up around it ─────────────────────────── */

export interface BurstPiece {
  /** Start, and start speed (m, m/s). */
  p: [number, number, number];
  v: [number, number, number];
  size: number;
  /** Turns per second about two axes. */
  spin: [number, number];
  star: boolean;
  /** Which of the burst's colours (stars are always gold). */
  tint: number;
  life: number;
}

export const BURST_PIECES = 46;

/** One burst from the feet (`power` 1) or a smaller puff for a tap. `rand` = 0..1. */
export function makeBurst(rand: () => number, power = 1): BurstPiece[] {
  return Array.from({ length: BURST_PIECES }, (_, i) => {
    const a = rand() * Math.PI * 2;
    const out = 0.7 + rand() * 1.5;
    return {
      p: [Math.cos(a) * 0.28, 0.12 + rand() * 0.25, Math.sin(a) * 0.28],
      v: [Math.cos(a) * out * power, (2.6 + rand() * 2.6) * Math.sqrt(power), Math.sin(a) * out * power],
      size: 0.022 + rand() * 0.028,
      spin: [1 + rand() * 2.5, 1 + rand() * 2.5],
      star: i % 3 === 0,
      tint: i,
      life: 1.5 + rand() * 1.1,
    } satisfies BurstPiece;
  });
}

const G = 5.2; // paper and foil, not stones
const DRAG = 1.3;

/** Where a piece is `t` seconds after its burst, and how big; null once it is gone. */
export function pieceAt(b: BurstPiece, t: number): { x: number; y: number; z: number; scale: number } | null {
  if (t < 0 || t >= b.life) return null;
  const k = (1 - Math.exp(-DRAG * t)) / DRAG;
  const y = b.p[1] + (b.v[1] + G / DRAG) * k - (G / DRAG) * t;
  const fade = Math.min(1, (b.life - t) / 0.35);
  return { x: b.p[0] + b.v[0] * k, y: Math.max(0.01, y), z: b.p[2] + b.v[2] * k, scale: b.size * fade };
}
