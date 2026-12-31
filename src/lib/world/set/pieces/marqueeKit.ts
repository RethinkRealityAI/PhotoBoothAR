/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Workshop of the cinema pieces (marquee.ts, marqueeFloor.ts): solid parts merged
 * per material so a whole facade costs a handful of draw calls, slabs cut to a
 * plan, and neon bent from real tube with its own light around it.
 */
import * as THREE from 'three';
import { mergeBufferGeometries } from 'three-stdlib';
import { CLIP_VERT, CLIP_VERT_PARS, GLOW_BLEND, type SetKit } from '../kit';
import { shadow } from './basics';

export type P2 = readonly [number, number];
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1);
export const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  M.clone().compose(new THREE.Vector3(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), ONE);

/**
 * Gilding that stays gold face on: in the booth's light a flat mirror of metal
 * reflects the dark part of the room and turns black.
 */
export function gilt(kit: SetKit): THREE.MeshPhysicalMaterial {
  const m = kit.mat('gold');
  m.color.set('#e8b858'); m.metalness = 0.92; m.roughness = 0.27; m.emissive.set('#a8691a'); m.emissiveIntensity = 0.2;
  return m;
}

/** Collects parts and hands back one mesh per material. */
export class Bag {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(private readonly kit: SetKit) {}
  add(mat: THREE.Material, geo: THREE.BufferGeometry, at?: THREE.Matrix4): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    g.clearGroups();
    if (at) g.applyMatrix4(at);
    geo.dispose();
    const list = this.parts.get(mat);
    if (list) list.push(g); else this.parts.set(mat, [g]);
    return this;
  }
  into(group: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.parts) {
      const g = mergeBufferGeometries(list, false);
      list.forEach((x) => x.dispose());
      if (!g) continue;
      const mesh = new THREE.Mesh(this.kit.own(g), mat);
      group.add(mesh); out.push(mesh);
    }
    this.parts.clear();
    return out;
  }
}

/** The soft dark patches under several feet, in one draw. [x, z, width, depth] */
export function shadows(kit: SetKit, feet: readonly (readonly [number, number, number, number])[]): THREE.Mesh {
  const one = shadow(kit, 1, 1), parts = feet.map(([x, z, w, d]) => new THREE.PlaneGeometry(w, d).translate(x, -z, 0));
  const g = mergeBufferGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (g) one.geometry = kit.own(g);
  return one;
}

/** Grow (or shrink) a convex outline by `d`; corners stay sharp. Points run anticlockwise seen from +y with z down the page. */
export function offset(poly: readonly P2[], d: number): P2[] {
  const n = poly.length;
  const line = (i: number) => {
    const a = poly[i], b = poly[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as const;
    return { p: [a[0] - u[1] * d, a[1] + u[0] * d] as const, u };
  };
  return poly.map((_, i) => {
    const a = line((i + n - 1) % n), b = line(i);
    const cr = a.u[0] * b.u[1] - a.u[1] * b.u[0];
    const s = ((b.p[0] - a.p[0]) * b.u[1] - (b.p[1] - a.p[1]) * b.u[0]) / cr;
    return [a.p[0] + a.u[0] * s, a.p[1] + a.u[1] * s] as const;
  });
}

/** A plate cut to a plan (x, z), from y0 to y1, with softened edges. */
export function slab(plan: readonly P2[], y0: number, y1: number, bevel = 0.004): THREE.BufferGeometry {
  const s = new THREE.Shape(plan.map(([x, z]) => new THREE.Vector2(x, -z)));
  const b = Math.min(bevel, (y1 - y0) * 0.45);
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + b, 0);
  return g;
}

/** A plate cut to an outline (x, y), standing up, front face at z. */
export function plate(shape: THREE.Shape, z: number, depth: number, bevel = 0.004): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, z - depth);
  return g;
}

