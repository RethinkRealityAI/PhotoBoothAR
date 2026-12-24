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
import { DEFAULT_FX_PALETTE } from './fxSprites';

export const FX_W = 720;
export const FX_H = 1280;
/** Hard cap on live particles (a burst landing mid-burst drops the overflow). */
export const FX_MAX_PARTICLES = 700;

export type FxKind =
  | 'rect' | 'heart' | 'dot' | 'spark' | 'rocket' | 'flash'
  // The Christmas set.
  | 'flake' | 'gift' | 'cane' | 'mint' | 'bell' | 'star' | 'comet'
  // Rendered pieces and light (lib/fxSprites.ts names the sheet each is on).
  | 'ribbon' | 'petal' | 'butterfly' | 'bubble' | 'fleck' | 'bokeh' | 'mist' | 'fire' | 'jet';

/** A spot on the guest's face on the 720×1280 canvas (lib/faceFx.ts projects it). */
export interface FxAnchor {
  x: number;
  y: number;
  /** Canvas px per centimetre at the face, so an effect fits the guest's size. */
  cm: number;
  /** Which way the face points on screen, -1..1 each (0,0 = at the camera). */
  fx: number;
  fy: number;
}

export interface BurstOptions {
  /** 'r,g,b' colours for foil, petals and butterflies (lib/fxSprites fxPalette). */
  palette?: readonly string[];
  /** The guest's mouth: kisses, fire and blown gold start there. */
  mouth?: FxAnchor | null;
}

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
  /** Tumble phase (radians) and speed: which rendered frame a piece shows. */
  tumble?: number;
  vtumble?: number;
  /** Close to the lens, so out of focus. */
  blur?: boolean;
  /** Size gained per second, px (something coming at the camera). */
  grow?: number;
  /** Which of a strip's variants to use. */
  variant?: number;
  /** A jet births these from the guest's mouth while it lives. */
  jet?: 'fire' | 'gold';
}

export type Rand = () => number;

const HEARTS = ['214,24,62', '236,66,110', '176,12,44', '244,122,150'];
const PETALS = ['214,38,70', '240,150,170', '252,226,224', '168,18,48'];
const WINGS = ['244,140,36', '56,132,236', '250,206,80', '230,84,130'];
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

/** Pieces that hang in the air: gravity that settles at `fall` px/s under `drag`. */
function hang(fall: number, drag: number): { gravity: number; drag: number } {
  return { gravity: fall * -Math.log(drag), drag };
}

/**
 * Two cannons from the bottom corners plus a pop from the middle. Foil leaves
 * the cannon fast, loses that speed to the air at once, then hangs and flutters
 * down, turning over so each piece flashes as it catches the light.
 */
function confetti(rand: Rand, palette: readonly string[]): FxParticle[] {
  const out: FxParticle[] = [];
  const cannons = [
    { x: 30, a0: -Math.PI * 0.45, a1: -Math.PI * 0.24 },
    { x: FX_W - 30, a0: -Math.PI * 0.76, a1: -Math.PI * 0.55 },
  ];
  for (const c of cannons) {
    for (let i = 0; i < 74; i++) {
      const a = r(rand, c.a0, c.a1);
      const sp = r(rand, 1100, 3500);
      const near = rand() > 0.93;
      const ribbon = i % 9 === 8;
      const life = r(rand, 3, 4.6);
      out.push(base({
        x: c.x + r(rand, -10, 10), y: FX_H * 0.94, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life, maxLife: life, size: near ? r(rand, 80, 120) : ribbon ? r(rand, 74, 104) : r(rand, 20, 44),
        rot: r(rand, 0, Math.PI * 2), vrot: r(rand, -2.4, 2.4), ...hang(near ? 330 : r(rand, 130, 250), 0.05),
        color: palette[i % palette.length], kind: ribbon ? 'ribbon' : 'rect', blur: near,
        tumble: r(rand, 0, 6.28), vtumble: (rand() > 0.5 ? 1 : -1) * r(rand, 6, 17),
        sway: r(rand, 20, 90), swayHz: r(rand, 0.4, 1.1), phase: r(rand, 0, 6.28), delay: r(rand, 0, 0.1),
      }));
    }
  }
  for (let i = 0; i < 46; i++) {
    const a = r(rand, -Math.PI, 0);
    const sp = r(rand, 500, 2100);
    const life = r(rand, 2.4, 3.8);
    out.push(base({
      x: FX_W / 2, y: FX_H * 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, maxLife: life, size: r(rand, 16, 34),
      rot: r(rand, 0, Math.PI * 2), vrot: r(rand, -2.4, 2.4), ...hang(r(rand, 130, 230), 0.05), color: palette[(i + 2) % palette.length],
      kind: 'rect', tumble: r(rand, 0, 6.28), vtumble: r(rand, 6, 17), sway: r(rand, 20, 80), swayHz: r(rand, 0.4, 1), phase: r(rand, 0, 6.28), delay: 0.06,
    }));
  }
  return out;
}

