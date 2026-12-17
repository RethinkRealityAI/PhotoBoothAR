/**
 * The trip postcard: one shareable picture of a Wanderwall map (the title, the
 * numbers, up to three photos as prints, the places in order), drawn on a
 * canvas in the Beamwall dusk look. Nothing leaves the device until the guest
 * shares or saves it.
 *
 * `postcardPlan` is the pure half (what goes on the card); `renderPostcard`
 * draws it in a browser.
 */
import type { MapFeed } from './geo';

export interface PostcardPhoto { url: string; caption: string }

export interface PostcardPlan {
  title: string;
  stats: string;
  /** The places in the order the trip reached them, trimmed to fit one line or two. */
  trail: string;
  photos: PostcardPhoto[];
  link: string;
}

export const POSTCARD_W = 1080;
export const POSTCARD_H = 1350;
const MAX_PHOTOS = 3;
const MAX_TRAIL = 7;

/** What the card says and shows, from the map's feed. */
export function postcardPlan(feed: MapFeed, opts: { title: string; link: string }): PostcardPlan {
  const withMedia = feed.places.filter((p) => p.media.length > 0);
  const byKey = new Map(withMedia.map((p) => [p.key, p]));
  const photos: PostcardPhoto[] = [];
  // newest places first, one still photo from each
  for (const p of withMedia) {
    const m = p.media.find((x) => x.kind === 'image');
    if (m) photos.push({ url: m.url, caption: m.place || p.city });
    if (photos.length === MAX_PHOTOS) break;
  }
  const cities: string[] = [];
  for (const key of feed.journey) {
    const city = byKey.get(key)?.city;
    if (city && cities[cities.length - 1] !== city && !cities.includes(city)) cities.push(city);
  }
  const shown = cities.slice(0, MAX_TRAIL);
  const more = cities.length - shown.length;
  const s = feed.stats;
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
  return {
    title: opts.title.trim() || 'Wanderwall',
    stats: [
      plural(s.places, 'place', 'places'),
      plural(s.countries, 'country', 'countries'),
      plural(s.media, 'photo', 'photos'),
      ...(s.km > 0 ? [`${s.km.toLocaleString('en-US')} km`] : []),
    ].join('  ·  '),
    trail: shown.join('  →  ') + (more > 0 ? `  + ${more} more` : ''),
    photos,
    link: opts.link,
  };
}

/* ── drawing (browser only) ───────────────────────────────────────────────── */

const DISPLAY = '"Bricolage Grotesque Variable", "Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif';
const TEXT = '"Geist Variable", "Geist", "Inter", ui-sans-serif, system-ui, sans-serif';
const INK = '#1a1740';

function loadImage(url: string, cross: boolean, timeoutMs = 8000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (cross) img.crossOrigin = 'anonymous';
    const t = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => { window.clearTimeout(t); resolve(img); };
    img.onerror = () => { window.clearTimeout(t); resolve(null); };
    img.src = url;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** Greedy word wrap; the last allowed line ends in an ellipsis when text is left over. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= maxW || !line) { line = next; continue; }
    if (lines.length === maxLines - 1) {
      let cut = line;
      while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxW) cut = cut.slice(0, -1);
      lines.push(`${cut}…`);
      return lines;
    }
    lines.push(line);
    line = words[i];
  }
  if (line) lines.push(line);
  return lines;
}

