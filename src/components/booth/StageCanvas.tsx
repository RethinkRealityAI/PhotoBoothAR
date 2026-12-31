/**
 * Single composited "stage canvas" — the heart of the booth.
 *
 * Pipeline per frame (per FOUNDATION spec):
 *   1. Mirrored video (cover-fit) — mirror only for 'user' facing camera
 *   2. Effect shader via ShaderRunner (if effectId != 'none')
 *   3. R3F / Three.js canvas (3D attachments, if present)
 *   4. 2D border/overlay
 *   5. Gold "Hope Gala 2026" signature (always drawn at capture resolution)
 *
 * The same canvas is used for:
 *   • Live preview  (720×1280 @ rAF)
 *   • Photo capture (reads canvas → toDataURL at 1080×1920)
 *   • Video record  (canvas.captureStream)
 *
 * Exposed via ref:
 *   { canvas, capturePhoto, runner }
 */
import {
  useRef, useEffect, forwardRef, useImperativeHandle, useCallback,
} from 'react';
import { BacklightLift, drawLiftOnce } from './backlight';
import { CameraSurround, type SurroundTarget } from './cameraSurround';
import { drawGlitterFall, preloadBurstArt } from './burstDraw';
import {
  ShaderRunner, createShadeGate, canReuseShade, markShaded, invalidateShadeGate,
  type ShadeGate,
} from '../../lib/shaders';
import { drawScagoMark } from '../../lib/scagoMark';
import { Transform2D, LayerAnimation, LayerIntro, GuestLetteringConfig } from '../../types';
import {
  LETTERING_FONT_PROBES,
  type GuestLetteringStyle,
} from '../../lib/letteringFit';
import { drawGuestLettering, drawTracked } from '../../lib/letteringDraw';
import type { EventConfig } from '../../events/types';
import { useOptionalEvent } from '../../events/EventContext';
import { useStore } from '../../store';
import { layerMotion2D } from '../../lib/studio/animation';
import { getActiveFaceEngineInfo, getTrackedFrame, retainFrameLock } from '../../lib/faceEngine';
import {
  createLockedPictureCheck, lockedPictureDue, lockedPictureNoteStream, lockedPictureSample, meanLuma,
} from '../../lib/faceEngine/lockedPictureCheck';
import { reportIncident } from '../../lib/telemetry';
import type { SceneStage } from '../../lib/scenes/sceneStage';
import {
  boothFrameCounters, boothPicture, createFrameGate, frameGateShouldDraw, runPreCompositeRender, type BoothPictureKind,
} from '../../lib/frameBudget';
import { boothPictureClock, liveAgeMs, lockedAgeMs, notePictureAge, stopWatchingCameraFrames, watchCameraFrames } from '../../lib/pictureClock';

/** The camera picture under the Frame (`base`) and the Frame layer alone on
 *  transparent (`top`; its alpha = coverage), both 1080x1920. */
export interface CaptureLayers {
  base: HTMLCanvasElement;
  top: HTMLCanvasElement;
}

export interface StageCanvasHandle {
  canvas: HTMLCanvasElement | null;
  runner: ShaderRunner | null;
  /** Snap a full-res 1080×1920 JPEG data-URL from the current frame. */
  capturePhoto: (opts?: { layers?: boolean }) => Promise<string>;
  /** Touch up: the camera picture and the Frame layer of the last
   *  capturePhoto({ layers: true }), once; null when not kept. */
  takeCaptureLayers: () => CaptureLayers | null;
}

/** One layer of a multi-object 2D scene (studio `config.layers`). */
export interface StageOverlaySpec {
  url: string;
  transform: Transform2D;
  opacity?: number;
  animation?: LayerAnimation;
  /** Entrance played when the Look starts (and on Replay). Absent = none. */
  intro?: LayerIntro;
  introDelayMs?: number;
  /** Pivot for animated scale/rotation, fractions of the frame. Absent = centre. */
  pivot?: { x: number; y: number };
}

/** Zoom and brightness drawn on the picture, for a camera that has neither (useBoothPicture). */
export interface StageAdjust {
  /** 1 = the whole picture; more crops in about the middle. */
  zoom: number;
  /** -1 (darker) to 1 (lighter); black stays black and white stays white. */
  tone: number;
  /** 0..1: light for the faces and shadows only, never the sky (backlight.ts). */
  lift: number;
}