/** Glossy hearts rise at many depths, slowly turning; the nearest are out of focus. */
function hearts(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [base({ x: FX_W / 2, y: FX_H * 0.6, kind: 'flash', color: '255,90,120', size: 620, life: 0.5, maxLife: 0.5, additive: true })];
  for (let i = 0; i < 38; i++) {
    const near = i % 19 === 18;
    const d = near ? 1 : rand() ** 1.3 * 0.85;
    const life = r(rand, 2.6, 3.8);
    out.push(base({
      x: r(rand, 20, FX_W - 20), y: FX_H + r(rand, 30, 160), vx: r(rand, -40, 40), vy: -(430 + d * 430),
      life, maxLife: life, size: near ? r(rand, 130, 160) : 30 + d * 78, rot: r(rand, -0.35, 0.35), vrot: r(rand, -0.5, 0.5),
      gravity: 30, drag: 0.88, color: HEARTS[i % HEARTS.length], kind: 'heart', blur: near, delay: r(rand, 0, 0.7),
      tumble: r(rand, 0, 6.28), vtumble: r(rand, 1.4, 3), sway: 34, swayHz: r(rand, 0.3, 0.6), phase: r(rand, 0, 6.28),
    }));
  }
  return out;
}

/** One fleck of real glitter: dull until its face turns to the light, then a flash. */
function fleck(rand: Rand, p: Partial<FxParticle> & Pick<FxParticle, 'x' | 'y' | 'color'>): FxParticle {
  const life = r(rand, 1.8, 3.4);
  return base({
    life, maxLife: life, size: r(rand, 5, 13), rot: r(rand, 0, 6.28), vrot: r(rand, -3, 3), ...hang(r(rand, 60, 150), 0.12),
    kind: 'fleck', tumble: r(rand, 0, 6.28), vtumble: r(rand, 3, 11), sway: r(rand, 8, 46), swayHz: r(rand, 0.3, 0.9), phase: r(rand, 0, 6.28), ...p,
  });
}

/** A veil of gold glitter sifts down through soft out-of-focus lights. */
function sparkles(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [];
  for (let i = 0; i < 190; i++) {
    const d = rand();
    out.push(fleck(rand, {
      x: r(rand, 0, FX_W), y: r(rand, -260, FX_H * 0.62), vy: r(rand, 60, 260), size: 4 + d * d * 12,
      color: GOLD[i % GOLD.length], delay: r(rand, 0, 0.5), fadeIn: 0.25,
    }));
  }
  for (let i = 0; i < 16; i++) {
    const life = r(rand, 1.8, 3);
    out.push(base({
      x: r(rand, 0, FX_W), y: r(rand, 0, FX_H * 0.8), vx: r(rand, -16, 16), vy: r(rand, 14, 60), life, maxLife: life,
      size: r(rand, 46, 130), color: GOLD[i % GOLD.length], kind: 'bokeh', additive: true, fadeIn: 0.5, delay: r(rand, 0, 0.5), phase: r(rand, 0, 6.28),
    }));
  }
  return out;
}

