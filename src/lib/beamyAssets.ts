/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * beamyAssets — every swappable asset slot on the /beamy landing, in ONE
 * place, with stable ids. Pure, DOM-free, tested in node.
 *
 * `HOME_ASSET_DEFAULTS` is the bundled first paint. Its shape is the
 * homepage-assets override contract (films / heroLooks / arLooks /
 * sceneProps / wallPhotos / challengePhoto / demoEventSlug / keepsakePhotos),
 * so a later CMS override is a one-line merge over it. An undefined media
 * field means "use the bundled file" (the page resolves those imports; this
 * module stays importable in node).
 *
 * A Look's `url` is a file for frames (a transparent 9:16 PNG) and props (a
 * library GLB). Filters and effects are built into the page, so their url
 * names the built-in: `tint:<css colour | prismatic>` and
 * `fx:<sparkles | snow | confetti | hearts | notes | spotlight>` (see
 * `lookAction`; lib/arFx draws all but sparkles). An override filter or
 * effect given as an image/clip url (what the CMS stores) shows that picture
 * on its tile.
 */
import type { FilmId } from './brandLanding';
import type { BeamyLook, PropFit } from './beamyLooks';
import { AR_FX_KINDS, type ArFxKind } from './arFx';

export type LookCategory = 'frame' | 'filter' | 'prop' | 'effect';

/** One look Beamy can wear (a CMS override uses exactly this shape). */
export interface HomeLook {
  id: string;
  name: string;
  category: LookCategory;
  url: string;
  /** A small picture for its picker tile (frames/props default to the library's own). */
  thumb?: string;
  /** His bubble line while he wears it (the hero shows it). */
  line?: string;
  /** Where a prop sits on him; absent = the category's default (DEFAULT_FIT_BY_CATEGORY). */
  fit?: PropFit;
  /** A frame's see-through window, as fractions of the frame; absent = DEFAULT_OPENING. */
  opening?: FrameOpening;
  /** A frame worn together with a library prop (GLB url); the prop sits where `fit` says. */
  with?: string;
  /** A frame's celebration, the AR carousel's title ("Wedding"); absent = its name. */
  occasion?: string;
}

/** A frame's see-through window: fractions of the frame's height (top/bottom) and width (left/right). */
export interface FrameOpening { top: number; bottom: number; left: number; right: number; }

/** A frame override with no opening of its own: a typical portrait window. */
export const DEFAULT_OPENING: FrameOpening = { top: 0.22, bottom: 0.86, left: 0.14, right: 0.86 };

export interface HomeFilm { video?: string; poster?: string; }

export interface HomeAssets {
  films: Record<FilmId, HomeFilm>;
  /** What he tries on in the hero (after his greeting). */
  heroLooks: HomeLook[];
  /** The "How it works" AR step's picker, by category. Never repeats the hero's. */
  arLooks: HomeLook[];
  /** The decorative props around the hero, by index (GLB urls). */
  sceneProps: string[];
  /** The live wall's photos; an override is used only when it has more than 9. */
  wallPhotos: string[];
  /** The challenge step's photo (Beamy with the bride); absent = the bundled one. */
  challengePhoto?: string;
  /** The event the real QR code opens. */
  demoEventSlug?: string;
  /** The photos that compile into the keepsake film; absent/empty = the wall's. */
  keepsakePhotos?: string[];
}

/**
 * Where a look sits on him when it names no fit of its own, in his `body`
 * bone's space (metres; his crown tip at 0.48). Props sit on his crown;
 * frames, filters and effects do not use a fit but carry the same sensible
 * crown anchor so an override can never leave one undefined.
 */
export const DEFAULT_FIT_BY_CATEGORY: Record<LookCategory, PropFit> = {
  prop: { width: 0.32, at: [0, 0.31, 0], align: 'base' },
  frame: { width: 0.32, at: [0, 0.31, 0], align: 'base' },
  filter: { width: 0.32, at: [0, 0.31, 0], align: 'base' },
  effect: { width: 0.32, at: [0, 0.31, 0], align: 'base' },
};

/** The AR step's category tabs, in order. */
export const AR_CATEGORIES: { id: LookCategory; label: string }[] = [
  { id: 'frame', label: 'Frames' },
  { id: 'prop', label: '3D props' },
  { id: 'filter', label: 'Filters' },
  { id: 'effect', label: 'Effects' },
];

