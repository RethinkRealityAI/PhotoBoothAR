/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * People in the AR page's camera picture, as a texture the size of the stage
 * (red = 1 where somebody is), so AR pieces can stand BEHIND a guest. Used by
 * the doorway (PortalScene, 8th Wall's picture only) and by AR sets (SetStand,
 * which on the motion-sensor fallback reads the live camera instead).
 */
import * as THREE from 'three';
import { averageCost, segmentInterval } from './sceneMath';
import { MASK_SIZE, PersonMask } from './personMask';
import { REFINE, VERT } from './sceneShaders';
import { coverCropRect } from '../shaders';
import type { WorldFrame } from '../world/xr8World';

/** Between two looks for people. What stands behind them moves every picture. */
const PEOPLE_MIN_MS = 45;
const strip = (s: string) => s.replace('#version 300 es\n', '');

/**
 * The finder the last cut-out left behind. The AR page's stage goes away while
 * a photo is reviewed; without this, everything stood in FRONT of the guest
 * after Retake until the model had loaded again.
 */
let spare: PersonMask | null = null;

export class PeopleCut {
  /** What a shader reads: the cut-out, and whether anybody is in the picture (0 or 1). */
  readonly texture: THREE.Texture;
  on = 0;
  private readonly mask = new THREE.DataTexture(new Uint8Array(MASK_SIZE * MASK_SIZE), MASK_SIZE, MASK_SIZE, THREE.RedFormat);
  private readonly target = new THREE.WebGLRenderTarget(432, 768, { depthBuffer: false });
  private readonly quad = new THREE.BufferGeometry();
  private readonly mat: THREE.RawShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly size = new THREE.Vector2();
  private finder: PersonMask | null = null;
  private picture: THREE.CanvasTexture | null = null;
  private key = -1;
  private at = 0;
  private cost = Number.NaN;
  private errors = 0;
  private closed = false;

  constructor(private readonly label: string) {
    this.mask.minFilter = this.mask.magFilter = THREE.LinearFilter;
    this.texture = this.target.texture;
    this.quad.setAttribute('aPos', new THREE.BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
    this.quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); // three counts vertices from it
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: strip(VERT), fragmentShader: strip(REFINE), depthTest: false, depthWrite: false,
      uniforms: { uCam: { value: null as THREE.Texture | null }, uMask: { value: this.mask }, uCrop0: { value: new THREE.Vector2() }, uCrop1: { value: new THREE.Vector2(1, 1) } },
    });
    const mesh = new THREE.Mesh(this.quad, this.mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** Fetch the segmenter. Until it is there (or if it fails) nobody is cut out. */
  load(): void {
    if (spare) { this.finder = spare; spare = null; this.finder.reset(); return; }
    PersonMask.create()
      .then((f) => { if (this.closed) f.close(); else this.finder = f; })
      .catch((e) => console.warn(`[${this.label}] nobody will be cut out`, e));
  }

  /** Look for people in the picture on screen, when it is time to. Leaves the renderer's target as it was. */
  update(gl: THREE.WebGLRenderer, f: Pick<WorldFrame, 'source' | 'width' | 'height' | 'key'> | null, now: number): void {
    if (!f || !this.finder || this.errors > 3 || f.key === this.key) return;
    if (now - this.at < Math.max(PEOPLE_MIN_MS, segmentInterval(this.cost))) return;
    this.key = f.key;
    this.at = now;
    try {
      const size = gl.getDrawingBufferSize(this.size);
      const c = coverCropRect(f.width, f.height, size.x / size.y);
      this.cost = averageCost(this.cost, this.finder.update(f.source, c.sx, c.sy, c.sw, c.sh));
      (this.mask.image.data as Uint8Array).set(this.finder.bytes);
      this.mask.needsUpdate = true;
      const u = this.mat.uniforms;
      if (this.picture === null || this.picture.image !== f.source) {
        this.picture?.dispose();
        this.picture = new THREE.CanvasTexture(f.source as HTMLCanvasElement);
        this.picture.flipY = false;
        this.picture.generateMipmaps = false;
        this.picture.minFilter = THREE.LinearFilter;
      }
      this.picture.needsUpdate = true;
      u.uCam.value = this.picture;
      u.uCrop0.value.set(c.sx / f.width, c.sy / f.height);
      u.uCrop1.value.set((c.sx + c.sw) / f.width, (c.sy + c.sh) / f.height);
      const prev = gl.getRenderTarget();
      gl.setRenderTarget(this.target);
      gl.render(this.scene, this.cam);
      gl.setRenderTarget(prev);
      this.on = this.finder.cover > 0.004 ? 1 : 0;
    } catch (e) {
      if (++this.errors > 3) { console.warn(`[${this.label}] nobody will be cut out`, e); this.on = 0; }
    }
  }

  dispose(): void {
    this.closed = true;
    if (this.finder && !spare && this.errors <= 3) spare = this.finder;
    else this.finder?.close();
    this.finder = null;
    this.mask.dispose(); this.target.dispose(); this.quad.dispose(); this.mat.dispose(); this.picture?.dispose();
  }
}
