/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The book launch: a giant hardback that opens by itself, quotes that fly out
 * of it on black cards, a pile of copies, a lit magazine masthead, gold sparks.
 * The book's shapes and print are in bookArt.ts.
 */
import * as THREE from 'three';
import { easeInOut, easeOut, flag, num, overshoot, ramp, str, strs } from '../../arSet';
import type { PieceBuilder } from '../build';
import { CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND, type SetKit } from '../kit';
import { floorText, shadow } from './basics';
import { burst } from './light';
import { blockGeometry, boardGeometry, BOOK, bookArt, pageAtlas, stageTop, PINK, spineGeometry, type BookWords } from './bookArt';

type Params = Record<string, unknown>;

/** Gold that stays gold where the room gives it nothing to mirror. */
export function gilt(kit: SetKit): THREE.MeshPhysicalMaterial {
  const m = kit.mat('gold');
  m.emissive.set('#b8741a'); m.emissiveIntensity = 0.5; m.roughness = 0.28;
  return m;
}

/** The book's words, from the set's own text so another author can use the set. */
function bookWords(kit: SetKit, p: Params): BookWords {
  const said = (key: string, dflt: string) => kit.say(str(p, key, dflt));
  const split = (s: string) => s.split('/').map((x) => x.trim()).filter((x) => x !== '');
  return { title: split(said('title', '{bookTitle}')), hot: said('hot', '{bookHot}'), blurb: split(said('blurb', '{bookBlurb}')), author: said('author', '{author}') };
}

/* ── Letters that move one by one, drawn as one ─────────────────────── */

const GLYPHS = 40;
/**
 * Lettering joined by material, each letter still posed on its own in the
 * vertex shader: two quotes and a masthead cost 9 draws this way, not 90.
 */
export class GlyphRun {
  readonly group = new THREE.Group();
  /** Per letter: lift (y), forward (z), scale, turn about its own upright. */
  readonly pose = Array.from({ length: GLYPHS }, () => new THREE.Vector4(0, 0, 1, 0));
  /** Per letter: how lit (0-1), how far toward hot pink (0-1). Lamps only. */
  readonly lit = Array.from({ length: GLYPHS }, () => new THREE.Vector2(1, 0));
  readonly count: number;
  constructor(kit: SetKit, glyphs: readonly { geo: THREE.BufferGeometry; home: THREE.Vector3; mats: readonly THREE.Material[] }[]) {
    this.count = Math.min(GLYPHS, glyphs.length);
    const by = new Map<THREE.Material, { p: number[]; n: number[]; h: number[]; i: number[] }>();
    glyphs.forEach(({ geo, home, mats }, k) => {
      const P = geo.getAttribute('position'), N = geo.getAttribute('normal');
      for (const part of geo.groups) {
        const mat = mats[part.materialIndex ?? 0];
        let b = by.get(mat);
        if (!b) { b = { p: [], n: [], h: [], i: [] }; by.set(mat, b); }
        for (let v = part.start; v < part.start + part.count; v++) {
          b.p.push(P.getX(v) + home.x, P.getY(v) + home.y, P.getZ(v) + home.z);
          b.n.push(N.getX(v), N.getY(v), N.getZ(v));
          b.h.push(home.x, home.y, home.z); b.i.push(Math.min(k, GLYPHS - 1));
        }
      }
    });
    for (const [mat, b] of by) {
      const g = kit.own(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute('aHome', new THREE.Float32BufferAttribute(b.h, 3));
      g.setAttribute('aGlyph', new THREE.Float32BufferAttribute(b.i, 1));
      const own = kit.own(mat.clone()), basic = own instanceof THREE.MeshBasicMaterial;
      own.userData.lamp = mat.userData.lamp;
      own.onBeforeCompile = (sh) => {
        sh.uniforms.uPose = { value: this.pose }; sh.uniforms.uLit = { value: this.lit };
        sh.vertexShader = `attribute vec3 aHome; attribute float aGlyph; uniform vec4 uPose[${GLYPHS}]; uniform vec2 uLit[${GLYPHS}]; varying vec2 vLit;
          vec3 spin(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x); }\n${sh.vertexShader}`
          .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = spin(objectNormal, uPose[int(aGlyph + .5)].w);')
          .replace('#include <begin_vertex>', `vec4 glyph = uPose[int(aGlyph + .5)]; vLit = uLit[int(aGlyph + .5)];
            vec3 transformed = aHome + vec3(0., glyph.xy) + spin(position - aHome, glyph.w) * glyph.z;`);
        if (basic) sh.fragmentShader = `varying vec2 vLit;\n${sh.fragmentShader}`
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .35, .65), vLit.y) * vLit.x;');
      };
      own.customProgramCacheKey = () => `glyphs-${basic}`;
      const mesh = new THREE.Mesh(g, own);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }
}

