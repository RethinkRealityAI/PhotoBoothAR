/**
 * The burst sprites, rendered once offline with real materials and studio
 * lighting (scripts/fx-atlas/render.mjs runs this page in headless Chromium).
 * The booth only stamps the pictures, so a phone pays for drawImage and
 * nothing else. Tintable strips are rendered in NEUTRAL silver / white; the
 * booth colours them per event (src/lib/fxSprites.ts).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const CELL = 128;
const SS = 3;
const COLS = 8;
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(CELL * SS, CELL * SS, false);
renderer.setClearColor(0, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

/** A photographer's studio: dark room, three softboxes, a warm kicker. */
function studio() {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x6c6e78);
  const box = (w, h, x, y, z, c, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  box(7, 5, -5, 7, 5, 0xffffff, 6);
  box(3, 9, 9, 1, 3, 0xfff4e4, 4.5);
  box(9, 1.2, 0, -6, 6, 0xdfe8ff, 1.8);
  box(2, 6, -9, -1, -2, 0xffffff, 5);
  box(6, 6, 2, 3, -9, 0xcfd8ff, 1.4);
  box(16, 16, 0, -10, 0, 0x57535c, 0.55);
  return s;
}
const env = new THREE.PMREMGenerator(renderer).fromScene(studio(), 0.015).texture;
const scene = new THREE.Scene();
scene.environment = env;
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(-2, 4, 5);
scene.add(key);
const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
cam.position.set(0, 0, 5.4);

const phys = (o) => new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, envMapIntensity: 1.15, ...o });

function atlas(rows) {
  const c = document.createElement('canvas');
  c.width = CELL * COLS;
  c.height = CELL * rows;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  return { c, g };
}
function shoot(a, i, obj) {
  scene.add(obj);
  renderer.render(scene, cam);
  a.g.drawImage(renderer.domElement, (i % COLS) * CELL, Math.floor(i / COLS) * CELL, CELL, CELL);
  scene.remove(obj);
}
function bend(geo, f) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); f(v); p.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals();
  return geo;
}
const holder = (m, rx, ry, rz) => { const g = new THREE.Group(); m.rotation.set(rx, ry, rz); g.add(m); return g; };

/* ── neutral.webp: strips the booth tints ─────────────────────────────── */

const foilMat = phys({ color: 0xf2f2f2, metalness: 1, roughness: 0.17 });
const foilGeo = bend(new THREE.PlaneGeometry(1.7, 1.02, 24, 14), (v) => { v.z += 0.16 * Math.sin(v.x * 1.9 + 0.5) + 0.05 * Math.sin(v.y * 5 + v.x * 2); });

