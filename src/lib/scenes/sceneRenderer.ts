/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Scenes, part 5: the compositor. One WebGL2 canvas that turns "camera picture
 * + where the guest is" into the finished picture, unmirrored and 9:16, for
 * StageCanvas to draw exactly where it would have drawn the camera. So the
 * effect, the 3D props, the frame, photos and clips all work on top of it.
 */
import { coverCropRect } from '../shaders';
import {
  BLUR, COPY, CUTOUT, FRONT, MOOD, PACK, PERSON, PLAIN, REFINE, ROOM, VERT, WORLD,
} from './sceneShaders';
import { MOOD_IDS, SCENE_FRONTS, type Scene } from './sceneSpec';
import {
  cloneOrder, cloneSlot, lightFrom, MAX_CLONES, type SceneLight,
} from './sceneMath';
import { MASK_SIZE } from './personMask';

export type Rgb = readonly [number, number, number];

interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }
interface Prog { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }

/** What the picture behind the guest needs, loaded once per scene. */
export interface SceneArt {
  /** The place's picture (null for a mood). */
  world: TexImageSource | null;
  worldW: number;
  worldH: number;
  light: SceneLight;
}

/** Half the view, up and down, into a place: a phone's front camera sees about this much. */
const WORLD_HALF_FOV = 28 * Math.PI / 180;
/** Copies kept at three quarters of the preview: sharp at the size they are drawn. */
const COPY_W = 540, COPY_H = 960;
const TRAIL_W = 270, TRAIL_H = 480;
const TRAIL_COUNT = 5;
const TRAIL_EVERY_MS = 130;
const PLAIN_LIGHT: SceneLight = { tint: [1, 1, 1], gain: 1 };

