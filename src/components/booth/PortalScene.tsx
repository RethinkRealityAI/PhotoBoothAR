/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * PortalScene: the AR doorway (`?ar=portal:<world id>`, lib/scenes). An arch
 * of light stands on the real floor with another place behind it; walk through
 * and that place is all around you, with the room now seen through the arch.
 *
 * How it is drawn, back to front, in WorldStage's transparent canvas (the
 * booth composites it over the tracked camera picture, so photos and clips get
 * it for free):
 *   inside only: the place everywhere, then a hole cut where the arch is
 *   the arch: the place through it (outside), its rim of light, its glow
 *   the light it throws on the floor, and the event's name over it
 * The place is a 360 picture laid on a floor and a far dome, so its ground is
 * the real ground and it shifts as the guest walks, not just as they turn.
 * People in the camera picture (PersonMask, a few times a second) are never
 * painted over: a friend walking through the arch is standing in the place.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { WorldSession } from '../../lib/world/xr8World';
import type { SceneWorld } from '../../lib/scenes/sceneSpec';
import { loadScenePicture } from '../../lib/scenes/sceneStage';
import { lightOf, type Rgb } from '../../lib/scenes/sceneRenderer';
import { averageCost, segmentInterval } from '../../lib/scenes/sceneMath';
import { MASK_SIZE, PersonMask } from '../../lib/scenes/personMask';
import { REFINE, VERT } from '../../lib/scenes/sceneShaders';
import { drawNameInLights, NEON_FACE } from '../../lib/scenes/nameInLights';
import { coverCropRect } from '../../lib/shaders';
import { DOOR_H, DOOR_HALF_W, PORTAL_FAR, PORTAL_START, portalStep, wrapSpan, type PortalPass } from '../../lib/scenes/portalMath';

/** The arch's own footprint, for WorldStage's reticle. */
export const PORTAL_WIDTH = DOOR_HALF_W * 2 + 0.3;

const OPEN_MS = 1300;
/** Between two looks for people. The place behind them moves every picture. */
const PEOPLE_MIN_MS = 45;
/** The name over the arch: drawNameInLights' canvas is twice as wide as tall. */
const SIGN_W = 1.5;
const QUAD_W = 2.6, QUAD_H = 3.2;

const COMMON = /* glsl */`
precision highp float;
uniform sampler2D uWorld, uPeople;
uniform vec3 uCam;          // the phone, in the doorway's space (metres)
uniform float uHeading, uSpan, uVSpan, uGround, uPeopleOn, uFlash;
uniform vec2 uRes;
const float PI = 3.14159265;
/** The place in direction d from the phone, both in the doorway's space. */
vec3 place(vec3 d){
  vec3 v = d;
  if (uGround > .5) {
    // Lay the picture on a floor and a dome 16 m away, seen from where it was taken.
    float b = dot(uCam, d), c = dot(uCam, uCam) - 256.;
    float t = -b + sqrt(max(b * b - c, 0.));
    if (d.y < -.001) t = min(t, uCam.y / -d.y);
    v = uCam + d * t - vec3(0., 1.6, 0.);
  }
  v = normalize(v);
  float lon = atan(v.x, -v.z), lat = asin(clamp(v.y, -1., 1.));
  vec2 uv = vec2(uHeading + lon / uSpan, .5 - lat / uVSpan);
  if (uGround > .5) uv.y = clamp(uv.y, .002, .998);
  // The seam behind the guest must not read the smallest mip.
  vec2 dl = vec2(dFdx(lon), dFdy(lon)); dl -= 2. * PI * floor(dl / (2. * PI) + .5);
  vec2 dt = vec2(dFdx(lat), dFdy(lat));
  return textureGrad(uWorld, uv, vec2(dl.x / uSpan, -dt.x / uVSpan), vec2(dl.y / uSpan, -dt.y / uVSpan)).rgb;
}
/** 1 where nobody is in the camera picture. */
float clear(){ return 1. - uPeopleOn * texture2D(uPeople, gl_FragCoord.xy / uRes).r; }
`;

const DOME_VERT = /* glsl */`
uniform mat4 uUnproject; uniform mat3 uToDoor; varying vec3 vDir;
void main(){ vec4 p = uUnproject * vec4(position.xy, 1., 1.); vDir = uToDoor * (p.xyz / p.w); gl_Position = vec4(position.xy, 1., 1.); }`;
const DOME_FRAG = /* glsl */`${COMMON}
varying vec3 vDir;
void main(){ float a = clear(); gl_FragColor = vec4(mix(place(normalize(vDir)), vec3(1.), uFlash) * a, a); }`;

