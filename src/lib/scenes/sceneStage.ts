/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Scenes, part 6: the one object the booth talks to. It loads the guest finder
 * and the place, listens to how the phone is held, decides when to look for
 * the guest again (never two trackers in one frame), and hands StageCanvas a
 * finished picture. StageCanvas draws the camera whenever this returns null,
 * so nothing here can blank the booth.
 */
import { Quaternion } from 'three';
import { claimFrameInference } from '../faceEngine/inferenceToken';
import { coverCropRect } from '../shaders';
import { reportIncident } from '../telemetry';
import { orientationToQuaternion } from '../world/orientation';
import { PersonMask } from './personMask';
import { lightOf, SceneRenderer, type Rgb, type SceneArt } from './sceneRenderer';
import {
  aimFromPhone, aimMatrix, averageCost, driftAim, easeAim, pictureAim, segmentDue, type SceneAim,
} from './sceneMath';
import type { Scene } from './sceneSpec';
import { drawNameInLights, NEON_FACE } from './nameInLights';

export type SceneStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface ScenePicture {
  source: HTMLCanvasElement;
  width: number;
  height: number;
  /** Changes with every drawn picture. */
  key: number;
  /** When the camera took the picture in it (performance.now() time). */
  frameMs: number;
}

export interface SceneLook { name: string; colors: readonly [Rgb, Rgb] }

const PREVIEW: readonly [number, number] = [720, 1280];
const CAPTURE: readonly [number, number] = [1080, 1920];
/** Widest place picture sent to the graphics chip. */
const MAX_WORLD_PX = 4096;
/** The guest covers more than this: too close for company. */
const CLOSE_SHARE = 0.5;
/** The guest covers less than this: nobody is in the picture. */
const NOBODY_SHARE = 0.015;
const NOBODY_AFTER_MS = 2500;

export class SceneStage {
  status: SceneStatus = 'idle';
  private scene: Scene | null = null;
  private look: SceneLook = { name: '', colors: [[0.55, 0.6, 1], [1, 0.45, 0.8]] };
  private mask: PersonMask | null = null;
  private renderer: SceneRenderer | null = null;
  private loadId = 0;
  /** The camera picture last searched for the guest, and the one on screen. */
  private lastKey = Number.NaN;
  private shownKey = Number.NaN;
  private lastSegMs = Number.NEGATIVE_INFINITY;
  private costMs = Number.NaN;
  private pictureMs = 0;
  private drawn = 0;
  private errors = 0;
  private someoneMs = 0;
  private size = '';
  // How the phone is held.
  private readonly q = new Quaternion();
  private sensorMs = Number.NEGATIVE_INFINITY;
  private startYaw: number | null = null;
  private aim: SceneAim = driftAim(0);
  private aimMs = 0;
  private readonly matrix = new Float32Array(9);
  private listening = false;
  private readonly subs = new Set<() => void>();
  private version = 0;
  private readonly pic: ScenePicture = { source: null as unknown as HTMLCanvasElement, width: 0, height: 0, key: 0, frameMs: 0 };

