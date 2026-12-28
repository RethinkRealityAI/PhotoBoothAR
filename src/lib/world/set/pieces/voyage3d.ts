/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Bon Voyage" in solid 3D (public/ar-sets/bon-voyage-3d): no sea and no floor
 * art, only things standing on the real floor. Luggage drops into a pile, a
 * ship sails round a turning globe, a steamer trunk opens and the ports of the
 * journey grow out of it, a paper plane circles the guests.
 */
import * as THREE from 'three';
import { mergeBufferGeometries } from 'three-stdlib';
import { bounceOut, easeInOut, easeOut, num, oneOf, overshoot, ramp, str, type PieceParams } from '../../arSet';
import { resolveSceneImageUrl } from '../../../sceneThemes';
import type { PieceBuilder } from '../build';
import { Bulbs, CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND, TYPE_FONTS, type SetKit } from '../kit';
import { shadow } from './basics';
import { bookPieces } from './book';
import { floodlight } from './voyageFleet';
import { popLetters, type Pop } from './voyageShared';

/** One entry of a list in the set file, e.g. a suitcase. Broken ones are left out. */
const entries = (p: PieceParams, key: string, max: number): PieceParams[] => {
  const v = p[key];
  return Array.isArray(v) ? v.filter((x): x is PieceParams => typeof x === 'object' && x !== null && !Array.isArray(x)).slice(0, max) : [];
};

const load = (kit: SetKit, src: unknown, height: number) => {
  const url = resolveSceneImageUrl(src);
  if (!url || !/\.glb$/i.test(url)) throw new Error('model without a src');
  return kit.model(url, height);
};
/** A model given by its width: what must fit is how wide it stands. */
async function loadWide(kit: SetKit, src: unknown, width: number) {
  const probe = await load(kit, src, 1);
  const h = width / probe.w;
  return { ...(await load(kit, src, h)), h };
}

/**
 * Scanned leather and brass read too dark in a room with nothing to mirror:
 * a little of their own colour comes back as light, and metal is calmed.
 */
function warm(root: THREE.Object3D, light: number, metal: number): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m?.map) return;
    m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = m.map; m.emissiveIntensity = light; m.metalness = metal;
    m.forceSinglePass = true; // two-sided and in the see-through list, three would draw it twice
  });
}

/* ── Luggage ────────────────────────────────────────────────────────── */

/**
 * A pile that builds itself: each one falls, lands with a thump on the one
 * below and rocks still. params: cases[] ({ src, width, turn, x, z }), lowest
 * first; every (s between two).
 */
const luggage: PieceBuilder = async (kit, { params: p }) => {
  const list = entries(p, 'cases', 6), every = num(p, 'every', 0.38, 0, 3), object = new THREE.Group();
  if (list.length === 0) throw new Error('luggage without cases');
  const made = await Promise.all(list.map((c) => loadWide(kit, c.src, num(c, 'width', 0.5, 0.05, 2))));
  let y = 0;
  const cases = made.map((m, i) => {
    const c = list[i], at = new THREE.Group();
    warm(m.group, 0.2, 0.75);
    at.position.set(num(c, 'x', 0, -1, 1), y, num(c, 'z', 0, -1, 1));
    at.rotation.y = THREE.MathUtils.degToRad(num(c, 'turn', 0));
    at.add(m.group); object.add(at);
    const one = { at, home: y, h: m.h };
    // It darkens the lid it stands on, as it darkens the floor.
    const under = shadow(kit, m.w * 1.22, m.d * 1.22, i === 0 ? 0.7 : 0.55);
    under.position.set(at.position.x, y + (i === 0 ? 0.003 : 0.002), at.position.z); under.rotation.z = at.rotation.y; under.renderOrder = i === 0 ? 0 : 6;
    object.add(under);
    y += m.h * 0.985;
    return { ...one, under };
  });
  return {
    object, height: y,
    tick(t) {
      cases.forEach((c, i) => {
        const own = t - i * every, fall = 0.62, u = ramp(own, fall);
        c.at.visible = own >= 0;
        c.at.position.y = c.home + 1.9 * (1 - bounceOut(u));
        // Lands on one edge, then settles; the ones below feel it.
        const since = own - fall * 0.36, rock = since > 0 ? Math.exp(-since * 5) * Math.cos(since * 17) : 1;
        c.at.rotation.z = (i % 2 ? -1 : 1) * 0.09 * (own > 3 ? 0 : rock);
        let press = 0;
        for (let k = i; k < cases.length; k++) { const s = t - k * every - fall * 0.36; if (s > 0 && s < 1) press += Math.exp(-s * 9) * Math.sin(s * 26) * 0.045; }
        c.at.scale.y = 1 - press;
        (c.under.material as THREE.MeshBasicMaterial).opacity = easeOut(u);
      });
    },
  };
};

