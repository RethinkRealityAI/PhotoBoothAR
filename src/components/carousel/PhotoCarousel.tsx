/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * PhotoCarousel — a ring of photographs you orbit, shared by the live wall and
 * the keepsake viewer.
 *
 * Adapted from the pmndrs/examples "cards" demo (circular placement + a damped
 * camera that follows the pointer). What changed for this platform, and why:
 *
 *   • CARDS FACE OUTWARD. The demo offsets each card's Y rotation by π/2, which
 *     reads as a rolodex seen from above. A live wall is read head-on from
 *     across a room, so ours face straight out of the ring (see carouselRing).
 *   • PORTRAIT. Booth captures are 9:16; the demo's cards are 1.618 landscape.
 *   • NO SCROLL DEPENDENCY. The demo drives rotation from ScrollControls. Ours
 *     is driven by a target angle the parent owns — the wall points it at a
 *     newly arrived photo, the keepsake points it at the page you are on — and
 *     eases along the SHORT way round so it never unwinds a full turn.
 *   • REPORTS ITS FRONT. `onFrontRect` hands back the screen rectangle of the
 *     slot at the front of the ring, so the wall's particle beam can reassemble
 *     a guest's photo onto the card that turns into it (see CarouselView).
 *   • DEGRADES. No WebGL, or `prefers-reduced-motion`, is the caller's cue to
 *     render something else; this component reports readiness rather than
 *     assuming a projector can run it.
 *
 * Deliberately no new dependencies: drei's <Image> already does rounded
 * corners, and THREE.MathUtils.damp replaces maath's easing.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Image } from '@react-three/drei';
import { cardTexture, type CardMedia } from './cardTexture';
import {
  ringLayout,
  rotationForIndex,
  shortestAngleDelta,
  ndcBoundsToScreenRect,
  depthPresence,
  ringRadiusForCount,
  cameraDistanceForCard,
  cardHeightFraction,
  ringSlotsForViewport,
  aimHeightForFrontCard,
  safeThreeColor,
  type ScreenRect,
} from '../../lib/carouselRing';
import { frontSlot, wrapIndex } from '../../lib/wallNav';

export interface CarouselItem {
  id: string;
  url: string;
  /** A video's url IS the clip — it becomes a poster frame. Default 'photo'. */
  media?: CardMedia;
}

export interface PhotoCarouselProps {
  items: CarouselItem[];
  /** Slot index to bring to the front; the ring eases there. */
  focusIndex?: number;
  /** Radians/second of idle drift. 0 = hold still (keepsake). */
  autoSpin?: number;
  /** Cards to render invisible — the wall hides a card until its beam lands. */
  hiddenIds?: readonly string[];
  /**
   * The on-screen rectangle of the FRONT slot, reported each frame.
   *
   * Not "where card X is right now": where the focused card ENDS UP. The wall's
   * arrival ceremony measures its destination once, at the instant it starts,
   * and deliberately never re-measures — so handing it a rectangle that the
   * ring is still rotating would land the particles beside a moving card. The
   * front slot is fixed in space, the ring turns the arriving photo into it,
   * and the beam and the card meet there.
   */
  onFrontRect?: (rect: ScreenRect | null) => void;
  onSelect?: (item: CarouselItem) => void;
  /**
   * Accent for the floor pool. Omitted (the normal case) it is read from the
   * live `--color-accent`, so the ring wears the event's colour on the wall and
   * the keepsake's colour on a card page without either caller plumbing it.
   */
  accent?: string;
  /** Camera follows the pointer (keepsake); a projector has no pointer. */
  pointerParallax?: boolean;
  /**
   * What a NARROW screen should do to the framing. The two surfaces want
   * opposite things, so neither can have it as a constant:
   *
   *   'hero' — the front card grows to fill the phone. Right for a keepsake:
   *            the page is the ring and a line of copy, and the neighbours
   *            were always going to crop at the edges.
   *   'ring' — the front card SHRINKS so its neighbours stay in frame and the
   *            thing still reads as a carousel. Right for the wall, whose
   *            header, QR panels and bottom bar overlay this same canvas — a
   *            phone-sized wall has less room to give the hero, not more.
   *
   * Both land on the same framing once the canvas is landscape.
   *
   *   'stage' — the platform live wall's showpiece. Bigger cards, a camera
   *            that looks gently DOWN on the ring so its far side rises behind
   *            the hero and fills the frame, and a mirrored floor reflection
   *            under every card. The keepsake and legacy walls never pass it.
   */
  framing?: Framing;
  /** Override the derived ring radius. Normally left alone. */
  radius?: number;
  className?: string;
  /**
   * Someone paged the ring by hand (the live wall's arrows / swipe): each new
   * `seq` turns it one card in `dir`, from wherever it has drifted to. Ignored
   * while `focusIndex` is set (an arrival owns the ring). Pass autoSpin 0
   * while browsing, or the drift takes over again.
   */
  nudge?: { seq: number; dir: 1 | -1 };
}