  /* ── React glue ───────────────────────────────────────────────────── */
  readonly subscribe = (cb: () => void): (() => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  readonly getVersion = (): number => this.version;
  private changed(): void { this.version++; this.subs.forEach((cb) => cb()); }

  get active(): Scene | null { return this.scene; }
  get cloneCount(): number { return this.renderer?.cloneCount ?? 0; }
  /** Average cost of finding the guest, ms (NaN before the first). For the tester readout. */
  get cost(): number { return this.costMs; }
  /** The guest fills the picture: copies of them would mostly be hidden. */
  get closeUp(): boolean { return (this.mask?.cover ?? 0) > CLOSE_SHARE; }
  /** Ready, and nobody has been in the picture for a while. */
  nobody(now: number): boolean {
    return this.status === 'ready' && this.someoneMs > 0 && now - this.someoneMs > NOBODY_AFTER_MS;
  }

  /* ── choosing a scene ─────────────────────────────────────────────── */

  setLook(look: SceneLook): void {
    this.look = look;
    const draw = () => { if (this.renderer && this.look === look) this.renderer.setText(drawNameInLights(look.name, look.colors)); };
    if (!this.renderer) return;
    draw();
    // Canvas text never fetches a font: ask for it, then draw the sign again.
    document.fonts?.load(`120px ${NEON_FACE}`).then(draw, () => { /* the fallback face stays */ });
  }

  /** Show a scene (null = the plain camera again; copies are cleared with it). */
  async setScene(scene: Scene | null): Promise<void> {
    if (scene?.id === this.scene?.id && this.status !== 'failed') return;
    const id = ++this.loadId;
    this.scene = scene;
    this.startYaw = null;
    if (scene === null) {
      this.renderer?.clearClones();
      this.renderer?.setScene(null, null, performance.now());
      this.unlisten();
      this.status = 'idle';
      this.changed();
      return;
    }
    this.listen();
    this.status = 'loading';
    this.changed();
    try {
      const [mask, art] = await Promise.all([this.mask ?? PersonMask.create(), loadArt(scene)]);
      if (this.mask === null) this.mask = mask;
      else if (this.mask !== mask) mask.close();
      if (id !== this.loadId) { closeArt(art); return; }
      if (this.renderer?.lost) this.renderer = null;
      if (this.renderer === null) {
        this.renderer = new SceneRenderer(...PREVIEW);
        this.setLook(this.look);
      }
      this.renderer.setScene(scene, art, performance.now());
      closeArt(art);
      this.errors = 0;
      this.lastKey = Number.NaN;
      this.lastSegMs = Number.NEGATIVE_INFINITY;
      this.someoneMs = performance.now();
      this.mask.reset();
      this.status = 'ready';
      this.changed();
    } catch (err) {
      if (id === this.loadId) this.fail('load', err);
    }
  }

  private fail(where: string, err: unknown): void {
    this.status = 'failed';
    reportIncident('scene_failed', { where, scene: this.scene?.id ?? '', message: String(err).slice(0, 300) });
    this.changed();
  }

  /* ── copies ───────────────────────────────────────────────────────── */

  addClone(): boolean {
    const ok = this.status === 'ready' && this.renderer !== null && this.renderer.addClone();
    if (ok) this.changed();
    return ok;
  }
  undoClone(): void { this.renderer?.undoClone(); this.changed(); }
  clearClones(): void { this.renderer?.clearClones(); this.changed(); }

  /* ── pictures ─────────────────────────────────────────────────────── */

  /**
   * The finished picture for this moment, or null (draw the camera). `key`
   * names the camera picture, `frameMs` when it was taken (NaN = now).
   *
   * The guest and their outline normally change together, so the cut-out never
   * lags the picture. `follow` = a prop or paint is drawn for this very camera
   * picture, so the picture must keep up with it: between two searches the
   * newest picture goes in with the last outline.
   */
  frame(src: CanvasImageSource, vw: number, vh: number, key: number, frameMs: number, mirror: boolean, follow = false): ScenePicture | null {
    const r = this.renderer, mask = this.mask;
    if (this.status !== 'ready' || !r || !mask || !(vw > 0 && vh > 0)) return null;
    const now = performance.now();
    try {
      const back = r.canvas.width !== PREVIEW[0];
      if (back) r.resize(...PREVIEW); // a photo was just taken at full size
      const size = `${vw}x${vh}:${mirror}`;
      if (size !== this.size) { this.size = size; mask.reset(); this.startYaw = null; }
      const due = back ? 'now' : segmentDue(now - this.lastSegMs, this.costMs, key !== this.lastKey);
      if (due === 'now' || (due === 'turn' && claimFrameInference('person'))) {
        this.findGuest(src, vw, vh, now);
        this.lastKey = key;
        this.shownKey = key;
        this.pictureMs = Number.isFinite(frameMs) ? frameMs : now;
      } else if (follow && key !== this.shownKey && Number.isFinite(this.lastKey)) {
        r.setPicture(src as TexImageSource, vw, vh, mask.bytes, now);
        this.shownKey = key;
        this.pictureMs = Number.isFinite(frameMs) ? frameMs : now;
      }
      if (!r.compose(this.aimNow(now, !mirror), mirror, this.look.colors[0], this.look.colors[1], now)) {
        if (r.lost) throw new Error('graphics context lost');
        return null;
      }
      this.errors = 0;
    } catch (err) {
      if (++this.errors >= 3) this.fail('draw', err);
      return null;
    }
    this.pic.source = r.canvas;
    this.pic.width = r.canvas.width;
    this.pic.height = r.canvas.height;
    this.pic.key = ++this.drawn;
    this.pic.frameMs = this.pictureMs;
    return this.pic;
  }

  /** The same picture at photo size, from the camera picture given. */
  capture(src: CanvasImageSource, vw: number, vh: number, mirror: boolean): ScenePicture | null {
    const r = this.renderer;
    if (this.status !== 'ready' || !r || !this.mask) return null;
    const now = performance.now();
    try {
      r.resize(...CAPTURE);
      this.findGuest(src, vw, vh, now);
      if (!r.compose(this.aimNow(now, !mirror), mirror, this.look.colors[0], this.look.colors[1], now)) return null;
    } catch {
      return null;
    }
    return { source: r.canvas, width: r.canvas.width, height: r.canvas.height, key: ++this.drawn, frameMs: now };
  }

  private findGuest(src: CanvasImageSource, vw: number, vh: number, now: number): void {
    const c = coverCropRect(vw, vh, PREVIEW[0] / PREVIEW[1]);
    const cost = this.mask!.update(src, c.sx, c.sy, c.sw, c.sh);
    this.costMs = averageCost(this.costMs, cost);
    this.lastSegMs = now;
    if (this.mask!.cover >= NOBODY_SHARE) this.someoneMs = now;
    this.renderer!.setPicture(src as TexImageSource, vw, vh, this.mask!.bytes, now);
  }

  /* ── how the phone is held ────────────────────────────────────────── */

  private readonly onOrient = (e: DeviceOrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    orientationToQuaternion(e.alpha, e.beta, e.gamma, window.screen?.orientation?.angle ?? 0, this.q);
    this.sensorMs = performance.now();
  };
  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    window.addEventListener('deviceorientation', this.onOrient);
  }
  private unlisten(): void {
    this.listening = false;
    window.removeEventListener('deviceorientation', this.onOrient);
  }