/* ── Globe and ship ─────────────────────────────────────────────────── */

/**
 * The world as an old library globe has it: an enamelled sea with gold lines,
 * the countries standing up out of it in paper colours. The land is the real
 * one the Wanderwall map draws (public/wanderwall/land.bin: "BLND", four
 * counts, then lat/lng and country per point, triangles, coast edges).
 */
async function antiqueEarth(kit: SetKit, R: number): Promise<THREE.Group> {
  const r = await fetch('/wanderwall/land.bin'), buf = await r.arrayBuffer(), dv = new DataView(buf);
  if (!r.ok || dv.getUint32(0, true) !== 0x444e4c42) throw new Error('no land for the globe');
  const nV = dv.getUint32(8, true), nI = dv.getUint32(12, true), nE = dv.getUint32(16, true), pad = (n: number) => (n + 3) & ~3;
  let o = 20;
  const ll = new Int16Array(buf, o, nV * 2); o += nV * 4;
  const cc = new Uint8Array(buf, o, nV); o += pad(nV);
  const tri = new Uint16Array(buf, o, nI); o += pad(nI * 2);
  const coast = new Int16Array(buf, o, nE * 4);
  const top = R * 1.022, low = R * 0.995, V = nV + nE * 4;
  const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), col = new Float32Array(V * 3), idx = new Uint32Array(nI + nE * 6);
  const at = (lat: number, lng: number, out: THREE.Vector3) => { const p = (lat / 180) * (Math.PI / 180), l = (lng / 180) * (Math.PI / 180); return out.set(Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)); };
  const inks = ['#f0d9a4', '#e6b978', '#dfa07a', '#c9c48c', '#ecc9a2', '#d8b46a', '#e9cf8e'].map((c) => new THREE.Color(c)), ice = new THREE.Color('#fbf6e8'), wall = new THREE.Color('#9a6526'), c = new THREE.Color();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const put = (i: number, v: THREE.Vector3, r2: number, m: THREE.Vector3, k: THREE.Color) => { pos.set([v.x * r2, v.y * r2, v.z * r2], i * 3); nor.set([m.x, m.y, m.z], i * 3); col.set([k.r, k.g, k.b], i * 3); };
  for (let i = 0; i < nV; i++) { at(ll[i * 2], ll[i * 2 + 1], a); put(i, a, top, a, c.copy(inks[(cc[i] * 5) % inks.length]).lerp(ice, THREE.MathUtils.smoothstep(Math.abs(a.y), 0.86, 0.93))); }
  // Every triangle must face out, or the light sees its back.
  for (let i = 0; i < nI; i += 3) {
    const [p, q, s] = [tri[i], tri[i + 1], tri[i + 2]];
    a.fromArray(pos, q * 3).sub(n.fromArray(pos, p * 3)); b.fromArray(pos, s * 3).sub(n);
    const out = a.cross(b).dot(n) >= 0; idx.set(out ? [p, q, s] : [p, s, q], i);
  }
  for (let e = 0; e < nE; e++) {
    at(coast[e * 4], coast[e * 4 + 1], a); at(coast[e * 4 + 2], coast[e * 4 + 3], b); n.copy(b).sub(a).cross(a).normalize();
    const k = nV + e * 4;
    put(k, a, low, n, wall); put(k + 1, b, low, n, wall); put(k + 2, b, top, n, wall); put(k + 3, a, top, n, wall);
    idx.set([k, k + 1, k + 2, k, k + 2, k + 3], nI + e * 6);
  }
  const g = kit.own(new THREE.BufferGeometry());
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const land = new THREE.Mesh(g, kit.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide, forceSinglePass: true })));
  const chart = kit.paint(1024, 512, (x, w, h) => {
    const sea = x.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#0d4a5c'); sea.addColorStop(0.5, '#0f6a78'); sea.addColorStop(1, '#0d4a5c'); x.fillStyle = sea; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(240,205,130,.42)';
    for (let i = 0; i <= 24; i++) x.fillRect((i / 24) * w - 0.8, h * 0.06, 1.6, h * 0.88);
    for (let i = 1; i < 12; i++) x.fillRect(0, (i / 12) * h - (i === 6 ? 1.6 : 0.8), w, i === 6 ? 3.2 : 1.6);
  });
  const sea = new THREE.Mesh(kit.own(new THREE.SphereGeometry(R, 48, 32)), kit.own(new THREE.MeshPhysicalMaterial({ map: chart, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.2, emissive: '#ffffff', emissiveMap: chart, emissiveIntensity: 0.16 })));
  const earth = new THREE.Group(); earth.add(sea, land);
  earth.traverse((m) => { m.renderOrder = 3; });
  return earth;
}

