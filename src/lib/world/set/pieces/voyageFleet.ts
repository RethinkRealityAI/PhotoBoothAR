/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What stands and sails on the "Bon Voyage" sea: ports on small islands that
 * break the surface, the cruise ship on its circle, small boats at anchor.
 */
import * as THREE from 'three';
import { easeInOut, entrancePose, flag, num, ramp, str } from '../../arSet';
import { resolveSceneImageUrl } from '../../../sceneThemes';
import type { PieceBuilder } from '../build';
import { Bulbs, CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND, type SetKit } from '../kit';
import { bearing, course, hornLight, rows, seeded } from './voyageShared';

/**
 * Evening light on a model of ours: warm floodlight from below, lamps on in
 * whatever its picture paints as a dark opening, and (glass towers) rooms lit
 * here and there. `level` is turned by the scene.
 */
function floodlight(group: THREE.Group, o: { up: number; fill: number; windows: number; dark?: number; glass: number; reach: number; color: string }): { value: number } {
  const level = { value: 1 };
  group.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uLevel: level, uWarm: { value: new THREE.Color(o.color) }, uUp: { value: o.up }, uFill: { value: o.fill },
        uWin: { value: o.windows }, uDark: { value: o.dark ?? 0.045 }, uGlass: { value: o.glass }, uReach: { value: o.reach },
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vHigh; varying vec3 vOwn;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHigh = (modelMatrix * vec4(position, 1.)).y; vOwn = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHigh; varying vec3 vOwn; uniform float uLevel, uUp, uFill, uWin, uGlass, uReach, uDark; uniform vec3 uWarm;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec3 k = diffuseColor.rgb; float lum = dot(k, vec3(.3, .59, .11));
            totalEmissiveRadiance += k * (uWarm * uUp * exp(-max(vHigh, 0.) / uReach) + uFill) * uLevel;
            totalEmissiveRadiance += uWarm * (1. - smoothstep(uDark * .3, uDark, lum)) * uWin * uLevel;
            if (uGlass < 0.) totalEmissiveRadiance += uWarm * smoothstep(.03, .10, k.b - k.r) * -uGlass * uLevel; // a ship: every band of glass
            if (uGlass > 0.) {
              vec3 cell = floor(vOwn * vec3(26., 20., 26.)); float h = fract(sin(dot(cell, vec3(12.99, 78.23, 37.7))) * 43758.5);
              vec2 in2 = abs(fract(vec2(vOwn.x * 26., vOwn.y * 20.)) - .5);
              float blue = smoothstep(.02, .10, k.b - k.r) * smoothstep(.42, .30, in2.x) * smoothstep(.40, .26, in2.y);
              totalEmissiveRadiance += uWarm * blue * step(.60, h) * (.4 + h) * uGlass * uLevel;
            }
          }`);
    };
    mat.customProgramCacheKey = () => 'voyage-flood';
  });
  return level;
}

const readModel = async (kit: SetKit, src: unknown, height: number) => {
  const url = resolveSceneImageUrl(src);
  if (!url || !/\.glb$/i.test(url)) throw new Error('model without a src');
  return kit.model(url, height);
};

/** A low island: wet sand, dry sand, then grass or paving. Uneven, so it never reads as a disc. */
function island(kit: SetKit, rx: number, rz: number, h: number, top: string, seed: number): THREE.Mesh {
  const rand = seeded(seed), ph = [rand() * 6, rand() * 6, rand() * 6, rand() * 6];
  const A = 72, K = [0, 0.45, 0.7, 0.8, 0.87, 0.93, 1, 1.1, 1.2];
  const wob = (a: number) => 1 + 0.045 * Math.sin(a * 3 + ph[0]) + 0.035 * Math.sin(a * 5 + ph[1]) + 0.02 * Math.sin(a * 11 + ph[2]);
  const wet = new THREE.Color('#8a6b45'), sand = new THREE.Color('#e6cf9c'), green = new THREE.Color(top), c = new THREE.Color();
  const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  K.forEach((k) => {
    for (let j = 0; j < A; j++) {
      const a = (j / A) * Math.PI * 2, w = wob(a), x = Math.cos(a) * rx * k * w, z = Math.sin(a) * rz * k * w;
      const n = 0.5 + 0.5 * Math.sin(a * 17 + k * 23 + ph[3]) * Math.sin(a * 7 - k * 31);
      const y = k <= 0.7 ? h : k >= 1.2 ? -0.03 : h * Math.cos(((k - 0.7) / 0.42) * Math.PI / 2) + (n - 0.5) * 0.012;
      pos.push(x, y, z); uv.push(x * 3, z * 3);
      const g = Math.min(1, Math.max(0, (0.86 - k + (n - 0.5) * 0.12) / 0.08)), s = Math.min(1, Math.max(0, (y - 0.012) / 0.022));
      c.copy(wet).lerp(sand, s).lerp(green, g).multiplyScalar(0.86 + n * 0.22);
      col.push(c.r, c.g, c.b);
    }
  });
  for (let i = 0; i < K.length - 1; i++) for (let j = 0; j < A; j++) {
    const a = i * A + j, b = i * A + ((j + 1) % A); idx.push(a, b, a + A, b, b + A, a + A);
  }
  const geo = kit.own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const grain = kit.paint(256, 256, (g, w, hh) => {
    g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, w, hh);
    for (let i = 0; i < 5200; i++) { const v = 90 + Math.floor(rand() * 150); g.fillStyle = `rgba(${v},${v},${v},.55)`; const r = 0.6 + rand() * 2.4; g.fillRect(rand() * w, rand() * hh, r, r); }
  });
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  return new THREE.Mesh(geo, kit.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, bumpMap: grain, bumpScale: 1.4, side: THREE.DoubleSide })));
}

/**
 * Turns the round plate a model stands on into the top of a rock: everything in
 * its lowest `part` (of its height) narrows and runs down, uneven and grey.
 */
function crag(kit: SetKit, group: THREE.Group, part: number): void {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group), H = box.max.y - box.min.y, v = new THREE.Vector3();
  group.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    const geo = kit.own(m.geometry.clone()), at = geo.getAttribute('position'), back = m.matrixWorld.clone().invert();
    const pos = new Float32Array(at.count * 3), col = new Float32Array(at.count * 3).fill(1);
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld);
      const k = 1 - (v.y - box.min.y) / (H * part);
      if (k > 0) {
        const a = Math.atan2(v.z, v.x), n = Math.sin(a * 5 + 1) * 0.5 + Math.sin(a * 11) * 0.3 + Math.sin(a * 23 + 2) * 0.2;
        const s = 1 - k * (0.42 + 0.1 * n);
        v.set(v.x * s, v.y - k * H * (0.26 + 0.07 * n), v.z * s);
        const g = Math.min(1, k * 2.2) * (0.8 + 0.2 * n);
        col.set([1 - 0.5 * g, 1 - 0.74 * g, 1 - 0.1 * g], i * 3);
      }
      v.applyMatrix4(back).toArray(pos, i * 3);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    m.geometry = geo;
    (m.material as THREE.MeshStandardMaterial).vertexColors = true;
  });
}

/** The trees on top of another model of ours (everything above `cut` of its height), planted in a ragged ring. */
async function grove(kit: SetKit, src: unknown, spots: readonly number[][], y: number, cut: number): Promise<THREE.InstancedMesh | null> {
  const { group } = await readModel(kit, src, 1);
  group.updateMatrixWorld(true);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  let mat: THREE.Material | null = null;
  const v = new THREE.Vector3(), q = new THREE.Vector3();
  group.traverse((x) => {
    const m = x as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return;
    mat = m.material;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const at = g.getAttribute('position'), t = g.getAttribute('uv'), n = g.getAttribute('normal');
    for (let i = 0; i < at.count; i += 3) {
      if (![0, 1, 2].every((k) => v.fromBufferAttribute(at, i + k).applyMatrix4(m.matrixWorld).y > cut)) continue;
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(at, i + k).applyMatrix4(m.matrixWorld); q.fromBufferAttribute(n, i + k).transformDirection(m.matrixWorld);
        pos.push(v.x, v.y - cut, v.z); nor.push(q.x, q.y, q.z); uv.push(t.getX(i + k), t.getY(i + k));
      }
    }
    g.dispose();
  });
  if (mat === null || pos.length === 0) return null;
  const geo = kit.own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = kit.own(new THREE.InstancedMesh(geo, mat, spots.length)), o = new THREE.Object3D();
  spots.forEach(([x, z, s], i) => { o.position.set(x, y - 0.03 * s, z); o.rotation.y = i * 2.4; o.scale.set(s, s * 0.8, s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  return mesh;
}

/** Drops thrown up round something that breaks the surface. Moves in the shader, so it costs one draw and nothing per picture. */
function splash(kit: SetKit, rx: number, rz: number, dur: number, seed: number): { mesh: THREE.Mesh; at: (t: number) => void } {
  const n = 110, rand = seeded(seed), a = new Float32Array(n * 4), b = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    a.set([rand() * Math.PI * 2, 0.12 + rand() * 0.5, 0.5 + rand() ** 2 * 1.5, rand() * dur * 0.85], i * 4);
    b.set([0.02 + rand() ** 3 * 0.07, rand()], i * 2);
  }
  const q = new THREE.PlaneGeometry(1, 1), geo = kit.own(new THREE.InstancedBufferGeometry());
  geo.index = q.index; geo.setAttribute('position', q.getAttribute('position')); geo.instanceCount = n;
  geo.setAttribute('aGo', new THREE.InstancedBufferAttribute(a, 4)); geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(b, 2));
  const mat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true, uniforms: { uT: { value: 0 }, uR: { value: new THREE.Vector2(rx, rz) } },
    vertexShader: `attribute vec4 aGo; attribute vec2 aSize; uniform float uT; uniform vec2 uR; varying vec2 vQ; varying float vA; ${CLIP_VERT_PARS}
      void main(){
        float t = uT - aGo.w, life = 2. * aGo.z / 4.6; vQ = position.xy * 2.;
        vec2 dir = vec2(cos(aGo.x), sin(aGo.x));
        vec3 at = vec3(dir.x * uR.x, 0., dir.y * uR.y) + vec3(dir.x, 0., dir.y) * aGo.y * t; at.y = aGo.z * t - 2.3 * t * t;
        float u = t / life; vA = step(0., t) * step(u, 1.) * (1. - u * .6);
        vec4 mv = modelViewMatrix * vec4(at, 1.);
        float grow = aSize.x > .035 ? 1. + 1.6 * u : 1.;
        mv.xy += position.xy * vec2(1., 1.25) * aSize.x * grow * vA;
        gl_Position = projectionMatrix * mv; ${CLIP_VERT}
      }`,
    fragmentShader: `varying vec2 vQ; varying float vA;
      #include <clipping_planes_pars_fragment>
      void main(){
        #include <clipping_planes_fragment>
        float g = (1. - smoothstep(.1, 1., length(vQ))) * vA; vec3 c = vec3(.90, .98, 1.) * g; gl_FragColor = vec4(c, g);
      }`,
  }));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 9;
  return { mesh, at(t) { mesh.visible = t > 0 && t < dur + 1.6; mat.uniforms.uT.value = t; } };
}

/**
 * A landmark that comes up out of the water. It does its own rising (`in` stays
 * "none"), so its splash can stay on the surface. params: src, height, lift (m
 * above its island), wide (stretch sideways),
 * taper (0-0.5: turn its round plate into rock),
 * trees[] ([x, z, size]) with treesFrom (the .glb they grow on), treeLine, treeCut (parts of a height), rx/rz (island, 0 = none), land (m, island height), top
 * (island colour), up/fill/windows/glass (its lights), rise (s), horn (s).
 */
export const port: PieceBuilder = async (kit, { params: p, delay }) => {
  const h = num(p, 'height', 0.8, 0.05, 3), lift = num(p, 'lift', 0, -0.5, 3), rx = num(p, 'rx', 0, 0, 2), rz = num(p, 'rz', rx, 0, 2);
  const land = num(p, 'land', 0.045, 0.01, 0.5), rise = num(p, 'rise', 1.5, 0.2, 8), horn = num(p, 'horn', 4.4, 0, 30) - delay;
  const { group, w, d } = await readModel(kit, p.src, h);
  const level = floodlight(group, {
    up: num(p, 'up', 0.9, 0, 6), fill: num(p, 'fill', 0.25, 0, 3), windows: num(p, 'windows', 0, 0, 6), glass: num(p, 'glass', 0, 0, 6),
    reach: num(p, 'reach', h * 0.35 + lift, 0.02, 4), color: str(p, 'light', '#ffb45e'),
  });
  const taper = num(p, 'taper', 0, 0, 0.5);
  if (taper > 0) crag(kit, group, taper);
  const wide = num(p, 'wide', 1, 0.3, 3);
  group.scale.set(wide, 1, wide);
  const body = new THREE.Group(); // what rises
  group.position.y = lift + (rx > 0 ? land : 0);
  body.add(group);
  const trees = rows(p, 'trees', 3, 16);
  if (trees.length > 0) { const g = await grove(kit, p.treesFrom, trees, lift + h * num(p, 'treeLine', 0.1, 0, 1), num(p, 'treeCut', 0.8, 0, 1)); if (g) body.add(g); }
  if (rx > 0) body.add(island(kit, rx, rz, land, str(p, 'top', '#6f8f43'), Math.round(h * 1e4) + 3));
  const object = new THREE.Group(); object.add(body);
  const drops = flag(p, 'splash', true) ? splash(kit, (rx || w / 2) * 0.9, (rz || d / 2) * 0.9, rise, Math.round(h * 977)) : null;
  if (drops) object.add(drops.mesh);
  const tall = h + lift + land;
  return {
    object, height: tall,
    tick(t) {
      const e = entrancePose('rise', t, rise, tall);
      body.position.y = e.y;
      const rock = t < rise + 1.2 ? Math.sin(t * 7) * 0.018 * Math.exp(-t * 1.6) : 0; // it settles
      body.rotation.z = rock;
      drops?.at(t);
      level.value = easeInOut(ramp(t - rise * 0.55, 0.9)) * hornLight(t, horn);
    },
  };
};

/** Puffs of steam from the funnel when the horn sounds. */
function steam(kit: SetKit): { mesh: THREE.Mesh; at: (t: number) => void } {
  const n = 12, rand = seeded(5), a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([i * 0.09, (rand() - 0.5) * 0.06, 0.20 + rand() * 0.10, (rand() - 0.5) * 0.05], i * 4);
  const q = new THREE.PlaneGeometry(1, 1), geo = kit.own(new THREE.InstancedBufferGeometry());
  geo.index = q.index; geo.setAttribute('position', q.getAttribute('position')); geo.instanceCount = n;
  geo.setAttribute('aGo', new THREE.InstancedBufferAttribute(a, 4));
  const mat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, uniforms: { uT: { value: 0 } },
    vertexShader: `attribute vec4 aGo; uniform float uT; varying vec2 vQ; varying float vA;
      void main(){ float t = max(uT - aGo.x, 0.), u = t / 1.7; vQ = position.xy * 2.;
        vec4 mv = modelViewMatrix * vec4(aGo.y * t - .05 * t, aGo.z * t * (1. - .25 * u), aGo.w * t, 1.);
        mv.xy += position.xy * (.018 + .13 * sqrt(u)); vA = step(.001, t) * (1. - smoothstep(.15, 1., u));
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: 'varying vec2 vQ; varying float vA; void main(){ float g = pow(max(0., 1. - length(vQ)), 1.3) * vA * .8; gl_FragColor = vec4(vec3(1., .97, .92) * g, g); }',
  }));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10;
  return { mesh, at(t) { mesh.visible = t > 0 && t < 3; mat.uniforms.uT.value = t; } };
}

