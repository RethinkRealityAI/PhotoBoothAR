/**
 * Decorate mode: painting on 3D pieces, all on the GPU (projective texture
 * painting). Ported from MEDIALIFE's Spray Enhanced (paint.js), typed, with
 * the paint atlas read from the GLB's own TEXCOORD_1.
 *
 * Every placed piece ("paintable") owns a paint layer: a render target laid
 * out by the piece's paint atlas (attribute `paintUv`: one non-overlapping UV
 * square over all its parts). The piece's own materials stay as they are and
 * show the paint layer on top (premultiplied colour + coverage), with the
 * paint's own finish.
 *
 * A stroke is a "brush camera": a narrow perspective camera at the nozzle
 * looking down the spray direction; its view cone IS the spray cone. One stamp:
 *   1. depth pass: every paintable seen from the brush camera, for occlusion;
 *   2. paint pass per paintable in the cone: the piece is drawn in UV space
 *      (gl_Position = paintUv) into its paint layer; each texel projects its
 *      world position into the brush camera and gets paint when it is inside
 *      the cone, faces the nozzle and is not hidden behind something;
 *   3. dilate: texels just outside the charts copy their neighbour, so seams
 *      never show a line.
 * Paint lands where the spray hits in the room, wraps over curves and across
 * UV seams, and never goes through a piece to its far side.
 */
import * as THREE from 'three';

/** Brush camera layer: only paintable parts are seen by it. */
export const PAINT_LAYER = 2;

export type PaintMode = 'spray' | 'marker' | 'fill' | 'decal' | 'erase' | 'eraseSpray';
const MODE: Record<PaintMode, number> = { spray: 0, marker: 1, fill: 2, decal: 3, erase: 4, eraseSpray: 5 };

