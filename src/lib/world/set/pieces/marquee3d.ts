/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Solid things for a cinema scene that stands on the real floor: a film camera
 * on its tripod, a strip of film that unwinds from it, a giant bucket whose
 * popcorn pops, a clapperboard that claps. The marquee over them is marquee.ts.
 */
import * as THREE from 'three';
import { bounceOut, easeInOut, easeOut, num, overshoot, ramp, str, strs, type PieceParams } from '../../arSet';
import { resolveSceneImageUrl } from '../../../sceneThemes';
import type { BuiltPiece, PieceBuilder } from '../build';
import { Bulbs, type SetKit } from '../kit';
import { shadow } from './basics';
import { Bag, gilt, place, plate, shadows } from './marqueeKit';

/** The same numbers every time: a scene must look alike on every phone. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

async function readModel(kit: SetKit, src: unknown, height: number): Promise<THREE.Group> {
  const url = resolveSceneImageUrl(src);
  if (!url || !/\.glb$/i.test(url)) throw new Error('model without a src');
  return (await kit.model(url, height)).group;
}

/** A little of its own colour as light, and less mirror (the booth has almost no room for metal to reflect), drawn once, not back and front. */
function warm(group: THREE.Object3D, glow: number, metal: number, tint = '#ffffff'): void {
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m?.map) return;
    m.emissiveMap = m.map; m.emissive = new THREE.Color(tint); m.emissiveIntensity = glow; m.metalness *= metal; m.forceSinglePass = true;
  });
}

/* ── The film camera ────────────────────────────────────────────────── */

/**
 * A film camera on a tripod, lens toward +z. It puts itself together (legs,
 * camera, one reel, the other), then films: the reels turn, the head pans
 * between the guests, the red lamp is on.
 * params: src (a model with nodes legs, head, reel-a, reel-b), height (m), pan (degrees either way).
 */
const filmCamera: PieceBuilder = async (kit, { params: p }): Promise<BuiltPiece> => {
  const h = num(p, 'height', 1.45, 0.3, 3), pan = THREE.MathUtils.degToRad(num(p, 'pan', 9, 0, 40));
  const group = await readModel(kit, p.src, h);
  warm(group, 0.4, 0.7);
  const node = (n: string) => { const o = group.getObjectByName(n); if (!o) throw new Error(`film camera without ${n}`); return o; };
  const legs = node('legs'), head = node('head'), reels = [node('reel-a'), node('reel-b')];
  const legs0 = legs.position.y, head0 = head.position.y;
  // The model's own size, so a drop of a metre is a metre.
  const unit = 1 / (group.children[0].scale.x || 1);
  const lamp = new Bulbs(kit, [new THREE.Vector3(-0.19, 0.50, 0.10)], { r: 0.012, halo: 0.2, tint: '#ff2a1f', power: 0.95 });
  const glint = kit.glow('#ffd9a0', 0.42, 0.42, 0);
  glint.position.set(-0.545, 0.383, 0); glint.rotation.y = -Math.PI / 2;
  head.add(lamp.group, glint);
  const object = new THREE.Group(), turned = new THREE.Group();
  turned.rotation.y = Math.PI / 2; // the model looks along -x
  turned.add(group);
  object.add(turned, shadow(kit, h * 0.62, h * 0.62, 0.55));
  return {
    object, height: h,
    tick(t, clock) {
      const fall = ramp(t - 0.35, 0.65), run = ramp(t - 1.5, 1.2);
      legs.position.y = legs0 - (1 - overshoot(ramp(t, 0.5), 0.7)) * 1.2 * unit;
      head.visible = fall > 0;
      head.position.y = head0 + (1 - bounceOut(fall)) * 1.5 * unit;
      reels.forEach((r, i) => {
        r.scale.setScalar(Math.max(0.001, overshoot(ramp(t - 0.95 - i * 0.18, 0.4), 2)));
        r.rotation.z = clock * 1.5 * (i ? 1 : 1.12) - (1 - easeOut(run)) * 9;
      });
      head.rotation.y = Math.sin(clock * 0.42) * pan * easeInOut(run);
      const on = t > 1.5 ? 0.55 + 0.45 * Math.cos(clock * 4.2) : 0;
      lamp.set(() => (t > 1.5 ? 0.35 + 0.65 * on : 0.04));
      glint.material.uniforms.uPower.value = easeInOut(run) * (0.32 + 0.1 * Math.sin(clock * 9) * Math.sin(clock * 2.3));
    },
  };
};