const P = '/models/props/';
const F = '/guides/frames/';
/** The New Year 2027 set and the travel set (Frames + Props made for real events). */
const NY = '/events/newyear/';
const V = '/events/voyage/';

export const HOME_ASSET_DEFAULTS: HomeAssets = {
  films: { booth: {}, wall: {}, challenges: {}, cards: {} },
  heroLooks: [
    // New Year first (2027-01-02, the Christmas set is retired): he lands, the
    // "Cheers to 2027" Frame goes up around him with the New Year hat on, and
    // that dressed-up selfie is the photo he beams to the wall.
    { id: 'newyear', name: 'Cheers to 2027 + hat', category: 'frame', occasion: 'New Year', url: `${NY}frames/cheers.webp`, opening: { top: 0.02, bottom: 0.772, left: 0.02, right: 0.98 }, with: `${NY}models/new-year-hat-black-gold.glb`, fit: { width: 0.36, at: [0, 0.345, -0.01], align: 'base', tilt: -0.08 }, line: 'Tap me to see more!' },
    { id: 'lion', name: 'Lion dance head', category: 'prop', url: `${V}models/lion-dance.glb`, fit: { width: 0.56, at: [0, 0.27, -0.03], align: 'base' }, line: 'Real 3D Props, right in the browser.' },
    { id: 'captain', name: 'Captain’s cap', category: 'prop', url: `${V}models/captains-cap.glb`, fit: { width: 0.45, at: [0, 0.31, 0], align: 'base', tilt: -0.08 }, line: 'Scroll to see what I can do.' },
    // The gold masquerade (baked for him; its fit is the one it had on the AR
    // panel before the Venetian mask took that slot).
    { id: 'glasses', name: 'Gold masquerade', category: 'prop', url: `${P}beamy-masquerade.glb`, fit: { width: 0.574, at: [0, 0.267, 0.102], align: 'centre' }, line: 'Snapchat and Instagram in one, right in the browser.' },
    { id: 'skyline', name: 'Skyline crown', category: 'prop', url: `${V}models/skyline-crown.glb`, fit: { width: 0.4, at: [0, 0.31, 0], align: 'base' }, line: 'Tap me for another look!' },
  ],
  arLooks: [
    { id: 'ar-wedding-cover', name: 'Wedding cover', category: 'frame', occasion: 'Wedding', url: `${F}wedding-magazine-cover.png`, opening: { top: 0.242, bottom: 0.91, left: 0.13, right: 0.87 } },
    { id: 'ar-sangeet', name: 'Sangeet arch', category: 'frame', occasion: 'Indian wedding', url: `${F}cultural-mehndi-arch.png`, opening: { top: 0.172, bottom: 0.889, left: 0.071, right: 0.929 } },
    { id: 'ar-birthday', name: 'Birthday monogram', category: 'frame', occasion: 'Birthday', url: `${F}birthday-monogram-corner.png`, opening: { top: 0.056, bottom: 0.946, left: 0.093, right: 0.915 } },
    { id: 'ar-countdown', name: 'Disco 2027', category: 'frame', occasion: 'New Year’s Eve', url: `${NY}frames/disco.webp`, opening: { top: 0.256, bottom: 0.749, left: 0.02, right: 0.98 } },
    { id: 'ar-travel', name: 'Ha Long Bay', category: 'frame', occasion: 'Travel', url: `${V}frames/halong3d.webp`, opening: { top: 0.073, bottom: 0.647, left: 0.13, right: 0.87 } },
    { id: 'ar-beach', name: 'Island time', category: 'frame', occasion: 'Beach party', url: `${V}frames/samui3d.webp`, opening: { top: 0.074, bottom: 0.655, left: 0.111, right: 0.888 } },
    { id: 'ar-asoebi', name: 'Aso ebi arch', category: 'frame', occasion: 'Nigerian wedding', url: `${F}cultural-asoebi-arch.png`, opening: { top: 0.177, bottom: 0.89, left: 0, right: 1 } },
    { id: 'ar-gala', name: 'Masked ball', category: 'frame', occasion: 'Masked ball', url: `${V}frames/hko-gala.webp`, opening: { top: 0.119, bottom: 0.707, left: 0.02, right: 0.98 } },
    { id: 'ar-city', name: 'Hong Kong nights', category: 'frame', occasion: 'City night', url: `${V}frames/hongkong3d.webp`, opening: { top: 0.075, bottom: 0.584, left: 0.12, right: 0.86 } },
    // One premium piece per kind a host can add: crown, hat, necklace,
    // earrings, glasses, mask, face paint. Every one carries real materials
    // (beamyAssets.test.ts reads each GLB). Library pieces are fitted to his
    // shape here; the crown, necklace, mask and face paint are baked for him
    // (scripts/bake-silver-crown.mjs: the hero's old Royal crown in polished
    // silver with seated gems; bake-beamy-necklace.mjs: a gold chain that
    // wraps round his body; bake-beamy-mask.mjs: a porcelain full-face
    // Venetian mask on his face; bake-beamy-face-paint.mjs). Their metals
    // carry glTF extras `beamyEnv`, which BeamyStage answers with studio
    // reflections.
    // The hat's brim rests where his head is as wide as its crown, so it
    // sits ON him (seated lower, its crown sank into his head). The stage
    // draws props over the frame, so a hat may rise onto its masthead.
    // He has no neck or ears: the necklace's chain rests round his body,
    // dipping under his mouth, and the earrings hang at his sides at eye height (a split pair,
    // `pair`), forward enough that the far one still shows when he turns (the
    // How it works step yaws him about 26 degrees).
    { id: 'ar-crown', name: 'Royal crown', category: 'prop', url: `${P}silver-crown.glb`, fit: { width: 0.4, at: [0, 0.29, 0], align: 'base' } },
    // Smaller than the hero's: at full size it hid most of a cover frame's masthead on phones.
    { id: 'ar-tophat', name: 'Midnight top hat', category: 'prop', url: `${V}models/midnight-top-hat.glb`, fit: { width: 0.27, at: [0, 0.4, 0], align: 'base', tilt: -0.06 } },
    { id: 'ar-necklace', name: 'Emerald necklace', category: 'prop', url: `${P}beamy-necklace.glb`, fit: { width: 0.545, at: [0, 0.132, 0.015], align: 'centre' } },
    { id: 'ar-earrings', name: 'Garnet earrings', category: 'prop', url: `${P}garnet-earrings.glb`, fit: { width: 0.042, pair: 0.4, at: [0, 0.15, 0.135], align: 'centre' } },
    { id: 'ar-aviators', name: 'Sunset aviators', category: 'prop', url: `${V}models/sunset-aviators.glb`, fit: { width: 0.42, at: [0, 0.235, -0.01], align: 'centre' } },
    // The id stays (the picker's selection and the tests key on it); the piece is now a full-face mask.
    { id: 'ar-masquerade', name: 'Venetian mask', category: 'prop', url: `${P}beamy-mask.glb`, fit: { width: 0.431, at: [0, 0.231, 0.126], align: 'centre' } },
    { id: 'ar-facepaint', name: 'Butterfly face paint', category: 'prop', url: `${P}beamy-face-paint.glb`, fit: { width: 0.54, at: [0, 0.255, 0.09], align: 'centre' } },
    { id: 'ar-prismatic', name: 'Prismatic', category: 'filter', url: 'tint:prismatic' },
    { id: 'ar-aurora', name: 'Aurora', category: 'filter', url: 'tint:#34D399' },
    { id: 'ar-neon', name: 'Neon pulse', category: 'filter', url: 'tint:#E879F9' },
    { id: 'ar-golden', name: 'Golden hour', category: 'filter', url: 'tint:#FFB547' },
    // Photo-booth effects the platform sells: sparkles (the stage's own),
    // snowfall (the winter pack), confetti and hearts (the booth's
    // trigger bursts), music notes and stage lights for a party.
    { id: 'ar-sparkles', name: 'Sparkle burst', category: 'effect', url: 'fx:sparkles' },
    { id: 'ar-snow', name: 'Snowfall', category: 'effect', url: 'fx:snow' },
    { id: 'ar-confetti', name: 'Confetti', category: 'effect', url: 'fx:confetti' },
    { id: 'ar-hearts', name: 'Hearts', category: 'effect', url: 'fx:hearts' },
    { id: 'ar-notes', name: 'Music notes', category: 'effect', url: 'fx:notes' },
    { id: 'ar-spotlight', name: 'Stage lights', category: 'effect', url: 'fx:spotlight' },
  ],
  // Full-colour party pieces around the hero, one per CRYSTALS spot in
  // BeamyStage (corner, corner, front of his stand, behind it, floating, two small).
  sceneProps: ['disco-ball', 'star-gold', 'champagne', 'star-gold', 'star-gold', 'disco-ball', 'star-gold'].map((n) => `/models/garnish/${n}.glb`),
  wallPhotos: [],
  demoEventSlug: 'demo',
  keepsakePhotos: [],
};

