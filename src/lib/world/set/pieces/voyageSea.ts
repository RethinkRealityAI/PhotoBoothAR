/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The ocean on the floor, and the golden route drawn over it.
 *
 * The water is one shaded disc. Its colours are written as they should look on
 * the screen (no tone mapping: it lies on a camera picture), premultiplied, so
 * its edge can thin out to a wet film and lace on the real floor.
 */
import * as THREE from 'three';
import { easeInOut, easeOut, num, ramp, str } from '../../arSet';
import type { PieceBuilder } from '../build';
import { GLOW_BLEND, type SetKit } from '../kit';
import { bearing, course, rows, seeded } from './voyageShared';

const PORTS = 8;

/** A tiling picture of the surface: red/green = slope, blue = height, alpha = lace of foam. */
function ripples(kit: SetKit): THREE.DataTexture {
  const N = 256, rand = seeded(7), TAU = Math.PI * 2;
  const px = new Uint8Array(N * N * 4);
  const h = new Float32Array(N * N), sx = new Float32Array(N * N), sy = new Float32Array(N * N);
  for (let k = 0; k < 26; k++) {
    const f = 1.5 + 13 * rand() ** 1.6, a = rand() * TAU;
    const fx = Math.round(Math.cos(a) * f), fy = Math.round(Math.sin(a) * f), len = Math.hypot(fx, fy);
    if (len === 0) continue;
    const amp = 1 / len, ph = rand() * TAU;
    for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
      const w = ((fx * x + fy * y) / N) * TAU + ph, s = Math.sin(w);
      // Sharp crests, wide troughs: water, not a sine.
      const soft = Math.sqrt(s * s + 0.12); // round the crest, or every wave is two flat mirrors
      h[i] += amp * (1 - soft) * 0.9 + amp * s * 0.4;
      const d = ((-s / soft) * 0.9 + 0.4) * Math.cos(w);
      sx[i] += d * (fx / len); sy[i] += d * (fy / len);
    }
  }
  const C = 9, cells = Array.from({ length: C * C }, () => [rand(), rand()]);
  let lo = Infinity, hi = -Infinity;
  for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
    const u = (x / N) * C + (h[i] - lo) / (hi - lo) * 0.7, v = (y / N) * C, cx = Math.floor(u), cy = Math.floor(v);
    let a = 9, b = 9;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const c = cells[(((cy + j) % C) + C) % C * C + (((cx + k) % C) + C) % C];
      const d = Math.hypot(cx + k + c[0] - u, cy + j + c[1] - v);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    px[i * 4] = Math.max(0, Math.min(255, 128 + sx[i] * 26));
    px[i * 4 + 1] = Math.max(0, Math.min(255, 128 + sy[i] * 26));
    px[i * 4 + 2] = ((h[i] - lo) / (hi - lo)) * 255;
    px[i * 4 + 3] = 255 * (1 - Math.min(1, (b - a) * 1.5));
  }
  const t = kit.own(new THREE.DataTexture(px, N, N, THREE.RGBAFormat));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = kit.aniso; t.needsUpdate = true;
  return t;
}