/** Rose petals tossed up from below, turning over as they drift back down. */
function petals(rand: Rand): FxParticle[] {
  const out: FxParticle[] = [];
  for (let i = 0; i < 74; i++) {
    const near = i % 15 === 14;
    const above = i % 2 === 0;
    const life = r(rand, 3.4, 4.8);
    out.push(base({
      x: r(rand, -20, FX_W + 20), y: above ? r(rand, -420, -40) : FX_H + r(rand, 0, 60),
      vx: r(rand, -160, 160), vy: above ? r(rand, 120, 260) : -r(rand, 1500, 3000), ...hang(near ? 330 : r(rand, 170, 290), 0.1),
      life, maxLife: life, size: near ? r(rand, 150, 200) : r(rand, 38, 78), blur: near,
      rot: r(rand, 0, 6.28), vrot: r(rand, -1.4, 1.4), color: PETALS[i % PETALS.length], kind: 'petal',
      tumble: r(rand, 0, 6.28), vtumble: r(rand, 2, 5), sway: r(rand, 60, 150), swayHz: r(rand, 0.25, 0.6), phase: r(rand, 0, 6.28), delay: r(rand, 0, 0.6),
    }));
  }
  return out;
}

/** Butterflies lift from behind the guest and scatter up and out, wings beating. */
function butterflies(rand: Rand, palette: readonly string[], at: FxAnchor | null): FxParticle[] {
  const out: FxParticle[] = [];
  const cx = at?.x ?? FX_W / 2;
  const cy = at !== null ? at.y - at.cm * 6 : FX_H * 0.42;
  const colors = [...WINGS, ...palette.slice(0, 2)];
  for (let i = 0; i < 36; i++) {
    const a = -Math.PI * r(rand, -0.12, 1.12);
    const sp = r(rand, 330, 900);
    const near = i % 12 === 11;
    const life = r(rand, 3.2, 4.8);
    out.push(base({
      x: cx + Math.cos(a) * r(rand, 60, 180), y: cy + Math.sin(a) * r(rand, 60, 190), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.8,
      gravity: -r(rand, 5, 55), drag: 0.3, life, maxLife: life, size: near ? r(rand, 170, 200) : r(rand, 62, 132), blur: near,
      rot: Math.cos(a) * 0.55, vrot: r(rand, -0.25, 0.25), color: colors[i % colors.length], kind: 'butterfly',
      tumble: r(rand, 0, 6.28), vtumble: r(rand, 24, 40), sway: r(rand, 50, 130), swayHz: r(rand, 0.5, 1.2), phase: r(rand, 0, 6.28),
      fadeIn: 0.2, delay: r(rand, 0, 0.7),
    }));
  }
  return out;
}

/** Soap bubbles wobble up the frame and pop into a fine spray. */
function bubbles(rand: Rand, at: FxAnchor | null): FxParticle[] {
  const out: FxParticle[] = [];
  for (let i = 0; i < 40; i++) {
    const near = i % 13 === 12;
    const blown = at !== null && i % 2 === 0;
    const life = r(rand, 2.4, 4.8);
    const size = near ? r(rand, 210, 270) : 28 + rand() ** 2 * 120;
    out.push(base({
      x: blown ? at.x : r(rand, 0, FX_W), y: blown ? at.y : FX_H + size * 0.6,
      vx: blown ? r(rand, -420, 420) : r(rand, -30, 30), vy: blown ? r(rand, -300, 120) : -r(rand, 260, 620),
      gravity: -r(rand, 60, 130), drag: 0.45, life, maxLife: life, size, blur: near, color: '255,255,255', kind: 'bubble',
      rot: r(rand, -0.4, 0.4), vrot: r(rand, -0.2, 0.2), sway: r(rand, 20, 60), swayHz: r(rand, 0.25, 0.6), phase: r(rand, 0, 6.28),
      fadeIn: 0.15, delay: blown ? i * 0.035 : r(rand, 0, 1.2), ...(near ? {} : { pop: 'bubble' }),
    }));
  }
  return out;
}

/** The anchor for something that leaves the mouth, when no face is tracked. */
export const DEFAULT_MOUTH: FxAnchor = { x: FX_W / 2, y: FX_H * 0.52, cm: 22, fx: 0, fy: 0 };

