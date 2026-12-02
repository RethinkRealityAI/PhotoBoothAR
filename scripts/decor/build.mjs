// Decor piece build: CC0 Poly Haven glTF -> one booth-ready GLB with a paint atlas in TEXCOORD_1.
//   (needs: pip install xatlas numpy; Poly Haven glTF in, then:
//    npx @gltf-transform/cli webp <out> <out> --quality 82 && npx @gltf-transform/cli resize <out> <out> --width 1024 --height 1024)
//   node scripts/decor/build.mjs <in.glb> <out.glb> <maxTris>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { dedup, flatten, prune, weld, simplify, join, meshopt, center, resample, unpartition } = require('@gltf-transform/functions');
const { MeshoptSimplifier, MeshoptEncoder } = require('meshoptimizer');

const [, , src, out, maxTrisArg] = process.argv;
const maxTris = Number(maxTrisArg || 40000);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptEncoder });
const doc = await io.read(src);
await doc.transform(dedup(), flatten(), join({ keepNamed: false }), weld(), prune());

// bake node transforms into vertices so the atlas and painter see world space
const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL');
    const v = [0, 0, 0];
    for (let i = 0; i < P.getCount(); i++) {
      P.getElement(i, v);
      P.setElement(i, [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]);
      if (N) { N.getElement(i, v); const x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2], y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2], z = m[2] * v[0] + m[6] * v[1] + m[10] * v[2]; const l = Math.hypot(x, y, z) || 1; N.setElement(i, [x / l, y / l, z / l]); }
    }
  }
  node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}
// one flat node list under the scene
const prims = [];
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) prims.push(p);
const tris = () => prims.reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() / 3 : p.getAttribute('POSITION').getCount() / 3), 0);
const before = tris();
if (before > maxTris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: maxTris / before, error: 0.002, lockBorder: false }));
// base on the floor, centred in x/z
await doc.transform(center({ pivot: 'below' }));
// bake center's root transform too
for (const node of doc.getRoot().listNodes()) {
  const t = node.getTranslation(); if (!t.some((x) => x !== 0)) continue;
  const stack = [node];
  while (stack.length) {
    const n = stack.pop(); stack.push(...n.listChildren());
    const mesh = n.getMesh(); if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) { const P = prim.getAttribute('POSITION'); const v = [0, 0, 0]; for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); P.setElement(i, [v[0] + t[0], v[1] + t[1], v[2] + t[2]]); } }
  }
  node.setTranslation([0, 0, 0]);
}

// paint atlas over every primitive together (xatlas splits vertices on chart seams)
const live = []; for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) live.push(p);
const payload = { prims: live.map((p) => {
  const P = p.getAttribute('POSITION'); const pos = Array.from(P.getArray());
  const idx = p.getIndices() ? Array.from(p.getIndices().getArray()) : Array.from({ length: P.getCount() }, (_, i) => i);
  return { pos, idx };
}) };
const res = JSON.parse(execFileSync('python3', [new URL('./atlas.py', import.meta.url).pathname], { input: JSON.stringify(payload), maxBuffer: 1 << 30 }).toString());
const buf = doc.getRoot().listBuffers()[0];
live.forEach((p, k) => {
  const { xref, idx, uv } = res.prims[k]; const n = xref.length;
  for (const sem of p.listSemantics()) {
    const a = p.getAttribute(sem); const is = a.getElementSize(); const srcArr = a.getArray(); const dst = new srcArr.constructor(n * is);
    for (let i = 0; i < n; i++) for (let c = 0; c < is; c++) dst[i * is + c] = srcArr[xref[i] * is + c];
    const na = doc.createAccessor().setType(a.getType()).setArray(dst).setNormalized(a.getNormalized()).setBuffer(buf);
    p.setAttribute(sem, na);
  }
  p.setAttribute('TEXCOORD_1', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buf));
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)).setBuffer(buf));
});
// report
let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
for (const p of live) { const P = p.getAttribute('POSITION'); const v = [0, 0, 0]; for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], v[c]); mx[c] = Math.max(mx[c], v[c]); } } }
// keepAttributes: no material reads TEXCOORD_1 (the painter does), so a plain prune strips the atlas.
await doc.transform(prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(out, doc);
console.log(JSON.stringify({ out, prims: live.length, trisBefore: before, trisAfter: tris(), size: mx.map((x, i) => +(x - mn[i]).toFixed(3)), materials: doc.getRoot().listMaterials().map((m) => m.getName()) }));
