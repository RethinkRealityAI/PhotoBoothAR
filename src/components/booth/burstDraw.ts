/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Drawing for the trigger-burst particles (lib/burstFx.ts owns the physics).
 * TriggerEffects calls `drawBurst` once per frame on its 720×1280 canvas.
 *
 * Shapes with real detail — snowflakes, presents, candy canes, peppermints,
 * bells, stars — are painted ONCE per colour into a small sprite canvas and
 * stamped with drawImage after that: a gradient or a bow path per particle per
 * frame is what makes phones drop frames, a cached stamp is not.
 */
import type { FxParticle } from '../../lib/burstFx';

/** A heart outline centred on (x,y), radius ~s, via two bezier lobes. */
function heartPath(ctx: CanvasRenderingContext2D, s: number): void {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(0, s * 0.1, -s * 0.5, -s * 0.25, -s * 0.5, s * 0.02);
  ctx.bezierCurveTo(-s * 0.5, s * 0.32, -s * 0.05, s * 0.55, 0, s * 0.75);
  ctx.bezierCurveTo(s * 0.05, s * 0.55, s * 0.5, s * 0.32, s * 0.5, s * 0.02);
  ctx.bezierCurveTo(s * 0.5, -s * 0.25, 0, s * 0.1, 0, s * 0.35);
  ctx.closePath();
}

/** One soft radial glow per colour, drawn once and stamped with drawImage
 *  (a gradient per particle per frame is what makes phones drop frames). */