/**
 * The cruise ship on its circle round the guest. While it passes in front it is
 * drawn over their feet, on the far side behind them: it changes layer where
 * the circle crosses the guest's own line, beside them, where nobody can see it.
 * params: src, length, horn (s) and the course (voyageShared).
 */
export const ship: PieceBuilder = async (kit, { params: p, delay }) => {
  const c = course(p), horn = num(p, 'horn', 4.4, 0, 30) - delay;
  const probe = await readModel(kit, p.src, 1);
  const h = c.len / probe.w, { group } = await readModel(kit, p.src, h);
  const level = floodlight(group, { up: 0.55, fill: num(p, 'fill', 0.5, 0, 3), windows: num(p, 'windows', 1.1, 0, 6), dark: 0.12, glass: -0.8, reach: h * 0.5, color: '#ffc27a' });
  // Dressed overall: lamps strung bow to mast to funnel to stern.
  const L = c.len, stops = [[0.485, 0.40], [0.27, 0.99], [-0.31, 1.06], [-0.485, 0.50]].map(([x, y]) => new THREE.Vector3(x * L, y * h, 0));
  const lamps: THREE.Vector3[] = [];
  for (let s = 0; s < 3; s++) {
    const n = [8, 15, 8][s];
    for (let i = 0; i < n; i++) { const u = i / n, v = stops[s].clone().lerp(stops[s + 1], u); v.y -= Math.sin(u * Math.PI) * 0.012; lamps.push(v); }
  }
  const lights = new Bulbs(kit, lamps, { r: 0.0036, halo: 0.05, tint: '#ffe0a8', power: 0.85 });
  const puff = steam(kit); puff.mesh.position.set(-0.31 * L, 1.02 * h, 0);
  const hull = new THREE.Group(); hull.add(group, lights.group, puff.mesh); hull.rotation.order = 'YXZ';
  const object = new THREE.Group(); object.add(hull);
  const own: { m: THREE.Object3D; order: number }[] = [];
  let front: boolean | null = null;
  return {
    object, height: h * 1.1,
    tick(t, clock) {
      const a = bearing(c, clock), z = c.z + Math.sin(a) * c.r;
      hull.position.set(c.x + Math.cos(a) * c.r, entrancePose('rise', t, 1.6, h * 1.1).y + 0.002 + Math.sin(clock * 1.5) * 0.004, z);
      // Along the circle, bow (+x of the model) first; a little pitch and roll.
      hull.rotation.set(Math.sin(clock * 0.9) * 0.022, Math.PI / 2 - a, Math.sin(clock * 1.25) * 0.028);
      if (own.length === 0) object.traverse((m) => { if ((m as THREE.Mesh).isMesh) own.push({ m, order: m.renderOrder }); });
      const now = z > 0.02;
      if (now !== front) { front = now; for (const x of own) x.m.renderOrder = x.order + (now ? 60 : 0); }
      const lit = easeInOut(ramp(t - 1.4, 0.7)), flare = hornLight(t, horn);
      level.value = (0.35 + 0.65 * lit) * (1 + (flare - 1) * 0.6);
      lights.set((i) => lit * (0.72 + 0.28 * Math.sin(clock * 3 - i * 0.7)) * Math.min(1.3, flare));
      puff.at(t - horn);
    },
  };
};