/**
 * A globe on its stand, the ball turning in its ring (the model's node "ball"),
 * and a ship sailing round it through the air on a thread of light.
 * params: src, height, ship (src), orbit (m), length (of the ship, m), tilt (deg), lap (s).
 */
const globeShip: PieceBuilder = async (kit, { params: p }) => {
  const H = num(p, 'height', 1.3, 0.2, 3), R = num(p, 'orbit', 0.4, 0.1, 2), L = num(p, 'length', 0.28, 0.05, 1), lap = num(p, 'lap', 15, 3, 200);
  const { group, w, d } = await load(kit, p.src, H);
  warm(group, 0.16, 0.8);
  group.traverse((o) => { o.renderOrder = 3; });
  const ball = group.getObjectByName('ball'), axis = new THREE.Vector3(0.3, 0.955, 0).normalize();
  // The model's node only says where the ball hangs; its scale is the radius.
  if (!ball) throw new Error('globe without a node "ball"');
  const earth = await antiqueEarth(kit, 1);
  earth.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis); ball.add(earth);
  const object = new THREE.Group(); object.add(group, shadow(kit, w * 0.9, d * 0.9, 0.55));
  group.updateMatrixWorld(true); const mid = new THREE.Vector3().setFromMatrixPosition(ball.matrixWorld);

  const sail = new THREE.Group(); sail.position.copy(mid); sail.rotation.set(THREE.MathUtils.degToRad(9), 0, THREE.MathUtils.degToRad(num(p, 'tilt', 16, -60, 60)));
  const hull = new THREE.Group(), boat = await loadWide(kit, p.ship, L);
  const level = floodlight(boat.group, { up: 0, fill: 0.34, windows: 1.1, dark: 0.12, glass: -0.8, reach: 1, color: '#ffc27a' });
  boat.group.traverse((o) => { o.renderOrder = 6; });
  const stops = [[0.485, 0.40], [0.27, 0.99], [-0.31, 1.06], [-0.485, 0.50]].map(([x, y]) => new THREE.Vector3(x * L, y * boat.h, 0)), lamps: THREE.Vector3[] = [];
  for (let s = 0; s < 3; s++) for (let i = 0; i < [5, 9, 5][s]; i++) lamps.push(stops[s].clone().lerp(stops[s + 1], i / [5, 9, 5][s]));
  const lights = new Bulbs(kit, lamps, { r: 0.0026, halo: 0.034, tint: '#ffe0a8', power: 0.85 });
  hull.add(boat.group, lights.group); sail.add(hull); object.add(sail);
  // The thread: brightest at the stern, gone two thirds of the way round.
  const thread = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true, uniforms: { uHead: { value: 0 }, uOn: { value: 0 }, uC: { value: new THREE.Color('#ffd58a') } },
    vertexShader: `varying vec2 vQ; ${CLIP_VERT_PARS}\nvoid main(){ vQ = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; ${CLIP_VERT}\n}`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform float uHead, uOn; uniform vec3 uC; varying vec2 vQ;
      void main(){
        #include <clipping_planes_fragment>
        float back = fract(vQ.x - uHead), k = pow(max(0., 1. - back / .8), 1.5) * uOn; // it sails toward smaller angles: what lies behind is larger
        vec3 c = mix(uC, vec3(1., .97, .88), k * k) * k; gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
      }`,
  }));
  const ring = new THREE.Mesh(kit.own(new THREE.TorusGeometry(R, 0.0032, 6, 128).rotateX(Math.PI / 2)), thread);
  ring.position.y = 0.012; ring.renderOrder = 5; sail.add(ring);
  return {
    object, height: H,
    tick(t, clock) {
      const life = t < 1000 ? t : 60, wind = 7 * (1 - easeOut(ramp(life, 2.4))); // set spinning by a hand as it lands
      ball.quaternion.setFromAxisAngle(axis, clock * 0.32 - wind - 0.7);
      const out = easeInOut(ramp(life - 0.7, 1.1)), a = 2.4 - (clock / lap) * Math.PI * 2 + (1 - out) * 3;
      hull.visible = life > 0.7; hull.scale.setScalar(Math.max(0.001, overshoot(ramp(life - 0.7, 0.9), 1.2)));
      hull.position.set(Math.cos(a) * R, Math.sin(clock * 1.5) * 0.006, Math.sin(a) * R);
      hull.rotation.set(Math.sin(clock * 0.9) * 0.03, Math.PI / 2 - a, Math.sin(clock * 1.25) * 0.035);
      // The torus counts its angle from +x, and after lying down toward +z.
      thread.uniforms.uHead.value = ((a / (Math.PI * 2)) % 1 + 1) % 1; thread.uniforms.uOn.value = out;
      level.value = 0.5 + 0.5 * out; lights.set((i) => out * (0.72 + 0.28 * Math.sin(clock * 3 - i * 0.7)));
    },
  };
};

/* ── The trunk and its ports ────────────────────────────────────────── */

/**
 * A steamer trunk that lands shut, throws its lid open (the model's node "lid",
 * whose own middle is the hinge) and lets the ports grow out of its light.
 * params: src, width, open (s), ports[] ({ src, height, x, y, z, turn, wait, glass, windows, fill }),
 * y counted from the rim.
 */
const portTrunk: PieceBuilder = async (kit, { params: p }) => {
  const W = num(p, 'width', 0.72, 0.2, 2), openAt = num(p, 'open', 0.9, 0, 10), list = entries(p, 'ports', 8);
  const trunk = await loadWide(kit, p.src, W), rim = trunk.h * 0.411;
  warm(trunk.group, 0.2, 0.75);
  const lid = trunk.group.getObjectByName('lid');
  trunk.group.traverse((o) => { o.renderOrder = 2; });
  const object = new THREE.Group(), box = new THREE.Group();
  box.add(trunk.group); object.add(box);
  const under = shadow(kit, W * 1.3, trunk.d * 1.15, 0.7); under.position.z = 0.02; object.add(under);
  // Light held inside: a bed of it at the rim, and what it throws up behind the ports.
  const bed = kit.glow('#ffb24d', W * 1.25, trunk.d * 1.1, 0); bed.rotation.x = -Math.PI / 2; bed.position.set(0, rim * 0.82, 0.03); bed.renderOrder = 3;
  const rays = kit.glow('#ffb765', W * 2.3, 1.9, 0); rays.position.set(0, rim + 0.42, -0.1); rays.renderOrder = 1;
  const lamp = new THREE.PointLight('#ffb765', 0, 1.6, 1.4); lamp.position.set(0, rim + 0.12, 0.2);
  object.add(bed, rays, lamp);
  const ports = await Promise.all(list.map(async (c, i) => {
    const h = num(c, 'height', 0.5, 0.05, 2), m = await load(kit, c.src, h), at = new THREE.Group();
    const level = floodlight(m.group, { up: num(c, 'up', 0.55, 0, 6), fill: num(c, 'fill', 0.16, 0, 3), windows: num(c, 'windows', 0, 0, 6), glass: num(c, 'glass', 0, -2, 6), reach: num(c, 'reach', 0.75, 0.02, 4), color: '#ffb45e' });
    m.group.traverse((o) => { o.renderOrder = 4; });
    at.position.set(num(c, 'x', 0, -1, 1), 0, num(c, 'z', 0, -1, 1)); at.rotation.y = THREE.MathUtils.degToRad(num(c, 'turn', 0));
    at.add(m.group); object.add(at);
    return { at, level, y: rim + num(c, 'y', 0, -1, 2), wait: num(c, 'wait', i * 0.2, 0, 10) };
  }));
  const sparks = await bookPieces.bookSparks(kit, { type: 'bookSparks', at: [0, 0, 0], turn: 0, tilt: 0, size: 1, in: 'none', delay: 0, dur: 1, idle: 'still', front: false, params: { count: num(p, 'sparks', 60, 1, 200), height: 0.5, to: [-0.12, 1.15, 0.12] } });
  sparks.object.position.set(0, rim * 0.6, 0); object.add(sparks.object);
  const SHUT = 1.44;
  return {
    object, height: rim + 1,
    tick(t, clock, dt) {
      const fall = 0.7, land = t - fall * 0.36;
      box.position.y = 1.9 * (1 - bounceOut(ramp(t, fall)));
      box.rotation.z = land > 0 && land < 2 ? Math.exp(-land * 5) * Math.sin(land * 18) * 0.05 : 0;
      (under.material as THREE.MeshBasicMaterial).opacity = easeOut(ramp(t, fall));
      const own = t - openAt, lift = overshoot(ramp(own, 0.75), 1.3);
      // Something inside wants out: it knocks twice first.
      const knock = own < 0 && own > -0.4 ? Math.abs(Math.sin(own * 15.7)) * 0.06 : 0;
      if (lid) lid.rotation.x = SHUT * (1 - lift) - knock;
      const on = easeOut(ramp(own - 0.08, 0.6)), flare = own > 0 && own < 4 ? 0.6 * Math.exp(-Math.max(0, own - 0.35) * 2) : 0, life = 0.95 + 0.05 * Math.sin(clock * 2.3);
      bed.material.uniforms.uPower.value = on * (0.85 + flare) * life; rays.material.uniforms.uPower.value = on * (0.36 + flare * 0.7) * life;
      lamp.intensity = on * (0.75 + flare * 2) * life;
      for (const c of ports) {
        const mine = own - 0.28 - c.wait, u = ramp(mine, 0.85), s = overshoot(u, 1.25);
        c.at.visible = mine > 0; c.at.scale.setScalar(Math.max(0.001, 0.12 + 0.88 * s));
        c.at.position.y = rim * 0.3 + (c.y - rim * 0.3) * s;
        c.level.value = easeInOut(ramp(mine - 0.4, 0.8)) + (mine > 0.5 && mine < 3 ? 0.7 * Math.exp(-(mine - 0.5) * 3) : 0);
      }
      sparks.object.visible = own > 0; sparks.tick?.(own, clock, dt);
    },
  };
};

/* ── The paper plane ────────────────────────────────────────────────── */

/** Folded paper, nose toward +z, `L` metres long. Each panel is a thin solid, so every fold has an edge. */
function dart(L: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], th = 0.0035;
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x * L, y * L, z * L);
  /** `edge` = the two corners the striped border runs along. */
  const panel = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, edge: [THREE.Vector3, THREE.Vector3] | null) => {
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize().multiplyScalar(th / 2), dir = edge ? edge[1].clone().sub(edge[0]).normalize() : null;
    const put = (q: THREE.Vector3, off: number) => {
      pos.push(q.x + n.x * off, q.y + n.y * off, q.z + n.z * off);
      if (!edge || !dir) { uv.push(0.6, q.z / L); return; }
      const r = q.clone().sub(edge[0]), s = r.dot(dir); uv.push(r.addScaledVector(dir, -s).length() / (L * 0.5), s / L);
    };
    for (const q of [a, b, c]) put(q, 1);
    for (const q of [a, c, b]) put(q, -1);
    for (const [q, r] of [[a, b], [b, c], [c, a]]) { put(q, 1); put(q, -1); put(r, 1); put(r, 1); put(q, -1); put(r, -1); }
  };
  for (const s of [-1, 1]) {
    const nose = V(0, 0, 0.55), keel = V(0, -0.2, -0.42), root = V(s * 0.022, 0.012, -0.45), tip = V(s * 0.36, 0.085, -0.45);
    const flip = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, e: [THREE.Vector3, THREE.Vector3] | null) => (s > 0 ? panel(a, b, c, e) : panel(a, c, b, e));
    flip(nose, keel, root, null);
    flip(nose, root, tip, [nose, tip]);
    // The first fold, lying on the wing.
    flip(V(s * 0.004, 0.012, 0.5), V(s * 0.026, 0.021, -0.12), V(s * 0.2, 0.062, -0.12), null);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/**
 * A paper plane that shoots out of the trunk and circles the guests for good:
 * past their knees in front, over their shoulders behind, so it never crosses a
 * face. Its ribbon follows. It changes layer beside the guests, where nobody can see it.
 * params: length, path[] ([x, y, z], first = where it starts, last = the back of
 * the circle), loop ({ x, z, rx, rz, y, up }), speed, slow (m/s), ribbon, ribbon2.
 */
const paperPlane: PieceBuilder = (kit, { params: p }) => {
  const L = num(p, 'length', 0.32, 0.05, 1), fast = num(p, 'speed', 1.6, 0.1, 6), slow = num(p, 'slow', 0.5, 0.05, 4), tail = num(p, 'tail', 1.5, 0.1, 5);
  const pts = (Array.isArray(p.path) ? p.path : []).filter((r): r is number[] => Array.isArray(r) && r.length === 3 && r.every((n) => typeof n === 'number')).slice(0, 24).map((r) => new THREE.Vector3(r[0], r[1], r[2]));
  if (pts.length < 3) throw new Error('paperPlane without a path');
  const lp = (typeof p.loop === 'object' && p.loop !== null ? p.loop : {}) as PieceParams;
  const cx = num(lp, 'x', 0), cz = num(lp, 'z', 0), rx = num(lp, 'rx', 0.75, 0.1, 3), rz = num(lp, 'rz', 0.4, 0.1, 3), cy = num(lp, 'y', 2.1), up = num(lp, 'up', 0.08);
  const onLoop = (a: number, out: THREE.Vector3) => out.set(cx + rx * Math.sin(a), cy + up * (1 - Math.cos(a)), cz - rz * Math.cos(a));
  const curve = new THREE.CatmullRomCurve3([...pts, onLoop(0, new THREE.Vector3())], false, 'centripetal'), len = curve.getLength();
  const table = curve.getSpacedPoints(500), lap = 2 * Math.PI * Math.sqrt((rx * rx + rz * rz) / 2);
  const at = (d: number, out: THREE.Vector3) => {
    if (d >= len) return onLoop(((d - len) / lap) * Math.PI * 2, out);
    const k = (Math.max(0, d) / len) * 500, i = Math.min(499, Math.floor(k));
    return out.copy(table[i]).lerp(table[i + 1], k - i);
  };
  /** How far it has flown: a quick start, once round fast, then it glides. */
  const flown = (s: number) => {
    if (s <= 0) return 0;
    const t1 = (len * 0.86) / fast + 0.25, d = s < 0.5 ? fast * s * s : fast * (s - 0.25);
    return s < t1 ? d : fast * (t1 - 0.25) + slow * (s - t1) + (fast - slow) * 0.8 * (1 - Math.exp(-(s - t1) / 0.8));
  };
  const paper = kit.paint(256, 1024, (g, w, h) => {
    g.fillStyle = '#fbf8f0'; g.fillRect(0, 0, w, h);
    const band = w * 0.125, one = h / 22;
    for (let i = -1; i < 23; i++) { // the slanting red and blue of an airmail letter
      g.fillStyle = i % 2 ? '#c8202c' : '#1f4fa3'; g.beginPath();
      g.moveTo(0, i * one); g.lineTo(band, i * one + one * 0.5); g.lineTo(band, i * one + one); g.lineTo(0, i * one + one * 0.5); g.fill();
    }
    g.fillStyle = 'rgba(60,80,120,.16)'; g.fillRect(band * 1.35, 0, 2, h);
  });
  const mat = kit.own(new THREE.MeshStandardMaterial({ map: paper, roughness: 0.92, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: paper, emissiveIntensity: 0.5, forceSinglePass: true }));
  const craft = new THREE.Mesh(kit.own(dart(L)), mat); craft.frustumCulled = false;

  const N = 84, geo = kit.own(new THREE.BufferGeometry()), P = new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage), Q = new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const u = new Float32Array(N * 4), idx: number[] = [];
  for (let i = 0; i < N; i++) { u.set([i / (N - 1), 0, i / (N - 1), 1], i * 4); if (i < N - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  geo.setAttribute('position', P); geo.setAttribute('normal', Q); geo.setAttribute('uv', new THREE.BufferAttribute(u, 2)); geo.setIndex(idx);
  const satin = (front: number) => {
    const m = new THREE.Mesh(geo, kit.own(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uA: { value: new THREE.Color(kit.color(str(p, 'ribbon', '#ffe3a1'))) }, uB: { value: new THREE.Color(kit.color(str(p, 'ribbon2', '#d79a2c'))) }, uFront: { value: front } },
      vertexShader: 'varying vec2 vQ; varying vec3 vN, vE; varying float vZ; void main(){ vQ = uv; vZ = position.z; vN = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.); vE = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform vec3 uA, uB; uniform float uFront; varying vec2 vQ; varying vec3 vN, vE; varying float vZ;
        void main(){
          if ((vZ > .02) != (uFront > .5)) discard;
          float f = abs(dot(normalize(vN), normalize(vE))), e = smoothstep(0., .1, vQ.y) * smoothstep(1., .9, vQ.y);
          vec3 c = mix(uB, uA, e) * (.66 + .4 * f) + vec3(1., .95, .8) * pow(f, 14.) * .4;
          gl_FragColor = vec4(min(c, vec3(1.)), smoothstep(1., .45, vQ.x) * smoothstep(0., .03, vQ.x));
        }`,
    })));
    m.frustumCulled = false; m.renderOrder = 11; return m;
  };
  const back = satin(0), near = satin(1), object = new THREE.Group();
  object.add(craft, back, near);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), rise = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4(), bank = new THREE.Quaternion();
  return {
    object, height: 0.3,
    tick(t, clock) {
      const s = t < 1000 ? t : 60 + clock, d = flown(s);
      near.renderOrder = 72; // the other half stays with what is behind the guests
      at(d, a); at(d + 0.05, b); at(d + 0.22, c);
      dir.copy(b).sub(a).normalize(); c.sub(b).normalize();
      const turn = dir.x * c.z - dir.z * c.x; // which way it bends: it leans into it
      m.lookAt(b, a, UP); craft.quaternion.setFromRotationMatrix(m).multiply(bank.setFromAxisAngle(b.set(0, 0, 1), THREE.MathUtils.clamp(turn * 3.2, -0.75, 0.75) + Math.sin(clock * 1.9) * 0.05));
      craft.position.copy(a); craft.position.y += Math.sin(clock * 1.7) * 0.012; craft.scale.setScalar(0.25 + 0.75 * easeOut(ramp(s, 0.6)));
      craft.renderOrder = a.z > 0.02 ? 74 : 12;
      for (let i = 0; i < N; i++) {
        const q = i / (N - 1), back2 = Math.max(0, d - L * 0.42 - q * tail);
        at(back2, b); at(back2 + 0.03, c); dir.copy(c).sub(b).normalize();
        side.crossVectors(dir, UP).normalize(); rise.crossVectors(side, dir);
        const tw = 0.95 * Math.sin(back2 * 2.6 + clock * 0.9), wide = 0.0175 * (0.35 + 0.65 * Math.sin(Math.min(1, q * 2.2 + 0.18) * Math.PI / 2)) * (d > L * 0.42 ? 1 : 0);
        const wx = side.x * Math.sin(tw) + rise.x * Math.cos(tw), wy = side.y * Math.sin(tw) + rise.y * Math.cos(tw), wz = side.z * Math.sin(tw) + rise.z * Math.cos(tw);
        const sag = 0.035 * Math.sin(q * 9 - clock * 3.2) * q;
        for (let k = 0; k < 2; k++) {
          const v = k === 0 ? -wide : wide;
          P.setXYZ(i * 2 + k, b.x + wx * v, b.y + wy * v + sag, b.z + wz * v);
          Q.setXYZ(i * 2 + k, side.x * Math.cos(tw) - rise.x * Math.sin(tw), side.y * Math.cos(tw) - rise.y * Math.sin(tw), side.z * Math.cos(tw) - rise.z * Math.sin(tw));
        }
      }
      P.needsUpdate = true; Q.needsUpdate = true;
    },
  };
};

