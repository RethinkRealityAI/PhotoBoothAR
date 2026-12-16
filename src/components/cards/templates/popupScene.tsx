/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The Pop-up card's 3D scene — lazy-loaded by PopupCard.tsx, so cards in any
 * other style never download it.
 *
 * A theatre pop-up card on a softly lit table. Closed, it lies flat showing
 * its cover. Opening lifts the wall page on its back hinge, and the stage
 * stands up with it, mechanically: every paper layer (backdrop, curtain
 * wings, gilt proscenium, cut-outs, name banner, footlights) is hinged to the
 * floor and held parallel to the wall by tabs, a parallelogram fold, and a
 * gift box glued to the proscenium shears from flat to square. The wall
 * springs a few degrees past upright and settles (lib/popupCard.ts
 * openPose), so the whole stage shudders into place together, and a burst of
 * sparks goes up as it lands. Signatures sit on the wall either side of the
 * stage (popupPaint.ts paintInside); tapping one selects that contribution.
 *
 * Camera: looks down on the closed card, then levels out to the stage. Wide
 * screens frame the whole card; phones frame the stage, hold, then ease in to
 * the panel holding the lit signature. A drag turns the view a little and
 * springs back. Reduced motion snaps open and drops the drift.
 *
 * Disposal: every canvas texture is released when replaced or on unmount.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { CardViewContribution } from '../../../lib/cards';