/** A fluted shaft from y0 to y1. */
export function fluted(r: number, y0: number, y1: number, flutes = 14): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [], n = flutes * 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, k = r * (1 - 0.13 * Math.abs(Math.sin((a * flutes) / 2)) ** 0.7);
    pts.push(new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k));
  }
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: y1 - y0, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}

export function starShape(points: number, R: number, r: number, turn = Math.PI / 2): THREE.Vector2[] {
  return Array.from({ length: points * 2 }, (_, i) => {
    const a = turn + (i * Math.PI) / points, k = i % 2 === 0 ? R : r;
    return new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k);
  });
}

/* ── Neon ───────────────────────────────────────────────────────────── */

/** A soft-cornered run of glass tube through these points. */
export function tube(pts: readonly THREE.Vector3[], r: number, bend = 0.012, sides = 7): THREE.BufferGeometry {
  const p: THREE.Vector3[] = [];
  pts.forEach((v, i) => {
    if (i === 0 || i === pts.length - 1) { p.push(v); return; }
    const a = pts[i - 1], b = pts[i + 1], la = v.distanceTo(a), lb = v.distanceTo(b);
    const turn = v.clone().sub(a).normalize().dot(b.clone().sub(v).normalize());
    if (turn > 0.9) { p.push(v); return; }
    const from = v.clone().lerp(a, Math.min(0.45, bend / la)), to = v.clone().lerp(b, Math.min(0.45, bend / lb));
    p.push(from, from.clone().lerp(to, 0.5).lerp(v, 0.42), to);
  });
  const c = new THREE.CatmullRomCurve3(p, false, 'centripetal');
  return new THREE.TubeGeometry(c, Math.max(4, Math.min(160, p.length * 3)), r, sides, false);
}

