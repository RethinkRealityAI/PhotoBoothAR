/**
 * Burst particles for gesture triggers (smile → confetti, brow raise →
 * fireworks …). PURE: no DOM, no Math.random — the caller passes `rand` so the
 * shapes are testable. TriggerEffects.tsx owns the canvas, the loop and drawing.
 *
 * Space is the trigger canvas's fixed 720×1280 (the stage's 9:16).
 *
 * These are deliberately LOUD. Phone test (Nov 2026): the old bursts were small
 * enough that guests could not tell a trigger had fired, and fireworks read as
 * "sparkle". A burst is content the guest asked for with their face, so it is
 * NOT downgraded for prefers-reduced-motion (the same call as the landing films
 * and the Frame entrances; the owner's own phone reports Reduce Motion, and the
 * old reduced path turned every style into the same faint sparkle pop).
 */
import type { BurstStyle } from './studio/triggers';

export const FX_W = 720;
export const FX_H = 1280;
/** Hard cap on live particles (a burst landing mid-burst drops the overflow). */
export const FX_MAX_PARTICLES = 700;

export type FxKind =
  | 'rect' | 'heart' | 'dot' | 'spark' | 'rocket' | 'flash'
  // The Christmas set: sprites TriggerEffects draws once per colour and stamps.
  | 'flake' | 'gift' | 'cane' | 'mint' | 'bell' | 'star' | 'comet';

export interface FxParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds remaining. */
  life: number;
  maxLife: number;
  size: number;
  rot: number;
  vrot: number;
  /** px/s². */
  gravity: number;
  /** Velocity kept per second (1 = no drag). */
  drag: number;
  /** 'r,g,b'. */
  color: string;
  kind: FxKind;
  /** 'lighter' composite (glow) vs 'source-over'. */
  additive: boolean;
  /** Draw a motion streak behind it. */
  trail: boolean;
  /** Seconds before it appears (staggered rockets / shells). */
  delay: number;
  /** Twinkle on/off as it fades (firework glitter). */
  flicker: boolean;
  /** A rocket bursts into a shell of this colour when its life ends. */
  shell?: string;
  /** Second colour for two-tone sprites ('r,g,b'): a present's ribbon. */
  color2?: string;
  /** Sideways drift (px/s amplitude) of a falling flake, at `swayHz` with `phase`. */
  sway?: number;
  swayHz?: number;
  phase?: number;
  /** Seconds to fade in (a flurry materialising instead of popping on). */
  fadeIn?: number;
  /** Draw-time rocking (radians amplitude): a ringing bell. */
  wobble?: number;
  /** Lands on this y and bounces, keeping `bounce` of its speed (presents). */
  floor?: number;
  bounce?: number;
  /** Sheds glitter of this colour every step (a shooting star's tail). */
  emit?: string;
  /** Pops into a small twinkle of this colour when its life ends. */
  pop?: string;
}

export type Rand = () => number;

const CONFETTI = ['255,64,129', '124,77,255', '0,229,255', '255,215,64', '0,230,118', '255,109,64', '255,255,255'];
const HEARTS = ['255,62,120', '255,120,160', '255,30,80', '255,170,200'];
const SHELLS = ['255,214,120', '255,90,130', '120,210,255', '170,120,255', '120,255,170', '255,150,70'];
const FLAKES = ['255,255,255', '232,244,255', '210,232,255'];
/** Wrapping paper + ribbon pairs. */
const GIFTS: [string, string][] = [
  ['200,22,40', '255,210,90'], ['22,120,70', '220,30,50'], ['235,180,60', '190,20,40'],
  ['24,44,110', '225,230,240'], ['245,242,235', '205,25,45'], ['110,40,140', '245,200,90'],
];
const GOLD = ['255,206,92', '255,226,140', '255,244,214'];

const r = (rand: Rand, a: number, b: number) => a + rand() * (b - a);

function base(p: Partial<FxParticle> & Pick<FxParticle, 'x' | 'y' | 'kind' | 'color'>): FxParticle {
  return {
    vx: 0, vy: 0, life: 1, maxLife: 1, size: 4, rot: 0, vrot: 0, gravity: 0, drag: 1,
    additive: false, trail: false, delay: 0, flicker: false, ...p,
  };
}