interface Props {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  effectId: string;           // shader id from FILTER_SHADERS or 'none'
  mirror: boolean;             // true for 'user' camera
  /** Independent additive sparkle layer — stacks with any effect + frame */
  sparkles?: boolean;
  /** Platform booths: falling glitter and soft lights. Off = the original twinkling dots (legacy sites). */
  realSparkles?: boolean;
  /** Optional 2D overlay */
  overlayUrl?: string | null;
  overlayTransform?: Transform2D;
  overlayOpacity?: number;
  /**
   * Multi-object 2D scene (studio `config.layers`). When provided (non-null),
   * step 4 draws EACH overlay in array order (index 0 = bottom) instead of the
   * single overlayUrl/overlayTransform above — the two are mutually exclusive.
   * Undefined/null -> exactly today's single-overlay path.
   */
  overlays?: StageOverlaySpec[] | null;
  /**
   * Restarts every layer's entrance (`intro`) when it changes — the booth
   * bumps it when the guest picks a Frame and on the Replay button. A layer
   * that appears later (a gesture reveal) plays its own entrance the first
   * time it is drawn. Absent ⇒ entrances play once, from first draw.
   */
  introKey?: string | number | null;
  /**
   * Zoom and brightness of the camera picture (steps 1-3), read on every draw.
   * Props are zoomed with the camera, so they stay on the face; the Frame and
   * lettering are not touched. Absent (legacy, demos) = drawn exactly as before.
   */
  adjustRef?: React.RefObject<StageAdjust> | null;
  /** If present, drawn between shader and 2D overlay */
  threeCanvasId?: string | null; // DOM id of R3F canvas (inside #booth-3d-layer)
  active?: boolean;
  /**
   * Bake the event signature into captures (default true). Threaded from
   * useEntitlements().watermark by the Booth — legacy coded events always
   * pass true (LEGACY_ENTITLEMENTS keeps their watermark unconditional).
   */
  watermark?: boolean;
  /**
   * Optional face-trigger particle canvas (src/components/booth/TriggerEffects).
   * Drawn as ONE additive final layer (like `sparkles`), scaled to the frame, so
   * a burst on screen at the shutter also lands in the capture. Absent/null ->
   * the step is skipped and output is byte-identical to before this prop existed.
   */
  effectsCanvas?: HTMLCanvasElement | null;
  /**
   * Live lettering drawn OVER the frame — the guest's own name (or one fixed
   * line), from the frame experience's `config.lettering`. `name` is what to
   * draw for a 'guestName' token; empty means the guest has no stored name yet,
   * and nothing is drawn.
   *
   * ABSENT (or null) ⇒ drawFrame is byte-identical to before this prop existed:
   * step 5c is skipped entirely, no font is requested, and no canvas state is
   * touched. That is the legacy-event guarantee — coded events never carry a
   * `config.lettering` key, so Booth passes null and their output is unchanged.
   */
  lettering?: { spec: GuestLetteringConfig; name: string } | null;
  /**
   * Bake the event signature into the LIVE PREVIEW pass too (default false).
   *
   * A recorded video is `captureStream()` of the preview canvas, and the
   * preview pass draws with `withSignature=false` — so every clip shipped
   * UNSIGNED while photos shipped signed, an entitlement hole on free-tier
   * events. Booth turns this on only for the duration of a recording, which
   * keeps the viewfinder clean the rest of the time and makes what the guest
   * sees while recording exactly what the clip will contain.
   *
   * Still ANDed with `watermark`, so a paid tier stays unsigned. Absent/false ⇒
   * the preview pass is byte-identical to before this prop existed, and a still
   * photo is unaffected either way (its own pass always passes true).
   */
  burnSignature?: boolean;
  /**
   * This stage composites tracked 3D (threeCanvasId set) and may FRAME-LOCK:
   * draw the camera frame the pose was computed from (the face engine's
   * analysed frame) instead of the newest <video> frame, so the prop sits on
   * the face in the SAME instant it was measured. Whether it actually locks is
   * the engine resolver's call (legacy → never; xr8/hybrid → on; MediaPipe →
   * a constant; `?framelock=0|1` overrides). The photo and the recording use
   * the same source, because both go through drawFrame.
   *
   * Absent/false ⇒ byte-identical to before this prop existed (the <video> is
   * drawn, nothing is retained).
   */
  frameLock?: boolean;
  /**
   * World mode on 8th Wall: the camera picture the world tracker tracked
   * (its canvas, same aspect as the stage), drawn instead of the live
   * <video> so the standing frame and the room come from the same moment.
   * Returns null until the first tracked picture. Absent ⇒ unchanged.
   */
  frameSource?: (() => { source: CanvasImageSource; width: number; height: number; key: number; frameMs: number } | null) | null;
  /**
   * Scenes (lib/scenes/sceneStage): given the camera picture, hands back the
   * guest standing somewhere else, or null (draw the camera). Not used with
   * `frameSource`. Absent/null ⇒ unchanged.
   */
  backdrop?: SceneStage | null;
  /**
   * Cap the live composite at this many frames a second (lib/frameBudget.ts),
   * and render the composited 3D canvas synchronously just before each one.
   * Absent/0 ⇒ redraw on every screen refresh, exactly as before this prop.
   */
  maxFps?: number;
  /**
   * Measure how old each composited picture is (lib/pictureClock.ts): the
   * camera's own delay plus, when frame-locked, the tracker's. The booth
   * delays a clip's sound by that age so lips and words line up, and the
   * tester readout shows it. Absent/false ⇒ nothing is measured or watched.
   */
  pictureClock?: boolean;
  /**
   * Platform booths: a canvas behind the stage that carries the camera on past
   * the photo's edges (cameraSurround.ts). Live preview only. Absent/null ⇒
   * nothing is drawn.
   */
  surroundRef?: React.RefObject<SurroundTarget | null> | null;
  /**
   * The camera is being switched while a clip records: while there is no new
   * picture, draw the last one going softly out of focus. The recording is
   * this canvas, so the clip shows a transition instead of a frozen moment.
   * Absent/false ⇒ the last picture simply stays, as before.
   */
  softHold?: boolean;
}

/** Live preview / record buffer. Exported so callers reporting a recording's
 *  true pixel dimensions do not have to re-declare them. */
export const PREVIEW_W = 720;
export const PREVIEW_H = 1280;
/** Still-photo buffer. */
export const CAPTURE_W = 1080;
export const CAPTURE_H = 1920;

/** How long the held picture takes to go soft (StageCanvas `softHold`). */
const SOFT_HOLD_MS = 180;

/** The last picture and a tiny copy of it: drawn large again, the tiny one is the blur (canvas filters are missing on Safari). */
function holdPicture(canvas: HTMLCanvasElement, at: number) {
  const copy = (src: HTMLCanvasElement, w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    if (x) { x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); }
    return c;
  };
  const sharp = copy(canvas, PREVIEW_W, PREVIEW_H);
  return { at, sharp, soft: copy(copy(copy(sharp, PREVIEW_W / 4, PREVIEW_H / 4), PREVIEW_W / 10, PREVIEW_H / 10), PREVIEW_W / 20, PREVIEW_H / 20) };
}

function drawHeld(ctx: CanvasRenderingContext2D, held: ReturnType<typeof holdPicture>, now: number) {
  const p = Math.min(1, Math.max(0, (now - held.at) / SOFT_HOLD_MS));
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(held.sharp, 0, 0, PREVIEW_W, PREVIEW_H);
  ctx.globalAlpha = p;
  ctx.drawImage(held.soft, 0, 0, PREVIEW_W, PREVIEW_H);
  ctx.restore();
}