/* ── The book ───────────────────────────────────────────────────────── */

const LEAVES = 6, STEPS = 14;
/** One opening: the cover swings, the leaves turn one by one, all of it shuts again. */
const OPEN_FOR = 7;
const openAt = (t: number) => easeInOut(ramp(t, 1.3)) * (1 - easeInOut(ramp(t - 5.3, 1.5)));

const FAN_FRAG = `#include <clipping_planes_pars_fragment>
  uniform vec3 uC; uniform float uOn; varying vec2 vP;
  void main(){
    #include <clipping_planes_fragment>
    float g = pow(1. - vP.x, 1.7) * smoothstep(0., .16, vP.y) * smoothstep(1., .84, vP.y) * uOn;
    vec3 c = min(mix(uC, vec3(1.), .5 * pow(1. - vP.x, 5.)) * g, vec3(1.));
    gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
  }`;

/**
 * A hardback standing upright. params: height (m), title ("line / line"), hot
 * (the pink line), blurb, author, quotes[] (on the turning pages), every
 * (s between openings), first (s until it opens the first time), swing (deg),
 * build (s: its parts fly in and lock together; 0 = it arrives whole).
 */
const book: PieceBuilder = async (kit, { params: p }) => {
  const H = num(p, 'height', 1.4, 0.2, 2.5), every = num(p, 'every', 15, OPEN_FOR + 1, 120), first = num(p, 'first', 1, 0, 10);
  const build = num(p, 'build', 0, 0, 5);
  const swing = THREE.MathUtils.degToRad(num(p, 'swing', 66, 10, 120)), yaw = THREE.MathUtils.degToRad(num(p, 'yaw', 24, 0, 60));
  const art = await bookArt(kit, bookWords(kit, p));
  await kit.fonts(['playfair']);
  const object = new THREE.Group(), turn = new THREE.Group(), one = new THREE.Group();
  one.scale.setScalar(H);
  turn.add(one); object.add(turn);

  const Z = BOOK.t / 2, board = kit.own(boardGeometry()), pageZ = Z - BOOK.board;
  const back = new THREE.Mesh(board, art.cloth);
  back.position.set(BOOK.hingeX + 0.015, 0, -Z);
  const spine = new THREE.Mesh(kit.own(spineGeometry()), art.spine);
  const block = new THREE.Mesh(kit.own(blockGeometry()), art.pages);
  one.add(back, spine, block);

  // The front board turns about the groove; its inside wears the endpaper.
  const lid = new THREE.Group();
  lid.position.set(BOOK.hingeX, 0, pageZ);
  const front = new THREE.Mesh(board, art.cover);
  front.position.x = 0.015;
  const pw = BOOK.w / 2 - BOOK.over - BOOK.hingeX, ph = 1 - BOOK.over * 2;
  const sheet = kit.own(new THREE.PlaneGeometry(pw, ph).translate(pw / 2, 0.5, 0));
  const lining = new THREE.Mesh(sheet, art.endpaper);
  lining.rotation.y = 0; lining.position.z = -0.0012;
  lid.add(front, lining);
  one.add(lid);

  // Loose leaves, front and back printed from one picture: one mesh, bent on the CPU while they move.
  const atlas = pageAtlas(kit, strs(p, 'quotes', [], 3).map((s) => kit.say(s)));
  const leafMat = kit.own(new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.8, emissive: '#ffffff', emissiveMap: atlas, emissiveIntensity: 0.4 }));
  const row = STEPS + 1, per = row * 2, faces = LEAVES * 2;
  const pos = new THREE.BufferAttribute(new Float32Array(faces * per * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const nor = new THREE.BufferAttribute(new Float32Array(faces * per * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new Float32Array(faces * per * 2), idx: number[] = [];
  for (let f = 0; f < faces; f++) {
    const verso = f % 2 === 1, cell = verso ? 3 : Math.floor(f / 2) % 3, u0 = (cell % 2) / 2, v0 = cell < 2 ? 0.5 : 0;
    for (let i = 0; i < row; i++) for (let k = 0; k < 2; k++) {
      const at = f * per + i * 2 + k, s = i / STEPS;
      uv.set([u0 + (verso ? 1 - s : s) * 0.5, v0 + k * 0.5], at * 2);
      if (i < STEPS && k === 0) idx.push(...(verso ? [at, at + 1, at + 2, at + 1, at + 3, at + 2] : [at, at + 2, at + 1, at + 1, at + 2, at + 3]));
    }
  }
  const leafGeo = kit.own(new THREE.BufferGeometry());
  leafGeo.setAttribute('position', pos); leafGeo.setAttribute('normal', nor);
  leafGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); leafGeo.setIndex(idx);
  const leaves = new THREE.Mesh(leafGeo, leafMat);
  leaves.frustumCulled = false;
  leaves.position.set(BOOK.hingeX, 0, pageZ);
  one.add(leaves);
  /** Leaf i lies at `angle`, its free edge trailing by `curl`. */
  const bend = (i: number, angle: number, curl: number) => {
    let x = 0, z = 0.0008 * (LEAVES - i);
    const ds = pw / STEPS;
    for (let s = 0; s < row; s++) {
      const a = angle - curl * (s / STEPS) ** 1.4, nx = -Math.sin(a), nz = Math.cos(a);
      for (let side = 0; side < 2; side++) for (let k = 0; k < 2; k++) {
        const at = (i * 2 + side) * per + s * 2 + k, d = side === 0 ? 0.0004 : -0.0004, sg = side === 0 ? 1 : -1;
        pos.setXYZ(at, x + nx * d, BOOK.over + k * ph, z + nz * d);
        nor.setXYZ(at, nx * sg, 0, nz * sg);
      }
      x += Math.cos(a) * ds; z += Math.sin(a) * ds;
    }
  };

  // Light held between the pages: three sheets of it, spreading as the cover opens.
  const fanMat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true, side: THREE.DoubleSide,
    uniforms: { uC: { value: new THREE.Color(PINK) }, uOn: { value: 0 } },
    vertexShader: `varying vec2 vP; ${CLIP_VERT_PARS}\nvoid main(){ vP = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; ${CLIP_VERT}\n}`,
    fragmentShader: FAN_FRAG,
  }));
  const fanGeo = kit.own(new THREE.PlaneGeometry(pw * 1.25, 1.1).translate(pw * 0.625, 0.5, 0));
  const fans = [0.3, 0.55, 0.8].map((k) => {
    const m = new THREE.Mesh(fanGeo, fanMat);
    m.position.set(BOOK.hingeX, 0, pageZ); m.renderOrder = 6; m.userData.k = k;
    one.add(m);
    return m;
  });
  const halo = kit.glow(PINK, H * 1.75, H * 1.75, 0.5);
  halo.position.set(0, H * 0.52, -H * 0.16); halo.renderOrder = 0;
  object.add(halo);

  // Satin ribbon, out over the front edge and down.
  const ribbon = ribbonGeometry();
  const tail = new THREE.Mesh(kit.own(ribbon), kit.own(new THREE.MeshPhysicalMaterial({ color: PINK, roughness: 0.35, sheen: 1, sheenColor: '#ffc2e0', side: THREE.DoubleSide, emissive: PINK, emissiveIntensity: 0.18, forceSinglePass: true })));
  tail.position.set(BOOK.w / 2 - BOOK.over - 0.014, 0.3, 0.012);
  one.add(tail);
  const dark = shadow(kit, H * 1.05, H * 0.5, 0.65);
  object.add(dark);

  // On their way in, the back board and the pages show their own endpapers.
  const papers = build > 0 ? [new THREE.Mesh(sheet, art.endpaper), new THREE.Mesh(sheet, art.endpaper)] : [];
  if (papers.length > 0) {
    papers[0].position.z = BOOK.board + 0.001; back.add(papers[0]);
    papers[1].position.set(BOOK.hingeX, 0, pageZ + 0.0006); block.add(papers[1]);
  }
  // Its parts, each with where it comes from (book heights), its turn on the way, and when it locks (0-1 of `build`).
  const parts = [
    { o: back, from: [0, 1.5, -0.25], turn: [0.5, 0, 0.12], a: 0, b: 0.4 },
    { o: block, from: [0.95, 0.3, 0.1], turn: [0, 0.9, -0.25], a: 0.2, b: 0.62 },
    { o: spine, from: [-0.95, 0.15, 0.1], turn: [0, -1.6, 0.2], a: 0.4, b: 0.78 },
    { o: lid, from: [0.25, 0.55, 1.1], turn: [-0.5, -1.7, 0.2], a: 0.55, b: 1 },
  ].map((x) => ({ ...x, home: x.o.position.clone() }));
  /** Nothing is left of this once it stands: every part ends exactly where it was built. */
  const assemble = (t: number) => {
    const u = t / build, done = u >= 1;
    for (const x of parts) {
      const v = done ? 1 : ramp(u - x.a, x.b - x.a), far = 1 - v * v * (2 - v), k = (i: number) => (done ? 0 : far * x.from[i]);
      x.o.visible = done || u >= x.a;
      x.o.position.set(x.home.x + k(0), x.home.y + k(1), x.home.z + k(2));
      x.o.rotation.set(far * x.turn[0], far * x.turn[1], far * x.turn[2]);
    }
    tail.visible = done;
    for (const m of papers) m.visible = !done;
    dark.scale.setScalar(Math.max(0.001, ramp(u, 0.4)));
    // Each lock knocks the book a little; the cover shutting knocks it most.
    let knock = 0;
    for (const x of parts) { const s = t - x.b * build; if (s > 0 && s < 1.2) knock += Math.sin(s * 24) * Math.exp(-s * 7) * (x.o === lid ? 0.03 : 0.012); }
    one.rotation.z = knock;
    one.position.y = Math.abs(knock) * 0.25 * H;
  };

  return {
    object, height: H,
    tick(t, clock) {
      // Standing there (t huge) it goes by the clock, a few seconds into a rest.
      if (build > 0) assemble(t);
      const life = (t < 1000 ? t : clock + first + OPEN_FOR + 1) - first;
      const w0 = life < 0 ? OPEN_FOR : life % every;
      const open = openAt(w0), a = open * swing;
      const moving = open > 0.001;
      if (build === 0 || t >= build) lid.rotation.y = -a;
      turn.rotation.y = -yaw * open + Math.sin(clock * 0.5) * 0.035 * (1 - open);
      leaves.visible = moving;
      lining.visible = moving;
      for (const f of fans) { f.visible = moving; f.rotation.y = -a * (f.userData.k as number); }
      fanMat.uniforms.uOn.value = open * (0.95 + 0.05 * Math.sin(clock * 3));
      leafMat.emissiveIntensity = 0.36 + 0.06 * open;
      // Every few seconds light runs over the lacquer.
      art.sweep.value = ((clock * 0.42) % 3.4) - 0.6;
      halo.material.uniforms.uPower.value = 0.42 + 0.06 * Math.sin(clock * 1.7) + 0.4 * open;
      if (build > 0) halo.material.uniforms.uPower.value *= easeInOut(ramp(t - build * 0.8, 0.5));
      if (moving) {
        for (let i = 0; i < LEAVES; i++) {
          const u = ramp(w0 - 1 - i * 0.5, 1.15), e = i === LEAVES - 1 ? 0 : easeInOut(u); // the last leaf stays, so there is always print to look at
          const rest = 0.02 + 0.012 * (LEAVES - i), over = Math.max(0, a - 0.05 - i * 0.045);
          const flutter = Math.sin(clock * 2.3 + i) * 0.04 * open;
          bend(i, Math.min(rest + (over - rest) * e, Math.max(0, a - 0.02)), e > 0 ? Math.sin(u * Math.PI) * 0.95 * open + flutter * e : 0);
        }
        pos.needsUpdate = true; nor.needsUpdate = true;
      }
    },
  };
};