/** A look's fit: its own, else its category's default. */
export function lookFit(l: HomeLook): PropFit {
  return l.fit ?? DEFAULT_FIT_BY_CATEGORY[l.category];
}

/** A Frame made for one of our events: a 1080w webp with a small `-thumb` beside it. */
const EVENT_FRAME = /^(\/events\/[a-z0-9-]+\/frames\/)([a-z0-9-]+)\.webp$/;

/**
 * How the homepage SHOWS a frame. A bundled frame (/guides/frames/<id>.png,
 * 1-2 MB lossless, kept as the download) is drawn from its 1080w webp twin
 * (web/, same pixels, ~10x smaller), with the 540w thumb offered to an <img>
 * that is drawn small. Any other URL (a CMS override) is used as it is.
 */
export function frameImage(url: string): { src: string; srcSet?: string } {
  const own = EVENT_FRAME.exec(url);
  if (own !== null) return { src: url, srcSet: `${own[1]}${own[2]}-thumb.webp ${own[1] === `${NY}frames/` ? 432 : 540}w, ${url} 1080w` };
  const m = /^\/guides\/frames\/([a-z0-9-]+)\.png$/.exec(url);
  if (m === null) return { src: url };
  const web = `${F}web/${m[1]}.webp`;
  return { src: web, srcSet: `${F}thumb/${m[1]}.webp 540w, ${web} 1080w` };
}

