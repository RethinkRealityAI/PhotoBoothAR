/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The Pop-up card's 3D scene — lazy-loaded by PopupCard.tsx, so cards in any
 * other style never download it.
 *
 * A folded card stands on a softly lit table. Closed, it shows its cover (the
 * design's gate art and the card's title). Opening swings the cover round on
 * its crease to a shallow V (lib/popupCard.ts OPEN_ANGLE_DEG) and, as it
 * goes, the pop-up rises from the fold: the design's scene in a gilt arch,
 * its cut-out pair in front, and the title on a ribbon banner. Every
 * signature is painted on the inside panels (popupPaint.ts); tapping one
 * selects that contribution.
 *
 * Geometry (world units, the card 1 wide and 1.4 tall per panel): the crease
 * is the vertical line x = 0, z = 0; the right panel stays put, the cover
 * (left panel) pivots on the crease. Open, the whole card turns so both
 * panels lean in by the same few degrees, like a book standing open.
 *
 * Camera: framed per viewport so the closed card or the whole open spread
 * fills the space between the overlay's title and pager; a drag turns the
 * view a little for depth and springs back. Reduced motion snaps the fold
 * and drops the drift.
 *
 * Disposal: every canvas texture is released when replaced or on unmount.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { CardViewContribution } from '../../../lib/cards';
import { designAssets, type CardDesign } from '../../../lib/cardDesigns';
import {
  OPEN_ANGLE_DEG,
  popupLift,
  spreadCount,
  spreadPlacements,
} from '../../../lib/popupCard';
import {
  loadImage,
  loadSignFonts,
  paintArch,
  paintBack,
  paintBanner,
  paintCover,
  paintInside,
  type ImageBag,
} from './popupPaint';

const W = 1;
const H = 1.4;
const FOV = 36;

export interface PopupSceneProps {
  design: CardDesign;
  title: string;
  recipient: string | null;
  contributions: readonly CardViewContribution[];
  open: boolean;
  spread: number;
  focus: number | null;
  showpiece: boolean;
  reducedMotion: boolean;
  fontDisplay: string;
  fontText: string;
  /** Tap on a signature (contribution index). */
  onSelect: (i: number) => void;
  /** WebGL died and did not come back. */
  onFail: () => void;
}

/* ------------------------------------------------------------------ */
/* Textures                                                            */
/* ------------------------------------------------------------------ */

