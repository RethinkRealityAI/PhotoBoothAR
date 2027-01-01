/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Living Face Paint — a procedural texture on the tracked 8th Wall face MESH, so
 * it stretches when the guest smiles, stays put when they turn, and sits under
 * every head prop in depth.
 *
 * HOW IT FITS THE RIG
 *  - Its own tracked group, posed by the SAME `updateHeadPose` every FaceRig
 *    uses (the platform's ONE shared filtered pose), but WITHOUT an anchor
 *    offset: the mesh vertices already are head-local centimetres.
 *  - Geometry is built ONCE from the live topology; every frame the position
 *    attribute is rewritten IN PLACE from getTrackedFaceMesh() — no allocation
 *    on the frame path. Normals are recomputed in place (the material is lit, so
 *    paint shades with the face like real pigment does).
 *  - Mirrored preview: the head group renders M·P·M (faceRig reflects the
 *    POSE), so vertex i is fed the reflected position of its uv-mirror partner
 *    (features.mirrorPairs). The paint then lands on the guest's real skin and
 *    — because every vertex keeps its own uv — a logo or lettering reads the
 *    right way round on screen and in the saved photo, mirror on or off.
 *  - Depth: drawn in the OPAQUE pass at renderOrder −3 (CustomBlending keeps
 *    alpha without moving it to the transparent pass, which would sort it after
 *    the depth-only FaceOccluder at −2 and let the occluder swallow it). It
 *    writes depth at the skin, so props in front cover it and the occluder still
 *    hides props behind the head.
 *  - No 8th Wall mesh (MediaPipe mode, or a fallback when 8th Wall could not
 *    start on this phone): the mesh is rebuilt from MediaPipe's 478 landmarks
 *    (lib/facePaint/mpMesh.ts) on the standard topology, so the paint still
 *    shows. No face, or a stale sample ⇒ the group is hidden. Never a frozen
 *    or misplaced face.
 *  - MULTI-FACE (`extraFaces`): everybody in the shot wears the paint. The
 *    picture of the paint is drawn once and shared; each face has its own mesh,
 *    pose, material and skin tone (two friends rarely share one). A living
 *    paint's second coat spreads on all of them when the main guest sets it off.
 *
 * Lazily loaded (React.lazy) by every mount, so neither this file nor the
 * painter can enter a bundle that never shows face paint — including the
 * frozen legacy sites.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getLatestBlendshapes, updateExtraHeadPose, updateHeadPose } from '../../lib/faceRig';
import { getMediapipeFaceLandmarks, getTrackedFaceMesh, getTrackedFaceMeshTopology, getTrackedFrameSource } from '../../lib/faceEngine';
import objText from '../../assets/ar/canonical_face_model.obj?raw';
import { parseObj } from '../../lib/studio/occluder';
import { FACE_POINTS, STANDARD_FACE_INDICES, STANDARD_FACE_UVS } from '../../lib/facePaint/faceTopology';
import { MP_MESH_POINTS, headMeshFromLandmarks } from '../../lib/facePaint/mpMesh';
import { FACE_LANDMARKS, faceFrameFromUvs, frameUvFromNdc, mirrorPairs, outerRingDistance, type FaceFrame } from '../../lib/facePaint/features';
import { FACE_PAINT_DESIGN_MAP, type SpreadFrom } from '../../lib/facePaint/designs';
import { createCoatDriver } from '../../lib/facePaint/reactions';
import { paintFaceMaterial, paintFacePaint, type LogoImage } from '../../lib/facePaint/painter';
import { facePaintKey, hasFacePaintPigment, isSafeLogoUrl, type FacePaintSpec } from '../../lib/facePaint/spec';
import ContactLensLayer from './ContactLensLayer';