export class SceneRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly progs = new Map<string, Prog>();
  private readonly vao: WebGLVertexArrayObject;
  private readonly camTex: WebGLTexture;
  private readonly maskTex: WebGLTexture;
  private readonly textTex: WebGLTexture;
  private worldTex: WebGLTexture | null = null;
  private worldSpan: [number, number] = [360, 180];
  private alpha: Target | null = null;
  private readonly glowA: [Target, Target];
  private readonly glowB: [Target, Target];
  private readonly glow: Target;
  private readonly room: [Target, Target];
  private readonly back: [Target, Target];
  private readonly clones: Target[] = [];
  private readonly trail: Target[] = [];
  private trailAt = 0;
  private trailNext = 0;
  private trailFilled = 0;
  private crop: [number, number, number, number] = [0, 0, 1, 1];
  private scene: Scene | null = null;
  private light: SceneLight = PLAIN_LIGHT;
  private startedAt = 0;
  private hasPicture = false;

  constructor(w: number, h: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('scenes need WebGL2');
    this.gl = gl;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.camTex = this.texture();
    this.maskTex = this.texture();
    this.textTex = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.glowA = [this.target(90, 160), this.target(90, 160)];
    this.glowB = [this.target(45, 80), this.target(45, 80)];
    this.glow = this.target(90, 160);
    this.room = [this.target(180, 320), this.target(180, 320)];
    this.back = [this.target(90, 160), this.target(90, 160)];
  }

  get lost(): boolean { return this.gl.isContextLost(); }
  get cloneCount(): number { return this.clones.length; }

  /* ── plumbing ─────────────────────────────────────────────────────── */

  private texture(): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl, tex = this.texture(), fbo = gl.createFramebuffer()!;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fbo, tex, w, h };
  }

  private drop(t: Target): void { this.gl.deleteFramebuffer(t.fbo); this.gl.deleteTexture(t.tex); }

  private prog(name: string, frag: string): Prog {
    const known = this.progs.get(name);
    if (known) return known;
    const gl = this.gl, p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`scene shader ${name}: ${gl.getShaderInfoLog(s) ?? ''}`);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`scene shader ${name}: ${gl.getProgramInfoLog(p) ?? ''}`);
    const made = { p, u: new Map<string, WebGLUniformLocation | null>() };
    this.progs.set(name, made);
    return made;
  }

  private loc(pr: Prog, name: string): WebGLUniformLocation | null {
    let l = pr.u.get(name);
    if (l === undefined) { l = this.gl.getUniformLocation(pr.p, name); pr.u.set(name, l); }
    return l;
  }

  /** Run one pass into `to` (null = the canvas). Numbers and arrays are floats; textures take the units in order. */
  private pass(
    name: string, frag: string, to: Target | null,
    textures: Record<string, WebGLTexture>, floats: Record<string, number | readonly number[] | Float32Array> = {}, ints: Record<string, number> = {},
  ): void {
    const gl = this.gl, pr = this.prog(name, frag);
    gl.useProgram(pr.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo ?? null);
    gl.viewport(0, 0, to?.w ?? this.canvas.width, to?.h ?? this.canvas.height);
    let unit = 0;
    for (const k in textures) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, textures[k]);
      gl.uniform1i(this.loc(pr, k), unit++);
    }
    for (const k in floats) {
      const v = floats[k], l = this.loc(pr, k);
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
      else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
      else gl.uniformMatrix3fv(l, false, v as Float32Array);
    }
    for (const k in ints) gl.uniform1i(this.loc(pr, k), ints[k]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private blur(pair: [Target, Target], steps: readonly number[]): void {
    const [a, b] = pair;
    for (const s of steps) {
      this.pass('blur', BLUR, b, { uTex: a.tex }, { uDir: [s / a.w, 0] });
      this.pass('blur', BLUR, a, { uTex: b.tex }, { uDir: [0, s / a.h] });
    }
  }

  /* ── what to show ─────────────────────────────────────────────────── */

  setScene(scene: Scene | null, art: SceneArt | null, nowMs: number): void {
    const gl = this.gl;
    this.scene = scene;
    this.startedAt = nowMs;
    this.trailFilled = 0;
    if (this.worldTex) { gl.deleteTexture(this.worldTex); this.worldTex = null; }
    this.light = scene?.kind === 'world' ? art?.light ?? PLAIN_LIGHT : { tint: [1, 1, 1], gain: scene?.id === 'pop' ? 1.03 : 1 };
    if (scene?.kind !== 'world' || !art?.world) return;
    this.worldTex = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art.world);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const full = scene.span >= 360;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, full ? gl.REPEAT : gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, full ? gl.CLAMP_TO_EDGE : gl.MIRRORED_REPEAT);
    const ani = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ani) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.worldSpan = [scene.span, full ? 180 : scene.span * art.worldH / Math.max(1, art.worldW)];
  }

  setText(c: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.textTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  resize(w: number, h: number): void {
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  /** A new camera picture and the mask found in it. */
  setPicture(src: TexImageSource, vw: number, vh: number, mask: Uint8Array, nowMs: number): void {
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height;
    const { sx, sy, sw, sh } = coverCropRect(vw, vh, W / H);
    this.crop = [sx / vw, sy / vh, (sx + sw) / vw, (sy + sh) / vh];
    gl.bindTexture(gl.TEXTURE_2D, this.camTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, MASK_SIZE, MASK_SIZE, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
    const aw = Math.round(W * 0.6), ah = Math.round(H * 0.6);
    if (!this.alpha || this.alpha.w !== aw || this.alpha.h !== ah) {
      if (this.alpha) this.drop(this.alpha);
      this.alpha = this.target(aw, ah);
    }
    const alpha = this.alpha.tex, c = this.cropUniforms();
    gl.disable(gl.BLEND);
    this.pass('refine', REFINE, this.alpha, { uCam: this.camTex, uMask: this.maskTex }, c);
    // Soft copies of the outline: tight (light spill, the aura's line) and wide (its glow).
    this.pass('plain', PLAIN, this.glowA[0], { uTex: alpha });
    this.blur(this.glowA, [1]);
    this.pass('plain', PLAIN, this.glowB[0], { uTex: this.glowA[0].tex });
    this.blur(this.glowB, [1, 2, 3]);
    this.pass('pack', PACK, this.glow, { uTex: this.glowA[0].tex, uWide: this.glowB[0].tex });
    if (this.scene?.kind === 'mood' && this.scene.id !== 'pop') {
      this.pass('room', ROOM, this.room[0], { uCam: this.camTex, uAlpha: alpha }, c);
      this.blur(this.room, this.scene.id === 'blur' ? [1, 2, 2.6] : [1, 2, 3, 4]);
    }
    if (this.scene?.id === 'trail' && nowMs - this.trailAt >= TRAIL_EVERY_MS) {
      this.trailAt = nowMs;
      const slot = this.trailNext % TRAIL_COUNT;
      if (!this.trail[slot]) this.trail[slot] = this.target(TRAIL_W, TRAIL_H);
      this.pass('cutout', CUTOUT, this.trail[slot], { uCam: this.camTex, uAlpha: alpha }, c);
      this.trailNext++;
      this.trailFilled = Math.min(TRAIL_COUNT, this.trailFilled + 1);
    }
    this.hasPicture = true;
  }

  private cropUniforms(): Record<string, readonly number[]> {
    return { uCrop0: [this.crop[0], this.crop[1]], uCrop1: [this.crop[2], this.crop[3]] };
  }

  /** Keep the guest as they are in the last picture. False when there is nothing to keep or no room. */
  addClone(): boolean {
    if (!this.hasPicture || !this.alpha || this.clones.length >= MAX_CLONES) return false;
    const t = this.target(COPY_W, COPY_H);
    this.gl.disable(this.gl.BLEND);
    this.pass('cutout', CUTOUT, t, { uCam: this.camTex, uAlpha: this.alpha.tex }, this.cropUniforms());
    this.clones.push(t);
    return true;
  }

  undoClone(): void { const t = this.clones.pop(); if (t) this.drop(t); }
  clearClones(): void { while (this.clones.length > 0) this.undoClone(); }

  /**
   * Draw the finished picture. `aim` = sceneMath.aimMatrix; `mirror` = the
   * stage will flip this picture (selfie camera), so places and words are
   * drawn flipped here and come out the right way round.
   */
  compose(aim: Float32Array, mirror: boolean, a: Rgb, b: Rgb, nowMs: number): boolean {
    const scene = this.scene;
    if (!scene || !this.hasPicture || !this.alpha || (scene.kind === 'world' && !this.worldTex)) return false;
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height, aspect = W / H;
    const t = (nowMs - this.startedAt) / 1000;
    const c = this.cropUniforms();
    const flip = mirror ? -1 : 1;
    const behind = (to: Target | null, lod: number) => {
      if (scene.kind === 'world') {
        const tan = Math.tan(WORLD_HALF_FOV);
        this.pass('world', WORLD, to, { uWorld: this.worldTex! }, {
          uAim: aim, uTan: [tan * aspect, tan], uHeading: scene.heading,
          uSpan: this.worldSpan[0] * Math.PI / 180, uVSpan: this.worldSpan[1] * Math.PI / 180,
          uFlip: flip, uLod: lod, uFull: scene.span >= 360 ? 1 : 0,
        });
      } else {
        this.pass('mood', MOOD, to, {
          uCam: this.camTex, uRoom: this.room[0].tex, uAlpha: this.alpha!.tex, uGlow: this.glow.tex, uText: this.textTex,
        }, { ...c, uTime: t, uAspect: aspect, uFlip: flip, uA: a, uB: b }, { uMood: MOOD_IDS.indexOf(scene.id) });
      }
    };
    gl.disable(gl.BLEND);
    behind(this.back[0], 0);
    this.blur(this.back, [2, 4]);
    // A touch of the lens's own blur, so the guest stands in front of the place, not in a sticker.
    behind(null, 0.7);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (scene.id === 'trail') {
      for (let i = this.trailFilled; i >= 1; i--) {
        const tex = this.trail[(this.trailNext - i + TRAIL_COUNT * 4) % TRAIL_COUNT];
        if (!tex) continue;
        const k = i / TRAIL_COUNT;
        this.pass('copy', COPY, null, { uTex: tex.tex, uBack: this.back[0].tex }, {
          uAt: [0, -0.02 * k], uScale: 1 + 0.09 * k, uTurn: 1, uGain: 1, uAlphaK: 0.85 * (1 - k * 0.75), uFlat: 0.92,
          uTint: [1, 1, 1], uInk: mix(a, b, k).map((v) => v * 1.5) as unknown as Rgb,
        });
      }
    }
    for (const i of cloneOrder(this.clones.length)) {
      const s = cloneSlot(i);
      this.pass('copy', COPY, null, { uTex: this.clones[i].tex, uBack: this.back[0].tex }, {
        // The slot is where the copy stands on SCREEN: flipped with the stage.
        uAt: [s.x * flip, s.y], uScale: s.scale, uTurn: s.flip ? -1 : 1, uGain: this.light.gain * 0.97, uAlphaK: 1, uFlat: 0,
        uTint: this.light.tint, uInk: [1, 1, 1],
      });
    }
    this.pass('person', PERSON, null, { uCam: this.camTex, uAlpha: this.alpha.tex, uGlow: this.glow.tex, uBack: this.back[0].tex }, {
      ...c, uTint: this.light.tint, uGain: this.light.gain, uWrap: scene.kind === 'world' ? 0.5 : scene.id === 'blur' || scene.id === 'pop' ? 0 : 0.75,
    });
    const front = scene.kind === 'world' ? SCENE_FRONTS.indexOf(scene.front) : scene.id === 'name' ? 2 : 0;
    if (front > 0) this.pass('front', FRONT, null, {}, { uTime: t + 20, uAspect: aspect, uA: a, uB: b }, { uKind: front });
    gl.disable(gl.BLEND);
    return !gl.isContextLost();
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

function mix(a: Rgb, b: Rgb, k: number): number[] {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Average colour (0..1) of the part of a place behind the guest, as light on them. */
export function lightOf(img: CanvasImageSource, w: number, h: number, heading: number, span: number): SceneLight {
  try {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) return PLAIN_LIGHT;
    const cw = Math.min(w, w * 70 / span), left = Math.max(0, Math.min(w - cw, heading * w - cw / 2));
    x.drawImage(img, left, h * 0.25, cw, h * 0.5, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4 * 255;
    return lightFrom(r / n, g / n, b / n);
  } catch {
    return PLAIN_LIGHT;
  }
}
