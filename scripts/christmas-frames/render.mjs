#!/usr/bin/env node
/**
 * Rasterises the Christmas Frames drawn by art.mjs into transparent 1080x1920
 * WebP layers under public/library/christmas/<frame>/<layer>.webp, plus:
 *   flat.webp   every layer at rest (the row's asset_url — what layer-unaware
 *               renderers draw). Never carries lettering: the booth draws it live.
 *   thumb.webp  540x960 tile: the frame over a soft stand-in figure, with a
 *               SAMPLE line in the lettering band for name / company frames.
 *
 *   node scripts/christmas-frames/render.mjs            → assets
 *   node scripts/christmas-frames/render.mjs --proof DIR → also composites over
 *        the test faces + a contact sheet into DIR (for judging, not shipped)
 *
 * SVGs render INLINE in a page (an SVG <img> cannot load web fonts). The
 * sample lettering is drawn on a canvas by the booth's OWN fitting code
 * (src/lib/letteringFit.ts, transformed by esbuild) and a copy of
 * StageCanvas.drawGuestLettering, so the thumbs and proofs place the line
 * exactly where a guest's photo will.
 */
import { chromium } from 'playwright';
import sharp from 'sharp';
import { transformSync } from 'esbuild';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { frames, W, H } from './art.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const outRoot = join(root, 'public', 'library', 'christmas');
const ORIGIN = 'http://xmas.local';
const args = process.argv.slice(2);
const proofDir = args.includes('--proof') ? args[args.indexOf('--proof') + 1] : null;
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));

const COVER_FACES = `
  @font-face { font-family: 'Pinyon Script'; src: url(/fonts/pinyon-script-400-latin.woff2) format('woff2'); }
  @font-face { font-family: 'Cover Cinzel'; font-weight: 700; src: url(/fonts/cover/cinzel-latin-700-normal.woff2) format('woff2'); }
  @font-face { font-family: 'Cover Cinzel'; font-weight: 600; src: url(/fonts/cover/cinzel-latin-600-normal.woff2) format('woff2'); }
  @font-face { font-family: 'Cover Abril'; src: url(/fonts/cover/abril-fatface-latin-400-normal.woff2) format('woff2'); }
  @font-face { font-family: 'Cover Playfair'; font-weight: 900; src: url(/fonts/cover/playfair-display-latin-900-normal.woff2) format('woff2'); }`;
const PAGE = `<!doctype html><html><head><link rel="stylesheet" href="/fonts/fonts.css"><style>${COVER_FACES}
  body{margin:0;background:transparent}</style></head><body></body></html>`;

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.route(`${ORIGIN}/**`, async (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === '/render.html') return route.fulfill({ contentType: 'text/html', body: PAGE });
  const file = join(root, 'public', path);
  if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
  const type = extname(file) === '.woff2' ? 'font/woff2' : extname(file) === '.css' ? 'text/css' : 'application/octet-stream';
  return route.fulfill({ contentType: type, body: readFileSync(file) });
});
await page.goto(`${ORIGIN}/render.html`);
// Warm every face before the first screenshot (canvas text falls back silently).
await page.evaluate(async () => {
  const probes = ['64px "Pinyon Script"', '600 32px "Jost"', '500 32px "Jost"', '800 32px "Inter"', 'italic 600 32px "Cormorant Garamond"',
    '700 32px "Cover Cinzel"', '600 32px "Cover Cinzel"', '32px "Cover Abril"', '900 32px "Cover Playfair"'];
  await Promise.all(probes.map((p) => document.fonts.load(p)));
  await document.fonts.ready;
});

// The booth's fitting code, as a browser global.
const lf = transformSync(readFileSync(join(root, 'src', 'lib', 'letteringFit.ts'), 'utf8'), {
  loader: 'ts', format: 'iife', globalName: 'LF',
}).code;
await page.addScriptTag({ content: lf });

const toWebp = (buf, q = 86) => sharp(buf).webp({ quality: q, alphaQuality: 90, effort: 6 }).toBuffer();