function useCanvasTexture(make: () => HTMLCanvasElement | null, deps: unknown[]): THREE.CanvasTexture | null {
  const [tex, setTex] = useState<THREE.CanvasTexture | null>(null);
  useEffect(() => {
    const c = make();
    if (!c) return;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    setTex(t);
    return () => t.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return tex;
}

/** Design images + every photo and drawn signature the card shows. */
function useImages(design: CardDesign, contributions: readonly CardViewContribution[]) {
  const assets = designAssets(design.id);
  const [design_, setDesign] = useState<{ gate: HTMLImageElement | null; back: HTMLImageElement | null; mid: HTMLImageElement | null } | null>(null);
  const [bag, setBag] = useState<ImageBag>(new Map());
  const [fontsOk, setFontsOk] = useState(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([loadImage(assets.gate), loadImage(assets.back), loadImage(assets.mid)]).then(([gate, back, mid]) => {
      if (alive) setDesign({ gate, back, mid });
    });
    return () => {
      alive = false;
    };
  }, [assets.gate, assets.back, assets.mid]);

  useEffect(() => {
    let alive = true;
    void loadSignFonts(contributions).then(() => alive && setFontsOk(true));
    const urls = new Set<string>();
    for (const c of contributions) {
      if (c.mediaType === 'photo' && c.url) urls.add(c.url);
      if (c.inkUrl) urls.add(c.inkUrl);
    }
    void Promise.all([...urls].map(async (u) => [u, await loadImage(u)] as const)).then((pairs) => {
      if (!alive) return;
      const m = new Map<string, HTMLImageElement>();
      for (const [u, img] of pairs) if (img) m.set(u, img);
      setBag(m);
    });
    return () => {
      alive = false;
    };
  }, [contributions]);

  return { design: design_, bag, fontsOk };
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

function PaperMaterial({ map }: { map: THREE.Texture | null }) {
  // Keyed on the texture: three.js compiles a material once, so a map that
  // arrives after the first frame would never show without a fresh material.
  return (
    <meshStandardMaterial
      key={map?.uuid ?? 'none'}
      map={map ?? undefined}
      color={map ? '#ffffff' : '#F4ECDD'}
      roughness={0.86}
      metalness={0}
    />
  );
}

function World(props: PopupSceneProps) {
  const { design, contributions, open, spread, focus, showpiece, reducedMotion, onSelect } = props;
  const { camera, size, gl } = useThree();
  const { design: art, bag, fontsOk } = useImages(design, contributions);
  const spreads = spreadCount(contributions.length);

  // Paint once the faces are ready (a fallback face would flash otherwise).
  const coverTex = useCanvasTexture(
    () =>
      art
        ? paintCover({
            gate: art.gate,
            design,
            title: props.title,
            recipient: props.recipient,
            fontDisplay: props.fontDisplay,
            fontText: props.fontText,
          })
        : null,
    [art, design, props.title, props.recipient, props.fontDisplay, props.fontText],
  );
  const insideSpec = { contributions, spread, focus, design, showpiece, images: bag, fontText: props.fontText, spreads };
  const leftTex = useCanvasTexture(
    () => (fontsOk ? paintInside({ ...insideSpec, side: 'left' }) : null),
    [fontsOk, contributions, spread, focus, design, showpiece, bag, spreads],
  );
  const rightTex = useCanvasTexture(
    () => (fontsOk ? paintInside({ ...insideSpec, side: 'right' }) : null),
    [fontsOk, contributions, spread, focus, design, showpiece, bag, spreads],
  );
  const backTex = useCanvasTexture(() => paintBack(design, true), [design]);
  const archTex = useCanvasTexture(() => (art ? paintArch(art.back, design) : null), [art, design]);
  const bannerTex = useCanvasTexture(
    () => paintBanner({ title: props.recipient ? `${props.recipient}` : props.title, design, fontDisplay: props.fontDisplay }),
    [props.title, props.recipient, design, props.fontDisplay],
  );
  const midTex = useMemo(() => {
    if (!art?.mid) return null;
    const t = new THREE.Texture(art.mid);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }, [art]);
  const midTexFlip = useMemo(() => {
    if (!midTex) return null;
    const t = midTex.clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.x = -1;
    t.needsUpdate = true;
    return t;
  }, [midTex]);
  useEffect(() => () => {
    midTex?.dispose();
    midTexFlip?.dispose();
  }, [midTex, midTexFlip]);

  const tableTex = useCanvasTexture(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    g.addColorStop(0, `rgba(${design.palette.accentRgb}, 0.22)`);
    g.addColorStop(0.5, `rgba(${design.palette.accentRgb}, 0.06)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = design.palette.bg;
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    return c;
  }, [design]);

  // Context loss → the overlay falls back to Storybook.
  useEffect(() => {
    const el = gl.domElement;
    let t = 0;
    const lost = (e: Event) => {
      e.preventDefault();
      t = window.setTimeout(props.onFail, 2500);
    };
    const restored = () => window.clearTimeout(t);
    el.addEventListener('webglcontextlost', lost);
    el.addEventListener('webglcontextrestored', restored);
    return () => {
      window.clearTimeout(t);
      el.removeEventListener('webglcontextlost', lost);
      el.removeEventListener('webglcontextrestored', restored);
    };
  }, [gl, props.onFail]);

  /* ── Animation state ─────────────────────────────────────────────── */
  const root = useRef<THREE.Group>(null);
  const cover = useRef<THREE.Group>(null);
  const layers = useRef<(THREE.Group | null)[]>([]);
  const prog = useRef(open ? 1 : 0);
  const drag = useRef({ active: false, x: 0, yaw: 0, goal: 0 });
  const look = useRef(new THREE.Vector3());
  const leftPanel = useRef<THREE.Mesh>(null);
  const rightPanel = useRef<THREE.Mesh>(null);
  const panelPos = useRef(new THREE.Vector3());
  // Eased 0..1: how far the camera has moved in on the focused panel.
  const zoom = useRef(0);
  const zoomX = useRef(0);
  const focusPanel = useMemo(() => {
    if (focus === null) return null;
    const ids = contributions.map((c) => c.id);
    return spreadPlacements(ids, spread).find((pl) => pl.index === focus)?.panel ?? null;
  }, [focus, contributions, spread]);

  useFrame((state, dt) => {
    const goal = open ? 1 : 0;
    if (reducedMotion) prog.current = goal;
    else {
      // Critically damped-ish ease: quick to start, soft to land.
      const k = 1 - Math.exp(-dt * (open ? 2.6 : 3.4));
      prog.current += (goal - prog.current) * k;
      if (Math.abs(goal - prog.current) < 0.0005) prog.current = goal;
    }
    const p = prog.current;
    const openDeg = p * OPEN_ANGLE_DEG;
    const lean = ((180 - OPEN_ANGLE_DEG) / 2) * p;
    if (root.current) root.current.rotation.y = THREE.MathUtils.degToRad(-lean);
    if (cover.current) cover.current.rotation.y = Math.PI - THREE.MathUtils.degToRad(openDeg);
    const lift = popupLift(openDeg);
    layers.current.forEach((g, i) => {
      if (!g) return;
      // Each layer springs a beat after the one behind it.
      const li = Math.max(0, Math.min(1, (lift - i * 0.08) / (1 - i * 0.08)));
      g.rotation.x = -(1 - li) * (Math.PI / 2) * 0.98;
      g.visible = li > 0.02;
    });

    // Camera: frame the closed card (centred on its cover) or the open spread.
    const aspect = size.width / Math.max(1, size.height);
    const vfov = THREE.MathUtils.degToRad(FOV);
    // On a tall screen the whole open spread reads too small, so the camera
    // moves in on the panel holding the lit signature, like reading a card
    // one side at a time. Wide screens keep the whole spread.
    const zoomGoal = aspect < 0.9 && focusPanel !== null && p > 0.5 ? 1 : 0;
    const zk = reducedMotion ? 1 : 1 - Math.exp(-dt * 3);
    zoom.current += (zoomGoal - zoom.current) * zk;
    const panelMesh = focusPanel === 'left' ? leftPanel.current : focusPanel === 'right' ? rightPanel.current : null;
    if (panelMesh) {
      panelMesh.getWorldPosition(panelPos.current);
      zoomX.current += (panelPos.current.x - zoomX.current) * zk;
    }
    const z = zoom.current;
    const spanW = THREE.MathUtils.lerp(THREE.MathUtils.lerp(W * 1.22, W * 2.16, p), W * 1.2, z);
    // Open, the frame keeps room below the card for the overlay's name chip
    // and pager, so they never sit over the pop-up's banner.
    const spanH = THREE.MathUtils.lerp(H * 1.2, H * 1.42, p);
    const distH = spanH / 2 / Math.tan(vfov / 2);
    const distW = spanW / 2 / (Math.tan(vfov / 2) * aspect);
    const dist = Math.max(distH, distW);
    const tx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(W / 2, 0, p), zoomX.current, z);
    // Drag turns the view; it springs back when let go.
    const d = drag.current;
    if (!d.active) d.goal *= reducedMotion ? 0 : Math.exp(-dt * 2.2);
    d.yaw += (d.goal - d.yaw) * (1 - Math.exp(-dt * 8));
    const idle = reducedMotion ? 0 : Math.sin(state.clock.elapsedTime * 0.35) * 0.035 * p;
    const yaw = d.yaw + idle;
    look.current.set(tx, 0.02 - 0.17 * p, 0.12 * p);
    camera.position.set(tx + Math.sin(yaw) * dist, 0.18 - 0.07 * p, Math.cos(yaw) * dist + 0.12 * p);
    camera.lookAt(look.current);
  });

  /* ── Hit-testing on the inside panels ────────────────────────────── */
  const pick = (side: 'left' | 'right') => (e: ThreeEvent<MouseEvent>) => {
    if (!e.uv || prog.current < 0.85) return;
    e.stopPropagation();
    const u = side === 'left' ? 1 - e.uv.x : e.uv.x;
    const v = e.uv.y;
    const ids = contributions.map((c) => c.id);
    const placements = spreadPlacements(ids, spread).filter((pl) => pl.panel === side);
    // Generous targets: a slot plus a margin, nearest centre wins.
    let best: { i: number; d: number } | null = null;
    for (const pl of placements) {
      const s = pl.slot;
      const pad = 0.03;
      if (u < s.u0 - pad || u > s.u1 + pad || v < s.v0 - pad || v > s.v1 + pad) continue;
      const d = Math.hypot(u - (s.u0 + s.u1) / 2, v - (s.v0 + s.v1) / 2);
      if (!best || d < best.d) best = { i: pl.index, d };
    }
    if (best) onSelect(best.i);
  };

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    drag.current.active = true;
    drag.current.x = e.clientX;
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d.active) return;
      d.goal = THREE.MathUtils.clamp(d.goal + ((e.clientX - d.x) / Math.max(320, size.width)) * 0.9, -0.32, 0.32);
      d.x = e.clientX;
    };
    const up = () => {
      drag.current.active = false;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [size.width]);

  const midPlace = design.mid.placement;
  const midH = H * 0.4;
  const midW = midTex ? (midH * (art?.mid?.width ?? 2)) / (art?.mid?.height ?? 3) : midH * 0.66;
  const archW = W * 0.92;
  const archH = archW / 1.5;

  return (
    <>
      <color attach="background" args={[design.palette.bg]} />
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#fff6e6', design.palette.bg, 0.45]} />
      <directionalLight
        position={[1.6, 2.6, 2.4]}
        intensity={1.5}
        color="#fff3dc"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-2}
        shadow-camera-right={2}
        shadow-camera-top={2}
        shadow-camera-bottom={-2}
        shadow-bias={-0.0004}
      />
      <pointLight position={[0, 0.2, 0.9]} intensity={0.6} color={design.palette.glow} distance={3} />

      {/* The table */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -H / 2, 0]} receiveShadow onPointerDown={onDown}>
        <planeGeometry args={[12, 12]} />
        <meshStandardMaterial key={tableTex?.uuid ?? 'none'} map={tableTex ?? undefined} color={tableTex ? '#ffffff' : design.palette.bg} roughness={0.95} />
      </mesh>

      {/* The card */}
      <group ref={root} onPointerDown={onDown}>
        {/* Right panel (stays put) */}
        <mesh ref={rightPanel} position={[W / 2, 0, 0]} castShadow receiveShadow onClick={pick('right')}>
          <planeGeometry args={[W, H]} />
          <PaperMaterial map={rightTex} />
        </mesh>
        <mesh position={[W / 2, 0, -0.002]} rotation-y={Math.PI}>
          <planeGeometry args={[W, H]} />
          <PaperMaterial map={backTex} />
        </mesh>
        {/* Cover (pivots on the crease) */}
        <group ref={cover} position={[0, 0, 0.006]}>
          <mesh ref={leftPanel} position={[-W / 2, 0, 0]} castShadow receiveShadow onClick={pick('left')}>
            <planeGeometry args={[W, H]} />
            <PaperMaterial map={leftTex} />
          </mesh>
          <mesh position={[-W / 2, 0, -0.003]} rotation-y={Math.PI} castShadow>
            <planeGeometry args={[W, H]} />
            <PaperMaterial map={coverTex} />
          </mesh>
        </group>
      </group>

      {/* The pop-up: layers hinge at the table and stand as the card opens */}
      <group position={[0, -H / 2, 0]}>
        <group ref={(g) => { layers.current[0] = g; }} position={[0, 0, 0.13]}>
          <mesh position={[0, archH / 2, 0]} castShadow receiveShadow>
            <planeGeometry args={[archW, archH]} />
            <meshStandardMaterial key={archTex?.uuid ?? 'none'} map={archTex ?? undefined} transparent alphaTest={0.05} roughness={0.8} side={THREE.DoubleSide} />
          </mesh>
          {midPlace === 'top' && midTex && midTexFlip && (
            <>
              <mesh position={[-archW * 0.34, archH * 0.78, 0.03]} castShadow>
                <planeGeometry args={[midW * 0.7, midH * 0.7]} />
                <meshStandardMaterial map={midTex} transparent alphaTest={0.1} side={THREE.DoubleSide} />
              </mesh>
              <mesh position={[archW * 0.34, archH * 0.78, 0.03]} castShadow>
                <planeGeometry args={[midW * 0.7, midH * 0.7]} />
                <meshStandardMaterial map={midTexFlip} transparent alphaTest={0.1} side={THREE.DoubleSide} />
              </mesh>
            </>
          )}
        </group>
        {midPlace === 'bottom' && midTex && midTexFlip && (
          <group ref={(g) => { layers.current[1] = g; }} position={[0, 0, 0.26]}>
            <mesh position={[-archW * 0.36, midH / 2, 0]} castShadow>
              <planeGeometry args={[midW, midH]} />
              <meshStandardMaterial map={midTex} transparent alphaTest={0.1} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[archW * 0.36, midH / 2, 0]} castShadow>
              <planeGeometry args={[midW, midH]} />
              <meshStandardMaterial map={midTexFlip} transparent alphaTest={0.1} side={THREE.DoubleSide} />
            </mesh>
          </group>
        )}
        <group ref={(g) => { layers.current[2] = g; }} position={[0, 0, 0.38]}>
          <mesh position={[0, H * 0.075, 0]} castShadow>
            <planeGeometry args={[W * 0.72, W * 0.72 * 0.22]} />
            <meshStandardMaterial key={bannerTex?.uuid ?? 'none'} map={bannerTex ?? undefined} transparent alphaTest={0.05} roughness={0.55} metalness={0.15} side={THREE.DoubleSide} />
          </mesh>
        </group>
      </group>

      <Sparkles design={design} reducedMotion={reducedMotion} />
    </>
  );
}

/** A few motes in the design's motif colours drifting up through the light. */
function Sparkles({ design, reducedMotion }: { design: CardDesign; reducedMotion: boolean }) {
  const ref = useRef<THREE.Points>(null);
  const { geo, speeds } = useMemo(() => {
    const n = 90;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const sp = new Float32Array(n);
    let s = 42;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const colors = design.motif.colors.map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (rnd() - 0.5) * 3.2;
      pos[i * 3 + 1] = (rnd() - 0.5) * 2.2;
      pos[i * 3 + 2] = (rnd() - 0.3) * 1.6;
      const c = colors[i % colors.length];
      col.set([c.r, c.g, c.b], i * 3);
      sp[i] = 0.03 + rnd() * 0.06;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return { geo: g, speeds: sp };
  }, [design]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame((_, dt) => {
    if (reducedMotion || !ref.current) return;
    const a = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < speeds.length; i++) {
      let y = a.getY(i) + speeds[i] * dt;
      if (y > 1.2) y = -1.1;
      a.setY(i, y);
    }
    a.needsUpdate = true;
  });
  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial size={0.018} vertexColors transparent opacity={0.8} depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

export default function PopupScene(props: PopupSceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ fov: FOV, near: 0.05, far: 30, position: [0.5, 0.2, 4] }}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        gl.shadowMap.type = THREE.PCFSoftShadowMap;
      }}
      style={{ touchAction: 'pan-y' }}
    >
      <World {...props} />
    </Canvas>
  );
}
