/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What lies and stands on the floor of the cinema scene: a red carpet that
 * unrolls, velvet ropes, a star of brass and terrazzo, and the photographers.
 */
import * as THREE from 'three';
import { easeInOut, num, overshoot, ramp, str } from '../../arSet';
import type { PieceBuilder } from '../build';
import { CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND } from '../kit';
import { shadow } from './basics';
import { Bag, gilt, place, plate, shadows, starShape } from './marqueeKit';

/** The same speckle every time: a set must not look different at each replay. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Red carpet, from its own spot toward the phone. params: width, length, color. */
export const carpet: PieceBuilder = (kit, { params: p }) => {
  const w = num(p, 'width', 1.05, 0.3, 3), L = num(p, 'length', 1.6, 0.4, 5), th = 0.011, R0 = 0.028, rows = 220;
  const rnd = seeded(7);
  const W = 512, H = Math.round((512 * L) / w);
  const red = str(p, 'color', '#6d0713');
  const map = kit.paint(W, H, (g) => {
    g.fillStyle = red; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,80,80,.16)' : 'rgba(20,0,4,.26)'; g.fillRect(rnd() * W, rnd() * H, 1.6, 2 + rnd() * 4); }
    for (let i = 0; i < 16; i++) { // where feet have brushed the pile
      const x = rnd() * W, y = rnd() * H, r = 40 + rnd() * 90, b = g.createRadialGradient(x, y, 0, x, y, r), l = rnd() < 0.5;
      b.addColorStop(0, l ? 'rgba(255,90,90,.13)' : 'rgba(10,0,2,.24)'); b.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = b; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Gold borders with a row of deco fans between two lines.
    g.strokeStyle = '#c78f2e'; g.fillStyle = '#c78f2e';
    const line = (d: number, lw: number) => { g.lineWidth = lw; g.strokeRect(d, d, W - d * 2, H - d * 2); };
    line(8, 11); line(50, 5); line(58, 2);
    const fan = (x: number, y: number, a: number) => { g.save(); g.translate(x, y); g.rotate(a); g.lineWidth = 2.4; for (const r of [6, 13, 20]) { g.beginPath(); g.arc(0, 0, r, Math.PI, 0); g.stroke(); } g.restore(); };
    const n = Math.round((H - 100) / 42), m = Math.round((W - 100) / 42);
    for (let i = 0; i < n; i++) { const y = 50 + ((H - 100) * (i + 0.5)) / n; fan(22, y, Math.PI / 2); fan(W - 22, y, -Math.PI / 2); }
    for (let i = 0; i < m; i++) { const x = 50 + ((W - 100) * (i + 0.5)) / m; fan(x, 22, Math.PI); fan(x, H - 22, 0); }
  });
  const mat = kit.mat('velvet', '#ffffff'); mat.map = map; mat.side = THREE.DoubleSide; mat.forceSinglePass = true; mat.sheenColor.set('#ff3b3b'); mat.sheen = 0.28;
  // Across: left edge, pile, right edge. The rows follow the cloth round the roll.
  const cols = 4, pos = new Float32Array((rows + 1) * cols * 3), nor = new Float32Array(pos.length), uv = new Float32Array((rows + 1) * cols * 2), idx: number[] = [];
  for (let i = 0; i <= rows; i++) for (let c = 0; c < cols; c++) {
    uv.set([c < 2 ? 0.003 : 0.997, 1 - i / rows], (i * cols + c) * 2);
    if (i < rows && c < cols - 1) { const a = i * cols + c, b = a + cols; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const geo = kit.own(new THREE.BufferGeometry());
  const aP = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), aN = new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aP); geo.setAttribute('normal', aN); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
  const lay = (open: number) => {
    const flat = L * open, left = L - flat, R = Math.sqrt(R0 * R0 * Math.min(1, left * 8) + (left * th) / Math.PI);
    for (let i = 0; i <= rows; i++) {
      const s = (L * i) / rows;
      let y = 0, z = s, ny = 1, nz = 0;
      if (s > flat && left > 1e-4) { // on the roll: a spiral that winds inward
        const u = s - flat, k = (R * R - R0 * R0 * Math.min(1, left * 8)) / Math.max(left, 1e-4);
        const r = Math.sqrt(Math.max(1e-7, R * R - k * u)), a = k < 1e-6 ? u / R : (2 * (R - r)) / k;
        y = R - r * Math.cos(a); z = flat + r * Math.sin(a); ny = Math.cos(a); nz = -Math.sin(a);
      }
      for (let c = 0; c < cols; c++) {
        const j = (i * cols + c) * 3, up = c === 1 || c === 2 ? th : 0, x = c < 2 ? -w / 2 : w / 2;
        pos[j] = x; pos[j + 1] = y + ny * up + 0.002; pos[j + 2] = z + nz * up;
        const e = c === 0 ? -0.7 : c === 3 ? 0.7 : 0;
        nor[j] = e; nor[j + 1] = ny; nor[j + 2] = nz;
      }
    }
    aP.needsUpdate = true; aN.needsUpdate = true;
  };
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2;
  const soft = shadow(kit, w * 1.35, 1, 0.55);
  const object = new THREE.Group(); object.add(soft, mesh);
  let was = -1;
  return {
    object, height: 0.16, // the roll, when it comes up
    tick(t) {
      const open = easeInOut(ramp(t - 0.15, 1.5)) * 0.985 + 0.015 * ramp(t - 1.4, 0.2);
      if (open === was) return;
      was = open; lay(open);
      soft.scale.set(1, L * open * 1.18 + 0.12, 1); soft.position.z = (L * open) / 2;
    },
  };
};