const CARD_H = 2.4;
const CARD_W = CARD_H * (9 / 16); // booth captures are 9:16
const CARD_HALF = { x: CARD_W / 2, y: CARD_H / 2 };

type Framing = 'hero' | 'ring' | 'stage';

/** How far the 'stage' camera looks down on the ring. Enough for the far side
 *  to rise behind the hero card; more and the ring reads as a plate. */
const STAGE_TILT_DEG = 11;
/** Peak opacity of a card's floor reflection, scaled by its depth presence. */
const REFLECTION_OPACITY = 0.26;
/** 'stage' runs the ring well past the frame edges (fill) and packs the cards
 *  a little closer (gap), so a wide screen shows more of them, side to side.
 *  The default framing keeps carouselRing's 1.02 / 1.25. */
const STAGE_FILL = 1.5;
const STAGE_GAP = 1.04;
const DEFAULT_GAP = 1.25;

/**
 * The ring sits a little above the camera's aim, and the camera stands well
 * back at a narrow field of view.
 *
 * Both are framing decisions taken against the LIVE WALL, which is the harder
 * case: at the demo's short throw the nearest card is ~3.7 units away and the
 * far side ~14, so perspective blows the front card off the bottom of a
 * projector and crops it against the QR panels. Standing back and narrowing
 * the lens flattens that ratio to ~2:1 — the whole ring reads as one object,
 * and the lift keeps the card that a beam just landed on clear of the wall's
 * bottom furniture.
 *
 * The DISTANCE is not a constant: it is derived per ring from the photo count
 * (see carouselRing), because the ring widens as the evening fills it and a
 * fixed camera would quietly shrink the hero photo as guests arrived.
 */
const RING_LIFT = 0.45;
/** Used when no accent is given and the page has not themed one. */
const FALLBACK_ACCENT = '#5B8CFF';
const CAMERA_HEIGHT = 1.4;
const CAMERA_FOV = 32;

/**
 * How much of the frame height the hero card takes, for a canvas of this shape.
 * The two surfaces want opposite things on a narrow screen — see `framing`.
 */
function heroFractionFor(aspect: number, framing: Framing): number {
  // 'stage' (Dapo, 2026-11-25: "make it bigger and wider with more cards"):
  // the hero card takes ~3/4 of a wide frame, closing the empty band above it.
  if (framing === 'stage') return cardHeightFraction(aspect, 0.8, 0.5);
  return framing === 'hero'
    ? cardHeightFraction(aspect)
    // The wall runs its hero taller than the keepsake does. It has the room:
    // the ring now spans the full width of the screen, so leaving the cards at
    // the keepsake's proportion left a band of empty floor above and below the
    // only thing anyone is looking at.
    : cardHeightFraction(aspect, 0.55, 0.32);
}

/**
 * How many cards fill a canvas of this size — ask BEFORE building the item
 * list, so the ring can be sized to the screen rather than to however many
 * photos happen to exist. The card size and lens live here, so this is the
 * only place that has to know them; a caller passing its own copies is how
 * the two quietly drift apart.
 */
export function ringSlotsFor(
  width: number, height: number, framing: Framing = 'ring',
): number {
  const aspect = height > 0 ? width / height : 1;
  return ringSlotsForViewport(aspect, {
    cardWidth: CARD_W,
    cardHeight: CARD_H,
    fovDeg: CAMERA_FOV,
    heroFraction: heroFractionFor(aspect, framing),
    ...(framing === 'stage' ? { fill: STAGE_FILL, gap: STAGE_GAP } : {}),
  });
}

