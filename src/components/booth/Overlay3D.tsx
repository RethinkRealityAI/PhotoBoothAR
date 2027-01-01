/**
 * R3F canvas overlay for 3D attachment experiences.
 * Uses FaceRig to parent a GLB model OR a built-in procedural head piece at the
 * selected head anchor. `mirror` must match the video feed (true for selfie).
 */
import { lazy, Suspense, useRef, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { Canvas, advance, useFrame, useThree } from '@react-three/fiber';
import type { Group } from 'three';
import { FaceRig, Model } from '../ar/FaceRig';
import { HandOccluder, HandPlacement, HandRig } from '../ar/HandRig';
import { HeadPiece, isHeadPiece } from '../ar/HeadPieces';
import BeamFX, { FxEmitterPoint, pieceEmitterOf } from '../ar/BeamFX';
import { RIG_CAMERA } from '../../lib/faceRig';
import { extraFaceSlotCount, subscribeFaceEngine } from '../../lib/faceEngine';
import { boothFrameCounters, createFrameGate, frameGateShouldDraw, setPreCompositeRender } from '../../lib/frameBudget';
import { AnchorConfig, AssetCustomization, LayerAnimation } from '../../types';
import { animate3D, animatePulse3D, PULSE_3D_MS } from '../../lib/studio/animation';
import type { AnimatePreset } from '../../lib/studio/triggers';
import { revealScaleAt } from '../../lib/studio/reveal';
import SceneLighting from '../ar/SceneLighting';
import type { LightingPresetId } from '../../lib/studio/lighting';
import type { AssetTemplate } from '../../lib/studio/assetTemplate';
import type { FacePaintSpec } from '../../lib/facePaint/spec';

// Lazy: only a scene that actually paints the face pays for the painter, and no
// frozen legacy bundle can reach it (legacy configs carry no layers).
const FacePaintLayer = lazy(() => import('../ar/FacePaintLayer'));

/** One piece of a multi-object 3D scene (studio `config.layers`). */
export interface Overlay3DPiece {
  assetUrl?: string | null;
  proceduralId?: string | null;
  anchor: AnchorConfig;
  animation?: LayerAnimation;
  /** Per-piece head-occlusion opt-in; only the FIRST piece with occlude===true
   *  actually renders the occluder (never duplicated across pieces). */
  occlude?: boolean;
  /** Material finish (lib/studio/finish.ts). Absent = the model's own material,
   *  untouched — every legacy and pre-Wave-6 scene renders identically. */
  finish?: string | null;
  tint?: string | null;
  tintStrength?: number | null;
  /**
   * Per-asset personalisation — recoloured template regions + the engraved
   * label, with `label.text` ALREADY RESOLVED to this guest's name
   * (draftMapping.layerToPiece / objectToPiece, the one mapper every surface
   * uses). Absent = nothing customized, which is every legacy scene.
   */
  customization?: AssetCustomization | null;
  /** The asset's configurator descriptor, already validated by the shared
   *  mapper (lib/studio/draftMapping). */
  template?: AssetTemplate | null;
  /**
   * Transient one-shot pulse from an `animate` trigger — `at` is the fire
   * performance.now(). Composes multiplicatively with `animation` and decays
   * to identity within PULSE_3D_MS, so absent/expired = today's render.
   */
  pulse?: { preset: AnimatePreset; at: number } | null;
  /** Hand anchor id (lib/handPose HAND_ANCHORS), already validated by the
   *  shared mapper. Present ⇒ this piece rides a HandRig, not a FaceRig. */
  handAnchor?: string;
  /** Which hand a hand-MODELLED asset should fit; absent = follow the tracker
   *  (lib/studio/handedness). */
  handFit?: 'left' | 'right';
  /** fx emitter-registry key (the layer/object id) — a beam whose spec names
   *  it erupts from this piece's authored emitter point. */
  fxKey?: string;
  /** Living Face Paint look (shared mapper, already validated). Present ⇒
   *  rendered on the tracked face mesh instead of at an anchor. */
  facePaint?: FacePaintSpec;
  /** Anchor calibration version (shared mapper, already validated): 2 or
   *  absent (= v1, every saved scene and legacy event). */
  anchorVersion?: 2;
}

interface Props {
  assetUrl?: string | null;
  proceduralId?: string | null;
  anchor: AnchorConfig;
  videoId?: string;
  mirror?: boolean;
  /** Hide props behind the real head via a depth-only occluder. */
  occlude?: boolean;
  /** Head-size calibration (event studio setting). */
  headScale?: number;
  /** Fires when face tracking acquires/loses the face (drives the booth hint).
   *  Only wired when the scene actually has head-anchored pieces. */
  onFaceVisible?: (visible: boolean) => void;
  /** Fires when hand tracking acquires/loses the hand — the hand-only-scene
   *  analogue of onFaceVisible (a wand scene should coach "show your hand",
   *  not "center your face"). Wired to the first hand piece's rig. */
  onHandVisible?: (visible: boolean) => void;
  /**
   * Multi-object 3D scene (studio `config.layers`). When provided (non-null),
   * renders one FaceRig per piece instead of the single assetUrl/proceduralId/
   * anchor above — the two are mutually exclusive. Undefined/null -> exactly
   * today's single-piece path.
   */
  pieces?: Overlay3DPiece[] | null;
  /**
   * Booth's transient "reveal" flag: true for a short window right after the
   * guest applies a NEW db-sourced experience selection. On the RISING EDGE
   * (false->true, or already true on first mount of this piece), every piece
   * plays a one-shot 0.6->1 scale-in spring that composes multiplicatively
   * with its own animate3D preset and settles to EXACTLY 1 — capture parity
   * is unaffected once it settles. Default false -> byte-identical to today
   * for every call site that doesn't pass it.
   */
  reveal?: boolean;
  /**
   * Device-pixel-ratio clamp for the R3F drawing buffer (@react-three/fiber
   * v9.6.1: `Dpr = number | [min, max]`).
   *
   * WAVE 4 CLAMPED THIS TO [1, 1.5] AND WAVE 6 PUT IT BACK. The clamp was
   * justified by "it is downsampled into the 720x1280 preview anyway", which is
   * only true of the PREVIEW. `StageCanvas.capturePhoto` composites the same
   * canvas into a 1080x1920 still (StageCanvas.tsx:116-117) with
   * `ctx.drawImage(threeEl, 0, 0, w, h)` (:528) — an UPSCALE. On a 390 CSS-px
   * phone, dpr 1.5 gives a 585px-wide buffer stretched 1.85x into the keepsake,
   * so the clamp bought preview frame-rate by softening the saved photo: the
   * one artefact the guest keeps, and the entire point of the AR layer.
   *
   * [1, 2] is @react-three/fiber's own default, and matches what the three
   * studio canvases already use (Studio3DView.tsx:160/217, DirectorCards.tsx,
   * Text3DBuilder.tsx:268). Honest note: at this value the prop buys no
   * performance anywhere — it exists as a tuning point, and as the hook a
   * future capture-time resolution boost would turn.
   */
  dpr?: number | [number, number];
  /**
   * Which shared lighting rig to use (lib/studio/lighting.ts).
   *
   * DEFAULTS TO 'legacy' — the exact ambient 1.2 / directional 1.8 / warm point
   * 0.8 rig this file hard-coded before Wave 6, with no environment map. Every
   * call site that does not pass this prop (the landing showcase, the demo
   * booth) therefore renders byte-identically to before, and a frozen coded
   * event's saved photos cannot change by accident. Booth passes the event's
   * chosen preset only for `source === 'db'` platform events.
   */
  lightingPreset?: LightingPresetId;
  /**
   * Fires with a piece's asset url the moment that GLB is downloaded, parsed
   * AND cloned into the scene graph — the exact "this is now on screen" signal
   * (see FaceRig's `Model.onReady`). The booth clears that url's pending state
   * on it, so the reveal animation celebrates real geometry.
   */
  onAssetReady?: (url: string) => void;
  /**
   * Fires with a piece's asset url + FaceRig's classified, human-readable
   * message (`describeGlbError`) when that GLB cannot load at all — the booth
   * surfaces it as a hint and clears the orb's pending ring, instead of the
   * selection silently rendering nothing forever. Omitting it is byte-identical
   * to before (Model.onError is optional).
   */
  onAssetError?: (url: string, message: string) => void;
  /**
   * Mount the power-FX layer (BeamFX — beams/blasts fired via fxBus). Off by
   * default: the landing showcase, demo booth and every legacy surface must
   * not pay for shader programs they can never fire. The booth turns it on
   * only when the scene's triggers carry a beam action.
   */
  powerFx?: boolean;
  /** False while the guest has gestures switched off: a reacting paint shows both its coats. */
  paintReacts?: boolean;
  /**
   * A StageCanvas copies this canvas into its composite (threeCanvasId points
   * here). The wrapper then renders at opacity 0 — still rendering, never
   * display:none, since the composite reads its pixels — so the 3D is not
   * drawn TWICE on screen. It used to be: once in the composite, once live on
   * top, at a different resolution and ABOVE the 2D frame, while the photo
   * puts the frame above the 3D — the preview did not match the capture.
   * Same idiom as TriggerEffects' source canvas. Absent ⇒ visible, as before.
   */
  composited?: boolean;
  /**
   * MULTI-FACE: also render the HEAD pieces on every extra face 8th Wall tracks
   * (faceEngine extraFaceSlotCount — 0 on legacy, in MediaPipe mode and after a
   * fallback, so this is a no-op there), and paint those faces too. Hand pieces,
   * power-FX emitters and the asset callbacks stay on the primary face only.
   * Off by default: only the platform booth opts in.
   */
  multiFace?: boolean;
  /**
   * DOM id of the wrapper a StageCanvas finds this canvas by (`threeCanvasId`).
   * Only a SECOND composited stage on the same page needs its own (the contacts
   * builder's live tab sits over the studio stage, which may itself be in
   * Preview). Absent ⇒ 'booth-3d-layer', as always.
   */
  layerId?: string;
  /**
   * COMPOSITED canvases only: render at most this many frames a second, driven
   * by the StageCanvas right before each composite (lib/frameBudget.ts), so the
   * 3D is never drawn more often than the picture it sits in. Absent/0 ⇒ R3F's
   * own every-refresh loop, as before.
   */
  maxFps?: number;
  /**
   * On a prop switch, draw nothing until the NEW model is loaded instead of the
   * previous one at the new prop's anchor (FaceRig Model.hideStale). Head
   * pieces only. Off by default; the booth turns it on for platform events, so
   * legacy events and every other surface are unchanged.
   */
  hideStaleModels?: boolean;
}

/** Composited + capped: this canvas renders only when the composite asks for
 *  it (same animation frame, just before the read). If no composite has asked
 *  for a full second (stage not mounted or paused) it keeps itself alive at the
 *  cap. A shorter wait double-rendered on a slow device whose composite itself
 *  ran under 4 fps. */
export function CompositeDriver({ fps }: { fps: number }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const t0 = performance.now();
    const gate = createFrameGate(fps);
    let lastDriven = Number.NEGATIVE_INFINITY;
    let raf = 0;
    // Seconds since this driver started: frameloop="never" takes the clock
    // from the timestamp, so a raw performance.now() would hand every
    // useFrame a first delta of several minutes.
    const render = (now: number) => {
      advance((now - t0) / 1000 + 0.001, true, get());
      boothFrameCounters.render3d++;
    };
    const release = setPreCompositeRender((now) => {
      lastDriven = now;
      render(now);
    });
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - lastDriven < 1000) return;
      if (frameGateShouldDraw(gate, now)) render(now);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      release();
    };
  }, [fps, get]);
  return null;
}

