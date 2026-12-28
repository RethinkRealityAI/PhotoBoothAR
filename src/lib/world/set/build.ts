/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Builds an AR set (lib/world/arSet.ts) from its file and runs it.
 *
 * DRAW ORDER is what puts the guest INSIDE the scene. The canvas lies over the
 * camera picture, so everything in it would cover the guest. Instead:
 *   0-49   pieces behind the guest (and every floor piece)
 *   50     `eraser`: rubs out what was drawn where people are in the picture
 *   60+    pieces marked `front`, drawn over the guest
 * All of it goes through three's transparent list, because that is one list
 * sorted by renderOrder; solid pieces keep writing depth there.
 */
import * as THREE from 'three';
import {
  entrancePose, idlePose, normalizeArSet, setDuration, setUrl, setWords,
  type ArSet, type ArSetRef, type SetPiece,
} from '../arSet';
import { SetKit } from './kit';
import { PIECES } from './pieces';

/** What a piece builder returns. `object` stands on y = 0, facing +z, at its natural size. */
export interface BuiltPiece {
  object: THREE.Object3D;
  /** How tall it stands (m), so `rise` knows how far down it starts. Measured when left out. */
  height?: number;
  /**
   * Every picture. `t` = seconds since this piece's own start (replay starts it
   * again; a large number when the scene simply stands there), `clock` = seconds
   * that never restart, for loops.
   */
  tick?(t: number, clock: number, dt: number): void;
}
export type PieceBuilder = (kit: SetKit, piece: SetPiece) => Promise<BuiltPiece> | BuiltPiece;

export interface BuiltSet {
  group: THREE.Group;
  /** Rubs out the scene where people are; its uniforms are set by SetStand. */
  eraser: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  w: number;
  duration: number;
  tick(t: number, clock: number, dt: number): void;
  dispose(): void;
}

const ERASE_ORDER = 50;
const FRONT_ORDER = 60;

function makeEraser(kit: SetKit): BuiltSet['eraser'] {
  const geo = kit.own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = kit.own(new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uPeople: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D uPeople; uniform vec2 uRes; void main(){ gl_FragColor = vec4(0., 0., 0., texture2D(uPeople, gl_FragCoord.xy / uRes).r); }',
  }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = ERASE_ORDER;
  mesh.visible = false;
  return mesh;
}

/** Put a piece in its layer (see the header). A material shared between a front and a back piece still works: only flags change. */
export function layer(root: THREE.Object3D, front: boolean): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    // three.js sorts by a GROUP's own renderOrder before any mesh's: one left on a group draws its piece over the people.
    if (!m.isMesh) { o.renderOrder = 0; return; }
    m.renderOrder = Math.min(40, Math.max(0, m.renderOrder)) + (front ? FRONT_ORDER : 0);
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (!mat.transparent) { mat.transparent = true; mat.depthWrite = true; }
    }
  });
}

interface Standing {
  spec: SetPiece; built: BuiltPiece; height: number; phase: number;
  /** Moves for the entrance and the idle; its parent holds the spot. */
  mover: THREE.Group;
  /** Light welling up from the floor while it rises. */
  well: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null;
}

export async function loadArSet(id: string): Promise<ArSet> {
  const r = await fetch(setUrl(id));
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`ar set ${id}: ${r.status}`);
  const set = normalizeArSet(await r.json());
  if (set === null) throw new Error(`ar set ${id} has no pieces`);
  return set;
}

export async function buildArSet(ref: ArSetRef, o: { event: string; guest: string; accents: readonly [string, string]; aniso: number }): Promise<BuiltSet> {
  const set = await loadArSet(ref.set);
  const kit = new SetKit(setWords(set, ref, o.event, o.guest), o.accents, o.aniso);
  const group = new THREE.Group();
  // One piece that will not load leaves a gap, not an empty room.
  const made = await Promise.all(set.pieces.map(async (spec, i): Promise<Standing | null> => {
    const make = PIECES[spec.type];
    if (!make) { console.warn('[arSet] no such piece', spec.type); return null; }
    try {
      const built = await make(kit, spec);
      const spot = new THREE.Group(), mover = new THREE.Group();
      spot.position.set(...spec.at);
      spot.rotation.set(THREE.MathUtils.degToRad(spec.tilt), THREE.MathUtils.degToRad(spec.turn), 0, 'YXZ');
      spot.scale.setScalar(spec.size);
      mover.add(built.object);
      spot.add(mover);
      group.add(spot);
      const box = new THREE.Box3().setFromObject(built.object);
      layer(spot, spec.front);
      let well: Standing['well'] = null;
      if (spec.in === 'rise') {
        const w = Math.max(0.4, (box.max.x - box.min.x) * 1.35);
        well = kit.glow(o.accents[0], w, Math.max(0.4, w * 0.5), 0);
        well.rotation.x = -Math.PI / 2;
        well.position.y = 0.006;
        well.renderOrder = 1;
        spot.add(well);
      }
      return { spec, built, mover, well, phase: i * 1.7, height: built.height ?? Math.max(0.05, box.max.y) };
    } catch (e) { console.warn('[arSet] piece', spec.type, e); return null; }
  }));
  const standing = made.filter((x): x is Standing => x !== null);
  if (standing.length === 0) { kit.dispose(); throw new Error(`ar set ${ref.set}: nothing could be built`); }
  const eraser = makeEraser(kit);
  group.add(eraser);
  return {
    group, eraser, w: set.width, duration: setDuration(set),
    tick(t, clock, dt) {
      for (const s of standing) {
        const own = t - s.spec.delay;
        const e = entrancePose(s.spec.in, own, s.spec.dur, s.height);
        const idle = idlePose(s.spec.idle, clock, s.phase);
        s.mover.visible = e.visible;
        s.mover.position.set(e.x, e.y + idle.y, 0);
        s.mover.scale.setScalar(e.scale);
        s.mover.rotation.set(e.tip + idle.rx, idle.ry, idle.rz);
        if (s.well) {
          const u = own / s.spec.dur;
          s.well.visible = u > 0 && u < 1.4;
          s.well.material.uniforms.uPower.value = s.well.visible ? Math.sin(Math.min(1, u / 1.4) * Math.PI) * 0.95 : 0;
        }
        if (e.visible) s.built.tick?.(own, clock, dt);
      }
    },
    dispose() { group.removeFromParent(); kit.dispose(); },
  };
}