/** A look's picker picture: its own thumb, else the library's (prop .webp beside the GLB, frame thumb/), else null. */
export function lookThumb(l: { url?: string; thumb?: string; category?: LookCategory; kind?: string }): string | null {
  if (l.thumb !== undefined && l.thumb !== '') return l.thumb;
  const url = l.url;
  if (url === undefined) return null;
  const own = EVENT_FRAME.exec(url);
  if (own !== null) return `${own[1]}${own[2]}-thumb.webp`;
  if (/\.(webp|jpe?g|gif|avif)$/i.test(url)) return url;
  if (url.endsWith('.glb')) return url.replace(/\.glb$/, '.webp');
  if (url.endsWith('.png')) {
    const i = url.lastIndexOf('/');
    return `${url.slice(0, i)}/thumb/${url.slice(i + 1).replace(/\.png$/, '.webp')}`;
  }
  return null;
}

/** What selecting a look does on the stage. */
export type LookAction =
  | { kind: 'frame'; url: string }
  | { kind: 'prop'; url: string; fit: PropFit }
  | { kind: 'tint'; color: string }
  | { kind: 'fx'; fx: ArFx }
  /** A filter or effect given as a picture or clip (a CMS override): shown on its tile only. */
  | { kind: 'media'; url: string }
  | { kind: 'none' };

/** An effect: the stage's sparkle burst, or one lib/arFx draws. */
export type ArFx = 'sparkles' | ArFxKind;
const FX = new Set<string>(['sparkles', ...AR_FX_KINDS]);
/** A colour the tint accepts: #rgb / #rrggbb, or the prismatic cycle. */
const TINT_RE = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|prismatic)$/i;

/** Parse a look into its stage action; anything malformed is 'none' (never throws). */
export function lookAction(l: HomeLook): LookAction {
  const u = l.url ?? '';
  // The CMS stores filters and effects as an image or clip url: those show on their tile.
  const media = (): LookAction => (/^(https:\/\/|\/)/.test(u) ? { kind: 'media', url: u } : { kind: 'none' });
  if (l.category === 'filter') {
    if (!u.startsWith('tint:')) return media();
    const c = u.slice(5);
    return TINT_RE.test(c) ? { kind: 'tint', color: c } : { kind: 'none' };
  }
  if (l.category === 'effect') {
    if (!u.startsWith('fx:')) return media();
    const f = u.slice(3);
    return FX.has(f) ? { kind: 'fx', fx: f as ArFx } : { kind: 'none' };
  }
  if (u === '') return { kind: 'none' };
  if (l.category === 'frame') return { kind: 'frame', url: u };
  return { kind: 'prop', url: u, fit: lookFit(l) };
}

/** The frame geometry the AR step uses (his heights): the frame stands behind him, a little taller than he is. */
export const AR_FRAME_GEO = { h: 1.24, c: 0.62 } as const;

