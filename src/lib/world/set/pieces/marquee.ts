/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A 1930s picture house round the guest: the marquee overhead (neon crest, opal
 * letter boards that change, chasing bulbs, a lit underside) and the poster cases.
 * The floor of the scene (carpet, ropes, star, flashes) is in marqueeFloor.ts.
 */
import * as THREE from 'three';
import { bounceOut, easeInOut, easeOut, num, overshoot, ramp, str, strs } from '../../arSet';
import { resolveSceneImageUrl } from '../../../sceneThemes';
import type { BuiltPiece, PieceBuilder } from '../build';
import { Bulbs, CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND, type SetKit } from '../kit';
import { shadow } from './basics';
import { carpet, flashes, floorStar, foil, ropes } from './marqueeFloor';
import { Bag, fluted, gilt, neonAir, neonLine, offset, place, plate, shadows, slab, starShape, stutter, tube, type P2 } from './marqueeKit';

/* The box, seen from above (x, z): a wide front and two faces swept back. */
const FRONT = 0.70, SHOULDER = 0.88, ZF = 0.34, ZS = 0.03, ZB = -0.34;
const PLAN: P2[] = [[-SHOULDER, ZB], [-SHOULDER, ZS], [-FRONT, ZF], [FRONT, ZF], [SHOULDER, ZS], [SHOULDER, ZB]];
/* Heights (m): what a tall guest walks under, up to the crest. */
const Y0 = 1.95, BAND = 0.056, BOARD = 0.42, Y1 = Y0 + 0.018 + BAND, Y2 = Y1 + 0.01 + BOARD, YT = Y2 + 0.01 + BAND + 0.018;
const BULB = '#ffd793';

/** Points every `gap` metres along an outline, ends included, with how far along each one is. */
function along(path: readonly P2[], gap: number, closed = false): { x: number; z: number; d: number }[] {
  const out: { x: number; z: number; d: number }[] = [];
  const n = closed ? path.length : path.length - 1;
  let d = 0;
  for (let i = 0; i < n; i++) {
    const a = path[i], b = path[(i + 1) % path.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(l / gap));
    for (let j = 0; j < k; j++) out.push({ x: a[0] + ((b[0] - a[0]) * j) / k, z: a[1] + ((b[1] - a[1]) * j) / k, d: d + (l * j) / k });
    d += l;
  }
  if (!closed) { const e = path[path.length - 1]; out.push({ x: e[0], z: e[1], d }); }
  return out;
}