/** A strip that leaves the pages level, falls, and ends in a swallow tail. */
function ribbonGeometry(): THREE.BufferGeometry {
  const N = 20, w = 0.02, v: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N, x = 0.055 * (1 - Math.exp(-s * 5)) + 0.012 * Math.sin(s * 7), y = -0.2 * s ** 1.5, tw = s * 0.9;
    for (const k of [-1, 0, 1]) v.push(x + Math.sin(tw) * k * w * 0.4, y - (i === N && k !== 0 ? 0.018 : 0), k * w * Math.cos(tw * 0.8));
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* ── A pile of copies ───────────────────────────────────────────────── */

/** Copies lying flat, spines to the phone. params: count (1-6), length (m), and the book's own words. */
const bookPile: PieceBuilder = async (kit, { params: p }) => {
  const n = Math.round(num(p, 'count', 4, 1, 6)), L = num(p, 'length', 0.46, 0.1, 1);
  const art = await bookArt(kit, bookWords(kit, p));
  const object = new THREE.Group(), geo = { board: kit.own(boardGeometry()), spine: kit.own(spineGeometry()), block: kit.own(blockGeometry()) };
  const boards = new THREE.InstancedMesh(geo.board, art.cloth, n * 2 - 1), spines = new THREE.InstancedMesh(geo.spine, art.spine, n), blocks = new THREE.InstancedMesh(geo.block, art.pages, n);
  // Seen at a glancing angle a gloss cover only mirrors the wall behind it: these are matte.
  const flat = kit.own((art.cover[0] as THREE.MeshPhysicalMaterial).clone());
  flat.clearcoat = 0; flat.specularIntensity = 0.12; flat.emissiveIntensity = 0.9;
  const top = new THREE.Mesh(geo.board, [flat, art.cloth]);
  const lie = new THREE.Matrix4(), local = new THREE.Matrix4(), m = new THREE.Matrix4();
  const turns = [0.06, -0.16, 0.12, -0.05, 0.2, -0.1];
  let b = 0;
  const T = BOOK.t * L;
  for (let i = 0; i < n; i++) {
    // Upright -> lying: the front cover looks up, the spine at the phone, its title left to right.
    lie.makeRotationY(turns[i])
      .premultiply(m.makeTranslation(turns[i] * 0.12, T * (i + 0.5) + 0.002 * i, 0))
      .multiply(m.makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)))
      .multiply(m.makeScale(L, L, L))
      .multiply(m.makeTranslation(0, -0.5, 0));
    spines.setMatrixAt(i, lie); blocks.setMatrixAt(i, lie);
    boards.setMatrixAt(b++, m.multiplyMatrices(lie, local.makeTranslation(BOOK.hingeX + 0.015, 0, -BOOK.t / 2)));
    m.multiplyMatrices(lie, local.makeTranslation(BOOK.hingeX + 0.015, 0, BOOK.t / 2 - BOOK.board));
    if (i < n - 1) boards.setMatrixAt(b++, m);
    else { top.matrixAutoUpdate = false; top.matrix.copy(m); }
  }
  object.add(boards, spines, blocks, top, shadow(kit, L * 1.5, L * 1.2, 0.6));
  return { object, height: T * n + 0.01 };
};

