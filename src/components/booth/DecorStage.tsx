/**
 * Decorate mode: place 3D pieces in the room, then spray, brush, stamp or
 * erase them. Ported from MEDIALIFE's Spray Enhanced into the booth.
 *
 * It runs on the booth's AR page (`?ar=decor:<pieceId>`), like WorldStage:
 * 8th Wall's floor tracking gives the camera pose for the very picture the
 * booth draws, this stage renders into its own transparent R3F canvas, and
 * StageCanvas composites that canvas, so the booth's shutter, timer, clips
 * and review need nothing new. Without the engine (it failed, or a computer)
 * the phone's motion sensors place the pieces from where the guest stands.
 *
 * Painting is projective and on the GPU (lib/decor/painter.ts). The pieces and
 * stamps come from lib/decor/library.ts.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AnimatePresence, motion } from 'motion/react';
import { Brush, Eraser, Hand, Move, RotateCcw, SprayCan, Stamp, Trash2, Undo2, Sparkles } from 'lucide-react';
import * as THREE from 'three';
import SceneLighting from '../ar/SceneLighting';
import { CompositeDriver } from './Overlay3D';
import {
  askMotionAccess, buildFrameStand, makeReticleTexture, makeShadowTexture, useEngineState, useMotionSensors, SETTLE_SAMPLES,
} from './WorldStage';
import { OrientationHistory, stageVerticalFov } from '../../lib/world/orientation';
import {
  CAMERA_HEIGHT_M, createGesture, gestureDown, gestureMove, gestureUp, placementSpot, yawToFace, type GestureState,
} from '../../lib/world/placement';
import type { WorldSession } from '../../lib/world/xr8World';
import { loadModel } from '../../lib/glbCache';
import { haptic } from '../../lib/haptics';
import type { DecorPiece, DecorStamp } from '../../lib/decor/library';
import {
  createPainter, preparePaintParts, type Painter, type Paintable, type PaintFinish, type PaintMode,
} from '../../lib/decor/painter';

/* ------------------------------------------------------------------ */
/* Tunables                                                             */
/* ------------------------------------------------------------------ */

const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const num = (k: string, d: number, lo: number, hi: number) => {
  const v = Number(qs.get(k));
  return Number.isFinite(v) && qs.has(k) && v >= lo && v <= hi ? v : d;
};
const LONG_SIDE_FOV = num('wfov', 66, 40, 100);
const CAM_H = num('camh', CAMERA_HEIGHT_M, 0.8, 2.2);
const AIM_NDC = new THREE.Vector2(0, -0.3);
/** Most pieces in the room at once (each holds a 1024² paint layer). */
export const MAX_DECOR_PIECES = 6;
/** Spray: one stamp per this many ms while held. */
const SPRAY_EVERY_MS = 33;
/** Brush / eraser: a stamp every this many px of finger travel. */
const BRUSH_STEP_PX = 4;
/** Paint footprint radius (m) at the surface, per tip. */
const TIPS = [
  { id: 'fine', label: 'Fine', spray: 0.025, brush: 0.006, stamp: 0.09 },
  { id: 'medium', label: 'Medium', spray: 0.05, brush: 0.012, stamp: 0.16 },
  { id: 'wide', label: 'Wide', spray: 0.1, brush: 0.025, stamp: 0.28 },
] as const;
/** Distance used when a stroke starts off every piece (the cone may still catch one). */
const MISS_DIST_M = 1.2;

export type DecorTool = 'spray' | 'brush' | 'stamp' | 'erase' | 'move';

const TOOLS: { id: DecorTool; label: string; Icon: typeof Brush }[] = [
  { id: 'spray', label: 'Spray', Icon: SprayCan },
  { id: 'brush', label: 'Brush', Icon: Brush },
  { id: 'stamp', label: 'Stamp', Icon: Stamp },
  { id: 'erase', label: 'Erase', Icon: Eraser },
  { id: 'move', label: 'Move', Icon: Move },
];

const FINISHES: { id: PaintFinish; label: string }[] = [
  { id: 'gloss', label: 'Gloss' },
  { id: 'matte', label: 'Matte' },
  { id: 'metal', label: 'Metallic' },
  { id: 'glow', label: 'Glow' },
];

type Phase = 'intro' | 'placing' | 'decorating';

interface Placed {
  key: number;
  piece: DecorPiece;
  /** Floor spot + yaw + scale live on this group. */
  group: THREE.Group;
  /** null = a standing AR Frame: placed, moved and sized like a piece, never painted. */
  P: Paintable | null;
  /** Model height in its own units (to size it to piece.h). */
  baseH: number;
  gesture: GestureState;
  spot: THREE.Vector3;
  spotYaw: number;
  shadow: THREE.Mesh;
}

interface PaintOp {
  kind: 'stroke-start' | 'spray' | 'brush' | 'stamp' | 'undo' | 'clear' | 'select';
  ndc?: THREE.Vector2;
}