/** One set of black letters on the board: a single mesh whose letters are moved in the vertex shader. */
interface Page { mesh: THREE.Mesh; at(since: number, left: number, first: boolean): void }
const LETTER_MOVES = /* glsl */`
  vec3 q = transformed - aHome;
  float d = mix(aWait.y, aWait.x, uFirst);
  float k = clamp((uIn - d) / .42, 0., 1.), o = clamp((uOut - aWait.y) / .28, 0., 1.);
  float e = 1. - pow(1. - k, 3.);
  // First time a hand hangs each one from the front; later they flip like cards.
  float a = (1. - e) * mix(1.571, .5, uFirst) - o * o * 1.571;
  q = vec3(q.x * cos(a) + q.z * sin(a), q.y, q.z * cos(a) - q.x * sin(a)) * step(.004, k) * step(o, .996);
  transformed = aHome + q + uFirst * (1. - e) * vec3(0., -.16, .30) + vec3(0., 0., .012) * sin(3.1416 * max(e * step(e, .999), o));
`;
async function page(kit: SetKit, ink: THREE.Material, rows: { text: string; h: number; y: number; w: number; at?: THREE.Matrix4 }[]): Promise<Page> {
  const bag = new Bag(kit), geos: THREE.BufferGeometry[] = [], home: number[] = [], wait: number[] = [];
  let i = 0;
  for (const [r, row] of rows.entries()) {
    const l = await kit.letters(row.text, 'anton', ink, ink, { height: row.h, maxWidth: row.w, depth: 0.007, bevel: 0.0012, tracking: 0.05 });
    for (const g of l.glyphs) {
      const x = g.position.x, seed = Math.sin((i + 3) * 78.233) * 43758.5453, wob = seed - Math.floor(seed) - 0.5;
      const m = place(x, row.y + (row.h - l.height) / 2 + wob * 0.004, 0, 0, 0, wob * 0.03);
      const mid = new THREE.Vector3(x, row.y + row.h / 2, 0);
      if (row.at) { m.premultiply(row.at); mid.applyMatrix4(row.at); }
      const geo = g.geometry.clone(), n = geo.getAttribute('position').count;
      geos.push(geo.applyMatrix4(m));
      for (let v = 0; v < n; v++) { mid.toArray(home, home.length); wait.push(i * 0.032, ((x + row.w / 2) / row.w) * 0.42 + r * 0.1); }
      i++;
    }
  }
  geos.forEach((g) => bag.add(ink, g));
  const u = { uIn: { value: 99 }, uOut: { value: -1 }, uFirst: { value: 1 } };
  const mat = kit.own(ink.clone());
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = `attribute vec3 aHome; attribute vec2 aWait; uniform float uIn, uOut, uFirst;\n${s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${LETTER_MOVES}`)}`;
  };
  mat.customProgramCacheKey = () => 'marquee-letters';
  const mesh = bag.into(new THREE.Group())[0] ?? new THREE.Mesh(kit.own(new THREE.BufferGeometry()), mat);
  mesh.material = mat;
  if (home.length > 0) {
    mesh.geometry.setAttribute('aHome', new THREE.Float32BufferAttribute(home, 3));
    mesh.geometry.setAttribute('aWait', new THREE.Float32BufferAttribute(wait, 2));
  }
  mesh.frustumCulled = false;
  return { mesh, at(since, left, first) { mesh.visible = since > 0 && left < 1; u.uIn.value = since; u.uOut.value = left; u.uFirst.value = first ? 1 : 0; } };
}

/** The opal glass of a letter board: tubes behind it, tracks across it. */
function opal(kit: SetKit): THREE.CanvasTexture {
  return kit.paint(1024, 304, (g, W, H) => {
    g.fillStyle = '#fffdf6'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 4; i++) { // four fluorescent tubes glow through
      const y = ((i + 0.5) / 4) * H, b = g.createLinearGradient(0, y - H / 8, 0, y + H / 8);
      b.addColorStop(0, 'rgba(228,206,164,.42)'); b.addColorStop(0.5, 'rgba(255,255,255,0)'); b.addColorStop(1, 'rgba(228,206,164,.42)');
      g.fillStyle = b; g.fillRect(0, y - H / 8, W, H / 4);
    }
    for (const x of [0.25, 0.5, 0.75]) { g.fillStyle = 'rgba(120,95,60,.30)'; g.fillRect(x * W - 1.5, 0, 3, H); }
    for (const y of [0.045, 0.265, 0.285, 0.70, 0.72, 0.955]) { // the rails the letters hang on
      g.fillStyle = 'rgba(110,90,62,.42)'; g.fillRect(0, y * H, W, 2.5); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, y * H + 2.5, W, 2);
    }
    const v = g.createLinearGradient(0, 0, W, 0);
    v.addColorStop(0, 'rgba(190,140,70,.34)'); v.addColorStop(0.07, 'rgba(190,140,70,0)'); v.addColorStop(0.93, 'rgba(190,140,70,0)'); v.addColorStop(1, 'rgba(190,140,70,.34)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
  });
}

/** Half the stepped outline of the crest: [half width, top]. */
const STEPS: P2[] = [[0.70, 0.185], [0.50, 0.245], [0.33, 0.30], [0.215, 0.365], [0.13, 0.42]];
const crestTop = (x: number) => { let y = 0; for (const [w, h] of STEPS) if (Math.abs(x) <= w) y = h; return y; };
function crestPath(inset: number): P2[] {
  const right: P2[] = [];
  STEPS.forEach(([w, h], i) => { right.push([w - inset, (i === 0 ? 0 : STEPS[i - 1][1]) - (i === 0 ? 0 : inset)], [w - inset, h - inset]); });
  return [...right, ...[...right].reverse().map(([x, y]) => [-x, y] as const)];
}

/**
 * The marquee on its two columns, y = 0 at their feet.
 * params: sign (neon), lines[3] and lines2[3] (the two boards), side (short, the swept faces),
 * neon, outline (colours), hold (s the first board stays), hold2, haze (light in the air under it, 0-1), build (s, 0 = arrives whole:
 * the columns shoot up, the box comes down on them, the crest rises out of it).
 */
const cinemaMarquee: PieceBuilder = async (kit, { params: p }): Promise<BuiltPiece> => {
  const build = num(p, 'build', 0, 0, 4);
  const object = new THREE.Group(), bag = new Bag(kit);
  // Only a marquee that builds itself needs its three parts apart.
  const box3 = build > 0 ? new THREE.Group() : object, crest = build > 0 ? new THREE.Group() : object, posts = build > 0 ? new THREE.Group() : object;
  const crestBag = build > 0 ? new Bag(kit) : bag, postBag = build > 0 ? new Bag(kit) : bag;
  if (build > 0) { object.add(posts, box3); box3.add(crest); }
  const gold = gilt(kit), brass = gold;
  const blue = kit.mat('lacquer', str(p, 'enamel', '#12305f')), deep = kit.mat('lacquer', str(p, 'enamelDark', '#0a1c3a'));
  const night = kit.mat('satin', '#08193a'); night.roughness = 0.62; night.clearcoat = 0.12;
  const warm = kit.own(new THREE.MeshPhysicalMaterial({ color: '#d9a75a', metalness: 0.55, roughness: 0.38, emissive: '#ff9d3c', emissiveIntensity: 0 }));

  // The box, from the underside up.
  bag.add(warm, slab(offset(PLAN, -0.02), Y0 + 0.004, Y0 + 0.03));
  bag.add(gold, frame(PLAN, 0.02, -0.018, Y0, Y0 + 0.018));
  bag.add(blue, slab(PLAN, Y0 + 0.016, Y1, 0.006));
  bag.add(gold, slab(offset(PLAN, 0.012), Y1, Y1 + 0.01));
  bag.add(deep, slab(offset(PLAN, -0.02), Y1 + 0.008, Y2 + 0.002));
  bag.add(gold, slab(offset(PLAN, 0.012), Y2, Y2 + 0.01));
  bag.add(blue, slab(PLAN, Y2 + 0.01, YT - 0.018, 0.006));
  bag.add(gold, slab(offset(PLAN, 0.022), YT - 0.018, YT, 0.006));
  bag.add(deep, slab(offset(PLAN, -0.05), YT, YT + 0.014));
  // Fluted corner posts between the boards.
  for (const [x, z] of [[-SHOULDER, ZS], [-FRONT, ZF], [FRONT, ZF], [SHOULDER, ZS]] as const) bag.add(gold, fluted(0.017, Y1, Y2 + 0.004, 8), place(x * 0.996, 0, z - 0.008));

  // The boards.
  const milk = kit.lamp('#ffffff', { map: opal(kit) });
  const sideLen = Math.hypot(SHOULDER - FRONT, ZF - ZS), sideTurn = Math.atan2(ZF - ZS, SHOULDER - FRONT);
  const midY = Y1 + 0.01 + BOARD / 2;
  const sideAt = (s: 1 | -1, out: number) => place(s * ((SHOULDER + FRONT) / 2 + Math.sin(sideTurn) * out), 0, (ZF + ZS) / 2 + Math.cos(sideTurn) * out, 0, s * sideTurn, 0);
  bag.add(milk, new THREE.PlaneGeometry(FRONT * 2, BOARD), place(0, midY, ZF + 0.001));
  for (const s of [1, -1] as const) bag.add(milk, new THREE.PlaneGeometry(sideLen, BOARD), sideAt(s, 0.001).multiply(place(0, midY, 0)));

  // Letters.
  const ink = kit.own(new THREE.MeshBasicMaterial({ color: '#08080b' }));
  const cap = (l: string[], i: number) => (l[i] === undefined ? '' : kit.say(l[i]).toUpperCase());
  const rows = (l: string[]) => [
    { text: cap(l, 0), h: 0.074, y: Y1 + 0.327, w: 1.24 }, { text: cap(l, 1), h: 0.148, y: Y1 + 0.143, w: 1.30 }, { text: cap(l, 2), h: 0.074, y: Y1 + 0.036, w: 1.26 },
  ].map((r) => ({ ...r, at: place(0, 0, ZF + 0.009) }));
  const side = kit.say(str(p, 'side')).toUpperCase();
  const [one, two, ends] = await Promise.all([
    page(kit, ink, rows(strs(p, 'lines', [], 3))), page(kit, ink, rows(strs(p, 'lines2', [], 3))),
    page(kit, ink, side === '' ? [] : ([-1, 1] as const).map((s) => ({ text: side, h: 0.18, y: Y1 + 0.125, w: sideLen * 0.6, at: sideAt(s, 0.009) }))),
  ]);
  box3.add(one.mesh, two.mesh, ends.mesh);
  const hasTwo = strs(p, 'lines2', [], 3).some((s) => kit.say(s) !== '');

  // The crest: organ-pipe ribs behind, an enamel ziggurat, neon on it.
  const crestZ = ZF - 0.035;
  for (let i = -33; i <= 33; i++) {
    const x = i * 0.0252, h = Math.max(crestTop(x) + 0.03, 0.135 - Math.max(0, Math.abs(x) - 0.70) * 0.45);
    crestBag.add(gold, new THREE.CylinderGeometry(0.0115, 0.0115, h, 9), place(x, YT + h / 2, crestZ - 0.05));
    crestBag.add(gold, new THREE.SphereGeometry(0.0115, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), place(x, YT + h, crestZ - 0.05));
  }
  const zig = (inset: number) => new THREE.Shape(crestPath(inset).map(([x, y]) => new THREE.Vector2(x, y)));
  crestBag.add(gold, plate(zig(-0.008), 0, 0.03), place(0, YT, crestZ - 0.012));
  crestBag.add(night, plate(zig(0.004), 0, 0.03, 0.006), place(0, YT, crestZ));

  const said = kit.say(str(p, 'sign')).toUpperCase(), the = /^THE\s+(?=.{9,})/.test(said);
  const main = neonLine(the ? said.replace(/^THE\s+/, '') : said, 0.108, 1.24), over = neonLine(the ? 'THE' : '', 0.04, 0.3);
  const lift = (s: P2[][], y: number) => s.map((l) => l.map(([a, b]) => [a, b + y] as const));
  const words = [{ lines: lift(main.strokes, 0.034 + (0.108 - main.height) / 2), k: 1 }, { lines: lift(over.strokes, 0.166), k: 0.35 }];
  const outline = crestPath(0.02);
  // Five stars of the Cross, over the words.
  const cross: [number, number, number][] = [[0.008, 0.382, 0.026], [-0.004, 0.240, 0.029], [-0.092, 0.306, 0.026], [0.086, 0.330, 0.025], [0.048, 0.277, 0.016]];
  const links: P2[][] = [[[0.008, 0.382], [-0.004, 0.240]], [[-0.092, 0.306], [0.086, 0.330]]];
  const box = { x: -0.86, y: -0.12, w: 1.72, h: 0.68 };
  const wire = (list: readonly (readonly P2[])[], z: number, r: number, bend?: number) => list.map((l) => tube(l.map(([x, y]) => new THREE.Vector3(x, y, z)), r, bend));
  const sign = [{ tint: str(p, 'neon', 'accent2'), runs: words, r: 0.0052, z: 0.014 }, { tint: str(p, 'outline', '#ff8f2e'), runs: [{ lines: [outline], k: 0.7 }], r: 0.0042, z: 0.010 }].map((s) => {
    const glass = kit.lamp('#ffffff'), air = neonAir(kit, s.runs, box, s.tint, s.r);
    for (const run of s.runs) wire(run.lines, crestZ + s.z, run.k < 0.5 ? s.r * 0.62 : s.r, s.r > 0.005 ? 0.006 : 0.016).forEach((g) => crestBag.add(glass, g, place(0, YT, 0)));
    air.position.y += YT; air.position.z = crestZ + s.z - 0.001; // behind the glass, or it tints the white-hot core
    crest.add(air);
    return { glass, air, tint: new THREE.Color(kit.color(s.tint)) };
  });
  const starGlass = kit.lamp('#fff3d0');
  for (const [x, y, r] of cross) {
    crestBag.add(brass, plate(new THREE.Shape(starShape(7, r * 1.35, r * 0.68)), 0, 0.012, 0.002), place(x, YT + y, crestZ + 0.012));
    crestBag.add(starGlass, plate(new THREE.Shape(starShape(7, r, r * 0.46)), 0, 0.008, 0.002), place(x, YT + y, crestZ + 0.018));
  }
  wire(links, crestZ + 0.006, 0.0016).forEach((g) => crestBag.add(starGlass, g, place(0, YT, 0)));
  const starAir = new Bulbs(kit, cross.map(([x, y]) => new THREE.Vector3(x, YT + y, crestZ + 0.014)), { r: 0.004, tint: '#ffe6a8', halo: 0.13, power: 0.6 });
  crest.add(starAir.group);

  // Bulbs: round the bands, up the corners, across the underside.
  type B = { v: THREE.Vector3; k: number; kind: 0 | 1 };
  const bulbs: B[] = [], rim = offset(PLAN, 0.008);
  for (const y of [Y0 + 0.018 + BAND / 2, YT - 0.018 - BAND / 2]) along(rim, 0.058).forEach((q) => bulbs.push({ v: new THREE.Vector3(q.x, y, q.z), k: q.d / 0.058, kind: 0 }));
  [0.075, 0.165, 0.25].forEach((d, r) => along(offset(PLAN, -d), 0.098, true).forEach((q) => bulbs.push({ v: new THREE.Vector3(q.x, Y0 - 0.004, q.z), k: q.d / 0.098 + r * 1.5, kind: 1 })));
  const lamps = new Bulbs(kit, bulbs.map((b) => b.v), { r: 0.013, tint: BULB, halo: 0.16, power: 0.62 });
  box3.add(lamps.group);
  // Each sits in a little brass cup.
  const cups = new THREE.InstancedMesh(kit.own(new THREE.TorusGeometry(0.0142, 0.0034, 5, 14)), brass, bulbs.length);
  bulbs.forEach((b, i) => {
    const turn = Math.abs(b.v.x) > FRONT + 0.01 && b.v.z > ZS + 0.005 ? Math.sign(b.v.x) * sideTurn : b.v.z <= ZS + 0.005 ? Math.sign(b.v.x) * Math.PI / 2 : 0;
    cups.setMatrixAt(i, b.kind === 1 ? place(b.v.x, Y0 + 0.003, b.v.z, Math.PI / 2) : place(b.v.x, b.v.y, b.v.z, 0, turn));
  });
  cups.frustumCulled = false;
  box3.add(cups);

  // Two slim columns.
  for (const s of [-1, 1]) {
    const at = place(s * 0.74, 0, ZB + 0.07), c = (m: THREE.Material, g: THREE.BufferGeometry) => postBag.add(m, g, at);
    c(gold, new THREE.CylinderGeometry(0.075, 0.085, 0.03, 32).translate(0, 0.015, 0));
    c(blue, new THREE.CylinderGeometry(0.056, 0.066, 0.06, 32).translate(0, 0.06, 0));
    c(gold, new THREE.TorusGeometry(0.054, 0.008, 8, 32).rotateX(Math.PI / 2).translate(0, 0.094, 0));
    c(blue, fluted(0.045, 0.09, 1.46)); c(gold, fluted(0.047, 1.46, Y0 - 0.1));
    for (const y of [0.62, 1.46, 1.50, Y0 - 0.1]) c(gold, new THREE.TorusGeometry(0.046, 0.007, 8, 32).rotateX(Math.PI / 2).translate(0, y, 0));
    for (let i = 0; i < 3; i++) c(gold, new THREE.CylinderGeometry(0.066 + i * 0.016, 0.056 + i * 0.016, 0.03, 32).translate(0, Y0 - 0.082 + i * 0.03, 0));
  }
  bag.into(box3);
  if (build > 0) { crestBag.into(crest); postBag.into(posts); }
  object.add(shadows(kit, [[-0.74, ZB + 0.07, 0.5, 0.36], [0.74, ZB + 0.07, 0.5, 0.36]]));

  // The light it throws down.
  const air = num(p, 'haze', 0.5, 0, 1);
  const haze = kit.glow('#ffb45e', 2.3, 2.0, 0); haze.position.set(0, Y0 - 0.02, 0); object.add(haze);
  const pool = kit.glow('#ffb45e', 2.3, 2.1, 0); pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.03, 0.42); object.add(pool);
  const lamp = new THREE.PointLight('#ffc27a', 0, 4.5, 1.6); lamp.position.set(0, Y0 - 0.22, 0.3); object.add(lamp);

  const hold = num(p, 'hold', 7.2, 3, 60), hold2 = num(p, 'hold2', 4, 2, 60), first = 2.25, off = new THREE.Color('#2b3038'), white = new THREE.Color('#ffffff');
  let last = Infinity, base = 0;
  return {
    object, height: YT + 0.47,
    tick(t, clock) {
      // Standing already (t starts huge): begin as if the letters had just gone up.
      if (t < last - 0.5 || last === Infinity) base = t > 100 ? t - 5 : 0;
      last = t;
      const s = t - base - build * 0.6; // the lights follow the crest
      if (build > 0) {
        const own = t - base;
        posts.position.y = -2.1 * (1 - overshoot(ramp(own, build * 0.55), 0.8));
        const fall = ramp(own - build * 0.3, build * 0.75);
        box3.visible = fall > 0; box3.position.y = 1.7 * (1 - bounceOut(fall));
        const up = ramp(own - build * 1.05, build * 0.5);
        crest.visible = up > 0; crest.position.y = -0.47 * (1 - overshoot(up, 1.1));
      }
      sign.forEach((n, i) => {
        const on = stutter(s - 1.15 - i * 0.22, i) * (0.96 + 0.04 * Math.sin(clock * 31 + i));
        n.glass.color.copy(n.tint).lerp(white, (i === 0 ? 0.66 : 0.36) * on).multiplyScalar(0.22 + 0.78 * on);
        n.air.material.uniforms.uPower.value = on * 0.95;
      });
      const stars = easeInOut(ramp(s - 1.7, 0.7));
      starGlass.color.set('#fff3d0').multiplyScalar(0.25 + 0.75 * stars);
      starAir.set((i) => stars * (0.55 + 0.45 * Math.sin(clock * 1.7 + i * 1.9) ** 2));
      // The bulbs come on in a run from the middle, then chase for ever.
      const run = (s - 1.75) * 34;
      lamps.set((i) => {
        const b = bulbs[i], start = b.kind === 0 ? Math.abs(b.v.x) / 0.058 : 14 + Math.abs(b.v.z - ZF) / 0.03;
        const chase = 0.5 + 0.5 * Math.cos(((b.k - clock * 3.4) * Math.PI * 2) / 3);
        return Math.min(1, Math.max(0, (run - start) / 3)) * (0.45 + 0.55 * chase * chase * (3 - 2 * chase));
      });
      const down = easeInOut(ramp(s - 2.0, 0.8));
      warm.emissiveIntensity = 0.42 * down;
      haze.material.uniforms.uPower.value = air * down; pool.material.uniforms.uPower.value = 0.3 * down; lamp.intensity = 2.4 * down;
      milk.color.copy(off).lerp(white, stutter(s - 1.55, 1));
      // Boards: up letter by letter, then they take turns.
      ends.at(s - first, -1, true);
      const turn = hold + hold2, cyc = s < hold || !hasTwo ? -1 : (s - hold) % turn;
      if (cyc < 0) { one.at(s - first, -1, true); two.at(-1, -1, false); }
      else if (cyc < hold2) { one.at(9, cyc, s - hold < 1); two.at(cyc - 0.22, -1, false); }
      else { two.at(9, cyc - hold2, false); one.at(cyc - hold2 - 0.22, -1, false); }
    },
  };
};

/** A band that follows the plan, `out` proud of it and open in the middle. */
function frame(plan: readonly P2[], out: number, hole: number, y0: number, y1: number): THREE.BufferGeometry {
  const s = new THREE.Shape(offset(plan, out).map(([x, z]) => new THREE.Vector2(x, -z)));
  s.holes.push(new THREE.Path(offset(plan, hole).map(([x, z]) => new THREE.Vector2(x, -z)).reverse()));
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0 - 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelOffset: -0.004, bevelSegments: 2 });
  return g.rotateX(-Math.PI / 2).translate(0, y0 + 0.004, 0);
}

const box2 = (w: number, h: number, y: number) => [new THREE.Vector2(-w / 2, y), new THREE.Vector2(w / 2, y), new THREE.Vector2(w / 2, y + h), new THREE.Vector2(-w / 2, y + h)];

/**
 * A lit case with a one-sheet behind glass, on two fluted legs.
 * params: src (2:3 picture), title (the lit panel on top), width of the sheet (m).
 */
const posterCase: PieceBuilder = async (kit, { params: p }): Promise<BuiltPiece> => {
  const url = resolveSceneImageUrl(kit.say(str(p, 'src')));
  if (!url) throw new Error('posterCase without a src');
  const { texture, aspect } = await kit.image(url);
  await kit.fonts(['limelight']);
  const w = num(p, 'width', 0.46, 0.2, 1), h = w / aspect, W = w + 0.075, base = 0.50, H = h + 0.075, top = base + H;
  const object = new THREE.Group(), bag = new Bag(kit);
  const brass = gilt(kit), blue = kit.mat('lacquer', str(p, 'enamel', '#12305f'));
  // Frame: two brass steps round a deep recess.
  const ring = (o: number, i: number, z: number, d: number, m: THREE.Material) => {
    const s = new THREE.Shape(box2(w + o * 2, h + o * 2, base + (H - h) / 2 - o));
    s.holes.push(new THREE.Path(box2(w + i * 2, h + i * 2, base + (H - h) / 2 - i).reverse()));
    bag.add(m, plate(s, z, d, 0.004));
  };
  bag.add(blue, plate(new THREE.Shape(box2(W + 0.012, H + 0.012, base - 0.006)), 0.0, 0.05, 0.006));
  ring(0.038, 0.022, 0.034, 0.05, brass); ring(0.026, 0.009, 0.016, 0.03, blue); ring(0.010, 0, 0.024, 0.03, brass);
  // Crown: a stepped head with the lit title.
  const steps: P2[] = [[W / 2 + 0.012, 0.022], [W / 2 - 0.022, 0.118], [W / 2 - 0.085, 0.140], [0.075, 0.162], [0.035, 0.186]];
  const pts: THREE.Vector2[] = [];
  steps.forEach(([x, y], i) => pts.push(new THREE.Vector2(x, i === 0 ? 0 : steps[i - 1][1]), new THREE.Vector2(x, y)));
  const crown = [...pts, ...[...pts].reverse().map((v) => new THREE.Vector2(-v.x, v.y))].map((v) => v.add(new THREE.Vector2(0, top)));
  bag.add(brass, plate(new THREE.Shape(crown), 0.02, 0.05, 0.005));
  bag.add(brass, plate(new THREE.Shape(starShape(7, 0.03, 0.014)), 0, 0.014, 0.003), place(0, top + 0.150, 0.032));
  const tw = W - 0.07, th = 0.074;
  const title = kit.lamp('#ffffff', { map: kit.paint(640, (640 * th) / tw, (g, A, B) => {
    const b = g.createLinearGradient(0, 0, 0, B); b.addColorStop(0, '#ffe9bd'); b.addColorStop(0.5, '#fffaf0'); b.addColorStop(1, '#ffdf9f');
    g.fillStyle = b; g.fillRect(0, 0, A, B);
    const s = kit.say(str(p, 'title')).toUpperCase();
    let px = B * 0.74; g.font = `400 ${px}px "Cover Limelight", Georgia, serif`;
    px *= Math.min(1, (A * 0.9) / Math.max(1, g.measureText(s).width)); g.font = `400 ${px}px "Cover Limelight", Georgia, serif`;
    g.fillStyle = '#9a1420'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, A / 2, B * 0.54);
  }) });
  bag.add(title, new THREE.PlaneGeometry(tw, th), place(0, top + 0.068, 0.0215));
  // Legs, a rail between them, feet.
  for (const s of [-1, 1]) {
    bag.add(blue, fluted(0.021, 0.03, base, 10), place(s * (W / 2 - 0.035), 0, -0.024));
    for (const y of [0.13, base - 0.014]) bag.add(brass, new THREE.TorusGeometry(0.022, 0.006, 7, 24).rotateX(Math.PI / 2), place(s * (W / 2 - 0.035), y, -0.024));
    bag.add(brass, new THREE.CylinderGeometry(0.042, 0.055, 0.03, 28), place(s * (W / 2 - 0.035), 0.015, -0.024));
  }
  bag.add(brass, new THREE.CylinderGeometry(0.009, 0.009, W - 0.07, 10).rotateZ(Math.PI / 2), place(0, 0.13, -0.024));
  const sheet = kit.lamp('#ffffff', { map: texture });
  bag.add(sheet, new THREE.PlaneGeometry(w, h), place(0, base + H / 2, 0.003));
  bag.into(object);
  const glass = new THREE.Mesh(kit.own(new THREE.PlaneGeometry(w, h)), kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true, uniforms: { uSweep: { value: 9 } },
    vertexShader: `varying vec2 vUv; varying float vSide; ${CLIP_VERT_PARS}\nvoid main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); vec3 n = normalize(normalMatrix * vec3(1., 0., 0.)); vSide = dot(normalize(mv.xyz), n); gl_Position = projectionMatrix * mv; ${CLIP_VERT}\n}`,
    // Two streaks of room light that slide as the phone moves, and one bright pass when the case is lit.
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform float uSweep; varying vec2 vUv; varying float vSide;
      void main(){
        #include <clipping_planes_fragment>
        float s = vUv.x + vUv.y * .55 + vSide * 1.6;
        float a = smoothstep(.62, .66, s) * (1. - smoothstep(.80, .84, s)) * .11 + smoothstep(.88, .90, s) * (1. - smoothstep(.93, .95, s)) * .09;
        float w = exp(-pow((vUv.x + vUv.y * .55 - uSweep) * 9., 2.)) * .55;
        float g = a * (.35 + .65 * vUv.y) + w; gl_FragColor = vec4(vec3(1., .98, .93) * g, g);
      }`,
  })));
  glass.position.set(0, base + H / 2, 0.012); glass.renderOrder = 6; object.add(glass);
  // Pearl lights round the frame.
  const f = 0.030, ww = w / 2 + f, y0 = base + (H - h) / 2 - f, y1 = y0 + h + f * 2;
  const at = along([[-ww, y0], [ww, y0], [ww, y1], [-ww, y1]], 0.05, true);
  const pearls = new Bulbs(kit, at.map((q) => new THREE.Vector3(q.x, q.z, 0.037)), { r: 0.0068, tint: BULB, halo: 0.06, power: 0.8 });
  const sh = shadow(kit, W * 1.5, 0.42); object.add(pearls.group, sh);
  const aura = kit.glow('#ffb765', W * 2.1, H * 1.7, 0); aura.position.set(0, base + H / 2, -0.06); aura.renderOrder = 0; object.add(aura);
  return {
    object, height: top + 0.19,
    tick(t, clock) {
      const on = stutter(t - 0.85, 2);
      sheet.color.setScalar(0.14 + 0.86 * on); title.color.setScalar(0.2 + 0.8 * on);
      aura.material.uniforms.uPower.value = 0.3 * easeOut(ramp(t - 1.2, 0.8));
      glass.material.uniforms.uSweep.value = t < 60 ? (t - 1.35) * 1.5 : ((clock % 9) - 1) * 1.1;
      pearls.set((i) => Math.min(1, Math.max(0, (t - 1.0) * 60 - i)) * (0.45 + 0.55 * (0.5 + 0.5 * Math.cos((i - clock * 4) * 1.5708))));
    },
  };
};

export const marqueePieces: Record<string, PieceBuilder> = { cinemaMarquee, posterCase, carpet, ropes, floorStar, flashes, foil };