/* ── A quote on a card, thrown out of the book ──────────────────────── */

/**
 * A cover line in big 3D letters standing on a bowed black card with a gold
 * edge: white, its last line in the pink of the book's own title. params:
 * lines[] ("a / b" in one word of the set works too), width (m, the widest
 * line), roll (deg), from [x,y,z] (where it flies from, seen from its spot), fly (s).
 */
const bookQuote: PieceBuilder = async (kit, { params: p }) => {
  const lines = strs(p, 'lines', [], 5).flatMap((s) => kit.say(s).split('/')).map((s) => s.trim()).filter((s) => s !== '').slice(0, 5);
  if (lines.length === 0) throw new Error('bookQuote without lines');
  const width = num(p, 'width', 0.62, 0.1, 3), fly = num(p, 'fly', 1.1, 0.1, 5), roll = THREE.MathUtils.degToRad(num(p, 'roll', 0, -30, 30));
  const from = [0, 1, 2].map((i) => { const v = Array.isArray(p.from) ? p.from[i] : 0; return typeof v === 'number' ? v : 0; });
  const white = kit.lamp('#ffffff'), pink = kit.lamp(PINK), side = gilt(kit);
  // All lines share one size, so the longest decides it.
  const longest = lines.reduce((a, l) => (l.length > a.length ? l : a), '');
  const cap = Math.min(0.2, (await kit.letters(longest, 'playfair', white, side, { height: 0.2, maxWidth: width, bevel: 0 })).height);
  const o = { height: cap, maxWidth: width * 1.06, depth: cap * 0.3, bevel: cap * 0.022, tracking: 0.015 };
  const rows = await Promise.all(lines.map((l, i) => kit.letters(l, 'playfair', i === lines.length - 1 ? pink : white, side, o)));
  const lead = cap * 1.62, high = lead * (lines.length - 1) + cap;
  const lean = new THREE.Matrix4().makeShear(0, 0, 0.2, 0, 0, 0); // leans like the italics of her Frames
  const run = new GlyphRun(kit, rows.flatMap((r, i) => {
    const y = lead * (lines.length - 1 - i);
    return r.glyphs.map((g) => {
      if (!g.geometry.userData.leant) { g.geometry.applyMatrix4(lean); g.geometry.userData.leant = true; }
      return { geo: g.geometry, home: new THREE.Vector3(g.position.x + y * 0.2 - high * 0.1 - cap * 0.1, y, 0), mats: g.material as THREE.Material[] };
    });
  }));
  const widest = Math.max(...rows.map((r) => r.width));
  const cw = widest + cap * 1.25, ch = high + cap * 1.9, bow = cw * 0.075;
  const geo = kit.own(new THREE.PlaneGeometry(cw, ch, 24, 1)), P = geo.getAttribute('position');
  for (let i = 0; i < P.count; i++) P.setZ(i, bow * (2 * P.getX(i) / cw) ** 2 - bow * 0.35);
  geo.computeVertexNormals();
  const face = kit.paint(640, (640 * ch) / cw, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0, '#2a2029'); s.addColorStop(0.42, '#0d0a0e'); s.addColorStop(1, '#1f0d19');
    const r = h * 0.05;
    g.beginPath(); g.roundRect(1, 1, w - 2, h - 2, r); g.fillStyle = s; g.fill();
    g.lineWidth = 8; g.strokeStyle = '#f0c05a'; g.beginPath(); g.roundRect(5, 5, w - 10, h - 10, r * 0.9); g.stroke();
    g.lineWidth = 2; g.strokeStyle = 'rgba(255,46,154,.9)'; g.beginPath(); g.roundRect(19, 19, w - 38, h - 38, r * 0.6); g.stroke();
  });
  const card = new THREE.Mesh(geo, kit.own(new THREE.MeshPhysicalMaterial({ map: face, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.6, transparent: true, alphaTest: 0.4, roughness: 0.45, specularIntensity: 0.5, side: THREE.DoubleSide, forceSinglePass: true })));
  card.position.set(0, high / 2, -cap * 0.3);
  const aura = kit.glow(PINK, cw * 1.6, ch * 1.8, 0.5);
  aura.position.set(0, high / 2, -0.07); aura.renderOrder = 1;
  const object = new THREE.Group(), all = new THREE.Group();
  all.add(aura, card, run.group); object.add(all);
  return {
    object, height: ch,
    tick(t, clock) {
      const u = ramp(t, fly), e = easeOut(u);
      all.position.set(from[0] * (1 - e), from[1] * (1 - e) + Math.sin(u * Math.PI) * 0.22, from[2] * (1 - e));
      all.scale.setScalar(0.12 + 0.88 * e);
      all.rotation.set(0, (1 - e) * -5.2, roll + (1 - e) * 0.7);
      for (let i = 0; i < run.count; i++) {
        const v = ramp(t - fly * 0.7 - i * 0.035, 0.5);
        run.pose[i].set(0, 0.25 * (1 - easeOut(v)) + 0.008 * Math.sin(clock * 1.4 - i * 0.35), v > 0 ? Math.max(0.001, overshoot(v, 1.6)) : 0, 0);
      }
      aura.material.uniforms.uPower.value = ramp(t - fly, 0.6) * (0.42 + 0.07 * Math.sin(clock * 1.6 + from[0] * 9));
    },
  };
};