/** The smallest a prop shrinks to so a frame's window can hold it (smaller reads as lost on him). */
export const PROP_MIN_SCALE = 0.6;

/** Lexicographic: is `a` ranked ahead of `b` (first differing entry larger)? */
function ahead(a: number[], b: number[]): boolean {
  for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return a[n] > b[n];
  return false;
}

/**
 * Where the AR step's frame stands IN FRONT of him (a page image; the stage
 * never wears it), in viewport px, from where the stage draws him: his tip
 * (head top), mouth, centre x and height, and how far his prop reaches above
 * his tip at full size (`lift`) and shrunk to nothing (`liftBase`, its seat).
 *
 * Hard rules, always: (1) the whole frame inside the box (below the nav,
 * above the fold); (2) its top edge never below the prop's top, so nothing
 * pokes out of it. Within those it tries frame sizes and prop scales and
 * keeps the best, ranked: his face (eyes to chin) in the window; then the
 * prop fully in the window (`fits`); then the prop as big as it can stay
 * (`propScale`, down to PROP_MIN_SCALE); then his face nearest the middle of
 * the window. When nothing holds the prop, the frame's border crops it, as a
 * tight booth frame crops a tall hat.
 */
export function frameOnBeamy(i: {
  tip: number; mouth: number; x: number; heightPx: number; lift: number; liftBase?: number;
  opening: FrameOpening; box: { top: number; bottom: number; left: number; right: number };
  minH?: number;
}): { left: number; top: number; h: number; propScale: number; fits: boolean; faceIn: boolean } {
  const o = i.opening;
  const hp = Math.max(1, i.heightPx);
  const lift = Math.max(0, i.lift);
  const base = Math.min(lift, Math.max(0, i.liftBase ?? 0));
  const liftAt = (k: number) => base + (lift - base) * k;
  const pad = hp * 0.04;
  // His face as the stage draws it, from the mouth node: eye tops ~0.2 of
  // him above it, chin ~0.12 below, the face's middle just above it.
  const eyes = i.mouth - hp * 0.2;
  const chin = i.mouth + hp * 0.12;
  const face = i.mouth - hp * 0.06;
  const maxH = Math.max(1, Math.min(i.box.bottom - i.box.top, ((i.box.right - i.box.left) * 16) / 9));
  const minH = Math.min(maxH, hp * (i.minH ?? 1.3));
  const scales = lift - base > 0.5 ? [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, PROP_MIN_SCALE] : [1];
  let best: { score: number[]; top: number; h: number; k: number; fits: boolean; faceIn: boolean } | null = null;
  for (let s = 0; s <= 10; s++) {
    const h = maxH - ((maxH - minH) * s) / 10;
    for (const k of scales) {
      const propTop = i.tip - liftAt(k);
      // Hard: inside the box, and its top edge above the prop's top.
      const lo = i.box.top;
      const hi = Math.min(i.box.bottom - h, propTop);
      if (lo > hi + 0.01) continue;
      // His face in the window, and the prop in the window, as top ranges.
      const fLo = chin - o.bottom * h;
      const fHi = eyes - o.top * h;
      const pHi = propTop - pad - o.top * h;
      const clampTo = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
      let top = clampTo(face - ((o.top + o.bottom) / 2) * h, lo, hi);
      const faceOk = Math.max(lo, fLo) <= Math.min(hi, fHi) + 0.01;
      if (faceOk) top = clampTo(top, Math.max(lo, fLo), Math.min(hi, fHi));
      const fits = faceOk && Math.max(lo, fLo) <= Math.min(hi, fHi, pHi) + 0.01;
      if (fits) top = clampTo(top, Math.max(lo, fLo), Math.min(hi, fHi, pHi));
      const off = Math.abs(top + ((o.top + o.bottom) / 2) * h - face) / hp;
      const score = [faceOk ? 1 : 0, fits ? 1 : 0, k, -off, h / maxH];
      if (best === null || ahead(score, best.score)) best = { score, top, h, k, fits, faceIn: faceOk };
    }
  }
  const b = best ?? { top: i.box.top, h: maxH, k: scales[scales.length - 1], fits: false, faceIn: false };
  const w = (b.h * 9) / 16;
  const cx = i.x - ((o.left + o.right) / 2 - 0.5) * w;
  const left = Math.min(Math.max(cx - w / 2, i.box.left), i.box.right - w);
  return { left, top: b.top, h: b.h, propScale: b.k, fits: b.fits, faceIn: b.faceIn };
}