/* ── The film ───────────────────────────────────────────────────────── */

const SEG = 260, ROWS = 4;

/** The strip's print: pictures and edge marks. `lit` = only what light comes through. */
function filmPrint(kit: SetKit, img: HTMLImageElement, frames: number, W: number, H: number, lit: boolean, mark: string): THREE.CanvasTexture {
  const tex = kit.paint(W, H, (g) => {
    const cell = W / frames, holes = 5, band = H * 0.135, r = H * 0.022;
    g.fillStyle = lit ? '#000' : '#0c0909'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < frames; i++) {
      const x = i * cell, m = cell * 0.045;
      g.save();
      g.beginPath(); g.roundRect(x + m, band, cell - m * 2, H - band * 2, r); g.clip();
      g.drawImage(img, (img.naturalWidth / frames) * i, 0, img.naturalWidth / frames, img.naturalHeight, x + m, band, cell - m * 2, H - band * 2);
      g.restore();
      // Amber edge marks between the holes, as the factory prints them.
      g.fillStyle = '#f0a53c'; g.font = `600 ${H * 0.032}px "Outfit", "Helvetica Neue", Arial, sans-serif`; g.textBaseline = 'middle';
      g.fillText(`${mark}${i % 2 ? 'A' : ''}  ▸`, x + m, H - H * 0.017); g.fillText(`${i + 1}`, x + cell * 0.55, H * 0.018);
      for (let k = 0; k < holes; k++) for (const y of [H * 0.043, H - band + H * 0.018]) {
        const w = cell / holes * 0.46, hx = x + (cell / holes) * (k + 0.5) - w / 2;
        g.save(); g.beginPath(); g.roundRect(hx, y, w, H * 0.066, H * 0.014);
        if (lit) { g.fillStyle = '#000'; g.fill(); } else { g.globalCompositeOperation = 'destination-out'; g.fill(); }
        g.restore();
      }
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Points of the way the film takes: [x, y, z, lean]. Lean 0 = the film stands on its edge, 90 = it lies flat. */
function way(p: PieceParams): number[][] {
  const raw = Array.isArray(p.path) ? p.path : [];
  return raw.filter((q): q is number[] => Array.isArray(q) && q.length >= 3 && q.every((v) => typeof v === 'number' && Number.isFinite(v))).slice(0, 24);
}

/**
 * A strip of film with real holes, a front, a back and an edge, that unwinds
 * along `path` and then keeps running. params: src (its pictures side by side),
 * frames (how many are in it), width (m), path ([x,y,z,lean°]...), run (s to
 * unwind), speed (m/s), mark (the number on its edge).
 */
const filmStrip: PieceBuilder = async (kit, { params: p }): Promise<BuiltPiece> => {
  const url = resolveSceneImageUrl(kit.say(str(p, 'src'))), pts = way(p);
  if (!url || pts.length < 3) throw new Error('filmStrip without pictures or a path');
  const { img } = await kit.image(url);
  const frames = Math.round(num(p, 'frames', 8, 1, 16)), wide = num(p, 'width', 0.28, 0.05, 1), run = num(p, 'run', 2.2, 0.2, 10), speed = num(p, 'speed', 0.09, -1, 1);
  const thick = 0.004, pitch = wide * 0.66, loop = pitch * frames;
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
  curve.arcLengthDivisions = 600;
  const len = curve.getLength(), lean = pts.map((q) => THREE.MathUtils.degToRad(q[3] ?? 0));
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], along: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3(), v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG, k = curve.getUtoTmapping(u, 0) * (pts.length - 1), a = Math.min(pts.length - 2, Math.floor(k));
    const roll = THREE.MathUtils.lerp(lean[a], lean[a + 1], easeInOut(k - a)), c = curve.getPointAt(u);
    curve.getTangentAt(u, T);
    B.copy(UP).addScaledVector(T, -UP.dot(T)).normalize().applyAxisAngle(T, roll);
    N.crossVectors(B, T).normalize(); // toward the phone where the film runs to the left
    // Rows of two points: front, back, top edge, bottom edge.
    const ends: [number, number, THREE.Vector3, number][][] = [
      [[-0.5, 0.5, N, 0], [0.5, 0.5, N, 1]], [[-0.5, -0.5, N.clone().negate(), 0], [0.5, -0.5, N.clone().negate(), 1]],
      [[0.5, 0.5, B, 0.999], [0.5, -0.5, B, 0.999]], [[-0.5, 0.5, B.clone().negate(), 0.001], [-0.5, -0.5, B.clone().negate(), 0.001]],
    ];
    for (const row of ends) for (const [b, n, face, vv] of row) {
      v.copy(c).addScaledVector(B, b * wide).addScaledVector(N, n * thick);
      pos.push(v.x, v.y, v.z); nor.push(face.x, face.y, face.z); uv.push((-u * len) / loop, vv); along.push(u);
    }
  }
  const per = ROWS * 2;
  for (let i = 0; i < SEG; i++) for (let r = 0; r < ROWS; r++) {
    const a = i * per + r * 2, b = a + 1, c = a + per, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = kit.own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geo.setIndex(idx);
  const TW = 2048, TH = Math.round((TW * wide) / loop), mark = kit.say(str(p, 'mark', '35'));
  const map = filmPrint(kit, img, frames, TW, TH, false, mark), lit = filmPrint(kit, img, frames, TW, TH, true, mark);
  const uT = { value: 0 };
  const mat = kit.own(new THREE.MeshPhysicalMaterial({ map, emissive: '#ffffff', emissiveMap: lit, emissiveIntensity: 0.7, roughness: 0.5, specularIntensity: 0.5, clearcoat: 0.18, clearcoatRoughness: 0.2, alphaTest: 0.5, side: THREE.DoubleSide, forceSinglePass: true }));
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = uT;
    // It breathes a little, more the further it is from the reel.
    s.vertexShader = `attribute float aAlong; uniform float uT;\n${s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += sin(aAlong * 9. - uT * 1.3) * .014 * smoothstep(.12, .3, aAlong); transformed.z += cos(aAlong * 7. - uT * 1.1) * .010 * smoothstep(.12, .3, aAlong);`)}`;
  };
  mat.customProgramCacheKey = () => 'film-strip';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  const object = new THREE.Group(); object.add(mesh);
  return {
    object, height: 2,
    tick(t, clock) {
      const u = easeInOut(ramp(t, run));
      mesh.visible = u > 0;
      geo.setDrawRange(0, Math.ceil(u * SEG) * ROWS * 6);
      // While it unwinds the pictures travel with its end, then it runs on slowly.
      map.offset.x = lit.offset.x = (((u * len + clock * speed) / loop) % 1);
      uT.value = clock;
    },
  };
};

/* ── The popcorn ────────────────────────────────────────────────────── */

/** A model's one mesh as plain numbers, `size` m across: a packed mesh cannot be instanced as it is. */
async function kernelMesh(kit: SetKit, src: unknown, size: number): Promise<{ geo: THREE.BufferGeometry; mat: THREE.Material }> {
  const g = await readModel(kit, src, size);
  g.updateMatrixWorld(true);
  let found: THREE.Mesh | null = null;
  g.traverse((o) => { if (found === null && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh; });
  if (found === null) throw new Error('kernel without a mesh');
  const m = found as THREE.Mesh, geo = kit.own(new THREE.BufferGeometry()), v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
  for (const name of ['position', 'normal', 'uv'] as const) {
    const a = m.geometry.getAttribute(name), n = name === 'uv' ? 2 : 3, out = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) {
      if (n === 2) { out[i * 2] = a.getX(i); out[i * 2 + 1] = a.getY(i); continue; }
      v.fromBufferAttribute(a, i);
      if (name === 'position') { v.applyMatrix4(m.matrixWorld); v.y -= size / 2; } else v.applyMatrix3(nm).normalize();
      v.toArray(out, i * 3);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, n));
  }
  if (m.geometry.index) geo.setIndex(Array.from(m.geometry.index.array));
  return { geo, mat: Array.isArray(m.material) ? m.material[0] : m.material };
}

const G = 5.2; // gentler than real gravity: a giant's popcorn, and time to see it

/**
 * A giant bucket of popcorn. It lands, the popcorn bursts out of it, some rolls
 * to rest on the floor round it, and a few go on popping.
 * params: src, kernel (models), height (m), away (degrees: where the fallen ones may lie, 0 = toward the phone).
 */
const popcorn: PieceBuilder = async (kit, { params: p }): Promise<BuiltPiece> => {
  const h = num(p, 'height', 0.75, 0.2, 2), away = THREE.MathUtils.degToRad(num(p, 'away', -20, -180, 180)), size = h * 0.105;
  const [bucket, one] = await Promise.all([readModel(kit, p.src, h), kernelMesh(kit, p.kernel, size)]);
  warm(bucket, 0.5, 0.4, '#ffdcae');
  const km = one.mat as THREE.MeshStandardMaterial;
  if (km.map) { km.emissiveMap = km.map; km.emissive = new THREE.Color('#ffdcae'); km.emissiveIntensity = 0.5; }
  km.forceSinglePass = true;
  const rnd = seeded(39), REST = 9, POP = 16, n = REST + POP, mouth = h * 0.84;
  const mesh = new THREE.InstancedMesh(one.geo, one.mat, n);
  mesh.frustumCulled = false;
  const fly = Array.from({ length: n }, (_, i) => {
    const rest = i < REST, a = rest ? away + ((i + 0.5) / REST - 0.5) * 2.7 : rnd() * Math.PI * 2;
    const r = rest ? h * (0.44 + rnd() * 0.26) : h * 0.13 * rnd(), up = rest ? h * (0.4 + rnd() * 0.5) : h * (0.35 + rnd() * 0.85);
    const vy = Math.sqrt(2 * G * up), drop = rest ? mouth - size * 0.4 : 0, air = (vy + Math.sqrt(vy * vy + 2 * G * drop)) / G;
    return { rest, x: Math.sin(a) * r, z: Math.cos(a) * r, vy, air, at: rest ? 0.75 + rnd() * 0.9 : 0.55 + rnd() * 1.6, every: 2.6 + rnd() * 5, ph: rnd() * 9, spin: 4 + rnd() * 7, k: 0.8 + rnd() * 0.45, tilt: rnd() * 6.28 };
  });
  const object = new THREE.Group(), body = new THREE.Group();
  body.add(bucket);
  object.add(body, mesh, shadow(kit, h * 0.95, h * 0.8, 0.6));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  return {
    object, height: h,
    tick(t, clock) {
      const fall = ramp(t, 0.6), y = 2.6 * (1 - bounceOut(fall));
      // It gives a little when it lands, and shakes while it pops.
      const squash = t > 0.2 && t < 1.2 ? Math.sin((t - 0.2) * 20) * 0.06 * Math.exp(-(t - 0.2) * 6) : 0;
      const shake = t > 0.6 && t < 2.6 ? Math.sin(t * 47) * 0.008 * (1 - ramp(t - 1.4, 1.2)) : 0;
      body.position.set(shake, y, 0); body.scale.set(1 + squash, 1 - squash, 1 + squash);
      fly.forEach((f, i) => {
        let s = t - f.at, live = s >= 0;
        if (!f.rest && t > 3) { s = (clock + f.ph) % f.every; live = i % 2 === 0; } // for ever: half of them, one by one
        const u = Math.min(s, f.air), k = u / f.air;
        if (!live || (!f.rest && s > f.air)) { M.makeScale(0, 0, 0); mesh.setMatrixAt(i, M); return; }
        const roll = f.rest ? easeOut(ramp(s - f.air, 0.5)) * 0.12 : 0;
        P.set(f.x * (k + roll), (f.rest ? mouth : mouth - size * 0.6) + f.vy * u - 0.5 * G * u * u, f.z * (k + roll));
        if (f.rest) P.y = Math.max(size * 0.38, P.y);
        Q.setFromEuler(E.set(f.tilt + f.spin * u, f.tilt * 2, f.spin * 0.6 * u + roll * 9));
        mesh.setMatrixAt(i, M.compose(P, Q, S.setScalar(f.k * Math.min(1, 0.4 + s * 6))));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
};

/* ── The clapperboard ───────────────────────────────────────────────── */

/**
 * A clapperboard standing on the floor, leaning back. It claps once to start
 * the scene, then every now and then. params: width (m), title, rows
 * ("LABEL: words" each), clap (s until the first), every (s), lean (degrees).
 */
const clapper: PieceBuilder = async (kit, { params: p }): Promise<BuiltPiece> => {
  const w = num(p, 'width', 0.44, 0.1, 2), first = num(p, 'clap', 0.7, 0.1, 20), every = num(p, 'every', 13, 3, 120);
  await kit.fonts(['anton', 'limelight']);
  const h = w * 0.72, bar = w * 0.125, d = w * 0.05, gold = gilt(kit), black = kit.mat('satin', '#17181d'), wood = kit.mat('satin', '#141416');
  const box = (a: number, b: number) => { const s = new THREE.Shape(), r = w * 0.014; s.moveTo(-a / 2 + r, 0); s.lineTo(a / 2 - r, 0); s.quadraticCurveTo(a / 2, 0, a / 2, r); s.lineTo(a / 2, b - r); s.quadraticCurveTo(a / 2, b, a / 2 - r, b); s.lineTo(-a / 2 + r, b); s.quadraticCurveTo(-a / 2, b, -a / 2, b - r); s.lineTo(-a / 2, r); s.quadraticCurveTo(-a / 2, 0, -a / 2 + r, 0); return s; };
  const title = kit.say(str(p, 'title')).toUpperCase(), rows = strs(p, 'rows', [], 6).map((r) => kit.say(r).toUpperCase().split(':').map((x) => x.trim()));
  const slate = kit.paint(1024, 1024 * (h / w), (g, W, H) => {
    const s = g.createLinearGradient(0, 0, W, H); s.addColorStop(0, '#2b2e36'); s.addColorStop(0.5, '#1b1d23'); s.addColorStop(1, '#23252c');
    g.fillStyle = s; g.fillRect(0, 0, W, H);
    const m = W * 0.045, top = H * 0.36;
    g.strokeStyle = '#f3ead6'; g.lineWidth = W * 0.007; g.strokeRect(m, m, W - m * 2, H - m * 2);
    g.beginPath(); g.moveTo(m, top); g.lineTo(W - m, top); g.stroke();
    g.fillStyle = '#ffd98a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = H * 0.2; g.font = `400 ${px}px "Cover Limelight", Georgia, serif`;
    px *= Math.min(1, (W * 0.84) / Math.max(1, g.measureText(title).width)); g.font = `400 ${px}px "Cover Limelight", Georgia, serif`;
    g.fillText(title, W / 2, (m + top) / 2 + px * 0.04);
    const lines = Math.max(1, Math.ceil(rows.length / 2)), ch = (H - m - top) / lines, half = (W - m * 2) / 2;
    rows.forEach(([label, words = ''], i) => {
      const x = m + (i % 2) * half, y = top + Math.floor(i / 2) * ch, last = i === rows.length - 1 && i % 2 === 0, cw = last ? half * 2 : half;
      g.strokeRect(x, y, cw, ch);
      g.textAlign = 'left'; g.fillStyle = '#b9b2a2'; g.font = `600 ${ch * 0.17}px "Outfit", "Helvetica Neue", Arial, sans-serif`;
      g.fillText(label, x + W * 0.02, y + ch * 0.2);
      let q = ch * 0.56; g.font = `400 ${q}px "Cover Anton", Impact, sans-serif`;
      q *= Math.min(1, (cw - W * 0.05) / Math.max(1, g.measureText(words).width)); g.font = `400 ${q}px "Cover Anton", Impact, sans-serif`;
      g.textAlign = 'center'; g.fillStyle = '#ffffff'; g.fillText(words, x + cw / 2, y + ch * 0.62);
    });
  });
  const stripes = (way2: 1 | -1) => kit.paint(1024, 128, (g, W, H) => {
    g.fillStyle = '#fbf6ea'; g.fillRect(0, 0, W, H); g.fillStyle = '#111115';
    const step = W / 7; for (let i = -1; i < 8; i++) { const x = i * step, k = H * 0.9 * way2; g.beginPath(); g.moveTo(x, H); g.lineTo(x + step / 2, H); g.lineTo(x + step / 2 + k, 0); g.lineTo(x + k, 0); g.fill(); }
  });
  const print = (map: THREE.Texture, glow: number) => kit.own(new THREE.MeshPhysicalMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: glow, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2 }));
  const object = new THREE.Group(), all = new THREE.Group(), stick = new THREE.Group(), body = new Bag(kit), arm = new Bag(kit);
  body.add(black, plate(box(w, h), d / 2, d, w * 0.008));
  body.add(print(slate, 0.45), new THREE.PlaneGeometry(w * 0.972, h * 0.965), place(0, h / 2, d / 2 + 0.0008));
  body.add(wood, plate(box(w, bar), d / 2, d, w * 0.008), place(0, h + 0.001, 0));
  body.add(print(stripes(1), 0.5), new THREE.PlaneGeometry(w * 0.97, bar * 0.86), place(0, h + bar / 2, d / 2 + 0.0008));
  // Brass corners, and the plate the hinge sits on.
  for (const s of [-1, 1]) body.add(gold, new THREE.CylinderGeometry(w * 0.014, w * 0.014, d * 1.16, 20).rotateX(Math.PI / 2), place(s * w * 0.465, h * 0.035, 0));
  body.add(gold, plate(box(w * 0.16, bar * 0.5), d / 2 + 0.004, 0.006, 0.002), place(-w * 0.415, h + bar * 0.62, 0));
  arm.add(wood, plate(box(w, bar), d / 2, d, w * 0.008), place(w / 2 - w * 0.035, 0, 0));
  arm.add(print(stripes(-1), 0.5), new THREE.PlaneGeometry(w * 0.97, bar * 0.86), place(w / 2 - w * 0.035, bar / 2, d / 2 + 0.0008));
  arm.add(gold, new THREE.CylinderGeometry(bar * 0.24, bar * 0.24, d * 1.3, 28).rotateX(Math.PI / 2), place(0, bar * 0.2, 0));
  arm.add(gold, new THREE.CylinderGeometry(bar * 0.1, bar * 0.1, d * 1.5, 6).rotateX(Math.PI / 2), place(0, bar * 0.2, 0));
  body.into(all); arm.into(stick);
  stick.position.set(-w / 2 + w * 0.035, h + bar + 0.002, 0);
  all.add(stick);
  all.rotation.x = -THREE.MathUtils.degToRad(num(p, 'lean', 12, -30, 60));
  const spark = kit.glow('#fff1cf', w * 1.7, w * 0.8, 0); spark.position.set(w * 0.1, h + bar, d); all.add(spark);
  object.add(all, shadows(kit, [[0, 0.01, w * 1.25, w * 0.4]]));
  return {
    object, height: h + bar * 2.4,
    tick(t, clock) {
      // `since` the last clap: the first by the scene, the others by the clock.
      const own = t - first, due = every - 1.1, c = (clock + every * 0.35) % every, since = own < 3.2 ? own : c - due;
      const wide = 0.62;
      let open = 0;
      if (own < 3.2) open = own < -0.13 ? wide : own < 0 ? wide * (1 - ((own + 0.13) / 0.13) ** 2) : 0;
      else if (c > due - 0.9) open = c < due - 0.13 ? wide * easeInOut(ramp(c - (due - 0.9), 0.6)) : c < due ? wide * (1 - ((c - due + 0.13) / 0.13) ** 2) : 0;
      const bump = since >= 0 && since < 0.5 ? Math.sin(since * 42) * Math.exp(-since * 11) : 0;
      stick.rotation.z = open + Math.max(0, bump) * 0.07;
      all.position.y = Math.max(0, bump) * 0.012;
      spark.material.uniforms.uPower.value = since >= 0 && since < 0.6 ? Math.exp(-since * 9) * 0.95 : 0;
    },
  };
};

export const marquee3dPieces: Record<string, PieceBuilder> = { filmCamera, filmStrip, popcorn, clapper };
