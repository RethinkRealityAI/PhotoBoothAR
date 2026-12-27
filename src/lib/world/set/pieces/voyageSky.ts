/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Paper sky lanterns that leave the water and drift up between the ports.
 */
import * as THREE from 'three';
import { easeInOut, num, ramp, str } from '../../arSet';
import type { PieceBuilder } from '../build';
import { CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND } from '../kit';
import { hornLight, rows, seeded } from './voyageShared';

/** Where each one is: shared by the paper and its light. */
const PATH = /* glsl */`
  uniform float uT, uTop, uLap, uIn; attribute vec4 aAt; attribute vec2 aHow; varying float vIn;
  vec3 where(){
    float u = fract(uT / uLap + aHow.x), rise = u * uTop;
    vIn = smoothstep(0., .07, u) * (1. - smoothstep(.84, 1., u)) * uIn;
    return vec3(aAt.x + sin(uT * .31 + aHow.x * 40.) * .05, aAt.y + rise, aAt.z + cos(uT * .27 + aHow.x * 31.) * .05);
  }`;

/**
 * params: at[] ([x, z, height of the lantern, start 0-1]), top (m they climb),
 * lap (s), color (paper), horn (s).
 */
export const skyLanterns: PieceBuilder = (kit, { params: p, delay }) => {
  const list = rows(p, 'at', 4, 16), n = list.length, top = num(p, 'top', 2.7, 0.3, 6), lap = num(p, 'lap', 26, 4, 200), horn = num(p, 'horn', 4.4, 0, 30) - delay;
  if (n === 0) throw new Error('lanterns without places');
  const rand = seeded(11), at = new Float32Array(n * 4), how = new Float32Array(n * 2);
  list.forEach((r, i) => { at.set([r[0], 0.05, r[1], r[2]], i * 4); how.set([r[3], rand() * 6], i * 2); });
  const uniforms = { uT: { value: 0 }, uTop: { value: top }, uLap: { value: lap }, uC: { value: new THREE.Color(kit.color(str(p, 'color', '#ff9a3c'))) }, uFlare: { value: 1 }, uIn: { value: 1 } };
  const wear = (g: THREE.InstancedBufferGeometry, from: THREE.BufferGeometry) => {
    g.index = from.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, from.getAttribute(k));
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('aHow', new THREE.InstancedBufferAttribute(how, 2));
    g.instanceCount = n; return kit.own(g);
  };
  // Paper over a hoop: narrow mouth, full shoulders, a soft closed top.
  const profile = [[0.27, 0], [0.3, 0.05], [0.345, 0.25], [0.375, 0.5], [0.385, 0.68], [0.36, 0.83], [0.28, 0.94], [0.15, 0.99], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y));
  const paper = new THREE.Mesh(wear(new THREE.InstancedBufferGeometry(), new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(22), 32)), kit.own(new THREE.ShaderMaterial({
    uniforms, clipping: true, side: THREE.DoubleSide, transparent: true, toneMapped: false,
    vertexShader: `${PATH} varying vec2 vUv; varying vec3 vN; varying vec3 vE; varying float vY; ${CLIP_VERT_PARS}
      void main(){
        vUv = uv; vY = position.y; vec3 q = position; float a = atan(q.z, q.x);
        q.xz *= 1. - .035 * pow(abs(cos(a * 4.)), 6.);           // drawn in at the ribs
        float tip = sin(uT * .7 + aHow.y) * .09, c = cos(tip), s = sin(tip);
        q = vec3(q.x * c - q.y * s, q.x * s + q.y * c, q.z);
        vec3 w = where() + q * aAt.w * mix(.35, 1., vIn);
        vec4 mv = modelViewMatrix * vec4(w, 1.); vE = -mv.xyz; vN = normalMatrix * normal;
        gl_Position = projectionMatrix * mv; ${CLIP_VERT}
      }`,
    fragmentShader: `uniform vec3 uC; uniform float uFlare, uT; varying vec2 vUv; varying vec3 vN; varying vec3 vE; varying float vY; varying float vIn;
      #include <clipping_planes_pars_fragment>
      void main(){
        #include <clipping_planes_fragment>
        float face = abs(dot(normalize(vN), normalize(vE)));
        float flame = exp(-vY * 2.3) * (.92 + .08 * sin(uT * 9.)), rib = 1. - .22 * smoothstep(.90, 1., abs(cos(vUv.x * 25.1327)));
        vec3 deep = vec3(.80, .27, .10), mid = vec3(1., .58, .20), hot = vec3(1., .93, .66);
        vec3 c = mix(deep, mid, smoothstep(.0, .75, face) * (.55 + .45 * (1. - vY)));
        c = mix(c, hot, clamp(flame * face * 1.15, 0., 1.));
        c *= rib * (.93 + .07 * uFlare);
        if (vY < .035) c = vec3(.35, .16, .06);
        if (!gl_FrontFacing) c = mix(c, hot, .45);
        gl_FragColor = vec4(min(c, vec3(1.)), vIn * .97);
      }`,
  })));
  const halo = new THREE.Mesh(wear(new THREE.InstancedBufferGeometry(), new THREE.PlaneGeometry(1, 1)), kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, uniforms, clipping: true,
    vertexShader: `${PATH} varying vec2 vQ; ${CLIP_VERT_PARS}
      void main(){ vQ = position.xy * 2.; vec4 mv = modelViewMatrix * vec4(where() + vec3(0., aAt.w * .42, 0.), 1.); mv.xy += position.xy * aAt.w * 3.4; mv.z -= aAt.w * .4;
        gl_Position = projectionMatrix * mv; ${CLIP_VERT} }`,
    fragmentShader: `uniform vec3 uC; uniform float uFlare; varying vec2 vQ; varying float vIn;
      #include <clipping_planes_pars_fragment>
      void main(){
        #include <clipping_planes_fragment>
        float g = pow(max(0., 1. - length(vQ)), 2.2) * .55 * vIn * uFlare; vec3 c = min(vec3(1., .62, .26) * g, vec3(1.)); gl_FragColor = vec4(c, max(c.r, max(c.g, c.b))); }`,
  })));
  paper.frustumCulled = halo.frustumCulled = false;
  halo.renderOrder = 4; paper.renderOrder = 5;
  const object = new THREE.Group(); object.add(halo, paper);
  return { object, height: 0.3, tick(t, clock) { uniforms.uT.value = clock + 30; uniforms.uFlare.value = hornLight(t, horn); uniforms.uIn.value = easeInOut(ramp(t, 1.3)); } };
};