import { designAssets, type CardDesign } from '../../../lib/cardDesigns';
import {
  CLOSE_SPEED,
  liftPeakSeconds,
  MAX_STEP_SECONDS,
  OPEN_HOLD_SECONDS,
  OPEN_SECONDS,
  openPose,
  spreadCount,
  spreadPlacements,
} from '../../../lib/popupCard';
import {
  loadImage,
  loadSignFonts,
  paintBackdrop,
  paintBannerStand,
  paintBow,
  paintCover,
  paintFloor,
  paintFootlights,
  paintGift,
  paintInside,
  paintNight,
  paintProscenium,
  paintStar,
  paintWings,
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

/* Card geometry (world units). The card lies on the table: its floor page is
 * flat and its wall page hinges up on the back edge. Signature panels sit on
 * the wall either side of the stage; the stage itself is a diorama of paper
 * layers, each hinged to the floor and held parallel to the wall by a tab
 * (a parallelogram fold), so the wall rising is what stands them up. */
const STAGE_W = 1.1;
const CARD_W = 2 * W + STAGE_W;
const DEPTH = H;
const PANEL_X = STAGE_W / 2 + W / 2;
/** Floor-hinged stage layers: hinge distance from the wall, size, tab height. */
const LAYER = {
  backdrop: { d: 0.1, w: 1.0, h: 1.18 },
  wings: { d: 0.26, w: 1.08, h: 1.12 },
  arch: { d: 0.44, w: 1.1, h: 0.95 },
  cutouts: { d: 0.66, h: 0.5 },
  banner: { d: 0.98, w: 0.86, h: 0.32 },
  lights: { d: 1.2, w: 1.0, h: 0.09 },
} as const;
const BOX = { d0: LAYER.arch.d, d1: 0.78, w: 0.34, h: 0.22 };

function useTex(make: () => HTMLCanvasElement | null, deps: unknown[]) {
  return useCanvasTexture(make, deps);
}

/** A white silhouette of a cut-out's texture: the plain back of the paper. */
function useSilhouette(map: THREE.Texture | null): THREE.Texture | null {
  const tex = useMemo(() => {
    const img = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
    if (!img || !img.width) return null;
    const c = document.createElement('canvas');
    // Small is plenty for a blank back.
    const k = Math.min(1, 512 / img.width);
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [map]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

/** A flat paper piece: printed on the front, plain card on the back, cut out by its texture's alpha. */
function Paper({ map, w, h, y, x = 0, z = 0, back = '#EFE4CF' }: { map: THREE.Texture | null; w: number; h: number; y: number; x?: number; z?: number; back?: string }) {
  const sil = useSilhouette(map);
  return (
    <group position={[x, y, z]}>
      <mesh castShadow receiveShadow>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial key={map?.uuid ?? 'none'} map={map ?? undefined} transparent alphaTest={0.06} roughness={0.82} side={THREE.FrontSide} />
      </mesh>
      <mesh rotation-y={Math.PI} position={[0, 0, -0.001]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial key={`b${sil?.uuid ?? 'none'}`} color={back} map={sil ?? undefined} transparent alphaTest={0.06} roughness={0.9} visible={!!sil} />
      </mesh>
    </group>
  );
}

function World(props: PopupSceneProps) {
  const { design, contributions, open, spread, focus, showpiece, reducedMotion, onSelect } = props;
  const { camera, size, gl } = useThree();
  const { design: art, bag, fontsOk } = useImages(design, contributions);
  const spreads = spreadCount(contributions.length);

  const coverTex = useTex(
    () =>
      art
        ? paintCover({
            gate: art.gate,
            design,
            title: props.title,
            recipient: props.recipient,
            fontDisplay: props.fontDisplay,
            fontText: props.fontText,
            width: 2048,
            height: Math.round((2048 * H) / CARD_W),
          })
        : null,
    [art, design, props.title, props.recipient, props.fontDisplay, props.fontText],
  );
  const insideSpec = { contributions, spread, focus, design, showpiece, images: bag, fontText: props.fontText, spreads };
  const leftTex = useTex(() => (fontsOk ? paintInside({ ...insideSpec, side: 'left' }) : null), [fontsOk, contributions, spread, focus, design, showpiece, bag, spreads]);
  const rightTex = useTex(() => (fontsOk ? paintInside({ ...insideSpec, side: 'right' }) : null), [fontsOk, contributions, spread, focus, design, showpiece, bag, spreads]);
  const nightTex = useTex(() => paintNight(design), [design]);
  const floorTex = useTex(() => paintFloor(design, STAGE_W / CARD_W), [design]);
  const backdropTex = useTex(() => (art ? paintBackdrop(art.back, design) : null), [art, design]);
  const wingsTex = useTex(() => paintWings(design), [design]);
  const plaque = props.recipient?.trim() || props.title;
  const archTex = useTex(() => paintProscenium({ design, plaque, fontDisplay: props.fontDisplay }), [design, plaque, props.fontDisplay]);
  const bannerTex = useTex(
    () => paintBannerStand({ title: props.title || plaque, design, fontDisplay: props.fontDisplay }),
    [props.title, plaque, design, props.fontDisplay],
  );
  const lightsTex = useTex(() => paintFootlights(design), [design]);
  const giftFront = useTex(() => paintGift(design, 'front'), [design]);
  const giftTop = useTex(() => paintGift(design, 'top'), [design]);
  const giftSide = useTex(() => paintGift(design, 'side'), [design]);
  const bowTex = useTex(() => paintBow(design), [design]);
  const starTexs = [
    useTex(() => paintStar(design, 0), [design]),
    useTex(() => paintStar(design, 1), [design]),
    useTex(() => paintStar(design, 2), [design]),
  ];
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
  const tableTex = useTex(() => {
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
  const wall = useRef<THREE.Group>(null);
  const layerRefs = useRef<Record<string, THREE.Group | null>>({});
  const tabRefs = useRef<(THREE.Mesh | null)[]>([]);
  const box = useRef<{ front: THREE.Group | null; top: THREE.Mesh | null; sides: (THREE.Mesh | null)[] }>({ front: null, top: null, sides: [] });
  const ornaments = useRef<(THREE.Group | null)[]>([]);
  const clock = useRef(open ? OPEN_SECONDS : 0);
  const prog = useRef(open ? 1 : 0);
  const openFor = useRef(open ? OPEN_HOLD_SECONDS : 0);
  const burstAt = useRef(-1);
  const drag = useRef({ active: false, x: 0, yaw: 0, goal: 0 });
  const look = useRef(new THREE.Vector3());
  const leftPanel = useRef<THREE.Mesh>(null);
  const rightPanel = useRef<THREE.Mesh>(null);
  const zoom = useRef(0);
  const zoomX = useRef(0);
  const focusPanel = useMemo(() => {
    if (focus === null) return null;
    const ids = contributions.map((c) => c.id);
    return spreadPlacements(ids, spread).find((pl) => pl.index === focus)?.panel ?? null;
  }, [focus, contributions, spread]);

  const sideGeo = useMemo(() => [0, 1].map(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  }), []);
  useEffect(() => () => sideGeo.forEach((g) => g.dispose()), [sideGeo]);

  /** Tabs: [layer key, x, tab height as a fraction of the layer, hinge d of the piece it glues to]. */
  const TABS: readonly [keyof typeof LAYER, number, number, number][] = [
    ['wings', -0.5, 0.92, 0],
    ['wings', 0.5, 0.92, 0],
    ['arch', -0.5, 0.6, LAYER.wings.d],
    ['arch', 0.5, 0.6, LAYER.wings.d],
    ['banner', -0.4, 0.4, LAYER.arch.d],
    ['banner', 0.4, 0.4, LAYER.arch.d],
  ];
  const ORN = [
    { x: -0.26, len: 0.2 },
    { x: -0.1, len: 0.3 },
    { x: 0.08, len: 0.24 },
    { x: 0.24, len: 0.32 },
  ];

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, MAX_STEP_SECONDS);
    const before = clock.current;
    if (reducedMotion) clock.current = open ? OPEN_SECONDS : 0;
    else clock.current = THREE.MathUtils.clamp(clock.current + (open ? dt : -dt * CLOSE_SPEED), 0, OPEN_SECONDS);
    const pose = openPose(clock.current, 1);
    // The wall swings up with the fold, then springs a few degrees past
    // upright and settles; every layer is tied to it, so the whole stage
    // shudders into place together like paper.
    const spring = pose.lift[0];
    const alpha = THREE.MathUtils.degToRad(Math.min(1, pose.fold) * 82 + spring * 8);
    prog.current = Math.min(1, pose.fold);
    openFor.current = pose.done && open ? openFor.current + dt : 0;
    const peak = liftPeakSeconds(0);
    if (open && !reducedMotion && before < peak && clock.current >= peak) burstAt.current = state.clock.elapsedTime;

    const sa = Math.sin(alpha);
    const ca = Math.cos(alpha);
    const rx = Math.PI / 2 - alpha;
    if (wall.current) wall.current.rotation.x = rx;
    for (const g of Object.values(layerRefs.current)) if (g) g.rotation.x = rx;
    // Tabs: horizontal strips from a layer back to the piece behind it.
    TABS.forEach(([key, xf, hf, dBack], i) => {
      const m = tabRefs.current[i];
      const L = LAYER[key];
      if (!m) return;
      const s = L.h * hf;
      const y = s * sa;
      const zf = L.d + s * ca;
      const zb = dBack + s * ca;
      m.position.set(('w' in L ? L.w : 1) * xf * 0.94, y, (zf + zb) / 2);
      m.scale.set(1, Math.max(0.001, zf - zb), 1);
      m.visible = sa > 0.05;
    });
    // The gift box: front hinged on the floor, lid and sides shear from flat
    // to square as the wall rises.
    const b = box.current;
    if (b.front) b.front.rotation.x = rx;
    if (b.top) {
      b.top.position.set(0, BOX.h * sa + 0.001, (BOX.d0 + BOX.d1) / 2 + BOX.h * ca);
      b.top.visible = sa > 0.05;
    }
    sideGeo.forEach((g, i) => {
      const x = (i ? 1 : -1) * (BOX.w / 2);
      const a = g.getAttribute('position') as THREE.BufferAttribute;
      a.setXYZ(0, x, 0, BOX.d0);
      a.setXYZ(1, x, 0, BOX.d1);
      a.setXYZ(2, x, BOX.h * sa, BOX.d1 + BOX.h * ca);
      a.setXYZ(3, x, BOX.h * sa, BOX.d0 + BOX.h * ca);
      a.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    });
    // Ornaments hang from the valance on threads and swing as it rises.
    const t = state.clock.elapsedTime;
    ORN.forEach((o, i) => {
      const g = ornaments.current[i];
      if (!g) return;
      const top = LAYER.wings.h * 0.86;
      g.position.set(o.x, top * sa, LAYER.wings.d + top * ca);
      const settle = pose.done ? 0.05 : 0.22;
      g.rotation.z = reducedMotion ? 0 : Math.sin(t * (1.6 + i * 0.3) + i) * settle * (1 - Math.abs(spring - 1));
      g.rotation.x = reducedMotion ? 0 : Math.sin(t * 1.1 + i * 2) * 0.12;
      g.visible = sa > 0.5;
    });

    // Camera.
    const aspect = size.width / Math.max(1, size.height);
    const vfov = THREE.MathUtils.degToRad(FOV);
    const tall = aspect < 0.9;
    const zoomGoal = tall && focusPanel !== null && openFor.current >= OPEN_HOLD_SECONDS ? 1 : 0;
    const zk = reducedMotion ? 1 : 1 - Math.exp(-dt * 2.2);
    zoom.current += (zoomGoal - zoom.current) * zk;
    const panelMesh = focusPanel === 'left' ? leftPanel.current : focusPanel === 'right' ? rightPanel.current : null;
    if (panelMesh) zoomX.current += ((focusPanel === 'left' ? -PANEL_X : PANEL_X) - zoomX.current) * zk;
    const p = prog.current;
    const z = zoom.current;
    // Open: a phone frames the stage first, a wide screen the whole card.
    const openW = tall ? STAGE_W * 1.35 : CARD_W * 1.06;
    // Closed, a phone frames the cover's middle (its title); the edges may crop.
    const closedW = tall ? CARD_W * 0.62 : CARD_W * 1.04;
    const spanW = THREE.MathUtils.lerp(THREE.MathUtils.lerp(closedW, openW, p), W * 1.15, z);
    // Open, the frame leaves room under the stage for the overlay's chip and pager.
    const spanH = THREE.MathUtils.lerp(THREE.MathUtils.lerp(DEPTH * 1.5, H * 1.8, p), H * 1.25, z);
    const distH = spanH / 2 / Math.tan(vfov / 2);
    const distW = spanW / 2 / (Math.tan(vfov / 2) * aspect);
    const dist = Math.max(distH, distW);
    const tx = THREE.MathUtils.lerp(0, zoomX.current, z);
    const ty = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0, H * 0.36, p), H * 0.52, z);
    const tz = THREE.MathUtils.lerp(THREE.MathUtils.lerp(DEPTH * 0.5, 0.55, p), 0.05, z);
    // Elevation: looking down on the closed card, nearly level at the stage.
    const elev = THREE.MathUtils.lerp(THREE.MathUtils.lerp(1.12, 0.24, p), 0.12, z);
    const d = drag.current;
    if (!d.active) d.goal *= reducedMotion ? 0 : Math.exp(-dt * 2.2);
    d.yaw += (d.goal - d.yaw) * (1 - Math.exp(-dt * 8));
    const idle = reducedMotion ? 0 : Math.sin(t * 0.35) * 0.05 * p * (1 - z);
    const yaw = d.yaw + idle;
    look.current.set(tx, ty, tz);
    camera.position.set(
      tx + Math.sin(yaw) * Math.cos(elev) * dist,
      ty + Math.sin(elev) * dist,
      tz + Math.cos(yaw) * Math.cos(elev) * dist,
    );
    camera.lookAt(look.current);
  });

  /* ── Hit-testing on the signature panels ─────────────────────────── */
  const pick = (side: 'left' | 'right') => (e: ThreeEvent<MouseEvent>) => {
    if (!e.uv || prog.current < 0.85) return;
    e.stopPropagation();
    const u = side === 'left' ? 1 - e.uv.x : e.uv.x;
    const v = e.uv.y;
    const ids = contributions.map((c) => c.id);
    const placements = spreadPlacements(ids, spread).filter((pl) => pl.panel === side);
    let best: { i: number; d: number } | null = null;
    for (const pl of placements) {
      const s = pl.slot;
      const pad = 0.03;
      if (u < s.u0 - pad || u > s.u1 + pad || v < s.v0 - pad || v > s.v1 + pad) continue;
      const dd = Math.hypot(u - (s.u0 + s.u1) / 2, v - (s.v0 + s.v1) / 2);
      if (!best || dd < best.d) best = { i: pl.index, d: dd };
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
      d.goal = THREE.MathUtils.clamp(d.goal + ((e.clientX - d.x) / Math.max(320, size.width)) * 0.9, -0.4, 0.4);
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

  const midH = LAYER.cutouts.h;
  const midW = midTex ? (midH * (art?.mid?.width ?? 2)) / (art?.mid?.height ?? 3) : midH * 0.66;
  const layer = (key: string, d: number, i: number) => ({
    ref: (g: THREE.Group | null) => {
      layerRefs.current[key] = g;
    },
    position: [0, 0.003 + i * 0.002, d] as [number, number, number],
  });

  return (
    <>
      <color attach="background" args={[design.palette.bg]} />
      <ambientLight intensity={0.5} />
      <hemisphereLight args={['#fff6e6', design.palette.bg, 0.4]} />
      <directionalLight
        position={[1.4, 3.2, 3]}
        intensity={1.4}
        color="#fff3dc"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-2.2}
        shadow-camera-right={2.2}
        shadow-camera-top={2.2}
        shadow-camera-bottom={-2.2}
        shadow-bias={-0.0004}
      />
      <spotLight position={[0, 1.9, 2.2]} angle={0.42} penumbra={0.7} intensity={9} distance={6} color={design.palette.glow} target-position={[0, 0.3, 0.4]} />
      <pointLight position={[0, 0.12, 1.3]} intensity={0.7} color={design.palette.glow} distance={2} />

      {/* The table */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.001, 0.4]} receiveShadow onPointerDown={onDown}>
        <planeGeometry args={[14, 14]} />
        <meshStandardMaterial key={tableTex?.uuid ?? 'none'} map={tableTex ?? undefined} color={tableTex ? '#ffffff' : design.palette.bg} roughness={0.95} />
      </mesh>

      <group onPointerDown={onDown}>
        {/* Floor page */}
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.001, DEPTH / 2]} receiveShadow>
          <planeGeometry args={[CARD_W, DEPTH]} />
          <PaperMaterial map={floorTex} />
        </mesh>

        {/* Wall page: hinged on the back edge */}
        <group ref={wall} position={[0, 0.012, 0]}>
          <mesh ref={leftPanel} position={[-PANEL_X, H / 2, 0]} receiveShadow onClick={pick('left')}>
            <planeGeometry args={[W, H]} />
            <PaperMaterial map={leftTex} />
          </mesh>
          <mesh ref={rightPanel} position={[PANEL_X, H / 2, 0]} receiveShadow onClick={pick('right')}>
            <planeGeometry args={[W, H]} />
            <PaperMaterial map={rightTex} />
          </mesh>
          <mesh position={[0, H / 2, 0]} receiveShadow>
            <planeGeometry args={[STAGE_W, H]} />
            <PaperMaterial map={nightTex} />
          </mesh>
          <mesh position={[0, H / 2, -0.004]} rotation-x={Math.PI} castShadow>
            <planeGeometry args={[CARD_W, H]} />
            <PaperMaterial map={coverTex} />
          </mesh>
        </group>

        {/* The stage: floor-hinged layers, back to front */}
        <group {...layer('backdrop', LAYER.backdrop.d, 0)}>
          <Paper map={backdropTex} w={LAYER.backdrop.w} h={LAYER.backdrop.h} y={LAYER.backdrop.h / 2} />
        </group>
        <group {...layer('wings', LAYER.wings.d, 1)}>
          <Paper map={wingsTex} w={LAYER.wings.w} h={LAYER.wings.h} y={LAYER.wings.h / 2} />
        </group>
        <group {...layer('arch', LAYER.arch.d, 2)}>
          <Paper map={archTex} w={LAYER.arch.w} h={LAYER.arch.h} y={LAYER.arch.h / 2} />
        </group>
        {midTex && midTexFlip && (
          <group {...layer('cutouts', LAYER.cutouts.d, 3)}>
            <Paper map={midTex} w={midW} h={midH} y={midH / 2} x={-0.36} />
            <Paper map={midTexFlip} w={midW} h={midH} y={midH / 2} x={0.36} />
          </group>
        )}
        <group {...layer('banner', LAYER.banner.d, 4)}>
          <Paper map={bannerTex} w={LAYER.banner.w} h={LAYER.banner.h} y={LAYER.banner.h / 2} />
        </group>
        <group {...layer('lights', LAYER.lights.d, 5)}>
          <Paper map={lightsTex} w={LAYER.lights.w} h={LAYER.lights.h} y={LAYER.lights.h / 2} />
        </group>

        {/* Gift box (a box fold glued to the proscenium) */}
        <group ref={(g) => { box.current.front = g; }} position={[0, 0.004, BOX.d1]}>
          <Paper map={giftFront} w={BOX.w} h={BOX.h} y={BOX.h / 2} />
          <mesh position={[0, BOX.h + 0.05, -0.002]}>
            <planeGeometry args={[0.16, 0.1]} />
            <meshStandardMaterial key={bowTex?.uuid ?? 'none'} map={bowTex ?? undefined} transparent alphaTest={0.1} side={THREE.DoubleSide} />
          </mesh>
        </group>
        <mesh ref={(m) => { box.current.top = m; }} rotation-x={-Math.PI / 2} castShadow receiveShadow>
          <planeGeometry args={[BOX.w, BOX.d1 - BOX.d0]} />
          <meshStandardMaterial key={giftTop?.uuid ?? 'none'} map={giftTop ?? undefined} roughness={0.8} side={THREE.DoubleSide} />
        </mesh>
        {sideGeo.map((g, i) => (
          <mesh key={i} ref={(m) => { box.current.sides[i] = m; }} geometry={g} castShadow>
            <meshStandardMaterial key={giftSide?.uuid ?? 'none'} map={giftSide ?? undefined} roughness={0.85} side={THREE.DoubleSide} />
          </mesh>
        ))}

        {/* Paper tabs that hold each layer to the one behind it */}
        {TABS.map((_, i) => (
          <mesh key={i} ref={(m) => { tabRefs.current[i] = m; }} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[0.05, 1]} />
            <meshStandardMaterial color="#EADBC0" roughness={0.9} side={THREE.DoubleSide} />
          </mesh>
        ))}

        {/* Ornaments on threads */}
        {ORN.map((o, i) => (
          <group key={i} ref={(g) => { ornaments.current[i] = g; }}>
            <mesh position={[0, -o.len / 2, 0.012]}>
              <planeGeometry args={[0.004, o.len]} />
              <meshBasicMaterial color={design.palette.accent} />
            </mesh>
            <mesh position={[0, -o.len - 0.035, 0.012]} castShadow>
              <planeGeometry args={[0.08, 0.08]} />
              <meshStandardMaterial key={starTexs[i % 3]?.uuid ?? 'none'} map={starTexs[i % 3] ?? undefined} transparent alphaTest={0.1} metalness={0.3} roughness={0.4} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))}
      </group>

      <Sparkles design={design} reducedMotion={reducedMotion} />
      <Burst design={design} at={burstAt} origin={[0, LAYER.arch.h * 0.95, LAYER.arch.d + 0.05]} />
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