/** Uncapped composited canvas: count R3F's own frames for the tester readout. */
function RenderCounter() {
  useFrame(() => { boothFrameCounters.render3d++; });
  return null;
}

const noFaceSlots = () => 0;
const noSubscribe = () => () => {};

/** The model or procedural piece of an EXTRA face's rig: no ready/error callbacks
 *  (the primary's copy reports the asset) and no fx emitter (its key is unique). */
function ExtraPieceContent({ p, hideStale = false }: { p: Pick<Overlay3DPiece, 'proceduralId' | 'assetUrl' | 'finish' | 'tint' | 'tintStrength' | 'template' | 'customization'>; hideStale?: boolean }) {
  if (isHeadPiece(p.proceduralId)) return <HeadPiece id={p.proceduralId as string} />;
  if (!p.assetUrl) return null;
  return (
    <Model
      url={p.assetUrl}
      finish={p.finish}
      tint={p.tint}
      tintStrength={p.tintStrength}
      template={p.template}
      customization={p.customization}
      hideStale={hideStale}
    />
  );
}

/**
 * Wraps a piece's content in its own group and applies its animation preset
 * every frame — the offset composes on top of the parent FaceRig/AssetGizmo
 * group's static anchor transform, so it animates the asset around its own
 * pivot, never the tracked head group itself.
 *
 * When `reveal` is true, ALSO plays a one-shot 0.6->1 scale-in spring on top
 * (multiplicative with the animation preset's own scaleMul). The spring is
 * edge-triggered: it starts once, on the first frame `reveal` is true, and
 * then runs to completion from its own captured start time regardless of
 * whether the `reveal` prop later flips back to false — it self-terminates
 * at scale 1 (see revealScaleAt), it never needs to be told to stop. `reveal`
 * undefined/false forever -> revealStartRef never set -> revealMul is always
 * exactly 1 -> byte-identical to the pre-reveal behavior.
 */