/* ── The masthead ───────────────────────────────────────────────────── */

/**
 * A lit magazine title. Each letter comes in dark, then its lamp strikes.
 * params: text, sub (words between * are pink), height, maxWidth, step,
 * bar (false = without the printed strip under it).
 */
const masthead: PieceBuilder = async (kit, { params: p }) => {
  const text = kit.say(str(p, 'text', '{name}')).toUpperCase(), sub = kit.say(str(p, 'sub', '{edition}'));
  const height = num(p, 'height', 0.36, 0.05, 1.5), maxWidth = num(p, 'maxWidth', 1.8, 0.2, 5), step = num(p, 'step', 0.13, 0.01, 1);
  const white = kit.lamp('#ffffff'), gold = gilt(kit);
  const o = { height, maxWidth, depth: height * 0.2, tracking: 0.03 };
  const l = await kit.letters(text, 'abril', white, gold, { ...o, bevel: height * 0.022 });
  // The same letters a little fatter and flat, behind: a crisp pink outline of light.
  const neon = await kit.letters(text, 'abril', white, white, { ...o, depth: height * 0.03, bevel: height * 0.075 });
  const object = new THREE.Group(), y = 0.17;
  const back = height * -0.14, tube = kit.lamp(PINK);
  const run = new GlyphRun(kit, l.glyphs.map((g) => ({ geo: g.geometry, home: new THREE.Vector3(g.position.x, y, 0), mats: [white, gold] })));
  const glow = new GlyphRun(kit, neon.glyphs.map((g) => ({ geo: g.geometry, home: new THREE.Vector3(g.position.x, y, back), mats: [tube, tube] })));
  object.add(glow.group, run.group);
  const wash = kit.glow(PINK, l.width * 1.45, l.height * 4.2, 0.6);
  wash.position.set(0, y + l.height * 0.5, -height * 0.3); wash.renderOrder = 0;
  object.add(wash);

  // The issue line: a black lacquer strip with a gold lip.
  const bw = Math.min(l.width * 0.86, 1.6), bh = bw * 0.082;
  const strip = kit.paint(1536, 1536 * bh / bw, (g, w, h) => {
    g.fillStyle = '#0b090c'; g.fillRect(0, 0, w, h);
    const bits = sub.toUpperCase().split('*');
    g.textBaseline = 'middle'; g.textAlign = 'left';
    let px = h * 0.56;
    const line = () => { g.font = `600 ${px}px "Outfit", "Jost", "Helvetica Neue", Arial, sans-serif`; };
    const gap = () => px * 0.13;
    line();
    const len = () => [...bits.join('')].reduce((s, ch) => s + g.measureText(ch).width + gap(), 0);
    const room = w * 0.8;
    if (len() > room) { px *= room / len(); line(); }
    const total = len(); let x = (w - total) / 2;
    g.fillStyle = PINK; const rule = (w - total) / 2 - h * 0.75;
    g.fillRect(h * 0.35, h * 0.47, rule, h * 0.06); g.fillRect(w - h * 0.35 - rule, h * 0.47, rule, h * 0.06);
    bits.forEach((b, i) => { g.fillStyle = i % 2 === 1 ? '#ff4fae' : '#ffffff'; for (const ch of b) { g.fillText(ch, x, h * 0.53); x += g.measureText(ch).width + gap(); } });
  });
  const bar = new THREE.Group();
  const body = new THREE.Mesh(kit.own(new THREE.BoxGeometry(bw + 0.016, bh + 0.016, 0.03)), gold);
  const print = new THREE.Mesh(kit.own(new THREE.PlaneGeometry(bw, bh)), kit.lamp('#ffffff', { map: strip }));
  print.position.z = 0.0165;
  bar.add(body, print); bar.position.set(0, bh / 2 + 0.01, 0.02);
  if (flag(p, 'bar', true)) object.add(bar);
  return {
    object, height: y + l.height,
    tick(t, clock) {
      let lit = 0;
      for (let i = 0; i < run.count; i++) {
        const own = t - i * step, u = ramp(own, 0.75);
        run.pose[i].set(0.9 * (1 - overshoot(u, 1.1)), 0, own < 0 ? 0 : 1, (1 - easeOut(u)) * (i % 2 ? 1.9 : -1.9));
        glow.pose[i].copy(run.pose[i]);
        // The tube strikes: two false starts, then steady, then a slow wave along the word.
        const s = own - 0.55;
        const on = s < 0 ? 0 : s < 0.06 ? 0.9 : s < 0.13 ? 0.1 : s < 0.2 ? 0.7 : s < 0.26 ? 0.25 : 1;
        lit += on / run.count;
        run.lit[i].set(0.12 + 0.88 * on, 0);
        glow.lit[i].set(0.1 + 0.9 * on, 0.35 + 0.35 * Math.sin(clock * 1.9 - i * 0.7));
      }
      wash.material.uniforms.uPower.value = lit * (0.6 + 0.05 * Math.sin(clock * 1.9));
      const w = overshoot(ramp(t - run.count * step - 0.3, 0.6), 1.2);
      bar.visible = w > 0.001; bar.scale.x = Math.max(0.001, w);
    },
  };
};