/** A one-shot shower of motif-coloured sparks thrown up as the arch lands. */
function Burst({ design, at, origin }: { design: CardDesign; at: { current: number }; origin: [number, number, number] }) {
  const ref = useRef<THREE.Points>(null);
  const mat = useRef<THREE.PointsMaterial>(null);
  const { geo, vel } = useMemo(() => {
    const n = 56;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const v = new Float32Array(n * 3);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const colors = [...design.motif.colors, design.palette.glow].map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) {
      // Mostly upward, fanned across the arch's width.
      const a = Math.PI * (0.08 + rnd() * 0.84);
      const sp = 0.55 + rnd() * 0.75;
      v.set([Math.cos(a) * sp, Math.sin(a) * sp, (rnd() - 0.3) * 0.5], i * 3);
      const c = colors[i % colors.length];
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return { geo: g, vel: v };
  }, [design]);
  useEffect(() => () => geo.dispose(), [geo]);
  const LIFE = 1.4;
  useFrame((state) => {
    if (!ref.current || !mat.current) return;
    const age = at.current < 0 ? LIFE : state.clock.elapsedTime - at.current;
    ref.current.visible = age < LIFE;
    if (age >= LIFE) return;
    const a = geo.getAttribute('position') as THREE.BufferAttribute;
    const drag = (1 - Math.exp(-2.4 * age)) / 2.4;
    for (let i = 0; i < vel.length / 3; i++) {
      a.setXYZ(
        i,
        origin[0] + vel[i * 3] * drag,
        origin[1] + vel[i * 3 + 1] * drag - 0.35 * age * age,
        origin[2] + vel[i * 3 + 2] * drag,
      );
    }
    a.needsUpdate = true;
    mat.current.opacity = Math.max(0, 1 - age / LIFE);
  });
  return (
    <points ref={ref} geometry={geo} visible={false}>
      <pointsMaterial ref={mat} size={0.03} vertexColors transparent opacity={1} depthWrite={false} blending={THREE.AdditiveBlending} />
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