/** Texture side. 1024 keeps strokes crisp at a 1080×1920 capture (the face is ~600px wide there). */
export const FACE_PAINT_TEXTURE_PX = 1024;
/** The material map: soft regions, so half the size is plenty. */
const MATERIAL_PX = 512;
/** A mesh sample older than this is a lost face, not a slow one: hide. */
const STALE_MESH_MS = 300;
/** Short side of the downscaled camera copy the paint samples skin from. */
const SKIN_PX = 240;
/** Short side of the tiny copy read back to measure the face's mean skin tone. */
const REF_PX = 48;
/** How often the reference skin tone is re-measured (it drifts slowly). */
const REF_EVERY_MS = 250;
/** Rings of mesh over which the outer silhouette fades (outerRingDistance). */
const FEATHER_RINGS = 2.5;
/** Living paints cover the face: only the last ring melts away, so they reach the hairline. */
const LIVE_FEATHER_RINGS = 1.1;
const MAX_RINGS = 4;
/** Skin landmarks the reference tone is measured on (median of these). */
const REF_LANDMARKS = [
  FACE_LANDMARKS.cheekL, FACE_LANDMARKS.cheekR, FACE_LANDMARKS.foreheadMid, FACE_LANDMARKS.browMid,
  FACE_LANDMARKS.cheekboneL, FACE_LANDMARKS.cheekboneR, FACE_LANDMARKS.underEyeL, FACE_LANDMARKS.underEyeR,
  FACE_LANDMARKS.noseBridge,
];

/*
 * Pigment, not a rubber mask. Each paint pixel is multiplied by the guest's
 * OWN skin luminance at that pixel relative to their mean skin tone (sampled
 * from the very camera frame the compositor draws underneath), so cheekbone
 * highlights, under-eye shadow and skin texture carry through the paint. The
 * ratio is taken on gamma-encoded values, which equals the linear-light ratio
 * raised to 1/2.2 — the same multiply a real pigment layer applies. The outer
 * silhouette fades over FEATHER_RINGS mesh rings, so a full-face look melts
 * into the hairline and jaw. Everything here is drawn INTO the 3D canvas, so
 * the StageCanvas composite (photo and video) carries exactly these pixels.
 */
const PAINT_VERT = `
attribute float aEdge;
varying vec2 vUv;
varying float vEdge;
varying vec3 vNormalV;
varying vec2 vNdc;
void main() {
  vUv = uv;
  vEdge = aEdge;
  vNormalV = normalize(normalMatrix * normal);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vNdc = p.xy / p.w;
  gl_Position = p;
}`;
const PAINT_FRAG = `
uniform sampler2D uPaint;
uniform sampler2D uSkin;
uniform float uOpacity;
uniform float uShade;
uniform float uHasSkin;
uniform float uRefLum;
uniform float uK;
uniform float uMirror;
uniform float uFeather;
uniform float uShimmer;
uniform float uTime;
varying vec2 vUv;
varying float vEdge;
varying vec3 vNormalV;
varying vec2 vNdc;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec4 p = texture2D(uPaint, vUv);
  float a = p.a * uOpacity * smoothstep(0.0, uFeather, vEdge);
  // Living twinkle (opt-in per DESIGN — designs.ts \`shimmer\`): ~1 in 6 cells of
  // a fixed uv grid holds a glint that pulses on its own phase and speed, only
  // where there is paint. uShimmer 0 takes the original path untouched.
  float glintA = 0.0;
  if (uShimmer > 0.5 && p.a > 0.04) {
    vec2 g = vUv * 120.0;
    vec2 cell = floor(g);
    if (hash(cell) > 0.83) {
      float tw = pow(max(0.0, sin(uTime * (1.2 + 2.0 * hash(cell + 3.1)) + 6.2832 * hash(cell + 7.3))), 10.0);
      float spot = smoothstep(0.45, 0.0, length(fract(g) - 0.5));
      glintA = tw * spot * smoothstep(0.04, 0.3, p.a) * smoothstep(0.0, uFeather, vEdge);
    }
  }
  if (a < 0.004 && glintA < 0.004) discard;
  float shade;
  if (uHasSkin > 0.5) {
    vec2 f = vec2(0.5 + 0.5 * vNdc.x * uK * uMirror, 0.5 + 0.5 * vNdc.y);
    shade = clamp(lum(texture2D(uSkin, f).rgb) / max(uRefLum, 0.03), 0.3, 1.4);
  } else {
    // No camera pixels yet: a soft key light so it is never flat.
    shade = 0.6 + 0.45 * max(dot(normalize(vNormalV), normalize(vec3(0.25, 0.35, 1.0))), 0.0);
  }
  if (uShimmer > 0.5) {
    gl_FragColor = vec4(mix(p.rgb * mix(1.0, shade, uShade), vec3(1.0), glintA), max(a, glintA * 0.9));
  } else {
    gl_FragColor = vec4(p.rgb * mix(1.0, shade, uShade), a);
  }
}`;

