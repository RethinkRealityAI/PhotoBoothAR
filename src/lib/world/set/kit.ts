/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What the pieces of an AR set are made of: finishes, light, lettering and
 * pictures. Everything made through a `SetKit` is freed with the set.
 *
 * Light: the AR page tints every material by the light of the real room.
 * Anything that shines by itself must opt out with `userData.lamp = true`
 * (`lamp()`, `glow()` and `Bulbs` do), or a neon sign dims in a dark room.
 * Glows are drawn premultiplied "screen" style, because the canvas is laid
 * over the camera picture: plain additive blending would vanish there.
 */
import * as THREE from 'three';
import { TextGeometry } from 'three-stdlib';
import { loadTypeface } from '../../cover/build3d';
import { loadCoverFonts } from '../../cover/render2d';
import type { CoverFontId } from '../../cover/templates';
import { loadModel } from '../../glbCache';
import { fillText } from '../arSet';

export type Finish = 'gold' | 'rose-gold' | 'chrome' | 'brass' | 'lacquer' | 'satin' | 'matte' | 'velvet';
export const FINISHES: readonly Finish[] = ['gold', 'rose-gold', 'chrome', 'brass', 'lacquer', 'satin', 'matte', 'velvet'];
export const TYPE_FONTS: readonly CoverFontId[] = ['playfair', 'abril', 'anton', 'cinzel', 'limelight', 'fredoka'];

/** Screen-like blending over a transparent canvas: colour out = light, alpha = how much of it. */
export const GLOW_BLEND = {
  transparent: true, depthWrite: false, toneMapped: false,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
} as const;

/** For a ShaderMaterial that must not show below the floor while its piece rises (needs `clipping: true`). */
export const CLIP_VERT_PARS = '\n#include <clipping_planes_pars_vertex>\n';
export const CLIP_VERT = 'vec4 mvPosition = mv;\n#include <clipping_planes_vertex>\n';

const HALO_VERT = /* glsl */`
attribute vec3 aAt; attribute float aLevel; attribute vec3 aTint;
uniform float uSize; varying vec2 vP; varying vec3 vC;
${CLIP_VERT_PARS}
void main(){
  vP = position.xy * 2.; vC = aTint * aLevel;
  vec4 mv = modelViewMatrix * vec4(aAt, 1.);
  float k = length(vec3(modelMatrix[0]));
  mv.xy += position.xy * uSize * k * (.55 + .45 * aLevel);
  mv.z += .03 * k;
  gl_Position = projectionMatrix * mv;
  ${CLIP_VERT}
}`;
const HALO_FRAG = /* glsl */`
uniform float uPower; varying vec2 vP; varying vec3 vC;
#include <clipping_planes_pars_fragment>
void main(){
  #include <clipping_planes_fragment>
  float r = length(vP); if (r > 1.) discard;
  float g = pow(1. - r, 2.6) * uPower;
  vec3 c = min(vC * g, vec3(1.));
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`;

/** Many little lamps that can each be dimmed: glass bulbs with a halo of light. */
export class Bulbs {
  readonly group = new THREE.Group();
  readonly count: number;
  private readonly glass: THREE.InstancedMesh;
  private readonly level: THREE.InstancedBufferAttribute;
  private readonly tints: THREE.Color[];
  private readonly c = new THREE.Color();
  constructor(kit: SetKit, private readonly at: readonly THREE.Vector3[], o: { r?: number; tint?: string | readonly string[]; halo?: number; power?: number } = {}) {
    const r = o.r ?? 0.02, n = at.length;
    this.count = n;
    const tint = o.tint ?? '#ffd9a0';
    this.tints = at.map((_, i) => new THREE.Color(typeof tint === 'string' ? tint : tint[i % tint.length]));
    const mat = kit.lamp('#ffffff');
    this.glass = new THREE.InstancedMesh(kit.own(new THREE.SphereGeometry(r, 12, 9)), mat, Math.max(1, n));
    const m = new THREE.Matrix4();
    at.forEach((p, i) => this.glass.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
    this.glass.count = n;
    this.glass.frustumCulled = false;
    const geo = kit.own(new THREE.InstancedBufferGeometry());
    const q = new THREE.PlaneGeometry(1, 1);
    geo.index = q.index;
    geo.setAttribute('position', q.getAttribute('position'));
    geo.instanceCount = n;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    at.forEach((p, i) => { p.toArray(pos, i * 3); this.tints[i].toArray(col, i * 3); });
    geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(pos, 3));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(col, 3));
    this.level = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1);
    this.level.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aLevel', this.level);
    const halo = new THREE.Mesh(geo, kit.own(new THREE.ShaderMaterial({
      ...GLOW_BLEND, clipping: true, vertexShader: HALO_VERT, fragmentShader: HALO_FRAG,
      uniforms: { uSize: { value: o.halo ?? r * 9 }, uPower: { value: o.power ?? 0.85 } },
    })));
    halo.frustumCulled = false;
    halo.renderOrder = 8;
    this.group.add(this.glass, halo);
    this.set(() => 1);
  }
  /** `f(i)` = size of bulb i, 0 = not there yet. Only for signs that build themselves; its light is `set`. */
  grow(f: (i: number) => number): void {
    const m = new THREE.Matrix4();
    this.at.forEach((p, i) => { const k = Math.max(1e-4, f(i)); this.glass.setMatrixAt(i, m.makeScale(k, k, k).setPosition(p)); });
    this.glass.instanceMatrix.needsUpdate = true;
  }
  /** `f(i)` = how bright bulb i is, 0 to 1. */
  set(f: (i: number) => number): void {
    for (let i = 0; i < this.count; i++) {
      const v = Math.min(1, Math.max(0, f(i)));
      this.level.array[i] = v;
      // Off: smoked glass. On: white-hot with a little of its colour.
      this.c.copy(this.tints[i]).lerp(WHITE, 0.55).multiplyScalar(0.12 + 0.88 * v);
      this.glass.setColorAt(i, this.c);
    }
    this.level.needsUpdate = true;
    if (this.glass.instanceColor) this.glass.instanceColor.needsUpdate = true;
  }
}
const WHITE = new THREE.Color('#ffffff');