const glowCache = new Map<string, HTMLCanvasElement>();
function glow(color: string): HTMLCanvasElement {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${color},1)`);
    grad.addColorStop(0.25, `rgba(${color},0.55)`);
    grad.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  glowCache.set(color, c);
  return c;
}

/* ── sprites (128×128, centred) ──────────────────────────────────────── */

const SPRITE = 128;
const spriteCache = new Map<string, HTMLCanvasElement>();
function sprite(key: string, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  let c = spriteCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d');
  if (g) paint(g);
  spriteCache.set(key, c);
  return c;
}

/** 'r,g,b' scaled toward black (k < 1) or toward white (k > 1). */
function tone(color: string, k: number): string {
  const [r, g, b] = color.split(',').map(Number);
  const f = (v: number) => Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function paintFlake(g: CanvasRenderingContext2D, color: string): void {
  g.translate(64, 64);
  g.strokeStyle = `rgb(${color})`;
  g.fillStyle = `rgb(${color})`;
  g.lineCap = 'round';
  g.shadowColor = `rgba(${color},0.9)`;
  g.shadowBlur = 10;
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -50);
    g.stroke();
    g.lineWidth = 5;
    g.beginPath();
    for (const [y, len] of [[-20, 15], [-35, 10]]) {
      for (const s of [-1, 1]) {
        g.moveTo(0, y);
        g.lineTo(s * len, y - len * 0.85);
      }
    }
    g.stroke();
    g.restore();
  }
  g.beginPath();
  g.arc(0, 0, 9, 0, Math.PI * 2);
  g.fill();
}

function paintGift(g: CanvasRenderingContext2D, paper: string, ribbon: string): void {
  const P = `rgb(${paper})`;
  const Rb = `rgb(${ribbon})`;
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.fillRect(20, 46, 96, 80);
  g.fillStyle = P;
  g.fillRect(16, 42, 96, 80);
  // Polka-dot paper.
  g.fillStyle = 'rgba(255,255,255,0.22)';
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      g.beginPath();
      g.arc(26 + col * 20 + (row % 2) * 10, 58 + row * 19, 3.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Lid, a touch lighter and wider, with its shadow on the box.
  g.fillStyle = tone(paper, 1.12);
  g.fillRect(10, 30, 108, 20);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(16, 50, 96, 4);
  // Ribbons crossing, with a satin shine.
  g.fillStyle = Rb;
  g.fillRect(56, 30, 16, 92);
  g.fillRect(16, 78, 96, 13);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(58, 30, 4, 92);
  g.fillRect(16, 80, 96, 3);
  // Light from the top-left across the whole box.
  const sh = g.createLinearGradient(10, 30, 118, 122);
  sh.addColorStop(0, 'rgba(255,255,255,0.3)');
  sh.addColorStop(0.45, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.32)');
  g.fillStyle = sh;
  g.fillRect(10, 30, 108, 92);
  // The bow: two loops, two tails, a knot.
  g.save();
  g.translate(64, 30);
  g.fillStyle = Rb;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(s * 14, 16);
    g.lineTo(s * 8, 18);
    g.closePath();
    g.fill();
  }
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(s * 15, -9, 17, 10, s * 0.5, 0, Math.PI * 2);
    g.fillStyle = Rb;
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    g.lineWidth = 2;
    g.stroke();
    g.beginPath();
    g.ellipse(s * 15, -9, 8, 4, s * 0.5, 0, Math.PI * 2);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fill();
    g.beginPath();
    g.ellipse(s * 13, -14, 7, 2.4, s * 0.5, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fill();
  }
  g.beginPath();
  g.arc(0, -4, 7, 0, Math.PI * 2);
  g.fillStyle = tone(ribbon, 0.85);
  g.fill();
  g.restore();
}

function paintCane(g: CanvasRenderingContext2D, color: string): void {
  const shape = () => {
    g.beginPath();
    g.moveTo(50, 116);
    g.lineTo(50, 46);
    g.arc(74, 46, 24, Math.PI, 0, false);
    g.lineTo(98, 62);
  };
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 18;
  g.strokeStyle = '#fbf8f3';
  shape();
  g.stroke();
  g.globalCompositeOperation = 'source-atop';
  g.strokeStyle = `rgb(${color})`;
  g.lineWidth = 7;
  g.beginPath();
  for (let k = -128; k < 256; k += 16) {
    g.moveTo(k, 0);
    g.lineTo(k - 128, 128);
  }
  g.stroke();
  const sh = g.createLinearGradient(38, 0, 112, 0);
  sh.addColorStop(0, 'rgba(255,255,255,0.2)');
  sh.addColorStop(0.4, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = sh;
  g.fillRect(0, 0, SPRITE, SPRITE);
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(45, 108);
  g.lineTo(45, 46);
  g.arc(74, 46, 29, Math.PI, Math.PI * 1.55, false);
  g.stroke();
}

function paintMint(g: CanvasRenderingContext2D, color: string): void {
  g.translate(64, 64);
  const R = 52;
  g.beginPath();
  g.arc(0, 0, R, 0, Math.PI * 2);
  g.fillStyle = '#fbf8f3';
  g.fill();
  g.fillStyle = `rgb(${color})`;
  for (let i = 0; i < 8; i++) {
    const a0 = (i * Math.PI) / 4;
    g.beginPath();
    g.moveTo(0, 0);
    for (let j = 1; j <= 10; j++) { const t = j / 10; g.lineTo(Math.cos(a0 + 1.3 * t) * R * t, Math.sin(a0 + 1.3 * t) * R * t); }
    for (let j = 10; j >= 1; j--) { const t = j / 10; g.lineTo(Math.cos(a0 + Math.PI / 8 + 1.3 * t) * R * t, Math.sin(a0 + Math.PI / 8 + 1.3 * t) * R * t); }
    g.closePath();
    g.fill();
  }
  const sh = g.createRadialGradient(-18, -18, 4, 0, 0, R + 4);
  sh.addColorStop(0, 'rgba(255,255,255,0.45)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.28)');
  g.beginPath();
  g.arc(0, 0, R, 0, Math.PI * 2);
  g.fillStyle = sh;
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.2)';
  g.lineWidth = 2;
  g.stroke();
}

function paintBell(g: CanvasRenderingContext2D, color: string): void {
  const metal = g.createLinearGradient(18, 0, 110, 0);
  metal.addColorStop(0, tone(color, 0.5));
  metal.addColorStop(0.3, tone(color, 1.45));
  metal.addColorStop(0.55, `rgb(${color})`);
  metal.addColorStop(1, tone(color, 0.45));
  // Hanging loop.
  g.strokeStyle = tone(color, 0.55);
  g.lineWidth = 4;
  g.beginPath();
  g.arc(64, 17, 7, 0, Math.PI * 2);
  g.stroke();
  // Body: domed shoulder flaring to a wide lip.
  g.beginPath();
  g.moveTo(42, 36);
  g.bezierCurveTo(42, 18, 86, 18, 86, 36);
  g.bezierCurveTo(88, 62, 92, 80, 110, 92);
  g.quadraticCurveTo(64, 104, 18, 92);
  g.bezierCurveTo(36, 80, 40, 62, 42, 36);
  g.closePath();
  g.fillStyle = metal;
  g.fill();
  // The lip and the dark mouth of the bell, then the clapper.
  g.beginPath();
  g.ellipse(64, 93, 46, 9, 0, 0, Math.PI * 2);
  g.fillStyle = tone(color, 0.62);
  g.fill();
  g.beginPath();
  g.ellipse(64, 94, 37, 5, 0, 0, Math.PI * 2);
  g.fillStyle = tone(color, 0.25);
  g.fill();
  g.beginPath();
  g.arc(64, 104, 8, 0, Math.PI * 2);
  g.fillStyle = metal;
  g.fill();
  // Specular streak.
  g.beginPath();
  g.ellipse(48, 58, 4, 20, 0.18, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.fill();
  // A holly sprig tied at the crown.
  g.fillStyle = '#1f7a3e';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(64 + s * 13, 26, 12, 5, s * -0.35, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#c8102e';
  for (const [x, y] of [[59, 27], [69, 27], [64, 22]]) {
    g.beginPath();
    g.arc(x, y, 4.5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.8)';
  for (const [x, y] of [[57.5, 25.5], [67.5, 25.5], [62.5, 20.5]]) {
    g.beginPath();
    g.arc(x, y, 1.4, 0, Math.PI * 2);
    g.fill();
  }
}

function paintStar(g: CanvasRenderingContext2D, color: string): void {
  g.translate(64, 64);
  const tips: [number, number][] = [];
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 54 : 22;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    if (i % 2 === 0) tips.push([Math.cos(a) * r, Math.sin(a) * r]);
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  const fill = g.createRadialGradient(-8, -10, 2, 0, 0, 56);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.35, tone(color, 1.2));
  fill.addColorStop(1, tone(color, 0.7));
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 2;
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.beginPath();
  for (const [x, y] of tips) {
    g.moveTo(0, 0);
    g.lineTo(x, y);
  }
  g.stroke();
}

/** Stamp a cached sprite centred on the particle, rotated, `size` px across. */
function stamp(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, p: FxParticle, size: number, rot: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(rot);
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  ctx.restore();
}

function drawComet(ctx: CanvasRenderingContext2D, p: FxParticle, a: number): void {
  const tx = p.x - p.vx * 0.16;
  const ty = p.y - p.vy * 0.16;
  ctx.lineCap = 'round';
  const tail = ctx.createLinearGradient(p.x, p.y, tx, ty);
  tail.addColorStop(0, `rgba(${p.color},${a * 0.9})`);
  tail.addColorStop(1, `rgba(${p.color},0)`);
  ctx.strokeStyle = tail;
  ctx.lineWidth = p.size * 1.5;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  const core = ctx.createLinearGradient(p.x, p.y, (p.x + tx) / 2, (p.y + ty) / 2);
  core.addColorStop(0, `rgba(255,255,255,${a})`);
  core.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = core;
  ctx.lineWidth = p.size * 0.5;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo((p.x + tx) / 2, (p.y + ty) / 2);
  ctx.stroke();
  const gs = p.size * 7;
  ctx.drawImage(glow(p.color), p.x - gs / 2, p.y - gs / 2, gs, gs);
  ctx.strokeStyle = `rgba(255,255,255,${a * 0.85})`;
  ctx.lineWidth = 1.8;
  const fl = p.size * 3;
  ctx.beginPath();
  ctx.moveTo(p.x - fl, p.y); ctx.lineTo(p.x + fl, p.y);
  ctx.moveTo(p.x, p.y - fl); ctx.lineTo(p.x, p.y + fl);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.size * 0.6, 0, Math.PI * 2);
  ctx.fill();
}

/** Clear the canvas and draw every live particle; `t` is the loop clock (s). */
export function drawBurst(ctx: CanvasRenderingContext2D, particles: readonly FxParticle[], t: number, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  for (const p of particles) {
    if (p.delay > 0) continue;
    let a = Math.min(1, p.life / (p.maxLife * 0.5)); // fade over the last half of life
    if (p.fadeIn !== undefined) a *= Math.min(1, (p.maxLife - p.life) / p.fadeIn);
    if (p.flicker) a *= Math.sin(t * 40 + p.x * 0.7) > -0.2 ? 1 : 0.15;
    if (a <= 0.01) continue;
    ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
    ctx.globalAlpha = a;
    if (p.kind === 'rect') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      // Flip the short side with the spin so a piece reads as tumbling paper.
      ctx.scale(1, Math.cos(p.rot * 1.7));
      ctx.fillStyle = `rgb(${p.color})`;
      ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
      ctx.restore();
    } else if (p.kind === 'heart') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = `rgb(${p.color})`;
      ctx.shadowColor = `rgba(${p.color},0.7)`;
      ctx.shadowBlur = 14;
      heartPath(ctx, p.size);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'flash') {
      const life = p.life / p.maxLife; // 1 → 0
      const s = p.size * (1.2 - life * 0.6);
      ctx.globalAlpha = life * 0.85;
      ctx.drawImage(glow(p.color), p.x - s / 2, p.y - s / 2, s, s);
    } else if (p.kind === 'flake') {
      stamp(ctx, sprite(`flake:${p.color}`, (g) => paintFlake(g, p.color)), p, p.size * 2.2, p.rot);
    } else if (p.kind === 'gift') {
      const ribbon = p.color2 ?? '255,210,90';
      stamp(ctx, sprite(`gift:${p.color}:${ribbon}`, (g) => paintGift(g, p.color, ribbon)), p, p.size * 1.22, p.rot);
    } else if (p.kind === 'cane') {
      stamp(ctx, sprite(`cane:${p.color}`, (g) => paintCane(g, p.color)), p, p.size * 1.25, p.rot);
    } else if (p.kind === 'mint') {
      stamp(ctx, sprite(`mint:${p.color}`, (g) => paintMint(g, p.color)), p, p.size * 1.2, p.rot);
    } else if (p.kind === 'bell') {
      const rock = Math.sin(t * 12 + p.x * 0.05) * (p.wobble ?? 0);
      stamp(ctx, sprite(`bell:${p.color}`, (g) => paintBell(g, p.color)), p, p.size * 1.3, p.rot + rock);
    } else if (p.kind === 'star') {
      ctx.globalCompositeOperation = 'lighter';
      const gs = p.size * 3.2;
      ctx.drawImage(glow(p.color), p.x - gs / 2, p.y - gs / 2, gs, gs);
      ctx.globalCompositeOperation = 'source-over';
      stamp(ctx, sprite(`star:${p.color}`, (g) => paintStar(g, p.color)), p, p.size * 2.2, p.rot);
    } else if (p.kind === 'comet') {
      drawComet(ctx, p, a);
    } else {
      // dot / rocket / spark: a streak (if any), a glow, and a white-hot core.
      if (p.trail) {
        const len = p.kind === 'rocket' ? 0.09 : 0.045;
        ctx.strokeStyle = `rgba(${p.color},${a * 0.6})`;
        ctx.lineWidth = p.size * (p.kind === 'rocket' ? 0.9 : 0.7);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * len, p.y - p.vy * len);
        ctx.stroke();
      }
      const gs = p.size * (p.kind === 'spark' ? 5 : 4.5);
      ctx.drawImage(glow(p.color), p.x - gs / 2, p.y - gs / 2, gs, gs);
      if (p.kind === 'spark') {
        const gl = p.size * 2.2;
        ctx.strokeStyle = `rgba(255,255,255,${a * 0.9})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p.x - gl, p.y); ctx.lineTo(p.x + gl, p.y);
        ctx.moveTo(p.x, p.y - gl); ctx.lineTo(p.x, p.y + gl);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgb(255,255,255)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
