/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The sign overhead: metal channel letters with real bulbs inside, standing on
 * a slim curved truss. Works for any words: the bulbs find the middle of each
 * stroke by themselves.
 */
import * as THREE from 'three';
import { mergeBufferGeometries } from 'three-stdlib';
import { easeInOut, num, oneOf, overshoot, ramp, str, strs } from '../../arSet';
import { loadTypeface } from '../../../cover/build3d';
import type { PieceBuilder } from '../build';
import { Bulbs, FINISHES, TYPE_FONTS } from '../kit';
import { hornLight, popLetters, type Pop } from './voyageShared';

/** Triangles gathered from many letters into one mesh. */
class Soup {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly uv: number[] = [];
  private readonly v = new THREE.Vector3();
  constructor(private m = new THREE.Matrix4()) {}
  place(m: THREE.Matrix4) { this.m = m; }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, w = 0) {
    this.v.set(x, y, z).applyMatrix4(this.m); this.pos.push(this.v.x, this.v.y, this.v.z);
    this.v.set(nx, ny, nz).transformDirection(this.m); this.nor.push(this.v.x, this.v.y, this.v.z);
    this.uv.push(u, w);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

/** Outline without doubled points, anticlockwise (holes clockwise), so "left" is always into the metal. */
function clean(pts: THREE.Vector2[], hole: boolean): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (const p of pts) if (out.length === 0 || out[out.length - 1].distanceTo(p) > 1e-4) out.push(p.clone());
  if (out.length > 1 && out[0].distanceTo(out[out.length - 1]) < 1e-4) out.pop();
  if (THREE.ShapeUtils.isClockWise(out) !== hole) out.reverse();
  return out;
}

/** The wall of a channel letter along one outline: outside, front lip, inside. */
function wall(s: Soup, o: THREE.Vector2[], thick: number, z0: number, z1: number) {
  const n = o.length;
  const left = o.map((p, i) => { const d = o[(i + 1) % n].clone().sub(p).normalize(); return new THREE.Vector2(-d.y, d.x); });
  const inner = o.map((p, i) => {
    const a = left[(i + n - 1) % n], b = left[i], m = a.clone().add(b).normalize();
    return p.clone().addScaledVector(m, thick / Math.max(0.45, m.dot(b)));
  });
  // Round where the letter is round, sharp at its corners.
  const smooth = (i: number, seg: number) => { const a = left[(i + n - 1) % n], b = left[i % n]; return a.dot(b) > 0.86 ? a.clone().add(b).normalize() : left[seg]; };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, A = o[i], B = o[j], a = inner[i], b = inner[j], na = smooth(i, i), nb = smooth(j, i);
    const quad = (P: number[][]) => { for (const k of [0, 1, 2, 0, 2, 3]) { const q = P[k]; s.vert(q[0], q[1], q[2], q[3], q[4], q[5]); } };
    quad([[A.x, A.y, z0, -na.x, -na.y, 0], [B.x, B.y, z0, -nb.x, -nb.y, 0], [B.x, B.y, z1, -nb.x, -nb.y, 0], [A.x, A.y, z1, -na.x, -na.y, 0]]);
    quad([[A.x, A.y, z1, 0, 0, 1], [B.x, B.y, z1, 0, 0, 1], [b.x, b.y, z1, 0, 0, 1], [a.x, a.y, z1, 0, 0, 1]]);
    quad([[b.x, b.y, z0, nb.x, nb.y, 0], [a.x, a.y, z0, na.x, na.y, 0], [a.x, a.y, z1, na.x, na.y, 0], [b.x, b.y, z1, nb.x, nb.y, 0]]);
  }
}