  private aimNow(now: number, backCamera: boolean): Float32Array {
    let to: SceneAim | null = null;
    if (now - this.sensorMs < 1000) {
      const raw = aimFromPhone(this.q, !backCamera);
      if (raw) {
        // Wherever the guest faces when the scene starts, they get its best view.
        if (this.startYaw === null) { this.startYaw = raw.yaw; this.aim = pictureAim(raw, raw.yaw); }
        to = pictureAim(raw, this.startYaw);
      } else {
        to = this.aim; // lying flat: hold
      }
    } else {
      to = driftAim(now / 1000);
    }
    const dt = Math.min(0.2, Math.max(0, (now - this.aimMs) / 1000));
    this.aimMs = now;
    this.aim = easeAim(this.aim, to, 1 - Math.exp(-dt / 0.07));
    return aimMatrix(this.aim, this.matrix);
  }

  dispose(): void {
    this.loadId++;
    this.unlisten();
    this.renderer?.dispose();
    this.renderer = null;
    this.mask?.close();
    this.mask = null;
    this.scene = null;
    this.status = 'idle';
  }
}

async function loadArt(scene: Scene): Promise<SceneArt> {
  if (scene.kind === 'mood') return { world: null, worldW: 0, worldH: 0, light: { tint: [1, 1, 1], gain: 1 } };
  const img = await loadScenePicture(scene.image);
  return {
    world: img, worldW: img.width, worldH: img.height,
    light: lightOf(img, img.width, img.height, scene.heading, scene.span),
  };
}

function closeArt(art: SceneArt): void {
  if (typeof ImageBitmap !== 'undefined' && art.world instanceof ImageBitmap) art.world.close();
}

/** Decoded off the main thread where the browser can, never wider than MAX_WORLD_PX. */
export async function loadScenePicture(url: string): Promise<ImageBitmap | HTMLCanvasElement> {
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) throw new Error(`scene picture ${res.status}: ${url}`);
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob);
  if (bmp.width <= MAX_WORLD_PX) return bmp;
  const c = document.createElement('canvas');
  c.width = MAX_WORLD_PX;
  c.height = Math.round(bmp.height * MAX_WORLD_PX / bmp.width);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