export interface LetterOptions {
  /** Capital height in metres; the line is scaled down if it would pass `maxWidth`. */
  height: number; maxWidth?: number; depth?: number; bevel?: number; tracking?: number;
}
export interface Letters {
  group: THREE.Group;
  /** One mesh per printed letter, left to right, centred on its own middle and base. */
  glyphs: THREE.Mesh[];
  width: number; height: number;
}

export class SetKit {
  private readonly owned = new Set<{ dispose(): void }>();
  constructor(
    readonly words: Record<string, string>,
    /** The event's glow colours, for pieces that ask for "the event's own". */
    readonly accents: readonly [string, string],
    readonly aniso: number,
  ) {}

  own<T extends { dispose(): void }>(x: T): T { this.owned.add(x); return x; }
  dispose(): void { for (const x of this.owned) x.dispose(); this.owned.clear(); }

  /** Fill in {event}, {guest} and the set's own words. */
  say(s: string): string { return fillText(s, this.words); }

  /** `accent` / `accent2` = the event's colours; anything else is a hex. */
  color(c: string): string { return c === 'accent' ? this.accents[0] : c === 'accent2' ? this.accents[1] : c; }

  mat(finish: Finish, color = '#ffffff'): THREE.MeshPhysicalMaterial {
    const c = this.color(color);
    const p: THREE.MeshPhysicalMaterialParameters = (() => {
      switch (finish) {
        case 'gold': return { color: '#e0b04c', metalness: 1, roughness: 0.22 };
        case 'rose-gold': return { color: '#e2a08a', metalness: 1, roughness: 0.24 };
        case 'brass': return { color: '#c08f3e', metalness: 1, roughness: 0.3 };
        case 'chrome': return { color: '#e9edf2', metalness: 1, roughness: 0.1 };
        case 'lacquer': return { color: c, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 };
        case 'satin': return { color: c, roughness: 0.42, clearcoat: 0.35 };
        case 'matte': return { color: c, roughness: 0.85 };
        case 'velvet': return { color: c, roughness: 0.95, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color(c).lerp(WHITE, 0.35) };
      }
    })();
    return this.own(new THREE.MeshPhysicalMaterial(p));
  }

  /** Shines by itself, whatever the room. */
  lamp(color: string, o: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
    const m = this.own(new THREE.MeshBasicMaterial({ color: this.color(color), toneMapped: false, ...o }));
    m.userData.lamp = true;
    return m;
  }