/** WebGL support, probed once — a projector without it must fall back. */
let webglOk: boolean | null = null;
export function hasWebGL(): boolean {
  if (webglOk !== null) return webglOk;
  try {
    const c = document.createElement('canvas');
    webglOk = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    webglOk = false;
  }
  return webglOk;
}

function Card({
  item, slotPosition, slotRotationY, slotAngle, ringRotation, hidden, hovered, anyHovered,
  onOver, onOut, onClick, reflect = false,
}: {
  item: CarouselItem;
  slotPosition: [number, number, number];
  slotRotationY: number;
  slotAngle: number;
  /** Live ring rotation, read per frame — state here would rerender 60×/s. */
  ringRotation: { current: number };
  hidden: boolean;
  hovered: boolean;
  anyHovered: boolean;
  onOver: () => void;
  onOut: () => void;
  onClick?: () => void;
  /** Draw a faded mirror image under the card ('stage' framing). */
  reflect?: boolean;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const mirror = useRef<THREE.MeshBasicMaterial>(null);

  // The card loads its OWN texture, downscaled (see cardTexture) — which is
  // also what lets a video be a card at all. Nothing suspends: an unloaded
  // card renders nothing and appears when it is ready, so a slow photo can
  // never take the canvas down with it (the forceContextLoss trap below).
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let live = true;
    void cardTexture(item.url, item.media ?? 'photo').then((t) => {
      if (live) setTexture(t);
    });
    return () => { live = false; };
  }, [item.url, item.media]);

  useFrame((_, delta) => {
    const mesh = ref.current;
    if (!mesh) return;
    // Hovered card grows and lifts; its neighbours shrink back a little so the
    // hovered one reads as chosen rather than merely larger.
    const f = hidden ? 0.001 : hovered ? 1.22 : anyHovered ? 0.94 : 1;
    const d = Math.min(delta, 0.1); // a backgrounded tab returns one huge delta
    mesh.scale.x = THREE.MathUtils.damp(mesh.scale.x, CARD_W * f, 8, d);
    mesh.scale.y = THREE.MathUtils.damp(mesh.scale.y, CARD_H * f, 8, d);
    mesh.position.y = THREE.MathUtils.damp(mesh.position.y, hovered ? 0.18 : 0, 8, d);
    // Depth fade, so the far side of the ring recedes instead of competing
    // with the photo in front of it. Hovering pulls a card fully forward.
    const presence = hovered ? 1 : depthPresence(slotAngle, ringRotation.current);
    const mat = mesh.material as THREE.Material & { opacity: number };
    mat.opacity = THREE.MathUtils.damp(mat.opacity, hidden ? 0 : presence, 10, d);
    const m = mirror.current;
    if (m) m.opacity = THREE.MathUtils.damp(m.opacity, hidden ? 0 : presence * REFLECTION_OPACITY, 10, d);
  });

  if (texture === null) return null;

  return (
    <group position={slotPosition} rotation={[0, slotRotationY, 0]}>
      {/*
        In-canvas Suspense — the house pattern (see Studio3DView), kept as a
        guard rather than a need. It used to be load-bearing: drei's <Image>
        suspends while its own texture loads, a suspension that escapes the
        Canvas makes R3F's CanvasImpl throw, React hides the subtree, its
        layout-effect cleanup calls forceContextLoss() — and because R3F keeps
        its root in a ref the canvas comes back attached to a DEAD context and
        renders black forever. Passing a ready texture means nothing suspends
        now, but anything added inside here later must not reopen that door.
      */}
      <Suspense fallback={null}>
        <Image
          ref={ref}
          texture={texture}
          transparent
          radius={0.06}
          scale={[CARD_W, CARD_H]}
          side={THREE.DoubleSide}
          onPointerOver={(e) => { e.stopPropagation(); onOver(); }}
          onPointerOut={onOut}
          onClick={onClick ? (e) => { e.stopPropagation(); onClick(); } : undefined}
        />
      </Suspense>
      {reflect && (
        // The mirror image: the same texture flipped about the floor line
        // (the floor sits 0.05 below the card), faded by a shared gradient
        // alpha so only the strip nearest the floor reads. Not pickable —
        // a tap on a reflection must not open a photo.
        <mesh
          position={[0, -CARD_H - 0.1, 0]}
          scale={[CARD_W, -CARD_H, 1]}
          raycast={() => null}
          renderOrder={-1}
        >
          <planeGeometry />
          <meshBasicMaterial
            ref={mirror}
            map={texture}
            alphaMap={reflectionFade()}
            transparent
            opacity={0}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}

/** One shared vertical fade for every reflection: opaque at the floor line,
 *  gone by 55% of the card. Built lazily — module scope must not touch the
 *  DOM (tests import this file in node). */
let fadeTexture: THREE.CanvasTexture | null = null;
function reflectionFade(): THREE.CanvasTexture {
  if (fadeTexture) return fadeTexture;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    // Canvas top = uv.y 1 = the reflection's far (lower) edge after the
    // negative Y scale; canvas bottom = uv.y 0 = the edge touching the floor.
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#000');
    grad.addColorStop(0.45, '#000');
    grad.addColorStop(1, '#fff');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 128);
  }
  fadeTexture = new THREE.CanvasTexture(c);
  return fadeTexture;
}