/* ── Words standing on the floor ────────────────────────────────────── */

/**
 * Solid letters standing in a row on the floor that pop up one by one, one
 * draw for the faces and one for the sides. params: text, font, height,
 * maxWidth, depth, color (faces), side (edges), step (s between letters), bow (m the ends come forward).
 */
const standingWords: PieceBuilder = async (kit, { params: p }) => {
  const text = kit.say(str(p, 'text', '{event}')), h = num(p, 'height', 0.12, 0.02, 1), maxWidth = num(p, 'maxWidth', 1.4, 0.1, 5), bow = num(p, 'bow', 0.06, -1, 1), step = num(p, 'step', 0.05, 0, 1);
  const face = kit.lamp(str(p, 'color', '#fff6df')), gold = kit.mat('gold', '#ffffff');
  gold.emissive.set('#b8741a'); gold.emissiveIntensity = 0.45; gold.roughness = 0.28;
  if (str(p, 'side') !== '') gold.color.set(kit.color(str(p, 'side')));
  const l = await kit.letters(text, oneOf(p, 'font', TYPE_FONTS, 'playfair'), face, gold, { height: h, maxWidth, depth: num(p, 'depth', h * 0.34, 0.005, 1), bevel: h * 0.03, tracking: 0.04 });
  const parts: [THREE.BufferGeometry[], THREE.BufferGeometry[]] = [[], []], sit = l.height * 0.02;
  l.glyphs.forEach((g, i) => {
    const x = g.position.x, z = bow * ((2 * x) / Math.max(0.1, l.width)) ** 2;
    const whole = g.geometry.index ? g.geometry.toNonIndexed() : g.geometry;
    for (const part of g.geometry.groups) {
      const one = new THREE.BufferGeometry(), n = part.count;
      for (const k of ['position', 'normal']) one.setAttribute(k, new THREE.BufferAttribute((whole.getAttribute(k).array as Float32Array).slice(part.start * 3, (part.start + n) * 3), 3));
      one.applyMatrix4(new THREE.Matrix4().makeTranslation(x, sit, z));
      one.setAttribute('aPop', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, v) => [x, 0, i][v % 3]), 3));
      parts[part.materialIndex === 1 ? 1 : 0].push(one);
    }
  });
  const pop: Pop = { uPop: { value: 99 }, uStep: { value: step } }, object = new THREE.Group();
  parts.forEach((list, i) => {
    const joined = list.length > 0 ? mergeBufferGeometries(list) : null;
    if (!joined) return;
    const m = new THREE.Mesh(kit.own(joined), popLetters(i === 0 ? face : gold, pop)); m.frustumCulled = false; m.renderOrder = 4; object.add(m);
  });
  const under = shadow(kit, l.width * 1.12, h * 1.9, 0.6); under.position.z = bow * 0.35; object.add(under);
  return { object, height: l.height, tick(t) { pop.uPop.value = t; (under.material as THREE.MeshBasicMaterial).opacity = easeOut(ramp(t, 0.5 + l.glyphs.length * step)); } };
};

export const voyage3dPieces: Record<string, PieceBuilder> = { luggage, globeShip, portTrunk, paperPlane, standingWords };