/** Two cannons from the bottom corners plus a pop from the middle. */
function confetti(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [];
  const cannons = [
    { x: 30, y: FX_H * 0.92, a0: -Math.PI * 0.42, a1: -Math.PI * 0.22 },
    { x: FX_W - 30, y: FX_H * 0.92, a0: -Math.PI * 0.78, a1: -Math.PI * 0.58 },
  ];
  for (const c of cannons) {
    for (let i = 0; i < 70; i++) {
      const a = r(rand, c.a0, c.a1);
      const sp = r(rand, 900, 1500);
      out.push(base({
        x: c.x + r(rand, -10, 10), y: c.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: r(rand, 2.4, 3.4), maxLife: 3.4, size: r(rand, 14, 24), rot: r(rand, 0, Math.PI), vrot: r(rand, -12, 12),
        gravity: 900, drag: 0.35, color: CONFETTI[i % CONFETTI.length], kind: 'rect',
      }));
    }
  }
  for (let i = 0; i < 40; i++) {
    const a = r(rand, -Math.PI, 0);
    const sp = r(rand, 400, 900);
    out.push(base({
      x: FX_W / 2, y: FX_H * 0.45, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: r(rand, 2, 3), maxLife: 3, size: r(rand, 12, 20), rot: r(rand, 0, Math.PI), vrot: r(rand, -12, 12),
      gravity: 800, drag: 0.4, color: CONFETTI[i % CONFETTI.length], kind: 'rect', delay: 0.08,
    }));
  }
  return out;
}

/** A rising cloud of big hearts from the bottom half, with a soft pink flash. */
function hearts(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x: FX_W / 2, y: FX_H * 0.55, kind: 'flash', color: '255,90,140', size: 520, life: 0.6, maxLife: 0.6, additive: true })];
  for (let i = 0; i < 36; i++) {
    out.push(base({
      x: r(rand, 40, FX_W - 40), y: FX_H + r(rand, 0, 120), vx: r(rand, -60, 60), vy: r(rand, -520, -880),
      life: r(rand, 2.2, 3.2), maxLife: 3.2, size: r(rand, 34, 70), vrot: r(rand, -1.4, 1.4), gravity: 90, drag: 0.7,
      color: HEARTS[i % HEARTS.length], kind: 'heart', delay: r(rand, 0, 0.5),
    }));
  }
  return out;
}

/** Glints all over the frame, twinkling, plus a bright central shimmer. */
function sparkles(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x: FX_W / 2, y: FX_H * 0.42, kind: 'flash', color: '255,240,190', size: 460, life: 0.5, maxLife: 0.5, additive: true })];
  for (let i = 0; i < 90; i++) {
    out.push(base({
      x: r(rand, 20, FX_W - 20), y: r(rand, 40, FX_H - 40), vx: r(rand, -30, 30), vy: r(rand, -60, 10),
      life: r(rand, 1, 2.2), maxLife: 2.2, size: r(rand, 6, 16), color: rand() > 0.5 ? '255,232,150' : '255,250,235',
      kind: 'spark', additive: true, delay: r(rand, 0, 0.6), flicker: true,
    }));
  }
  return out;
}

/** Rockets climb from the bottom on staggered fuses; each bursts into a shell. */
function fireworks(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [];
  const n = 4;
  for (let i = 0; i < n; i++) {
    const x = FX_W * (0.18 + 0.64 * ((i + r(rand, 0.2, 0.8)) / n));
    const apex = FX_H * r(rand, 0.14, 0.36);
    const t = r(rand, 0.55, 0.75); // flight time
    const g = 260;
    // Launch speed that reaches the apex in t seconds under gravity g.
    const vy = -((FX_H * 0.98 - apex) / t + 0.5 * g * t);
    out.push(base({
      x, y: FX_H * 0.98, vx: r(rand, -40, 40), vy, life: t, maxLife: t, size: 5, gravity: g,
      color: '255,230,180', kind: 'rocket', additive: true, trail: true, delay: i * 0.32 + r(rand, 0, 0.1),
      shell: SHELLS[(i + Math.floor(rand() * SHELLS.length)) % SHELLS.length],
    }));
  }
  return out;
}

/** Let It Snow: a gust blows a flurry across the frame, flakes at many depths
 *  (far = small and slow, near = big and fast), each swaying as it settles. */