/*
 * LIVING PAINT (designs.ts `live`, or a design whose gold slot is leaf). A
 * second shader, so every other design keeps the one above untouched. The map
 * uMat says what each pixel is made of and the light does the rest:
 *   foil    a crinkled mirror reflecting a studio (two soft boxes and a dark
 *           floor), so highlights slide over it as the head turns;
 *   glitter thousands of tiny flakes, each at its own angle, that flash when
 *           the head's tilt lines one up with the light;
 *   glow    lit from inside: it ignores the room's shade.
 * Nothing runs on a clock except the slow breathing of light, so it is alive
 * exactly when the guest moves. uReact spreads the second coat from uFrom with
 * a ragged, glowing front.
 */
const LIVE_FRAG = `
precision highp float;
uniform sampler2D uPaint;
uniform sampler2D uMat;
uniform sampler2D uPaint2;
uniform sampler2D uMat2;
uniform sampler2D uSkin;
uniform float uOpacity;
uniform float uShade;
uniform float uHasSkin;
uniform float uRefLum;
uniform float uK;
uniform float uMirror;
uniform float uFeather;
uniform float uTime;
uniform float uReact;
uniform vec3 uFrom;
uniform vec3 uFoilKey;
uniform float uHasKey;
varying vec2 vUv;
varying float vEdge;
varying vec3 vNormalV;
varying vec2 vNdc;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Each octave is turned, or the noise's square grid shows in a mirror.
float crinkle(vec2 p) {
  p = mat2(0.8, -0.6, 0.6, 0.8) * p;
  return noise(p) * 0.62 + noise(mat2(0.31, -0.95, 0.95, 0.31) * p * 2.3 + 9.1) * 0.26;
}
vec3 material(vec3 base, vec3 m, vec3 N, float shade) {
  vec3 col = base * mix(1.0, shade, uShade);
  if (m.r > 0.02) {
    vec2 q = vUv * 34.0;
    float h = crinkle(q);
    vec3 n = normalize(N + vec3(h - crinkle(q + vec2(0.4, 0.0)), h - crinkle(q + vec2(0.0, 0.4)), 0.0) * 0.95);
    vec3 r = 2.0 * n.z * n - vec3(0.0, 0.0, 1.0);
    float key = smoothstep(0.62, 0.97, dot(r, normalize(vec3(-0.45, 0.55, 0.70))));
    float rim = smoothstep(0.70, 1.0, dot(r, normalize(vec3(0.80, 0.05, 0.55))));
    float sky = smoothstep(-0.75, 0.85, r.y + 0.35 * r.z);
    // Metal darkens towards its own deeper colour (gold to amber), never to grey.
    vec3 metal = mix(base * base * 0.5, base * 0.98, sky) + base * (0.8 * key + 0.5 * rim) + mix(base, vec3(1.0, 0.97, 0.88), 0.7) * pow(key, 5.0) * 0.6;
    col = mix(col, metal * mix(1.0, shade, 0.35), m.r);
  }
  if (m.g > 0.02) {
    vec2 g = vUv * 210.0;
    vec2 c = floor(g);
    vec3 tilt = vec3(hash(c), hash(c + 5.7), 0.0) - vec3(0.5, 0.5, 0.0);
    vec3 fn = normalize(N + tilt * 1.5);
    float flash = pow(max(dot(fn, normalize(vec3(0.12, 0.30, 1.0))), 0.0), 90.0);
    float flake = smoothstep(0.62, 0.34, length(fract(g) - 0.5));
    vec3 gl = base * (0.55 + 0.65 * hash(c + 2.3)) * mix(1.0, shade, 0.5) + mix(base, vec3(1.0), 0.75) * flash * flake * 1.7;
    col = mix(col, gl, m.g);
  }
  if (m.b > 0.02) col = mix(col, base * (1.12 + 0.10 * sin(uTime * 2.1 + vUv.x * 9.0)) + base * base * 0.25, m.b);
  return col;
}
void main() {
  float edge = smoothstep(0.0, uFeather, vEdge);
  vec4 p = texture2D(uPaint, vUv);
  vec3 m = texture2D(uMat, vUv).rgb;
  if (uHasKey > 0.5 && p.a > 0.05) {
    // A design that was drawn in one picture: its gold slot is found by hue.
    vec3 pc = p.rgb / max(p.r + p.g + p.b, 0.05), kc = uFoilKey / max(uFoilKey.r + uFoilKey.g + uFoilKey.b, 0.05);
    m = vec3(1.0 - smoothstep(0.05, 0.12, distance(pc, kc)), 0.0, 0.0);
  }
  vec3 N = normalize(vNormalV);
  if (N.z < 0.0) N = -N;
  float shade;
  if (uHasSkin > 0.5) {
    vec2 f = vec2(0.5 + 0.5 * vNdc.x * uK * uMirror, 0.5 + 0.5 * vNdc.y);
    shade = clamp(lum(texture2D(uSkin, f).rgb) / max(uRefLum, 0.03), 0.3, 1.4);
  } else {
    shade = 0.6 + 0.45 * max(dot(N, normalize(vec3(0.25, 0.35, 1.0))), 0.0);
  }
  float a = p.a;
  vec3 rgb = a > 0.004 ? material(p.rgb, m, N, shade) : vec3(0.0);
  if (uReact > 0.001) {
    vec4 q = texture2D(uPaint2, vUv);
    // uFrom.z < 0: from the outline inwards; else from the point uFrom.xy.
    float d = uFrom.z < 0.0 ? 1.0 - distance(vUv, vec2(0.5, 0.48)) * 1.9 : distance(vUv, uFrom.xy) * uFrom.z;
    float front = uReact * 1.45 - d - (crinkle(vUv * 13.0) - 0.45) * 0.42;
    float k = smoothstep(0.0, 0.10, front) * q.a;
    if (k > 0.002) {
      vec3 over = material(q.rgb, texture2D(uMat2, vUv).rgb, N, shade);
      // The front itself runs hot for a moment.
      over += q.rgb * smoothstep(0.16, 0.0, front) * step(0.0, front) * 0.7;
      float o = k + a * (1.0 - k);
      rgb = (over * k + rgb * a * (1.0 - k)) / max(o, 0.001);
      a = o;
    }
  }
  a *= uOpacity * edge;
  if (a < 0.004) discard;
  gl_FragColor = vec4(rgb, a);
}`;

