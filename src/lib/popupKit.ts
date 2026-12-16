/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * popupKit — a BRANDED pop-up card: the pure description of one event's own
 * pop-up diorama (its painted paper layers, cover, lettering, colours and
 * faces), so an event we build gets a card that looks like that event rather
 * than a stock occasion design.
 *
 * A kit is DATA, never code: a small JSON object plus the image files it
 * names. Two ways to attach one to an event (docs/POPUP-KITS.md):
 *   - `events.config.popupKit = "<id>"`: the kit ships with the site at
 *     /popup-kits/<id>/kit.json (art committed under public/popup-kits/<id>/).
 *   - `events.config.popupKit = { ...kit }`: the kit itself, with its art in
 *     the public `assets` bucket. No deploy: one config patch (the Beamwall
 *     connector's update_event) is enough.
 * card-view hands the event's value to the card page, which resolves it with
 * the helpers below. A kit that fails validation is ignored and the card
 * opens in its ordinary design: a kit can never break a card.
 *
 * Everything here is DOM-free and deterministic (node-testable).
 */

export const POPUP_KIT_VERSION = 1;
/** Layers a stage may carry (each is a texture and a draw call on a phone). */
export const KIT_MAX_LAYERS = 10;
export const KIT_MAX_TEXTS = 8;
export const KIT_MAX_ORNAMENTS = 8;
export const KIT_MAX_TEXT_CHARS = 60;
/** Bytes of kit JSON the card page will accept (card-view applies the same cap). */
export const KIT_MAX_JSON_BYTES = 16_000;

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const PUBLIC_OBJECT = '/storage/v1/object/public/';
const IMAGE_RE = /\.(webp|png|jpe?g)$/i;

export type KitFont = 'display' | 'script' | 'text';

/** One line of lettering painted onto a piece. Positions are fractions of
 *  the piece (x 0 left .. 1 right, y 0 top .. 1 bottom, at the text's centre);
 *  `size` is the type size as a fraction of the piece's height. `t` may carry
 *  `{title}` (the card's title) and `{name}` (who the card is for), so one
 *  kit letters every card made for its event. */
export interface KitText {
  t: string;
  x: number;
  y: number;
  size: number;
  font: KitFont;
  /** Flat colour; ignored when `foil` is set. */
  color: string;
  /** Metallic foil in the kit's accent: a raking gradient with an edge light. */
  foil: boolean;
  italic: boolean;
  weight: number;
  /** Extra letter spacing, in ems. */
  tracking: number;
  /** Widest the line may run, as a fraction of the piece (it shrinks to fit). */
  maxW: number;
  /** Degrees, clockwise. */
  rotate: number;
}

/** One paper layer of the stage: hinged to the floor `d` in front of the
 *  wall, standing `h` tall and `w` wide (world units; the stage is 1.1 wide
 *  and the card 1.4 tall). */
export interface KitLayer {
  src: string;
  d: number;
  w: number;
  h: number;
  /** Sideways offset of the piece's centre. */
  x: number;
  /** Round the top into an arch (for a rectangular painting). */
  arch: boolean;
  /** Draw the paper tabs that hold it to the piece behind. */
  tabs: boolean;
  /** Radians the piece rocks on its hinge once the card is open (a cut-out on a spring). */
  sway: number;
  texts: KitText[];
}

export interface KitOrnament {
  /** Image to hang; absent = a foil star. */
  src: string | null;
  x: number;
  /** Thread length. */
  len: number;
  size: number;
}

export interface KitBox {
  /** Hinge distances of the box's back and front faces. */
  d0: number;
  d1: number;
  w: number;
  h: number;
  /** Lettering on its front face. */
  label: string;
}

export interface PopupKit {
  v: 1;
  id: string;
  palette: { bg: string; accent: string; glow: string };
  fonts: { display: string | null; script: string | null; href: string | null };
  cover: { src: string; texts: KitText[] };
  /** Painted paper for the signature panels (kept pale so ink reads). */
  paper: string | null;
  /** The wall behind the stage and the stage floor. */
  wall: string | null;
  floor: string | null;
  /** Lettering on the floor page either side of the stage. */
  floorTexts: { left: KitText[]; right: KitText[] };
  layers: KitLayer[];
  box: KitBox | null;
  /** Which layer the ornaments hang from, and how far up it (0 foot .. 1 top). */
  ornamentLayer: number;
  ornamentTop: number;
  ornaments: KitOrnament[];
  /** Colours of the sparkle and the burst. */
  sparks: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function hex(v: unknown, fallback: string): string {
  return typeof v === 'string' && HEX_RE.test(v) ? v : fallback;
}

/**
 * An image a kit may draw: a same-origin absolute path (art that ships with
 * the site) or an https object in a PUBLIC Supabase storage bucket. Anything
 * else (other origins, `javascript:`, `data:`, protocol-relative, traversal)
 * is refused, so a kit can only ever point at art we host.
 */
export function kitImageUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (s === '' || s.length > 300) return null;
  if (s.startsWith('/')) {
    if (s.startsWith('//') || s.includes('..') || s.includes('\\') || /[?#\s]/.test(s)) return null;
    return IMAGE_RE.test(s) ? s : null;
  }
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co')) return null;
  if (!url.pathname.includes(PUBLIC_OBJECT) || url.pathname.includes('..')) return null;
  return IMAGE_RE.test(url.pathname) ? url.toString() : null;
}

/** A font stylesheet a kit may load: a same-origin path under /fonts/. */
export function kitFontHref(v: unknown): string | null {
  return typeof v === 'string' && /^\/fonts\/[a-z0-9-]+\.css$/.test(v) ? v : null;
}

/** A CSS font-family list: quoted or bare names and commas only. */
function fontFamily(v: unknown): string | null {
  return typeof v === 'string' && v.length <= 120 && /^[A-Za-z0-9 ,'"-]+$/.test(v) ? v : null;
}

function text(raw: unknown): KitText | null {
  if (!isRecord(raw) || typeof raw.t !== 'string') return null;
  const t = raw.t.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, KIT_MAX_TEXT_CHARS);
  if (t === '') return null;
  const font: KitFont = raw.font === 'script' || raw.font === 'text' ? raw.font : 'display';
  return {
    t,
    x: num(raw.x, 0, 1, 0.5),
    y: num(raw.y, 0, 1, 0.5),
    size: num(raw.size, 0.01, 0.6, 0.1),
    font,
    color: hex(raw.color, '#FFFFFF'),
    foil: raw.foil === true,
    italic: raw.italic === true,
    weight: num(raw.weight, 300, 900, 600),
    tracking: num(raw.tracking, -0.05, 0.6, 0),
    maxW: num(raw.maxW, 0.1, 1, 0.9),
    rotate: num(raw.rotate, -30, 30, 0),
  };
}

function texts(raw: unknown): KitText[] {
  if (!Array.isArray(raw)) return [];
  const out: KitText[] = [];
  for (const r of raw) {
    const t = text(r);
    if (t) out.push(t);
    if (out.length >= KIT_MAX_TEXTS) break;
  }
  return out;
}

/**
 * TOTAL: anything that is not a usable kit returns null (the card then opens
 * in its ordinary design). A usable kit has a cover and at least two stage
 * layers; every number is clamped and every URL checked.
 */
export function normalizePopupKit(raw: unknown): PopupKit | null {
  if (!isRecord(raw) || raw.v !== POPUP_KIT_VERSION) return null;
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return null;
  const cover = isRecord(raw.cover) ? raw.cover : null;
  const coverSrc = kitImageUrl(cover?.src);
  if (!coverSrc) return null;

  const layers: KitLayer[] = [];
  if (Array.isArray(raw.layers)) {
    for (const l of raw.layers) {
      if (!isRecord(l)) continue;
      const src = kitImageUrl(l.src);
      if (!src) continue;
      layers.push({
        src,
        d: num(l.d, 0.04, 1.3, 0.2),
        w: num(l.w, 0.05, 1.2, 1),
        h: num(l.h, 0.05, 1.3, 0.8),
        x: num(l.x, -0.55, 0.55, 0),
        arch: l.arch === true,
        tabs: l.tabs === true,
        sway: num(l.sway, 0, 0.12, 0),
        texts: texts(l.texts),
      });
      if (layers.length >= KIT_MAX_LAYERS) break;
    }
  }
  if (layers.length < 2) return null;
  // Back to front: the scene (and its tabs) assume this order.
  layers.sort((a, b) => a.d - b.d);

  const pal = isRecord(raw.palette) ? raw.palette : {};
  const fonts = isRecord(raw.fonts) ? raw.fonts : {};
  const ft = isRecord(raw.floorTexts) ? raw.floorTexts : {};

  let box: KitBox | null = null;
  if (isRecord(raw.box)) {
    const d0 = num(raw.box.d0, 0.05, 1.2, 0.5);
    box = {
      d0,
      d1: num(raw.box.d1, d0 + 0.08, 1.3, d0 + 0.3),
      w: num(raw.box.w, 0.1, 0.9, 0.34),
      h: num(raw.box.h, 0.05, 0.5, 0.2),
      label: typeof raw.box.label === 'string' ? raw.box.label.trim().slice(0, 12) : '',
    };
  }

  const ornaments: KitOrnament[] = [];
  if (Array.isArray(raw.ornaments)) {
    for (const o of raw.ornaments) {
      if (!isRecord(o)) continue;
      ornaments.push({
        src: kitImageUrl(o.src),
        x: num(o.x, -0.5, 0.5, 0),
        len: num(o.len, 0.05, 0.6, 0.25),
        size: num(o.size, 0.03, 0.3, 0.08),
      });
      if (ornaments.length >= KIT_MAX_ORNAMENTS) break;
    }
  }

  const sparks = Array.isArray(raw.sparks)
    ? raw.sparks.filter((c): c is string => typeof c === 'string' && HEX_RE.test(c)).slice(0, 6)
    : [];
  const accent = hex(pal.accent, '#E9C46A');

  return {
    v: 1,
    id: raw.id,
    palette: { bg: hex(pal.bg, '#15102A'), accent, glow: hex(pal.glow, '#FFE2A0') },
    fonts: { display: fontFamily(fonts.display), script: fontFamily(fonts.script), href: kitFontHref(fonts.href) },
    cover: { src: coverSrc, texts: texts(cover?.texts) },
    paper: kitImageUrl(raw.paper),
    wall: kitImageUrl(raw.wall),
    floor: kitImageUrl(raw.floor),
    floorTexts: { left: texts(ft.left), right: texts(ft.right) },
    layers,
    box,
    ornamentLayer: Math.round(num(raw.ornamentLayer, 0, layers.length - 1, Math.min(1, layers.length - 1))),
    ornamentTop: num(raw.ornamentTop, 0.2, 1, 0.86),
    ornaments,
    sparks: sparks.length > 0 ? sparks : [accent, '#FFFFFF'],
  };
}

/** What an event stores: a kit id (art shipped with the site) or the kit itself. */
export type PopupKitRef = { kind: 'id'; id: string; url: string } | { kind: 'inline'; kit: PopupKit } | null;

/**
 * What `events.config.popupKit` holds, checked: a kit id, a whole kit, or
 * null for anything else. The app and card-view both pass this value along
 * untouched; the card page resolves it with popupKitRef.
 */
export function eventPopupKit(value: unknown): string | PopupKit | null {
  if (typeof value === 'string') return ID_RE.test(value) ? value : null;
  return normalizePopupKit(value);
}

/** Where a shipped kit's JSON lives. */
export function kitJsonUrl(id: string): string {
  return `/popup-kits/${id}/kit.json`;
}

/** Resolve `events.config.popupKit` (or a `?kit=` id) without fetching. */
export function popupKitRef(value: unknown): PopupKitRef {
  if (typeof value === 'string') {
    return ID_RE.test(value) ? { kind: 'id', id: value, url: kitJsonUrl(value) } : null;
  }
  const kit = normalizePopupKit(value);
  return kit ? { kind: 'inline', kit } : null;
}

/** The tabs a kit's layers need: each tabbed layer is held to the piece
 *  behind it (or the wall) by a pair of strips. Pure, for the scene and tests. */
export function kitTabs(layers: readonly KitLayer[]): { layer: number; x: number; height: number; backD: number }[] {
  const out: { layer: number; x: number; height: number; backD: number }[] = [];
  layers.forEach((l, i) => {
    if (!l.tabs) return;
    const backD = i > 0 ? layers[i - 1].d : 0;
    const height = l.h * 0.62;
    for (const s of [-1, 1]) out.push({ layer: i, x: l.x + s * l.w * 0.46, height, backD });
  });
  return out;
}

/** A kit line with the card's own words filled in. Unknown braces stay as typed. */
export function kitTextFill(t: string, card: { title: string; name: string | null }): string {
  const title = card.title.trim();
  const name = (card.name ?? '').trim();
  return t
    .replace(/\{title\}/g, title)
    .replace(/\{name\}/g, name)
    .replace(/\s+/g, ' ')
    .trim();
}

/** "r, g, b" of a #RRGGBB colour (the form the card's CSS variables use). */
export function kitRgb(hexColour: string): string {
  const n = parseInt(hexColour.slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/** The kit's colours in the shape a card design carries, so the page, the
 *  overlay and the scene's lights all take the event's palette. */
export function kitPalette(kit: PopupKit): { bg: string; fg: string; accent: string; accentRgb: string; glow: string } {
  return { bg: kit.palette.bg, fg: '#FFFFFF', accent: kit.palette.accent, accentRgb: kitRgb(kit.palette.accent), glow: kit.palette.glow };
}

/** Every image a kit draws, once each (for preloading). */
export function kitImages(kit: PopupKit): string[] {
  const urls = new Set<string>([kit.cover.src]);
  for (const u of [kit.paper, kit.wall, kit.floor]) if (u) urls.add(u);
  for (const l of kit.layers) urls.add(l.src);
  for (const o of kit.ornaments) if (o.src) urls.add(o.src);
  return [...urls];
}