function Ring({
  items, focusIndex, autoSpin, hiddenIds, onFrontRect, onSelect, radius, pointerParallax, aimY,
  cameraY, reflect = false, nudge,
}: Required<Pick<PhotoCarouselProps, 'items' | 'radius'>> &
  Pick<PhotoCarouselProps, 'focusIndex' | 'autoSpin' | 'hiddenIds' | 'onFrontRect' | 'onSelect' | 'pointerParallax' | 'nudge'> & {
    /** Live camera aim, owned above and written by <Framing>. */
    aimY: { current: number };
    /** Live camera rest height, owned above and written by <Framing>. */
    cameraY: { current: number };
    reflect?: boolean;
  }) {
  const group = useRef<THREE.Group>(null);
  const ringRotation = useRef(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const slots = useMemo(() => ringLayout(items.length, { radius }), [items.length, radius]);
  const hidden = useMemo(() => new Set(hiddenIds ?? []), [hiddenIds]);

  // Scratch objects reused every frame — allocating in useFrame is how a
  // smooth wall turns into a GC-stuttering one over a six-hour night.
  const scratch = useRef({
    v: new THREE.Vector3(),
    corners: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
  });

  const { camera, gl } = useThree();

  // A manual page: aim one card on from the card nearest the front (or from
  // the last aim, so quick presses add up), the short way round.
  const manualTarget = useRef<number | null>(null);
  const seenNudge = useRef(nudge?.seq ?? 0);
  useEffect(() => {
    const g = group.current;
    if (nudge === undefined || nudge.seq === seenNudge.current || g === null) return;
    seenNudge.current = nudge.seq;
    const n = items.length;
    if (n < 2) return;
    const from = manualTarget.current ?? g.rotation.y;
    const to = rotationForIndex(wrapIndex(frontSlot(from, n) + nudge.dir, n), n);
    manualTarget.current = from + shortestAngleDelta(from, to);
  }, [nudge, items.length]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const d = Math.min(delta, 0.1);

    // Ease to the focused slot the SHORT way, then keep drifting.
    const target = focusIndex === undefined ? null : rotationForIndex(focusIndex, items.length);
    if (target !== null) {
      const to = g.rotation.y + shortestAngleDelta(g.rotation.y, target);
      g.rotation.y = THREE.MathUtils.damp(g.rotation.y, to, 3.2, d);
      manualTarget.current = null;
    } else if (manualTarget.current !== null) {
      g.rotation.y = THREE.MathUtils.damp(g.rotation.y, manualTarget.current, 4.2, d);
    }
    if (autoSpin) {
      manualTarget.current = null;
      g.rotation.y += autoSpin * d;
    }
    ringRotation.current = g.rotation.y;

    if (pointerParallax) {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, -state.pointer.x * 1.9, 3, d);
      camera.position.y = THREE.MathUtils.damp(
        camera.position.y, state.pointer.y * 1.2 + cameraY.current, 3, d,
      );
      camera.lookAt(0, aimY.current, 0);
    }

    // Project the FRONT slot to a screen rect for the arrival ceremony. The
    // slot, not a card: it is the same four world-space corners every frame,
    // so the destination the beam was handed is still exactly right when the
    // particles get there a second and a half later.
    if (onFrontRect) {
      const { v, corners } = scratch.current;
      const signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
      for (let c = 0; c < signs.length; c++) {
        v.set(signs[c][0] * CARD_HALF.x, RING_LIFT + signs[c][1] * CARD_HALF.y, radius);
        v.project(camera);
        corners[c].x = v.x;
        corners[c].y = v.y;
      }
      onFrontRect(ndcBoundsToScreenRect(corners, gl.domElement.getBoundingClientRect()));
    }
  });

  return (
    <group ref={group} position={[0, RING_LIFT, 0]}>
      {items.map((item, i) => (
        <Card
          key={`${item.id}-${i}`}
          item={item}
          slotPosition={slots[i]?.position ?? [0, 0, radius]}
          slotRotationY={slots[i]?.rotationY ?? 0}
          slotAngle={slots[i]?.angle ?? 0}
          ringRotation={ringRotation}
          hidden={hidden.has(item.id)}
          hovered={hovered === item.id}
          anyHovered={hovered !== null}
          onOver={() => setHovered(item.id)}
          onOut={() => setHovered((h) => (h === item.id ? null : h))}
          onClick={onSelect ? () => onSelect(item) : undefined}
          reflect={reflect}
        />
      ))}
    </group>
  );
}