  /** A soft pool of light on a flat piece: white-hot in the middle, clear at the edge. */
  glow(color: string, w: number, h: number, power = 0.8): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
    const m = this.own(new THREE.ShaderMaterial({
      ...GLOW_BLEND, clipping: true, side: THREE.DoubleSide,
      uniforms: { uC: { value: new THREE.Color(this.color(color)) }, uPower: { value: power } },
      vertexShader: `varying vec2 vP; ${CLIP_VERT_PARS}\nvoid main(){ vP = uv * 2. - 1.; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; ${CLIP_VERT}\n}`,
      fragmentShader: '#include <clipping_planes_pars_fragment>\nuniform vec3 uC; uniform float uPower; varying vec2 vP; void main(){\n#include <clipping_planes_fragment>\n float g = pow(max(0., 1. - length(vP)), 1.8) * uPower; vec3 c = min(uC * g, vec3(1.)); gl_FragColor = vec4(c, max(c.r, max(c.g, c.b))); }',
    }));
    const mesh = new THREE.Mesh(this.own(new THREE.PlaneGeometry(w, h)), m);
    mesh.renderOrder = 7;
    return mesh;
  }

  /** Paint a canvas once and use it as a texture. */
  paint(wPx: number, hPx: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = Math.max(2, Math.round(wPx)); cv.height = Math.max(2, Math.round(hPx));
    const g = cv.getContext('2d');
    if (!g) throw new Error('2d context unavailable');
    draw(g, cv.width, cv.height);
    return this.texture(new THREE.CanvasTexture(cv));
  }

  texture<T extends THREE.Texture>(t: T): T {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = this.aniso;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return this.own(t);
  }

  async image(url: string): Promise<{ texture: THREE.Texture; aspect: number; img: HTMLImageElement }> {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    return { texture: this.texture(new THREE.Texture(img)), aspect: img.naturalWidth / Math.max(1, img.naturalHeight), img };
  }

  /** The 2D faces canvas painting needs. A face that will not load falls back, it never fails the set. */
  fonts(ids: readonly CoverFontId[]): Promise<void> { return loadCoverFonts(ids); }

  /** A model from the shared cache, standing on y = 0, centred, `height` metres tall. Its materials are its own copies. */
  async model(url: string, height: number): Promise<{ group: THREE.Group; w: number; d: number }> {
    const master = await loadModel(url);
    const obj = master.clone(true);
    const copies = new Map<THREE.Material, THREE.Material>();
    const copy = (m: THREE.Material) => {
      let c = copies.get(m);
      if (!c) { c = this.own(m.clone()); copies.set(m, c); }
      return c;
    };
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(copy) : copy(m.material);
    });
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
    const k = height / Math.max(size.y, 1e-4);
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(k);
    inner.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k);
    inner.add(obj);
    group.add(inner);
    return { group, w: size.x * k, d: size.z * k };
  }

  /**
   * Extruded lettering, letter by letter (so letters can arrive one at a time),
   * the line centred on x = 0 with its baseline on y = 0. `face` and `side` may differ.
   */
  async letters(text: string, font: CoverFontId, face: THREE.Material, side: THREE.Material, o: LetterOptions): Promise<Letters> {
    const f = await loadTypeface(font);
    const cap = await this.capHeight(font);
    let size = o.height / cap;
    const track = o.tracking ?? 0.02;
    const data = (f as unknown as { data: { glyphs: Record<string, { ha: number } | undefined>; resolution: number } }).data;
    const adv = (ch: string) => (data.glyphs[ch] ?? data.glyphs['?'])?.ha ?? data.resolution * 0.3;
    const chars = [...text].filter((ch) => ch === ' ' || data.glyphs[ch] !== undefined);
    const unit = chars.reduce((s, ch) => s + adv(ch) / data.resolution + track, 0) - track;
    if (o.maxWidth !== undefined && unit * size > o.maxWidth) size = o.maxWidth / unit;
    const depth = o.depth ?? size * 0.2, bevel = o.bevel ?? size * 0.018;
    const group = new THREE.Group(), glyphs: THREE.Mesh[] = [];
    const made = new Map<string, { geo: THREE.BufferGeometry; cx: number }>();
    let x = -(unit * size) / 2;
    for (const ch of chars) {
      if (ch !== ' ') {
        let g = made.get(ch);
        if (!g) {
          const geo = this.own(new TextGeometry(ch, { font: f, size, height: depth, curveSegments: 8, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.7 }));
          geo.computeBoundingBox();
          const b = geo.boundingBox!, cx = (b.min.x + b.max.x) / 2;
          geo.translate(-cx, 0, -depth / 2);
          g = { geo, cx };
          made.set(ch, g);
        }
        const mesh = new THREE.Mesh(g.geo, [face, side]);
        mesh.position.x = x + g.cx;
        mesh.userData.homeX = mesh.position.x;
        group.add(mesh);
        glyphs.push(mesh);
      }
      x += (adv(ch) / data.resolution + track) * size;
    }
    return { group, glyphs, width: unit * size, height: size * cap };
  }

  /** Height of a capital H at size 1 in this face. */
  private async capHeight(font: CoverFontId): Promise<number> {
    const f = await loadTypeface(font);
    const g = new TextGeometry('H', { font: f, size: 1, height: 0.01, curveSegments: 1 });
    g.computeBoundingBox();
    const h = g.boundingBox!.max.y - g.boundingBox!.min.y;
    g.dispose();
    return h > 0 ? h : 0.7;
  }
}