function ribbonGeo(turns) {
  const n = 120, geo = new THREE.PlaneGeometry(1, 1, 3, n);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5, u = p.getX(i);
    const a = t * Math.PI * 2 * turns;
    const r = 0.36 * (0.75 + 0.35 * t);
    p.setXYZ(i, Math.cos(a) * r, (t - 0.5) * 1.95 + u * 0.27, Math.sin(a) * r);
  }
  geo.computeVertexNormals();
  return geo;
}
function petalGeo() {
  const geo = new THREE.PlaneGeometry(1, 1, 24, 24);
  return bend(geo, (v) => {
    const y = v.y + 0.5;
    const w = Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + y * 0.8)), 0.75) * 0.95 * (1 - 0.14 * Math.pow(Math.max(0, y - 0.85) / 0.15, 2));
    const notch = -0.1 * Math.exp(-Math.pow(v.x * 9, 2)) * Math.pow(y, 6);
    const x = v.x * 2 * w * 0.85;
    v.set(x, (y - 0.5) * 1.75 + notch, 0.42 * x * x + 0.22 * Math.sin(y * 2.6) + 0.05 * Math.sin(x * 7) * y);
  });
}
function petalTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const l = g.createLinearGradient(0, 256, 0, 0);
  l.addColorStop(0, '#fffdf4'); l.addColorStop(0.3, '#f2ecec'); l.addColorStop(1, '#d4cccc');
  g.fillStyle = l;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(120,90,90,0.10)';
  for (let i = -14; i <= 14; i++) {
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(128, 262); g.quadraticCurveTo(128 + i * 9, 150, 128 + i * 11, 0); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** A puffed heart: the outline shrinks ring by ring while the surface domes up. */
function heartGeo() {
  const R = 26, N = 96;
  const pos = [], idx = [];
  for (const side of [1, -1]) {
    const o = pos.length / 3;
    for (let j = 0; j <= R; j++) {
      const k = j / R;
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * Math.PI * 2;
        const x = Math.pow(Math.sin(t), 3) * 0.92;
        const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17.5;
        pos.push(x * k, y * k + 0.1 * (1 - k) + 0.05, side * 0.5 * Math.sqrt(Math.max(0, 1 - Math.pow(k, 2.3))));
      }
    }
    for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) {
      const a = o + j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
      idx.push(...(side > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Butterfly wings: pale membrane (tinted later), dark veins and margin, white spots. */
function wingTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const fore = new Path2D('M18 262 C60 150 210 30 430 22 C498 24 500 92 462 160 C420 232 330 268 200 284 C120 292 50 290 18 262 Z');
  const hind = new Path2D('M20 268 C110 280 250 268 332 290 C412 318 404 402 346 452 C300 492 240 494 200 456 C140 404 60 330 20 268 Z');
  for (const [p, cx, cy] of [[hind, 60, 290], [fore, 60, 240]]) {
    const r = g.createRadialGradient(cx, cy, 10, cx + 120, cy, 420);
    r.addColorStop(0, '#d9d9d9'); r.addColorStop(0.35, '#ffffff'); r.addColorStop(0.75, '#c9c9c9'); r.addColorStop(1, '#8d8d8d');
    g.fillStyle = r; g.fill(p);
    g.save(); g.clip(p);
    g.strokeStyle = 'rgba(18,14,20,0.95)';
    for (let i = 0; i < 9; i++) {
      const a = p === fore ? -1.0 + i * 0.14 : 0.16 + i * 0.12;
      g.lineWidth = 5;
      g.beginPath(); g.moveTo(20, 264);
      g.quadraticCurveTo(20 + Math.cos(a) * 200, 264 + Math.sin(a) * 200 - 10, 20 + Math.cos(a) * 560, 264 + Math.sin(a) * 560); g.stroke();
    }
    g.lineWidth = 62; g.strokeStyle = 'rgba(16,12,18,0.97)'; g.stroke(p);
    g.restore();
  }
  g.fillStyle = 'rgba(255,255,255,0.95)';
  for (let i = 0; i < 9; i++) { const t = i / 8; g.beginPath(); g.arc(446 + 22 * Math.sin(t * 3) - t * 60, 44 + t * 160, 6.5 - t * 2, 0, 7); g.fill(); }
  for (let i = 0; i < 8; i++) { const t = i / 7; const a = -0.35 + t * 2.1; g.beginPath(); g.arc(272 + Math.cos(a) * 112, 372 + Math.sin(a) * 96, 5.5, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function neutral() {
  const a = atlas(6);
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * Math.PI * 2;
    shoot(a, i, holder(new THREE.Mesh(foilGeo, foilMat), t, 0.35 * Math.sin(t) + 0.25, 0.12));
  }
  const satin = phys({ color: 0xf4f4f4, metalness: 0.92, roughness: 0.27 });
  for (let i = 0; i < 8; i++) shoot(a, 16 + i, holder(new THREE.Mesh(ribbonGeo(1.65), satin), 0.18, (i / 8) * Math.PI * 2, 0));
  const pet = phys({ map: petalTexture(), roughness: 0.62, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xffffff), envMapIntensity: 0.75 });
  const pg = petalGeo();
  for (let i = 0; i < 8; i++) { const t = (i / 8) * Math.PI * 2; shoot(a, 24 + i, holder(new THREE.Mesh(pg, pet), t, 0.5 * Math.cos(t), 0.4)); }
  const gloss = phys({ color: 0xc4c4c4, metalness: 0.28, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03 });
  const hg = heartGeo();
  for (let i = 0; i < 8; i++) shoot(a, 32 + i, holder(new THREE.Mesh(hg, gloss), 0.06, Math.sin((i / 8) * Math.PI * 2) * 0.85, 0));
  const wingMap = wingTexture();
  const wing = phys({ map: wingMap, transparent: true, alphaTest: 0.5, roughness: 0.6, envMapIntensity: 0.8 });
  const body = phys({ color: 0x17120f, roughness: 0.7 });
  for (let i = 0; i < 8; i++) {
    const flap = 0.12 + 1.12 * (0.5 - 0.5 * Math.cos((i / 8) * Math.PI * 2));
    const b = new THREE.Group();
    for (const s of [1, -1]) {
      const g = new THREE.PlaneGeometry(1.02, 1.2, 10, 1);
      g.translate(0.5, 0, 0);
      bend(g, (v) => { v.z += 0.08 * v.x * v.x; });
      const m = new THREE.Mesh(g, wing);
      const piv = new THREE.Group();
      piv.scale.x = s;
      m.rotation.y = -flap;
      piv.add(m);
      b.add(piv);
    }
    const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.5, 6, 12), body);
    t.position.z = 0.03;
    b.add(t);
    for (const s of [1, -1]) {
      const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.28, 0.03), new THREE.Vector3(0.06 * s, 0.48, 0.08), new THREE.Vector3(0.17 * s, 0.6, 0.1));
      b.add(new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.009, 5), body));
    }
    b.rotation.set(-0.5, 0.35, 0);
    const o = new THREE.Group(); o.add(b);
    shoot(a, 40 + i, o);
  }
  return a.c;
}