/* ── Gold sparks ────────────────────────────────────────────────────── */

/**
 * Tiny gold glints that rise out of the book and drift across to the quotes.
 * params: count, to [x,y,z] (how far they drift), height (of the book).
 */
const bookSparks: PieceBuilder = (kit, { params: p }) => {
  const n = Math.round(num(p, 'count', 70, 1, 200)), H = num(p, 'height', 1.2, 0.1, 3), to = Array.isArray(p.to) ? p.to : [];
  const reach = new THREE.Vector3(...[0, 1, 2].map((i) => (typeof to[i] === 'number' ? to[i] as number : [1.1, 0.7, 0.1][i])) as [number, number, number]);
  const q = new THREE.PlaneGeometry(1, 1), geo = kit.own(new THREE.InstancedBufferGeometry());
  geo.index = q.index; geo.setAttribute('position', q.getAttribute('position')); geo.instanceCount = n;
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  const mat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true,
    uniforms: { uT: { value: 0 }, uOn: { value: 1 }, uH: { value: H }, uTo: { value: reach } },
    vertexShader: `attribute vec4 aSeed; uniform float uT, uOn, uH; uniform vec3 uTo; varying vec2 vP; varying float vA; ${CLIP_VERT_PARS}
      void main(){
        float life = fract(aSeed.x + uT * (.045 + aSeed.y * .05)), e = 1. - pow(1. - life, 1.8);
        vec3 at = vec3((aSeed.z - .5) * .35, uH * (.15 + .8 * aSeed.w), .08);
        at += uTo * e * (.25 + aSeed.y) + vec3(sin(life * 9. + aSeed.z * 20.), sin(life * 7. + aSeed.w * 20.), cos(life * 8. + aSeed.y * 20.)) * .09;
        float tw = .45 + .55 * sin(uT * (3. + aSeed.z * 5.) + aSeed.w * 40.);
        vA = smoothstep(0., .12, life) * smoothstep(1., .6, life) * tw * uOn;
        vP = position.xy * 2.;
        vec4 mv = modelViewMatrix * vec4(at, 1.);
        mv.xy += position.xy * (.026 + .085 * pow(aSeed.y, 4.)) * (.7 + .6 * tw);
        gl_Position = projectionMatrix * mv; ${CLIP_VERT}
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      varying vec2 vP; varying float vA;
      void main(){
        #include <clipping_planes_fragment>
        vec2 a = abs(vP); float r = length(vP);
        float g = (exp(-r * r * 26.) * 1.6 + exp(-a.x * 24.) * pow(max(0., 1. - a.y), 2.) * .8 + exp(-a.y * 24.) * pow(max(0., 1. - a.x), 2.) * .8) * vA;
        vec3 c = min(mix(vec3(1., .68, .2), vec3(1., .96, .82), exp(-r * 7.)) * g, vec3(1.));
        gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
      }`,
  }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 9;
  const object = new THREE.Group(); object.add(mesh);
  return { object, height: H, tick(t, clock) { mat.uniforms.uT.value = clock; mat.uniforms.uOn.value = easeInOut(ramp(t, 1.5)); } };
};