function AnimatedPiece({ animation, reveal, pulse, children }: { animation?: LayerAnimation; reveal?: boolean; pulse?: { preset: AnimatePreset; at: number } | null; children: ReactNode }) {
  const ref = useRef<Group>(null);
  const revealStartRef = useRef<number | null>(null);
  const wasRevealRef = useRef(false);

  useEffect(() => {
    if (reveal && !wasRevealRef.current) revealStartRef.current = performance.now();
    wasRevealRef.current = !!reveal;
  }, [reveal]);

  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const now = performance.now();
    const a = animate3D(animation ?? 'none', now / 1000);
    const start = revealStartRef.current;
    const revealMul = start === null ? 1 : revealScaleAt(now - start);
    // One-shot `animate` trigger pulse — identity when absent or expired, so
    // this line costs nothing on every scene without triggers.
    const p = pulse != null && now - pulse.at < PULSE_3D_MS ? animatePulse3D(pulse.preset, now - pulse.at) : null;
    const s = a.scaleMul * revealMul * (p !== null ? p.scaleMul : 1);
    g.position.set(
      a.position[0] + (p !== null ? p.position[0] : 0),
      a.position[1] + (p !== null ? p.position[1] : 0),
      a.position[2] + (p !== null ? p.position[2] : 0),
    );
    g.rotation.y = a.rotationY + (p !== null ? p.rotationY : 0);
    g.scale.set(s, s, s);
  });
  return <group ref={ref}>{children}</group>;
}