function drawPrint(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, caption: string, cx: number, cy: number, w: number, rot: number) {
  const pad = Math.round(w * 0.055);
  const pw = w - pad * 2;
  const ph = Math.round(pw * 1.25);
  const h = ph + pad + Math.round(w * 0.2);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.shadowColor = 'rgba(22, 18, 78, 0.55)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 26;
  ctx.fillStyle = '#fbfaff';
  roundRect(ctx, -w / 2, -h / 2, w, h, 22);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  const x = -w / 2 + pad;
  const y = -h / 2 + pad;
  ctx.save();
  roundRect(ctx, x, y, pw, ph, 12);
  ctx.clip();
  if (img && img.naturalWidth > 0) {
    // cover fit, a little above centre (faces sit in the upper half of a booth shot)
    const s = Math.max(pw / img.naturalWidth, ph / img.naturalHeight);
    const dw = img.naturalWidth * s;
    const dh = img.naturalHeight * s;
    ctx.drawImage(img, x + (pw - dw) / 2, y + (ph - dh) * 0.4, dw, dh);
  } else {
    ctx.fillStyle = '#d4d6ff';
    ctx.fillRect(x, y, pw, ph);
  }
  ctx.restore();
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(w * 0.075)}px ${DISPLAY}`;
  const label = wrap(ctx, caption, pw, 1)[0] ?? '';
  ctx.fillText(label, 0, h / 2 - Math.round(w * 0.1));
  ctx.restore();
}

/**
 * Draws the postcard and hands back a PNG. A photo that cannot be read
 * (blocked, offline, slow) becomes a plain lilac print; a missing font falls
 * back to the system face. Rejects only when the canvas itself is unusable.
 */
export async function renderPostcard(plan: PostcardPlan, mascotUrl: string): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = POSTCARD_W;
  canvas.height = POSTCARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no_canvas');
  const W = POSTCARD_W;
  const H = POSTCARD_H;

  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  const [imgs, mascot] = await Promise.all([
    Promise.all(plan.photos.map((p) => loadImage(p.url, true))),
    loadImage(mascotUrl, false),
    fonts ? Promise.all([fonts.load(`800 96px ${DISPLAY}`), fonts.load(`600 34px ${TEXT}`)]).catch(() => null) : null,
  ]);

  // the dusk field
  const sky = ctx.createLinearGradient(0, 0, W * 0.35, H);
  sky.addColorStop(0, '#3d55a8');
  sky.addColorStop(0.28, '#4447bd');
  sky.addColorStop(0.52, '#4840c6');
  sky.addColorStop(0.78, '#6247c2');
  sky.addColorStop(1, '#94629f');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W * 0.5, H * 0.56, W * 0.75, 'rgba(134, 125, 240, 0.6)');
  glow(W, H, W * 0.7, 'rgba(232, 150, 196, 0.5)');
  glow(0, 0, W * 0.6, 'rgba(92, 140, 214, 0.45)');
  // a scatter of stars (fixed, so the card is the same every time)
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(255, 255, 255, ${0.25 + rnd() * 0.5})`;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, 0.8 + rnd() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // header
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.font = `700 30px ${TEXT}`;
  ctx.fillText('W A N D E R W A L L', 72, 112);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 104px ${DISPLAY}`;
  ctx.shadowColor = 'rgba(34, 30, 120, 0.5)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 8;
  const titleLines = wrap(ctx, plan.title, W - 144, 2);
  titleLines.forEach((l, i) => ctx.fillText(l, 68, 222 + i * 104));
  ctx.shadowColor = 'transparent';
  let y = 222 + (titleLines.length - 1) * 104 + 66;
  ctx.fillStyle = '#d4d6ff';
  ctx.font = `600 34px ${TEXT}`;
  ctx.fillText(wrap(ctx, plan.stats, W - 144, 1)[0] ?? '', 72, y);
  y += 40;

  // the prints, fanned
  const zoneTop = y;
  const zoneBottom = H - 300;
  const cy = (zoneTop + zoneBottom) / 2 + 10;
  const n = Math.max(1, imgs.length);
  const zoneH = zoneBottom - zoneTop;
  const w = Math.min(n === 1 ? 520 : n === 2 ? 440 : 344, Math.round(zoneH / 1.52));
  const slots: [number, number, number][] = n === 1
    ? [[W / 2, cy, -0.035]]
    : n === 2
      ? [[W / 2 - w * 0.5, cy + 10, -0.08], [W / 2 + w * 0.5, cy - 10, 0.07]]
      : [[W / 2 - w * 0.93, cy + 26, -0.09], [W / 2 + w * 0.93, cy + 26, 0.08], [W / 2, cy - 14, -0.02]];
  // side prints first, so the newest photo sits on top in the middle
  const order = n === 3 ? [1, 2, 0] : n === 2 ? [1, 0] : [0];
  order.forEach((photoIdx, slotIdx) => {
    const [x, py, rot] = slots[slotIdx];
    drawPrint(ctx, imgs[photoIdx] ?? null, plan.photos[photoIdx]?.caption ?? plan.title, x, py, w, rot);
  });

  // the trail, on a glass strip
  const stripY = H - 268;
  ctx.fillStyle = 'rgba(40, 38, 132, 0.42)';
  roundRect(ctx, 56, stripY, W - 112, 132, 36);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.lineWidth = 2;
  roundRect(ctx, 57, stripY + 1, W - 114, 130, 35);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = `600 32px ${TEXT}`;
  const trail = wrap(ctx, plan.trail || 'The first pin is waiting', W - 200, 2);
  const lineH = 44;
  trail.forEach((l, i) => ctx.fillText(l, W / 2, stripY + 66 + 11 - ((trail.length - 1) * lineH) / 2 + i * lineH));

  // footer
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = `600 30px ${TEXT}`;
  ctx.fillText(plan.link, 72, H - 64);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.66)';
  ctx.font = `500 24px ${TEXT}`;
  ctx.fillText('Every photo, pinned where it happened.', 72, H - 100);
  if (mascot && mascot.naturalWidth > 0) {
    const mh = 150;
    const mw = (mascot.naturalWidth / mascot.naturalHeight) * mh;
    ctx.drawImage(mascot, W - 64 - mw, H - 34 - mh, mw, mh);
  }

  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no_blob'))), 'image/png');
    } catch (e) {
      // a tainted canvas (a photo host without CORS) throws here
      reject(e instanceof Error ? e : new Error('tainted'));
    }
  });
}