/** A window under this share of its frame (width × height) is "small": a face oval, not a picture window. */
export const SMALL_WINDOW_AREA = 0.35;
/** His face, ear to ear, is about this share of his height: a window that wide is filled by it. */
export const FACE_FILL_W = 0.42;

export function smallWindow(o: FrameOpening): boolean {
  return (o.right - o.left) * (o.bottom - o.top) < SMALL_WINDOW_AREA;
}

/**
 * Phones, a small-window frame (a face oval): standing still, his face can
 * only reach the oval of a small frame, which leaves dead space under the
 * picker. Instead the frame takes all the room in `box` (its top on the
 * box's top, centred across), and HE moves: sized so his face fills the
 * window's width (never taller than the window), standing so his face sits
 * mid-window. `mouthAt` = how far his mouth stands above his feet, in his
 * heights (read live from the stage). A prop may sit behind the frame or
 * above it. Returns the frame and the stand (feet x/y, height in px).
 */
export function stepIntoFrame(i: { opening: FrameOpening; box: { top: number; bottom: number; left: number; right: number }; mouthAt: number }): {
  frame: { left: number; top: number; h: number };
  stand: { x: number; y: number; heightPx: number };
} {
  const o = i.opening;
  const h = Math.max(1, Math.min(i.box.bottom - i.box.top, ((i.box.right - i.box.left) * 16) / 9));
  const w = (h * 9) / 16;
  const left = (i.box.left + i.box.right) / 2 - w / 2;
  const top = i.box.top;
  const hp = Math.max(1, Math.min(((o.right - o.left) * w) / FACE_FILL_W, ((o.bottom - o.top) * h) / 0.4));
  const face = top + ((o.top + o.bottom) / 2) * h;
  const mouth = face + hp * 0.06;
  return {
    frame: { left, top, h },
    stand: { x: left + ((o.left + o.right) / 2) * w, y: mouth + Math.max(0, i.mouthAt) * hp, heightPx: hp },
  };
}

/** His width over his height with his arms in (the body a frame's window must hold). */
export const BODY_W = 0.8;

/**
 * A frame look worn in a box narrower than him (laptops: the gap between the
 * hero's copy and its wall): the frame takes the whole box (centred), and he
 * shrinks to stand INSIDE its window, his body within its width, his feet
 * just above its bottom edge and his head clear below its top. What he wears
 * on his head may pop out above the window (antlers do).
 */
export function standInFrame(i: {
  opening: FrameOpening;
  box: { top: number; bottom: number; left: number; right: number };
  /** Keep his reach (x his height, left of his centre: the selfie arm and phone) right of this x. */
  clearLeft?: { x: number; reach: number };
}): {
  frame: { left: number; top: number; h: number };
  stand: { x: number; y: number; heightPx: number };
} {
  const r = placeInFrame(i.opening, i.box);
  const c = i.clearLeft;
  const clears = (q: typeof r) => c === undefined || q.stand.x - c.reach * q.stand.heightPx >= c.x;
  if (clears(r)) return r;
  // The arm reaches past the box: move the box's left edge in (frame and he
  // shrink and shift right) by the least that clears. Moving it in only ever
  // helps, so a bisection finds that edge.
  let lo = i.box.left;
  let hi = Math.max(lo, i.box.right - 40);
  let best = placeInFrame(i.opening, { ...i.box, left: hi });
  for (let k = 0; k < 16 && hi - lo > 0.5; k++) {
    const mid = (lo + hi) / 2;
    const q = placeInFrame(i.opening, { ...i.box, left: mid });
    if (clears(q)) { hi = mid; best = q; } else lo = mid;
  }
  return best;
}

function placeInFrame(o: FrameOpening, box: { top: number; bottom: number; left: number; right: number }): {
  frame: { left: number; top: number; h: number };
  stand: { x: number; y: number; heightPx: number };
} {
  const bh = Math.max(1, box.bottom - box.top);
  const h = Math.max(1, Math.min(bh, ((box.right - box.left) * 16) / 9));
  const w = (h * 9) / 16;
  const left = (box.left + box.right) / 2 - w / 2;
  const top = box.top + (bh - h) / 2;
  const winW = (o.right - o.left) * w;
  const winH = (o.bottom - o.top) * h;
  const hp = Math.max(1, Math.min(winW / BODY_W, winH * 0.82));
  return {
    frame: { left, top, h },
    stand: { x: left + ((o.left + o.right) / 2) * w, y: top + o.bottom * h - winH * 0.03, heightPx: hp },
  };
}