/** Two pairs of brass posts with sagging velvet ropes, one pair each side. params: near, far (half widths, m), z0, z1, height, color. */
export const ropes: PieceBuilder = (kit, { params: p }) => {
  const x1 = num(p, 'near', 0.62, 0.2, 2), x0 = num(p, 'far', 0.70, 0.2, 2), z0 = num(p, 'z0', -0.1, -2, 2), z1 = num(p, 'z1', 0.7, -2, 2), h = num(p, 'height', 0.82, 0.3, 1.2);
  const brass = gilt(kit), velvet = kit.mat('velvet', str(p, 'color', '#8f0f1f'));
  velvet.sheenColor.set('#ff8a7a'); velvet.roughness = 0.7;
  const object = new THREE.Group(), bag = new Bag(kit), cloth = new Bag(kit);
  const v = (x: number, y: number) => new THREE.Vector2(x, y);
  const post = () => new THREE.LatheGeometry([
    v(0.0001, 0), v(0.105, 0), v(0.112, 0.006), v(0.110, 0.014), v(0.085, 0.022), v(0.050, 0.030), v(0.028, 0.045), v(0.020, 0.07), v(0.0165, 0.10),
    v(0.0165, h - 0.12), v(0.024, h - 0.115), v(0.027, h - 0.105), v(0.024, h - 0.095), v(0.024, h - 0.055), v(0.029, h - 0.05), v(0.029, h - 0.042), v(0.014, h - 0.034),
    v(0.014, h - 0.028), v(0.025, h - 0.016), v(0.030, h + 0.002), v(0.026, h + 0.02), v(0.014, h + 0.031), v(0.0001, h + 0.034),
  ], 30);
  for (const s of [-1, 1]) {
    const a = new THREE.Vector3(s * x0, h - 0.075, z0), b = new THREE.Vector3(s * x1, h - 0.075, z1), sag = 0.24;
    for (const q of [a, b]) bag.add(brass, post(), place(q.x, 0, q.z));
    const dir = b.clone().sub(a).normalize(), p0 = a.clone().addScaledVector(dir, 0.03), p1 = b.clone().addScaledVector(dir, -0.03);
    const at = (u: number) => p0.clone().lerp(p1, u).setY(-sag * (Math.cosh((u - 0.5) * 3) - Math.cosh(1.5)) / (1 - Math.cosh(1.5)));
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 15 }, (_, i) => at(i / 14)));
    cloth.add(velvet, new THREE.TubeGeometry(curve, 44, 0.019, 10, false));
    // Brass ends that hook on.
    for (const [u, d] of [[0.0, 0.055], [1, 0.945]] as const) {
      const m = curve.getPointAt(u), n = curve.getPointAt(d), c = new THREE.CylinderGeometry(0.0225, 0.0225, m.distanceTo(n), 16);
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.clone().sub(m).normalize()));
      cloth.add(brass, c, place((m.x + n.x) / 2, (m.y + n.y) / 2, (m.z + n.z) / 2));
    }
  }
  bag.into(object);
  object.add(shadows(kit, [-1, 1].flatMap((s) => [[s * x0, z0, 0.36, 0.3], [s * x1, z1, 0.36, 0.3]] as const)));
  const hang = new THREE.Group(); hang.position.y = h - 0.075; cloth.into(hang); object.add(hang);
  return {
    object, height: h + 0.04,
    tick(t, clock) {
      // The ropes drop into their curve once the posts stand, and never hang quite still.
      const u = ramp(t - 0.45, 0.7);
      hang.scale.y = u < 1 ? 0.12 + 0.88 * overshoot(u, 2.6) : 1 + 0.012 * Math.sin(clock * 1.3);
    },
  };
};