/* ── festive.webp: full-colour objects for the holiday bursts ─────────── */

function paperTexture(base, motif) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  g.fillStyle = motif; g.strokeStyle = motif;
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
    const cx = x * 56 + (y % 2) * 28 + 6, cy = y * 56 + 16;
    g.lineWidth = 2.4;
    for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3; g.beginPath(); g.moveTo(cx - Math.cos(a) * 10, cy - Math.sin(a) * 10); g.lineTo(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function gift(paper, motif, ribbon) {
  const g = new THREE.Group();
  const pm = phys({ map: paperTexture(paper, motif), roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const rm = phys({ color: ribbon, roughness: 0.28, metalness: 0.35, sheen: 1, sheenColor: new THREE.Color(0xffffff) });
  g.add(new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.95, 1.15, 4, 0.03), pm));
  const lid = new THREE.Mesh(new RoundedBoxGeometry(1.24, 0.26, 1.24, 4, 0.03), pm); lid.position.y = 0.42; g.add(lid);
  for (const r of [0, Math.PI / 2]) {
    const b = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.97, 1.17, 2, 0.01), rm); b.rotation.y = r; g.add(b);
    const l = new THREE.Mesh(new RoundedBoxGeometry(0.21, 0.28, 1.26, 2, 0.01), rm); l.rotation.y = r; l.position.y = 0.425; g.add(l);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const c = new THREE.CatmullRomCurve3([[0, 0, 0], [0.2, 0.26, 0], [0.42, 0.24, 0], [0.4, 0.06, 0], [0.16, 0.02, 0], [0, 0, 0]].map((p) => new THREE.Vector3(...p)));
    const geo = new THREE.TubeGeometry(c, 40, 0.07, 6); geo.scale(1, 1, 1.25);
    const loop = new THREE.Mesh(geo, rm); loop.rotation.y = a; loop.position.y = 0.55; loop.scale.set(1, 1, 0.9); g.add(loop);
  }
  g.scale.setScalar(0.98);
  g.position.y = -0.14;
  return g;
}
function stripes(color) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 1024;
  const g = c.getContext('2d'); g.fillStyle = '#fffaf4'; g.fillRect(0, 0, 64, 1024);
  g.fillStyle = color;
  for (let y = -64; y < 1100; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(64, y + 64); g.lineTo(64, y + 124); g.lineTo(0, y + 60); g.fill(); g.fillRect(0, 0, 0, 0); g.globalAlpha = 0.75; g.beginPath(); g.moveTo(0, y + 78); g.lineTo(64, y + 142); g.lineTo(64, y + 150); g.lineTo(0, y + 86); g.fill(); g.globalAlpha = 1; }
  const t = new THREE.CanvasTexture(c); t.rotation = Math.PI / 2; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function cane(color) {
  const pts = [];
  for (let i = 0; i <= 10; i++) pts.push(new THREE.Vector3(0.3, -0.98 + i * 0.135, 0));
  for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.PI * 1.08; pts.push(new THREE.Vector3(0.3 - 0.33 + Math.cos(a) * 0.33, 0.4 + Math.sin(a) * 0.4, 0)); }
  const m = phys({ map: stripes(color), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 });
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.135, 20), m));
  for (const t of [0, 1]) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 16), phys({ color: 0xfffaf4, roughness: 0.12, clearcoat: 1 })); s.position.copy(curve.getPoint(t)); g.add(s); }
  return g;
}
function bell(color) {
  const prof = [[0, 0.62], [0.2, 0.6], [0.33, 0.5], [0.4, 0.3], [0.44, 0.02], [0.52, -0.26], [0.7, -0.48], [0.74, -0.55], [0.69, -0.57], [0.6, -0.5], [0.42, -0.24], [0.34, 0.1]].map((p) => new THREE.Vector2(...p));
  const g = new THREE.Group();
  const m = phys({ color, metalness: 1, roughness: 0.16 });
  g.add(new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(80), 64), m));
  const cl = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 18), m); cl.position.y = -0.62; g.add(cl);
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 12, 32), m); loop.position.y = 0.72; g.add(loop);
  const rm = phys({ color: 0xb3121f, roughness: 0.35, sheen: 1, metalness: 0.2 });
  for (const s of [1, -1]) {
    const c = new THREE.CatmullRomCurve3([[0, 0, 0], [0.22 * s, 0.17, 0.05], [0.46 * s, 0.13, 0.05], [0.42 * s, -0.09, 0.05], [0.18 * s, -0.05, 0.02], [0, 0, 0]].map((p) => new THREE.Vector3(...p)));
    const l = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.055, 8), rm); l.position.set(0, 0.62, 0.2); g.add(l);
  }
  const k = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), rm); k.position.set(0, 0.62, 0.24); g.add(k);
  return g;
}
function mint(color) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d'); x.fillStyle = '#fffaf4'; x.fillRect(0, 0, 512, 512); x.translate(256, 256); x.fillStyle = color;
  for (let i = 0; i < 6; i++) { const a0 = (i / 6) * Math.PI * 2; x.beginPath(); x.moveTo(0, 0); for (let j = 0; j <= 30; j++) { const t = j / 30; x.lineTo(Math.cos(a0 + t * 1.1) * 258 * t, Math.sin(a0 + t * 1.1) * 258 * t); } for (let j = 30; j >= 0; j--) { const t = j / 30; x.lineTo(Math.cos(a0 + 0.55 + t * 1.1) * 258 * t, Math.sin(a0 + 0.55 + t * 1.1) * 258 * t); } x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.SphereGeometry(0.85, 48, 32); geo.scale(1, 1, 0.34);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / 1.72, 0.5 + p.getY(i) / 1.72);
  return new THREE.Mesh(geo, phys({ map: t, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03 }));
}
function star() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.4 : 0.92, a = Math.PI / 2 + (i * Math.PI) / 5; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.36, bevelOffset: -0.36, bevelSegments: 1 });
  g.center();
  return new THREE.Mesh(g, phys({ color: 0xffc64a, metalness: 1, roughness: 0.2 }));
}
function festive() {
  const a = atlas(5);
  const papers = [['#b3121f', 'rgba(255,240,220,0.85)', 0xf2c14e], ['#0f5a3c', 'rgba(255,235,190,0.8)', 0xc4142a], ['#f4eee2', 'rgba(190,30,45,0.85)', 0xb3121f], ['#16244f', 'rgba(230,238,255,0.8)', 0xdfe4ee]];
  papers.forEach((p, i) => { for (let k = 0; k < 2; k++) shoot(a, i * 2 + k, holder(gift(...p), 0.42, 0.55 + k * 0.9, 0)); });
  ['#c8101f', '#127a44'].forEach((c, i) => { for (let k = 0; k < 4; k++) shoot(a, 8 + i * 4 + k, holder(cane(c), 0.2, (k / 4) * Math.PI - 0.35, 0)); });
  [0xffbf3f, 0xe6ebf2].forEach((c, i) => { for (let k = 0; k < 4; k++) shoot(a, 16 + i * 4 + k, holder(bell(c), -0.22, 0.3 * k, 0)); });
  ['#c8101f', '#127a44'].forEach((c, i) => { for (let k = 0; k < 4; k++) shoot(a, 24 + i * 4 + k, holder(mint(c), -0.75 + k * 0.5, 0.35, 0)); });
  for (let k = 0; k < 8; k++) shoot(a, 32 + k, holder(star(), 0.15, Math.sin((k / 8) * Math.PI * 2) * 0.95, 0));
  return a.c;
}

window.renderAtlases = () => ({ neutral: neutral().toDataURL('image/png'), festive: festive().toDataURL('image/png') });
window.ready = true;