/** Where the second coat starts, in uv, and how fast distance counts (z < 0 = from the outline). */
function spreadFrom(from: SpreadFrom | undefined, f: FaceFrame): [number, number, number] {
  if (from === 'edges' || from === undefined) return [0.5, 0.5, -1];
  const p = from === 'mouth' ? { x: (f.mouthTop.x + f.mouthBottom.x) / 2, y: (f.mouthTop.y + f.mouthBottom.y) / 2 } : f.foreheadTop;
  return [p.x / f.size, 1 - p.y / f.size, from === 'mouth' ? 1.25 : 1.0];
}

interface Topology {
  points: number;
  indices: ArrayLike<number>;
  uvs: ArrayLike<number>;
  /** 'xr8' = 8th Wall's live topology; 'standard' = the captured copy, for the MediaPipe mesh. */
  source: 'xr8' | 'standard';
}

/** Canonical face model positions (cm), parsed once, for the MediaPipe mesh. */
let _canonical: ArrayLike<number> | null = null;
function canonicalPositions(): ArrayLike<number> {
  if (_canonical === null) _canonical = parseObj(objText).positions;
  return _canonical;
}

const easeInOut = (t: number): number => t * t * (3 - 2 * t);

/** One face wearing the paint: slot 0 = the primary, 1..2 = friends beside them. */
interface PaintedFace {
  slot: number;
  geometry: THREE.BufferGeometry;
  position: THREE.BufferAttribute;
  material: THREE.ShaderMaterial;
  group: THREE.Group | null;
  mesh: THREE.Mesh | null;
  /** This face's own mean skin luminance (EMA); -1 = not measured yet. */
  lum: number;
}

/** Decoded logos, shared across mounts (studio preview + live + booth). */
const logoCache = new Map<string, Promise<LogoImage | null>>();