/** A soft stand-in figure (blurred head + shoulders) for the thumbs. */
async function standIn() {
  const s = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A5866"/><stop offset="1" stop-color="#1E222C"/></linearGradient>
    <radialGradient id="fig" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#15171D" stop-opacity="0.8"/>
      <stop offset="0.7" stop-color="#15171D" stop-opacity="0.55"/><stop offset="1" stop-color="#15171D" stop-opacity="0"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <ellipse cx="540" cy="820" rx="230" ry="275" fill="url(#fig)"/>
    <ellipse cx="540" cy="1760" rx="520" ry="560" fill="url(#fig)"/></svg>`);
  return sharp(s).png().toBuffer();
}

/** Composite on a canvas in the page: background, layers, booth lettering. */
async function composite(bgPng, layerPngs, lettering, name) {
  const toUrl = (b) => `data:image/png;base64,${b.toString('base64')}`;
  const url = await page.evaluate(async ({ bg, layers, spec, name, W, H }) => {
    const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const bgi = await load(bg);
    // cover-fit
    const s = Math.max(W / bgi.width, H / bgi.height);
    ctx.drawImage(bgi, (W - bgi.width * s) / 2, (H - bgi.height * s) / 2, bgi.width * s, bgi.height * s);
    for (const l of layers) ctx.drawImage(await load(l), 0, 0, W, H);
    if (spec && name) {
      // == StageCanvas.drawGuestLettering ==
      const { fitLettering, regionForPlacement, LETTERING_FONT_CSS, MIN_FONT_PX } = window.LF;
      const isLabel = spec.style === 'label';
      const region = regionForPlacement(spec.placement, W, H);
      const { fontPx, text } = fitLettering(isLabel ? name.toUpperCase() : name, region.w, region.h, spec.style, MIN_FONT_PX * (W / 1080));
      ctx.save();
      ctx.textBaseline = 'middle';
      ctx.font = LETTERING_FONT_CSS[spec.style](fontPx);
      ctx.fillStyle = spec.color;
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = W * 0.011;
      const cx = region.x + region.w / 2;
      const cy = region.y + region.h / 2;
      if (isLabel) {
        const spacing = fontPx * 0.18;
        ctx.textAlign = 'left';
        let total = -spacing;
        for (const ch of text) total += ctx.measureText(ch).width + spacing;
        let x = cx - total / 2;
        for (const ch of text) { ctx.fillText(ch, x, cy); x += ctx.measureText(ch).width + spacing; }
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(text, cx, cy);
      }
      ctx.restore();
    }
    return c.toDataURL('image/png');
  }, { bg: toUrl(bgPng), layers: layerPngs.map(toUrl), spec: lettering ?? null, name, W, H });
  return Buffer.from(url.split(',')[1], 'base64');
}

const figure = await standIn();
const faces = ['face-a.png', 'face-b.png'].map((n) => join('/mnt/project-files/christmas/test-faces', n));
const proofs = [];
let fi = 0;
for (const [id, layers] of Object.entries(frames)) {
  const spec = manifest[id];
  if (!spec) throw new Error(`manifest has no ${id}`);
  const out = join(outRoot, id);
  mkdirSync(out, { recursive: true });
  const pngs = {};
  for (const [name, svg] of Object.entries(layers)) {
    await page.setContent(`${PAGE.replace('<body></body>', `<body>${svg}</body>`)}`, { waitUntil: 'load' });
    await page.addScriptTag({ content: lf });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(80);
    pngs[name] = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } });
    const webp = await toWebp(pngs[name]);
    writeFileSync(join(out, `${name}.webp`), webp);
    console.log(id, name, `${Math.round(webp.length / 1024)} KB`);
  }
  const order = spec.layers.map((l) => {
    if (!pngs[l.file]) throw new Error(`${id}: manifest layer ${l.file} was not drawn`);
    return pngs[l.file];
  });
  const flat = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(order.map((input) => ({ input }))).png().toBuffer();
  writeFileSync(join(out, 'flat.webp'), await toWebp(flat));
  const thumb = await composite(figure, order, spec.lettering, spec.sample);
  writeFileSync(join(out, 'thumb.webp'), await sharp(thumb).resize(540, 960).webp({ quality: 82 }).toBuffer());
  if (proofDir) {
    mkdirSync(proofDir, { recursive: true });
    const face = readFileSync(faces[fi++ % faces.length]);
    const proof = await composite(await sharp(face).png().toBuffer(), order, spec.lettering, spec.sample);
    const jpg = await sharp(proof).resize(720, 1280).jpeg({ quality: 88 }).toBuffer();
    writeFileSync(join(proofDir, `${id}.jpg`), jpg);
    proofs.push({ id, jpg });
  }
}
if (proofDir && proofs.length) {
  const cw = 360, ch = 640, gap = 12, label = 34;
  const sheetW = proofs.length * (cw + gap) + gap;
  const sheet = sharp({ create: { width: sheetW, height: ch + gap * 2 + label, channels: 3, background: '#0d0c14' } });
  const comps = [];
  for (const [i, p] of proofs.entries()) {
    comps.push({ input: await sharp(p.jpg).resize(cw, ch).toBuffer(), left: gap + i * (cw + gap), top: gap });
    comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${label}"><text x="4" y="22" font-family="sans-serif" font-size="15" fill="#ddd">${p.id} · ${manifest[p.id].name.replace(/&/g, '&amp;')}</text></svg>`), left: gap + i * (cw + gap), top: gap + ch });
  }
  writeFileSync(join(proofDir, 'contact-sheet.png'), await sheet.composite(comps).png().toBuffer());
}
await browser.close();
