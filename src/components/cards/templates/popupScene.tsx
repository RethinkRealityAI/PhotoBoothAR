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
 * A card whose event has a pop-up KIT (lib/popupKit.ts) builds the same
 * mechanism from that event's own painted pieces instead of the stock
 * theatre: KitStage below. Both stages hand the animation loop one StageSpec
 * (tabs, box, ornaments, sway), so the fold itself is shared.
 *
 * Finish: a band of light crosses the closed cover, and paper confetti is
 * thrown as the stage lands and settles on the card's floor.
 *
 * Disposal: every canvas texture is released when replaced or on unmount.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { CardViewContribution } from '../../../lib/cards';
import { designAssets, type CardDesign } from '../../../lib/cardDesigns';
import { kitImages, kitTabs, type KitLayer, type PopupKit } from '../../../lib/popupKit';
import {
  kitFonts,
  loadKitFonts,
  paintKitBox,
  paintKitCover,
  paintKitFloor,
  paintKitPiece,
  paintKitStar,
  paintKitWall,
  paintSheen,
  type KitFonts,
  type KitWords,
} from './popupKitPaint';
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
  /** The event's own pop-up kit: its painted pieces replace the stock stage. */
  kit?: PopupKit | null;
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
function useImages(design: CardDesign, contributions: readonly CardViewContribution[], wantDesign: boolean) {
  const assets = designAssets(design.id);
  const [design_, setDesign] = useState<{ gate: HTMLImageElement | null; back: HTMLImageElement | null; mid: HTMLImageElement | null } | null>(null);
  const [bag, setBag] = useState<ImageBag>(new Map());
  const [fontsOk, setFontsOk] = useState(false);

  useEffect(() => {
    if (!wantDesign) return;
    let alive = true;
    void Promise.all([loadImage(assets.gate), loadImage(assets.back), loadImage(assets.mid)]).then(([gate, back, mid]) => {
      if (alive) setDesign({ gate, back, mid });
    });
    return () => {
      alive = false;
    };
  }, [wantDesign, assets.gate, assets.back, assets.mid]);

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

/** A kit's art and faces. `ready` only once every image has settled and the
 *  fonts are in, so nothing is painted twice or in a fallback face. An image
 *  that fails to load is simply absent (that piece is left out). */
function useKitArt(kit: PopupKit | null): { images: ImageBag; ready: boolean } {
  const [state, setState] = useState<{ kit: PopupKit | null; images: ImageBag }>({ kit: null, images: new Map() });
  useEffect(() => {
    if (!kit) return;
    let alive = true;
    const urls = kitImages(kit);
    void Promise.all([Promise.all(urls.map(async (u) => [u, await loadImage(u)] as const)), loadKitFonts(kit)]).then(([pairs]) => {
      if (!alive) return;
      const m = new Map<string, HTMLImageElement>();
      for (const [u, img] of pairs) if (img) m.set(u, img);
      setState({ kit, images: m });
    });
    return () => {
      alive = false;
    };
  }, [kit]);
  return { images: state.images, ready: kit !== null && state.kit === kit };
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
/** The wall's hinge sits this far above the floor page, so the folded stage fits under the closed cover. */
const WALL_Y = 0.018;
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
/** Wide screens stay close on the stage this long after it lands, then pull back. */
const STAGE_HOLD_SECONDS = 1.9;
/** Wide screens: the height of the page's controls over the bottom of the open
 *  card (signer chip, hint, pager). The picture is framed in the space above. */
const WIDE_CHROME_PX = 150;

/** What the fold needs to know about a stage, stock or kit. */
interface StageSpec {
  /** Paper tabs: sideways position, height up the layer, the layer's hinge and the hinge of the piece behind. */
  tabs: readonly { x: number; s: number; d: number; backD: number }[];
  box: { d0: number; d1: number; w: number; h: number } | null;
  orn: readonly { x: number; len: number; size: number }[];
  /** Where the ornaments' threads are tied: a layer's hinge and a height up it. */
  ornAt: { d: number; top: number };
  /** Layer key -> radians it rocks on its hinge once open. */
  sway: Readonly<Record<string, number>>;
  burst: [number, number, number];
}

/** Stock tabs: [layer, x as a fraction of its width, height as a fraction, hinge of the piece behind]. */
const STOCK_TABS: readonly [keyof typeof LAYER, number, number, number][] = [
  ['wings', -0.5, 0.92, 0],
  ['wings', 0.5, 0.92, 0],
  ['arch', -0.5, 0.6, LAYER.wings.d],
  ['arch', 0.5, 0.6, LAYER.wings.d],
  ['banner', -0.4, 0.4, LAYER.arch.d],
  ['banner', 0.4, 0.4, LAYER.arch.d],
];
const STOCK_STAGE: StageSpec = {
  tabs: STOCK_TABS.map(([key, xf, hf, backD]) => {
    const L = LAYER[key];
    return { x: ('w' in L ? L.w : 1) * xf * 0.94, s: L.h * hf, d: L.d, backD };
  }),
  box: BOX,
  orn: [
    { x: -0.26, len: 0.2, size: 0.08 },
    { x: -0.1, len: 0.3, size: 0.08 },
    { x: 0.08, len: 0.24, size: 0.08 },
    { x: 0.24, len: 0.32, size: 0.08 },
  ],
  ornAt: { d: LAYER.wings.d, top: LAYER.wings.h * 0.86 },
  sway: {},
  burst: [0, LAYER.arch.h * 0.95, LAYER.arch.d + 0.05],
};

function kitStage(kit: PopupKit): StageSpec {
  const hang = kit.layers[kit.ornamentLayer];
  const sway: Record<string, number> = {};
  kit.layers.forEach((l, i) => {
    if (l.sway > 0) sway[`k${i}`] = l.sway;
  });
  const tallest = kit.layers.reduce((a, l) => (l.tabs && l.h > a.h ? l : a), hang);
  return {
    tabs: kitTabs(kit.layers).map((t) => ({ x: t.x, s: t.height, d: kit.layers[t.layer].d, backD: t.backD })),
    box: kit.box,
    orn: kit.ornaments,
    ornAt: { d: hang.d, top: hang.h * kit.ornamentTop },
    sway,
    burst: [0, tallest.h * 0.9, tallest.d + 0.05],
  };
}

/** The moving parts a stage registers so the fold can pose them. */
interface Rig {
  layers: Record<string, THREE.Group | null>;
  tabs: (THREE.Mesh | null)[];
  box: { front: THREE.Group | null; top: THREE.Mesh | null };
  ornaments: (THREE.Group | null)[];
}
type RigRef = { current: Rig };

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
  const kit = props.kit ?? null;
  const { camera, size, gl } = useThree();
  const { design: art, bag, fontsOk } = useImages(design, contributions, kit === null);
  const kitArt = useKitArt(kit);
  const spreads = spreadCount(contributions.length);
  const fonts = useMemo(() => (kit ? kitFonts(kit, props.fontDisplay, props.fontText) : null), [kit, props.fontDisplay, props.fontText]);
  const words = useMemo<KitWords>(() => ({ title: props.title, name: props.recipient }), [props.title, props.recipient]);
  const stage = useMemo(() => (kit ? kitStage(kit) : STOCK_STAGE), [kit]);
  /** A kit image once loaded (null while loading, or if it failed). */
  const kitImg = (url: string | null) => (url && kitArt.ready ? kitArt.images.get(url) ?? null : null);
  const paper = kit ? kitImg(kit.paper) : null;
  // A kit paints nothing until its art and faces are in.
  const kitReady = kit === null || kitArt.ready;

  const coverTex = useTex(() => {
    const width = 2048;
    const height = Math.round((2048 * H) / CARD_W);
    if (kit && fonts) return kitArt.ready ? paintKitCover(kitImg(kit.cover.src), kit, fonts, words, width, height) : null;
    return art
      ? paintCover({
          gate: art.gate,
          design,
          title: props.title,
          recipient: props.recipient,
          fontDisplay: props.fontDisplay,
          fontText: props.fontText,
          width,
          height,
        })
      : null;
  }, [art, design, props.title, props.recipient, props.fontDisplay, props.fontText, kit, fonts, words, kitArt]);
  const insideSpec = { contributions, spread, focus, design, showpiece, images: bag, fontText: props.fontText, spreads, paper };
  const insideDeps = [fontsOk, kitReady, contributions, spread, focus, design, showpiece, bag, spreads, paper];
  const leftTex = useTex(() => (fontsOk && kitReady ? paintInside({ ...insideSpec, side: 'left' }) : null), insideDeps);
  const rightTex = useTex(() => (fontsOk && kitReady ? paintInside({ ...insideSpec, side: 'right' }) : null), insideDeps);
  const nightTex = useTex(() => (kit ? (kitArt.ready ? paintKitWall(kitImg(kit.wall), kit) : null) : paintNight(design)), [design, kit, kitArt]);
  const floorTex = useTex(() => {
    if (kit && fonts) {
      return kitArt.ready ? paintKitFloor({ paper, floor: kitImg(kit.floor) }, kit, fonts, words, STAGE_W / CARD_W) : null;
    }
    return paintFloor(design, STAGE_W / CARD_W);
  }, [design, kit, fonts, words, kitArt, paper]);
  const sheenTex = useTex(() => {
    return reducedMotion ? null : paintSheen();
  }, [reducedMotion]);
  useEffect(() => {
    if (!sheenTex) return;
    sheenTex.wrapS = sheenTex.wrapT = THREE.ClampToEdgeWrapping;
    sheenTex.center.set(0.5, 0.5);
    sheenTex.rotation = 0.5;
  }, [sheenTex]);
  const tableTex = useTex(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    // A pool of the design's light round the card, falling off into the dark.
    g.addColorStop(0, `rgba(${design.palette.accentRgb}, 0.34)`);
    g.addColorStop(0.16, `rgba(${design.palette.accentRgb}, 0.2)`);
    g.addColorStop(0.36, `rgba(${design.palette.accentRgb}, 0.05)`);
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
  const rig = useRef<Rig>({ layers: {}, tabs: [], box: { front: null, top: null }, ornaments: [] });
  const sheen = useRef<THREE.Mesh>(null);
  const glowLight = useRef<THREE.PointLight>(null);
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
  // Wide screens: 0 = close on the stage as it pops, 1 = pulled back to the whole card.
  const pull = useRef(open ? 1 : 0);
  const viewShift = useRef('');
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

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, MAX_STEP_SECONDS);
    const t = state.clock.elapsedTime;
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
    if (open && !reducedMotion && before < peak && clock.current >= peak) burstAt.current = t;
    // Closed again: the confetti is swept away with the fold.
    if (!open && clock.current < peak) burstAt.current = -1;

    const sa = Math.sin(alpha);
    const ca = Math.cos(alpha);
    const rx = Math.PI / 2 - alpha;
    const r = rig.current;
    if (wall.current) wall.current.rotation.x = rx;
    for (const key in r.layers) {
      const g = r.layers[key];
      if (!g) continue;
      // A cut-out on a paper spring rocks a little once the stage is up.
      const sw = reducedMotion ? 0 : stage.sway[key] ?? 0;
      g.rotation.x = sw > 0 ? rx + Math.sin(t * 1.25 + key.charCodeAt(key.length - 1) * 1.9) * sw * prog.current : rx;
    }
    // Tabs: horizontal strips from a layer back to the piece behind it.
    stage.tabs.forEach((tab, i) => {
      const m = r.tabs[i];
      if (!m) return;
      const y = tab.s * sa;
      const zf = tab.d + tab.s * ca;
      const zb = tab.backD + tab.s * ca;
      m.position.set(tab.x, y, (zf + zb) / 2);
      m.scale.set(1, Math.max(0.001, zf - zb), 1);
      m.visible = sa > 0.05;
    });
    // The box: front hinged on the floor, lid and sides shear from flat to
    // square as the wall rises.
    const bx = stage.box;
    if (bx) {
      if (r.box.front) r.box.front.rotation.x = rx;
      if (r.box.top) {
        r.box.top.position.set(0, bx.h * sa + 0.001, (bx.d0 + bx.d1) / 2 + bx.h * ca);
        r.box.top.visible = sa > 0.05;
      }
      sideGeo.forEach((g, i) => {
        const x = (i ? 1 : -1) * (bx.w / 2);
        const a = g.getAttribute('position') as THREE.BufferAttribute;
        a.setXYZ(0, x, 0, bx.d0);
        a.setXYZ(1, x, 0, bx.d1);
        a.setXYZ(2, x, bx.h * sa, bx.d1 + bx.h * ca);
        a.setXYZ(3, x, bx.h * sa, bx.d0 + bx.h * ca);
        a.needsUpdate = true;
        g.computeVertexNormals();
        g.computeBoundingSphere();
      });
    }
    // Ornaments hang on threads and swing as the stage rises.
    stage.orn.forEach((o, i) => {
      const g = r.ornaments[i];
      if (!g) return;
      const top = stage.ornAt.top;
      g.position.set(o.x, top * sa, stage.ornAt.d + top * ca);
      const settle = pose.done ? 0.05 : 0.22;
      g.rotation.z = reducedMotion ? 0 : Math.sin(t * (1.6 + i * 0.3) + i) * settle * (1 - Math.abs(spring - 1));
      g.rotation.x = reducedMotion ? 0 : Math.sin(t * 1.1 + i * 2) * 0.12;
      g.visible = sa > 0.5;
    });
    // A band of light crosses the closed cover every few seconds.
    if (sheen.current && sheenTex) {
      const cycle = (t % 4.6) / 1.7;
      const on = cycle < 1 && prog.current < 0.5;
      sheen.current.visible = on;
      if (on) {
        sheenTex.offset.x = THREE.MathUtils.lerp(0.62, -0.62, cycle);
        (sheen.current.material as THREE.MeshBasicMaterial).opacity = (1 - prog.current * 2) * Math.sin(cycle * Math.PI);
      }
    }
    // The stage's own glow breathes, like candlelight.
    if (glowLight.current) glowLight.current.intensity = 0.7 + (reducedMotion ? 0 : Math.sin(t * 2.3) * 0.08 + Math.sin(t * 5.1) * 0.04);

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
    // A wide screen opens close on the stage, holds while it lands, then
    // pulls back to the whole card so the signatures can be read.
    const pullGoal = !open || openFor.current >= STAGE_HOLD_SECONDS ? 1 : 0;
    pull.current = reducedMotion ? 1 : pull.current + (pullGoal - pull.current) * (1 - Math.exp(-dt * 1.6));
    const far = tall ? 0 : pull.current;
    // Open: a phone frames the stage first, a wide screen the stage and then the whole card.
    const openW = tall ? STAGE_W * 1.35 : THREE.MathUtils.lerp(STAGE_W * 1.5, CARD_W * 1.06, far);
    // Closed, a phone frames the cover's middle (its title); the edges may crop.
    const closedW = tall ? CARD_W * 0.56 : CARD_W * 1.14;
    const spanW = THREE.MathUtils.lerp(THREE.MathUtils.lerp(closedW, openW, p), W * 1.15, z);
    // Open, the frame leaves room under the stage for the overlay's chip and pager.
    const openH = tall ? H * 1.8 : THREE.MathUtils.lerp(H * 1.34, H * 1.8, far);
    const spanH = THREE.MathUtils.lerp(THREE.MathUtils.lerp(DEPTH * 1.5, openH, p), H * 1.25, z);
    // A wide screen's controls sit over the bottom of the open card: frame the
    // card in the space above them (fit to that height, picture shifted up by
    // half of it), so the stage's ribbon is never under the signer chip.
    const chrome = tall ? 0 : Math.min(WIDE_CHROME_PX, size.height * 0.3) * p;
    const shift = Math.round(chrome / 2);
    const shiftKey = `${shift}:${size.width}x${size.height}`;
    if (shiftKey !== viewShift.current && 'setViewOffset' in camera) {
      viewShift.current = shiftKey;
      const cam = camera as THREE.PerspectiveCamera;
      if (shift === 0) cam.clearViewOffset();
      else cam.setViewOffset(size.width, size.height, 0, shift, size.width, size.height);
    }
    const distH = (spanH / 2 / Math.tan(vfov / 2)) * (size.height / Math.max(1, size.height - chrome));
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

  return (
    <>
      <color attach="background" args={[design.palette.bg]} />
      {/* The table melts into the dark instead of ending on a line. */}
      <fog attach="fog" args={[design.palette.bg, 5.5, 10]} />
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
      <pointLight ref={glowLight} position={[0, 0.22, 0.98]} intensity={0.7} color={design.palette.glow} distance={2} />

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
        <group ref={wall} position={[0, WALL_Y, 0]}>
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
          {sheenTex && (
            <mesh ref={sheen} position={[0, H / 2, -0.007]} rotation-x={Math.PI} visible={false}>
              <planeGeometry args={[CARD_W - 0.06, H - 0.06]} />
              <meshBasicMaterial map={sheenTex} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
            </mesh>
          )}
        </group>

        {kit && fonts ? (
          kitArt.ready && <KitStage kit={kit} design={design} images={kitArt.images} fonts={fonts} words={words} rig={rig} sideGeo={sideGeo} />
        ) : (
          <StockStage design={design} art={art} title={props.title} recipient={props.recipient} fontDisplay={props.fontDisplay} rig={rig} sideGeo={sideGeo} />
        )}

        {/* Paper tabs that hold each layer to the one behind it */}
        {stage.tabs.map((_, i) => (
          <mesh key={i} ref={(m) => { rig.current.tabs[i] = m; }} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[0.05, 1]} />
            <meshStandardMaterial color="#EADBC0" roughness={0.9} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>

      <Sparkles design={design} reducedMotion={reducedMotion} />
      <Burst design={design} at={burstAt} origin={stage.burst} />
      <Confetti design={design} at={burstAt} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Stages                                                              */
/* ------------------------------------------------------------------ */

/** A floor-hinged layer: registers its group with the rig under `id`. */
function hinge(rig: RigRef, id: string, d: number, i: number) {
  return {
    ref: (g: THREE.Group | null) => {
      rig.current.layers[id] = g;
    },
    // Closed, the card is a stack: floor, then each layer, then the wall and
    // its cover on top (WALL_Y clears a full stage of layers).
    position: [0, 0.002 + i * 0.0012, d] as [number, number, number],
  };
}

/** The box fold: a front hinged on the floor, a lid and two shearing sides. */
function BoxFold({
  rig,
  sideGeo,
  box,
  front,
  top,
  side,
  children,
}: {
  rig: RigRef;
  sideGeo: readonly THREE.BufferGeometry[];
  box: { d0: number; d1: number; w: number; h: number };
  front: THREE.Texture | null;
  top: THREE.Texture | null;
  side: THREE.Texture | null;
  children?: React.ReactNode;
}) {
  return (
    <>
      <group ref={(g) => { rig.current.box.front = g; }} position={[0, 0.004, box.d1]}>
        <Paper map={front} w={box.w} h={box.h} y={box.h / 2} />
        {children}
      </group>
      <mesh ref={(m) => { rig.current.box.top = m; }} rotation-x={-Math.PI / 2} castShadow receiveShadow>
        <planeGeometry args={[box.w, box.d1 - box.d0]} />
        <meshStandardMaterial key={top?.uuid ?? 'none'} map={top ?? undefined} roughness={0.8} side={THREE.DoubleSide} />
      </mesh>
      {sideGeo.map((g, i) => (
        <mesh key={i} geometry={g} castShadow>
          <meshStandardMaterial key={side?.uuid ?? 'none'} map={side ?? undefined} roughness={0.85} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  );
}

/** One ornament on its thread. */
function Ornament({ rig, i, len, size, tex, thread, ratio = 1 }: { rig: RigRef; i: number; len: number; size: number; tex: THREE.Texture | null; thread: string; ratio?: number }) {
  return (
    <group ref={(g) => { rig.current.ornaments[i] = g; }}>
      <mesh position={[0, -len / 2, 0.012]}>
        <planeGeometry args={[0.004, len]} />
        <meshBasicMaterial color={thread} />
      </mesh>
      <mesh position={[0, -len - size * 0.44, 0.012]} castShadow>
        <planeGeometry args={[size * ratio, size]} />
        <meshStandardMaterial key={tex?.uuid ?? 'none'} map={tex ?? undefined} transparent alphaTest={0.1} metalness={0.3} roughness={0.4} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** The stock theatre: curtains, gilt proscenium, the design's cut-outs, a gift box. */
function StockStage({
  design,
  art,
  title,
  recipient,
  fontDisplay,
  rig,
  sideGeo,
}: {
  design: CardDesign;
  art: { gate: HTMLImageElement | null; back: HTMLImageElement | null; mid: HTMLImageElement | null } | null;
  title: string;
  recipient: string | null;
  fontDisplay: string;
  rig: RigRef;
  sideGeo: readonly THREE.BufferGeometry[];
}) {
  const backdropTex = useTex(() => (art ? paintBackdrop(art.back, design) : null), [art, design]);
  const wingsTex = useTex(() => paintWings(design), [design]);
  const plaque = recipient?.trim() || title;
  const archTex = useTex(() => paintProscenium({ design, plaque, fontDisplay }), [design, plaque, fontDisplay]);
  const bannerTex = useTex(() => paintBannerStand({ title: title || plaque, design, fontDisplay }), [title, plaque, design, fontDisplay]);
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

  const midH = LAYER.cutouts.h;
  const midW = midTex ? (midH * (art?.mid?.width ?? 2)) / (art?.mid?.height ?? 3) : midH * 0.66;
  return (
    <>
      <group {...hinge(rig, 'backdrop', LAYER.backdrop.d, 0)}>
        <Paper map={backdropTex} w={LAYER.backdrop.w} h={LAYER.backdrop.h} y={LAYER.backdrop.h / 2} />
      </group>
      <group {...hinge(rig, 'wings', LAYER.wings.d, 1)}>
        <Paper map={wingsTex} w={LAYER.wings.w} h={LAYER.wings.h} y={LAYER.wings.h / 2} />
      </group>
      <group {...hinge(rig, 'arch', LAYER.arch.d, 2)}>
        <Paper map={archTex} w={LAYER.arch.w} h={LAYER.arch.h} y={LAYER.arch.h / 2} />
      </group>
      {midTex && midTexFlip && (
        <group {...hinge(rig, 'cutouts', LAYER.cutouts.d, 3)}>
          <Paper map={midTex} w={midW} h={midH} y={midH / 2} x={-0.36} />
          <Paper map={midTexFlip} w={midW} h={midH} y={midH / 2} x={0.36} />
        </group>
      )}
      <group {...hinge(rig, 'banner', LAYER.banner.d, 4)}>
        <Paper map={bannerTex} w={LAYER.banner.w} h={LAYER.banner.h} y={LAYER.banner.h / 2} />
      </group>
      <group {...hinge(rig, 'lights', LAYER.lights.d, 5)}>
        <Paper map={lightsTex} w={LAYER.lights.w} h={LAYER.lights.h} y={LAYER.lights.h / 2} />
      </group>

      {/* Gift box (a box fold glued to the proscenium) */}
      <BoxFold rig={rig} sideGeo={sideGeo} box={BOX} front={giftFront} top={giftTop} side={giftSide}>
        <mesh position={[0, BOX.h + 0.05, -0.002]}>
          <planeGeometry args={[0.16, 0.1]} />
          <meshStandardMaterial key={bowTex?.uuid ?? 'none'} map={bowTex ?? undefined} transparent alphaTest={0.1} side={THREE.DoubleSide} />
        </mesh>
      </BoxFold>

      {STOCK_STAGE.orn.map((o, i) => (
        <Ornament key={i} rig={rig} i={i} len={o.len} size={o.size} tex={starTexs[i % 3]} thread={design.palette.accent} />
      ))}
    </>
  );
}

/** A texture over an image or a painted canvas, released when replaced. */
function useSourceTexture(source: HTMLImageElement | HTMLCanvasElement | null): THREE.Texture | null {
  const tex = useMemo(() => {
    if (!source) return null;
    const t = new THREE.Texture(source);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  }, [source]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

function KitPiece({ kit, layer, i, img, fonts, words, rig, back }: { kit: PopupKit; layer: KitLayer; i: number; img: HTMLImageElement; fonts: KitFonts; words: KitWords; rig: RigRef; back: string }) {
  // Art that needs no lettering or arch is worn as it is (no second copy in memory).
  const source = useMemo(
    () => (layer.arch || layer.texts.length > 0 ? paintKitPiece(img, layer, kit, fonts, words) : img),
    [img, layer, kit, fonts, words],
  );
  const tex = useSourceTexture(source);
  return (
    <group {...hinge(rig, `k${i}`, layer.d, i)}>
      <Paper map={tex} w={layer.w} h={layer.h} y={layer.h / 2} x={layer.x} back={back} />
    </group>
  );
}

function KitOrnament({ kit, i, img, rig }: { kit: PopupKit; i: number; img: HTMLImageElement | null; rig: RigRef }) {
  const o = kit.ornaments[i];
  const source = useMemo(() => img ?? paintKitStar(kit), [img, kit]);
  const tex = useSourceTexture(source);
  return <Ornament rig={rig} i={i} len={o.len} size={o.size} tex={tex} thread={kit.palette.accent} ratio={img ? img.width / img.height : 1} />;
}

/** An event's own stage: its painted pieces, back to front, on the same fold. */
function KitStage({
  kit,
  design,
  images,
  fonts,
  words,
  rig,
  sideGeo,
}: {
  kit: PopupKit;
  design: CardDesign;
  images: ImageBag;
  fonts: KitFonts;
  words: KitWords;
  rig: RigRef;
  sideGeo: readonly THREE.BufferGeometry[];
}) {
  const box = kit.box;
  // A labelled box is a podium; an unlabelled one is a wrapped present with a bow.
  const gift = box !== null && box.label === '';
  const boxFront = useTex(() => (!box ? null : gift ? paintGift(design, 'front') : paintKitBox(kit, 'front', fonts, box.w / box.h)), [kit, fonts, design]);
  const boxTop = useTex(() => (!box ? null : gift ? paintGift(design, 'top') : paintKitBox(kit, 'top', fonts, box.w / (box.d1 - box.d0))), [kit, fonts, design]);
  const boxSide = useTex(() => (!box ? null : gift ? paintGift(design, 'side') : paintKitBox(kit, 'side', fonts, (box.d1 - box.d0) / box.h)), [kit, fonts, design]);
  const bowTex = useTex(() => (gift ? paintBow(design) : null), [gift, design]);
  // The plain backs of the pieces, tinted toward the kit's ground so the folded card looks designed too.
  const back = useMemo(() => `#${new THREE.Color(kit.palette.bg).lerp(new THREE.Color('#ffffff'), 0.5).getHexString()}`, [kit]);
  return (
    <>
      {kit.layers.map((layer, i) => {
        const img = images.get(layer.src);
        return img ? <KitPiece key={i} kit={kit} layer={layer} i={i} img={img} fonts={fonts} words={words} rig={rig} back={back} /> : null;
      })}
      {box && (
        <BoxFold rig={rig} sideGeo={sideGeo} box={box} front={boxFront} top={boxTop} side={boxSide}>
          {gift && (
            <mesh position={[0, box.h + box.w * 0.14, -0.002]}>
              <planeGeometry args={[box.w * 0.5, box.w * 0.31]} />
              <meshStandardMaterial key={bowTex?.uuid ?? 'none'} map={bowTex ?? undefined} transparent alphaTest={0.1} side={THREE.DoubleSide} />
            </mesh>
          )}
        </BoxFold>
      )}
      {kit.ornaments.map((o, i) => (
        <KitOrnament key={i} kit={kit} i={i} img={o.src ? images.get(o.src) ?? null : null} rig={rig} />
      ))}
    </>
  );
}

/**
 * Paper confetti thrown as the stage lands: each piece tumbles down and comes
 * to rest flat on the card's floor, where it stays until the card closes.
 */
function Confetti({ design, at }: { design: CardDesign; at: { current: number } }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const N = 64;
  const seeds = useMemo(() => {
    let s = 91;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    return Array.from({ length: N }, () => ({
      x: (rnd() - 0.5) * 2.6,
      z: 0.08 + rnd() * 1.22,
      y0: 1.25 + rnd() * 0.9,
      fall: 0.42 + rnd() * 0.34,
      drift: 0.05 + rnd() * 0.1,
      phase: rnd() * Math.PI * 2,
      spin: 3 + rnd() * 5,
      yaw: rnd() * Math.PI * 2,
      size: 0.75 + rnd() * 0.6,
      delay: rnd() * 0.5,
    }));
  }, []);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const colors = [...design.motif.colors, design.palette.accent].map((c) => new THREE.Color(c));
    for (let i = 0; i < N; i++) m.setColorAt(i, colors[i % colors.length]);
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [design]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame((state) => {
    const m = ref.current;
    if (!m) return;
    const on = at.current >= 0;
    m.visible = on;
    if (!on) return;
    const age = state.clock.elapsedTime - at.current;
    for (let i = 0; i < N; i++) {
      const c = seeds[i];
      const a = Math.max(0, age - c.delay);
      const rest = 0.008 + i * 0.00012;
      const y = c.y0 - c.fall * a;
      if (y <= rest) {
        dummy.position.set(c.x + Math.sin(c.phase) * c.drift, rest, c.z);
        dummy.rotation.set(-Math.PI / 2, 0, c.yaw);
      } else {
        dummy.position.set(c.x + Math.sin(c.phase + a * 2.1) * c.drift, y, c.z);
        dummy.rotation.set(a * c.spin, c.yaw + a * 1.3, a * c.spin * 0.6);
      }
      dummy.scale.setScalar(a > 0 ? c.size : 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} visible={false} frustumCulled={false}>
      <planeGeometry args={[0.03, 0.017]} />
      <meshStandardMaterial roughness={0.55} metalness={0.15} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

/** A soft round mote: points are square without one. */
function useMote(): THREE.CanvasTexture | null {
  return useCanvasTexture(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return c;
  }, []);
}

/** A few motes in the design's motif colours drifting up through the light. */
function Sparkles({ design, reducedMotion }: { design: CardDesign; reducedMotion: boolean }) {
  const ref = useRef<THREE.Points>(null);
  const mote = useMote();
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
      <pointsMaterial key={mote?.uuid ?? 'none'} map={mote ?? undefined} size={0.034} vertexColors transparent opacity={0.9} depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

/** A one-shot shower of motif-coloured sparks thrown up as the arch lands. */
function Burst({ design, at, origin }: { design: CardDesign; at: { current: number }; origin: [number, number, number] }) {
  const ref = useRef<THREE.Points>(null);
  const mat = useRef<THREE.PointsMaterial>(null);
  const mote = useMote();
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
      <pointsMaterial key={mote?.uuid ?? 'none'} ref={mat} map={mote ?? undefined} size={0.06} vertexColors transparent opacity={1} depthWrite={false} blending={THREE.AdditiveBlending} />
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
