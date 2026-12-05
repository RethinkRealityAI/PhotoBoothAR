// Decor piece thumbnails: renders public/decor/models/<id>.glb to a 512px
// transparent public/decor/thumbs/<id>.webp with three.js in headless Chromium.
//   node scripts/decor/thumbs.mjs [id ...]   (no ids = every model)
// Same camera, light and size for every piece, so the tiles match.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { chromium } = require('playwright');

const PAGE = `<!doctype html><html><body style="margin:0;background:transparent">
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const S = 512;
const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setSize(S, S); r.setClearColor(0, 0); r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(r.domElement);
const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
window.render = async (url) => {
  const g = await loader.loadAsync(url);
  const scene = new THREE.Scene(); scene.environment = env;
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 4, 3); scene.add(key);
  scene.add(g.scene);
  const box = new THREE.Box3().setFromObject(g.scene);
  const c = box.getCenter(new THREE.Vector3()); const sz = box.getSize(new THREE.Vector3());
  const rad = Math.max(sz.x, sz.y, sz.z) * 0.62;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  cam.position.copy(c).addScaledVector(new THREE.Vector3(0.55, 0.38, 1).normalize(), rad / Math.sin(THREE.MathUtils.degToRad(15)));
  cam.lookAt(c);
  r.render(scene, cam);
  const blob = await new Promise((res) => r.domElement.toBlob(res, 'image/webp', 0.86));
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
};
window.ready = true;
</script></body></html>`;

const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); return; }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;

const models = path.join(ROOT, 'public/decor/models');
const ids = process.argv.length > 2 ? process.argv.slice(2)
  : fs.readdirSync(models).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4));
const exe = fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined;
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=angle', '--use-angle=swiftshader', '--no-proxy-server'] });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 });
  fs.mkdirSync(path.join(ROOT, 'public/decor/thumbs'), { recursive: true });
  for (const id of ids) {
    const b64 = await page.evaluate((u) => window.render(u), `/public/decor/models/${id}.glb`);
    const out = path.join(ROOT, 'public/decor/thumbs', `${id}.webp`);
    fs.writeFileSync(out, Buffer.from(b64, 'base64'));
    console.log(id, fs.statSync(out).size);
  }
} finally {
  await browser.close();
  server.close();
}