function coverFit(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource,
  srcW: number, srcH: number,
  destW: number, destH: number,
) {
  const srcA = srcW / srcH;
  const dstA = destW / destH;
  let sw = srcW, sh = srcH, sx = 0, sy = 0;
  if (srcA > dstA) { sw = srcH * dstA; sx = (srcW - sw) / 2; }
  else { sh = srcW / dstA; sy = (srcH - sh) / 2; }
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, destW, destH);
}

/** Event signature watermark: event-coloured emblem (gala only) + event name. */
function drawSignature(ctx: CanvasRenderingContext2D, w: number, h: number, event: EventConfig) {
  const copy = useStore.getState().copy;
  const baseY = h - 58;
  const markSize = Math.round(w * 0.075);
  const hex = event.accentHexes;
  const c0 = hex[0];
  const c1 = hex[1] ?? c0;
  const c2 = hex[2] ?? c0;
  const c3 = hex[3] ?? c0;
  // The SCAGO crescent emblem is gala-specific; other events show text only.
  const showEmblem = event.id === 'hope-gala';

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const title = copy.eventName;
  const titleSize = Math.round(w * 0.040);
  const eyebrowSize = Math.round(w * 0.020);
  ctx.font = `italic 600 ${titleSize}px Georgia, "Times New Roman", serif`;
  const titleW = ctx.measureText(title).width;

  // centre the [emblem + gap + text] lockup as a group
  const gap = w * 0.022;
  const groupW = showEmblem ? markSize + gap + titleW : titleW;
  const startX = (w - groupW) / 2;

  if (showEmblem) {
    const grad = ctx.createLinearGradient(startX, baseY - markSize / 2, startX + markSize, baseY + markSize / 2);
    grad.addColorStop(0, c3);
    grad.addColorStop(0.5, c2);
    grad.addColorStop(1, c0);
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 12;
    drawScagoMark(ctx, startX + markSize / 2, baseY, markSize, { fill: grad, alpha: 0.97 });
  }

  // text block — event eyebrow ABOVE the event name
  const textX = showEmblem ? startX + markSize + gap : startX;

  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = c1;
  ctx.globalAlpha = 0.9;
  ctx.font = `${eyebrowSize}px Georgia, serif`;
  drawTracked(ctx, copy.eyebrow, textX + 2, baseY - titleSize * 0.5, eyebrowSize * 0.18);

  const textGrad = ctx.createLinearGradient(textX, 0, textX + titleW, 0);
  textGrad.addColorStop(0, c1);
  textGrad.addColorStop(0.5, c2);
  textGrad.addColorStop(1, c0);
  ctx.fillStyle = textGrad;
  ctx.globalAlpha = 0.97;
  ctx.shadowBlur = 12;
  ctx.font = `italic 600 ${titleSize}px Georgia, "Times New Roman", serif`;
  ctx.fillText(title, textX, baseY + eyebrowSize * 0.7);

  ctx.restore();
}

/* ── Guest lettering (step 5c) ───────────────────────────────────────────
 * The guest's own name, drawn over the frame. Every number below is a FRACTION
 * of w/h because this runs at 720×1280 for the preview and 1080×1920 for the
 * capture — a constant would put the name in two different places. The faces
 * are the ones the app already loads (src/index.css:67-70). */

/* drawGuestLettering + drawTracked live in lib/letteringDraw.ts so the upload
 * page can letter a name Frame without loading this whole stage. */

// Deterministic sparkle field (positions in 0..1 space) for the Sparkles effect.
const SPARKLES = (() => {
  let s = 1337;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  return Array.from({ length: 46 }, () => ({
    x: rnd(), y: rnd(),
    size: 0.5 + rnd() * 1.0,
    speed: 0.6 + rnd() * 2.2,
    phase: rnd() * Math.PI * 2,
    warm: rnd(),
  }));
})();

/**
 * One pre-rendered radial-gradient sprite per sparkle colour.
 *
 * The soft core used to be a `createRadialGradient` built per particle per
 * frame — 46 gradient objects (plus 3 colour-stop strings each) allocated 60
 * times a second, for the whole session, in the same loop that must not drop a
 * frame. The gradient's shape is identical for every particle; only its alpha
 * and radius differ, and both are reproducible with `globalAlpha` + a scaled
 * `drawImage`. Built lazily on first use and cached forever (2 canvases total).
 */
const SPARKLE_SPRITE_R = 32;
const sparkleSprites = new Map<string, HTMLCanvasElement | null>();

function sparkleSprite(col: string): HTMLCanvasElement | null {
  const hit = sparkleSprites.get(col);
  if (hit !== undefined) return hit;
  let sprite: HTMLCanvasElement | null = null;
  const size = SPARKLE_SPRITE_R * 2;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g2 = c.getContext('2d');
  if (g2) {
    // Same stops as the per-particle gradient, at alpha 1 — the caller scales
    // the whole sprite with globalAlpha, which multiplies through identically.
    const g = g2.createRadialGradient(SPARKLE_SPRITE_R, SPARKLE_SPRITE_R, 0, SPARKLE_SPRITE_R, SPARKLE_SPRITE_R, SPARKLE_SPRITE_R);
    g.addColorStop(0, `rgba(${col},1)`);
    g.addColorStop(0.4, `rgba(${col},0.35)`);
    g.addColorStop(1, `rgba(${col},0)`);
    g2.fillStyle = g;
    g2.fillRect(0, 0, size, size);
    sprite = c;
  }
  sparkleSprites.set(col, sprite);
  return sprite;
}