const VERT = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
attribute vec2 paintUv;
varying vec3 vW; varying vec3 vN;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vN = normalize(mat3(modelMatrix) * objectNormal);
  gl_Position = vec4(paintUv * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAG = /* glsl */`
#include <packing>
uniform mat4 uVP; uniform vec3 uPos; uniform sampler2D uDepth; uniform float uNear, uFar;
uniform vec3 uColor; uniform float uAmt; uniform int uMode; uniform float uSeed; uniform float uHard;
uniform sampler2D uDecal; uniform vec2 uDecalK;
varying vec3 vW; varying vec3 vN;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32 + uSeed); return fract(p.x * p.y); }
void main() {
  vec3 toNoz = uPos - vW; float dist = length(toNoz);
  float facing = dot(normalize(vN), toNoz / max(dist, 1e-5));
  if (uMode == 2) { gl_FragColor = vec4(uColor, 1.0); return; }
  vec4 c = uVP * vec4(vW, 1.0);
  if (c.w <= 0.0) discard;
  vec3 ndc = c.xyz / c.w;
  if (abs(ndc.x) > 1.0 || abs(ndc.y) > 1.0) discard;
  float sd = unpackRGBAToDepth(texture2D(uDepth, ndc.xy * 0.5 + 0.5));
  float zHit = -perspectiveDepthToViewZ(sd, uNear, uFar), zMe = -perspectiveDepthToViewZ(ndc.z * 0.5 + 0.5, uNear, uFar);
  if (zMe > zHit + 0.006 + zMe * 0.012) discard;
  float face = smoothstep(0.03, 0.35, facing);
  if (face <= 0.0) discard;
  float r = length(ndc.xy);
  float a = 0.0;
  if (uMode == 0 || uMode == 5) {
    if (r > 1.0) discard;
    float core = 1.0 - smoothstep(0.25, 1.0, r);
    float grain = hash(gl_FragCoord.xy);
    a = uAmt * core * mix(0.35, 1.0, grain) * face;
    if (r > 0.75 && grain > 0.985 - 0.02 * uAmt) a = max(a, 0.5 * face);
  } else if (uMode == 1 || uMode == 4) {
    a = (1.0 - smoothstep(1.0 - uHard, 1.0, r)) * face * uAmt;
  } else if (uMode == 3) {
    vec2 d = ndc.xy * uDecalK * 0.5 + 0.5;
    if (d.x < 0.0 || d.y < 0.0 || d.x > 1.0 || d.y > 1.0) discard;
    vec4 t = texture2D(uDecal, d);
    a = t.a * step(0.08, facing);
    gl_FragColor = vec4(t.rgb * a, a); return;
  }
  if (a <= 0.002) discard;
  if (uMode >= 4) { gl_FragColor = vec4(0.0, 0.0, 0.0, a); return; }
  gl_FragColor = vec4(uColor * a, a);
}`;
const MASK_FRAG = /* glsl */`void main() { gl_FragColor = vec4(1.0); }`;
const QUAD_VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DILATE_FRAG = /* glsl */`
uniform sampler2D src; uniform sampler2D mask; uniform vec2 px; varying vec2 vUv;
void main() {
  vec4 c = texture2D(src, vUv);
  if (texture2D(mask, vUv).r > 0.5) { gl_FragColor = c; return; }
  vec4 best = c; float bw = 0.0;
  for (int i = 1; i <= 4; i++) {
    for (int k = 0; k < 8; k++) {
      float an = float(k) * 0.7853982;
      vec2 o = vec2(cos(an), sin(an)) * px * float(i);
      if (texture2D(mask, vUv + o).r > 0.5 && bw < 0.5) { best = texture2D(src, vUv + o); bw = 1.0; }
    }
  }
  gl_FragColor = best;
}`;
const COPY_FRAG = /* glsl */`uniform sampler2D src; varying vec2 vUv; void main() { gl_FragColor = texture2D(src, vUv); }`;

/** The paint's own finish on one piece. */
export type PaintFinish = 'gloss' | 'matte' | 'metal' | 'glow';
export const FINISH_VALUES: Record<PaintFinish, { rough: number; metal: number; glow: number }> = {
  gloss: { rough: 0.25, metal: 0, glow: 0 },
  matte: { rough: 0.85, metal: 0, glow: 0 },
  metal: { rough: 0.22, metal: 1, glow: 0 },
  glow: { rough: 0.5, metal: 0, glow: 0.9 },
};

interface PaintUniforms {
  map: { value: THREE.Texture };
  rough: { value: number };
  metal: { value: number };
  glow: { value: number };
}

export interface Paintable {
  root: THREE.Object3D;
  parts: THREE.Mesh[];
  raw: THREE.WebGLRenderTarget;
  disp: THREE.WebGLRenderTarget;
  mask: THREE.WebGLRenderTarget;
  undo: THREE.WebGLRenderTarget[];
  dirty: boolean;
  gen: number;
  u: PaintUniforms;
  scene: THREE.Scene;
}

export interface StampSpec {
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  up: THREE.Vector3;
  /** Half angle of the cone (radians). */
  half: number;
  mode: PaintMode;
  /** Linear colour. */
  color?: THREE.Color;
  amt?: number;
  hard?: number;
  decal?: { tex: THREE.Texture; aspect: number };
  only?: Paintable;
}

/**
 * Give a loaded piece the attribute the painter draws by: its TEXCOORD_1
 * (three's `uv1`) becomes `paintUv`. Returns the meshes that can take paint
 * (null when the piece has no paint atlas at all).
 */
export function preparePaintParts(root: THREE.Object3D): THREE.Mesh[] | null {
  const parts: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry as THREE.BufferGeometry;
    const atlas = g.getAttribute('paintUv') ?? g.getAttribute('uv1');
    if (!atlas) return;
    if (!g.getAttribute('paintUv')) {
      g.setAttribute('paintUv', atlas);
      // `uv1` would also switch on three's own second-UV path in some materials.
      g.deleteAttribute('uv1');
    }
    parts.push(m);
  });
  return parts.length > 0 ? parts : null;
}

