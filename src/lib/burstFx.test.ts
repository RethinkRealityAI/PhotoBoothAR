import { describe, it, expect } from 'vitest';
import { burstParticles, stepParticles, addParticles, FX_MAX_PARTICLES, FX_W, FX_H, type FxParticle } from './burstFx';
import { BURST_STYLES } from './studio/triggers';

/** Deterministic rand (LCG) so shapes are reproducible. */
function seeded(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function simulate(list: FxParticle[], seconds: number, rand = seeded(7)): void {
  for (let t = 0; t < seconds; t += 1 / 60) addParticles(list, stepParticles(list, 1 / 60, rand));
}

/** Pieces a burst gives off in its first second. */
function born(style: Parameters<typeof burstParticles>[0]): number {
  const list = burstParticles(style, seeded());
  const rand = seeded(6);
  let n = 0;
  for (let t = 0; t < 1; t += 1 / 60) {
    const add = stepParticles(list, 1 / 60, rand);
    n += add.length;
    addParticles(list, add);
  }
  return n;
}

describe('burstParticles', () => {
  it('every style is loud: dozens of particles, not a handful', () => {
    for (const style of BURST_STYLES) {
      const n = burstParticles(style, seeded()).length;
      // Rockets carry their shells and a breath keeps blowing: both count what they give birth to.
      const jet = style === 'fire' || style === 'goldDust';
      expect(n, style).toBeGreaterThanOrEqual(style === 'fireworks' ? 4 : jet ? 1 : 36);
      if (jet) expect(born(style), style).toBeGreaterThanOrEqual(60);
    }
    expect(burstParticles('confetti', seeded()).length).toBeGreaterThanOrEqual(150);
  });

  it('confetti flies from the bottom corners across the frame', () => {
    const ps = burstParticles('confetti', seeded());
    expect(ps.some((p) => p.x < FX_W * 0.1 && p.vx > 0 && p.vy < 0)).toBe(true);
    expect(ps.some((p) => p.x > FX_W * 0.9 && p.vx < 0 && p.vy < 0)).toBe(true);
  });

  it('fireworks are rockets that climb and burst into shells (not sparkle)', () => {
    const list = burstParticles('fireworks', seeded());
    expect(list.every((p) => p.kind === 'rocket' && p.shell !== undefined && p.vy < 0)).toBe(true);
    expect(new Set(list.map((p) => p.delay)).size).toBe(list.length); // staggered fuses
    let peak = 0;
    let shells = 0;
    const rand = seeded(3);
    for (let t = 0; t < 2.5; t += 1 / 60) {
      const born = stepParticles(list, 1 / 60, rand);
      if (born.length) {
        shells += 1;
        // Each shell bursts in the upper part of the frame, as a ring of stars.
        expect(born[1].y).toBeLessThan(FX_H * 0.5);
        expect(born.filter((p) => p.kind === 'dot' && p.trail).length).toBeGreaterThanOrEqual(48);
      }
      addParticles(list, born);
      peak = Math.max(peak, list.length);
    }
    expect(shells).toBe(4);
    expect(peak).toBeGreaterThan(200);
    expect(peak).toBeLessThanOrEqual(FX_MAX_PARTICLES);
  });

  it('every burst dies out (the loop idles again)', () => {
    for (const style of BURST_STYLES) {
      const list = burstParticles(style, seeded());
      simulate(list, 6);
      expect(list.length, style).toBe(0);
    }
  });

  it('the cap holds through every style at its peak, alone and stacked', () => {
    for (const style of BURST_STYLES) {
      const list = burstParticles(style, seeded());
      addParticles(list, burstParticles(style, seeded(2)));
      let peak = 0;
      const rand = seeded(5);
      for (let t = 0; t < 4; t += 1 / 60) {
        addParticles(list, stepParticles(list, 1 / 60, rand));
        peak = Math.max(peak, list.length);
      }
      expect(peak, style).toBeLessThanOrEqual(FX_MAX_PARTICLES);
    }
  });

  it('the cap holds when bursts land on top of each other', () => {
    const list: FxParticle[] = [];
    for (let i = 0; i < 8; i++) addParticles(list, burstParticles('confetti', seeded(i)));
    expect(list.length).toBe(FX_MAX_PARTICLES);
  });
});

describe('the Christmas bursts', () => {
  const run = (list: FxParticle[], seconds: number, rand = seeded(9), each?: (born: FxParticle[]) => void) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      const born = stepParticles(list, 1 / 60, rand);
      each?.(born);
      addParticles(list, born);
    }
  };

  it('snow is a gust: flakes blow sideways, fall, sway and fade in', () => {
    const list = burstParticles('snow', seeded());
    const flakes = list.filter((p) => p.kind === 'flake');
    expect(flakes.length).toBeGreaterThanOrEqual(150);
    expect(flakes.every((p) => p.vx > 0 && p.vy > 0 && p.fadeIn !== undefined && p.sway !== undefined)).toBe(true);
    // Near flakes are bigger AND fall faster (parallax), so size and speed agree.
    const big = flakes.filter((p) => p.size > 20);
    const small = flakes.filter((p) => p.size < 8);
    const mean = (xs: FxParticle[]) => xs.reduce((a, p) => a + p.vy, 0) / xs.length;
    expect(mean(big)).toBeGreaterThan(mean(small));
    // The gust dies away while the fall holds at its terminal speed.
    const f = { ...flakes[0], delay: 0, sway: undefined };
    const one = [f];
    const vy0 = f.vy;
    run(one, 1.5);
    expect(one[0].vx).toBeLessThan(flakes[0].vx * 0.5);
    expect(Math.abs(one[0].vy - vy0) / vy0).toBeLessThan(0.15);
  });

  it('presents drop, bounce off the floor and come to rest flat', () => {
    const list = burstParticles('gifts', seeded());
    const gifts = list.filter((p) => p.kind === 'gift');
    expect(gifts.length).toBeGreaterThanOrEqual(10);
    expect(gifts.every((p) => p.floor !== undefined && p.color2 !== undefined && p.y < 0)).toBe(true);
    let bounced = false;
    const rand = seeded(4);
    for (let t = 0; t < 3.4; t += 1 / 60) {
      addParticles(list, stepParticles(list, 1 / 60, rand));
      if (list.some((p) => p.kind === 'gift' && p.vy < -50)) bounced = true;
    }
    expect(bounced).toBe(true);
    // Still on screen for a beat after landing: every present is resting on its floor, flat.
    const landed = list.filter((p) => p.kind === 'gift');
    expect(landed.length).toBe(gifts.length);
    for (const g of landed) {
      expect(g.vy).toBe(0);
      expect(g.vrot).toBe(0);
      expect(Math.abs(g.y - g.floor!)).toBeLessThan(1);
      const off = Math.abs(g.rot - Math.round(g.rot / (Math.PI / 2)) * (Math.PI / 2));
      expect(off).toBeLessThan(0.05);
    }
  });

  it('candy canes and peppermints rain from above the frame, spinning', () => {
    const list = burstParticles('candyCanes', seeded());
    const sweets = list.filter((p) => p.kind === 'cane' || p.kind === 'mint');
    expect(sweets.length).toBeGreaterThanOrEqual(40);
    expect(sweets.every((p) => p.y < 0 && p.vy > 0 && p.vrot !== 0)).toBe(true);
    expect(sweets.some((p) => p.kind === 'mint')).toBe(true);
  });

  it('bells fly up out of the flash and rock; stars spray all round', () => {
    const list = burstParticles('bells', seeded());
    const bellsOut = list.filter((p) => p.kind === 'bell');
    expect(bellsOut.length).toBeGreaterThanOrEqual(8);
    expect(bellsOut.every((p) => p.vy < 0 && (p.wobble ?? 0) > 0)).toBe(true);
    expect(list.filter((p) => p.kind === 'star').length).toBeGreaterThanOrEqual(30);
  });

  it('shooting stars streak down-left, shed glitter and end in a twinkle', () => {
    const list = burstParticles('starfall', seeded());
    const comets = list.filter((p) => p.kind === 'comet');
    expect(comets.length).toBeGreaterThanOrEqual(6);
    expect(comets.every((p) => p.vx < 0 && p.vy > 0 && p.emit !== undefined && p.pop !== undefined)).toBe(true);
    expect(new Set(comets.map((p) => p.delay)).size).toBe(comets.length);
    let glitter = 0;
    let pops = 0;
    run(list, 3.5, seeded(3), (born) => {
      glitter += born.filter((p) => p.kind === 'dot').length;
      pops += born.filter((p) => p.kind === 'flash').length;
    });
    expect(glitter).toBeGreaterThan(100);
    expect(pops).toBe(comets.length);
  });
});
