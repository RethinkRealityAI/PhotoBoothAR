/**
 * Draws the picture every Paint button wears: public/paint-thumbs/<design>.webp.
 *
 *   npm run copy:vendor && node scripts/paint-thumbs/make.mjs [design ...]
 *
 * With no names it draws all of them (about a minute). Run it for a new design:
 * facePaint.test.ts fails until its picture exists. The face is the platform's
 * AI stand-in guest (src/assets/landing/booth-standin.webp), not a real person.
 */
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const out = join(repo, 'public/paint-thumbs');
const PAGES = 3;

// The tracker is replaced by one still reading of the stand-in's face.
const TRACKER = `import * as THREE from 'three'; const S = window.S;
export const getMediapipeFaceLandmarks = () => S.lm ? { ...S.lm, t: performance.now() } : null;
export const getTrackedFaceMesh = () => null;
export const getTrackedFaceMeshTopology = () => null;
export const getTrackedFrameSource = () => S.src;
export const getLatestBlendshapes = () => null;
export const updateHeadPose = (g) => {
  if (!S.lm) return false;
  new THREE.Matrix4().fromArray(S.lm.matrix).decompose(g.position, g.quaternion, g.scale);
  return true;
};`;

const { outputFiles } = await build({
  entryPoints: [join(here, 'face.tsx')],
  bundle: true, write: false, jsx: 'automatic', logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{
    name: 'stand-ins',
    setup(b) {
      b.onResolve({ filter: /lib\/(faceRig|faceEngine)$/ }, (a) => ({ path: a.path, namespace: 'tracker' }));
      b.onLoad({ filter: /.*/, namespace: 'tracker' }, () => ({ contents: TRACKER, loader: 'js', resolveDir: repo }));
      b.onResolve({ filter: /ContactLensLayer$/ }, () => ({ path: 'contacts', namespace: 'empty' }));
      b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: 'export default () => null', loader: 'js' }));
      b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.replace('?raw', '')), namespace: 'raw' }));
      b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }));
    },
  }],
});

const TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const browser = await chromium.launch({
  executablePath: process.env.PW_CHROME || '/opt/pw-browsers/chromium',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

async function openPage() {
  const page = await browser.newPage({ viewport: { width: 720, height: 1280 } });
  page.on('pageerror', (e) => { throw e; });
  await page.route('http://thumbs.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({
        contentType: 'text/html',
        body: '<video id="v" hidden></video><div id="r"></div><script>window.S={lm:null,src:null}</script><script src="/page.js"></script>',
      });
    }
    if (path === '/page.js') return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
    const file = path === '/face.webp' ? join(repo, 'src/assets/landing/booth-standin.webp') : join(repo, 'public', path);
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
  });
  await page.goto('http://thumbs.test/');
  await page.evaluate(() => window.initFace('/face.webp'));
  return page;
}

mkdirSync(out, { recursive: true });
const first = await openPage();
const ids = process.argv.length > 2 ? process.argv.slice(2) : await first.evaluate(() => window.paintIds());
const pages = [first, ...await Promise.all(Array.from({ length: Math.min(PAGES, ids.length) - 1 }, openPage))];
const queue = [...ids];
await Promise.all(pages.map(async (page) => {
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    const url = await page.evaluate((d) => window.paintThumb(d), id);
    writeFileSync(join(out, `${id}.webp`), Buffer.from(url.split(',')[1], 'base64'));
  }
}));
await browser.close();
console.log(`${ids.length} pictures in public/paint-thumbs`);