/** Additive gold sparkle layer — independent of effects/frames so it stacks. */
function drawSparkles(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const unit = w / 1080;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const sp of SPARKLES) {
    const tw = 0.5 + 0.5 * Math.sin(t * sp.speed + sp.phase);
    const a = tw * tw; // sharper twinkle
    if (a < 0.04) continue;
    const px = sp.x * w;
    const py = sp.y * h;
    const r = sp.size * 9 * unit * (0.6 + tw * 0.6);
    const col = sp.warm > 0.5 ? '255,236,170' : '255,250,232';
    // soft core — the sprite's alpha ramp reaches 0 at its edge, so filling the
    // sprite's full square is visually the same as the old clipped arc.
    const sprite = sparkleSprite(col);
    if (sprite) {
      ctx.globalAlpha = a;
      ctx.drawImage(sprite, px - r, py - r, r * 2, r * 2);
      ctx.globalAlpha = 1; // the glint below bakes its own alpha into the stroke
    }
    // 4-point glint
    ctx.strokeStyle = `rgba(${col},${a * 0.9})`;
    ctx.lineWidth = 1.1 * unit;
    const gl = r * 2.1;
    ctx.beginPath();
    ctx.moveTo(px - gl, py); ctx.lineTo(px + gl, py);
    ctx.moveTo(px, py - gl); ctx.lineTo(px, py + gl);
    ctx.stroke();
  }
  ctx.restore();
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