/**
 * Keeps the camera at the distance the current ring wants.
 *
 * The <Canvas camera={...}> prop describes the camera at CREATION; a ring that
 * gains a photo — or a window that is resized, or a phone that is turned —
 * needs the camera to move afterwards, so the framing is applied here instead
 * of being frozen at mount. It also aims at the lifted
 * ring centre — without this a projector (which has no pointer, so nothing
 * else ever calls lookAt) would sight on the origin and tilt the ring.
 */
function Framing({
  radius, framing, onAim,
}: { radius: number; framing: Framing; onAim: (y: number, cameraY: number) => void }) {
  const { camera, size } = useThree();
  const aspect = size.width / size.height;
  const front = cameraDistanceForCard(CARD_H, CAMERA_FOV, heroFractionFor(aspect, framing));
  // 'stage' stands the camera above the ring by a fixed ANGLE rather than a
  // fixed height, so the tilt reads the same however far back the ring needs it.
  const cameraY = framing === 'stage'
    ? RING_LIFT + front * Math.tan((STAGE_TILT_DEG * Math.PI) / 180)
    : CAMERA_HEIGHT;
  const aimY = aimHeightForFrontCard(cameraY, RING_LIFT, radius, front);
  useEffect(() => {
    camera.position.y = cameraY;
    camera.position.z = radius + front;
    camera.lookAt(0, aimY, 0);
    camera.updateProjectionMatrix();
    onAim(aimY, cameraY);
  }, [camera, radius, front, aimY, cameraY, onAim]);
  return null;
}

/** Soft accent pool under the ring — grounds the cards instead of floating them. */
function Floor({ accent, radius, glow = false }: { accent: string; radius: number; glow?: boolean }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, RING_LIFT - CARD_H / 2 - 0.05, 0]} raycast={() => null}>
      <circleGeometry args={[radius * 1.5, 64]} />
      {glow ? (
        // 'stage': a soft pool that is brightest under the ring's rim and
        // dissolves outward, instead of a flat disc with a visible edge.
        <meshBasicMaterial color={accent} alphaMap={floorGlow()} transparent opacity={0.55} depthWrite={false} toneMapped={false} />
      ) : (
        <meshBasicMaterial color={accent} transparent opacity={0.06} />
      )}
    </mesh>
  );
}