export function createPainter(renderer: THREE.WebGLRenderer, { res = 1024, undoDepth = 10 } = {}) {
  const rtOpts: THREE.RenderTargetOptions = {
    type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
    generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  };
  const mkRT = () => new THREE.WebGLRenderTarget(res, res, rtOpts);
  const depthRT = new THREE.WebGLRenderTarget(256, 256, {
    type: THREE.UnsignedByteType, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  const brush = new THREE.PerspectiveCamera(5, 1, 0.02, 20);
  brush.layers.set(PAINT_LAYER);
  const depthCam = brush.clone();
  depthCam.layers.set(PAINT_LAYER);
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  blank.needsUpdate = true;
  const U = {
    uVP: { value: new THREE.Matrix4() }, uPos: { value: new THREE.Vector3() }, uDepth: { value: depthRT.texture },
    uNear: { value: brush.near }, uFar: { value: brush.far }, uColor: { value: new THREE.Color() }, uAmt: { value: 1 },
    uMode: { value: 0 }, uSeed: { value: 0 }, uHard: { value: 0.15 }, uDecal: { value: blank as THREE.Texture },
    uDecalK: { value: new THREE.Vector2(1, 1) },
  };
  const blendOver = {
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  } as const;
  const blendErase = {
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  } as const;
  const base = { vertexShader: VERT, uniforms: U, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true };
  const paintMat = new THREE.ShaderMaterial({ ...base, fragmentShader: FRAG, ...blendOver });
  const eraseMat = new THREE.ShaderMaterial({ ...base, fragmentShader: FRAG, ...blendErase });
  const maskMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: MASK_FRAG, uniforms: {}, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  quadScene.add(quad);
  const dilateMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT, fragmentShader: DILATE_FRAG,
    uniforms: { src: { value: null }, mask: { value: null }, px: { value: new THREE.Vector2(1 / res, 1 / res) } },
    depthTest: false, depthWrite: false,
  });
  const copyMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT, fragmentShader: COPY_FRAG, uniforms: { src: { value: null } },
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });

  const all: Paintable[] = [];
  /** Every paintable lives in here; add it to the AR scene. */
  const world = new THREE.Scene();
  world.name = 'decor-paint-world';

  // Render state we touch, saved and given back (R3F owns the renderer).
  const saved = { rt: null as THREE.WebGLRenderTarget | null, clear: new THREE.Color(), alpha: 1, autoClear: true };
  function begin() {
    saved.rt = renderer.getRenderTarget();
    renderer.getClearColor(saved.clear);
    saved.alpha = renderer.getClearAlpha();
    saved.autoClear = renderer.autoClear;
    renderer.autoClear = false;
  }
  function end() {
    renderer.setRenderTarget(saved.rt);
    renderer.setClearColor(saved.clear, saved.alpha);
    renderer.autoClear = saved.autoClear;
  }
  function blit(mat: THREE.Material, target: THREE.WebGLRenderTarget) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }

  function patch(mat: THREE.Material, P: Paintable): THREE.Material {
    const src = mat as THREE.MeshStandardMaterial;
    const m: THREE.MeshStandardMaterial = src.isMeshStandardMaterial
      ? src.clone()
      : new THREE.MeshStandardMaterial({
        color: src.color ? src.color.clone() : 0xffffff, map: src.map ?? null, roughness: 0.6, metalness: 0,
        transparent: src.transparent, opacity: src.opacity, side: src.side, name: src.name,
      });
    m.userData.paint = P.u;
    m.onBeforeCompile = paintCompile;
    m.customProgramCacheKey = () => 'decor-paint';
    return m;
  }

  // brush-camera culling would drop parts outside the cone: off during UV passes
  function withAll(P: Paintable, fn: () => void) {
    const fc: [THREE.Object3D, boolean][] = [];
    P.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { fc.push([o, o.frustumCulled]); o.frustumCulled = false; } });
    fn();
    for (const [o, f] of fc) o.frustumCulled = f;
  }

  /** root: the piece (scaled/positioned inside a group the stage owns). parts: meshes that take paint. */
  function makePaintable(root: THREE.Object3D, parts: THREE.Mesh[]): Paintable {
    const raw = mkRT(), disp = mkRT(), mask = mkRT();
    const P: Paintable = {
      root, parts, raw, disp, mask, undo: [], dirty: true, gen: 0,
      u: { map: { value: disp.texture }, rough: { value: FINISH_VALUES.gloss.rough }, metal: { value: 0 }, glow: { value: 0 } },
      scene: new THREE.Scene(),
    };
    P.scene.add(root);
    world.add(P.scene);
    for (const m of parts) {
      m.layers.enable(PAINT_LAYER);
      m.material = Array.isArray(m.material) ? m.material.map((x) => patch(x, P)) : patch(m.material, P);
    }
    begin();
    renderer.setClearColor(0x000000, 0);
    for (const t of [raw, disp, mask]) { renderer.setRenderTarget(t); renderer.clear(true, false, false); }
    P.scene.overrideMaterial = maskMat;
    brush.position.set(0, 0, 0);
    brush.updateMatrixWorld();
    renderer.setRenderTarget(mask);
    withAll(P, () => renderer.render(P.scene, brush));
    P.scene.overrideMaterial = null;
    end();
    all.push(P);
    return P;
  }

  function dispose(P: Paintable) {
    const i = all.indexOf(P);
    if (i >= 0) all.splice(i, 1);
    world.remove(P.scene);
    for (const t of [P.raw, P.disp, P.mask, ...P.undo]) t.dispose();
    P.undo = [];
  }

  const _t = new THREE.Vector3(), _s = new THREE.Sphere(), _c = new THREE.Vector3(), _box = new THREE.Box3();
  function aimBrush(origin: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, half: number) {
    brush.fov = THREE.MathUtils.radToDeg(half * 2);
    brush.aspect = 1;
    brush.updateProjectionMatrix();
    brush.position.copy(origin);
    brush.up.copy(up);
    brush.lookAt(_t.copy(origin).add(dir));
    brush.updateMatrixWorld();
    depthCam.fov = brush.fov;
    depthCam.projectionMatrix.copy(brush.projectionMatrix);
    depthCam.position.copy(brush.position);
    depthCam.quaternion.copy(brush.quaternion);
    depthCam.updateMatrixWorld();
    U.uVP.value.multiplyMatrices(brush.projectionMatrix, brush.matrixWorldInverse);
    U.uPos.value.copy(origin);
  }
  function inCone(P: Paintable, origin: THREE.Vector3, dir: THREE.Vector3, half: number): boolean {
    _box.setFromObject(P.root).getBoundingSphere(_s);
    _c.copy(_s.center).sub(origin);
    const along = _c.dot(dir);
    if (along < -_s.radius) return false;
    const perp = Math.sqrt(Math.max(_c.lengthSq() - along * along, 0));
    return perp < _s.radius + Math.max(along, 0) * Math.tan(half) + 0.02;
  }

  /** One stamp. Returns the paintables it touched. */
  function stamp(s: StampSpec): Paintable[] {
    const targets = (s.only ? [s.only] : all).filter((P) => P.root.visible && inCone(P, s.origin, s.dir, s.half));
    if (targets.length === 0) return [];
    begin();
    aimBrush(s.origin, s.dir, s.up, s.half);
    world.updateMatrixWorld(true);
    renderer.setRenderTarget(depthRT);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear(true, true, false);
    world.overrideMaterial = depthMat;
    renderer.render(world, depthCam);
    world.overrideMaterial = null;
    U.uMode.value = MODE[s.mode];
    U.uAmt.value = s.amt ?? 1;
    U.uHard.value = s.hard ?? 0.15;
    U.uSeed.value = Math.random() * 97;
    if (s.color) U.uColor.value.copy(s.color);
    if (s.decal) {
      U.uDecal.value = s.decal.tex;
      const a = s.decal.aspect || 1;
      U.uDecalK.value.set(a >= 1 ? 1 : 1 / a, a >= 1 ? a : 1);
    }
    const mat = s.mode === 'erase' || s.mode === 'eraseSpray' ? eraseMat : paintMat;
    for (const P of targets) {
      P.scene.overrideMaterial = mat;
      renderer.setRenderTarget(P.raw);
      withAll(P, () => renderer.render(P.scene, brush));
      P.scene.overrideMaterial = null;
      P.dirty = true;
      P.gen++;
    }
    end();
    return targets;
  }

  /** After strokes: refresh what the pieces show (dilated across chart edges). */
  function update() {
    let any = false;
    for (const P of all) {
      if (!P.dirty) continue;
      if (!any) { begin(); any = true; }
      dilateMat.uniforms.src.value = P.raw.texture;
      dilateMat.uniforms.mask.value = P.mask.texture;
      blit(dilateMat, P.disp);
      P.dirty = false;
    }
    if (any) end();
  }

  function snapshot(P: Paintable) {
    const t = P.undo.length >= undoDepth ? P.undo.shift()! : mkRT();
    begin();
    copyMat.uniforms.src.value = P.raw.texture;
    blit(copyMat, t);
    end();
    P.undo.push(t);
  }
  function undo(P: Paintable): boolean {
    const t = P.undo.pop();
    if (!t) return false;
    begin();
    copyMat.uniforms.src.value = t.texture;
    blit(copyMat, P.raw);
    end();
    t.dispose();
    P.dirty = true;
    P.gen++;
    return true;
  }
  function clear(P: Paintable) {
    begin();
    renderer.setRenderTarget(P.raw);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    end();
    P.dirty = true;
    P.gen++;
  }
  function setFinish(P: Paintable, f: PaintFinish) {
    const v = FINISH_VALUES[f];
    P.u.rough.value = v.rough;
    P.u.metal.value = v.metal;
    P.u.glow.value = v.glow;
  }
  /** Compile every program once while loading (a mid-session compile stalls the AR engine). */
  function warm(P: Paintable, camera: THREE.Camera) {
    const origin = new THREE.Vector3(0, 0, 50), dir = new THREE.Vector3(0, 0, -1), up = new THREE.Vector3(0, 1, 0);
    const gen = P.gen;
    stamp({ origin, dir, up, half: 0.0001, mode: 'spray', color: new THREE.Color(0), amt: 0, only: P });
    stamp({ origin, dir, up, half: 0.0001, mode: 'erase', amt: 0, only: P });
    P.gen = gen;
    update();
    try { renderer.compile(P.scene, camera); } catch { /* older three */ }
  }
  function disposeAll() {
    for (const P of [...all]) dispose(P);
    for (const x of [depthRT]) x.dispose();
    for (const m of [depthMat, paintMat, eraseMat, maskMat, dilateMat, copyMat]) m.dispose();
    quad.geometry.dispose();
    blank.dispose();
  }
  return { world, makePaintable, dispose, stamp, update, snapshot, undo, clear, setFinish, warm, disposeAll, all };
}

export type Painter = ReturnType<typeof createPainter>;

// The display material's patch: one function (one shader program per kind).
function paintCompile(this: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms) {
  const u = this.userData.paint as PaintUniforms;
  shader.uniforms.paintMap = u.map;
  shader.uniforms.paintRough = u.rough;
  shader.uniforms.paintMetal = u.metal;
  shader.uniforms.paintGlow = u.glow;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec2 paintUv;\nvarying vec2 vPaintUv;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintUv = paintUv;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform sampler2D paintMap; uniform float paintRough, paintMetal, paintGlow;\nvarying vec2 vPaintUv;\nvec4 pnt;')
    .replace('#include <map_fragment>', '#include <map_fragment>\npnt = texture2D(paintMap, vPaintUv);\ndiffuseColor.rgb = diffuseColor.rgb * (1.0 - pnt.a) + pnt.rgb;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, paintRough, pnt.a);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, paintMetal, pnt.a);')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += pnt.rgb * paintGlow;');
}