const StageCanvas = forwardRef<StageCanvasHandle, Props>(function StageCanvas(
  {
    videoRef, effectId, mirror, sparkles = false, realSparkles = false,
    overlayUrl, overlayTransform, overlayOpacity, overlays,
    threeCanvasId, active = true, watermark = true, effectsCanvas, lettering,
    burnSignature = false, frameLock = false, maxFps = 0, pictureClock = false, frameSource = null, backdrop = null,
    introKey = null, adjustRef = null, surroundRef = null, softHold = false,
  },
  ref,
) {
  // Null on platform surfaces (Landing demo booth) — watermark needs an event.
  const eventConfig = useOptionalEvent()?.config ?? null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runnerRef = useRef<ShaderRunner | null>(null);
  /** Full-res runner for stills — built on the first capture, kept until unmount. */
  const captureRunnerRef = useRef<ShaderRunner | null>(null);
  const lastLayersRef = useRef<CaptureLayers | null>(null);
  const liftRef = useRef(new BacklightLift());
  const surroundPainterRef = useRef(new CameraSurround());
  const rafRef = useRef<number>(0);
  const overlayImgRef = useRef<HTMLImageElement | null>(null);
  const eventConfigRef = useRef(eventConfig);
  eventConfigRef.current = eventConfig;

  // Keep fast refs so rAF reads current values without deps
  const effectIdRef = useRef(effectId);
  const mirrorRef = useRef(mirror);
  const sparklesRef = useRef(sparkles);
  const overlayUrlRef = useRef(overlayUrl);
  const overlayTransformRef = useRef(overlayTransform);
  const overlayOpacityRef = useRef(overlayOpacity ?? 1);
  const threeCanvasIdRef = useRef(threeCanvasId);
  const activeRef = useRef(active);
  const watermarkRef = useRef(watermark);
  const effectsCanvasRef = useRef<HTMLCanvasElement | null>(effectsCanvas ?? null);
  const letteringRef = useRef<Props['lettering']>(lettering ?? null);
  const burnSignatureRef = useRef(burnSignature ?? false);
  /** Which video frame the PREVIEW runner's buffer holds (see D5/ShadeGate). */
  const shadeGateRef = useRef<ShadeGate>(createShadeGate());
  /** Cached `#<id> canvas` node — `document.querySelector` per frame is a full
   *  selector parse + tree walk for a node that changes at most on remount. */
  const threeElRef = useRef<{ id: string; el: HTMLCanvasElement | null }>({ id: '', el: null });
  /** Latch so the webfont warm-up runs at most once, and ONLY for a booth that
   *  actually draws lettering (a legacy event requests no extra fonts). */
  const letteringFontsRef = useRef(false);
  // Multi-layer path: the overlays spec array + a per-url image cache.
  const overlaysRef = useRef<StageOverlaySpec[] | null>(overlays ?? null);
  const overlayImgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  /** When each layer was first drawn since the last introKey (its entrance clock). */
  const introSeenRef = useRef<Map<string, number>>(new Map());
  useEffect(() => { introSeenRef.current = new Map(); }, [introKey]);

  useEffect(() => { effectIdRef.current = effectId; }, [effectId]);
  useEffect(() => { mirrorRef.current = mirror; }, [mirror]);
  const realSparklesRef = useRef(realSparkles);
  useEffect(() => { sparklesRef.current = sparkles; }, [sparkles]);
  useEffect(() => { realSparklesRef.current = realSparkles; }, [realSparkles]);
  useEffect(() => { if (sparkles && realSparkles) void preloadBurstArt(false); }, [sparkles, realSparkles]);
  useEffect(() => {
    overlayUrlRef.current = overlayUrl ?? null;
    // Preload overlay image when URL changes
    if (overlayUrl) {
      loadImage(overlayUrl)
        .then((img) => { overlayImgRef.current = img; })
        .catch(() => { overlayImgRef.current = null; });
    } else {
      overlayImgRef.current = null;
    }
  }, [overlayUrl]);
  useEffect(() => { overlayTransformRef.current = overlayTransform; }, [overlayTransform]);
  useEffect(() => { overlayOpacityRef.current = overlayOpacity ?? 1; }, [overlayOpacity]);
  useEffect(() => { threeCanvasIdRef.current = threeCanvasId ?? null; }, [threeCanvasId]);
  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => { watermarkRef.current = watermark; }, [watermark]);
  useEffect(() => { effectsCanvasRef.current = effectsCanvas ?? null; }, [effectsCanvas]);
  useEffect(() => { burnSignatureRef.current = burnSignature ?? false; }, [burnSignature]);
  const frameGateRef = useRef(createFrameGate(maxFps));
  useEffect(() => { frameGateRef.current = createFrameGate(maxFps); }, [maxFps]);
  const softHoldRef = useRef(softHold);
  softHoldRef.current = softHold;
  const pictureClockRef = useRef(pictureClock);
  useEffect(() => {
    pictureClockRef.current = pictureClock;
    return pictureClock ? stopWatchingCameraFrames : undefined;
  }, [pictureClock]);
  /** What the last drawFrame drew: the tracker's frame time, or NaN for the live camera. */
  const drawnFrameMsRef = useRef(Number.NaN);
  /** What the last drawFrame used as the camera picture (tester counters, lib/frameBudget). */
  const drawnPictureRef = useRef<{ kind: BoothPictureKind; width: number; height: number; id: number }>(
    { kind: 'live', width: 0, height: 0, id: Number.NaN },
  );
  const lastPictureIdRef = useRef(Number.NaN);
  const frameLockRef = useRef(frameLock);
  const frameSourceRef = useRef(frameSource);
  frameSourceRef.current = frameSource;
  const backdropRef = useRef(backdrop);
  backdropRef.current = backdrop;
  /** Is the frame-locked picture a real picture? (lib/faceEngine/lockedPictureCheck.ts) */
  const lockCheckRef = useRef(createLockedPictureCheck());
  /** 8x8 sampler for that check (undefined = not built yet, null = no 2D context). */
  const lumaCtxRef = useRef<CanvasRenderingContext2D | null | undefined>(undefined);
  useEffect(() => {
    frameLockRef.current = frameLock;
    // Tell the engine somebody draws the tracked frame (MediaPipe only pays
    // for a full-res copy per detection while this is held).
    return frameLock ? retainFrameLock() : undefined;
  }, [frameLock]);
  useEffect(() => {
    letteringRef.current = lettering ?? null;
    // Canvas text does NOT trigger a webfont fetch — an unloaded family silently
    // falls back to the generic. Warm them once, best-effort: a failure (or an
    // environment with no FontFaceSet) just means the fallback face is used.
    if (!lettering || letteringFontsRef.current) return;
    letteringFontsRef.current = true;
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts?.load) return;
    for (const probe of LETTERING_FONT_PROBES) {
      try { void fonts.load(probe).catch(() => { /* fallback face is fine */ }); }
      catch { /* older engines throw on an unparsed shorthand */ }
    }
  }, [lettering]);
  useEffect(() => {
    overlaysRef.current = overlays ?? null;
    // Preload any not-yet-cached overlay images (cache persists across renders
    // so re-selecting a previously-used layer is instant).
    const cache = overlayImgCacheRef.current;
    for (const spec of overlays ?? []) {
      if (cache.has(spec.url)) continue;
      loadImage(spec.url)
        .then((img) => { cache.set(spec.url, img); })
        .catch(() => { /* skip drawing this layer until it loads/retries */ });
    }
  }, [overlays]);

  /** Mean luma (0-255) of an 8x8 copy of `src`, or null when it cannot be read. */
  const sampleLuma = (src: CanvasImageSource): number | null => {
    try {
      let x = lumaCtxRef.current;
      if (x === undefined) {
        const c = document.createElement('canvas');
        c.width = 8;
        c.height = 8;
        x = c.getContext('2d', { willReadFrequently: true });
        lumaCtxRef.current = x;
      }
      if (!x) return null;
      x.clearRect(0, 0, 8, 8);
      x.drawImage(src, 0, 0, 8, 8);
      return meanLuma(x.getImageData(0, 0, 8, 8).data);
    } catch {
      return null; // tainted / not drawable yet: no verdict
    }
  };

  /**
   * false = the frame-locked picture is black while the live camera is not:
   * draw the live camera. Samples at most every 400 ms (2 s while bypassed).
   */
  const lockedPictureUsable = (video: HTMLVideoElement, tracked: { source: CanvasImageSource; width: number; height: number } | null): boolean => {
    const c = lockCheckRef.current;
    lockedPictureNoteStream(c, video.srcObject);
    const now = performance.now();
    if (!lockedPictureDue(c, now)) return !c.bypassed;
    // Bypassed and the stall guard shows live anyway: nothing to re-test yet.
    if (tracked === null) return !c.bypassed;
    const verdict = lockedPictureSample(c, now, sampleLuma(tracked.source), sampleLuma(video), burnSignatureRef.current);
    if (verdict === 'bypass' && c.bypasses <= 3) {
      const info = getActiveFaceEngineInfo();
      reportIncident('frame_lock_black', {
        engine: info.active,
        bypasses: c.bypasses,
        tracked_w: tracked.width,
        tracked_h: tracked.height,
        video_w: video.videoWidth,
        video_h: video.videoHeight,
        video_time: Math.round(video.currentTime * 10) / 10,
      });
    }
    return !c.bypassed;
  };

  // Draw one frame onto `ctx` at given dimensions
  // `_canvas` is retained in signature for symmetry with capturePhoto
  const drawFrame = useCallback((
    ctx: CanvasRenderingContext2D,
    _canvas: HTMLCanvasElement,
    runner: ShaderRunner,
    w: number, h: number,
    withSignature: boolean,
    /**
     * Pass a gate to let step 2 reuse the runner's existing drawing buffer when
     * the video clock has not advanced (the live preview). Null ⇒ always shade,
     * which is what a one-shot capture needs.
     */
    shadeGate: ShadeGate | null = null,
    /** Capture layers (Touch up): called once the camera picture (steps 1-3)
     *  is drawn, before the Frame goes on top. */
    afterBase?: () => void,
    /** Draw ONLY steps 4-6 (Frame, sparkles, lettering, signature) onto a
     *  transparent canvas: its alpha is where the Frame covers the camera. */
    topOnly = false,
  ) => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;

    // Frame-lock: the analysed frame (full video frame, unmirrored, video pixel
    // size — drawn exactly like the element) when the engine has one.
    const world = frameSourceRef.current ? frameSourceRef.current() : null;
    let tracked = world !== null
      ? world
      : frameLockRef.current ? getTrackedFrame() : null;
    // A locked frame that came out black while the camera shows a picture
    // (Samsung, Dec 13 2026): draw the live camera instead.
    if (world === null && frameLockRef.current && !lockedPictureUsable(video, tracked)) tracked = null;
    // Scenes: the finished picture (guest + place) stands in for the camera's.
    const scene = world === null && !topOnly ? backdropRef.current : null;
    if (scene) {
      const src = tracked !== null ? tracked.source : video;
      const sw = tracked !== null ? tracked.width : video.videoWidth;
      const sh = tracked !== null ? tracked.height : video.videoHeight;
      const key = tracked !== null
        ? tracked.key
        : boothPictureClock.cameraSamples > 0 ? boothPictureClock.cameraSamples : video.currentTime;
      const picture = w === CAPTURE_W
        ? scene.capture(src, sw, sh, mirrorRef.current)
        : scene.frame(src, sw, sh, key, tracked !== null ? tracked.frameMs : Number.NaN, mirrorRef.current, threeCanvasIdRef.current !== null);
      if (picture) tracked = picture;
    }
    // For the picture clock: which frame this draw shows (NaN = the live camera).
    // A locked frame without a reported time is aged from its sample's time.
    drawnFrameMsRef.current = tracked === null ? Number.NaN : (Number.isFinite(tracked.frameMs) ? tracked.frameMs : tracked.key);
    const camera: CanvasImageSource = tracked !== null ? tracked.source : video;
    const vw = tracked !== null ? tracked.width : (video.videoWidth || w);
    const vh = tracked !== null ? tracked.height : (video.videoHeight || h);
    // Which picture this is (counted by the preview loop): the tracker's or the
    // AR engine's frame number, else the camera's own frame count (or clock).
    const dp = drawnPictureRef.current;
    dp.kind = world !== null ? 'world' : tracked !== null ? 'tracked' : 'live';
    dp.width = vw;
    dp.height = vh;
    dp.id = tracked !== null
      ? tracked.key
      : boothPictureClock.cameraSamples > 0 ? boothPictureClock.cameraSamples : video.currentTime;
    const eid = effectIdRef.current;
    const isMirror = mirrorRef.current;

    if (!topOnly) {
    const zoom = adjustRef?.current?.zoom ?? 1;
    const tone = adjustRef?.current?.tone ?? 0;
    const zoomIn = () => {
      ctx.translate(w / 2, h / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -h / 2);
    };
    // Step 1: Mirrored (or not) video
    if (zoom !== 1) { ctx.save(); zoomIn(); }
    ctx.save();
    if (isMirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    coverFit(ctx, camera, vw, vh, w, h);
    ctx.restore();

    // Step 2: Effect shader
    if (eid !== 'none' && runner.available) {
      // Draw unflipped video into runner, then mirror result onto composite.
      runner.resize(w, h);
      // The rAF loop runs at display rate while the camera yields ~30fps, so
      // half of these passes used to re-upload and re-shade a byte-identical
      // frame. `preserveDrawingBuffer: true` means the previous output is still
      // in the runner canvas, so the skip costs nothing and the composite below
      // is unchanged — only the shade is skipped, never the frame.
      // Frame identity for the reuse gate: the tracked frame's key when locked
      // (it changes only when the pose sample does), else the video clock.
      const vt = tracked !== null ? tracked.key : video.currentTime;
      let shaded: HTMLCanvasElement | null;
      if (shadeGate && canReuseShade(shadeGate, vt, eid, w, h)) {
        shaded = runner.canvas;
      } else {
        // Omitting the params argument uses the shader's shared frozen defaults
        // — identical values to the `defaultParams(eid)` object this allocated
        // on every single frame.
        shaded = runner.draw(tracked !== null ? (tracked.source as TexImageSource) : video, eid);
        if (shadeGate) {
          if (shaded) markShaded(shadeGate, vt, eid, w, h);
          else invalidateShadeGate(shadeGate);
        }
      }
      if (shaded) {
        ctx.save();
        if (isMirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
        ctx.globalCompositeOperation = 'source-over';
        coverFit(ctx, shaded, w, h, w, h);
        ctx.restore();
      }
    }

    if (zoom !== 1) ctx.restore();

    // Step 2b: Brightness. The picture blended with itself: a curve, not a
    // veil, so blacks and whites hold while the middle gets darker or lighter.
    // Before the Props: only the camera picture was too bright or too dark.
    if (tone !== 0) {
      ctx.save();
      ctx.globalCompositeOperation = tone < 0 ? 'multiply' : 'screen';
      ctx.globalAlpha = Math.abs(tone);
      ctx.drawImage(ctx.canvas, 0, 0);
      ctx.restore();
    }

    // Step 2c: Backlight. The camera held the bright sky; faces and shadows get
    // the light back. Not on a Scene, whose place was lit by its own picture.
    const lift = adjustRef?.current?.lift ?? 0;
    if (shadeGate !== null) {
      liftRef.current.ease(lift);
      if (!scene) liftRef.current.draw(ctx, w, h);
    } else if (!scene) drawLiftOnce(ctx, w, h, liftRef.current.now);

    // The camera carried on past the photo's edges, on its own canvas. From
    // the same picture as this draw, so the two never drift apart.
    if (shadeGate !== null && surroundRef?.current) {
      surroundPainterRef.current.draw(surroundRef.current, ctx.canvas, {
        camera, vw, vh, mirror: isMirror, zoom, tone, plain: !scene && (eid === 'none' || !runner.available),
      });
    }

    // Step 3: Three.js canvas
    const threeId = threeCanvasIdRef.current;
    if (threeId) {
      // Re-query only when the id changes or the cached node left the document
      // (R3F remount) — otherwise this was a selector parse + tree walk per frame.
      const cached = threeElRef.current;
      if (cached.id !== threeId || !cached.el || !cached.el.isConnected) {
        cached.id = threeId;
        cached.el = document.querySelector<HTMLCanvasElement>(`#${threeId} canvas`);
      }
      const threeEl = cached.el;
      if (threeEl && threeEl.width > 0) {
        if (zoom !== 1) { ctx.save(); zoomIn(); }
        try { ctx.drawImage(threeEl, 0, 0, w, h); } catch { /* tainted */ }
        if (zoom !== 1) ctx.restore();
      }
    }
    afterBase?.();
    }

    // Step 4: 2D overlay(s)
    const overlaySpecs = overlaysRef.current;
    if (overlaySpecs) {
      // Multi-layer path: draw each layer in array order (index 0 = bottom),
      // applying its animation preset. Mutually exclusive with the single
      // overlayUrl/overlayTransform path below.
      const nowMs = performance.now();
      const tSec = nowMs / 1000;
      const cache = overlayImgCacheRef.current;
      const seen = introSeenRef.current;
      const urlCount = new Map<string, number>();
      for (let i = 0; i < overlaySpecs.length; i++) {
        const spec = overlaySpecs[i];
        const img = cache.get(spec.url);
        if (!img) continue;
        // Entrance clock: from the first frame this layer actually drew (an
        // image still loading must not eat its own entrance).
        const n = urlCount.get(spec.url) ?? 0;
        urlCount.set(spec.url, n + 1);
        let sinceMs = Number.POSITIVE_INFINITY;
        if (spec.intro) {
          const key = `${n}:${spec.url}`;
          let at0 = seen.get(key);
          if (at0 === undefined) { at0 = nowMs; seen.set(key, at0); }
          sinceMs = nowMs - at0;
        }
        const m = layerMotion2D(
          { animation: spec.animation, intro: spec.intro, introDelayMs: spec.introDelayMs, phase: i * 1.3 },
          tSec, sinceMs,
        );
        const alpha = (spec.opacity ?? 1) * m.alpha;
        if (alpha <= 0) continue;
        const t = spec.transform;
        ctx.save();
        ctx.globalAlpha = alpha;
        const cx = w / 2 + ((t.x + m.dx) / 100) * w;
        const cy = h / 2 + ((t.y + m.dy) / 100) * h;
        ctx.translate(cx, cy);
        ctx.rotate((t.rotation * Math.PI) / 180);
        ctx.scale(t.scale, t.scale);
        if (m.rotDeg !== 0 || m.scale !== 1) {
          // Animated scale/rotation turn about the layer's pivot (default the
          // frame centre — exactly the old behaviour).
          const px = ((spec.pivot?.x ?? 0.5) - 0.5) * w;
          const py = ((spec.pivot?.y ?? 0.5) - 0.5) * h;
          ctx.translate(px, py);
          ctx.rotate((m.rotDeg * Math.PI) / 180);
          ctx.scale(m.scale, m.scale);
          ctx.translate(-px, -py);
        }
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    } else {
      const overlayImg = overlayImgRef.current;
      if (overlayImg) {
        const t = overlayTransformRef.current ?? { scale: 1, x: 0, y: 0, rotation: 0 };
        ctx.save();
        ctx.globalAlpha = overlayOpacityRef.current;
        const cx = w / 2 + (t.x / 100) * w;
        const cy = h / 2 + (t.y / 100) * h;
        ctx.translate(cx, cy);
        ctx.rotate((t.rotation * Math.PI) / 180);
        ctx.scale(t.scale, t.scale);
        ctx.drawImage(overlayImg, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    }

    // Step 5: Sparkles (independent additive layer — stacks with everything)
    if (sparklesRef.current) {
      if (realSparklesRef.current) drawGlitterFall(ctx, w, h, performance.now() / 1000);
      else drawSparkles(ctx, w, h, performance.now() / 1000);
    }

    // Step 5b: Face-trigger particles (TriggerEffects). Additive optional layer,
    // scaled from its own 9:16 buffer to w×h. Absent/empty -> skipped, so the
    // legacy/no-triggers path is byte-identical to before this step existed.
    const fx = effectsCanvasRef.current;
    if (fx && fx.width > 0) {
      try { ctx.drawImage(fx, 0, 0, w, h); } catch { /* tainted / not ready */ }
    }

    // Step 5c: Guest lettering (the guest's own name over the frame).
    // Deliberately NOT gated on `withSignature`: the preview must show the name
    // the guest is about to get, the recorded video is a capture of THIS canvas
    // (preview pass), and the photo re-renders with withSignature=true — the
    // name has to land in all three. Absent prop -> skipped entirely, so a
    // legacy/coded event's frame is byte-identical to before this step existed.
    const letteringSpec = letteringRef.current;
    if (letteringSpec) {
      drawGuestLettering(ctx, w, h, letteringSpec.spec, letteringSpec.name);
    }

    // Step 6: Signature (only for capture, not preview — keeps preview fast).
    // Entitlement-gated: paid tiers capture without the watermark. No event
    // context (platform demo booth) -> nothing to sign.
    const signatureConfig = eventConfigRef.current;
    if (withSignature && watermarkRef.current && signatureConfig) {
      drawSignature(ctx, w, h, signatureConfig);
    }
  }, [videoRef, adjustRef, surroundRef]);

  useEffect(() => {
    const runner = new ShaderRunner(PREVIEW_W, PREVIEW_H);
    runnerRef.current = runner;

    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = PREVIEW_W;
    canvas.height = PREVIEW_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let held: ReturnType<typeof holdPicture> | null = null;
    function tick(now: number) {
      rafRef.current = requestAnimationFrame(tick);
      if (!activeRef.current) return;
      // Budget: skip screen refreshes the camera has no new frame for.
      if (!frameGateShouldDraw(frameGateRef.current, now)) return;
      // No camera frame to draw (the camera is re-opening): drawFrame would
      // bail after the clear below, flashing the stage dark. Keep the last
      // picture on screen instead until frames return.
      const liveVideo = videoRef.current;
      if (!liveVideo || liveVideo.readyState < 2) {
        if (softHoldRef.current) {
          held ??= holdPicture(canvas!, now);
          drawHeld(ctx!, held, now);
        }
        return;
      }
      held = null;
      // An ENDED camera track still reports frames to the element, all black.
      const liveStream = liveVideo.srcObject;
      if (liveStream instanceof MediaStream && liveStream.getVideoTracks()[0]?.readyState === 'ended') return;
      // The composited 3D canvas (if it registered) renders NOW, so the
      // drawImage below reads this frame's props, not last frame's.
      runPreCompositeRender(now);
      boothFrameCounters.composite++;
      ctx!.clearRect(0, 0, canvas!.width, canvas!.height);
      drawFrame(
        ctx!, canvas!, runner, PREVIEW_W, PREVIEW_H,
        // Step 6 on ONLY while recording: this canvas IS the recorded stream.
        burnSignatureRef.current,
        shadeGateRef.current,
      );
      // Was that a new camera picture? (Tester counters: plain number writes.)
      const dp = drawnPictureRef.current;
      if (dp.id !== lastPictureIdRef.current) {
        lastPictureIdRef.current = dp.id;
        boothFrameCounters.picture++;
      }
      boothPicture.kind = dp.kind;
      boothPicture.width = dp.width;
      boothPicture.height = dp.height;
      // How old is the picture just drawn? (This canvas is also the recording.)
      if (pictureClockRef.current) {
        watchCameraFrames(videoRef.current);
        const t = performance.now();
        const frameMs = drawnFrameMsRef.current;
        const locked = Number.isFinite(frameMs);
        notePictureAge(
          boothPictureClock, t,
          locked ? lockedAgeMs(boothPictureClock, t, frameMs) : liveAgeMs(boothPictureClock),
          locked,
        );
      }
    }

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafRef.current);
      runner.dispose();
      runnerRef.current = null;
      // The capture runner is created lazily and kept for the session (see
      // capturePhoto) — this is the only place that owns its teardown.
      captureRunnerRef.current?.dispose();
      captureRunnerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // capturePhoto: renders at 1080×1920 to a fresh offscreen canvas.
  // `layers` (platform booths, for Touch up) also keeps the camera picture
  // under the Frame and the Frame's coverage; the returned photo is
  // byte-for-byte what it is without them.
  const capturePhoto = useCallback(async (opts?: { layers?: boolean }): Promise<string> => {
    const video = videoRef.current;
    if (!video) throw new Error('No video');
    // Ensure the chosen overlay/frame is loaded before compositing, so a quick
    // capture right after picking a frame never silently drops it.
    if (overlayUrlRef.current && !overlayImgRef.current) {
      try {
        overlayImgRef.current = await loadImage(overlayUrlRef.current);
      } catch {
        /* overlay failed to load — capture without it */
      }
    }
    // Multi-layer path: same guarantee, for every layer not yet cached.
    const overlaySpecs = overlaysRef.current;
    if (overlaySpecs) {
      const cache = overlayImgCacheRef.current;
      await Promise.all(overlaySpecs.map(async (spec) => {
        if (cache.has(spec.url)) return;
        try {
          cache.set(spec.url, await loadImage(spec.url));
        } catch {
          /* layer failed to load — capture without it */
        }
      }));
    }
    const offscreen = document.createElement('canvas');
    offscreen.width = CAPTURE_W;
    offscreen.height = CAPTURE_H;
    const ctx = offscreen.getContext('2d')!;
    // ONE full-res capture runner for the session. This used to construct and
    // dispose a ShaderRunner per shutter press, and the old dispose() never
    // released the WebGL context — so a guest taking a dozen shots quietly
    // stacked a dozen live contexts against mobile Safari's per-page cap and
    // the browser force-lost the preview's. resetClock keeps the observable
    // behaviour of a fresh runner: uTime starts at ~0 for every capture, so an
    // animated filter bakes the same phase into every shot exactly as before.
    let captureRunner = captureRunnerRef.current;
    if (!captureRunner) {
      captureRunner = new ShaderRunner(CAPTURE_W, CAPTURE_H);
      captureRunnerRef.current = captureRunner;
    }
    captureRunner.resetClock();
    lastLayersRef.current = null;
    let base: HTMLCanvasElement | null = null;
    const keepBase = opts?.layers === true
      ? () => {
          try {
            base = document.createElement('canvas');
            base.width = CAPTURE_W;
            base.height = CAPTURE_H;
            base.getContext('2d')!.drawImage(offscreen, 0, 0);
          } catch { base = null; }
        }
      : undefined;
    // No shade gate: a capture must always shade the frame in front of it.
    drawFrame(ctx, offscreen, captureRunner, CAPTURE_W, CAPTURE_H, true, null, keepBase);
    if (base) {
      try {
        const top = document.createElement('canvas');
        top.width = CAPTURE_W;
        top.height = CAPTURE_H;
        drawFrame(top.getContext('2d')!, top, captureRunner, CAPTURE_W, CAPTURE_H, true, null, undefined, true);
        lastLayersRef.current = { base, top };
      } catch { lastLayersRef.current = null; }
    }
    return offscreen.toDataURL('image/jpeg', 0.9);
  }, [drawFrame, videoRef]);

  /** The layers of the last capturePhoto({layers: true}), handed over once. */
  const takeCaptureLayers = useCallback((): CaptureLayers | null => {
    const l = lastLayersRef.current;
    lastLayersRef.current = null;
    return l;
  }, []);

  useImperativeHandle(ref, () => ({
    get canvas() { return canvasRef.current; },
    get runner() { return runnerRef.current; },
    capturePhoto,
    takeCaptureLayers,
  }), [capturePhoto, takeCaptureLayers]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
      style={{ display: 'block' }}
    />
  );
});

export default StageCanvas;