/** Hearts leave the lips one after another and swell as they reach the camera. */
function kisses(rand: Rand, at: FxAnchor): FxParticle[] {
  const out: FxParticle[] = [];
  for (let i = 0; i < 11; i++) {
    const a = r(rand, -Math.PI * 0.95, -Math.PI * 0.05);
    const sp = r(rand, 120, 420);
    const life = r(rand, 1.7, 2.5);
    out.push(base({
      x: at.x, y: at.y, vx: Math.cos(a) * sp + at.fx * 380, vy: Math.sin(a) * sp * 0.75 + at.fy * 200, gravity: -70, drag: 0.6,
      life, maxLife: life, size: at.cm * 1.2, grow: r(rand, 34, 105), rot: r(rand, -0.4, 0.4), vrot: r(rand, -0.5, 0.5),
      color: HEARTS[i % HEARTS.length], kind: 'heart', tumble: r(rand, 0, 6.28), vtumble: r(rand, 1.5, 3), fadeIn: 0.08, delay: i * 0.09,
    }));
  }
  for (let i = 0; i < 44; i++) {
    const a = r(rand, 0, Math.PI * 2);
    const sp = r(rand, 120, 760);
    out.push(fleck(rand, { x: at.x, y: at.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, color: i % 3 === 0 ? GOLD[0] : '255,170,190', delay: r(rand, 0, 0.7) }));
  }
  return out;
}

/** Something that pours from the mouth for a while: the jet births it (stepParticles). */
function jet(kind: 'fire' | 'gold', at: FxAnchor): FxParticle[] {
  const life = kind === 'fire' ? 1.7 : 1.1;
  return [base({ x: at.x, y: at.y, vx: at.fx, vy: at.fy, size: at.cm, life, maxLife: life, color: '255,190,90', kind: 'jet', jet: kind })];
}

/** What one jet gives off in `dt` seconds. */
function jetPuffs(p: FxParticle, dt: number, rand: Rand): FxParticle[] {
  const out: FxParticle[] = [];
  const cm = p.size;
  // Out of the mouth, the way the face points; straight ahead reads as down and out.
  const dir = Math.atan2(0.62 + p.vy * 0.9, p.vx * 1.5);
  const age = 1 - p.life / p.maxLife;
  const push = Math.min(1, age * 7) * Math.min(1, (1 - age) * 4);
  const rate = p.jet === 'fire' ? 92 : 250;
  const n = Math.floor(rate * dt * (0.35 + 0.65 * push) + rand());
  for (let i = 0; i < n; i++) {
    if (p.jet === 'fire') {
      const a = dir + r(rand, -0.34, 0.34) * (0.6 + rand());
      const sp = cm * r(rand, 32, 64) * (0.4 + push);
      const life = r(rand, 0.42, 0.86);
      out.push(base({
        x: p.x + r(rand, -1, 1) * cm * 0.7, y: p.y + r(rand, -0.4, 0.4) * cm, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        gravity: -cm * 34, drag: 0.09, life, maxLife: life, size: cm * r(rand, 2.4, 3.8), grow: cm * r(rand, 12, 22),
        rot: r(rand, 0, 6.28), vrot: r(rand, -2.6, 2.6), color: '255,160,60', kind: 'fire', additive: true, variant: Math.floor(rand() * 16),
      }));
      if (rand() > 0.8) {
        const l = r(rand, 0.6, 1.5);
        out.push(base({
          x: p.x, y: p.y, vx: Math.cos(a) * sp * 1.3 + r(rand, -90, 90), vy: Math.sin(a) * sp * 1.3 - r(rand, 0, 160), gravity: -160, drag: 0.3,
          life: l, maxLife: l, size: r(rand, 2, 3.6), color: '255,176,80', kind: 'dot', additive: true, trail: true, sway: 60, swayHz: 1.4, phase: r(rand, 0, 6.28),
        }));
      }
    } else {
      const a = dir + r(rand, -0.62, 0.62);
      const sp = cm * r(rand, 22, 90) * (0.4 + push);
      if (i % 9 === 0) {
        const l = r(rand, 0.7, 1.2);
        out.push(base({
          x: p.x, y: p.y, vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp * 0.6, gravity: -30, drag: 0.1, life: l, maxLife: l,
          size: cm * 2.4, grow: cm * 13, rot: r(rand, 0, 6.28), vrot: r(rand, -1, 1), color: GOLD[0], kind: 'mist', additive: true, variant: Math.floor(rand() * 2), fadeIn: 0.12,
        }));
      } else {
        out.push(fleck(rand, { x: p.x, y: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, size: r(rand, 3.5, 12), grow: r(rand, 0, 5), color: GOLD[Math.floor(rand() * GOLD.length)] }));
      }
    }
  }
  return out;
}