/** Points about `gap` apart down the middle of a letter's strokes (thinned picture of it, then evened out). */
function strokeMiddle(inside: (x: number, y: number) => boolean, w: number, h: number, gap: number): THREE.Vector2[] {
  const px = h / 58, W = Math.ceil(w / px) + 4, H = Math.ceil(h / px) + 4;
  const g = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if (inside((x - 1.5) * px, (y - 1.5) * px)) g[y * W + x] = 1;
  const near = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
  for (let round = 0, more = true; more && round < 80; round++) { // Zhang-Suen thinning
    more = false;
    for (const pass of [0, 1]) {
      const off: number[] = [];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x; if (!g[i]) continue;
        const v = near.map((d) => g[i + d]), sum = v.reduce((a, b) => a + b, 0);
        if (sum < 2 || sum > 6) continue;
        let turns = 0; for (let k = 0; k < 8; k++) if (!v[k] && v[(k + 1) % 8]) turns++;
        if (turns !== 1) continue;
        if (pass === 0 ? v[0] * v[2] * v[4] || v[2] * v[4] * v[6] : v[0] * v[2] * v[6] || v[0] * v[4] * v[6]) continue;
        off.push(i);
      }
      for (const i of off) g[i] = 0;
      if (off.length > 0) more = true;
    }
  }
  const line: THREE.Vector2[] = [];
  let ends = 0;
  for (let i = 0; i < g.length; i++) if (g[i]) {
    const p = new THREE.Vector2((i % W - 1.5) * px, (Math.floor(i / W) - 1.5) * px);
    if (near.reduce((a, d) => a + g[i + d], 0) === 1) line.splice(ends++, 0, p); else line.push(p);
  }
  if (line.length === 0) return [];
  // Walk along: always the closest point that is still a gap away from every bulb.
  const at = [line[0].clone()];
  for (;;) {
    let best: THREE.Vector2 | null = null, bd = Infinity;
    for (const p of line) { let d = Infinity; for (const q of at) d = Math.min(d, p.distanceTo(q)); if (d >= gap * 0.82 && d < bd) { bd = d; best = p; } }
    if (!best || at.length > 60) break;
    at.push(best.clone());
  }
  for (let k = 0; k < 14; k++) { // even them out along the line
    const sum = at.map(() => new THREE.Vector3());
    for (const p of line) { let b = 0, bd = Infinity; at.forEach((q, i) => { const d = q.distanceToSquared(p); if (d < bd) { bd = d; b = i; } }); sum[b].x += p.x; sum[b].y += p.y; sum[b].z++; }
    at.forEach((q, i) => {
      if (sum[i].z === 0) return;
      const mx = sum[i].x / sum[i].z, my = sum[i].y / sum[i].z;
      let bd = Infinity, b = q; for (const p of line) { const d = (p.x - mx) ** 2 + (p.y - my) ** 2; if (d < bd) { bd = d; b = p; } }
      q.copy(b);
    });
  }
  return at;
}

/**
 * The truss and its letters. params: lines[] (top line first), font, height
 * (capital, m), maxWidth, half (m from the middle to a leg), spring (m up where
 * the curve starts), crown (m up, underside at the middle), gap (m between
 * lines), panel (colour inside the letters), metal, bulb (colour), light (s the
 * lights start), horn (s). `build` (s, default 0 = it stands there whole): the
 * two legs grow up from the floor for that long and meet, then the letters pop
 * up one by one; `in` must then be "none".
 */