type Stroke = P2[];
/** Part of an ellipse, degrees anticlockwise from +x. */
const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Stroke => {
  const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 18));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = THREE.MathUtils.degToRad(a0 + ((a1 - a0) * i) / n);
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry] as const;
  });
};
/** One-line capitals of the 1930s: high waists, round bowls. Unit height; [width, strokes]. */
const NEON: Record<string, [number, Stroke[]]> = {
  A: [0.7, [[[0, 0], [0.35, 1], [0.7, 0]], [[0.1, 0.3], [0.6, 0.3]]]],
  B: [0.55, [[[0, 0], [0, 1], ...arc(0.27, 0.77, 0.23, 0.23, 90, -90), [0, 0.54]], [[0.27, 0.54], ...arc(0.28, 0.27, 0.27, 0.27, 90, -90), [0, 0]]]],
  C: [0.75, [arc(0.45, 0.5, 0.45, 0.5, 48, 312)]],
  D: [0.68, [[[0, 0], [0, 1], [0.2, 1], ...arc(0.2, 0.5, 0.48, 0.5, 80, -80), [0.2, 0], [0, 0]]]],
  E: [0.48, [[[0.48, 1], [0, 1], [0, 0], [0.48, 0]], [[0, 0.58], [0.4, 0.58]]]],
  F: [0.46, [[[0.46, 1], [0, 1], [0, 0]], [[0, 0.58], [0.38, 0.58]]]],
  G: [0.8, [[...arc(0.45, 0.5, 0.45, 0.5, 48, 340), [0.86, 0.42], [0.5, 0.42]]]],
  H: [0.62, [[[0, 0], [0, 1]], [[0.62, 0], [0.62, 1]], [[0, 0.58], [0.62, 0.58]]]],
  I: [0.04, [[[0.02, 0], [0.02, 1]]]],
  J: [0.42, [[[0.42, 1], [0.42, 0.24], ...arc(0.2, 0.22, 0.22, 0.22, -20, -170)]]],
  K: [0.58, [[[0, 0], [0, 1]], [[0.54, 1], [0.02, 0.45]], [[0.18, 0.62], [0.58, 0]]]],
  L: [0.44, [[[0, 1], [0, 0], [0.44, 0]]]],
  M: [0.82, [[[0, 0], [0.08, 1], [0.41, 0.25], [0.74, 1], [0.82, 0]]]],
  N: [0.66, [[[0, 0], [0, 1], [0.66, 0], [0.66, 1]]]],
  O: [0.92, [arc(0.46, 0.5, 0.46, 0.5, 90, 446)]],
  P: [0.54, [[[0, 0], [0, 1], ...arc(0.27, 0.73, 0.27, 0.27, 90, -90), [0, 0.46]]]],
  Q: [0.92, [arc(0.46, 0.5, 0.46, 0.5, 90, 446), [[0.55, 0.28], [0.88, -0.05]]]],
  R: [0.56, [[[0, 0], [0, 1], ...arc(0.27, 0.73, 0.27, 0.27, 90, -90), [0, 0.46]], [[0.24, 0.46], [0.56, 0]]]],
  S: [0.54, [[...arc(0.27, 0.75, 0.25, 0.25, 35, 265), ...arc(0.27, 0.25, 0.27, 0.25, 85, -150)]]],
  T: [0.6, [[[0, 1], [0.6, 1]], [[0.3, 1], [0.3, 0]]]],
  U: [0.62, [[[0, 1], [0, 0.31], ...arc(0.31, 0.31, 0.31, 0.31, 190, 350), [0.62, 0.31], [0.62, 1]]]],
  V: [0.66, [[[0, 1], [0.33, 0], [0.66, 1]]]],
  W: [0.96, [[[0, 1], [0.24, 0], [0.48, 0.85], [0.72, 0], [0.96, 1]]]],
  X: [0.62, [[[0, 1], [0.62, 0]], [[0.62, 1], [0, 0]]]],
  Y: [0.62, [[[0, 1], [0.31, 0.48], [0.62, 1]], [[0.31, 0.48], [0.31, 0]]]],
  Z: [0.58, [[[0, 1], [0.58, 1], [0, 0], [0.58, 0]]]],
  0: [0.62, [arc(0.31, 0.5, 0.31, 0.5, 90, 446)]],
  1: [0.2, [[[0, 0.8], [0.18, 1], [0.18, 0]]]],
  2: [0.52, [[...arc(0.26, 0.74, 0.25, 0.26, 165, -20), [0, 0], [0.54, 0]]]],
  3: [0.52, [[...arc(0.25, 0.77, 0.22, 0.23, 150, -90)], [...arc(0.25, 0.27, 0.27, 0.27, 90, -150)]]],
  4: [0.6, [[[0.44, 0], [0.44, 1], [0, 0.28], [0.6, 0.28]]]],
  5: [0.54, [[[0.48, 1], [0.08, 1], [0.04, 0.56], ...arc(0.25, 0.32, 0.29, 0.32, 120, -150)]]],
  6: [0.56, [[[0.42, 1], [0.08, 0.5], ...arc(0.28, 0.3, 0.28, 0.3, 160, 520)]]],
  7: [0.54, [[[0, 1], [0.54, 1], [0.16, 0]]]],
  8: [0.54, [arc(0.27, 0.77, 0.22, 0.23, 270, 630), arc(0.27, 0.27, 0.27, 0.27, 90, 450)]],
  9: [0.56, [[[0.14, 0], [0.48, 0.5], ...arc(0.28, 0.7, 0.28, 0.3, -20, 340)]]],
  '&': [0.7, [[[0.7, 0], [0.16, 0.7], ...arc(0.3, 0.8, 0.17, 0.2, 200, -30), [0.08, 0.4], ...arc(0.27, 0.25, 0.27, 0.25, 160, 300), [0.66, 0.42]]]],
  "'": [0.04, [[[0.02, 1], [0.02, 0.8]]]],
  '-': [0.3, [[[0, 0.5], [0.3, 0.5]]]],
  '.': [0.04, [[[0.02, 0.05], [0.02, 0]]]],
  '!': [0.04, [[[0.02, 1], [0.02, 0.3]], [[0.02, 0.05], [0.02, 0]]]],
};

