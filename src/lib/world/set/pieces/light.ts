/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Light and celebration: sweeping spotlight beams, bursts of confetti.
 */
import * as THREE from 'three';
import { easeInOut, num, ramp, str, strs } from '../../arSet';
import { makeBurst, pieceAt, BURST_PIECES } from '../../character';
import type { PieceBuilder } from '../build';
import { CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND } from '../kit';

/**
 * Beams from the floor that sweep the air. params: count (1-6), spread (m
 * between the outer two), length, color, color2, lean (deg outward), power.
 */
export const spots: PieceBuilder = (kit, { params: p }) => {
  const n = Math.round(num(p, 'count', 2, 1, 6)), spread = num(p, 'spread', 2, 0, 6), len = num(p, 'length', 3.4, 0.5, 6);
  const lean = THREE.MathUtils.degToRad(num(p, 'lean', 14, -60, 60)), power = num(p, 'power', 0.42, 0, 1);
  const colors = [kit.color(str(p, 'color', 'accent')), kit.color(str(p, 'color2', str(p, 'color', 'accent')))];
  const object = new THREE.Group();
  // The beam: a flat card that always turns its face to the phone, so it has no hard cone edges.
  const geo = kit.own(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  const body = kit.own(new THREE.CylinderGeometry(0.075, 0.095, 0.16, 28)), lensGeo = kit.own(new THREE.CircleGeometry(0.062, 28));
  const black = kit.mat('satin', '#17161a'), rim = kit.mat('gold');
  const rimGeo = kit.own(new THREE.TorusGeometry(0.07, 0.008, 8, 36));
  const heads: { arm: THREE.Group; mat: THREE.ShaderMaterial; side: number }[] = [];
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1), side = n === 1 ? 0 : (x / (spread / 2 || 1));
    const mat = kit.own(new THREE.ShaderMaterial({
      ...GLOW_BLEND, side: THREE.DoubleSide, clipping: true,
      uniforms: { uC: { value: new THREE.Color(colors[i % 2]) }, uOn: { value: 1 }, uLen: { value: len } },
      vertexShader: `uniform float uLen; varying vec2 vP; ${CLIP_VERT_PARS}
        void main(){
          vP = vec2(position.x * 2., position.y);
          vec4 a = modelViewMatrix * vec4(0., 0., 0., 1.), b = modelViewMatrix * vec4(0., uLen, 0., 1.);
          vec3 axis = b.xyz - a.xyz, c = a.xyz + axis * position.y;
          vec3 across = normalize(cross(axis, c));
          float w = mix(.06, .42, position.y) * length(axis) / 3.4;
          vec4 mv = vec4(c + across * position.x * 2. * w, 1.);
          gl_Position = projectionMatrix * mv; ${CLIP_VERT}
        }`,
      fragmentShader: `#include <clipping_planes_pars_fragment>
        uniform vec3 uC; uniform float uOn; varying vec2 vP;
        void main(){
          #include <clipping_planes_fragment>
          float e = 1. - vP.x * vP.x;
          float g = e * e * pow(1. - vP.y, 1.35) * uOn;
          vec3 c = min(mix(uC, vec3(1.), .55 * exp(-vP.y * 5.)) * g, vec3(1.));
          gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
        }`,
    }));
    const head = new THREE.Group(), arm = new THREE.Group();
    head.position.set(x, 0.12, 0);
    const beam = new THREE.Mesh(geo, mat); beam.frustumCulled = false; beam.renderOrder = 6; beam.position.y = 0.09;
    const can = new THREE.Mesh(body, black), ring = new THREE.Mesh(rimGeo, rim), lens = new THREE.Mesh(lensGeo, kit.lamp('#ffffff'));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.08; lens.rotation.x = -Math.PI / 2; lens.position.y = 0.082;
    arm.add(can, ring, lens, beam); head.add(arm); object.add(head);
    heads.push({ arm, mat, side });
  }
  return {
    object, height: 0.3,
    tick(t, clock) {
      heads.forEach((h, i) => {
        const on = easeInOut(ramp(t - 0.15 * i, 0.5));
        h.mat.uniforms.uOn.value = on * power;
        h.arm.rotation.z = -h.side * lean + Math.sin(clock * 0.55 + i * 2.1) * 0.16;
        h.arm.rotation.x = -0.12 + Math.sin(clock * 0.43 + i * 1.3) * 0.08;
      });
    },
  };
};

/** Paper and foil thrown up once, as the scene completes. params: power, colors[]. */
export const burst: PieceBuilder = (kit, { params: p }) => {
  const power = num(p, 'power', 1, 0.2, 2.5), colors = strs(p, 'colors', ['accent', '#ffd36b', '#ffffff']).map((c) => new THREE.Color(kit.color(c)));
  const foil = kit.own(new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.75, roughness: 0.28, side: THREE.DoubleSide }));
  const mesh = new THREE.InstancedMesh(kit.own(new THREE.PlaneGeometry(0.8, 1.2)), foil, BURST_PIECES * 2);
  mesh.frustumCulled = false;
  const c = new THREE.Color('#ffffff');
  for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, colors.length > 0 ? colors[i % colors.length] : c);
  let bits = [...makeBurst(Math.random, power), ...makeBurst(Math.random, power * 1.4)], last = Infinity;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), s = new THREE.Vector3();
  const object = new THREE.Group(); object.add(mesh);
  return {
    object, height: 0.1,
    tick(t) {
      if (t < last) bits = [...makeBurst(Math.random, power), ...makeBurst(Math.random, power * 1.4)];
      last = t;
      mesh.visible = t < 4;
      if (!mesh.visible) return;
      bits.forEach((b, i) => {
        const o = pieceAt(b, t);
        s.setScalar(o ? o.scale : 0);
        if (o) { at.set(o.x, o.y, o.z); q.setFromEuler(e.set(t * b.spin[0] * 6.28, i, t * b.spin[1] * 6.28)); }
        mesh.setMatrixAt(i, m.compose(at, q, s));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
};