export default function Overlay3D({ assetUrl, proceduralId, anchor, videoId = 'booth-video', mirror = true, occlude = false, headScale = 1, onFaceVisible, onHandVisible, pieces, reveal = false, dpr = [1, 2], lightingPreset = 'legacy', onAssetReady, onAssetError, powerFx = false, paintReacts = true, composited = false, multiFace = false, layerId = 'booth-3d-layer', maxFps = 0, hideStaleModels = false }: Props) {
  // Extra faces 8th Wall can track right now (0 unless opted in AND a multi-face
  // 8th Wall engine is the active pose engine on a platform session).
  const extraSlots = useSyncExternalStore(
    multiFace ? subscribeFaceEngine : noSubscribe,
    multiFace ? extraFaceSlotCount : noFaceSlots,
    multiFace ? extraFaceSlotCount : noFaceSlots,
  );
  const slots = Array.from({ length: extraSlots }, (_, k) => k + 1);
  // Hand-anchored gear renders in a HandRig; everything else keeps the FaceRig
  // path byte-identically (index split preserves keys within each family).
  const headPieces = pieces ? pieces.filter((p) => p.handAnchor === undefined) : null;
  const handPieces = pieces ? pieces.filter((p) => p.handAnchor !== undefined) : null;
  // First piece whose occlude===true wins the (single, non-duplicated) occluder.
  // A scene row that says `occlusion: true` at the scene level while none of its
  // layers carry the flag (hand-written, AI-authored or pre-flag rows) still
  // occludes: the first non-face-paint head piece hosts the shell. With no
  // pieces the single-piece FaceRig below honours `occlude` itself, exactly as
  // before. (Booth passes `occlude` for platform events only.)
  const firstOptIn = headPieces ? headPieces.findIndex((p) => p.occlude === true && p.facePaint === undefined) : -1;
  const occluderIdx = firstOptIn !== -1
    ? firstOptIn
    : (occlude && headPieces ? headPieces.findIndex((p) => p.facePaint === undefined) : -1);
  const capped = composited && maxFps > 0;
  // Tester A/B (`?aa=0`, platform composited booths only): 3D without
  // multisample anti-aliasing, the usual first cut for a phone GPU that cannot
  // hold its frame rate. Read at mount (a WebGL context cannot change it later).
  const antialias = !(composited && typeof window !== 'undefined' && /[?&]aa=0(&|$)/.test(window.location.search));
  return (
    <div id={layerId} className="absolute inset-0 pointer-events-none z-20" style={composited ? { opacity: 0 } : undefined}>
      <Canvas
        camera={{ position: RIG_CAMERA.position, fov: RIG_CAMERA.fov, near: RIG_CAMERA.near, far: RIG_CAMERA.far }}
        dpr={dpr}
        // Layout size, not on-screen size: the booth is drawn scaled while it undoes a page zoom.
        resize={composited ? { offsetSize: true } : undefined}
        gl={{ alpha: true, preserveDrawingBuffer: true, antialias }}
        style={{ width: '100%', height: '100%', background: 'transparent' }}
        frameloop={capped ? 'never' : 'always'}
      >
        {capped && <CompositeDriver fps={maxFps} />}
        {composited && !capped && <RenderCounter />}
        {/* Lights: the shared definition, never values typed here. No contact
            shadow — this canvas is composited over the guest's camera feed,
            where a shadow catcher has no floor and would smear a grey ellipse
            across their face. */}
        <SceneLighting preset={lightingPreset} />

        {powerFx && <BeamFX mirror={mirror} videoId={videoId} />}

        {/* Hand-anchored gear: one HandRig per piece + ONE depth-only hand
            occluder so real fingers wrap in front of a held grip. */}
        {handPieces && handPieces.length > 0 && (
          <>
            <HandOccluder videoId={videoId} mirror={mirror} />
            {handPieces.map((p, i) => {
              const emitter = p.fxKey !== undefined ? pieceEmitterOf(p) : null;
              return (
              <HandRig key={`hand-${i}`} anchor={p.handAnchor as string} videoId={videoId} mirror={mirror} fit={p.handFit ?? 'auto'} anchorVersion={p.anchorVersion} onVisibilityChange={i === 0 ? onHandVisible : undefined}>
                <AnimatedPiece animation={p.animation} reveal={reveal} pulse={p.pulse}>
                  {/* HandPlacement, not a plain transform group: when this piece
                      is mirrored onto the other hand its offset and rotation
                      must reflect with the mesh, or it lands beside the hand. */}
                  <HandPlacement template={p.template} config={p.anchor}>
                    {isHeadPiece(p.proceduralId) ? (
                      <HeadPiece id={p.proceduralId as string} />
                    ) : p.assetUrl ? (
                      <Model
                        url={p.assetUrl}
                        finish={p.finish}
                        tint={p.tint}
                        tintStrength={p.tintStrength}
                        template={p.template}
                        customization={p.customization}
                        onReady={onAssetReady ? () => onAssetReady(p.assetUrl as string) : undefined}
                        onError={onAssetError ? (m) => onAssetError(p.assetUrl as string, m) : undefined}
                      />
                    ) : null}
                    {emitter !== null && <FxEmitterPoint fxKey={p.fxKey as string} emitter={emitter} modelledHand={p.template?.modelledHand} />}
                  </HandPlacement>
                </AnimatedPiece>
              </HandRig>
              );
            })}
          </>
        )}

        {headPieces ? (
          headPieces.map((p, i) => {
            if (p.facePaint !== undefined) {
              return (
                <Suspense key={i} fallback={null}>
                  <FacePaintLayer spec={p.facePaint} videoId={videoId} mirror={mirror} reacts={paintReacts} extraFaces={extraSlots} onVisibilityChange={i === 0 ? onFaceVisible : undefined} />
                </Suspense>
              );
            }
            const emitter = p.fxKey !== undefined ? pieceEmitterOf(p) : null;
            return (
            <FaceRig
              key={i}
              videoId={videoId}
              anchor={p.anchor.anchor}
              config={p.anchor}
              mirror={mirror}
              occlude={i === occluderIdx}
              headScale={headScale}
              anchorVersion={p.anchorVersion}
              onVisibilityChange={i === 0 ? onFaceVisible : undefined}
            >
              <AnimatedPiece animation={p.animation} reveal={reveal} pulse={p.pulse}>
                {isHeadPiece(p.proceduralId) ? (
                  <HeadPiece id={p.proceduralId as string} />
                ) : p.assetUrl ? (
                  <Model
                    url={p.assetUrl}
                    finish={p.finish}
                    tint={p.tint}
                    tintStrength={p.tintStrength}
                    template={p.template}
                    customization={p.customization}
                    onReady={onAssetReady ? () => onAssetReady(p.assetUrl as string) : undefined}
                    onError={onAssetError ? (m) => onAssetError(p.assetUrl as string, m) : undefined}
                    hideStale={hideStaleModels}
                  />
                ) : null}
                {emitter !== null && <FxEmitterPoint fxKey={p.fxKey as string} emitter={emitter} />}
              </AnimatedPiece>
            </FaceRig>
            );
          })
        ) : (
          <FaceRig videoId={videoId} anchor={anchor.anchor} config={anchor} mirror={mirror} occlude={occlude} headScale={headScale} onVisibilityChange={onFaceVisible}>
            {/* No `animation` prop on the single-piece path (that field only
                exists on studio `config.layers` pieces above) — this wrapper
                exists solely to carry the reveal scale-in; with reveal=false
                (or undefined) it is the identity transform, so this is
                byte-identical to rendering the children unwrapped. */}
            <AnimatedPiece reveal={reveal}>
              {isHeadPiece(proceduralId) ? (
                <HeadPiece id={proceduralId as string} />
              ) : assetUrl ? (
                <Model
                  url={assetUrl}
                  onReady={onAssetReady ? () => onAssetReady(assetUrl) : undefined}
                  onError={onAssetError ? (m) => onAssetError(assetUrl, m) : undefined}
                  hideStale={hideStaleModels}
                />
              ) : null}
            </AnimatedPiece>
          </FaceRig>
        )}

        {/* MULTI-FACE: the same head pieces again on each extra tracked face,
            AFTER the primary rigs so the primary's poll (which hands the extras
            over) runs first in the frame. Each extra rig carries the static
            occluder when the primary scene occludes. */}
        {slots.map((slot) =>
          headPieces ? (
            headPieces.map((p, i) =>
              p.facePaint !== undefined ? null : (
                <FaceRig
                  key={`x${slot}-${i}`}
                  faceSlot={slot}
                  videoId={videoId}
                  anchor={p.anchor.anchor}
                  config={p.anchor}
                  mirror={mirror}
                  occlude={i === occluderIdx}
                  headScale={headScale}
                  anchorVersion={p.anchorVersion}
                >
                  <AnimatedPiece animation={p.animation} reveal={reveal} pulse={p.pulse}>
                    <ExtraPieceContent p={p} hideStale={hideStaleModels} />
                  </AnimatedPiece>
                </FaceRig>
              ),
            )
          ) : (
            <FaceRig key={`x${slot}`} faceSlot={slot} videoId={videoId} anchor={anchor.anchor} config={anchor} mirror={mirror} occlude={occlude} headScale={headScale}>
              <AnimatedPiece reveal={reveal}>
                <ExtraPieceContent p={{ proceduralId, assetUrl }} hideStale={hideStaleModels} />
              </AnimatedPiece>
            </FaceRig>
          ),
        )}
      </Canvas>
    </div>
  );
}