/**
 * Gold foil thrown up as the horn sounds: from the water on both sides and out
 * of the sign. Every leaf is moved and lit in the shader (a mirror finish shows
 * black here half of the time it tumbles). params: from[] ([x, y, z, power]), count.
 */
export const goldFoil: PieceBuilder = (kit, { params: p }) => {
  const from = rows(p, 'from', 4, 8), n = Math.round(num(p, 'count', 220, 10, 600)), rand = seeded(23);
  if (from.length === 0) throw new Error('foil without a place');
  const at = new Float32Array(n * 4), go = new Float32Array(n * 4), spin = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const s = from[i % from.length], a = rand() * Math.PI * 2, out = Math.sqrt(rand()) * 0.75;
    at.set([s[0], s[1], s[2], 0.012 + rand() * 0.016], i * 4);
    go.set([Math.cos(a) * out - s[0] * 0.25, s[3] * (0.75 + rand() * 0.6), Math.sin(a) * out + 0.12, rand() * 0.25], i * 4);
    spin.set([rand() * 6.28, rand() * 6.28, 3 + rand() * 6, rand()], i * 4);
  }
  const q = new THREE.PlaneGeometry(1, 1.5), geo = kit.own(new THREE.InstancedBufferGeometry());
  geo.index = q.index; geo.setAttribute('position', q.getAttribute('position')); geo.instanceCount = n;
  geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4)); geo.setAttribute('aGo', new THREE.InstancedBufferAttribute(go, 4)); geo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 4));
  const mat = kit.own(new THREE.ShaderMaterial({
    transparent: true, clipping: true, side: THREE.DoubleSide, toneMapped: false, uniforms: { uT: { value: 0 } },
    vertexShader: `attribute vec4 aAt, aGo, aSpin; uniform float uT; varying float vLit; varying float vA; ${CLIP_VERT_PARS}
      void main(){
        float t = max(uT - aGo.w, 0.), drag = 1.7, k = (1. - exp(-drag * t)) / drag, g = 2.1;
        vec3 w = aAt.xyz + vec3(aGo.x * k * 1.6, (aGo.y + g / drag) * k - g / drag * t, aGo.z * k * 1.6);
        w.x += sin(t * 2.2 + aSpin.x) * .05 * min(t, 1.);                       // it flutters down
        float a = aSpin.x + t * aSpin.z, b = aSpin.y + t * aSpin.z * .6;
        mat3 A = mat3(1., 0., 0., 0., cos(a), sin(a), 0., -sin(a), cos(a)), B = mat3(cos(b), 0., -sin(b), 0., 1., 0., sin(b), 0., cos(b));
        vec3 N = normalMatrix * (B * A * vec3(0., 0., 1.));
        float c = dot(normalize(N), normalize(vec3(.25, .55, .8)));
        vLit = c * c; vA = step(.001, t) * (1. - smoothstep(3.2, 4.4, uT));
        vec4 mv = modelViewMatrix * vec4(w + B * A * position * aAt.w * vA, 1.);
        gl_Position = projectionMatrix * mv; ${CLIP_VERT}
      }`,
    fragmentShader: `varying float vLit; varying float vA;
      #include <clipping_planes_pars_fragment>
      void main(){
        #include <clipping_planes_fragment>
        vec3 c = mix(vec3(.62, .36, .08), vec3(1., .78, .30), smoothstep(.0, .5, vLit)); c = mix(c, vec3(1., .97, .82), smoothstep(.72, .98, vLit));
        gl_FragColor = vec4(c, vA);
      }`,
  }));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 12;
  const object = new THREE.Group(); object.add(mesh);
  return { object, height: 0.1, tick(t) { mesh.visible = t < 4.4; mat.uniforms.uT.value = t; } };
};