/** The strokes of a line, centred on x = 0, baseline at 0. Letters it cannot bend become a gap. */
export function neonLine(text: string, height: number, maxWidth: number): { strokes: P2[][]; width: number; height: number } {
  const chars = [...text.toUpperCase()], gap = 0.24;
  const w = (c: string) => NEON[c]?.[0] ?? 0.22;
  const unit = chars.reduce((s, c) => s + w(c) + gap, -gap);
  const k = Math.min(height, maxWidth / Math.max(unit, 0.1));
  let x = -unit / 2;
  const strokes: P2[][] = [];
  for (const c of chars) {
    for (const s of NEON[c]?.[1] ?? []) strokes.push(s.map(([a, b]) => [(x + a) * k, b * k] as const));
    x += w(c) + gap;
  }
  return { strokes, width: unit * k, height: k };
}

/** The air lit up around tubes: painted once from the same strokes, then only dimmed. */
export function neonAir(kit: SetKit, runs: readonly { lines: readonly (readonly P2[])[]; k: number }[], box: { x: number; y: number; w: number; h: number }, tint: string, r: number): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const W = 1024, k = W / box.w, H = Math.round(box.h * k);
  const map = kit.paint(W, H, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.lineCap = 'round'; g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
    // Wide and faint to narrow and bright: a blur every phone's canvas can paint.
    for (let i = 14; i >= 1; i--) {
      g.strokeStyle = `rgba(255,255,255,${0.026 + 0.10 * (1 - i / 14) ** 2})`;
      // One path for the lot, so crossing glows do not add up to a blot. Small letters carry less light (k).
      for (const run of runs) {
        g.lineWidth = r * k * (1.6 + (i * i * 0.13 + i * 0.5) * run.k);
        g.beginPath();
        for (const s of run.lines) s.forEach(([x, y], j) => { const X = (x - box.x) * k, Y = H - (y - box.y) * k; if (j === 0) g.moveTo(X, Y); else g.lineTo(X, Y); });
        g.stroke();
      }
    }
  });
  const m = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true,
    uniforms: { uMap: { value: map }, uC: { value: new THREE.Color(kit.color(tint)) }, uPower: { value: 0 } },
    vertexShader: `varying vec2 vUv; ${CLIP_VERT_PARS}\nvoid main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; ${CLIP_VERT}\n}`,
    fragmentShader: '#include <clipping_planes_pars_fragment>\nuniform sampler2D uMap; uniform vec3 uC; uniform float uPower; varying vec2 vUv; void main(){\n#include <clipping_planes_fragment>\n float g = texture2D(uMap, vUv).r * uPower; vec3 c = min(uC * g * 1.5, vec3(1.)); gl_FragColor = vec4(c, max(c.r, max(c.g, c.b))); }',
  }));
  const mesh = new THREE.Mesh(kit.own(new THREE.PlaneGeometry(box.w, box.h)), m);
  mesh.position.set(box.x + box.w / 2, box.y + box.h / 2, 0);
  mesh.renderOrder = 9;
  return mesh;
}

/** How bright a neon tube is `t` seconds after the switch: stutters, buzzes, then holds. */
export function stutter(t: number, seed = 0): number {
  if (t <= 0) return 0;
  if (t > 1.1) return 1;
  const on = [[0, 0.05], [0.16, 0.2], [0.27, 0.42], [0.52, 0.58], [0.7, 9]] as const;
  const s = t + seed * 0.07;
  const lit = on.some(([a, b]) => s >= a && s < b);
  return lit ? (s > 0.7 ? 0.75 + 0.25 * Math.min(1, (s - 0.7) / 0.3) : 0.8) : 0.06;
}