/** Keep every live jet on the guest's lips as they move. */
export function followMouth(list: readonly FxParticle[], at: FxAnchor | null): void {
  if (at === null) return;
  for (const p of list) if (p.kind === 'jet') { p.x = at.x; p.y = at.y; p.vx = at.fx; p.vy = at.fy; p.size = at.cm; }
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
      kind: 'fleck', tumble: r(rand, 0, 6.28), vtumble: r(rand, 4, 10), delay: r(rand, 0, 0.8),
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
      life: r(rand, 1.6, 2.6), maxLife: 2.6, size: r(rand, 12, 24), rot: r(rand, 0, Math.PI), vrot: r(rand, -3, 3),
      color: GOLD[i % GOLD.length], kind: 'star', tumble: r(rand, 0, 6.28), vtumble: r(rand, 3, 8),
    }));
  }
  for (let i = 0; i < 50; i++) {
    out.push(base({
      x: r(rand, 30, FX_W - 30), y: r(rand, 60, FX_H * 0.75), vx: r(rand, -20, 20), vy: r(rand, -40, 20),
      life: r(rand, 1, 2.2), maxLife: 2.2, size: r(rand, 6, 14), color: GOLD[(i + 1) % GOLD.length],
      kind: 'fleck', tumble: r(rand, 0, 6.28), vtumble: r(rand, 4, 10), delay: r(rand, 0.1, 0.7),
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
export function burstParticles(style: BurstStyle, rand: Rand, opts: BurstOptions = {}): FxParticle[] {
  const palette = opts.palette && opts.palette.length > 0 ? opts.palette : DEFAULT_FX_PALETTE;
  const mouth = opts.mouth ?? null;
  switch (style) {
    case 'confetti': return confetti(rand, palette);
    case 'petals': return petals(rand);
    case 'butterflies': return butterflies(rand, palette, mouth);
    case 'bubbles': return bubbles(rand, mouth);
    case 'kisses': return kisses(rand, mouth ?? DEFAULT_MOUTH);
    case 'fire': return jet('fire', mouth ?? DEFAULT_MOUTH);
    case 'goldDust': return jet('gold', mouth ?? DEFAULT_MOUTH);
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
  const out: FxParticle[] = [base({ x, y, kind: 'flash', color, size: 520, life: 0.35, maxLife: 0.35, additive: true })];
  const stars = 96;
  for (let i = 0; i < stars; i++) {
    const a = (i / stars) * Math.PI * 2 + r(rand, -0.05, 0.05);
    // Stars leave on a sphere, so its middle is as full as its edge.
    const sp = 860 * Math.sqrt(1 - r(rand, 0, 0.92) ** 2) * r(rand, 0.92, 1.06);
    out.push(base({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: r(rand, 1.3, 1.9), maxLife: 1.9, size: r(rand, 3.4, 5.2),
      gravity: 150, drag: 0.16, color, kind: 'dot', additive: true, trail: true,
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

/** A bubble bursting: droplets flung from its skin, gone in a third of a second. */
function bubblePop(p: FxParticle, rand: Rand): FxParticle[] {
  const out: FxParticle[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r(rand, -0.2, 0.2);
    const life = r(rand, 0.18, 0.34);
    out.push(base({
      x: p.x + Math.cos(a) * p.size * 0.48, y: p.y + Math.sin(a) * p.size * 0.48, vx: Math.cos(a) * r(rand, 40, 170), vy: Math.sin(a) * r(rand, 40, 170),
      gravity: 500, life, maxLife: life, size: r(rand, 1.2, 2.6), color: '235,245,255', kind: 'dot', additive: true,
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
    if (p.jet !== undefined && p.life > 0) {
      // A jet stays on the mouth and only gives things off.
      born.push(...jetPuffs(p, dt, rand));
      list[w++] = p;
      continue;
    }
    if (p.life <= 0) {
      if (p.shell !== undefined) born.push(...shellParticles(p.x, p.y, p.shell, rand));
      if (p.pop === 'bubble') born.push(...bubblePop(p, rand));
      else if (p.pop !== undefined) born.push(...popParticles(p.x, p.y, p.pop, rand));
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
    if (p.vtumble !== undefined) p.tumble = (p.tumble ?? 0) + p.vtumble * dt;
    if (p.grow !== undefined) p.size += p.grow * dt;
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