/** A brass and terrazzo star let into the floor. params: name, ring (words round the rim), r, field, star. */
export const floorStar: PieceBuilder = async (kit, { params: p }) => {
  await kit.fonts(['anton', 'cinzel']);
  const r = num(p, 'r', 0.36, 0.1, 1.5), R = 0.80, ri = 0.55, rnd = seeded(39);
  const name = kit.say(str(p, 'name')).toUpperCase(), words = kit.say(str(p, 'ring')).toUpperCase();
  const field = str(p, 'field', '#0b1e3f'), pale = str(p, 'star', '#f4e9d2'), S = 1024;
  const map = kit.paint(S, S, (g) => {
    const c = S / 2, k = S / 2;
    const chips = (n: number, colors: string[], big: number) => {
      for (let i = 0; i < n; i++) {
        const x = rnd() * S, y = rnd() * S, q = (0.25 + rnd() ** 2) * big, a = rnd() * 6.28;
        g.fillStyle = colors[Math.floor(rnd() * colors.length)];
        g.beginPath(); for (let j = 0; j < 5; j++) { const b = a + (j / 5) * 6.28, e = q * (0.6 + rnd() * 0.5); g.lineTo(x + Math.cos(b) * e, y + Math.sin(b) * e); } g.fill();
      }
    };
    g.fillStyle = field; g.fillRect(0, 0, S, S);
    chips(2600, ['#1c3f78', '#2a5a94', '#07132b', '#3a7f96', '#c9a55a', '#8fa6c4', '#123060'], 8);
    // The rim: gold words on plain midnight.
    g.lineWidth = k * 0.125; g.strokeStyle = '#071429'; g.beginPath(); g.arc(c, c, k * 0.895, 0, 6.29); g.stroke();
    g.fillStyle = '#f3cd77'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (words !== '') {
      const ring = `${words}  ✦  `; let px = k * 0.085; const f = () => { g.font = `700 ${px}px "Cover Cinzel", Georgia, serif`; };
      f(); const all = 6.283 * k * 0.895; const reps = Math.max(1, Math.round(all / (g.measureText(ring).width * 1.12)));
      const text = [...ring.repeat(reps)], wide = () => text.reduce((s, ch) => s + g.measureText(ch).width, 0);
      const fit = all / (wide() * 1.06); if (fit < 1) { px *= fit; f(); }
      const slack = (all - wide()) / text.length; let a = Math.PI; // begins at the far side, reads round
      for (const ch of text) { const cw = g.measureText(ch).width + slack; a += cw / 2 / (k * 0.895); g.save(); g.translate(c + Math.cos(a) * k * 0.895, c + Math.sin(a) * k * 0.895); g.rotate(a + Math.PI / 2); g.fillText(ch, 0, 0); g.restore(); a += cw / 2 / (k * 0.895); }
    }
    g.save(); g.beginPath(); starShape(7, R * k, ri * k).forEach((v) => g.lineTo(c + v.x, c - v.y)); g.closePath(); g.clip();
    g.fillStyle = pale; g.fillRect(0, 0, S, S);
    chips(2200, ['#e2cfa4', '#fffaf0', '#4FBDB4', '#c9a55a', '#d9c7a8', '#8fb8b6'], 7);
    g.restore();
    // The name, and an anchor under it.
    const face = (q: number) => { g.font = `400 ${q}px "Cover Anton", Impact, sans-serif`; };
    let px = k * 0.34; face(px); px *= Math.min(1, (k * 0.98) / Math.max(1, g.measureText(name).width)); face(px);
    g.fillStyle = '#0a1c3a'; g.fillText(name, c, c - k * 0.06);
    g.strokeStyle = '#0a1c3a'; g.lineWidth = k * 0.026; g.lineCap = 'round';
    g.save(); g.translate(c, c + k * 0.33); const a = k * 0.12;
    g.beginPath(); g.arc(0, -a, a * 0.26, 0, 6.29); g.moveTo(0, -a * 0.74); g.lineTo(0, a); g.moveTo(-a * 0.5, -a * 0.36); g.lineTo(a * 0.5, -a * 0.36);
    g.moveTo(-a * 0.95, a * 0.2); g.quadraticCurveTo(-a * 0.75, a, 0, a); g.quadraticCurveTo(a * 0.75, a, a * 0.95, a * 0.2); g.stroke(); g.restore();
  });
  const top = kit.own(new THREE.MeshPhysicalMaterial({ map, roughness: 0.55, clearcoat: 0.16, clearcoatRoughness: 0.2, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.22 }));
  const brass = gilt(kit), object = new THREE.Group(), y = 0.012;
  const disc = new THREE.Mesh(kit.own(new THREE.CircleGeometry(r, 96)), top); disc.rotation.x = -Math.PI / 2; disc.position.y = y; disc.renderOrder = 3;
  const bag = new Bag(kit), flat = place(0, y, 0, -Math.PI / 2);
  bag.add(brass, new THREE.LatheGeometry([[r - 0.006, y - 0.006], [r - 0.004, y + 0.004], [r + 0.004, y + 0.006], [r + 0.012, y + 0.003], [r + 0.020, 0]].map(([a, b]) => new THREE.Vector2(a, b)), 96));
  bag.add(brass, new THREE.TorusGeometry(r * 0.832, 0.0024, 6, 96), flat);
  const out = new THREE.Shape(starShape(7, R * r, ri * r)); out.holes.push(new THREE.Path(starShape(7, R * r - 0.011, ri * r - 0.0055).reverse()));
  bag.add(brass, plate(out, 0.004, 0.006, 0.0015), flat);
  bag.into(object).forEach((m) => { m.renderOrder = 3; });
  const shine = new THREE.Mesh(kit.own(new THREE.CircleGeometry(r, 64)), kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true, uniforms: { uS: { value: 9 } },
    vertexShader: `varying vec2 vP; ${CLIP_VERT_PARS}\nvoid main(){ vP = uv * 2. - 1.; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; ${CLIP_VERT}\n}`,
    fragmentShader: '#include <clipping_planes_pars_fragment>\nuniform float uS; varying vec2 vP; void main(){\n#include <clipping_planes_fragment>\n float g = exp(-pow((vP.x + vP.y * .5 - uS) * 5., 2.)) * .7; gl_FragColor = vec4(vec3(1., .94, .78) * g, g); }',
  })));
  shine.rotation.x = -Math.PI / 2; shine.position.y = y + 0.005; shine.renderOrder = 4;
  object.add(disc, shine, shadow(kit, r * 2.5, r * 2.5, 0.6));
  return { object, height: 0.03, tick(t, clock) { shine.material.uniforms.uS.value = t < 8 ? (t - 0.5) * 2.6 - 1.6 : ((clock % 7) - 1) * 1.8 - 1.6; } };
};