/** A disc with rings close enough to carry the swell. */
function discGeometry(R: number, rings = 30, around = 84): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0], idx: number[] = [];
  for (let i = 1; i <= rings; i++) for (let j = 0; j < around; j++) {
    const a = (j / around) * Math.PI * 2, r = (R * i) / rings;
    pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
  }
  for (let j = 0; j < around; j++) idx.push(0, 1 + ((j + 1) % around), 1 + j);
  for (let i = 1; i < rings; i++) for (let j = 0; j < around; j++) {
    const a = 1 + (i - 1) * around + j, b = 1 + (i - 1) * around + ((j + 1) % around), c = a + around, d = b + around;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const SEA_VERT = /* glsl */`
uniform float uT, uBack; varying vec2 vP; varying vec3 vView;
void main(){
  vec3 q = position; vP = q.xz - vec2(0., uBack);
  q.y += .0035 * (sin(q.x * 9. + uT * 1.3) + sin(q.z * 7. - uT * 1.1 + q.x * 4.));
  vec4 w = modelMatrix * vec4(q, 1.);
  vView = transpose(mat3(modelMatrix)) * (cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SEA_FRAG = /* glsl */`
uniform sampler2D uMap; uniform float uT, uR, uFlood, uFlare, uBack;
uniform vec4 uPort[${PORTS}];   // x, z, radius, seconds since it broke the surface (or -1)
uniform vec3 uTint[${PORTS}];   // the colour it throws on the water
uniform vec4 uShip;             // middle of its circle x, z, radius, bearing
uniform vec2 uHull;             // length, how much of it is there (0-1)
varying vec2 vP; varying vec3 vView;
float sat(float x){ return clamp(x, 0., 1.); }
float bump(float x){ return exp(-x * x); }
void main(){
  vec2 p = vP; float d = length(p), t = uT;
  float far = length(p + vec2(0., uBack));
  vec4 a = texture2D(uMap, p * .55 + vec2(.021, .013) * t);
  vec4 b = texture2D(uMap, p.yx * 1.25 + vec2(-.034, .027) * t);
  vec4 c = texture2D(uMap, p * 2.9 + vec2(.045, -.06) * t);
  // Shore on the real floor: a ragged line that breathes; at the start it runs out from the middle.
  float rag = (a.b - .5) * .30 + (b.b - .5) * .12;
  float edge = uR * mix(.12, 1., uFlood) + rag * mix(.4, 1., uFlood) + .022 * sin(t * .9 + a.b * 7.);
  float s = edge - mix(d, far, smoothstep(.2, 1., uFlood));
  if (s <= 0. || uFlood <= .001) discard;

  vec2 slope = (a.rg - .5) * .95 + (b.gr - .5) * .75 + (c.rg - .5) * .5;
  // Rings that run out from the guest's feet.
  slope += p / max(d, .02) * sin(d * 58. - t * 3.4) * .20 * exp(-d * 4.2) * smoothstep(.1, .2, d);

  float lace = b.a, fine = texture2D(uMap, p * 3.4 + slope * .05 + vec2(.02, .03) * t).a;
  float web = max(lace * .75 + fine * .45 - .15, 0.);

  vec3 V = normalize(vView);
  vec2 toEye = normalize(V.xz + vec2(1e-4));
  float near = 9., foam = 0., shade = 0.; vec3 mirror = vec3(0.); float mirrorA = 0.;
  for (int i = 0; i < ${PORTS}; i++) {
    vec4 q = uPort[i]; if (q.z <= 0. || q.w < 0.) continue;
    vec2 o = p - q.xy; float l = length(o), e = l - q.z * (.96 + .16 * (a.b - .5));
    near = min(near, e);
    float up = sat(q.w / 1.2);
    foam += exp(-max(e, 0.) * 34.) * .85 * up;                                         // the wash at its foot
    foam += bump((e - .045 - .03 * sin(t * 1.1 + float(i) * 2.)) * 42.) * .5 * up;      // a wave that comes and goes
    foam += (bump((e - q.w * .26) * 15.) * 1.1 + exp(-max(e, 0.) * 9.) * .9) * exp(-q.w * 1.5) * smoothstep(0., .12, q.w); // breaking the surface
    shade = max(shade, exp(-max(e, 0.) * 20.) * up);
    // What stands on the water shows in it, broken by the ripples.
    float along = dot(o, toEye), side = o.x * toEye.y - o.y * toEye.x + slope.x * .16;
    float m = (1. - smoothstep(q.z * .45, q.z * .95, abs(side))) * smoothstep(q.z * .3, q.z * .8, along) * exp(-max(along - q.z * .7, 0.) * 3.6) * up;
    mirror += uTint[i] * m; mirrorA += m;
  }
  float shallow = exp(-max(near, 0.) * 5.5);

  // The ship: a wash along the hull and a wake that opens behind it.
  vec2 o = p - uShip.xy; float r = length(o), off = r - uShip.z;
  float dl = atan(o.y, o.x) - uShip.w; dl -= 6.2831853 * floor((dl + 3.1415927) / 6.2831853);
  float back = dl * uShip.z, L = uHull.x * .5;                                       // + = behind the ship's middle
  float full = dl < 0. ? back + 6.2831853 * uShip.z : back, tail = full - L * .82;
  float beam = L * .40 * sqrt(sat(1. - pow(abs(back) / L, 3.)));
  float hull = exp(-abs(abs(off) - beam) * 75.) * step(abs(back), L * 1.04);
  float churn = bump(off / (.030 + .035 * sat(tail))) * exp(-tail * 2.3) * step(0., tail);
  float arms = bump((abs(off) - (.045 + .17 * tail)) / (.012 + .03 * tail)) * exp(-tail * 2.6) * step(0., tail);
  float bow = bump((abs(off) - .028 - .35 * (back + L)) * 45.) * step(-L * 1.05, back) * step(back, -L * .1) * exp(-(back + L) * 9.);
  float wake = (hull * .9 + churn * 1.15 + arms * .85 + bow * .9) * uHull.y;
  foam += wake;
  slope += o / max(r, .02) * sin(abs(off) * 90. - full * 30.) * .28 * exp(-tail * 1.8) * exp(-abs(off) * 6.) * step(0., tail) * uHull.y;

  vec3 N = normalize(vec3(-slope.x, 2.3, -slope.y));
  float nv = sat(dot(N, V)), fres = .05 + .95 * pow(1. - nv, 3.6);
  vec3 R = reflect(-V, N);

  // Body: deep in the open, bright over the shallows, thin at the edge.
  float thin = 1. - smoothstep(.0, .42, s);
  vec3 body = mix(vec3(.012, .205, .285), vec3(.02, .40, .47), sat(a.b * .9 + slope.x * .5));
  body = mix(body, vec3(.10, .66, .66), sat(shallow * .85 + thin * .75));
  body += vec3(.10, .30, .27) * pow(sat(b.b * 1.15), 3.) * (.25 + shallow);          // light inside the crests
  body += vec3(.35, .55, .45) * pow(lace, 3.) * (shallow + thin) * .30;               // caustics on the sand
  body *= 1. - shade * .25;
  // Sky: gold at the horizon behind the scene, soft blue higher up.
  float high = sat(R.y);
  vec3 sky = mix(vec3(.93, .84, .70), vec3(.36, .68, .84), smoothstep(.05, .5, high));
  vec3 S = normalize(vec3(-.18, .40, -.90));
  float rs = max(dot(R, S), 0.);
  vec3 col = mix(body, sky, sat(fres * .85));
  if (mirrorA > 0.) col = mix(col, mirror / mirrorA * (.55 + .9 * c.b), sat(mirrorA) * .42);
  col += vec3(1., .74, .38) * pow(rs, 16.) * .16;
  vec2 chop = slope + (texture2D(uMap, p * 3.7 + vec2(-.05, .07) * t).rg - .5) * 1.3;
  float glint = smoothstep(.9972, .9996, dot(normalize(vec3(-chop.x, 1.25, -chop.y)), normalize(S + V)));
  glint *= smoothstep(.42, .72, b.b + .25 * (a.b - .5)) * (.3 + .7 * exp(-pow(p.x * 1.6 + slope.x * .3, 2.))) * uFlare;

  // Foam: lace that closes up where there is much of it.
  foam += bump((s - .022) * 34.) * .75 + bump((s - .13 - .03 * sin(t * .9 + a.b * 7.)) * 26.) * .34 + (1. - uFlood) * exp(-s * 7.) * 1.3;
  float white = smoothstep(1.24 - sat(foam) * 1.18, 1.52 - sat(foam) * 1.1, web + .1 * c.b);
  white = max(white, smoothstep(.75, 1.5, foam) * .8);

  // A wet film first, then real water.
  float alpha = mix(.0, .96, smoothstep(.0, .30, s)) ;
  alpha = max(alpha, smoothstep(0., .05, s) * .20);
  col = mix(col, vec3(.95, .995, 1.), white * .93);
  alpha = max(alpha, white * smoothstep(0., .03, s) * .9);
  vec3 lit = vec3(1., .86, .58) * min(glint, 1.) * (1. - white) * smoothstep(.02, .15, s);
  vec3 o3 = min(col * alpha + lit, vec3(1.));
  gl_FragColor = vec4(o3, max(alpha, max(lit.r, max(lit.g, lit.b)) * step(.001, alpha)) );
  gl_FragColor.a = min(gl_FragColor.a, 1.);
}`;

/**
 * The ocean. params: r (m), back (m its middle lies behind the guest), flood (s it takes to run out), horn (s), ports[]
 * ([x, z, radius, second it breaks the surface, 0xRRGGBB it throws on the
 * water]), shipAt (second the ship arrives) and the ship's course.
 */
export const sea: PieceBuilder = (kit, { params: p }) => {
  const R = num(p, 'r', 1.2, 0.3, 3), flood = num(p, 'flood', 1.8, 0.2, 8), horn = num(p, 'horn', 4.4, 0, 30), shipAt = num(p, 'shipAt', 1.4, 0, 30);
  const back = num(p, 'back', 0.2, 0, 1);
  const c = course(p), ports = rows(p, 'ports', 4, PORTS);
  const at = Array.from({ length: PORTS }, (_, i) => (ports[i] ? new THREE.Vector4(ports[i][0], ports[i][1], ports[i][2], -1) : new THREE.Vector4(0, 0, 0, -1)));
  const tint = Array.from({ length: PORTS }, (_, i) => {
    const h = ports[i]?.[4] ?? 0x3a6a70; // as seen on the screen, not linear
    return new THREE.Vector3((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255);
  });
  const mat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, vertexShader: SEA_VERT, fragmentShader: SEA_FRAG,
    uniforms: {
      uMap: { value: ripples(kit) }, uT: { value: 0 }, uR: { value: R }, uFlood: { value: 1 }, uFlare: { value: 1 }, uBack: { value: back },
      uPort: { value: at }, uTint: { value: tint },
      uShip: { value: new THREE.Vector4(c.x, c.z, c.r, 0) }, uHull: { value: new THREE.Vector2(c.len, 1) },
    },
  }));
  const mesh = new THREE.Mesh(kit.own(discGeometry(R + 0.26)), mat);
  mesh.position.set(0, 0.012, -back); mesh.renderOrder = 1; mesh.frustumCulled = false;
  const object = new THREE.Group(); object.add(mesh);
  return {
    object, height: 0.02,
    tick(t, clock) {
      const u = mat.uniforms;
      u.uT.value = clock + 20;
      u.uFlood.value = easeOut(ramp(t, flood));
      at.forEach((v, i) => { if (ports[i]) { const own = t - ports[i][3]; v.w = own < 0 ? -1 : Math.min(own, 50); } });
      (u.uShip.value as THREE.Vector4).w = bearing(c, clock);
      (u.uHull.value as THREE.Vector2).y = easeInOut(ramp(t - shipAt, 1.6));
      u.uFlare.value = 1 + 1.6 * Math.max(0, 1 - Math.abs(t - horn - 0.5) / 0.8);
    },
  };
};

/**
 * The route from port to port: dashes of golden light that draw themselves,
 * with a spark at the tip. params: points[] ([x, z]), width (m), color, draw
 * (s), dash (m), y.
 */
export const route: PieceBuilder = (kit, { params: p }) => {
  const pts = rows(p, 'points', 2, 24), y = num(p, 'y', 0.024, 0, 1), W = num(p, 'width', 0.05, 0.005, 0.3), draw = num(p, 'draw', 2.4, 0.2, 10);
  if (pts.length < 2) throw new Error('route without points');
  const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(q[0], y, q[1])), false, 'centripetal');
  const n = 140, len = curve.getLength(), pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const at = curve.getPointAt(i / n), d = curve.getTangentAt(i / n);
    pos.push(at.x - d.z * W / 2, y, at.z + d.x * W / 2, at.x + d.z * W / 2, y, at.z - d.x * W / 2);
    uv.push((i / n) * len, -1, (i / n) * len, 1);
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const geo = kit.own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, side: THREE.DoubleSide,
    uniforms: { uC: { value: new THREE.Color(kit.color(str(p, 'color', '#ffc765'))) }, uTip: { value: len }, uLen: { value: len }, uT: { value: 0 }, uDash: { value: num(p, 'dash', 0.075, 0.01, 1) }, uW: { value: W } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform vec3 uC; uniform float uTip, uLen, uT, uDash, uW; varying vec2 vUv;
      void main(){
        float cell = (fract(vUv.x / uDash) - .5) * uDash, y = vUv.y * uW * .5;
        float d = length(vec2(max(abs(cell) - uDash * .20, 0.), y));
        float core = 1. - smoothstep(uW * .10, uW * .15, d), halo = exp(-d / uW * 9.) * (1. - smoothstep(.7, 1., abs(vUv.y)));
        float on = 1. - smoothstep(uTip - .01, uTip, vUv.x);
        float run = pow(.5 + .5 * sin(vUv.x * 7. - uT * 2.6), 6.);
        float tip = exp(-pow((vUv.x - uTip) * 22., 2.)) * step(uTip, uLen - .001) * (1. - abs(vUv.y));
        vec3 c = (mix(uC, vec3(1., .96, .85), .35 + .5 * run) * core + uC * halo * (.6 + .5 * run)) * on + vec3(1., .93, .75) * tip;
        c = min(c, vec3(1.)); float l = max(c.r, max(c.g, c.b));
        gl_FragColor = vec4(c, l);
      }`,
  }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2; mesh.frustumCulled = false;
  const object = new THREE.Group(); object.add(mesh);
  return {
    object, height: 0.03,
    tick(t, clock) { mat.uniforms.uT.value = clock; mat.uniforms.uTip.value = len * easeInOut(ramp(t, draw)) + (t >= draw ? 1 : 0); },
  };
};