/** A small boat at anchor (`in` "none": it surfaces by itself): it lifts, rolls and swings a little. params: src, height, lamp (m up, 0 = none), lampX, fill. */
export const boat: PieceBuilder = async (kit, { params: p, delay }) => {
  const h = num(p, 'height', 0.2, 0.02, 2), horn = num(p, 'horn', 4.4, 0, 30) - delay, ph = delay * 2.3;
  const { group } = await readModel(kit, p.src, h);
  const level = floodlight(group, { up: num(p, 'up', 0.5, 0, 6), fill: num(p, 'fill', 0.5, 0, 3), windows: 0, glass: 0, reach: h * 0.6, color: '#ffb45e' });
  const lampY = num(p, 'lamp', 0, 0, 2);
  const lamp = lampY > 0 ? new Bulbs(kit, [new THREE.Vector3(num(p, 'lampX', 0, -1, 1), lampY, 0)], { r: 0.008, halo: 0.16, tint: '#ffb35c', power: 0.9 }) : null;
  const body = new THREE.Group(); body.add(group); if (lamp) body.add(lamp.group);
  const object = new THREE.Group(); object.add(body);
  return {
    object, height: h,
    tick(t, clock) {
      body.position.y = entrancePose('rise', t, 1, h).y + Math.sin(clock * 1.3 + ph) * 0.005 - 0.004;
      body.rotation.set(Math.sin(clock * 1.1 + ph) * 0.05, Math.sin(clock * 0.35 + ph) * 0.12, Math.sin(clock * 1.45 + ph) * 0.03);
      const on = easeInOut(ramp(t - 0.7, 0.6)) * hornLight(t, horn);
      level.value = Math.max(0.3, on);
      lamp?.set(() => on * (0.86 + 0.14 * Math.sin(clock * 5 + ph)));
    },
  };
};