/** The AR step's reference frame (the owner's: the Nigerian wedding arch). Its window sets his one size there. */
export const AR_REF_FRAME_ID = 'ar-asoebi';
/** The reference frame's window (falls back to the typical one if the look is ever renamed). */
export const AR_REF_OPENING: FrameOpening = HOME_ASSET_DEFAULTS.arLooks.find((l) => l.id === AR_REF_FRAME_ID)?.opening ?? DEFAULT_OPENING;

/**
 * The AR step's ONE stage, fixed for the whole step: a 9:16 frame box (as
 * big as `box` allows) and where he stands in it, placed by the reference
 * frame's window (standInFrame's rule). Every frame renders in this same
 * box, and he never leaves this stand on any tab or item, so the only
 * things that move are the looks themselves. `align` 'top' puts the box
 * right under `box.top` (phones: no gap under the switcher); 'middle'
 * centres it in `box`.
 */
export function arStage(i: { box: { top: number; bottom: number; left: number; right: number }; align?: 'top' | 'middle' }): {
  frame: { left: number; top: number; h: number };
  stand: { x: number; y: number; heightPx: number };
} {
  const r = placeInFrame(AR_REF_OPENING, i.box);
  if (i.align !== 'top') return r;
  const up = r.frame.top - i.box.top;
  return { frame: { ...r.frame, top: r.frame.top - up }, stand: { ...r.stand, y: r.stand.y - up } };
}

/**
 * How much his worn prop shrinks on the AR stage, FROZEN to the stage's frame
 * box (so cycling frames never resizes it). The stage draws what he wears
 * OVER the frame (BeamyStage decor.arOver), so a hat may rise past the
 * window onto the frame's masthead, but its top stays under the frame's top
 * edge (the carousel's title sits right above it); never smaller than
 * PROP_MIN_SCALE (a taller hat then pops past it). `lift`/`liftBase`: how far
 * it reaches above his tip at full size and at its seat, in px. 1 when it
 * fits as fitted.
 */
export function arPropScale(i: { stand: { y: number; heightPx: number }; frame: { top: number; h: number }; lift: number; liftBase: number }): number {
  const hp = Math.max(1, i.stand.heightPx);
  const base = Math.max(0, Math.min(i.liftBase, i.lift));
  const span = i.lift - base;
  if (!(span > 0.5)) return 1;
  const tip = i.stand.y - hp * 1.02;
  const room = tip - i.frame.top - hp * 0.03 - base;
  return Math.min(1, Math.max(PROP_MIN_SCALE, room / span));
}

/** A HomeLook as the stage's BeamyLook (frames/props only; others are not worn). A frame's `with` prop rides along. */
export function toBeamyLook(l: HomeLook, frame?: { h: number; c: number }): BeamyLook {
  const a = lookAction(l);
  if (a.kind === 'frame') {
    const w = l.with !== undefined && l.with.endsWith('.glb') ? { url: l.with, fit: lookFit({ ...l, category: 'prop' }) } : undefined;
    return { id: l.id, name: l.name, kind: 'frame', url: a.url, line: l.line ?? '', frame, opening: l.opening ?? DEFAULT_OPENING, ...(w !== undefined ? { prop: w } : {}) };
  }
  if (a.kind === 'prop') return { id: l.id, name: l.name, kind: 'prop', url: a.url, fit: a.fit, line: l.line ?? '' };
  return { id: l.id, name: l.name, kind: 'none', line: l.line ?? '' };
}

/** The AR picker's looks in category order (frames, props, filters, effects); unknown categories dropped. */
export function arOrder(looks: HomeLook[]): HomeLook[] {
  return AR_CATEGORIES.flatMap((c) => looks.filter((l) => l.category === c.id));
}

/** The first index of a category in an ordered list, or -1. */
export function categoryStart(ordered: HomeLook[], cat: LookCategory): number {
  return ordered.findIndex((l) => l.category === cat);
}

/** The AR step's look: at most one pick per category (category → look id). */
export type ArSelection = Partial<Record<LookCategory, string>>;