interface DecorStore {
  phase: Phase;
  history: OrientationHistory;
  samples: number;
  sensors: boolean | null;
  aim: THREE.Vector3 | null;
  camPos: THREE.Vector3;
  onAimChange: ((hasAim: boolean) => void) | null;
  placed: Placed[];
  /** The piece following the reticle (placing), or null. */
  inHand: Placed | null;
  selected: Placed | null;
  tool: DecorTool;
  color: THREE.Color;
  tip: number;
  stampTex: { tex: THREE.Texture; aspect: number } | null;
  ops: PaintOp[];
  /** Finger held down while spraying (NDC), else null. */
  sprayAt: THREE.Vector2 | null;
  lastSprayMs: number;
  /** Strokes on the undo stack (DOM shows Undo when > 0). */
  strokes: number;
  onStrokes: ((n: number) => void) | null;
  onStampMiss: (() => void) | null;
  painter: Painter | null;
  hiss: Hiss | null;
  /** The scene puts a new piece in hand mid-decorating: the DOM follows. */
  onPhase?: (p: Phase) => void;
  /** A new piece was asked for with the room full. */
  onFull?: () => void;
  /** Move tool: a tap picked this placed item. */
  onSelect?: (pl: Placed) => void;
  /** Frees a placed item (set by the scene). */
  drop?: (pl: Placed) => void;
}

/* ------------------------------------------------------------------ */
/* Spray hiss (made here, no files)                                     */
/* ------------------------------------------------------------------ */

interface Hiss { set(on: boolean): void; close(): void }