function snow(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x: FX_W * 0.3, y: FX_H * 0.3, kind: 'flash', color: '200,225,255', size: 720, life: 0.6, maxLife: 0.6, additive: true })];
  for (let i = 0; i < 210; i++) {
    const d = rand() ** 1.5; // most flakes far away, a few close to the lens
    const fall = 90 + d * 240;
    const life = r(rand, 2.6, 4.2);
    out.push(base({
      x: r(rand, -160, FX_W), y: r(rand, -80, FX_H * 0.85), vx: r(rand, 380, 680) * (0.6 + d * 0.6), vy: fall,
      // drag 0.45/s keeps `fall` as the terminal speed: g = v·(−ln 0.45).
      gravity: fall * 0.8, drag: 0.45, life, maxLife: life, size: 5 + d * 24, rot: r(rand, 0, Math.PI), vrot: r(rand, -1.6, 1.6),
      color: FLAKES[i % FLAKES.length], kind: 'flake', sway: 25 + d * 45, swayHz: r(rand, 0.3, 0.8), phase: r(rand, 0, Math.PI * 2),
      fadeIn: 0.35, delay: r(rand, 0, 0.5),
    }));
  }
  return out;
}

/** Present Drop: wrapped gifts tumble in from above, bounce and settle along
 *  the bottom, with gold glitter falling through them. */
function gifts(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x: FX_W / 2, y: FX_H * 0.2, kind: 'flash', color: '255,214,120', size: 640, life: 0.5, maxLife: 0.5, additive: true })];
  const n = 14;
  for (let i = 0; i < n; i++) {
    const size = r(rand, 72, 118);
    const [paper, ribbon] = GIFTS[(i + Math.floor(rand() * GIFTS.length)) % GIFTS.length];
    out.push(base({
      x: FX_W * ((i + r(rand, 0.15, 0.85)) / n), y: r(rand, -260, -80), vx: r(rand, -70, 70), vy: r(rand, 80, 300),
      gravity: 1500, life: r(rand, 3.6, 4.2), maxLife: 4.2, size, rot: r(rand, -0.6, 0.6), vrot: r(rand, -4, 4),
      color: paper, color2: ribbon, kind: 'gift', floor: FX_H - size * 0.5, bounce: 0.28, delay: (i % 7) * 0.08 + r(rand, 0, 0.25),
    }));
  }
  for (let i = 0; i < 40; i++) {
    out.push(base({
      x: r(rand, 20, FX_W - 20), y: r(rand, -40, FX_H * 0.4), vx: r(rand, -20, 20), vy: r(rand, 120, 260),
      life: r(rand, 1.4, 2.4), maxLife: 2.4, size: r(rand, 5, 11), gravity: 60, color: GOLD[i % GOLD.length],
      kind: 'spark', additive: true, flicker: true, delay: r(rand, 0, 0.8),
    }));
  }
  return out;
}

/** Candy Cane Rain: striped canes and peppermints tumble down the frame. */
function candyCanes(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x: FX_W / 2, y: FX_H * 0.15, kind: 'flash', color: '255,140,160', size: 600, life: 0.5, maxLife: 0.5, additive: true })];
  for (let i = 0; i < 38; i++) {
    out.push(base({
      x: r(rand, -20, FX_W + 20), y: r(rand, -320, -40), vx: r(rand, -60, 60), vy: r(rand, 250, 520),
      gravity: 650, drag: 0.6, life: r(rand, 2.4, 3.4), maxLife: 3.4, size: r(rand, 62, 100), rot: r(rand, 0, Math.PI * 2), vrot: r(rand, -5, 5),
      color: i % 5 === 4 ? '24,140,72' : '214,20,36', kind: 'cane', delay: r(rand, 0, 0.7),
    }));
  }
  for (let i = 0; i < 16; i++) {
    out.push(base({
      x: r(rand, 0, FX_W), y: r(rand, -260, -30), vx: r(rand, -50, 50), vy: r(rand, 300, 560),
      gravity: 700, drag: 0.6, life: r(rand, 2.2, 3.2), maxLife: 3.2, size: r(rand, 36, 54), rot: r(rand, 0, Math.PI * 2), vrot: r(rand, -6, 6),
      color: i % 3 === 2 ? '24,140,72' : '214,20,36', kind: 'mint', delay: r(rand, 0, 0.7),
    }));
  }
  return out;
}