const ARCH_VERT = /* glsl */`
varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const ARCH_SHAPE = /* glsl */`
uniform float uTime, uOpen;
/** Signed distance to the arch: negative inside the opening. */
float arch(vec2 p){
  float w = ${DOOR_HALF_W.toFixed(3)} * mix(.02, 1., uOpen), top = ${DOOR_H.toFixed(3)} * smoothstep(0., .55, uOpen) + .001;
  float cy = max(top - w, 0.);
  return p.y > cy ? length(p - vec2(0., cy)) - w : abs(p.x) - w;
}
`;
const HOLE_FRAG = /* glsl */`
precision highp float;
${ARCH_SHAPE}
varying vec3 vPos;
void main(){ float d = arch(vPos.xy); gl_FragColor = vec4(0., 0., 0., 1. - smoothstep(-.006, .006, d)); }`;
const ARCH_FRAG = /* glsl */`${COMMON}${ARCH_SHAPE}
uniform vec3 uA, uB; uniform float uInside;
varying vec3 vPos;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec2 p = vPos.xy;
  float d = arch(p), on = smoothstep(0., .12, uOpen);
  vec3 c = vec3(0.); float a = 0.;
  if (uInside < .5) {
    // The place, bent a little where it meets the rim like the edge of a drop.
    vec2 e = vec2(dFdx(d), dFdy(d));
    vec2 n = normalize(p - vec2(0., clamp(p.y, 0., ${(DOOR_H - DOOR_HALF_W).toFixed(3)})) + 1e-4);
    float bend = exp(min(d, 0.) * 16.);
    vec3 dir = normalize(vPos - uCam);
    dir = normalize(dir - vec3(n * bend * .2, 0.));
    float inn = 1. - smoothstep(-.004, .004, d);
    vec3 w = mix(place(dir), vec3(1.), uFlash);
    w += mix(uA, vec3(1.), .4) * bend * .5;
    c = w * inn; a = inn;
  }
  // The rim: a white-hot line with the event's colours running along it.
  float run = noise(vec2(atan(p.x, p.y - 1.1) * 2.4, uTime * .55)) * .6 + noise(vec2(p.y * 2.6 - uTime * .9, p.x * 3.)) * .4;
  vec3 ink = mix(uA, uB, smoothstep(.3, .7, run));
  float ad = abs(d);
  float line = 1. - smoothstep(.010, .022, ad);
  float close = exp(-ad * 34.), wide = exp(-max(d, 0.) * mix(7., 4.2, run)) * step(0., d);
  vec3 g = vec3(1.) * line + ink * close * 1.15 + ink * wide * (.28 + .5 * run) * smoothstep(0., .45, p.y);
  // The threshold: a thin line of light where the two floors meet.
  g += mix(ink, vec3(1.), .75) * exp(-p.y * 55.) * (1. - smoothstep(-.03, .0, d)) * .85;
  // Sparks lifting off it.
  vec2 cell = vec2(p.x * 9., p.y * 9. - uTime * .8), id = floor(cell), q = fract(cell) - .5;
  float r = h21(id), tw = pow(.5 + .5 * sin(uTime * (1.5 + r * 3.) + r * 40.), 6.);
  q -= (vec2(h21(id + 7.), h21(id + 19.)) - .5) * .6;
  g += mix(ink, vec3(1.), .6) * step(.62, r) * tw * .0016 / (dot(q, q) + .0016) * exp(-max(d, 0.) * 4.5) * step(-.02, d);
  // Out to nothing before the edge of what is drawn, and into the floor.
  g *= (1. - smoothstep(${(QUAD_W / 2 - 0.5).toFixed(2)}, ${(QUAD_W / 2).toFixed(2)}, abs(p.x))) * (1. - smoothstep(${(QUAD_H - 0.6).toFixed(2)}, ${QUAD_H.toFixed(2)}, p.y)) * on;
  g = min(g, vec3(1.));
  float ga = max(g.r, max(g.g, g.b));
  float seen = clear();
  gl_FragColor = vec4(g + c * (1. - ga), ga + a * (1. - ga)) * seen;
}`;
const SPILL_FRAG = /* glsl */`
precision highp float;
uniform vec3 uA, uLight; uniform float uOpen, uPeopleOn; uniform sampler2D uPeople; uniform vec2 uRes;
varying vec3 vPos;
void main(){
  // vPos: x across, y out from the arch.
  float side = abs(vPos.x) / (${DOOR_HALF_W.toFixed(3)} + abs(vPos.y) * .55), out1 = abs(vPos.y);
  float k = (1. - smoothstep(.35, 1.25, side)) * exp(-out1 * 1.7) * smoothstep(.2, 1., uOpen);
  vec3 c = mix(uLight, uA, .35) * k * .75;
  float a = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c, a) * (1. - uPeopleOn * texture2D(uPeople, gl_FragCoord.xy / uRes).r);
}`;
const SIGN_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uSign, uPeople; uniform float uOpen, uPeopleOn; uniform vec2 uRes; varying vec2 vUv;
void main(){ gl_FragColor = texture2D(uSign, vUv) * smoothstep(.75, 1., uOpen) * (1. - uPeopleOn * texture2D(uPeople, gl_FragCoord.xy / uRes).r); }`;

