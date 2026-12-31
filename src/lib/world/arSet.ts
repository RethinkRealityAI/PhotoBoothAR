/**
 * World mode, part 6: an AR set. Several animated pieces (a cinema marquee, a
 * lit stage, a giant book, lettering on the floor) that build a small scene
 * around the guest, who stands in the middle of it.
 *
 * A `3d_attachment` row whose `config.arSet` names a set is not worn: its Props
 * tile opens the AR page (components/booth/SetStand). A set is DATA: the file
 * /ar-sets/<id>/set.json lists its pieces, and each piece names a builder in
 * lib/world/set/pieces. The row may change the words (`text`), so one set can
 * serve many events. docs/AR-SETS.md is the recipe.
 *
 * Space: metres, origin on the floor where the guest stands, +z toward the
 * phone, +x to the right of the picture.
 *
 * Pure (no three, no DOM), so it is unit-tested in node.
 */

/** What a row says (`config.arSet`). */
export interface ArSetRef { set: string; text?: Record<string, string> }

export const SET_MAX_PIECES = 24;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY_RE = /^[a-z][a-zA-Z0-9]{0,23}$/;
const TEXT_MAX = 160;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function cleanText(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw).slice(0, 24)) {
    if (KEY_RE.test(k) && typeof v === 'string') out[k] = v.slice(0, TEXT_MAX);
  }
  return out;
}

/** Total coercion of `config.arSet` (untrusted jsonb): a set's id, or `{ set, text }`. null = not a set. */
export function normalizeArSetRef(raw: unknown): ArSetRef | null {
  const r = typeof raw === 'string' ? { set: raw } : isRecord(raw) ? raw : null;
  if (r === null || typeof r.set !== 'string' || !ID_RE.test(r.set)) return null;
  const text = cleanText((r as Record<string, unknown>).text);
  return Object.keys(text).length > 0 ? { set: r.set, text } : { set: r.set };
}

export const setUrl = (id: string): string => `/ar-sets/${id}/set.json`;

/* ── The set file ───────────────────────────────────────────────────── */

export const ENTRANCES = ['rise', 'drop', 'grow', 'unfold', 'left', 'right', 'none'] as const;
export type Entrance = (typeof ENTRANCES)[number];
export const IDLES = ['still', 'float', 'sway', 'turn', 'swing'] as const;
export type Idle = (typeof IDLES)[number];

/** Free-form settings of a piece, read by its builder with num/str/list below. */
export type PieceParams = Record<string, unknown>;

export interface SetPiece {
  type: string;
  at: [number, number, number];
  /** Degrees about y (0 = faces the phone). */
  turn: number;
  /** Degrees about x: leans back (negative) or lies down. */
  tilt: number;
  size: number;
  in: Entrance;
  /** Seconds after the scene starts. */
  delay: number;
  /** Seconds its entrance takes. */
  dur: number;
  idle: Idle;
  /** Drawn over the guest instead of behind them. */
  front: boolean;
  params: PieceParams;
}