/** Jingle Bells: gold bells fly out of a flash and rock as they fall, with a
 *  spray of spinning stars and glitter. */
function bells(rand: Rand): FxParticle[] {
  const cx = FX_W / 2;
  const cy = FX_H * 0.36;
  const out: FxParticle[] = [base({ x: cx, y: cy, kind: 'flash', color: '255,214,120', size: 620, life: 0.55, maxLife: 0.55, additive: true })];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI * (0.08 + 0.84 * ((i + r(rand, 0.2, 0.8)) / 10));
    const sp = r(rand, 420, 700);
    out.push(base({
      x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, gravity: 560, drag: 0.45,
      life: r(rand, 2.4, 3.2), maxLife: 3.2, size: r(rand, 58, 92), rot: r(rand, -0.3, 0.3),
      color: i % 4 === 3 ? '226,232,240' : '255,200,70', kind: 'bell', wobble: r(rand, 0.35, 0.6), delay: r(rand, 0, 0.12),
    }));
  }
  for (let i = 0; i < 44; i++) {
    const a = r(rand, 0, Math.PI * 2);
    const sp = r(rand, 500, 1000);
    out.push(base({
      x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, gravity: 260, drag: 0.3,
      life: r(rand, 1.6, 2.6), maxLife: 2.6, size: r(rand, 12, 24), rot: r(rand, 0, Math.PI), vrot: r(rand, -6, 6),
      color: GOLD[i % GOLD.length], kind: 'star', additive: true,
    }));
  }
  for (let i = 0; i < 50; i++) {
    out.push(base({
      x: r(rand, 30, FX_W - 30), y: r(rand, 60, FX_H * 0.75), vx: r(rand, -20, 20), vy: r(rand, -40, 20),
      life: r(rand, 1, 2.2), maxLife: 2.2, size: r(rand, 6, 14), color: GOLD[(i + 1) % GOLD.length],
      kind: 'spark', additive: true, flicker: true, delay: r(rand, 0.1, 0.7),
    }));
  }
  return out;
}

/** Shooting stars: comets streak down across the top of the frame on staggered
 *  cues, shedding glitter, and each ends in a little twinkle. */
function starfall(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [];
  const tints = ['255,244,214', '210,236,255', '255,222,240'];
  for (let i = 0; i < 7; i++) {
    const a = Math.PI - r(rand, 0.35, 0.6); // heading down and to the left (canvas y grows down)
    const sp = r(rand, 950, 1300);
    const t = r(rand, 0.65, 0.9);
    out.push(base({
      x: r(rand, FX_W * 0.45, FX_W + 140), y: r(rand, -60, FX_H * 0.32), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: t, maxLife: t, size: r(rand, 7, 10), gravity: 120, color: tints[i % tints.length], kind: 'comet',
      additive: true, trail: true, emit: '255,236,190', pop: tints[i % tints.length], delay: i * 0.26 + r(rand, 0, 0.12),
    }));
  }
  for (let i = 0; i < 34; i++) {
    out.push(base({
      x: r(rand, 20, FX_W - 20), y: r(rand, 20, FX_H * 0.5), life: r(rand, 1.2, 2.6), maxLife: 2.6, size: r(rand, 4, 9),
      color: tints[i % tints.length], kind: 'spark', additive: true, flicker: true, delay: r(rand, 0, 1.2),
    }));
  }
  return out;
}

/** The burst for one style, in the canvas's 720×1280 space. */
export function burstParticles(style: BurstStyle, rand: Rand): FxParticle[] {
  switch (style) {
    case 'confetti': return confetti(rand);
    case 'hearts': return hearts(rand);
    case 'sparkles': return sparkles(rand);
    case 'fireworks': return fireworks(rand);
    case 'snow': return snow(rand);
    case 'gifts': return gifts(rand);
    case 'candyCanes': return candyCanes(rand);
    case 'bells': return bells(rand);
    case 'starfall': return starfall(rand);
  }
}