/** Cameras going off at both sides: a volley as the scene completes, then one now and then. params: count, power. */
export const flashes: PieceBuilder = (kit, { params: p }) => {
  const n = Math.round(num(p, 'count', 16, 2, 40)), rnd = seeded(11), geo = kit.own(new THREE.InstancedBufferGeometry());
  const q = new THREE.PlaneGeometry(1, 1); geo.index = q.index; geo.setAttribute('position', q.getAttribute('position')); geo.instanceCount = n;
  const at = new Float32Array(n * 3), when = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1;
    // Where nothing stands before them: over the cases, or low beside their legs.
    at.set([s * (0.42 + rnd() * 0.6), i % 5 < 3 ? 1.52 + rnd() * 0.34 : 0.22 + rnd() * 0.25, -0.62 + rnd() * 0.12], i * 3);
    when.set([(i / n) * 1.5 + rnd() * 0.1, rnd()], i * 2);
  }
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 3)); geo.setAttribute('aWhen', new THREE.InstancedBufferAttribute(when, 2));
  const mat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true, uniforms: { uT: { value: 0 }, uClock: { value: 0 }, uPower: { value: num(p, 'power', 1, 0, 1) } },
    vertexShader: `attribute vec3 aAt; attribute vec2 aWhen; uniform float uT, uClock; varying vec2 vP; varying float vOn; ${CLIP_VERT_PARS}
      float pop(float t){ return t < 0. ? 0. : exp(-t * 6.); }
      void main(){
        float a = pop(uT - aWhen.x), c = 7. + aWhen.y * 9.;
        float b = uT > 3. ? pop(mod(uClock + aWhen.y * 40., c)) * .8 : 0.;
        vOn = max(a, b); vP = position.xy * 2.;
        vec4 mv = modelViewMatrix * vec4(aAt, 1.); mv.xy += position.xy * (.25 + (.7 + .5 * aWhen.y) * vOn);
        gl_Position = projectionMatrix * mv; if (vOn < .02) gl_Position = vec4(2., 2., 2., 1.); ${CLIP_VERT}
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform float uPower; varying vec2 vP; varying float vOn;
      void main(){
        #include <clipping_planes_fragment>
        float r = length(vP), e = max(0., 1. - r);
        float g = pow(e, 7.) * 2.4 + pow(e, 2.2) * .22;
        g += e * e * (exp(-abs(vP.y) * 70.) * .8 + exp(-abs(vP.x) * 90.) * .45);
        g = min(1., g * vOn * uPower * 1.3); gl_FragColor = vec4(vec3(.94, .97, 1.) * g, g);
      }`,
  }));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10;
  const object = new THREE.Group(); object.add(mesh);
  return { object, height: 0.1, tick(t, clock) { mat.uniforms.uT.value = t; mat.uniforms.uClock.value = clock; } };
};