function makeHiss(): Hiss | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const n = ctx.sampleRate * 2;
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(hp).connect(g).connect(ctx.destination);
    src.start();
    return {
      set(on) {
        void ctx.resume().catch(() => {});
        g.gain.setTargetAtTime(on ? 0.06 : 0, ctx.currentTime, on ? 0.02 : 0.06);
      },
      close() { void ctx.close().catch(() => {}); },
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* The 3D half                                                          */
/* ------------------------------------------------------------------ */

let nextKey = 1;

function DecorScene({
  store, request, accent, videoRef, engine, onPieceReady, onPieceError,
}: {
  store: DecorStore;
  /** The piece to put in hand; `n` changes for every new request. */
  request: { piece: DecorPiece; n: number };
  accent: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  engine: WorldSession | null;
  onPieceReady: () => void;
  onPieceError: () => void;
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const painter = useMemo(() => createPainter(gl), [gl]);
  useEffect(() => {
    store.painter = painter;
    return () => {
      for (const pl of [...store.placed, store.inHand]) if (pl && !pl.P) pl.group.traverse((o) => { o.userData.dispose?.(); });
      store.painter = null; painter.disposeAll(); store.placed = []; store.inHand = null; store.selected = null; };
  }, [painter, store]);
  const shadowTex = useMemo(makeShadowTexture, []);
  const reticleTex = useMemo(() => makeReticleTexture(accent), [accent]);
  useEffect(() => () => { shadowTex.dispose(); reticleTex.dispose(); }, [shadowTex, reticleTex]);
  const reticle = useRef<THREE.Mesh>(null);
  const hadAim = useRef(false);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const upTmp = useMemo(() => new THREE.Vector3(), []);
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const lastBrush = useRef<THREE.Vector2 | null>(null);

  // A new piece goes in hand: load it, make it paintable, follow the reticle.
  useEffect(() => {
    let alive = true;
    const piece = request.piece;
    // A standing Frame is its own board (no paint); a piece is a shared, cloned model.
    const load: Promise<THREE.Object3D> = piece.frame
      ? buildFrameStand(piece.url, gl.capabilities.getMaxAnisotropy())
      : loadModel(piece.url).then((master) => master.clone(true));
    load
      .then((model) => {
        if (!alive) { model.userData.dispose?.(); return; }
        if (store.placed.length >= MAX_DECOR_PIECES) { model.userData.dispose?.(); store.onFull?.(); onPieceReady(); return; }
        const parts = piece.frame ? null : preparePaintParts(model);
        if (!piece.frame && !parts) throw new Error(`no paint atlas in ${piece.url}`);
        const box = new THREE.Box3().setFromObject(model);
        const baseH = Math.max(0.01, box.max.y - box.min.y);
        const footR = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 / baseH;
        const group = new THREE.Group();
        group.name = `decor:${piece.id}`;
        group.add(model);
        const shadow = new THREE.Mesh(
          new THREE.PlaneGeometry(1, 1),
          new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false }),
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.002;
        shadow.renderOrder = 1;
        shadow.scale.setScalar(Math.max(0.3, footR * 2.6) * baseH);
        group.add(shadow);
        group.visible = false;
        let P: Paintable | null = null;
        if (parts) {
          P = painter.makePaintable(group, parts);
          painter.warm(P, camera);
        } else {
          painter.world.add(group);
        }
        const placed: Placed = {
          key: nextKey++, piece, group, P, baseH,
          gesture: createGesture(), spot: new THREE.Vector3(), spotYaw: 0, shadow,
        };
        // Replace a piece still in hand (picked another before placing).
        if (store.inHand) drop(store.inHand);
        store.inHand = placed;
        store.aim = null;
        if (store.phase === 'decorating') { store.phase = 'placing'; store.onPhase?.('placing'); }
        onPieceReady();
      })
      .catch((e) => { console.warn('[DecorStage]', e); if (alive) onPieceError(); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.n, painter]);

  /** Take a placed item out of the scene and free it. */
  function drop(pl: Placed) {
    if (pl.P) { painter.dispose(pl.P); return; }
    painter.world.remove(pl.group);
    pl.group.traverse((o) => { o.userData.dispose?.(); });
    (pl.shadow.material as THREE.Material).dispose();
    pl.shadow.geometry.dispose();
  }
  store.drop = drop;

  /** Scale and turn a piece from its gesture. */
  function applyGesture(pl: Placed) {
    pl.group.scale.setScalar((pl.piece.h / pl.baseH) * pl.gesture.scale);
    pl.group.rotation.y = pl.spotYaw + pl.gesture.yaw;
  }

  function hitPiece(ndc: THREE.Vector2): { pl: Placed; point: THREE.Vector3; dist: number } | null {
    ray.setFromCamera(ndc, camera);
    let best: { pl: Placed; point: THREE.Vector3; dist: number } | null = null;
    for (const pl of store.placed) {
      if (!pl.P) continue;
      const hits = ray.intersectObjects(pl.P.parts, false);
      if (hits[0] && (!best || hits[0].distance < best.dist)) best = { pl, point: hits[0].point.clone(), dist: hits[0].distance };
    }
    return best;
  }

  function snapshotAll() {
    for (const pl of store.placed) if (pl.P) painter.snapshot(pl.P);
    store.strokes++;
    store.onStrokes?.(store.strokes);
  }

  /** Paint along the camera ray through `ndc`. */
  function paintAt(ndc: THREE.Vector2, mode: PaintMode, radius: number, amt: number) {
    ray.setFromCamera(ndc, camera);
    const hit = hitPiece(ndc);
    const dist = hit ? hit.dist : MISS_DIST_M;
    const half = Math.atan(radius / Math.max(0.05, dist));
    upTmp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    painter.stamp({
      origin: ray.ray.origin.clone(), dir: ray.ray.direction.clone(), up: upTmp.clone(), half, mode,
      color: store.color, amt, hard: 0.2,
    });
  }

  function runOps(now: number) {
    const tip = TIPS[store.tip] ?? TIPS[1];
    for (const op of store.ops.splice(0)) {
      if (op.kind === 'stroke-start') { snapshotAll(); lastBrush.current = null; continue; }
      if (op.kind === 'undo') {
        let any = false;
        for (const pl of store.placed) if (pl.P) any = painter.undo(pl.P) || any;
        if (any || store.strokes > 0) { store.strokes = Math.max(0, store.strokes - 1); store.onStrokes?.(store.strokes); }
        continue;
      }
      if (op.kind === 'clear') {
        if (store.selected?.P) { snapshotAll(); painter.clear(store.selected.P); }
        continue;
      }
      if (op.kind === 'select') {
        // Move tool: tap an item (piece or Frame) to pick it.
        if (!op.ndc) continue;
        ray.setFromCamera(op.ndc, camera);
        let best: { pl: Placed; d: number } | null = null;
        for (const pl of store.placed) {
          const h = ray.intersectObject(pl.group, true).find((x) => x.object !== pl.shadow);
          if (h && (!best || h.distance < best.d)) best = { pl, d: h.distance };
        }
        if (best && best.pl !== store.selected) { store.selected = best.pl; store.onSelect?.(best.pl); }
        continue;
      }
      if (!op.ndc) continue;
      if (op.kind === 'brush') {
        const erase = store.tool === 'erase';
        const r = erase ? tip.brush * 2.2 : tip.brush;
        // Fill the gap since the last point so a fast stroke stays a line.
        const from = lastBrush.current ?? op.ndc;
        const px = Math.hypot((op.ndc.x - from.x) * size.width, (op.ndc.y - from.y) * size.height) / 2;
        const steps = Math.min(32, Math.max(1, Math.ceil(px / BRUSH_STEP_PX)));
        const p = new THREE.Vector2();
        for (let i = 1; i <= steps; i++) {
          p.lerpVectors(from, op.ndc, i / steps);
          paintAt(p, erase ? 'erase' : 'marker', r, 1);
        }
        lastBrush.current = op.ndc.clone();
      } else if (op.kind === 'stamp') {
        const hit = hitPiece(op.ndc);
        if (!hit || !store.stampTex) { store.onStampMiss?.(); continue; }
        snapshotAll();
        ray.setFromCamera(op.ndc, camera);
        const half = Math.atan(tip.stamp / 2 / Math.max(0.05, hit.dist));
        upTmp.set(0, 1, 0).applyQuaternion(camera.quaternion);
        painter.stamp({
          origin: ray.ray.origin.clone(), dir: ray.ray.direction.clone(), up: upTmp.clone(), half, mode: 'decal',
          decal: store.stampTex, only: hit.pl.P!,
        });
        haptic('select');
      }
    }
    // Spray: a stamp every SPRAY_EVERY_MS while the finger is down.
    if (store.sprayAt && now - store.lastSprayMs >= SPRAY_EVERY_MS) {
      store.lastSprayMs = now;
      const erase = store.tool === 'erase';
      paintAt(store.sprayAt, erase ? 'eraseSpray' : 'spray', tip.spray, erase ? 0.5 : 0.32);
    }
    painter.update();
  }

  useFrame((_, dt) => {
    const now = performance.now();
    let ready: boolean;
    if (engine) {
      const p = engine.pose();
      if (p) {
        camera.position.set(p.position.x, p.position.y, p.position.z);
        camera.quaternion.set(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w);
        camera.projectionMatrix.fromArray(p.intrinsics);
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
      ready = p !== null && engine.settled();
    } else {
      camera.position.set(0, CAM_H, 0);
      if (store.history.at(now - 70, q)) camera.quaternion.copy(q);
      const v = videoRef.current;
      const fov = stageVerticalFov(LONG_SIDE_FOV, v?.videoWidth ?? 0, v?.videoHeight ?? 0, size.width, size.height);
      if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== 0.02) {
        camera.fov = fov; camera.near = 0.02; camera.far = 60;
        camera.updateProjectionMatrix();
      }
      ready = store.sensors === false || store.samples >= SETTLE_SAMPLES;
    }
    camera.updateMatrixWorld();
    store.camPos.copy(camera.position);

    for (const pl of store.placed) applyGesture(pl);
    const rt = reticle.current;
    const hand = store.inHand;
    if (store.phase === 'placing' && hand && rt) {
      applyGesture(hand);
      tmp.set(AIM_NDC.x, AIM_NDC.y, 0.5).unproject(camera).sub(camera.position);
      upTmp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      const hit = ready ? placementSpot(camera.position, tmp, upTmp) : null;
      if (hit) {
        const first = store.aim === null;
        store.aim = (store.aim ?? new THREE.Vector3()).set(hit.x, 0, hit.z);
        rt.position.lerp(store.aim, first ? 1 : 1 - Math.exp(-16 * dt));
        rt.position.y = 0.004;
        hand.group.position.lerp(store.aim, first ? 1 : 1 - Math.exp(-14 * dt));
        hand.spotYaw = yawToFace(camera.position, hand.group.position);
      } else {
        store.aim = null;
      }
      rt.visible = hit !== null;
      hand.group.visible = hit !== null;
      rt.rotation.z += dt * 0.6;
      const pulse = 1 + Math.sin(now / 380) * 0.04;
      rt.scale.setScalar(pulse * Math.max(0.35, hand.piece.h * hand.gesture.scale * 0.9));
      if (hadAim.current !== (hit !== null)) {
        hadAim.current = hit !== null;
        store.onAimChange?.(hit !== null);
      }
    } else if (rt) {
      rt.visible = false;
    }
    if (store.phase === 'decorating') runOps(now);
  });

  return (
    <>
      <SceneLighting preset="studio" />
      <mesh ref={reticle} rotation-x={-Math.PI / 2} renderOrder={2} visible={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={reticleTex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <primitive object={painter.world} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* The DOM half                                                         */
/* ------------------------------------------------------------------ */

export interface DecorStageProps {
  /** The piece to put in hand; bump `n` to add another (even the same piece). */
  request: { piece: DecorPiece; n: number };
  stamps: readonly DecorStamp[];
  /** Spray colours (hex), event's first. */
  palette: readonly string[];
  accent: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  maxFps: number;
  recording: boolean;
  onExit: () => void;
  layerId?: string;
  engine?: WorldSession | null;
  onStartTap?: () => void;
  resumePlacing?: boolean;
}

export default function DecorStage({
  request, stamps, palette, accent, videoRef, maxFps, recording, onExit, layerId = 'booth-world-layer',
  engine = null, onStartTap, resumePlacing = false,
}: DecorStageProps) {
  const resumed = resumePlacing && engine === null;
  const store = useMemo<DecorStore>(() => ({
    phase: resumed ? 'placing' : 'intro',
    history: new OrientationHistory(),
    samples: 0,
    sensors: null,
    aim: null,
    camPos: new THREE.Vector3(0, CAM_H, 0),
    onAimChange: null,
    placed: [],
    inHand: null,
    selected: null,
    tool: 'spray',
    color: new THREE.Color(palette[0] ?? '#d4af37').convertSRGBToLinear(),
    tip: 1,
    stampTex: null,
    ops: [],
    sprayAt: null,
    lastSprayMs: 0,
    strokes: 0,
    onStrokes: null,
    onStampMiss: null,
    painter: null,
    hiss: null,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  const eng = useEngineState(engine);
  const [phase, setPhaseState] = useState<Phase>(store.phase);
  const [sensorsOn, setSensorsOn] = useState(resumed);
  const [sensorState, setSensorState] = useState<boolean | null>(null);
  const [hasAim, setHasAim] = useState(false);
  const [pieceReady, setPieceReady] = useState(false);
  const [pieceFailed, setPieceFailed] = useState(false);
  const [tool, setToolState] = useState<DecorTool>('spray');
  const [colorIdx, setColorIdx] = useState(0);
  const [stampIdx, setStampIdx] = useState(0);
  const [tip, setTip] = useState(1);
  const [finish, setFinishState] = useState<PaintFinish>('gloss');
  /** The selected item is a standing Frame (no finish, no fresh coat). */
  const [selFrame, setSelFrame] = useState(false);
  const [strokes, setStrokes] = useState(0);
  const [, setCount] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const deckGap = useDeckGap(layerRef);
  /** Bottom rows sit just above the booth's Look deck (its height varies by phone and tabs). */
  const aboveDeck = deckGap !== null ? `${deckGap}px` : 'calc(var(--stage-bleed-y, 0px) + 17%)';
  const pointer = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  const go = useCallback((p: Phase) => { store.phase = p; setPhaseState(p); }, [store]);
  const say = useCallback((m: string) => {
    setFlash(m);
    window.setTimeout(() => setFlash((cur) => (cur === m ? null : cur)), 2200);
  }, []);
  useEffect(() => {
    store.onAimChange = setHasAim;
    store.onStrokes = setStrokes;
    store.onStampMiss = () => say('Tap right on a piece to stamp it');
    store.onPhase = (p) => setPhaseState(p);
    store.onFull = () => say(`That’s ${MAX_DECOR_PIECES} pieces. Remove one (Move → Remove) to add more`);
    store.onSelect = (pl) => { haptic('select'); setSelFrame(pl.P === null); say(`${pl.piece.name} picked`); };
    return () => {
      store.onAimChange = null; store.onStrokes = null; store.onStampMiss = null; store.onPhase = undefined; store.onFull = undefined; store.onSelect = undefined;
    };
  }, [store, say]);
  useMotionSensors(store, sensorsOn, setSensorState);
  useEffect(() => () => { store.hiss?.close(); store.hiss = null; }, [store]);

  // A new request: the piece is loading until the scene says it is in hand.
  useEffect(() => { setPieceReady(false); setPieceFailed(false); }, [request.n]);
  const onPieceReady = useCallback(() => { setPieceReady(true); setPieceFailed(false); }, []);
  const onPieceError = useCallback(() => setPieceFailed(true), []);

  // 8th Wall could not run after Start: carry on with the motion sensors.
  const hadEngine = useRef(engine !== null);
  useEffect(() => {
    if (engine !== null) { hadEngine.current = true; return; }
    if (hadEngine.current && store.phase !== 'intro') setSensorsOn(true);
  }, [engine, store]);

  // Colour, stamp, tip, finish → the store the scene reads.
  useEffect(() => {
    const hex = palette[colorIdx] ?? palette[0] ?? '#d4af37';
    store.color.set(hex).convertSRGBToLinear();
  }, [palette, colorIdx, store]);
  useEffect(() => { store.tip = tip; }, [tip, store]);
  useEffect(() => {
    const s = stamps[stampIdx];
    if (!s) { store.stampTex = null; return; }
    let alive = true;
    new THREE.TextureLoader().load(s.url, (tex) => {
      if (!alive) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      const img = tex.image as { width: number; height: number };
      store.stampTex?.tex.dispose();
      store.stampTex = { tex, aspect: img.width / Math.max(1, img.height) };
    }, undefined, () => { if (alive) say('That stamp couldn’t load'); });
    return () => { alive = false; };
  }, [stamps, stampIdx, store, say]);

  const setTool = (t: DecorTool) => { haptic('select'); store.tool = t; setToolState(t); };

  const start = () => {
    if (engine) {
      askMotionAccess();
      onStartTap?.();
    } else {
      askMotionAccess();
      setSensorsOn(true);
    }
    store.hiss ??= makeHiss();
    haptic('select');
    go('placing');
  };

  const place = useCallback(() => {
    const hand = store.inHand;
    if (store.phase !== 'placing' || store.aim === null || !hand) return;
    hand.spot.copy(store.aim);
    hand.group.position.copy(store.aim);
    hand.spotYaw = yawToFace(store.camPos, store.aim);
    hand.group.visible = true;
    if (!store.placed.includes(hand)) store.placed.push(hand);
    store.selected = hand;
    setSelFrame(hand.P === null);
    store.inHand = null;
    setCount(store.placed.length);
    haptic('success');
    go('decorating');
  }, [store, go]);

  const reposition = () => {
    const sel = store.selected;
    if (!sel) return;
    haptic('select');
    store.placed = store.placed.filter((p) => p !== sel);
    store.inHand = sel;
    store.aim = null;
    setCount(store.placed.length);
    go('placing');
  };
  const remove = () => {
    const sel = store.selected;
    if (!sel || !store.painter) return;
    haptic('select');
    store.placed = store.placed.filter((p) => p !== sel);
    store.drop?.(sel);
    store.selected = store.placed[store.placed.length - 1] ?? null;
    setSelFrame(store.selected !== null && store.selected.P === null);
    setCount(store.placed.length);
    if (store.placed.length === 0) say('Pick a piece from Decor to place another');
  };
  const undo = () => { haptic('select'); store.ops.push({ kind: 'undo' }); };
  const freshCoat = () => { haptic('select'); store.ops.push({ kind: 'clear' }); say('Back to its original finish'); };
  const cycleFinish = () => {
    const i = FINISHES.findIndex((f) => f.id === finish);
    const next = FINISHES[(i + 1) % FINISHES.length].id;
    setFinishState(next);
    if (store.selected?.P && store.painter) store.painter.setFinish(store.selected.P, next);
    say(`${FINISHES.find((f) => f.id === next)!.label} finish`);
  };

  // Placing: gestures size/turn the piece in hand and a tap places it.
  // Decorating: the tool decides what a finger does.
  const ndcOf = (e: React.PointerEvent): THREE.Vector2 => {
    const r = surfaceRef.current!.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const gestureTarget = (): Placed | null => (store.phase === 'placing' ? store.inHand : store.selected);
  const onDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    surfaceRef.current?.setPointerCapture?.(e.pointerId);
    const g = gestureTarget();
    if (store.phase === 'placing' || store.tool === 'move') {
      if (g) gestureDown(g.gesture, e.pointerId, { x: e.clientX, y: e.clientY }, performance.now());
      return;
    }
    if (pointer.current) return; // one painting finger at a time
    pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    const ndc = ndcOf(e);
    if (store.tool === 'spray') {
      store.ops.push({ kind: 'stroke-start' });
      store.sprayAt = ndc;
      store.lastSprayMs = 0;
      store.hiss?.set(true);
    } else if (store.tool === 'brush' || store.tool === 'erase') {
      store.ops.push({ kind: 'stroke-start' });
      store.ops.push({ kind: 'brush', ndc });
    }
  };
  const onMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    const g = gestureTarget();
    if (store.phase === 'placing' || store.tool === 'move') {
      if (g) gestureMove(g.gesture, e.pointerId, { x: e.clientX, y: e.clientY }, surfaceRef.current?.clientWidth ?? 360);
      return;
    }
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) p.moved = true;
    const ndc = ndcOf(e);
    if (store.sprayAt) store.sprayAt = ndc;
    else if (store.tool === 'brush' || store.tool === 'erase') store.ops.push({ kind: 'brush', ndc });
  };
  const onUp = (e: React.PointerEvent) => {
    e.stopPropagation();
    const g = gestureTarget();
    if (store.phase === 'placing' || store.tool === 'move') {
      const tap = g ? gestureUp(g.gesture, e.pointerId, performance.now()) : false;
      if (tap && store.phase === 'placing') place();
      else if (tap || (!g && store.phase === 'decorating')) store.ops.push({ kind: 'select', ndc: ndcOf(e) });
      return;
    }
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    pointer.current = null;
    if (store.tool === 'stamp' && !p.moved) store.ops.push({ kind: 'stamp', ndc: ndcOf(e) });
    store.sprayAt = null;
    store.hiss?.set(false);
  };

  const capped = maxFps > 0;
  const hint = pieceFailed
    ? 'This piece couldn’t load. Try another one.'
    : phase === 'placing'
      ? (!pieceReady ? `Bringing in ${request.piece.name}…`
        : engine && !eng.live ? 'Starting the camera…'
          : engine && !eng.settled ? 'Hold still a moment, finding the floor…'
            : !engine && sensorState === null ? 'Hold still a moment…'
              : hasAim ? 'Tap to place it. Pinch to resize, twist to turn.' : 'Point at the floor and move slowly')
      : phase === 'decorating'
        ? (flash ?? (engine && eng.lostTracking ? 'Move your phone slowly so it can see the floor again'
          : tool === 'spray' ? 'Hold to spray. Your phone is the can.'
            : tool === 'brush' ? 'Draw on it with your finger'
              : tool === 'stamp' ? 'Tap a piece to stamp it'
                : tool === 'erase' ? 'Rub to take paint off'
                  : 'Pinch to resize, drag to turn'))
        : null;

  return (
    <>
      <div ref={layerRef} id={layerId} className="absolute inset-0 pointer-events-none z-20" style={{ opacity: 0 }} aria-hidden>
        <Canvas
          dpr={[1, 1.75]}
          gl={{ alpha: true, preserveDrawingBuffer: true, antialias: true }}
          camera={{ fov: 60, near: 0.02, far: 60, position: [0, CAM_H, 0] }}
          style={{ width: '100%', height: '100%', background: 'transparent', pointerEvents: 'none' }}
          frameloop={capped ? 'never' : 'always'}
        >
          {capped && <CompositeDriver fps={maxFps} />}
          <DecorScene
            store={store}
            request={request}
            accent={accent}
            videoRef={videoRef}
            engine={engine}
            onPieceReady={onPieceReady}
            onPieceError={onPieceError}
          />
        </Canvas>
      </div>

      {phase !== 'intro' && (
        <div
          ref={surfaceRef}
          className="absolute inset-0 z-10"
          style={{ touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onLostPointerCapture={onUp}
          aria-label={phase === 'placing' ? `Tap to place ${request.piece.name}` : `Decorate: ${tool}`}
        />
      )}

      <div
        className="absolute inset-x-0 z-30 flex justify-center pointer-events-none"
        style={{ top: 'calc(var(--stage-bleed-y, 0px) + env(safe-area-inset-top, 0px) + 4.25rem)' }}
        role="status"
        aria-live="polite"
      >
        <AnimatePresence mode="wait">
          {hint && !recording && (
            <motion.div
              key={hint}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="max-w-[min(340px,calc(100%-48px))] px-4 py-2 rounded-full glass-strong border border-gold-400/25 font-sans text-[13px] text-ivory text-center"
            >
              {hint}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {phase === 'placing' && !recording && (
        <div className="absolute inset-x-0 z-30 flex justify-center pointer-events-none" style={{ bottom: aboveDeck }}>
          <button
            type="button"
            onClick={place}
            disabled={!hasAim || !pieceReady}
            className="pointer-events-auto pressable flex min-h-14 items-center gap-2 rounded-full bg-foil glow-accent px-9 font-label text-sm uppercase tracking-luxe text-[color:var(--on-accent)] transition-all active:scale-95 disabled:opacity-40 disabled:shadow-none"
          >
            Place here
          </button>
        </div>
      )}

      {/* Tool rail: right edge, clear of the shutter and the top bar. */}
      {phase === 'decorating' && !recording && (
        <div
          className="absolute right-[calc(var(--stage-bleed-x,0px)+0.5rem)] top-[calc(var(--stage-bleed-y,0px)+env(safe-area-inset-top,0px)+7.5rem)] z-30 flex flex-col gap-1.5 rounded-[26px] glass-strong border border-gold-400/20 p-1.5"
          role="toolbar"
          aria-label="Decorate tools"
        >
          {TOOLS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              aria-pressed={tool === id}
              aria-label={label}
              className={`pressable flex h-11 w-11 flex-col items-center justify-center rounded-full transition-all active:scale-95 ${tool === id ? 'bg-foil text-[color:var(--on-accent)] glow-accent' : 'text-ivory/85'}`}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden />
              <span className="mt-0.5 text-[10px] leading-none font-sans">{label}</span>
            </button>
          ))}
          <div className="mx-2 my-0.5 h-px bg-ivory/15" aria-hidden />
          <button
            type="button"
            onClick={undo}
            disabled={strokes === 0}
            aria-label="Undo"
            className="pressable flex h-11 w-11 flex-col items-center justify-center rounded-full text-ivory/85 active:scale-95 disabled:opacity-35"
          >
            <Undo2 className="h-[18px] w-[18px]" aria-hidden />
            <span className="mt-0.5 text-[10px] leading-none font-sans">Undo</span>
          </button>
        </div>
      )}

      {/* Bottom row: colours / stamps / piece actions, above the booth deck. */}
      {phase === 'decorating' && !recording && (
        <div className="absolute inset-x-0 z-30 flex justify-center px-3 pointer-events-none" style={{ bottom: aboveDeck }}>
          <div className="pointer-events-auto max-w-full rounded-full glass-strong border border-gold-400/20 px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(tool === 'spray' || tool === 'brush') && palette.map((hex, i) => (
              <button
                key={hex}
                type="button"
                onClick={() => { haptic('select'); setColorIdx(i); }}
                aria-label={`Colour ${hex}`}
                aria-pressed={colorIdx === i}
                className={`shrink-0 h-9 w-9 rounded-full border-2 transition-transform active:scale-90 ${colorIdx === i ? 'border-ivory scale-110' : 'border-ivory/25'}`}
                style={{ background: hex }}
              />
            ))}
            {tool === 'stamp' && stamps.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => { haptic('select'); setStampIdx(i); }}
                aria-label={s.name}
                aria-pressed={stampIdx === i}
                className={`shrink-0 h-11 w-11 rounded-2xl p-1 transition-transform active:scale-90 ${stampIdx === i ? 'bg-ivory/20 ring-2 ring-ivory' : 'bg-black/20'}`}
              >
                <img src={s.url} alt="" className="h-full w-full object-contain" draggable={false} />
              </button>
            ))}
            {tool !== 'move' && (
              <div className="shrink-0 flex items-center gap-1 pl-1 border-l border-ivory/15 ml-0.5" role="group" aria-label="Size">
                {TIPS.map((t, i) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => { haptic('select'); setTip(i); }}
                    aria-label={`${t.label} size`}
                    aria-pressed={tip === i}
                    className={`flex h-9 w-9 items-center justify-center rounded-full ${tip === i ? 'bg-ivory/20' : ''}`}
                  >
                    <span className="rounded-full bg-ivory" style={{ width: 6 + i * 6, height: 6 + i * 6 }} />
                  </button>
                ))}
              </div>
            )}
            {tool === 'move' && (
              <>
                <PillButton onClick={reposition} label="Move it" Icon={Hand} />
                {!selFrame && <PillButton onClick={cycleFinish} label={FINISHES.find((f) => f.id === finish)!.label} Icon={Sparkles} />}
                {!selFrame && <PillButton onClick={freshCoat} label="Fresh coat" Icon={RotateCcw} />}
                <PillButton onClick={remove} label="Remove" Icon={Trash2} />
              </>
            )}
          </div>
        </div>
      )}

      <AnimatePresence>
        {phase === 'intro' && (
          <motion.div
            key="decor-intro"
            className="absolute inset-0 z-40 flex items-end sm:items-center justify-center px-[calc(var(--stage-bleed-x,0px)+1rem)] py-[calc(var(--stage-bleed-y,0px)+1rem)] pointer-events-auto"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <div className="absolute inset-0 bg-black/35 backdrop-blur-[2px]" aria-hidden />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="decor-intro-title"
              initial={{ y: 24, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 16, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className="relative w-full max-w-sm rounded-3xl glass-strong border border-gold-400/25 p-5 pb-4 text-center mb-[22%] sm:mb-0"
            >
              <div className="mx-auto h-20 w-20 rounded-2xl bg-black/25 p-1.5">
                <img src={request.piece.thumb} alt="" className="h-full w-full object-contain" draggable={false} />
              </div>
              <h2 id="decor-intro-title" className="mt-3 font-display text-xl text-ivory">Decorate your space</h2>
              <p className="mt-1.5 font-sans text-sm text-ivory/75 leading-snug">
                {request.piece.frame
                  ? <>Stand {request.piece.name} up in the room, then decorate around it with pieces from the Decor tab and snap away.</>
                  : <>Put {request.piece.name} on the floor, then spray it, brush it or stamp it. Add more pieces from the Decor tab and snap away.</>}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={start}
                  autoFocus
                  disabled={engine !== null && !eng.loaded}
                  className="pressable flex min-h-12 items-center justify-center gap-2 rounded-xl bg-foil glow-accent px-6 font-label text-xs uppercase tracking-luxe text-[color:var(--on-accent)] transition-all active:scale-95 disabled:opacity-50"
                >
                  <SprayCan className="w-4 h-4" aria-hidden />
                  {engine !== null && !eng.loaded ? 'Loading…' : 'Start decorating'}
                </button>
                <button type="button" onClick={onExit} className="min-h-11 rounded-xl font-sans text-[13px] text-ivory/70 hover:text-ivory">
                  Back to the selfie camera
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/**
 * Pixels from the stage's bottom edge to just above the booth's Look deck
 * (its tab row, else its tile row: #look-row in BoothLookDeck), or null when
 * the deck is hidden or not there (the caller falls back to 17%). Polled
 * once a second as well, since the deck mounts, hides and changes tabs on
 * its own schedule.
 */
function useDeckGap(stageRef: React.RefObject<HTMLElement | null>): number | null {
  const [gap, setGap] = useState<number | null>(null);
  useEffect(() => {
    const measure = () => {
      const stage = stageRef.current;
      const row = document.getElementById('look-row');
      if (!stage || !row) { setGap(null); return; }
      const rr = row.getBoundingClientRect();
      if (rr.height === 0) { setGap(null); return; }
      const tabs = row.parentElement?.querySelector('[role="tablist"]')?.getBoundingClientRect();
      const top = tabs && tabs.height > 0 ? Math.min(tabs.top, rr.top) : rr.top;
      const next = Math.max(0, Math.round(stage.getBoundingClientRect().bottom - top + 10));
      setGap((g) => (g === next ? g : next));
    };
    measure();
    const t = window.setInterval(measure, 1000);
    window.addEventListener('resize', measure);
    return () => { window.clearInterval(t); window.removeEventListener('resize', measure); };
  }, [stageRef]);
  return gap;
}

function PillButton({ onClick, label, Icon }: { onClick: () => void; label: string; Icon: typeof Brush }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable shrink-0 flex min-h-10 items-center gap-1.5 rounded-full px-3 font-sans text-[12px] text-ivory/90 active:scale-95"
    >
      <Icon className="h-4 w-4 text-gold-300" aria-hidden />
      {label}
    </button>
  );
}