export function loadFacePaintLogo(url: string): Promise<LogoImage | null> {
  if (!isSafeLogoUrl(url)) return Promise.resolve(null);
  let p = logoCache.get(url);
  if (!p) {
    p = new Promise<LogoImage | null>((resolve) => {
      const img = new Image();
      // Without CORS the texture upload would be refused (a tainted canvas).
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => resolve({ image: img, width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => {
        console.warn('[FacePaint] logo failed to load', url);
        logoCache.delete(url); // let a later mount retry
        resolve(null);
      };
      img.src = url;
    });
    logoCache.set(url, p);
  }
  return p;
}

export default function FacePaintLayer({
  spec,
  videoId,
  mirror = true,
  reacts = true,
  extraFaces = 0,
  onVisibilityChange,
}: {
  spec: FacePaintSpec;
  videoId: string;
  mirror?: boolean;
  /** False = gestures are switched off: a paint with a second coat wears both, still. */
  reacts?: boolean;
  /** How many faces beside the primary can be tracked (faceEngine extraFaceSlotCount). */
  extraFaces?: number;
  onVisibilityChange?: (visible: boolean) => void;
}) {
  const visibleRef = useRef<boolean | null>(null);
  const [topology, setTopology] = useState<Topology | null>(null);
  const [logo, setLogo] = useState<LogoImage | null>(null);

  // The paint canvas + its texture live as long as the layer.
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = FACE_PAINT_TEXTURE_PX;
    return c;
  }, []);
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    // Sampled raw by the shader (sRGB in, sRGB out — no decode/encode pair).
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  }, [canvas]);
  useEffect(() => () => texture.dispose(), [texture]);

  // A living paint: its second coat and the maps of what each coat is made of.
  // Nothing here is allocated for the designs that are plain pigment.
  const design = FACE_PAINT_DESIGN_MAP[spec.design];
  const live = design?.live !== undefined;
  const isLive = live || design?.foilSlot !== undefined;
  const coats = useMemo(() => {
    if (!live) return null;
    const make = (px: number) => {
      const c = document.createElement('canvas');
      c.width = c.height = px;
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.NoColorSpace;
      return { canvas: c, texture: t };
    };
    return { mat: make(MATERIAL_PX), coat: make(FACE_PAINT_TEXTURE_PX), coatMat: make(MATERIAL_PX) };
  }, [live]);
  useEffect(() => () => { if (coats) for (const c of [coats.mat, coats.coat, coats.coatMat]) c.texture.dispose(); }, [coats]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const driver = useMemo(() => createCoatDriver(spec.design), [spec.design]);

  const logoUrl = spec.logo?.url ?? null;
  useEffect(() => {
    let alive = true;
    setLogo(null);
    if (logoUrl) void loadFacePaintLogo(logoUrl).then((l) => { if (alive) setLogo(l); });
    return () => { alive = false; };
  }, [logoUrl]);

  // Geometry from the LIVE topology (8th Wall reports it once per session).
  const built = useMemo(() => {
    if (!topology) return null;
    const n = topology.points;
    return {
      points: n,
      // Shared by every face's geometry: only positions and normals differ.
      uv: new THREE.BufferAttribute(Float32Array.from(topology.uvs), 2),
      index: new THREE.BufferAttribute(Uint32Array.from(topology.indices), 1),
      edge: new THREE.BufferAttribute(outerRingDistance(topology.indices, n, MAX_RINGS), 1),
      pairs: mirrorPairs(topology.uvs, topology.indices, n),
      frame: faceFrameFromUvs(topology.uvs, FACE_PAINT_TEXTURE_PX),
    };
  }, [topology]);

  // Repaint only when the LOOK changes (serialized key), never per frame.
  const key = facePaintKey(spec);
  useEffect(() => {
    if (!built) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    paintFacePaint(ctx, built.frame, spec, { logo, coat: 'rest' });
    texture.needsUpdate = true;
    if (coats) {
      const matFrame = faceFrameFromUvs(topology!.uvs, MATERIAL_PX);
      const [m, c2, m2] = [coats.mat, coats.coat, coats.coatMat].map((x) => x.canvas.getContext('2d'));
      if (m) paintFaceMaterial(m, matFrame, spec.design, 'rest');
      if (design?.live?.coat && c2 && m2) {
        paintFacePaint(c2, built.frame, spec, { coat: 'react' });
        paintFaceMaterial(m2, matFrame, spec.design, 'react');
      }
      for (const x of [coats.mat, coats.coat, coats.coatMat]) x.texture.needsUpdate = true;
    }
    // `spec` is read through `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, logo, built, canvas, texture, coats]);

  // Downscaled camera copy the shader reads skin tone from, plus a tiny
  // CPU-readable copy for the reference tone. Both live as long as the layer.
  const skin = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    const r = document.createElement('canvas');
    r.width = r.height = 2;
    return { canvas: c, ctx: c.getContext('2d'), texture: t, ref: r, refCtx: r.getContext('2d', { willReadFrequently: true }) };
  }, []);
  useEffect(() => () => skin.texture.dispose(), [skin]);
  const refAt = useRef(0);
  const size = useThree((st) => st.size);
  const camera = useThree((st) => st.camera);

  const faces = useMemo<PaintedFace[]>(() => (built === null ? [] : Array.from({ length: 1 + extraFaces }, (_, slot) => {
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(built.points * 3), 3);
    position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setAttribute('uv', built.uv);
    geometry.setIndex(built.index);
    geometry.setAttribute('aEdge', built.edge);
    const material = new THREE.ShaderMaterial({
    vertexShader: PAINT_VERT,
    fragmentShader: isLive ? LIVE_FRAG : PAINT_FRAG,
    uniforms: {
      uPaint: { value: texture },
      uSkin: { value: skin.texture },
      uOpacity: { value: 1 },
      uShade: { value: 0.6 },
      uHasSkin: { value: 0 },
      uRefLum: { value: 0.5 },
      uK: { value: 1 },
      uMirror: { value: -1 },
      uFeather: { value: live ? LIVE_FEATHER_RINGS : FEATHER_RINGS },
      uShimmer: { value: 0 },
      uTime: { value: 0 },
      ...(isLive ? {
        uMat: { value: coats?.mat.texture ?? null },
        uPaint2: { value: coats?.coat.texture ?? null },
        uMat2: { value: coats?.coatMat.texture ?? null },
        uReact: { value: 0 },
        uFrom: { value: new THREE.Vector3(0.5, 0.5, -1) },
        uFoilKey: { value: new THREE.Vector3(1, 1, 1) },
        uHasKey: { value: 0 },
      } : {}),
    },
    side: THREE.DoubleSide,
    transparent: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    depthTest: true,
    depthWrite: true,
    // Rides the skin: wins a tie with the occluder's surface instead of z-fighting it.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    });
    return { slot, geometry, position, material, group: null, mesh: null, lum: -1 };
  })), [built, extraFaces, texture, skin, isLive, live, coats]);
  useEffect(() => () => { for (const f of faces) { f.geometry.dispose(); f.material.dispose(); } }, [faces]);
  const foilHex = design?.foilSlot === undefined ? null : spec.colors[design.foilSlot] ?? null;
  useEffect(() => {
    if (!isLive || !built) return;
    for (const { material } of faces) {
      material.uniforms.uFrom.value.set(...spreadFrom(design?.live?.coat, built.frame));
      material.uniforms.uHasKey.value = foilHex === null ? 0 : 1;
      if (foilHex !== null) {
        const n = parseInt(foilHex.slice(1), 16);
        material.uniforms.uFoilKey.value.set(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
      }
    }
  }, [faces, isLive, built, design, foilHex]);
  useEffect(() => { for (const f of faces) f.material.uniforms.uOpacity.value = spec.opacity; }, [faces, spec.opacity]);
  // Full-face looks take the skin's shading fully; accents keep a lighter touch.
  const fullFace = FACE_PAINT_DESIGN_MAP[spec.design]?.fullFace === true;
  useEffect(() => { for (const f of faces) f.material.uniforms.uShade.value = fullFace ? 1 : 0.6; }, [faces, fullFace]);
  // Twinkle is a DESIGN property (never a stored-spec field), so every scene
  // saved before it existed keeps uShimmer 0 and the untouched shader path.
  const shimmer = FACE_PAINT_DESIGN_MAP[spec.design]?.shimmer === true;
  useEffect(() => { for (const f of faces) f.material.uniforms.uShimmer.value = shimmer ? 1 : 0; }, [faces, shimmer]);
  // Reduced motion: the glints hold still (a fixed time), never pulse.
  const reducedMotion = useRef(false);
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try { mq = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { return; }
    const sync = () => { reducedMotion.current = mq?.matches === true; };
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq?.removeEventListener?.('change', sync);
  }, []);
  const _v = useMemo(() => new THREE.Vector3(), []);
  /** The mesh rebuilt from MediaPipe's landmarks (backup tracker), per sample. */
  const mpMesh = useRef({ buf: new Float32Array(MP_MESH_POINTS * 3), t: -1, ok: false });
  const _lums = useMemo(() => [] as number[], []);

  /** Copy the frame the compositor draws (tracked frame, else live video) once, and refresh each shown face's tone reference from it. */
  const sampleSkin = (video: HTMLVideoElement | null, shown: readonly PaintedFace[]) => {
    const src: CanvasImageSource | null = getTrackedFrameSource() ?? (video && video.readyState >= 2 ? video : null);
    const sw = src === null ? 0 : src instanceof HTMLVideoElement ? src.videoWidth : (src as HTMLCanvasElement).width;
    const sh = src === null ? 0 : src instanceof HTMLVideoElement ? src.videoHeight : (src as HTMLCanvasElement).height;
    if (src === null || !(sw > 0) || !(sh > 0) || skin.ctx === null) {
      for (const f of shown) f.material.uniforms.uHasSkin.value = 0;
      return;
    }
    const scale = SKIN_PX / Math.min(sw, sh);
    const w = Math.max(2, Math.round(sw * scale));
    const h = Math.max(2, Math.round(sh * scale));
    if (skin.canvas.width !== w || skin.canvas.height !== h) {
      skin.canvas.width = w;
      skin.canvas.height = h;
      skin.texture.dispose(); // new size → new GPU allocation
    }
    skin.ctx.drawImage(src, 0, 0, w, h);
    skin.texture.needsUpdate = true;
    const k = size.height > 0 ? (size.width / size.height) / (sw / sh) : 1;

    const now = performance.now();
    // A face that has just joined is measured at once, never shaded with a friend's tone.
    if (skin.refCtx !== null && (now - refAt.current >= REF_EVERY_MS || shown.some((f) => f.lum < 0))) {
      refAt.current = now;
      const rs = REF_PX / Math.min(w, h);
      const rw = Math.max(2, Math.round(w * rs)), rh = Math.max(2, Math.round(h * rs));
      if (skin.ref.width !== rw || skin.ref.height !== rh) { skin.ref.width = rw; skin.ref.height = rh; }
      skin.refCtx.drawImage(skin.canvas, 0, 0, rw, rh);
      const px = skin.refCtx.getImageData(0, 0, rw, rh).data;
      for (const face of shown) {
        if (face.mesh === null) continue;
        const pos = face.position.array as Float32Array;
        _lums.length = 0;
        for (const i of REF_LANDMARKS) {
          if (i * 3 + 2 >= pos.length) continue;
          _v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(face.mesh.matrixWorld).project(camera);
          const f = frameUvFromNdc(_v.x, _v.y, size.width / size.height, sw / sh, mirror);
          const x = Math.floor(f.u * rw), y = Math.floor((1 - f.v) * rh);
          if (x < 0 || y < 0 || x >= rw || y >= rh) continue;
          const o = (y * rw + x) * 4;
          _lums.push((0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]) / 255);
        }
        if (_lums.length >= 3) {
          _lums.sort((x, y) => x - y);
          const med = _lums[_lums.length >> 1];
          face.lum = face.lum < 0 ? med : face.lum + (med - face.lum) * 0.3;
        }
      }
    }
    for (const { material, lum } of shown) {
      const u = material.uniforms;
      u.uK.value = k;
      u.uMirror.value = mirror ? -1 : 1;
      u.uHasSkin.value = lum > 0 ? 1 : 0;
      if (lum > 0) u.uRefLum.value = lum;
    }
  };

  /** The head-local mesh to paint for a face this frame, or null (nobody there, or a stale sample). */
  const meshOf = (slot: number, now: number): ArrayLike<number> | null => {
    const mesh = getTrackedFaceMesh(slot);
    if (mesh !== null) return now - mesh.t <= STALE_MESH_MS ? mesh.vertices : null;
    if (slot > 0) return null; // the backup tracker follows one face
    const lm = getMediapipeFaceLandmarks();
    if (lm === null || now - lm.t > STALE_MESH_MS) return null;
    const mm = mpMesh.current;
    if (mm.t !== lm.t) {
      mm.t = lm.t;
      mm.ok = headMeshFromLandmarks(mm.buf, lm.landmarks, lm.matrix, canonicalPositions(), lm.aspect);
    }
    return mm.ok ? mm.buf : null;
  };

  /** Poses the primary face even before there is a mesh to paint: this rig's poll drives detection. */
  const _probe = useMemo(() => new THREE.Group(), []);

  useFrame((st) => {
    if (shimmer) for (const f of faces) f.material.uniforms.uTime.value = reducedMotion.current ? 0 : st.clock.elapsedTime;
    if (live) {
      const now = performance.now();
      const blend = getLatestBlendshapes();
      // The guest asked for this with their face, so it is not cut back for Reduce Motion (as with bursts).
      const react = !reacts ? (driver ? 1 : 0)
        : driver ? easeInOut(driver.step(blend !== null && now - blend.t <= STALE_MESH_MS ? blend.scores : null, now)) : 0;
      for (const { material } of faces) {
        material.uniforms.uTime.value = st.clock.elapsedTime;
        material.uniforms.uReact.value = react;
      }
    }
    if (topology?.source !== 'xr8') {
      const t = getTrackedFaceMeshTopology();
      if (t) setTopology({ points: t.pointsPerDetection, indices: t.indices, uvs: t.uvs, source: 'xr8' });
      else if (!topology && getMediapipeFaceLandmarks() !== null) {
        setTopology({ points: FACE_POINTS, indices: STANDARD_FACE_INDICES, uvs: STANDARD_FACE_UVS, source: 'standard' });
      }
    }
    const video = document.getElementById(videoId) as HTMLVideoElement | null;
    const posed = video ? updateHeadPose(faces[0]?.group ?? _probe, video, mirror) : false;
    const now = performance.now();
    const shown: PaintedFace[] = [];
    for (const f of faces) {
      const g = f.group;
      if (g === null || built === null) continue;
      const here = f.slot === 0 ? posed : updateExtraHeadPose(g, f.slot, mirror);
      const v = here ? meshOf(f.slot, now) : null;
      g.visible = v !== null;
      if (v === null) {
        if (f.slot > 0) f.lum = -1; // the next person in this place has their own skin
        continue;
      }
      const out = f.position.array as Float32Array;
      const n = Math.min(out.length, v.length) / 3;
      if (mirror) {
        const pairs = built.pairs;
        for (let i = 0; i < n; i++) {
          const p = pairs[i] * 3;
          out[i * 3] = -v[p];
          out[i * 3 + 1] = v[p + 1];
          out[i * 3 + 2] = v[p + 2];
        }
      } else {
        for (let i = 0; i < n * 3; i++) out[i] = v[i];
      }
      f.position.needsUpdate = true;
      f.geometry.computeVertexNormals();
      shown.push(f);
    }
    if (shown.length > 0) sampleSkin(video, shown);
    // Reports the FACE (head pose), not the paint: after a fallback to
    // MediaPipe there is no mesh, but the guest's face is still found and the
    // booth must not coach "center your face" at someone already centred.
    if (posed !== visibleRef.current) {
      visibleRef.current = posed;
      onVisibilityChange?.(posed);
    }
  });

  return (
    <>
      {faces.map((f) => (
        <group key={f.slot} ref={(g) => { f.group = g; }} visible={false}>
          {/* A contacts-only look has no pigment: skip the (empty) paint mesh. */}
          {hasFacePaintPigment(spec) && (
            <mesh ref={(m) => { f.mesh = m; }} geometry={f.geometry} material={f.material} renderOrder={-3} frustumCulled={false} />
          )}
          {/* Coloured Contacts ride this tracked group (same pose, same "fresh mesh or hidden" rule). */}
          {spec.eyes && <ContactLensLayer spec={spec.eyes} videoId={videoId} mirror={mirror} faceSlot={f.slot} />}
        </group>
      ))}
    </>
  );
}