/** A tap on a look: wears it (replacing its category's pick), or takes it off when it was already on. */
export function toggleLook(sel: ArSelection, l: HomeLook): ArSelection {
  const out = { ...sel };
  if (out[l.category] === l.id) delete out[l.category];
  else out[l.category] = l.id;
  return out;
}

/** The picked looks in category order; an id no longer in `looks` (or in the wrong category) is dropped. */
export function selectedLooks(sel: ArSelection, looks: HomeLook[]): HomeLook[] {
  return AR_CATEGORIES.flatMap((c) => {
    const id = sel[c.id];
    const l = id === undefined ? undefined : looks.find((x) => x.id === id && x.category === c.id);
    return l === undefined ? [] : [l];
  });
}

/**
 * The AR step's auto tour (it runs until the visitor's first tap): step `k`
 * builds a look one category at a time (a frame, then a prop on top, then a
 * filter, then an effect), and the next round starts a fresh look from each
 * category's next item. Returns the selection and the tab to show.
 */
export function arTour(k: number, looks: HomeLook[]): { sel: ArSelection; tab: LookCategory } {
  const cats = AR_CATEGORIES.map((c) => c.id).filter((id) => looks.some((l) => l.category === id));
  if (cats.length === 0) return { sel: {}, tab: 'frame' };
  const kk = Math.max(0, Math.floor(k));
  const round = Math.floor(kk / cats.length);
  const upto = kk % cats.length;
  const sel: ArSelection = {};
  for (let j = 0; j <= upto; j++) {
    const inCat = looks.filter((l) => l.category === cats[j]);
    sel[cats[j]] = inCat[round % inCat.length].id;
  }
  return { sel, tab: cats[upto] };
}

/** The AR carousels' "nothing on" stop, titled per category. */
export const NONE_TITLE: Record<LookCategory, string> = { frame: 'No frame', prop: 'No 3D prop', filter: 'No filter', effect: 'No effect' };
/** What one item of a category is called (the carousel's arrow labels). */
export const AR_NOUN: Record<LookCategory, string> = { frame: 'frame', prop: '3D prop', filter: 'filter', effect: 'effect' };

/** A category's carousel stops: "None" (null) first, so it can always be taken off, then its looks in order. */
export function arStops(looks: HomeLook[], cat: LookCategory): (HomeLook | null)[] {
  return [null, ...looks.filter((l) => l.category === cat)];
}

/** The stop a category's carousel stands on: the worn look's, else None (0). */
export function arStopIndex(sel: ArSelection, looks: HomeLook[], cat: LookCategory): number {
  const id = sel[cat];
  if (id === undefined) return 0;
  const k = looks.filter((l) => l.category === cat).findIndex((l) => l.id === id);
  return k < 0 ? 0 : k + 1;
}

/** Wear a carousel stop: its look replaces the category's pick; the None stop takes it off. Other categories stay. */
export function wearStop(sel: ArSelection, cat: LookCategory, stop: HomeLook | null): ArSelection {
  const out = { ...sel };
  if (stop === null) delete out[cat];
  else out[cat] = stop.id;
  return out;
}

/** A carousel's title: a frame names its celebration (occasion, else its name); the rest their name; None says so. */
export function arTitle(cat: LookCategory, look: HomeLook | null): string {
  if (look === null) return NONE_TITLE[cat];
  const occ = look.occasion?.trim() ?? '';
  return cat === 'frame' && occ !== '' ? occ : look.name;
}

/** Auto-advance: the next look, wrapping to the first. */
export function nextAr(i: number, n: number): number {
  return n <= 0 ? 0 : (i + 1) % n;
}

/**
 * The frames carousel around the current frame: the frame before it and
 * the two after it in the frame list (wrapping), as indices into `frames`.
 * With fewer frames, positions repeat as little as possible (null = none).
 */
export function carousel(cur: number, n: number): { prev: number | null; next: number | null; after: number | null } {
  if (n <= 1) return { prev: null, next: null, after: null };
  const w = (k: number) => ((k % n) + n) % n;
  return { prev: n >= 3 ? w(cur - 1) : null, next: w(cur + 1), after: n >= 4 ? w(cur + 2) : null };
}

/** Where the landing's real QR code goes: the public demo event's guest welcome, tagged. */
export function demoQrUrl(origin: string, slug: string): string {
  const base = /^https:\/\//.test(origin) ? origin.replace(/\/+$/, '') : 'https://beamwall.app';
  return `${base}/e/${encodeURIComponent(slug)}/welcome?from=beamy-qr`;
}