let floorGlowTexture: THREE.CanvasTexture | null = null;
function floorGlow(): THREE.CanvasTexture {
  if (floorGlowTexture) return floorGlowTexture;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, '#2a2a2a');
    grad.addColorStop(0.62, '#8a8a8a');
    grad.addColorStop(0.7, '#5a5a5a');
    grad.addColorStop(1, '#000');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  floorGlowTexture = new THREE.CanvasTexture(c);
  return floorGlowTexture;
}

export default function PhotoCarousel({
  items,
  focusIndex,
  autoSpin = 0,
  hiddenIds,
  onFrontRect,
  onSelect,
  accent,
  pointerParallax = true,
  framing = 'hero',
  radius,
  className,
  nudge,
}: PhotoCarouselProps) {
  const [failed, setFailed] = useState(false);
  const aliveRef = useRef(true);
  const restoreTimer = useRef<number | undefined>(undefined);

  /**
   * Context loss on a six-hour wall is survivable, and treating it as fatal is
   * worse than the loss: a browser reclaiming a context fires `lost` and then
   * `restored` a moment later, and React StrictMode's dev remount fires `lost`
   * during teardown. Marking the view dead on the first `lost` therefore killed
   * a carousel that was about to be perfectly fine.
   *
   * So: preventDefault (which is what permits restoration at all), wait, and
   * only fall back to the parent's DOM view if nothing comes back. Losses
   * arriving after unmount are ignored outright.
   */
  const onCreated = useCallback(({ gl }: { gl: THREE.WebGLRenderer }) => {
    const el = gl.domElement;
    el.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (!aliveRef.current) return;
      window.clearTimeout(restoreTimer.current);
      restoreTimer.current = window.setTimeout(() => {
        if (aliveRef.current) setFailed(true);
      }, 4000);
    });
    el.addEventListener('webglcontextrestored', () => {
      window.clearTimeout(restoreTimer.current);
      if (aliveRef.current) setFailed(false);
    });
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    if (!hasWebGL()) setFailed(true);
    return () => {
      aliveRef.current = false;
      window.clearTimeout(restoreTimer.current);
    };
  }, []);

  const ringAccent = useMemo(() => {
    if (accent) return safeThreeColor(accent, FALLBACK_ACCENT);
    if (typeof window === 'undefined') return FALLBACK_ACCENT;
    const v = getComputedStyle(document.documentElement).getPropertyValue('--color-accent');
    return safeThreeColor(v, FALLBACK_ACCENT);
  }, [accent]);

  // <Framing> computes where the camera aims and the ring's pointer parallax
  // has to keep aiming at the same place, so the value is owned here — in a
  // ref, because it changes with layout and must not re-render the ring.
  const aimY = useRef(RING_LIFT);
  const cameraY = useRef(CAMERA_HEIGHT);
  const handleAim = useCallback((y: number, camY: number) => {
    aimY.current = y;
    cameraY.current = camY;
  }, []);
  const stage = framing === 'stage';

  // The same gap ringSlotsFor counted with, so the ring is exactly as wide as
  // the slot count assumed.
  const ringRadius = radius ?? ringRadiusForCount(items.length, CARD_W, stage ? STAGE_GAP : DEFAULT_GAP);

  if (failed || items.length === 0) return null;

  return (
    <div className={className}>
      <Canvas
        dpr={[1, 1.5]}
        camera={{
          position: [0, CAMERA_HEIGHT, ringRadius + cameraDistanceForCard(CARD_H, CAMERA_FOV)],
          fov: CAMERA_FOV, near: 0.1, far: 100,
        }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={onCreated}
        style={{ width: '100%', height: '100%' }}
      >
        <ambientLight intensity={1.4} />
        <Framing radius={ringRadius} framing={framing} onAim={handleAim} />
        <Floor accent={ringAccent} radius={ringRadius} glow={stage} />
        <Ring
          items={items}
          focusIndex={focusIndex}
          autoSpin={autoSpin}
          hiddenIds={hiddenIds}
          onFrontRect={onFrontRect}
          onSelect={onSelect}
          radius={ringRadius}
          pointerParallax={pointerParallax}
          aimY={aimY}
          cameraY={cameraY}
          reflect={stage}
          nudge={nudge}
        />
      </Canvas>
    </div>
  );
}