/**
 * Gold foil fired from two points behind the guest, fluttering down over the whole scene, once.
 * Not metal: in a dark room metal foil turns to black specks. Each leaf flashes as it turns.
 * params: count, spread (half width, m), height (m), colors by the event: accent, accent2.
 */
export const foil: PieceBuilder = (kit, { params: p }) => {
  const n = Math.round(num(p, 'count', 170, 10, 400)), x0 = num(p, 'spread', 0.85, 0, 3), top = num(p, 'height', 2.6, 0.5, 4), rnd = seeded(87);
  const geo = kit.own(new THREE.InstancedBufferGeometry()), q = new THREE.PlaneGeometry(0.023, 0.036);
  geo.index = q.index; geo.setAttribute('position', q.getAttribute('position')); geo.instanceCount = n;
  const a = new Float32Array(n * 4), b = new Float32Array(n * 4), col = new Float32Array(n * 3);
  const tints = ['#ffcf62', '#fff0bd', '#f2b13c', kit.accents[0], kit.accents[1]].map((c) => new THREE.Color(c));
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1;
    a.set([s * x0, (rnd() - 0.62) * 1.5 * s, (rnd() - 0.35) * 1.3, 0.72 + rnd() * 0.5], i * 4); // start x, drift x, drift z, how high
    b.set([rnd() * 0.35, 4 + rnd() * 7, rnd() * 6.28, 0.34 + rnd() * 0.3], i * 4); // delay, spin, phase, fall speed
    tints[i % 9 === 0 ? 4 : i % 4].toArray(col, i * 3);
  }
  geo.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4)); geo.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4)); geo.setAttribute('aC', new THREE.InstancedBufferAttribute(col, 3));
  const mat = kit.own(new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, clipping: true, toneMapped: false, uniforms: { uT: { value: 0 }, uTop: { value: top } },
    vertexShader: `attribute vec4 aA, aB; attribute vec3 aC; uniform float uT, uTop; varying vec3 vC; ${CLIP_VERT_PARS}
      void main(){
        float t = max(0., uT - aB.x), up = 1. - exp(-t * 3.6), fall = max(0., t - .55);
        float y = .5 + (uTop * aA.w - .5) * up - aB.w * fall * (1. + .12 * fall);
        vec3 c = vec3(aA.x * (1. - .25 * up) + aA.y * up + sin(t * 2.3 + aB.z) * .05 * fall, y, -.45 + aA.z * up + cos(t * 1.9 + aB.z) * .04 * fall);
        float r = aB.y * t + aB.z, s = aB.y * .6 * t + aB.z * 2.;
        vec3 q = position; q.yz = mat2(cos(r), sin(r), -sin(r), cos(r)) * q.yz; q.xz = mat2(cos(s), sin(s), -sin(s), cos(s)) * q.xz;
        float face = abs(cos(r) * cos(s));
        vC = aC * (.5 + .5 * face) + vec3(1., .95, .8) * pow(face, 18.) * .8;
        vec4 mv = modelViewMatrix * vec4(c + q * step(.001, t) * step(.004, y), 1.);
        gl_Position = projectionMatrix * mv; ${CLIP_VERT}
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      varying vec3 vC; void main(){
        #include <clipping_planes_fragment>
        gl_FragColor = vec4(min(vC, vec3(1.)), 1.);
        #include <colorspace_fragment>
      }`,
  }));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 11;
  const object = new THREE.Group(); object.add(mesh);
  return { object, height: 0.1, tick(t) { mesh.visible = t > 0 && t < 9; mat.uniforms.uT.value = t; } };
};