/* ── Stage, floor line, foil ────────────────────────────────────────── */

/**
 * A round black stage: gold lip, a tube of pink light under it, gold lettering
 * let into the top along the edge. params: r, h, ring (the lettering, "" = none), light.
 */
const bookStage: PieceBuilder = async (kit, { params: p }) => {
  const r = num(p, 'r', 0.9, 0.1, 3), h = num(p, 'h', 0.07, 0.01, 0.6), light = str(p, 'light', PINK);
  const ring = kit.say(str(p, 'ring'));
  const { map, lit } = await stageTop(kit, ring);
  const top = kit.own(new THREE.MeshPhysicalMaterial({ map, emissive: '#ffffff', emissiveMap: lit, emissiveIntensity: 1, roughness: 0.34, specularIntensity: 0.35, clearcoat: 0.25, clearcoatRoughness: 0.3 }));
  const wall = kit.mat('satin', '#0d0a0e');
  wall.specularIntensity = 0.6;
  const gold = gilt(kit), tube = kit.lamp(light), lit0 = new THREE.Color(kit.color(light));
  const object = new THREE.Group();
  const body = new THREE.Mesh(kit.own(new THREE.CylinderGeometry(r, r, h, 96, 1, true).translate(0, h / 2, 0)), wall);
  const face = new THREE.Mesh(kit.own(new THREE.CircleGeometry(r, 96).rotateX(-Math.PI / 2).translate(0, h, 0)), top);
  const lip = new THREE.Mesh(kit.own(new THREE.TorusGeometry(r, 0.0085, 10, 128).rotateX(Math.PI / 2).translate(0, h, 0)), gold);
  const neon = new THREE.Mesh(kit.own(new THREE.TorusGeometry(r + 0.012, 0.011, 10, 128).rotateX(Math.PI / 2).translate(0, Math.max(h * 0.4, h - 0.06), 0)), tube);
  const spill = kit.glow(light, r * 3, r * 3, 0.5);
  spill.rotation.x = -Math.PI / 2; spill.position.y = 0.004; spill.renderOrder = 0;
  object.add(spill, body, face, lip, neon);
  return {
    object, height: h,
    tick(t, clock) {
      const on = easeInOut(ramp(t - 0.5, 0.7)), beat = 0.9 + 0.1 * Math.sin(clock * 2.1);
      tube.color.copy(lit0).multiplyScalar(0.12 + 0.88 * on * beat);
      top.emissiveIntensity = 0.15 + 0.85 * on;
      spill.material.uniforms.uPower.value = 0.55 * on * beat;
    },
  };
};

/** `floorText`, drawn longer toward the phone so it reads upright from standing height. params: + stretch. */
const floorLine: PieceBuilder = async (kit, piece) => {
  const b = await floorText(kit, piece);
  b.object.scale.z = num(piece.params, 'stretch', 1.4, 1, 3);
  return b;
};

/** `burst` in foil that keeps its colour: the plain one mirrors a dark room and falls black. */
const foilBurst: PieceBuilder = async (kit, piece) => {
  const b = await burst(kit, piece);
  b.object.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m) return;
    m.metalness = 0.3; m.roughness = 0.3;
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * .6;'); };
  });
  return b;
};

export const bookPieces: Record<string, PieceBuilder> = { book, bookPile, bookQuote, masthead, bookSparks, bookStage, floorLine, foilBurst };