export interface ArSet {
  /** What must fit across the picture (m): the reticle and the floor shadow. */
  width: number;
  text: Record<string, string>;
  pieces: SetPiece[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Total coercion of a set file. null = nothing usable in it. */
export function normalizeArSet(raw: unknown): ArSet | null {
  if (!isRecord(raw) || !Array.isArray(raw.pieces)) return null;
  const pieces: SetPiece[] = [];
  for (const p of raw.pieces.slice(0, SET_MAX_PIECES)) {
    if (!isRecord(p) || typeof p.type !== 'string') continue;
    const at = Array.isArray(p.at) ? p.at : [];
    const n = (i: number) => (finite(at[i]) ? clamp(at[i] as number, -6, 6) : 0);
    const pos: [number, number, number] = [n(0), n(1), n(2)];
    pieces.push({
      type: p.type,
      at: pos,
      turn: finite(p.turn) ? p.turn : 0,
      tilt: finite(p.tilt) ? p.tilt : 0,
      size: finite(p.size) ? clamp(p.size, 0.05, 10) : 1,
      in: (ENTRANCES as readonly unknown[]).includes(p.in) ? p.in as Entrance : 'none',
      delay: finite(p.delay) ? clamp(p.delay, 0, 20) : 0,
      dur: finite(p.dur) ? clamp(p.dur, 0.1, 10) : 0.9,
      idle: (IDLES as readonly unknown[]).includes(p.idle) ? p.idle as Idle : 'still',
      front: typeof p.front === 'boolean' ? p.front : pos[2] > 0,
      params: isRecord(p.params) ? p.params : {},
    });
  }
  if (pieces.length === 0) return null;
  return { width: finite(raw.width) ? clamp(raw.width, 0.5, 6) : 2.4, text: cleanText(raw.text), pieces };
}

/* ── Words ──────────────────────────────────────────────────────────── */

/**
 * `{key}` in any of a set's strings: first the row's own words, then the set's
 * defaults, with {event} and {guest} always there. A guest who gave no name
 * reads "you", or "YOU" in a line of capitals.
 */
export function fillText(s: string, words: Record<string, string>): string {
  const once = (x: string) => x.replace(/\{([a-z][a-zA-Z0-9]*)\}/g, (_, k: string) => words[k] ?? '');
  return once(once(s)).replace(/\s{2,}/g, ' ').trim(); // twice: a word may itself say {guest}
}

export function setWords(set: Pick<ArSet, 'text'>, ref: ArSetRef, event: string, guest: string): Record<string, string> {
  return { ...set.text, ...(ref.text ?? {}), event, guest: guest.trim() || 'you' };
}

/* ── Reading a piece's settings ─────────────────────────────────────── */

export function num(p: PieceParams, key: string, dflt: number, lo = -1e3, hi = 1e3): number {
  const v = p[key];
  return finite(v) ? clamp(v, lo, hi) : dflt;
}
export function str(p: PieceParams, key: string, dflt = ''): string {
  const v = p[key];
  return typeof v === 'string' ? v.slice(0, TEXT_MAX) : dflt;
}
export function flag(p: PieceParams, key: string, dflt = false): boolean {
  const v = p[key];
  return typeof v === 'boolean' ? v : dflt;
}
export function oneOf<T extends string>(p: PieceParams, key: string, all: readonly T[], dflt: T): T {
  return (all as readonly unknown[]).includes(p[key]) ? p[key] as T : dflt;
}
export function strs(p: PieceParams, key: string, dflt: string[] = [], max = 12): string[] {
  const v = p[key];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max).map((x) => x.slice(0, TEXT_MAX)) : dflt;
}
export function hex(p: PieceParams, key: string, dflt: string): string {
  const v = p[key];
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : dflt;
}

/* ── Movement ───────────────────────────────────────────────────────── */

export const easeOut = (u: number) => 1 - (1 - u) ** 3;
export const easeInOut = (u: number) => u * u * (3 - 2 * u);
/** 0 to 1 over `dur` seconds, clamped. */
export const ramp = (t: number, dur: number) => clamp(t / Math.max(dur, 1e-3), 0, 1);
/** Past 1 and back, once. */
export function overshoot(u: number, much = 1.70158): number {
  const v = u - 1;
  return 1 + (much + 1) * v ** 3 + much * v * v;
}
/** Falls, then two small bounces. */
export function bounceOut(u: number): number {
  const n = 7.5625, d = 2.75;
  if (u < 1 / d) return n * u * u;
  if (u < 2 / d) return n * (u - 1.5 / d) ** 2 + 0.75;
  if (u < 2.5 / d) return n * (u - 2.25 / d) ** 2 + 0.9375;
  return n * (u - 2.625 / d) ** 2 + 0.984375;
}

export interface EntrancePose {
  x: number; y: number; scale: number;
  /** Radians about x: a piece lying flat that stands up. */
  tip: number;
  visible: boolean;
}

/** Where a piece is `t` seconds after its own delay. `h` = how tall it stands (what must clear the floor). */
export function entrancePose(kind: Entrance, t: number, dur: number, h: number): EntrancePose {
  const p: EntrancePose = { x: 0, y: 0, scale: 1, tip: 0, visible: t >= 0 };
  if (t < 0 || t >= dur || kind === 'none') return p;
  const u = ramp(t, dur);
  switch (kind) {
    case 'rise': p.y = -(h + 0.05) * (1 - overshoot(u, 0.7)); break;
    case 'drop': p.y = 2.6 * (1 - bounceOut(u)); break;
    case 'grow': p.scale = Math.max(0.001, overshoot(u)); break;
    case 'unfold': p.tip = -(Math.PI / 2) * (1 - overshoot(u, 1.1)); break;
    case 'left': p.x = -3 * (1 - easeOut(u)); break;
    case 'right': p.x = 3 * (1 - easeOut(u)); break;
  }
  return p;
}

export interface IdlePose { y: number; rx: number; ry: number; rz: number }

/** The small life a piece keeps once it stands. `clock` never restarts, so a replay does not jump. */
export function idlePose(kind: Idle, clock: number, phase: number): IdlePose {
  const p: IdlePose = { y: 0, rx: 0, ry: 0, rz: 0 };
  const k = clock * 0.9 + phase;
  switch (kind) {
    case 'float': p.y = Math.sin(k) * 0.025; p.ry = Math.sin(k * 0.6) * 0.06; break;
    case 'sway': p.ry = Math.sin(k * 0.7) * 0.09; break;
    case 'turn': p.ry = (clock * 0.45 + phase) % (Math.PI * 2); break;
    case 'swing': p.rz = Math.sin(k * 1.1) * 0.025; p.rx = Math.sin(k * 0.8 + 1) * 0.02; break;
    case 'still': break;
  }
  return p;
}

/** When the last piece has arrived: the scene is standing and a tap plays it again. */
export function setDuration(set: Pick<ArSet, 'pieces'>): number {
  return Math.max(...set.pieces.map((p) => p.delay + p.dur));
}