/** A firework shell: a flash, a round peony of streaking stars, and glitter. */
export function shellParticles(x: number, y: number, color: string, rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x, y, kind: 'flash', color, size: 380, life: 0.35, maxLife: 0.35, additive: true })];
  const stars = 64;
  for (let i = 0; i < stars; i++) {
    const a = (i / stars) * Math.PI * 2 + r(rand, -0.05, 0.05);
    const sp = r(rand, 380, 520);
    out.push(base({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: r(rand, 1.3, 1.9), maxLife: 1.9, size: r(rand, 4, 6.5),
      gravity: 140, drag: 0.25, color, kind: 'dot', additive: true, trail: true,
    }));
  }
  for (let i = 0; i < 26; i++) {
    const a = r(rand, 0, Math.PI * 2);
    const sp = r(rand, 60, 300);
    out.push(base({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: r(rand, 1.4, 2.2), maxLife: 2.2, size: r(rand, 2.5, 4),
      gravity: 120, drag: 0.3, color: '255,245,220', kind: 'dot', additive: true, flicker: true, delay: r(rand, 0.15, 0.4),
    }));
  }
  return out;
}

/** A shooting star's end: a small flash and a ring of twinkling sparks. */
export function popParticles(x: number, y: number, color: string, rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x, y, kind: 'flash', color, size: 170, life: 0.3, maxLife: 0.3, additive: true })];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + r(rand, -0.1, 0.1);
    const sp = r(rand, 110, 260);
    out.push(base({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: r(rand, 0.6, 1), maxLife: 1, size: r(rand, 4, 7),
      gravity: 80, drag: 0.3, color, kind: 'spark', additive: true, flicker: true,
    }));
  }
  return out;
}

/** One fleck of a comet's glitter tail. */
function glitterFleck(p: FxParticle, rand: Rand): FxParticle {
  return base({
    x: p.x, y: p.y, vx: p.vx * 0.06 + r(rand, -30, 30), vy: p.vy * 0.06 + r(rand, -30, 30), life: r(rand, 0.45, 0.9), maxLife: 0.9,
    size: r(rand, 2, 4.5), gravity: 60, drag: 0.4, color: p.emit ?? p.color, kind: 'dot', additive: true, flicker: true,
  });
}

/**
 * Advance every particle by dt (seconds) in place; returns the new particles a
 * finished rocket spawned. Dead particles are compacted out.
 */
export function stepParticles(list: FxParticle[], dt: number, rand: Rand): FxParticle[] {
  const born: FxParticle[] = [];
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (p.delay > 0) {
      p.delay -= dt;
      list[w++] = p;
      continue;
    }
    p.life -= dt;
    if (p.life <= 0) {
      if (p.shell !== undefined) born.push(...shellParticles(p.x, p.y, p.shell, rand));
      if (p.pop !== undefined) born.push(...popParticles(p.x, p.y, p.pop, rand));
      continue;
    }
    if (p.drag < 1) {
      const k = Math.pow(p.drag, dt);
      p.vx *= k;
      p.vy *= k;
    }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vrot * dt;
    if (p.sway !== undefined) {
      const age = p.maxLife - p.life;
      p.x += Math.cos(age * (p.swayHz ?? 0.5) * Math.PI * 2 + (p.phase ?? 0)) * p.sway * dt;
    }
    if (p.floor !== undefined && p.y > p.floor && p.vy > 0) {
      p.y = p.floor;
      // A hard landing bounces; a soft one stops dead and stops spinning.
      p.vy = p.vy > 140 ? -p.vy * (p.bounce ?? 0.3) : 0;
      p.vx *= 0.7;
      p.vrot = p.vy === 0 ? 0 : p.vrot * 0.5;
      // Ease toward the nearest quarter turn, so a landed present sits flat.
      const flat = Math.round(p.rot / (Math.PI / 2)) * (Math.PI / 2);
      p.rot += (flat - p.rot) * 0.35;
    }
    if (p.emit !== undefined) born.push(glitterFleck(p, rand));
    list[w++] = p;
  }
  list.length = w;
  return born;
}

/** Append respecting the cap; returns how many were dropped. */
export function addParticles(list: FxParticle[], add: readonly FxParticle[]): number {
  const room = Math.max(0, FX_MAX_PARTICLES - list.length);
  for (let i = 0; i < Math.min(room, add.length); i++) list.push(add[i]);
  return Math.max(0, add.length - room);
}