const strip = (s: string) => s.replace('#version 300 es\n', '');

export interface PortalSceneProps {
  world: SceneWorld;
  /** The event's two glow colours (0..1) and the name over the arch. */
  colors: readonly [Rgb, Rgb];
  name: string;
  engine: WorldSession | null;
  /** Placed (not being aimed): the arch opens and can be walked through. */
  open: boolean;
  onReady: () => void;
  onError: () => void;
  onInside: (inside: boolean) => void;
}

export default function PortalScene({ world, colors, name, engine, open, onReady, onError, onInside }: PortalSceneProps) {
  const gl = useThree((s) => s.gl);
  const group = useRef<THREE.Group>(null);
  const dome = useRef<THREE.Mesh>(null);
  const hole = useRef<THREE.Mesh>(null);
  const archMesh = useRef<THREE.Mesh>(null);
  const pass = useRef<PortalPass>(PORTAL_START);
  const lastZ = useRef(1);
  const openedAt = useRef(Number.NaN);
  const flash = useRef(0);
  const cb = useRef({ onReady, onError, onInside });
  cb.current = { onReady, onError, onInside };

  const kit = useMemo(() => {
    const shared = {
      uWorld: { value: null as THREE.Texture | null }, uPeople: { value: null as THREE.Texture | null }, uPeopleOn: { value: 0 },
      uCam: { value: new THREE.Vector3(0, 1.4, 2) }, uRes: { value: new THREE.Vector2(1, 1) },
      uHeading: { value: 0.5 }, uSpan: { value: Math.PI * 2 }, uVSpan: { value: Math.PI }, uGround: { value: 1 }, uFlash: { value: 0 },
      uTime: { value: 0 }, uOpen: { value: 0 }, uInside: { value: 0 },
      uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uLight: { value: new THREE.Vector3(1, 1, 1) },
      uUnproject: { value: new THREE.Matrix4() }, uToDoor: { value: new THREE.Matrix3() }, uSign: { value: null as THREE.Texture | null },
    };
    const glow = {
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, uniforms: shared,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    } as const;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const archGeo = new THREE.PlaneGeometry(QUAD_W, QUAD_H).translate(0, QUAD_H / 2, 0);
    return {
      shared, tri, archGeo,
      spillGeo: new THREE.PlaneGeometry(4, 5),
      dome: new THREE.ShaderMaterial({ ...glow, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG }),
      hole: new THREE.ShaderMaterial({
        ...glow, vertexShader: ARCH_VERT, fragmentShader: HOLE_FRAG,
        blendSrc: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor,
      }),
      arch: new THREE.ShaderMaterial({ ...glow, vertexShader: ARCH_VERT, fragmentShader: ARCH_FRAG }),
      spill: new THREE.ShaderMaterial({ ...glow, vertexShader: ARCH_VERT, fragmentShader: SPILL_FRAG }),
      sign: new THREE.ShaderMaterial({
        ...glow, side: THREE.FrontSide, fragmentShader: SIGN_FRAG,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      }),
    };
  }, []);
  useEffect(() => () => {
    kit.tri.dispose(); kit.archGeo.dispose(); kit.spillGeo.dispose();
    for (const m of [kit.dome, kit.hole, kit.arch, kit.spill, kit.sign]) m.dispose();
    kit.shared.uWorld.value?.dispose();
    kit.shared.uSign.value?.dispose();
  }, [kit]);

  useEffect(() => {
    kit.shared.uA.value.set(...colors[0]);
    kit.shared.uB.value.set(...colors[1]);
  }, [kit, colors]);

  // The name over the arch, in the same lights as the Name in Lights scene.
  useEffect(() => {
    let alive = true;
    const draw = () => {
      if (!alive) return;
      const t = new THREE.CanvasTexture(drawNameInLights(name, colors));
      t.premultiplyAlpha = true;
      kit.shared.uSign.value?.dispose();
      kit.shared.uSign.value = t;
    };
    draw();
    // Canvas text never fetches a font: ask for it, then draw the sign again.
    document.fonts?.load(`120px ${NEON_FACE}`).then(draw, () => { /* the fallback face stays */ });
    return () => { alive = false; };
  }, [kit, name, colors]);

  // The place itself. A new one arrives in a flash of light, where the guest stands.
  useEffect(() => {
    let alive = true;
    loadScenePicture(world.image).then((img) => {
      if (!alive) { if ('close' in img) img.close(); return; }
      const t = new THREE.Texture(img);
      t.flipY = false;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      const full = world.span >= 359;
      t.wrapS = full ? THREE.RepeatWrapping : THREE.MirroredRepeatWrapping;
      t.wrapT = full ? THREE.ClampToEdgeWrapping : THREE.MirroredRepeatWrapping;
      t.needsUpdate = true;
      gl.initTexture(t); // upload now, not on the first picture that shows it
      const light = lightOf(img, img.width, img.height, world.heading, world.span);
      if ('close' in img) img.close();
      const u = kit.shared, had = u.uWorld.value;
      const span = THREE.MathUtils.degToRad(wrapSpan(world.span));
      u.uWorld.value = t;
      u.uHeading.value = world.heading;
      u.uSpan.value = span;
      u.uVSpan.value = full ? Math.PI : span * img.height / img.width;
      u.uGround.value = full ? 1 : 0;
      u.uLight.value.set(light.tint[0], light.tint[1], light.tint[2]).multiplyScalar(light.gain * 0.8);
      if (had) { had.dispose(); flash.current = 1; }
      cb.current.onReady();
    }).catch((e) => { console.warn('[PortalScene]', e); if (alive) cb.current.onError(); });
    return () => { alive = false; };
  }, [world, gl, kit]);

  // People are never painted over (8th Wall's picture only: the fallback has none to pair with).
  const people = useMemo(() => {
    const mask = new THREE.DataTexture(new Uint8Array(MASK_SIZE * MASK_SIZE), MASK_SIZE, MASK_SIZE, THREE.RedFormat);
    mask.minFilter = mask.magFilter = THREE.LinearFilter;
    const target = new THREE.WebGLRenderTarget(432, 768, { depthBuffer: false });
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('aPos', new THREE.BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); // three counts vertices from it
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: strip(VERT), fragmentShader: strip(REFINE), depthTest: false, depthWrite: false,
      uniforms: { uCam: { value: null as THREE.Texture | null }, uMask: { value: mask }, uCrop0: { value: new THREE.Vector2() }, uCrop1: { value: new THREE.Vector2(1, 1) } },
    });
    const mesh = new THREE.Mesh(quad, mat);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    return { mask, target, quad, mat, scene, cam: new THREE.Camera(), finder: null as PersonMask | null, picture: null as THREE.CanvasTexture | null, key: -1, at: 0, cost: Number.NaN, errors: 0 };
  }, []);
  useEffect(() => {
    if (!engine) return;
    let alive = true;
    PersonMask.create().then((f) => {
      if (alive) people.finder = f; else f.close();
    }).catch((e) => console.warn('[PortalScene] nobody will be cut out', e));
    return () => { alive = false; people.finder?.close(); people.finder = null; };
  }, [engine, people]);
  useEffect(() => () => {
    people.mask.dispose(); people.target.dispose(); people.quad.dispose(); people.mat.dispose(); people.picture?.dispose();
  }, [people]);

  const findPeople = (now: number) => {
    const f = engine?.frame() ?? null;
    if (!f || !people.finder || people.errors > 3 || f.key === people.key) return;
    if (now - people.at < Math.max(PEOPLE_MIN_MS, segmentInterval(people.cost))) return;
    people.key = f.key;
    people.at = now;
    try {
      const size = gl.getDrawingBufferSize(kit.shared.uRes.value);
      const c = coverCropRect(f.width, f.height, size.x / size.y);
      people.cost = averageCost(people.cost, people.finder.update(f.source, c.sx, c.sy, c.sw, c.sh));
      (people.mask.image.data as Uint8Array).set(people.finder.bytes);
      people.mask.needsUpdate = true;
      const u = people.mat.uniforms;
      if (people.picture === null || people.picture.image !== f.source) {
        people.picture?.dispose();
        people.picture = new THREE.CanvasTexture(f.source as HTMLCanvasElement);
        people.picture.flipY = false;
        people.picture.generateMipmaps = false;
        people.picture.minFilter = THREE.LinearFilter;
      }
      people.picture.needsUpdate = true;
      u.uCam.value = people.picture;
      u.uCrop0.value.set(c.sx / f.width, c.sy / f.height);
      u.uCrop1.value.set((c.sx + c.sw) / f.width, (c.sy + c.sh) / f.height);
      const prev = gl.getRenderTarget();
      gl.setRenderTarget(people.target);
      gl.render(people.scene, people.cam);
      gl.setRenderTarget(prev);
      kit.shared.uPeople.value = people.target.texture;
      kit.shared.uPeopleOn.value = people.finder.cover > 0.004 ? 1 : 0;
    } catch (e) {
      if (++people.errors > 3) { console.warn('[PortalScene] nobody will be cut out', e); kit.shared.uPeopleOn.value = 0; }
    }
  };

  const local = useMemo(() => new THREE.Vector3(), []);
  const rot = useMemo(() => new THREE.Matrix3(), []);
  // WorldScene's step (priority -1) has set this picture's camera and the arch's spot.
  useFrame(({ camera, clock }, dt) => {
    const g = group.current;
    if (!g) return;
    const now = performance.now(), u = kit.shared;
    gl.getDrawingBufferSize(u.uRes.value);
    u.uTime.value = clock.elapsedTime;
    flash.current = Math.max(0, flash.current - dt / 0.7);
    u.uFlash.value = flash.current * flash.current;
    if (!open) openedAt.current = Number.NaN;
    else if (Number.isNaN(openedAt.current)) openedAt.current = now;
    const t = open ? Math.min(1, (now - openedAt.current) / OPEN_MS) : 1;
    // While aiming, the arch shows nearly open; placed, it is drawn open from a line of light.
    u.uOpen.value = open ? 1 - Math.pow(1 - t, 3) : 0.9;

    g.updateWorldMatrix(true, false);
    local.copy(camera.position);
    g.worldToLocal(local);
    u.uCam.value.copy(local);
    // Direction only: the arch's turn, not its size.
    const e = g.matrixWorld.elements, s = Math.hypot(e[0], e[1], e[2]) || 1;
    u.uToDoor.value.set(e[0] / s, e[1] / s, e[2] / s, e[4] / s, e[5] / s, e[6] / s, e[8] / s, e[9] / s, e[10] / s)
      .multiply(rot.setFromMatrix4(camera.matrixWorld));
    u.uUnproject.value.copy(camera.projectionMatrixInverse);

    const before = pass.current;
    if (open && t > 0.5 && engine) pass.current = portalStep(before, local.x, local.y, local.z, lastZ.current);
    else if (!open) pass.current = PORTAL_START;
    lastZ.current = local.z;
    const { inside, through } = pass.current;
    if (inside !== before.inside) cb.current.onInside(inside);
    u.uInside.value = inside ? 1 : 0;
    if (dome.current) dome.current.visible = inside && g.visible;
    // In the doorway itself there is no arch to see: only where the guest now is.
    const near = through !== null && Math.abs(local.z) <= PORTAL_FAR;
    if (hole.current) hole.current.visible = inside && !near;
    if (archMesh.current) archMesh.current.visible = !near;
    // Not while aiming: on a slow phone its pauses would keep the tracker from settling.
    if (open) findPeople(now);
    else u.uPeopleOn.value = 0;
  });

  return (
    <group ref={group}>
      <mesh ref={dome} geometry={kit.tri} material={kit.dome} frustumCulled={false} renderOrder={1} visible={false} />
      <mesh ref={hole} geometry={kit.archGeo} material={kit.hole} renderOrder={2} visible={false} />
      <mesh geometry={kit.spillGeo} material={kit.spill} rotation-x={-Math.PI / 2} position={[0, 0.003, 0]} renderOrder={3} />
      <mesh ref={archMesh} geometry={kit.archGeo} material={kit.arch} renderOrder={4} />
      {[0, Math.PI].map((r) => (
        <mesh key={r} material={kit.sign} position={[0, DOOR_H + SIGN_W / 4, 0]} rotation-y={r} renderOrder={5}>
          <planeGeometry args={[SIGN_W, SIGN_W / 2]} />
        </mesh>
      ))}
    </group>
  );
}