export const bulbSign: PieceBuilder = async (kit, { params: p, delay }) => {
  const lines = strs(p, 'lines', [str(p, 'text')], 3).map((s) => kit.say(s)).filter((s) => s !== '');
  const cap = num(p, 'height', 0.33, 0.05, 1), maxW = num(p, 'maxWidth', 1.6, 0.3, 4), half = num(p, 'half', 0.93, 0.3, 3);
  const spring = num(p, 'spring', 1.5, 0.2, 4), crown = num(p, 'crown', 2.02, 0.5, 5), between = num(p, 'gap', 0.05, 0, 1), track = num(p, 'tracking', 0.05, -0.1, 1);
  const depth = num(p, 'depth', 0.06, 0.01, 0.4), lightAt = num(p, 'light', 3, 0, 30) - delay, horn = num(p, 'horn', 4.4, 0, 30) - delay;
  const tint = str(p, 'bulb', '#ffecc4'), build = num(p, 'build', 0, 0, 10), step = num(p, 'step', 0.1, 0, 1);
  const metalPop: number[] = [], panelPop: number[] = []; // which letter each vertex belongs to
  const f = await loadTypeface(oneOf(p, 'font', TYPE_FONTS, 'anton'));
  const box = new THREE.Box2(); f.generateShapes('H', 1).forEach((s) => s.getPoints(1).forEach((q) => box.expandByPoint(q)));
  const unit = cap / (box.max.y - box.min.y);
  const data = (f as unknown as { data: { glyphs: Record<string, { ha: number } | undefined>; resolution: number } }).data;

  /** The curve a line stands on: `up` metres outside the truss. */
  const curve = (x: number, up: number): { y: number; turn: number } => {
    const a = half + up, b = crown - spring + up, k = Math.min(0.98, Math.abs(x) / a);
    return { y: spring + b * Math.sqrt(1 - k * k), turn: -Math.atan((b / a) * (x / a) / Math.sqrt(1 - k * k)) };
  };
  const metal = new Soup(), panel = new Soup(), lamps: THREE.Vector3[] = [], order: number[] = [];
  let up = 0.075, first = 0;
  for (const text of [...lines].reverse()) {
    const adv = (ch: string) => (data.glyphs[ch] ?? data.glyphs['?'])!.ha / data.resolution + track;
    const chars = [...text].filter((ch) => ch === ' ' || data.glyphs[ch]);
    const total = chars.reduce((s, ch) => s + adv(ch), 0) - track, size = Math.min(unit, maxW / total);
    let x = -(total * size) / 2;
    chars.forEach((ch, ci) => {
      const wide = (adv(ch) - track) * size, mid = x + wide / 2; x += adv(ch) * size;
      if (ch === ' ') return;
      const on = curve(mid, up), m = new THREE.Matrix4().makeRotationZ(on.turn * 0.85).setPosition(mid, on.y, 0);
      m.multiply(new THREE.Matrix4().makeTranslation(-wide / 2, 0, 0));
      metal.place(m); panel.place(m);
      const outlines: THREE.Vector2[][] = [];
      for (const s of f.generateShapes(ch, size)) {
        const e = s.extractPoints(7), out = clean(e.shape, false), holes = e.holes.map((q) => clean(q, true));
        for (const o of [out, ...holes]) { wall(metal, o, 0.0055, 0, depth); outlines.push(o); }
        const all = [out, ...holes].flat();
        for (const t of THREE.ShapeUtils.triangulateShape(out, holes)) for (const k of t) panel.vert(all[k].x, all[k].y, 0.012, 0, 0, 1);
        for (const t of THREE.ShapeUtils.triangulateShape(out, holes)) for (const k of [t[0], t[2], t[1]]) metal.vert(all[k].x, all[k].y, 0, 0, 0, -1);
      }
      const inside = (px: number, py: number) => {
        let odd = false;
        for (const o of outlines) for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
          if ((o[i].y > py) !== (o[j].y > py) && px < ((o[j].x - o[i].x) * (py - o[i].y)) / (o[j].y - o[i].y) + o[i].x) odd = !odd;
        }
        return odd;
      };
      const spots = strokeMiddle(inside, wide * 1.05, cap * 1.04, num(p, 'every', 0.056, 0.02, 0.3));
      const foot = new THREE.Vector3(wide / 2, 0, 0).applyMatrix4(m);
      for (const [soup, pops] of [[metal, metalPop], [panel, panelPop]] as const) while (pops.length < soup.pos.length) pops.push(foot.x, foot.y, first + ci);
      for (const q of spots) { lamps.push(new THREE.Vector3(q.x, q.y, depth * 0.62).applyMatrix4(m)); order.push(first + ci); }
    });
    up += Math.min(cap, size / unit * cap) + between; first += chars.length;
  }
  const letterLamps = lamps.length;

  // The truss: two brass tubes in front, one behind, laced together.
  const path = (off: number, z: number) => {
    const pts: THREE.Vector3[] = [], a = half + off, b = crown - spring + off;
    for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(-a, (spring * i) / 8, z));
    for (let i = 1; i < 28; i++) { const u = Math.PI * (1 - i / 28); pts.push(new THREE.Vector3(Math.cos(u) * a, spring + Math.sin(u) * b, z)); }
    for (let i = 8; i >= 0; i--) pts.push(new THREE.Vector3(a, (spring * i) / 8, z));
    return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  };
  const T = 0.055, lo = path(0, 0.012), hi = path(T, 0.012), bk = path(T / 2, -0.04), bits: THREE.BufferGeometry[] = [];
  for (const c of [lo, hi, bk]) bits.push(new THREE.TubeGeometry(c, 150, 0.0065, 7));
  const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 5, 1, true);
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()), new THREE.Vector3(1, 1, 1)));
    bits.push(g);
  };
  const N = 66;
  for (let i = 0; i < N; i++) {
    const a = lo.getPointAt(i / N), b = hi.getPointAt((i + 0.5) / N), c = lo.getPointAt((i + 1) / N);
    rod(a, b, 0.0033); rod(b, c, 0.0033);
    if (i % 2 === 0) { const k = bk.getPointAt((i + 0.5) / N); rod(a, k, 0.0028); rod(b, k, 0.0028); }
  }
  for (const x of [-1, 1]) { const g = new THREE.CylinderGeometry(0.055, 0.075, 0.05, 28); g.translate(x * (half + T / 2), 0.025, -0.01); bits.push(g); }
  const truss = kit.own(mergeBufferGeometries(bits.map((g) => (g.index ? g.toNonIndexed() : g)))!);
  const brass = kit.mat(oneOf(p, 'metal', FINISHES, 'gold'));
  brass.emissive = new THREE.Color('#7a4a12'); // the lamps' light on it: a mirror finish alone goes black in a dark room

  // A row of lamps along the arch that run toward the crown.
  const run = Math.round(lo.getLength() / 0.085);
  for (let i = 0; i <= run; i++) { const q = lo.getPointAt(0.02 + 0.96 * (i / run)); q.lerp(hi.getPointAt(0.02 + 0.96 * (i / run)), 0.5); q.z = 0.026; lamps.push(q); }

  const inner = kit.mat('satin', str(p, 'panel', '#a8231d'));
  inner.emissive = new THREE.Color(kit.color(str(p, 'panel', '#a8231d')));
  const bulbs = new Bulbs(kit, lamps, { r: num(p, 'bulbSize', 0.0125, 0.003, 0.05), halo: num(p, 'halo', 0.13, 0.02, 1), tint, power: num(p, 'power', 0.62, 0, 1) });
  const object = new THREE.Group();
  const metalGeo = kit.own(metal.geometry()), panelGeo = kit.own(panel.geometry());
  // How far along its leg something is: 0 at the foot, 1 where the two meet.
  const bend = ((half + crown - spring) / 2) * (Math.PI / 2), along = (x: number, y: number) => (y <= spring ? y : spring + (Math.atan2((y - spring) / (crown - spring + T / 2), Math.abs(x) / (half + T / 2)) / (Math.PI / 2)) * bend) / (spring + bend);
  const grown = { value: 9 }, pop: Pop = { uPop: { value: 99 }, uStep: { value: step } };
  const letterBrass = build > 0 ? kit.own(brass.clone()) : brass;
  if (build > 0) {
    metalGeo.setAttribute('aPop', new THREE.Float32BufferAttribute(metalPop, 3)); panelGeo.setAttribute('aPop', new THREE.Float32BufferAttribute(panelPop, 3));
    popLetters(letterBrass, pop); popLetters(inner, pop);
    const P = truss.getAttribute('position'), far = new Float32Array(P.count);
    for (let i = 0; i < P.count; i++) far[i] = along(P.getX(i), P.getY(i));
    truss.setAttribute('aFar', new THREE.BufferAttribute(far, 1));
    brass.onBeforeCompile = (sh) => {
      sh.uniforms.uGrown = grown;
      sh.vertexShader = `attribute float aFar; varying float vFar;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFar = aFar;');
      sh.fragmentShader = `uniform float uGrown; varying float vFar;\n${sh.fragmentShader}`.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vFar > uGrown) discard;');
    };
    brass.customProgramCacheKey = () => 'arch-grows';
  }
  // A light on each tip while they grow.
  const tips = build > 0 ? [-1, 1].map(() => { const g = kit.glow(tint, 0.42, 0.42, 0); g.renderOrder = 9; object.add(g); return g; }) : [];
  const feet = build > 0 ? lo.getSpacedPoints(120) : [];
  const faces = new THREE.Mesh(panelGeo, inner);
  object.add(new THREE.Mesh(metalGeo, letterBrass), new THREE.Mesh(truss, brass), faces, bulbs.group);
  const wash = kit.glow(tint, num(p, 'washW', 2.6, 0, 6), num(p, 'washH', 1.5, 0, 5), 0.3);
  wash.position.set(0, crown + 0.34, -0.06); wash.renderOrder = 1;
  object.add(wash);
  const letters = Math.max(1, first), last = lamps.length - letterLamps;
  let whole = false;
  return {
    object, height: crown + up,
    tick(t, clock) {
      if (build > 0) {
        const g = easeInOut(ramp(t, build)), up2 = t - build * 0.92;
        grown.value = g >= 1 ? 9 : g; pop.uPop.value = up2;
        if (t < build + letters * step + 1.5 || !whole) {
          bulbs.grow((i) => (i >= letterLamps ? (along(lamps[i].x, lamps[i].y) <= g ? 1 : 0) : overshoot(ramp(up2 - order[i] * step - 0.16, 0.3), 1.5)));
          whole = t >= build + letters * step + 1.5;
        } else whole = true;
        tips.forEach((m, i) => { const q = feet[i === 0 ? Math.round(g * 60) : 120 - Math.round(g * 60)]; m.position.set(q.x, q.y, 0.06); m.material.uniforms.uPower.value = Math.sin(Math.min(1, ramp(t, build * 1.25)) * Math.PI) ** 0.5 * 0.95; m.visible = t < build * 1.25; });
      }
      const own = t - lightAt, flare = hornLight(t, horn), settled = easeInOut(ramp(own - letters * 0.11 - 0.35, 0.9));
      bulbs.set((i) => {
        if (i >= letterLamps) { // toward the crown from both feet, for ever, but softly once the letters are on
          const k = (i - letterLamps) / last, half2 = Math.abs(k - 0.5) * 2, on = ramp(own + 0.7 - (1 - half2) * 0.7, 0.25);
          return on * (0.62 + 0.38 * Math.max(0, Math.sin((half2 * 9 + clock * 1.6) * Math.PI)) ** 2) * flare;
        }
        const mine = own - order[i] * 0.11;
        if (mine < 0) return 0.03;
        const strike = mine < 0.35 ? (Math.sin(mine * 70 + i) > -0.2 ? 1 : 0.25) : 1; // they stutter as they catch
        const chase = 0.45 + 0.55 * Math.max(0, Math.sin(i * 1.05 - clock * 7)) ;
        return strike * (chase + (0.94 + 0.06 * Math.sin(clock * 2.1 + i * 1.7) - chase) * settled) * flare;
      });
      const lit = easeInOut(ramp(own, letters * 0.11 + 0.3));
      brass.emissiveIntensity = 0.12 + 0.38 * lit;
      inner.emissiveIntensity = (0.08 + 0.5 * lit) * flare;
      if (letterBrass !== brass) letterBrass.emissiveIntensity = brass.emissiveIntensity;
      wash.material.uniforms.uPower.value = 0.26 * lit * flare;
    },
  };
};
