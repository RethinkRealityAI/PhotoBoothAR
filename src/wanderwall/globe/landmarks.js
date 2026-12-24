/**
 * Cartoon 3D landmarks that pop out of the globe when a sighting's venue is a
 * famous place ("Golden Gate Bridge" in the Media Library's venue field).
 *
 * Two kinds. HD entries (`glb`) are modelled files in /public/wanderwall/
 * landmarks, fetched the first time their city opens. The rest are built from
 * primitives in code, toon shaded. Both stand on y = 0 and are about 1 unit
 * tall. A place a guest added brings its own drawing or model (`setAdded`).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/* ── materials ────────────────────────────────────────────────────────────── */

let gradient = null;
function toon(color, opts = {}) {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.needsUpdate = true;
  }
  return new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...opts });
}

const box = (w, h, d, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
};

/** A dark, slightly larger back-face copy: the cartoon ink outline. */
function outline(group, thickness = 0.012) {
  const ink = new THREE.MeshBasicMaterial({ color: 0x0a1a24, side: THREE.BackSide });
  const shells = [];
  group.traverse((o) => {
    if (!o.isMesh || o.userData.noInk) return;
    const s = new THREE.Mesh(o.geometry, ink);
    s.userData.noInk = true;
    o.geometry.computeBoundingBox();
    const size = new THREE.Vector3();
    o.geometry.boundingBox.getSize(size);
    s.scale.set(1 + thickness / Math.max(size.x, 1e-3), 1 + thickness / Math.max(size.y, 1e-3), 1 + thickness / Math.max(size.z, 1e-3));
    shells.push([o, s]);
  });
  for (const [o, s] of shells) o.add(s);
  return group;
}

/* ── builders ─────────────────────────────────────────────────────────────── */

function goldenGate() {
  const g = new THREE.Group();
  const orange = toon("#e4472b");
  const dark = toon("#a32d1b");
  const road = toon("#59606a");
  const H = 1; // tower height
  const towerX = 0.62;
  const deckY = 0.26;
  const half = 1.3; // half the length
  // deck: a road on an orange stiffening truss
  g.add(box(half * 2, 0.02, 0.17, road, 0, deckY + 0.01, 0));
  g.add(box(half * 2, 0.06, 0.15, orange, 0, deckY - 0.03, 0));
  for (let x = -half + 0.05; x < half; x += 0.1) g.add(box(0.012, 0.055, 0.155, dark, x, deckY - 0.03, 0));
  // art-deco towers: two legs that step in as they rise, joined by portal struts
  for (const sx of [-1, 1]) {
    const x = sx * towerX;
    const tiers = [
      [0, 0.38, 0.085],
      [0.38, 0.66, 0.072],
      [0.66, 0.86, 0.062],
      [0.86, H, 0.052],
    ];
    for (const sz of [-1, 1]) {
      for (const [y0, y1, w] of tiers) g.add(box(w, y1 - y0, w * 0.75, orange, x, (y0 + y1) / 2, sz * 0.085));
      // recessed vertical panel lines
      g.add(box(0.012, H * 0.9, 0.066, dark, x, H * 0.47, sz * 0.085));
    }
    for (const [y, h] of [[0.44, 0.05], [0.66, 0.06], [0.84, 0.055], [0.985, 0.04]]) {
      g.add(box(0.06, h, 0.24, orange, x, y, 0));
      g.add(box(0.064, h * 0.35, 0.2, dark, x, y, 0));
    }
    g.add(box(0.18, 0.1, 0.28, toon("#8a949c"), x, 0.03, 0)); // pier
  }
  // anchorages and the headlands at each end
  for (const sx of [-1, 1]) {
    g.add(box(0.16, 0.16, 0.22, toon("#a7adb2"), sx * (half - 0.04), deckY - 0.06, 0));
    const hill = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon("#6f9a4c"));
    hill.scale.set(1, 0.6, 0.8);
    hill.position.set(sx * (half + 0.12), 0, 0);
    g.add(hill);
  }
  // main cables (catenaries over the towers) and suspenders
  const cable = toon("#d4442a");
  for (const sz of [-1, 1]) {
    const z = sz * 0.085;
    const pts = [];
    const top = H * 0.97;
    const sag = deckY + 0.05;
    for (let i = 0; i <= 80; i++) {
      const x = -half + (i / 80) * half * 2;
      let y;
      if (Math.abs(x) <= towerX) {
        const t = x / towerX;
        y = sag + (top - sag) * t * t;
      } else {
        const t = (Math.abs(x) - towerX) / (half - towerX);
        y = top - (top - deckY - 0.02) * Math.pow(t, 0.75);
      }
      pts.push(new THREE.Vector3(x, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 100, 0.014, 6, false), cable);
    tube.userData.noInk = true;
    g.add(tube);
    for (let x = -half + 0.08; x < half - 0.05; x += 0.06) {
      const p = pts.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
      const h = p.y - deckY;
      if (h < 0.03) continue;
      const sus = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, h, 4), cable);
      sus.position.set(x, deckY + h / 2, z);
      sus.userData.noInk = true;
      g.add(sus);
    }
  }
  // the bay beneath
  const bay = new THREE.Mesh(new THREE.CircleGeometry(1, 40), toon("#3fb6e0"));
  bay.scale.set(half + 0.1, 0.45, 1);
  bay.rotation.x = -Math.PI / 2;
  bay.position.y = 0.004;
  bay.userData.noInk = true;
  g.add(bay);
  return outline(g);
}

function eiffelTower() {
  const g = new THREE.Group();
  const iron = toon("#9a6a3f");
  const light = toon("#c08a52");
  // four splayed legs up to the first platform
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 0.42, 4), iron);
    leg.position.set(sx * 0.17, 0.2, sz * 0.17);
    leg.rotation.set(sz * 0.42, 0, -sx * 0.42);
    g.add(leg);
  }
  g.add(box(0.36, 0.05, 0.36, light, 0, 0.4, 0));
  const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.15, 0.3, 4), iron);
  mid.position.y = 0.57;
  mid.rotation.y = Math.PI / 4;
  g.add(mid, box(0.2, 0.04, 0.2, light, 0, 0.72, 0));
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.07, 0.26, 4), iron);
  top.position.y = 0.86;
  top.rotation.y = Math.PI / 4;
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.012, 0.1, 6), light);
  tip.position.y = 1.03;
  g.add(top, tip);
  return outline(g);
}

function bigBen() {
  const g = new THREE.Group();
  const stone = toon("#d9b77a");
  const roof = toon("#3f5a52");
  const face = toon("#fff8e6");
  g.add(box(0.22, 0.62, 0.22, stone, 0, 0.31, 0));
  g.add(box(0.26, 0.2, 0.26, stone, 0, 0.72, 0));
  for (const [x, z, ry] of [[0, 0.131, 0], [0, -0.131, Math.PI], [0.131, 0, Math.PI / 2], [-0.131, 0, -Math.PI / 2]]) {
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.08, 24), face);
    c.position.set(x, 0.72, z);
    c.rotation.y = ry;
    c.userData.noInk = true;
    const hand = new THREE.Mesh(new THREE.PlaneGeometry(0.008, 0.06), toon("#1d1d1d"));
    hand.position.set(0, 0.02, 0.001);
    hand.userData.noInk = true;
    c.add(hand);
    g.add(c);
  }
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.26, 4), roof);
  spire.position.y = 0.95;
  spire.rotation.y = Math.PI / 4;
  g.add(spire);
  return outline(g);
}

function tokyoTower() {
  const g = new THREE.Group();
  const red = toon("#ef4a2d");
  const white = toon("#f4f1ea");
  const bands = [
    [0.0, 0.2, 0.2, 0.13, red],
    [0.2, 0.36, 0.13, 0.095, white],
    [0.36, 0.5, 0.095, 0.07, red],
    [0.5, 0.64, 0.07, 0.05, white],
    [0.64, 0.78, 0.05, 0.03, red],
    [0.78, 0.9, 0.03, 0.015, white],
  ];
  for (const [y0, y1, r0, r1, m] of bands) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, 4), m);
    seg.position.y = (y0 + y1) / 2;
    seg.rotation.y = Math.PI / 4;
    g.add(seg);
  }
  g.add(box(0.2, 0.05, 0.2, white, 0, 0.36, 0), box(0.12, 0.04, 0.12, white, 0, 0.64, 0));
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.01, 0.12, 6), red);
  tip.position.y = 0.96;
  g.add(tip);
  return outline(g);
}

function operaHouse() {
  const g = new THREE.Group();
  const shell = toon("#f7f4ec");
  const base = toon("#c9a27a");
  g.add(box(0.9, 0.08, 0.38, base, 0, 0.04, 0));
  const sizes = [0.42, 0.34, 0.26, 0.18];
  sizes.forEach((r, i) => {
    for (const side of [-1, 1]) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI, 0, Math.PI / 2), shell);
      s.scale.set(0.55, 1, 0.5);
      s.rotation.set(0, side > 0 ? 0 : Math.PI, -0.35 * side);
      s.position.set(-0.28 + i * 0.2, 0.08, side * 0.06);
      if (side > 0 || i % 2 === 0) g.add(s);
    }
  });
  return outline(g);
}

function liberty() {
  const g = new THREE.Group();
  const copper = toon("#7cc6a8");
  const stone = toon("#c9b28a");
  g.add(box(0.26, 0.32, 0.26, stone, 0, 0.16, 0), box(0.18, 0.1, 0.18, stone, 0, 0.37, 0));
  const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.36, 10), copper);
  robe.position.y = 0.6;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), copper);
  head.position.y = 0.82;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.2, 6), copper);
  arm.position.set(0.06, 0.88, 0);
  arm.rotation.z = -0.25;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.07, 8), toon("#ffc23d", { emissive: "#ff9a1f", emissiveIntensity: 0.6 }));
  flame.position.set(0.09, 1.0, 0);
  g.add(robe, head, arm, flame);
  for (let i = 0; i < 5; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.05, 4), copper);
    const a = -0.9 + i * 0.45;
    spike.position.set(Math.sin(a) * 0.045, 0.86 + Math.cos(a) * 0.035, 0);
    spike.rotation.z = -a;
    spike.userData.noInk = true;
    g.add(spike);
  }
  return outline(g);
}


function cnTower() {
  const g = new THREE.Group();
  const concrete = toon("#ece7de");
  const shade = toon("#c4bcb0");
  const pod = toon("#7f8a95");
  const podTop = toon("#d9d5ce");
  const glass = toon("#ffd36a", { emissive: "#ffb020", emissiveIntensity: 0.55 });
  const red = toon("#e8452f");
  // a little plaza it stands on
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 24), toon("#9aa3ab"));
  plaza.position.y = 0.015;
  g.add(plaza);
  // the hexagonal core, slim and tall: the main pod sits at 62% of the height
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.05, 0.62, 6), concrete);
  core.position.y = 0.31;
  g.add(core);
  // three legs of the Y that flare out at the bottom and fade into the core
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.042, 0.44, 4), shade);
    leg.scale.set(1, 1, 0.42);
    leg.position.set(Math.cos(a) * 0.055, 0.22, Math.sin(a) * 0.055);
    leg.rotation.y = -a;
    leg.rotation.z = Math.cos(a) * 0.08;
    leg.rotation.x = -Math.sin(a) * 0.08;
    g.add(leg);
  }
  // the main pod: grey turret below, a glowing window ring, white observation decks above
  const under = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.05, 0.06, 28), pod);
  under.position.y = 0.6;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.022, 10, 36), pod);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.64;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.028, 32), glass);
  band.position.y = 0.665;
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.128, 0.03, 32), podTop);
  deck.position.y = 0.693;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, 0.025, 28), pod);
  cap.position.y = 0.72;
  g.add(under, ring, band, deck, cap);
  // the shaft carries on to the SkyPod (81%)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.11, 6), concrete);
  shaft.position.y = 0.785;
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.026, 18), pod);
  sky.position.y = 0.85;
  const skyGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.012, 18), glass);
  skyGlass.position.y = 0.86;
  g.add(shaft, sky, skyGlass);
  // antenna, red and white
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.0055 - i * 0.0008, 0.0075 - i * 0.0008, 0.03, 6), i % 2 ? concrete : red);
    seg.position.y = 0.885 + i * 0.03;
    seg.userData.noInk = true;
    g.add(seg);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), toon("#ff5a4a", { emissive: "#ff2a1a", emissiveIntensity: 1 }));
  beacon.position.y = 1.04;
  beacon.userData.noInk = true;
  beacon.userData.blink = true;
  g.add(beacon);
  outline(g);
  g.userData.tick = (time) => {
    beacon.material.emissiveIntensity = 0.4 + 0.8 * (Math.sin(time * 3) > 0 ? 1 : 0);
  };
  return g;
}

/** Moving water: a striped canvas texture that scrolls down. */
function waterTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const x = c.getContext("2d");
  const grad = x.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, "#3fb9ec");
  grad.addColorStop(1, "#e6faff");
  x.fillStyle = grad;
  x.fillRect(0, 0, 64, 128);
  x.fillStyle = "rgba(255,255,255,0.75)";
  for (let i = 0; i < 26; i++) x.fillRect((i * 37) % 64, (i * 53) % 128, 2 + (i % 3), 18 + (i % 5) * 6);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A flat horseshoe band between radii r0..r1 (angles as CylinderGeometry: x = r sin a, z = r cos a). */
function arcSlab(r0, r1, a0, len, depth) {
  const sh = new THREE.Shape();
  const n = 32;
  for (let i = 0; i <= n; i++) {
    const a = a0 + (len * i) / n;
    const p = [r1 * Math.sin(a), -r1 * Math.cos(a)];
    if (i === 0) sh.moveTo(...p);
    else sh.lineTo(...p);
  }
  for (let i = n; i >= 0; i--) {
    const a = a0 + (len * i) / n;
    sh.lineTo(r0 * Math.sin(a), -r0 * Math.cos(a));
  }
  const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function niagaraFalls() {
  const g = new THREE.Group();
  const grass = toon("#6fae4a");
  const cliff = toon("#8a6d4f");
  const cliffDark = toon("#6b523b");
  const river = toon("#3fb6e0");
  const foam = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, depthWrite: false });
  const water = waterTexture();
  // the Horseshoe: a curved cliff with water pouring over its lip, opening towards the camera
  const R = 0.42;
  const arc = Math.PI * 0.95;
  const start = Math.PI - arc / 2;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R + 0.02, 0.36, 40, 1, true, start, arc), cliff.clone());
  wall.material.side = THREE.DoubleSide;
  wall.position.y = 0.18;
  // the land above: the river comes in from behind and spills over the lip
  const top = new THREE.Mesh(arcSlab(R, R + 0.24, start - 0.12, arc + 0.24, 0.06), grass);
  top.position.y = 0.33;
  // the river above the lip, running into the curtain
  const upstream = new THREE.Mesh(arcSlab(R - 0.01, R + 0.14, start + 0.05, arc - 0.1, 0.012), toon("#57c6ef"));
  upstream.position.y = 0.392;
  upstream.userData.noInk = true;
  const curtain = new THREE.Mesh(
    new THREE.CylinderGeometry(R - 0.012, R - 0.05, 0.35, 40, 1, true, start + 0.04, arc - 0.08),
    new THREE.MeshBasicMaterial({ map: water, side: THREE.DoubleSide }),
  );
  curtain.position.y = 0.18;
  curtain.userData.noInk = true;
  // the gorge: a pool, white foam where the water lands, the river flowing out to the camera
  const pool = new THREE.Mesh(new THREE.CircleGeometry(R + 0.16, 40), river);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.006;
  pool.userData.noInk = true;
  const outflow = box(0.36, 0.008, 0.3, river, 0, 0.006, R + 0.18);
  outflow.userData.noInk = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R - 0.07, 0.035, 8, 40, arc - 0.1), foam);
  ring.rotation.x = Math.PI / 2;
  ring.rotation.z = start + 0.05 - Math.PI / 2;
  ring.position.y = 0.02;
  ring.userData.noInk = true;
  g.add(wall, top, upstream, curtain, pool, outflow, ring);
  // spray rising off the plunge
  const mistMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, depthWrite: false });
  const mist = [];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.06 + (i % 3) * 0.03, 10, 8), mistMat);
    const a = start + ((i + 0.5) / 9) * arc;
    m.position.set(Math.sin(a) * (R - 0.12), 0.06 + (i % 2) * 0.05, Math.cos(a) * (R - 0.12));
    m.userData.noInk = true;
    m.userData.base = m.position.y;
    mist.push(m);
    g.add(m);
  }
  // the Maid of the Mist, nosing towards the falls
  const boat = new THREE.Group();
  const hull = box(0.12, 0.035, 0.05, toon("#2f6fd0"), 0, 0.02, 0);
  const cabin = box(0.07, 0.03, 0.04, toon("#ffffff"), -0.005, 0.05, 0);
  const crowd = box(0.05, 0.012, 0.036, toon("#4fa6ff"), -0.005, 0.071, 0);
  boat.add(hull, cabin, crowd);
  boat.position.set(0.05, 0, R * 0.55);
  boat.rotation.y = 0.5;
  g.add(boat);
  outline(g);
  g.userData.tick = (time) => {
    water.offset.y = (time * 0.9) % 1;
    boat.position.y = Math.sin(time * 2.2) * 0.006;
    boat.rotation.z = Math.sin(time * 1.7) * 0.06;
    mist.forEach((m, i) => {
      m.position.y = m.userData.base + Math.sin(time * 1.3 + i) * 0.02;
      m.scale.setScalar(1 + Math.sin(time * 0.9 + i * 1.7) * 0.1);
    });
  };
  return g;
}

/** San Jose: the Winchester Mystery House (mustard walls, red trim, towers everywhere) under palms. */
function winchesterHouse() {
  const g = new THREE.Group();
  const wall = toon("#e7b548");
  const trim = toon("#b8402c");
  const roof = toon("#6e2f2a");
  const glass = toon("#7fd3e6");
  const white = toon("#fff3dc");
  const lawn = toon("#6fae4a");
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.82, 0.04, 40), lawn);
  base.position.y = 0.02;
  g.add(base);
  g.add(box(0.5, 0.012, 0.36, toon("#d9cdb3"), 0, 0.045, 0.5)); // front path
  // a hip roof: a 4-sided cone squashed to the floor plan
  const hip = (w, d, h, x, y, z) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.71, h, 4), roof);
    m.rotation.y = Math.PI / 4;
    m.scale.set(w, 1, d);
    m.position.set(x, y + h / 2, z);
    return m;
  };
  // ground floor, upper floor, each with a red band and a row of windows
  const floors = [
    [0.04, 0.26, 0.92, 0.42],
    [0.3, 0.22, 0.72, 0.36],
  ];
  for (const [y, h, w, d] of floors) {
    g.add(box(w, h, d, wall, 0, y + h / 2, 0));
    g.add(box(w + 0.02, 0.025, d + 0.02, trim, 0, y + h, 0));
    const n = Math.round(w / 0.16);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w / n) * (i + 0.5);
      g.add(box(0.06, h * 0.5, 0.01, white, x, y + h * 0.52, d / 2 + 0.004));
      g.add(box(0.044, h * 0.4, 0.012, glass, x, y + h * 0.52, d / 2 + 0.006));
    }
  }
  g.add(hip(0.8, 0.44, 0.2, 0, 0.545, 0));
  // front gable over the porch, with columns
  g.add(box(0.36, 0.02, 0.14, trim, 0, 0.3, 0.27));
  for (const x of [-0.16, 0, 0.16]) g.add(box(0.02, 0.26, 0.02, white, x, 0.17, 0.33));
  const gable = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.14, 3), roof);
  gable.rotation.set(0, Math.PI, 0);
  gable.scale.set(1, 1, 0.5);
  gable.position.set(0, 0.38, 0.27);
  g.add(gable);
  // the towers that made it famous: a round turret, a square tower, a little cupola
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.62, 10), wall);
  turret.position.set(-0.46, 0.35, 0.08);
  const tCap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 10), roof);
  tCap.position.set(-0.46, 0.83, 0.08);
  g.add(turret, tCap, box(0.24, 0.025, 0.24, trim, -0.46, 0.62, 0.08));
  for (const y of [0.24, 0.48]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.07, 10, 1, true, -0.5, 1), glass);
    w.position.set(-0.46, y, 0.08);
    g.add(w);
  }
  g.add(box(0.2, 0.5, 0.2, wall, 0.38, 0.55, -0.02), box(0.22, 0.025, 0.22, trim, 0.38, 0.8, -0.02));
  g.add(box(0.07, 0.14, 0.01, glass, 0.38, 0.62, 0.085));
  g.add(hip(0.3, 0.3, 0.26, 0.38, 0.81, -0.02));
  g.add(box(0.1, 0.08, 0.1, wall, -0.05, 0.7, -0.05), hip(0.14, 0.14, 0.12, -0.05, 0.74, -0.05));
  // a spire on each tower
  for (const [x, y, z] of [[-0.46, 1.0, 0.08], [0.38, 1.07, -0.02]]) g.add(box(0.012, 0.08, 0.012, trim, x, y, z));
  // palms (Circle of Palms), leaning out either side
  const palm = (x, z, h, lean) => {
    const p = new THREE.Group();
    const trunk = toon("#9c7448");
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, h / 6, 7), trunk);
      seg.position.set(Math.sin((i / 6) * 1.2) * lean, (h / 6) * (i + 0.5), 0);
      p.add(seg);
    }
    const leaf = toon("#3f9e45");
    for (let i = 0; i < 7; i++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), leaf);
      f.scale.set(1, 0.14, 0.32);
      const a = (i / 7) * Math.PI * 2;
      f.position.set(Math.sin(1.2) * lean + Math.cos(a) * 0.12, h - 0.02 - (i % 2) * 0.02, Math.sin(a) * 0.12);
      f.rotation.set(0, -a, (i % 2 ? -0.35 : -0.2));
      p.add(f);
    }
    p.position.set(x, 0.04, z);
    return p;
  };
  g.add(palm(-0.68, 0.32, 0.72, -0.08), palm(0.7, 0.28, 0.62, 0.07), palm(0.62, -0.34, 0.5, 0.05));
  return outline(g);
}

/** Toronto: the CN Tower, with Niagara Falls just down the road. */
function toronto() {
  const g = new THREE.Group();
  const tower = cnTower();
  tower.position.set(-0.34, 0, -0.05);
  tower.scale.setScalar(1.15);
  const falls = niagaraFalls();
  falls.scale.setScalar(0.72);
  falls.position.set(0.4, 0, 0.0);
  falls.rotation.y = -0.15;
  g.add(tower, falls);
  g.userData.tick = (time) => {
    tower.userData.tick?.(time);
    falls.userData.tick?.(time);
  };
  return g;
}

/* ══ Southeast Asia set ═══════════════════════════════════════════════════════
 * Same cartoon look, built through a small kit: parts are collected per
 * material, their transforms baked, and merged into one mesh per material plus
 * one merged ink shell (each part inflated about its own centre), so a whole
 * landmark is a handful of draw calls on a phone.
 */

const INK = new THREE.MeshBasicMaterial({ color: 0x0a1a24, side: THREE.BackSide });
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Vector3();
const _sz = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

class Kit {
  constructor() {
    this.mats = new Map();
    this.ink = [];
  }

  /**
   * Adds a copy of `geo` with `mat` at (x, y, z). Options: rx/ry/rz (+ order),
   * or q (quaternion); s or sx/sy/sz; m (a parent Matrix4); ink false to skip
   * the outline; inkT for its thickness.
   */
  add(mat, geo, x = 0, y = 0, z = 0, o = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!mat.vertexColors && g.attributes.color) g.deleteAttribute("color");
    const sx = o.sx ?? o.s ?? 1;
    const sy = o.sy ?? o.s ?? 1;
    const sz = o.sz ?? o.s ?? 1;
    const q = o.q ?? _q.setFromEuler(_e.set(o.rx || 0, o.ry || 0, o.rz || 0, o.order || "XYZ"));
    const m = new THREE.Matrix4().compose(_p.set(x, y, z), q, _s.set(sx, sy, sz));
    if (o.m) m.premultiply(o.m);
    if (o.ink !== false) {
      g.computeBoundingBox();
      g.boundingBox.getCenter(_c);
      g.boundingBox.getSize(_sz);
      const t = o.inkT ?? 0.012;
      const shell = new THREE.BufferGeometry();
      shell.setAttribute("position", g.attributes.position.clone());
      shell.translate(-_c.x, -_c.y, -_c.z);
      shell.scale(1 + t / Math.max(_sz.x * sx, 1e-3), 1 + t / Math.max(_sz.y * sy, 1e-3), 1 + t / Math.max(_sz.z * sz, 1e-3));
      shell.translate(_c.x, _c.y, _c.z);
      shell.applyMatrix4(m);
      this.ink.push(shell);
    }
    g.applyMatrix4(m);
    if (!this.mats.has(mat)) this.mats.set(mat, []);
    this.mats.get(mat).push(g);
    return this;
  }

  /** A cylinder from point a to point b (radius r at a, o.r2 at b). */
  strut(mat, a, b, r, n = 6, o = {}) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize());
    return this.add(mat, CYL(o.r2 ?? r, r, len, n), (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, { ...o, q });
  }

  build(group = new THREE.Group()) {
    for (const [mat, list] of this.mats) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.userData.noInk = true;
      group.add(mesh);
      list.forEach((g) => g.dispose());
    }
    if (this.ink.length) {
      const shell = new THREE.Mesh(mergeGeometries(this.ink, false), INK);
      shell.userData.noInk = true;
      group.add(shell);
      this.ink.forEach((g) => g.dispose());
    }
    this.mats.clear();
    this.ink = [];
    return group;
  }
}

const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const CYL = (rt, rb, h, n = 12, open = false, t0 = 0, tl = Math.PI * 2) => new THREE.CylinderGeometry(rt, rb, h, n, 1, open, t0, tl);
const SPH = (r, w = 12, h = 8) => new THREE.SphereGeometry(r, w, h);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const lathe = (pts, n = 16) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y)), n);

/** A plan-view shape extruded upwards from y = 0 (shape y becomes -z). */
function prism(shape, h, curveSegments = 8) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** A side-view (x, y) shape extruded through z, centred. */
function slabXY(shape, depth, curveSegments = 10) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/** A gable roof: triangle w wide and h tall, running len along z, eaves on y = 0. */
function gableGeo(w, h, len) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  return slabXY(s, len);
}

/** A hip roof over a w × d rectangle (ridge along x), eaves on y = 0. */
function hipGeo(w, d, h) {
  const rl = Math.max(0, (w - d) / 2);
  const A = [-w / 2, 0, -d / 2], B = [w / 2, 0, -d / 2], C = [w / 2, 0, d / 2], D = [-w / 2, 0, d / 2];
  const R1 = [-rl, h, 0], R2 = [rl, h, 0];
  const tris = [D, C, R2, D, R2, R1, B, A, R1, B, R1, R2, A, D, R1, C, B, R2];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(tris.flat(), 3));
  geo.computeVertexNormals();
  return geo;
}

/** A flat arched opening (a decal facing +z) w wide and h tall, its sill on y = 0. */
function archGeo(w, h) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h - w / 2);
  s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
  s.closePath();
  return new THREE.ShapeGeometry(s, 8);
}

/** Seeded random (mulberry32) so builders look the same every time. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A tube along `curve` whose radius follows rAt(t), with uv (around, along). */
function taperTube(curve, segs, radial, rAt) {
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [];
  const uv = [];
  const idx = [];
  const n = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const r = rAt(t);
    for (let j = 0; j <= radial; j++) {
      const v = (j / radial) * Math.PI * 2;
      n.copy(frames.normals[i]).multiplyScalar(-Math.cos(v)).addScaledVector(frames.binormals[i], Math.sin(v));
      pos.push(p.x + r * n.x, p.y + r * n.y, p.z + r * n.z);
      uv.push(j / radial, t);
    }
  }
  for (let i = 1; i <= segs; i++) {
    for (let j = 1; j <= radial; j++) {
      const a = (radial + 1) * (i - 1) + (j - 1);
      const b = (radial + 1) * i + (j - 1);
      const c = (radial + 1) * i + j;
      const d = (radial + 1) * (i - 1) + j;
      idx.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Horizontal stripes (floors of a tower) as a repeating texture: a = facade, b = line. */
function stripeTex(a, b, repeatY = 20) {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 16;
  const x = c.getContext("2d");
  x.fillStyle = a;
  x.fillRect(0, 0, 4, 16);
  x.fillStyle = b;
  x.fillRect(0, 11, 4, 5);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fairy lights: round points that twinkle in tick(time). */
function twinkleLights(positions, palette, size = 0.02, seed = 7) {
  const rnd = seeded(seed);
  const n = positions.length;
  const pos = new Float32Array(n * 3);
  const base = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  const c = new THREE.Color();
  positions.forEach((p, i) => {
    pos.set([p.x, p.y, p.z], i * 3);
    c.set(palette[i % palette.length]);
    base.set([c.r, c.g, c.b], i * 3);
    phase[i] = rnd() * Math.PI * 2;
  });
  col.set(base);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const dot = document.createElement("canvas");
  dot.width = dot.height = 32;
  const g = dot.getContext("2d");
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.85)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(dot);
  const mat = new THREE.PointsMaterial({ size, map, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
  const pts = new THREE.Points(geo, mat);
  // point size is in world units and ignores the object's scale: follow it, so the
  // lights stay the same size relative to the landmark however big it is drawn
  pts.onBeforeRender = () => {
    mat.size = size * pts.matrixWorld.getMaxScaleOnAxis();
  };
  const tick = (time) => {
    for (let i = 0; i < n; i++) {
      const k = 0.35 + 0.65 * Math.max(0, Math.sin(time * 2.6 + phase[i]));
      col[i * 3] = base[i * 3] * k;
      col[i * 3 + 1] = base[i * 3 + 1] * k;
      col[i * 3 + 2] = base[i * 3 + 2] * k;
    }
    geo.attributes.color.needsUpdate = true;
  };
  return { pts, tick };
}

/** A rounded hill or lawn the landmark stands on. */
function mound(k, mat, r, h, x = 0, z = 0, sz = 1) {
  k.add(mat, new THREE.SphereGeometry(r, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2), x, 0, z, { sy: h / r, sz, ink: true });
}

/* ── Malaysia ─────────────────────────────────────────────────────────────── */

/** Kuala Lumpur: the Petronas Twin Towers, 8-point-star plans stepping back, skybridge and its V legs. */
function petronasTowers() {
  const k = new Kit();
  const steel = toon("#dbe3ea");
  const glass = toon("#4d6a88");
  const ledge = toon("#aebccb");
  const podium = toon("#b6c0ca");
  const star = (R) => {
    const s = new THREE.Shape();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? R * 0.8 : R;
      if (i === 0) s.moveTo(r * Math.cos(a), r * Math.sin(a));
      else s.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    s.closePath();
    return s;
  };
  k.add(podium, BOX(0.8, 0.06, 0.34), 0, 0.03, 0);
  k.add(glass, BOX(0.7, 0.025, 0.004), 0, 0.035, 0.171, { ink: false });
  for (const sx of [-1, 1]) {
    const x = sx * 0.17;
    const tiers = [[0.06, 0.52, 0.1], [0.52, 0.61, 0.09], [0.61, 0.68, 0.08], [0.68, 0.74, 0.07], [0.74, 0.79, 0.059], [0.79, 0.83, 0.048]];
    tiers.forEach(([y0, y1, R], i) => {
      k.add(steel, prism(star(R), y1 - y0), x, y0, 0);
      for (let y = y0 + 0.016; y < y1 - 0.01; y += 0.024) k.add(glass, prism(star(R * 1.008), 0.008), x, y, 0, { ink: false });
      if (i < tiers.length - 1) k.add(ledge, prism(star(R + 0.006), 0.01), x, y1 - 0.004, 0, { inkT: 0.006 });
    });
    for (const [y0, y1, rt, rb] of [[0.83, 0.865, 0.036, 0.042], [0.865, 0.89, 0.026, 0.031], [0.89, 0.906, 0.018, 0.022]]) {
      k.add(steel, CYL(rt, rb, y1 - y0, 16), x, (y0 + y1) / 2, 0);
    }
    k.add(steel, CYL(0.0015, 0.01, 0.11, 8), x, 0.96, 0);
    for (const [y, r] of [[0.925, 0.016], [0.95, 0.011]]) k.add(steel, new THREE.TorusGeometry(r, 0.003, 4, 16), x, y, 0, { rx: Math.PI / 2, ink: false });
  }
  // the skybridge on the 41st/42nd floors and its two-hinged legs
  k.add(steel, BOX(0.2, 0.034, 0.042), 0, 0.42, 0);
  k.add(glass, BOX(0.2, 0.01, 0.044), 0, 0.422, 0, { ink: false });
  for (const sx of [-1, 1]) for (const z of [-0.013, 0.013]) k.strut(ledge, V3(sx * 0.085, 0.3, z), V3(sx * 0.012, 0.404, z), 0.0055, 6, { inkT: 0.006 });
  return k.build();
}

/** Johor Bahru: Sultan Abu Bakar State Mosque, white Victorian-Moorish hall, blue roofs, clock-tower minarets. */
function sultanAbuBakarMosque() {
  const k = new Kit();
  const white = toon("#f7f4ec");
  const trim = toon("#d8cfbd");
  const roof = toon("#2f72bd");
  const win = toon("#27405f");
  const gold = toon("#f2c14e", { emissive: "#7a4d00", emissiveIntensity: 0.35 });
  const lawn = toon("#6fae4a");
  const stone = toon("#d3cab6");
  mound(k, lawn, 0.62, 0.07, 0, 0, 0.72);
  k.add(stone, BOX(0.94, 0.035, 0.52), 0, 0.075, 0);
  const W = 0.72, D = 0.36, y0 = 0.092, H = 0.2;
  k.add(white, BOX(W, H, D), 0, y0 + H / 2, 0);
  k.add(trim, BOX(W + 0.02, 0.016, D + 0.02), 0, y0 + H, 0);
  // arcades: dark arches in a cream surround, two storeys, front and sides
  const arcade = (n, w, h, y, len, place) => {
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + (len / n) * (i + 0.5);
      place(t, w, h, y);
    }
  };
  const front = (t, w, h, y) => {
    for (const s of [1, -1]) {
      k.add(trim, archGeo(w + 0.014, h + 0.01), t, y - 0.005, s * (D / 2 + 0.002), { ry: s > 0 ? 0 : Math.PI, ink: false });
      k.add(win, archGeo(w, h), t, y, s * (D / 2 + 0.004), { ry: s > 0 ? 0 : Math.PI, ink: false });
    }
  };
  const side = (t, w, h, y) => {
    for (const s of [1, -1]) {
      k.add(trim, archGeo(w + 0.014, h + 0.01), s * (W / 2 + 0.002), y - 0.005, t, { ry: (s * Math.PI) / 2, ink: false });
      k.add(win, archGeo(w, h), s * (W / 2 + 0.004), y, t, { ry: (s * Math.PI) / 2, ink: false });
    }
  };
  arcade(9, 0.044, 0.085, y0 + 0.02, W - 0.12, front);
  arcade(9, 0.03, 0.045, y0 + 0.13, W - 0.12, front);
  arcade(4, 0.044, 0.085, y0 + 0.02, D - 0.1, side);
  arcade(4, 0.03, 0.045, y0 + 0.13, D - 0.1, side);
  // blue hip roof, with a raised clerestory and its own roof in the middle
  k.add(roof, hipGeo(W + 0.05, D + 0.05, 0.11), 0, y0 + H + 0.008, 0);
  k.add(white, BOX(0.3, 0.07, 0.17), 0, y0 + H + 0.09, 0);
  for (let i = 0; i < 5; i++) k.add(win, archGeo(0.026, 0.04), -0.12 + i * 0.06, y0 + H + 0.07, 0.086, { ink: false });
  k.add(roof, hipGeo(0.35, 0.22, 0.09), 0, y0 + H + 0.125, 0);
  // a cupola on the ridge
  k.add(white, CYL(0.03, 0.03, 0.04, 8), 0, y0 + H + 0.2, 0);
  k.add(roof, new THREE.SphereGeometry(0.034, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, y0 + H + 0.22, 0, { sy: 1.4 });
  k.add(gold, CYL(0.002, 0.005, 0.04, 6), 0, y0 + H + 0.287, 0, { ink: false });
  // four corner minarets, like Victorian clock towers, plus a front entrance tower
  const minaret = (x, z, top, w) => {
    k.add(white, BOX(w, top - y0, w), x, (y0 + top) / 2, z);
    for (const y of [y0 + H, top - 0.1]) k.add(trim, BOX(w + 0.016, 0.014, w + 0.016), x, y, z, { inkT: 0.006 });
    for (const [dx, dz, ry] of [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]]) {
      k.add(win, archGeo(w * 0.42, 0.06), x + dx * (w / 2 + 0.002), top - 0.085, z + dz * (w / 2 + 0.002), { ry, ink: false });
    }
    k.add(trim, BOX(w + 0.024, 0.014, w + 0.024), x, top, z);
    k.add(white, CYL(w * 0.42, w * 0.42, 0.06, 8), x, top + 0.037, z);
    k.add(roof, new THREE.SphereGeometry(w * 0.47, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), x, top + 0.067, z, { sy: 1.35 });
    k.add(gold, CYL(0.0015, 0.004, 0.035, 6), x, top + 0.067 + w * 0.63 + 0.015, z, { ink: false });
  };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) minaret(sx * (W / 2 + 0.005), sz * (D / 2 + 0.005), 0.52, 0.07);
  k.add(white, BOX(0.15, 0.22, 0.07), 0, y0 + 0.11, D / 2 + 0.035);
  k.add(win, archGeo(0.06, 0.13), 0, y0, D / 2 + 0.072, { ink: false });
  minaret(0, D / 2 + 0.035, 0.62, 0.09);
  return k.build();
}

/** Kuala Lumpur: Merdeka 118, a faceted songket-pattern glass tower with a needle spire. */
function merdeka118() {
  const k = new Kit();
  const glass = toon("#8eb8da");
  const podium = toon("#a9b8c6");
  const spire = toon("#dfe8ef");
  k.add(podium, BOX(0.42, 0.05, 0.34), 0, 0.025, 0);
  k.add(podium, BOX(0.28, 0.045, 0.26), -0.02, 0.07, 0, { inkT: 0.006 });
  // rings alternate by half a facet, so the skin folds into diamonds
  const n = 6;
  const rings = [];
  const N = 13;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = 0.09 + t * 0.67;
    // a gentle taper, then the crown folds in sharply to meet the spire
    let r = 0.105 * (1 - 0.3 * Math.pow(t, 1.4));
    if (t > 0.78) r *= 1 - Math.pow((t - 0.78) / 0.22, 0.9) * 0.88;
    rings.push([y, r]);
  }
  const pos = [];
  const ring = (i) => {
    const [y, r] = rings[i];
    const off = (i % 2) * 0.5;
    return Array.from({ length: n }, (_, j) => {
      const a = ((j + off) / n) * Math.PI * 2;
      return [r * Math.sin(a), y, r * Math.cos(a)];
    });
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const L = ring(i);
    const U = ring(i + 1);
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      if (i % 2 === 0) pos.push(...L[j], ...L[j1], ...U[j], ...U[j], ...L[j1], ...U[j1]);
      else pos.push(...L[j], ...L[j1], ...U[j1], ...L[j], ...U[j1], ...U[j]);
    }
  }
  const top = ring(rings.length - 1);
  const yTop = rings[rings.length - 1][0];
  for (let j = 0; j < n; j++) pos.push(...top[j], ...top[(j + 1) % n], 0, yTop + 0.012, 0);
  const skin = new THREE.BufferGeometry();
  skin.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  skin.computeVertexNormals();
  k.add(glass, skin);
  // the spire, in segments
  k.add(spire, CYL(0.0025, 0.017, 0.24, 6), 0, yTop + 0.12, 0);
  for (const [y, r] of [[yTop + 0.04, 0.017], [yTop + 0.085, 0.013], [yTop + 0.13, 0.009]]) k.add(spire, CYL(r, r, 0.008, 6), 0, y, 0, { ink: false });
  const g = k.build();
  // the facet seams, drawn as light lines over the glass
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(skin, 1), new THREE.LineBasicMaterial({ color: "#eef7ff", transparent: true, opacity: 0.55 }));
  g.add(edges);
  return g;
}

/** Iskandar Puteri: the Legoland Malaysia gate, a castle arch of toy bricks on a baseplate. */
function legolandGate() {
  const k = new Kit();
  const red = toon("#e3262f");
  const yellow = toon("#ffcd03");
  const blue = toon("#0b62c9");
  const green = toon("#3aa335");
  const white = toon("#f4f4f4");
  const stud = (mat, x, y, z, r = 0.016) => k.add(mat, CYL(r, r, 0.014, 10), x, y + 0.007, z, { inkT: 0.005 });
  k.add(green, BOX(1.12, 0.03, 0.56), 0, 0.015, 0);
  for (let x = -0.5; x <= 0.51; x += 0.1) for (const z of [-0.2, 0.2]) if (Math.abs(x) > 0.45 || Math.abs(x) < 0.12) stud(green, x, 0.03, z);
  // two brick towers: courses alternate direction (and colour), seams showing
  const C = 0.058;
  for (const sx of [-1, 1]) {
    const x0 = sx * 0.33;
    for (let c = 0; c < 9; c++) {
      const y = 0.03 + c * C + C / 2;
      const mat = c % 2 ? yellow : red;
      if (c % 2 === 0) for (const d of [-0.05, 0.05]) k.add(mat, BOX(0.096, C - 0.003, 0.2), x0 + d, y, 0);
      else for (const d of [-0.05, 0.05]) k.add(mat, BOX(0.2, C - 0.003, 0.096), x0, y, d);
    }
    // battlements: four 2×2 bricks with studs
    const yb = 0.03 + 9 * C;
    for (const dx of [-0.065, 0.065]) {
      for (const dz of [-0.065, 0.065]) {
        k.add(blue, BOX(0.07, C - 0.003, 0.07), x0 + dx, yb + C / 2, dz);
        for (const ex of [-0.017, 0.017]) for (const ez of [-0.017, 0.017]) stud(blue, x0 + dx + ex, yb + C, dz + ez, 0.012);
      }
    }
  }
  // the arch spanning the towers, a sign brick on top, studs along it
  const a = new THREE.Shape();
  a.moveTo(-0.23, 0);
  a.lineTo(-0.19, 0);
  a.absarc(0, 0, 0.19, Math.PI, 0, true);
  a.lineTo(0.23, 0);
  a.lineTo(0.23, 0.26);
  a.lineTo(-0.23, 0.26);
  a.closePath();
  k.add(blue, slabXY(a, 0.16, 20), 0, 0.3, 0);
  for (let i = -2; i <= 2; i++) for (const z of [-0.04, 0.04]) stud(blue, i * 0.08, 0.56, z);
  k.add(yellow, BOX(0.36, 0.17, 0.035), 0, 0.665, 0.0);
  k.add(red, BOX(0.32, 0.13, 0.04), 0, 0.665, 0.0);
  // a white 2×4 brick, the emblem on the sign
  k.add(white, BOX(0.14, 0.05, 0.03), 0, 0.655, 0.03);
  for (let i = 0; i < 4; i++) for (const dy of [-0.012, 0.012]) k.add(white, CYL(0.009, 0.009, 0.012, 10), -0.051 + i * 0.034, 0.655 + dy, 0.05, { rx: Math.PI / 2, inkT: 0.004 });
  // loose bricks by the gate
  for (const [x, z, mat, ry] of [[-0.12, 0.2, yellow, 0.3], [0.15, 0.22, red, -0.2], [0.05, 0.16, blue, 0.9]]) {
    k.add(mat, BOX(0.09, 0.04, 0.045), x, 0.05, z, { ry });
    for (const d of [-0.022, 0.022]) stud(mat, x + Math.cos(ry) * d, 0.07, z - Math.sin(ry) * d, 0.012);
  }
  // flag poles
  for (const sx of [-1, 1]) k.add(white, CYL(0.005, 0.005, 0.22, 6), sx * 0.33, 0.71, 0, { inkT: 0.005 });
  const g = k.build();
  const flags = [];
  for (const [sx, col] of [[-1, "#ffcd03"], [1, "#e3262f"]]) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(0.12, -0.035);
    s.lineTo(0, -0.07);
    s.closePath();
    const f = new THREE.Mesh(new THREE.ShapeGeometry(s), toon(col, { side: THREE.DoubleSide }));
    f.position.set(sx * 0.33, 0.815, 0);
    f.userData.noInk = true;
    flags.push(f);
    g.add(f);
  }
  g.userData.tick = (time) => flags.forEach((f, i) => (f.rotation.y = Math.sin(time * 2.4 + i) * 0.35));
  return g;
}

/* ── Singapore ────────────────────────────────────────────────────────────── */

/** Singapore: Marina Bay Sands, three forked towers under the SkyPark, the ArtScience lotus in front. */
function marinaBaySands() {
  const k = new Kit();
  const facade = toon("#c9d6e2", { map: stripeTex("#d3dfea", "#7f97ad", 36) });
  const hull = toon("#5d6c7a");
  const deck = toon("#eef2f5");
  const pool = toon("#47c3ee");
  const tree = toon("#4f9a45");
  const base = toon("#b7b3a8");
  const lotus = toon("#f6f4ee");
  // the waterfront podium and the bay
  k.add(base, BOX(1.36, 0.05, 0.36), 0, 0.025, -0.02);
  const bay = new THREE.Mesh(new THREE.CircleGeometry(1, 40), toon("#3fb6e0"));
  // three towers: a straight leg and a curved leg that meet two-thirds up
  const tw = new THREE.Shape();
  tw.moveTo(-0.09, 0);
  tw.lineTo(-0.09, 0.8);
  tw.lineTo(0.085, 0.8);
  tw.quadraticCurveTo(0.09, 0.35, 0.165, 0);
  tw.lineTo(0.07, 0);
  tw.quadraticCurveTo(0.03, 0.3, -0.005, 0.5);
  tw.lineTo(-0.02, 0);
  tw.closePath();
  const towerGeo = slabXY(tw, 0.11, 16);
  for (const x of [-0.4, -0.02, 0.36]) k.add(facade, towerGeo, x, 0.05, 0);
  // the SkyPark: a ship-shaped deck across all three, cantilevered off the north end
  const sp = new THREE.Shape();
  sp.moveTo(-0.58, 0);
  sp.quadraticCurveTo(-0.56, 0.065, -0.45, 0.07);
  sp.lineTo(0.62, 0.07);
  sp.quadraticCurveTo(0.76, 0.06, 0.8, 0);
  sp.quadraticCurveTo(0.76, -0.06, 0.62, -0.07);
  sp.lineTo(-0.45, -0.07);
  sp.quadraticCurveTo(-0.56, -0.065, -0.58, 0);
  const hullGeo = prism(sp, 0.035, 12);
  k.add(hull, hullGeo, 0, 0.85, 0);
  k.add(deck, prism(sp, 0.012, 12), 0, 0.885, 0, { sx: 0.98, sz: 0.9 });
  k.add(pool, BOX(0.42, 0.006, 0.05), 0.38, 0.899, 0.025, { ink: false });
  for (let i = 0; i < 12; i++) k.add(tree, SPH(0.018, 8, 6), -0.48 + i * 0.07, 0.905, -0.035, { ink: false });
  // the ArtScience Museum, a white lotus by the water
  const lx = -0.5, lz = 0.33;
  k.add(base, CYL(0.07, 0.08, 0.04, 16), lx, 0.02, lz);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const h = 0.1 + (i % 3) * 0.025;
    k.add(lotus, SPH(1, 10, 8), lx + Math.sin(a) * 0.045, 0.04 + h * 0.85, lz + Math.cos(a) * 0.045, { ry: a, rx: 0.5, order: "YXZ", sx: 0.032, sy: h, sz: 0.018, inkT: 0.008 });
  }
  const g = k.build();
  bay.scale.set(0.9, 0.42, 1);
  bay.rotation.x = -Math.PI / 2;
  bay.position.set(0, 0.003, 0.3);
  bay.userData.noInk = true;
  g.add(bay);
  return g;
}

/** Singapore: the Merlion, lion head on a fish body, spouting into the bay. */
function merlion() {
  const k = new Kit();
  const white = toon("#fbfaf5");
  const shade = toon("#d9d6cc");
  const dark = toon("#3d3a36");
  const stone = toon("#a7a196");
  // a rock pedestal with a wave-carved rim
  k.add(stone, CYL(0.2, 0.22, 0.1, 20), 0, 0.05, 0);
  k.add(shade, new THREE.TorusGeometry(0.2, 0.02, 6, 28), 0, 0.1, 0, { rx: Math.PI / 2 });
  // the fish body: a seated coil, a stout upright torso, the tail curling round the side and up
  k.add(white, SPH(0.13, 18, 12), 0, 0.15, 0.0, { sy: 0.5 });
  const torso = new THREE.CatmullRomCurve3([V3(0, 0.12, -0.01), V3(0, 0.3, 0.0), V3(0, 0.46, 0.02), V3(0, 0.58, 0.03)]);
  k.add(white, taperTube(torso, 10, 16, (t) => 0.115 - 0.035 * t));
  const tail = new THREE.CatmullRomCurve3([V3(0.02, 0.15, -0.09), V3(0.13, 0.15, -0.1), V3(0.19, 0.2, -0.01), V3(0.18, 0.31, 0.05), V3(0.13, 0.4, 0.05)]);
  k.add(white, taperTube(tail, 16, 10, (t) => 0.07 * (1 - t) + 0.014));
  for (const s of [-1, 1]) k.add(white, SPH(1, 10, 8), 0.12 + s * 0.02, 0.45, 0.05, { rz: s * 0.55, sx: 0.022, sy: 0.07, sz: 0.012, inkT: 0.006 });
  // scales: offset rows of shallow scallops on the chest
  for (let r = 0; r < 4; r++) {
    for (let i = -1; i <= 1; i++) {
      const x = (i + (r % 2) * 0.5 - 0.25) * 0.045;
      k.add(shade, new THREE.TorusGeometry(0.018, 0.004, 4, 10, Math.PI), x, 0.23 + r * 0.06, 0.1 - r * 0.004, { rz: Math.PI, ink: false });
    }
  }
  // pectoral fins
  for (const s of [-1, 1]) k.add(white, SPH(1, 10, 8), s * 0.11, 0.32, 0.04, { rz: s * 0.7, sx: 0.014, sy: 0.07, sz: 0.045, inkT: 0.006 });
  // the lion head: a thick mane of curls, muzzle, open mouth, eyes
  const hy = 0.7, hz = 0.04;
  k.add(white, SPH(0.105, 18, 14), 0, hy, hz);
  for (let ring = 0; ring < 3; ring++) {
    const n = 16 - ring * 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.35;
      const rr = 0.12 - ring * 0.035;
      k.add(ring === 1 ? shade : white, SPH(0.05 - ring * 0.008, 8, 6), Math.cos(a) * rr, hy + Math.sin(a) * rr, hz - 0.03 - ring * 0.045, { inkT: 0.008 });
    }
  }
  k.add(white, SPH(1, 14, 10), 0, hy - 0.04, hz + 0.09, { sx: 0.072, sy: 0.055, sz: 0.06 });
  k.add(dark, SPH(1, 12, 8), 0, hy - 0.07, hz + 0.135, { sx: 0.04, sy: 0.024, sz: 0.022, ink: false });
  k.add(shade, SPH(0.02, 10, 8), 0, hy - 0.012, hz + 0.15, { sx: 1.3, ink: false });
  for (const s of [-1, 1]) {
    k.add(dark, SPH(0.014, 10, 8), s * 0.044, hy + 0.03, hz + 0.093, { ink: false });
    k.add(white, BOX(0.048, 0.014, 0.024), s * 0.042, hy + 0.052, hz + 0.092, { rz: s * -0.3, inkT: 0.005 });
    k.add(white, SPH(0.026, 10, 8), s * 0.085, hy + 0.09, hz - 0.01);
  }
  const g = k.build();
  // the jet of water from the mouth, scrolling
  const water = waterTexture();
  water.repeat.set(1, 3);
  const jet = new THREE.Mesh(
    taperTube(new THREE.CatmullRomCurve3([V3(0, hy - 0.07, hz + 0.145), V3(0, hy - 0.045, hz + 0.27), V3(0, hy - 0.12, hz + 0.44), V3(0, 0.26, hz + 0.58), V3(0, 0.02, hz + 0.66)]), 24, 8, (t) => 0.016 + 0.022 * t),
    new THREE.MeshBasicMaterial({ map: water, transparent: true, opacity: 0.88, depthWrite: false }),
  );
  jet.userData.noInk = true;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(0.5, 36), toon("#3fb6e0"));
  pool.rotation.x = -Math.PI / 2;
  pool.scale.set(1, 1.3, 1);
  pool.position.set(0, 0.003, 0.3);
  pool.userData.noInk = true;
  const splash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.8 }));
  splash.scale.set(1.2, 0.35, 1);
  splash.position.set(0, 0.01, hz + 0.66);
  splash.userData.noInk = true;
  g.add(jet, pool, splash);
  g.rotation.y = -0.2;
  const outer = new THREE.Group();
  outer.add(g);
  outer.userData.tick = (time) => {
    water.offset.y = -(time * 1.4) % 1;
    splash.scale.x = 1.2 + Math.sin(time * 6) * 0.12;
  };
  return outer;
}

/** Singapore: Supertree Grove at Gardens by the Bay, with the OCBC Skyway and twinkling canopies. */
function supertreeGrove() {
  const k = new Kit();
  const trunkTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d");
    x.fillStyle = "#93367f";
    x.fillRect(0, 0, 64, 64);
    x.fillStyle = "#5c9a46";
    for (let i = 0; i < 9; i++) {
      x.beginPath();
      x.ellipse((i * 23) % 64, (i * 37) % 64, 3 + (i % 3), 5 + (i % 4), 0, 0, Math.PI * 2);
      x.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 4);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const canopyTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d");
    x.strokeStyle = "#b14aa6";
    x.lineWidth = 5;
    for (let i = -64; i < 128; i += 16) {
      x.beginPath();
      x.moveTo(i, 0);
      x.lineTo(i + 64, 64);
      x.moveTo(i + 64, 0);
      x.lineTo(i, 64);
      x.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const trunk = toon("#ffffff", { map: trunkTex });
  const canopy = toon("#ffffff", { map: canopyTex, alphaTest: 0.5, side: THREE.DoubleSide });
  const rib = toon("#7c2c78");
  const walk = toon("#4b5560");
  const lawn = toon("#3f7f3a");
  k.add(lawn, CYL(0.62, 0.64, 0.03, 40), 0, 0.015, 0, { sz: 0.78 });
  const lights = [];
  const tree = (x, z, h, rc) => {
    const ct = h * 0.82;
    k.add(trunk, lathe([[0.06, 0], [0.05, 0.05], [0.036, h * 0.3], [0.028, h * 0.6], [0.026, ct], [0.032, ct + 0.012], [0, ct + 0.014]], 14), x, 0.03, z, { inkT: 0.008 });
    k.add(canopy, lathe([[0.03, 0], [rc * 0.45, (h - ct) * 0.45], [rc, h - ct]], 18), x, 0.03 + ct, z, { ink: false });
    k.add(rib, new THREE.TorusGeometry(rc, 0.007, 5, 28), x, 0.03 + h, z, { rx: Math.PI / 2, inkT: 0.006 });
    k.add(rib, new THREE.TorusGeometry(rc * 0.45, 0.005, 4, 20), x, 0.03 + ct + (h - ct) * 0.45, z, { rx: Math.PI / 2, ink: false });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      k.strut(rib, V3(x + Math.sin(a) * 0.03, 0.03 + ct, z + Math.cos(a) * 0.03), V3(x + Math.sin(a) * rc, 0.03 + h, z + Math.cos(a) * rc), 0.004, 4, { ink: false });
      lights.push(V3(x + Math.sin(a + 0.3) * rc, 0.035 + h, z + Math.cos(a + 0.3) * rc));
      lights.push(V3(x + Math.sin(a) * rc * 0.6, 0.03 + ct + (h - ct) * 0.6, z + Math.cos(a) * rc * 0.6));
    }
    for (let i = 0; i < 6; i++) lights.push(V3(x + Math.sin(i * 2.1) * 0.035, 0.08 + i * h * 0.12, z + Math.cos(i * 2.1) * 0.035));
  };
  const trees = [[0.02, -0.12, 1.0, 0.21], [-0.36, 0.06, 0.74, 0.16], [0.36, 0.04, 0.7, 0.16], [-0.12, 0.3, 0.54, 0.13], [0.2, 0.3, 0.5, 0.12], [-0.46, -0.28, 0.56, 0.13], [0.46, -0.3, 0.6, 0.13]];
  trees.forEach(([x, z, h, rc]) => tree(x, z, h, rc));
  // the OCBC Skyway, curving between two of the trees
  const sky = new THREE.CatmullRomCurve3([V3(-0.36, 0.44, 0.06), V3(-0.15, 0.44, 0.16), V3(0.15, 0.44, 0.15), V3(0.36, 0.44, 0.04)]);
  k.add(walk, taperTube(sky, 24, 6, () => 0.016));
  k.add(walk, taperTube(sky, 24, 4, () => 0.004), 0, 0.03, 0, { ink: false });
  for (let i = 0; i <= 10; i++) {
    const p = sky.getPointAt(i / 10);
    k.add(walk, BOX(0.004, 0.03, 0.004), p.x, p.y + 0.015, p.z, { ink: false });
  }
  const g = k.build();
  const tw = twinkleLights(lights, ["#fff1b8", "#ff8ad8", "#8fd3ff", "#c79bff", "#ffffff"], 0.11);
  g.add(tw.pts);
  g.userData.tick = tw.tick;
  return g;
}

/* ── Vietnam ──────────────────────────────────────────────────────────────── */

/** Da Nang: the Golden Bridge at Ba Na Hills, held up by two giant mossy stone hands. */
function goldenBridge() {
  const k = new Kit();
  const gold = toon("#efbf4a");
  const goldD = toon("#b98a2a");
  const rail = toon("#f4cf6a", { side: THREE.DoubleSide });
  const stone = toon("#8f938a");
  const moss = toon("#6d8d4c");
  const hill = toon("#3f8a45");
  const pine = toon("#2f6e3a");
  const flower = toon("#b48be6");
  const rnd = seeded(11);
  // the mountainside, forested
  mound(k, hill, 0.8, 0.2, 0, -0.05, 0.75);
  const hillY = (x, z) => Math.max(0, 0.2 * Math.sqrt(Math.max(0, 1 - (x / 0.8) ** 2 - ((z + 0.05) / 0.6) ** 2)));
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 0.3 + rnd() * 0.45;
    const x = Math.sin(a) * r;
    const z = -0.05 + Math.cos(a) * r * 0.72;
    if (z > 0.15 && Math.abs(x) < 0.5) continue;
    const h = 0.09 + rnd() * 0.08;
    k.add(pine, new THREE.ConeGeometry(0.038, h, 7), x, hillY(x, z) + h / 2 - 0.01, z, { inkT: 0.008 });
  }
  // the deck: a golden ribbon curving out over the valley
  const R = 0.42, a0 = -1.15, len = 2.3, deckY = 0.5, W = 0.055;
  k.add(gold, arcSlab(R - W, R + W, a0, len, 0.03), 0, deckY, 0);
  k.add(goldD, arcSlab(R - W - 0.002, R + W + 0.002, a0, len, 0.01), 0, deckY - 0.005, 0, { ink: false });
  for (const r of [R - W + 0.002, R + W - 0.002]) {
    k.add(rail, CYL(r, r, 0.03, 40, true, a0, len), 0, deckY + 0.05, 0, { ink: false });
    for (let a = a0; a <= a0 + len + 1e-6; a += 0.08) k.add(goldD, BOX(0.006, 0.034, 0.006), Math.sin(a) * r, deckY + 0.047, Math.cos(a) * r, { ink: false });
    for (let a = a0 + 0.04; a < a0 + len; a += 0.06) k.add(flower, SPH(0.012, 6, 4), Math.sin(a) * (r * 0.975), deckY + 0.036, Math.cos(a) * (r * 0.975), { ink: false });
  }
  // the hands: weathered forearms out of the forest, palms under the deck,
  // fingers curling up round its outer edge and the thumb round the inner one
  const hand = (a) => {
    const t = V3(Math.cos(a), 0, -Math.sin(a));
    const n = V3(Math.sin(a), 0, Math.cos(a));
    const m = new THREE.Matrix4().makeBasis(t, UP, n).setPosition(Math.sin(a) * R, 0, Math.cos(a) * R);
    const P = (x, y, z) => V3(x, y, z).applyMatrix4(m);
    const wy = deckY - 0.06;
    k.strut(stone, P(0, 0.02, -0.07), P(0, wy - 0.02, -0.02), 0.095, 14, { r2: 0.075 });
    k.add(moss, SPH(1, 12, 8), 0, 0.16, -0.07, { m, sx: 0.1, sy: 0.14, sz: 0.1, inkT: 0.008 });
    for (const [bx, bz, br] of [[-0.11, -0.02, 0.06], [0.1, -0.08, 0.055], [0.02, 0.06, 0.05], [-0.06, -0.14, 0.05]]) k.add(pine, SPH(br, 10, 8), bx, hillY(0, 0) * 0.5 + br * 0.5, bz - 0.07, { m, inkT: 0.008 });
    k.add(stone, SPH(1, 16, 12), 0, wy, 0.0, { m, sx: 0.13, sy: 0.055, sz: 0.1 });
    k.add(moss, SPH(1, 10, 8), 0.03, wy - 0.03, -0.03, { m, sx: 0.07, sy: 0.03, sz: 0.06, ink: false });
    [-0.1, -0.035, 0.035, 0.1].forEach((x, i) => {
      const s = i === 0 ? 0.86 : i === 3 ? 0.95 : 1;
      const pts = [P(x, wy, 0.07), P(x * 1.04, wy + 0.01, 0.125 * s), P(x * 1.04, deckY + 0.02 * s, 0.135 * s), P(x, deckY + 0.08 * s, 0.105 * s)];
      for (let j = 0; j < 3; j++) {
        const r = (0.034 - j * 0.004) * (0.9 + 0.1 * s);
        k.strut(j === 2 && i % 2 ? moss : stone, pts[j], pts[j + 1], r, 8, { r2: r * 0.95, inkT: 0.008 });
        k.add(stone, SPH(r, 8, 6), pts[j + 1].x, pts[j + 1].y, pts[j + 1].z, { ink: false });
      }
    });
    const th = [P(-0.11, wy, -0.05), P(-0.145, wy + 0.05, -0.105), P(-0.12, deckY + 0.06, -0.095)];
    k.strut(stone, th[0], th[1], 0.038, 10, { r2: 0.034 });
    k.strut(stone, th[1], th[2], 0.032, 10, { r2: 0.028 });
    k.add(stone, SPH(0.034, 10, 8), th[1].x, th[1].y, th[1].z, { ink: false });
    k.add(stone, SPH(0.028, 10, 8), th[2].x, th[2].y, th[2].z, { ink: false });
  };
  hand(-0.4);
  hand(0.4);
  return k.build();
}

/** Hoi An: the Japanese Covered Bridge, a humped wooden bridge with its temple, lanterns aglow. */
function coveredBridge() {
  const k = new Kit();
  const wood = toon("#7a2c22");
  const woodL = toon("#a8463a");
  const tile = toon("#8a7a68");
  const ridge = toon("#e2d6c0");
  const plaster = toon("#efc650");
  const stone = toon("#b9ad97");
  const win = toon("#2b1a14");
  const roofOld = toon("#8a4b32");
  const half = 0.38;
  const yTop = (x) => 0.25 + 0.05 * (1 - (x / half) ** 2);
  // banks, and a yellow shophouse on each side
  for (const sx of [-1, 1]) {
    k.add(stone, BOX(0.26, 0.08, 0.52), sx * (half + 0.14), 0.04, -0.02);
    k.add(plaster, BOX(0.2, 0.22, 0.17), sx * (half + 0.16), 0.19, -0.15);
    k.add(roofOld, hipGeo(0.25, 0.22, 0.08), sx * (half + 0.16), 0.3, -0.15);
    k.add(win, BOX(0.06, 0.09, 0.004), sx * (half + 0.16), 0.13, -0.064, { ink: false });
    k.add(roofOld, BOX(0.21, 0.01, 0.05), sx * (half + 0.16), 0.2, -0.045, { rx: 0.35 });
  }
  // stone piers
  for (const x of [-0.2, 0.2]) k.add(stone, BOX(0.07, 0.16, 0.2), x, 0.08, 0);
  // the body, side-on: a hump of dark wood with a band of openings
  const body = new THREE.Shape();
  body.moveTo(-half, 0.14);
  body.quadraticCurveTo(0, 0.24, half, 0.14);
  body.lineTo(half, yTop(half));
  body.quadraticCurveTo(0, yTop(0) + 0.05, -half, yTop(-half));
  body.closePath();
  k.add(wood, slabXY(body, 0.17, 16));
  const N = 9;
  for (let i = 0; i < N; i++) {
    const x = -half + (2 * half * (i + 0.5)) / N;
    const slope = Math.atan((-0.1 * x) / half ** 2);
    for (const s of [1, -1]) {
      k.add(win, BOX(0.052, 0.042, 0.004), x, yTop(x) - 0.04, s * 0.087, { rz: slope, ink: false });
      k.add(woodL, BOX(0.08, 0.008, 0.006), x, yTop(x) - 0.07, s * 0.088, { rz: slope, ink: false });
    }
  }
  // tiled roof following the hump, with a pale ridge and upturned ends
  const segs = 12;
  for (let i = 0; i < segs; i++) {
    const xa = -half - 0.03 + ((2 * half + 0.06) * i) / segs;
    const xb = xa + (2 * half + 0.06) / segs;
    const xm = (xa + xb) / 2;
    const rz = Math.atan2(yTop(Math.max(-half, Math.min(half, xb))) - yTop(Math.max(-half, Math.min(half, xa))), xb - xa);
    k.add(tile, gableGeo(0.25, 0.075, (xb - xa) * 1.06), xm, yTop(Math.max(-half, Math.min(half, xm))) - 0.003, 0, { ry: Math.PI / 2, rz, order: "ZYX" });
    k.add(ridge, BOX((xb - xa) * 1.06, 0.014, 0.018), xm, yTop(Math.max(-half, Math.min(half, xm))) + 0.074, 0, { rz, ink: false });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(tile, new THREE.ConeGeometry(0.012, 0.06, 6), sx * (half + 0.04), yTop(half) + 0.02, sz * 0.13, { rz: -sx * 0.9 });
  // the little temple built out over the water, its roof at right angles
  k.add(stone, BOX(0.15, 0.14, 0.1), 0, 0.07, 0.14);
  k.add(plaster, BOX(0.16, 0.12, 0.11), 0, 0.2, 0.14);
  k.add(wood, BOX(0.05, 0.08, 0.004), 0, 0.19, 0.197, { ink: false });
  k.add(tile, hipGeo(0.24, 0.2, 0.08), 0, 0.26, 0.15, { ry: Math.PI / 2 });
  k.add(ridge, BOX(0.012, 0.014, 0.06), 0, 0.338, 0.15, { ink: false });
  for (const sx of [-1, 1]) k.add(tile, new THREE.ConeGeometry(0.01, 0.045, 6), sx * 0.1, 0.27, 0.25, { rz: -sx * 0.9 });
  const g = k.build();
  // lanterns under the eaves and on the houses
  const colours = ["#ff3b30", "#ffcc33", "#ff8a1f", "#ff5fa2"];
  const mats = colours.map((c) => toon(c, { emissive: c, emissiveIntensity: 0.8 }));
  const capMat = toon("#c9932b");
  const spots = [];
  for (const x of [-0.33, -0.25, -0.17, 0.17, 0.25, 0.33]) spots.push([x, null, 0.135]);
  for (const sx of [-1, 1]) spots.push([sx * 0.085, 0.235, 0.215]);
  for (const sx of [-1, 1]) for (const dx of [-0.06, 0.06]) spots.push([sx * (half + 0.16) + dx, 0.26, -0.035]);
  spots.forEach(([x, y, z], i) => {
    const ly = y ?? yTop(x) - 0.03;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), mats[i % mats.length]);
    l.scale.set(1, 1.25, 1);
    l.position.set(x, ly, z);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 8), capMat);
    cap.position.set(x, ly + 0.026, z);
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.03, 4), mats[i % mats.length]);
    tassel.position.set(x, ly - 0.035, z);
    for (const m of [l, cap, tassel]) {
      m.userData.noInk = true;
      g.add(m);
    }
  });
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 40), toon("#4b9a92"));
  water.rotation.x = -Math.PI / 2;
  water.scale.set(0.6, 0.42, 1);
  water.position.y = 0.004;
  water.userData.noInk = true;
  g.add(water);
  // paper lanterns floating on the river
  for (const [x, z, i] of [[-0.22, 0.3, 0], [-0.06, 0.34, 1], [0.12, 0.29, 3], [0.26, 0.33, 2]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.02, 0.028), mats[i]);
    f.position.set(x, 0.014, z);
    f.rotation.y = x * 3;
    f.userData.noInk = true;
    g.add(f);
  }
  g.userData.tick = (time) => mats.forEach((m, i) => (m.emissiveIntensity = 0.65 + 0.35 * Math.sin(time * 3.1 + i * 1.7) * Math.sin(time * 1.3 + i)));
  return g;
}

/** Ho Chi Minh City: Landmark 81, a bundle of glass "bamboo" tubes stepping up to a lit crown. */
function landmark81() {
  const k = new Kit();
  const tex = (a, b) => stripeTex(a, b, 42);
  const glassA = toon("#ffffff", { map: tex("#9db7cf", "#5d7891") });
  const glassB = toon("#ffffff", { map: tex("#8aa6c0", "#536d86") });
  const core = toon("#2c3a48");
  const podium = toon("#c4c9cf");
  const crown = toon("#e9f3ff", { emissive: "#bfe0ff", emissiveIntensity: 0.6 });
  k.add(podium, BOX(0.42, 0.06, 0.42), 0, 0.03, 0);
  const s = 0.072;
  const heights = [
    [0.6, 0.8, 0.68],
    [0.76, 0.93, 0.84],
    [0.54, 0.72, 0.64],
  ];
  k.add(core, BOX(3 * s - 0.01, 0.46, 3 * s - 0.01), 0, 0.29, 0, { ink: false });
  heights.forEach((row, r) =>
    row.forEach((h, c) => {
      const x = (c - 1) * s;
      const z = (r - 1) * s;
      const mat = (r + c) % 2 ? glassA : glassB;
      k.add(mat, BOX(s - 0.006, h - 0.06, s - 0.006), x, 0.06 + (h - 0.06) / 2, z, { inkT: 0.008 });
      k.add(podium, BOX(s - 0.016, 0.012, s - 0.016), x, h + 0.006, z, { ink: false });
    }),
  );
  // the crown: an open frame of fins over the tallest tube
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.add(podium, BOX(0.008, 0.07, 0.008), dx * 0.026, 0.965, dz * 0.026, { inkT: 0.005 });
  for (const y of [0.95, 0.995]) k.add(podium, BOX(0.06, 0.006, 0.06), 0, y, 0, { inkT: 0.005 });
  k.add(crown, BOX(0.044, 0.035, 0.044), 0, 0.965, 0, { ink: false });
  const g = k.build();
  g.userData.tick = (time) => (crown.emissiveIntensity = 0.45 + 0.35 * Math.sin(time * 2));
  return g;
}

/** Hanoi: the Turtle Tower on its islet in Hoan Kiem Lake, with the red The Huc Bridge behind. */
function turtleTower() {
  const k = new Kit();
  const wall = toon("#e2d1a3");
  const stain = toon("#b8ab83");
  const moss = toon("#7d8d5c");
  const win = toon("#3a3226");
  const roof = toon("#6f7b62");
  const grass = toon("#5f9e48");
  const leaf = toon("#3f8a45");
  const red = toon("#d8392b");
  const trunk = toon("#6b4a30");
  // islet
  mound(k, grass, 0.2, 0.05, 0, 0, 0.75);
  k.add(leaf, SPH(0.075, 12, 8), 0.16, 0.2, -0.08, { sy: 1.15 });
  k.add(leaf, SPH(0.05, 10, 8), 0.2, 0.15, -0.02);
  k.add(trunk, CYL(0.012, 0.016, 0.14, 6), 0.16, 0.08, -0.08);
  // three storeys, arched on every face
  const storeys = [
    [0.035, 0.2, 0.28, 0.2, 3, 0.05, 0.1],
    [0.235, 0.14, 0.2, 0.14, 3, 0.036, 0.07],
    [0.375, 0.1, 0.13, 0.1, 1, 0.04, 0.05],
  ];
  for (const [y, h, w, d, nf, aw, ah] of storeys) {
    k.add(wall, BOX(w, h, d), 0, y + h / 2, 0);
    k.add(stain, BOX(w + 0.003, h * 0.25, d + 0.003), 0, y + h * 0.125, 0, { ink: false });
    k.add(wall, BOX(w + 0.03, 0.016, d + 0.03), 0, y + h, 0);
    k.add(moss, BOX(w + 0.032, 0.005, d + 0.032), 0, y + h + 0.009, 0, { ink: false });
    for (const s of [1, -1]) {
      for (let i = 0; i < nf; i++) {
        const x = nf === 1 ? 0 : -w / 3 + (w / 3) * i;
        k.add(win, archGeo(aw, ah), x, y + h * 0.18, s * (d / 2 + 0.002), { ry: s > 0 ? 0 : Math.PI, ink: false });
      }
      k.add(win, archGeo(aw * 0.9, ah * 0.9), s * (w / 2 + 0.002), y + h * 0.18, 0, { ry: (s * Math.PI) / 2, ink: false });
    }
  }
  // a round window on the top storey
  k.add(win, new THREE.CircleGeometry(0.016, 16), 0, 0.455, 0.052, { ink: false });
  // the curved roof: a small hip with upturned corners and a finial
  k.add(roof, hipGeo(0.17, 0.14, 0.075), 0, 0.485, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(roof, new THREE.ConeGeometry(0.01, 0.05, 6), sx * 0.085, 0.5, sz * 0.07, { rz: -sx * 0.8, rx: sz * 0.5 });
  k.add(wall, SPH(0.016, 10, 8), 0, 0.57, 0);
  k.add(wall, CYL(0.003, 0.006, 0.05, 6), 0, 0.6, 0, { ink: false });
  // The Huc Bridge, red and arched, to a little gate on the far shore
  const br = new THREE.Shape();
  br.moveTo(-0.24, 0);
  br.quadraticCurveTo(0, 0.2, 0.24, 0);
  br.lineTo(0.24, 0.025);
  br.quadraticCurveTo(0, 0.23, -0.24, 0.025);
  br.closePath();
  k.add(red, slabXY(br, 0.05, 16), 0.32, 0.0, -0.33, { ry: 0.35 });
  for (const s of [-1, 1]) k.add(red, slabXY(br, 0.006, 16), 0.32 + s * 0.026 * Math.sin(0.35), 0.03, -0.33 + s * 0.026 * Math.cos(0.35), { ry: 0.35, sy: 1.05, ink: false });
  const gx = 0.32 + Math.cos(0.35) * 0.27, gz = -0.33 - Math.sin(0.35) * 0.27;
  for (const s of [-1, 1]) k.add(red, BOX(0.014, 0.13, 0.014), gx + s * 0.05 * Math.sin(0.35), 0.065, gz + s * 0.05 * Math.cos(0.35));
  k.add(roof, hipGeo(0.05, 0.15, 0.04), gx, 0.13, gz, { ry: 0.35 });
  const g = k.build();
  const lake = new THREE.Mesh(new THREE.CircleGeometry(1, 40), toon("#4fa392"));
  lake.rotation.x = -Math.PI / 2;
  lake.scale.set(0.7, 0.55, 1);
  lake.position.set(0.05, 0.003, -0.05);
  lake.userData.noInk = true;
  g.add(lake);
  return g;
}

/** Limestone karst: a bulging lathe pillar roughed up with seeded noise, green on top. */
function karstGeo(h, r, seed) {
  const prof = [[r, 0], [r * 1.06, h * 0.12], [r * 0.94, h * 0.3], [r, h * 0.5], [r * 0.9, h * 0.68], [r * 0.78, h * 0.82], [r * 0.5, h * 0.94], [r * 0.12, h]];
  const geo = lathe(prof, 9).toNonIndexed();
  const p = geo.attributes.position;
  const f = (x, y, z) => Math.sin(x * 23 + seed) * Math.sin(z * 19 + y * 11 + seed * 0.7) + 0.5 * Math.sin(y * 37 + x * 13 + seed * 1.3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.14 * f(Math.round(x * 500) / 500, Math.round(y * 500) / 500, Math.round(z * 500) / 500);
    p.setXYZ(i, x * k, y, z * k);
  }
  geo.computeVertexNormals();
  const col = new Float32Array(p.count * 3);
  const rock = new THREE.Color("#b3ad9c");
  const rockD = new THREE.Color("#968f7e");
  const green = new THREE.Color("#4f8f3f");
  const greenL = new THREE.Color("#69a64c");
  const n = geo.attributes.normal;
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const ny = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
    const v = f(p.getX(i) * 2, y, p.getZ(i) * 2);
    const c = y > h * 0.82 || ny > 0.6 ? (v > 0 ? green : greenL) : v > 0.95 ? green : v > 0.25 ? rockD : rock;
    for (let j = 0; j < 3; j++) col.set([c.r, c.g, c.b], (i + j) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Ha Long Bay: limestone karsts rising from emerald water, a junk boat under sail. */
function haLongBay() {
  const k = new Kit();
  const rock = toon("#ffffff", { vertexColors: true });
  const foam = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7, depthWrite: false });
  const karsts = [[-0.36, -0.12, 0.85, 0.15, 1], [-0.04, -0.32, 1.0, 0.17, 2], [0.3, -0.14, 0.72, 0.15, 3], [0.52, 0.16, 0.42, 0.11, 4], [-0.6, 0.18, 0.5, 0.12, 5], [0.14, 0.14, 0.3, 0.085, 6], [-0.22, 0.3, 0.2, 0.07, 7]];
  for (const [x, z, h, r, s] of karsts) k.add(rock, karstGeo(h, r, s), x, 0, z);
  const g = k.build();
  for (const [x, z, , r] of karsts) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.12, 0.008, 4, 24), foam);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, 0.006, z);
    ring.userData.noInk = true;
    g.add(ring);
  }
  const sea = new THREE.Mesh(new THREE.CircleGeometry(1, 48), toon("#2fa79a"));
  sea.rotation.x = -Math.PI / 2;
  sea.scale.set(0.9, 0.62, 1);
  sea.position.y = 0.003;
  sea.userData.noInk = true;
  g.add(sea);
  // the junk
  const b = new Kit();
  const hullMat = toon("#7a4a2a");
  const sail = toon("#d9692f", { side: THREE.DoubleSide });
  const batten = toon("#6a3418");
  const hull = new THREE.Shape();
  hull.moveTo(-0.13, 0.06);
  hull.quadraticCurveTo(-0.11, 0, -0.06, 0);
  hull.lineTo(0.08, 0);
  hull.quadraticCurveTo(0.13, 0.01, 0.15, 0.07);
  hull.lineTo(0.09, 0.045);
  hull.lineTo(-0.08, 0.045);
  hull.closePath();
  b.add(hullMat, slabXY(hull, 0.05, 8));
  b.add(toon("#c8a27a"), BOX(0.07, 0.03, 0.04), -0.07, 0.06, 0);
  for (const [x, h, w] of [[-0.05, 0.17, 0.09], [0.02, 0.21, 0.11], [0.085, 0.15, 0.08]]) {
    b.add(batten, CYL(0.003, 0.003, h + 0.03, 5), x, 0.045 + (h + 0.03) / 2, 0, { inkT: 0.004 });
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(-w * 0.15, h);
    s.quadraticCurveTo(w * 0.45, h * 1.08, w * 0.85, h * 0.92);
    s.lineTo(w, 0);
    s.closePath();
    b.add(sail, new THREE.ShapeGeometry(s, 6), x - w * 0.5, 0.075, 0.004, { inkT: 0.006 });
    for (let i = 1; i < 5; i++) b.add(batten, BOX(w * 1.02, 0.003, 0.006), x, 0.075 + (h * i) / 5, 0.006, { ink: false });
  }
  const boat = b.build();
  boat.position.set(0.05, 0, 0.36);
  boat.rotation.y = 0.35;
  g.add(boat);
  g.userData.tick = (time) => {
    boat.position.y = Math.sin(time * 1.8) * 0.006;
    boat.rotation.z = Math.sin(time * 1.4) * 0.04;
  };
  return g;
}

/* ── Thailand ─────────────────────────────────────────────────────────────── */

/** A Khmer prang: a ribbed, bulging tower with porcelain colour bands (vertex colours). */
function prangGeo(scale, palette, seg = 12) {
  const prof = [[0.15, 0], [0.15, 0.05], [0.125, 0.055], [0.125, 0.1], [0.108, 0.105], [0.108, 0.16]];
  const ribs = 14;
  for (let i = 0; i <= ribs; i++) {
    const t = i / ribs;
    const y = 0.16 + t * 0.5;
    // a corn-cob: nearly straight-sided, then rounding in to the spire
    const r = 0.098 * Math.pow(1 - Math.pow(t, 2.2), 0.8) + 0.01;
    prof.push([r + 0.01, y], [r, y + 0.018]);
  }
  prof.push([0.01, 0.69], [0.008, 0.75], [0.004, 0.8], [0, 0.84]);
  const geo = lathe(prof.map(([r, y]) => [r * scale, y * scale]), seg).toNonIndexed();
  geo.computeVertexNormals();
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  const cs = palette.map((c) => new THREE.Color(c));
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3 / scale;
    const c = y < 0.16 ? cs[0] : y > 0.68 ? cs[1] : cs[2 + (Math.floor((y - 0.16) / (0.5 / ribs)) % (cs.length - 2))];
    for (let j = 0; j < 3; j++) col.set([c.r, c.g, c.b], (i + j) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Bangkok: Wat Arun, the Temple of Dawn, its porcelain prang over four satellites on stepped terraces. */
function watArun() {
  const k = new Kit();
  const porcelain = toon("#ffffff", { vertexColors: true });
  const terrace = toon("#ebe3d2");
  const trim = toon("#bfb39a");
  const stair = toon("#d9cfba");
  const dark = toon("#4a3f33");
  const pal = ["#ece4d3", "#f2efe8", "#f6f2ea", "#efd6d4", "#f6f2ea", "#d3e2ee", "#f6f2ea", "#dbe8d0"];
  const tiers = [[0.82, 0.05], [0.6, 0.06], [0.42, 0.07]];
  let y = 0;
  for (const [w, h] of tiers) {
    k.add(terrace, BOX(w, h, w), 0, y + h / 2, 0);
    k.add(trim, BOX(w + 0.012, 0.012, w + 0.012), 0, y + h, 0, { inkT: 0.006 });
    y += h;
  }
  // steep stairs up the middle of each face
  for (let i = 0; i < 4; i++) {
    const ry = (i * Math.PI) / 2;
    const c = Math.cos(ry), s = Math.sin(ry);
    for (let j = 0; j < 9; j++) {
      const h = (j + 1) * 0.02;
      const r = 0.44 - j * 0.024;
      k.add(stair, BOX(0.075, h, 0.027), s * r, h / 2, c * r, { ry, ink: j === 0 });
    }
    for (const side of [-1, 1]) k.strut(trim, V3(s * 0.45 + c * side * 0.042, 0.02, c * 0.45 - s * side * 0.042), V3(s * 0.235 + c * side * 0.042, 0.2, c * 0.235 - s * side * 0.042), 0.008, 4, { inkT: 0.005 });
  }
  // the central prang and four satellites
  k.add(porcelain, prangGeo(1.08, pal), 0, y, 0, { sx: 0.88, sz: 0.88 });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.add(porcelain, prangGeo(0.42, pal, 10), sx * 0.33, 0.05, sz * 0.33);
  // niches with a dark doorway on each face of the central prang
  for (let i = 0; i < 4; i++) {
    const ry = (i * Math.PI) / 2;
    k.add(terrace, BOX(0.06, 0.08, 0.03), Math.sin(ry) * 0.105, y + 0.19, Math.cos(ry) * 0.105, { ry });
    k.add(dark, archGeo(0.032, 0.055), Math.sin(ry) * 0.121, y + 0.165, Math.cos(ry) * 0.121, { ry, ink: false });
  }
  // the trident at the tip
  const tip = y + 0.84 * 1.08;
  for (const s of [-1, 0, 1]) k.add(trim, CYL(0.0015, 0.003, 0.04, 5), s * 0.007, tip + 0.01, 0, { rz: -s * 0.25, ink: false });
  return k.build();
}

/** Phuket: the Big Buddha, seated in white marble on Nakkerd Hill. */
function bigBuddha() {
  const k = new Kit();
  const marble = toon("#f4f2ec");
  const shade = toon("#d8d6cf");
  const line = toon("#8b8a86");
  const hill = toon("#4f9a45");
  const tree = toon("#3b7f3a");
  const rnd = seeded(5);
  mound(k, hill, 0.62, 0.16, 0, 0, 0.8);
  for (let i = 0; i < 12; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 0.38 + rnd() * 0.18;
    if (Math.cos(a) > 0.5) continue;
    k.add(tree, SPH(0.04 + rnd() * 0.02, 8, 6), Math.sin(a) * r, 0.16 * Math.sqrt(Math.max(0, 1 - (r / 0.62) ** 2)) + 0.01, Math.cos(a) * r * 0.8, { inkT: 0.008 });
  }
  // octagonal base and a double row of lotus petals
  k.add(marble, CYL(0.25, 0.27, 0.05, 8), 0, 0.17, 0, { ry: Math.PI / 8 });
  k.add(shade, CYL(0.23, 0.23, 0.04, 8), 0, 0.215, 0, { ry: Math.PI / 8 });
  for (let row = 0; row < 2; row++) {
    const n = 16 - row * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + row * 0.2;
      k.add(row ? marble : shade, SPH(1, 8, 6), Math.sin(a) * (0.21 - row * 0.02), 0.255 + row * 0.02, Math.cos(a) * (0.17 - row * 0.02), { ry: a, rx: 0.6 - row * 0.25, order: "YXZ", sx: 0.035, sy: 0.05, sz: 0.016, inkT: 0.006 });
    }
  }
  const b = 0.27; // lap level
  // crossed legs and knees, the right foot sole-up on the left thigh
  k.add(marble, SPH(1, 18, 12), 0, b + 0.05, 0.02, { sx: 0.22, sy: 0.075, sz: 0.14 });
  for (const s of [-1, 1]) k.add(marble, SPH(0.065, 12, 10), s * 0.17, b + 0.04, 0.07, { sy: 0.8 });
  k.add(shade, SPH(1, 10, 8), -0.06, b + 0.085, 0.09, { sx: 0.06, sy: 0.018, sz: 0.035, ink: false });
  // torso, robe over the left shoulder
  const torso = lathe([[0.1, 0], [0.118, 0.06], [0.124, 0.13], [0.12, 0.2], [0.1, 0.25], [0.055, 0.28], [0.04, 0.3], [0, 0.305]], 20);
  k.add(marble, torso, 0, b + 0.08, 0.0, { sz: 0.72 });
  // arms: left hand in the lap, right hand reaching down over the knee (touching the earth)
  const sh = (s) => V3(s * 0.1, b + 0.33, 0.0);
  const el = (s) => V3(s * 0.135, b + 0.17, 0.045);
  for (const s of [-1, 1]) {
    k.strut(marble, sh(s), el(s), 0.046, 12, { r2: 0.036 });
    k.add(marble, SPH(0.046, 12, 8), sh(s).x, sh(s).y, sh(s).z, { ink: false });
    k.add(marble, SPH(0.036, 10, 8), el(s).x, el(s).y, el(s).z, { ink: false });
  }
  k.strut(marble, el(-1), V3(-0.02, b + 0.1, 0.1), 0.032, 10, { r2: 0.026 });
  k.add(marble, SPH(1, 10, 8), -0.0, b + 0.1, 0.11, { sx: 0.045, sy: 0.018, sz: 0.035 });
  k.strut(marble, el(1), V3(0.17, b + 0.06, 0.15), 0.032, 10, { r2: 0.026 });
  k.add(marble, SPH(1, 10, 8), 0.17, b + 0.04, 0.165, { sx: 0.025, sy: 0.04, sz: 0.022 });
  // head: elongated ears, curls, the ushnisha and a flame finial
  const hy = b + 0.47;
  k.add(marble, CYL(0.035, 0.04, 0.06, 12), 0, hy - 0.085, 0);
  k.add(marble, SPH(0.08, 18, 14), 0, hy, 0.005, { sy: 1.12 });
  for (const s of [-1, 1]) k.add(marble, SPH(1, 10, 8), s * 0.078, hy - 0.025, -0.005, { sx: 0.016, sy: 0.055, sz: 0.026 });
  for (let i = 0; i < 26; i++) {
    const t = i / 26;
    const phi = Math.acos(1 - t * 0.9);
    const th = i * 2.39996;
    const x = Math.sin(phi) * Math.cos(th);
    const z = Math.sin(phi) * Math.sin(th);
    const yy = Math.cos(phi);
    if (z > 0.55 && yy < 0.55) continue;
    k.add(shade, SPH(0.014, 6, 4), x * 0.078, hy + 0.02 + yy * 0.075, 0.005 + z * 0.078, { ink: false });
  }
  k.add(marble, SPH(0.038, 12, 8), 0, hy + 0.1, 0.0);
  k.add(marble, new THREE.ConeGeometry(0.018, 0.08, 10), 0, hy + 0.17, 0);
  // serene lowered eyes, nose, mouth
  for (const s of [-1, 1]) {
    k.add(line, new THREE.TorusGeometry(0.015, 0.0022, 4, 10, Math.PI), s * 0.03, hy + 0.008, 0.08, { rz: Math.PI, sy: 0.6, ink: false });
  }
  k.add(marble, SPH(0.012, 8, 6), 0, hy - 0.018, 0.09, { sy: 1.4, ink: false });
  k.add(line, BOX(0.022, 0.003, 0.003), 0, hy - 0.045, 0.083, { ink: false });
  return k.build();
}

/* ── further afield ───────────────────────────────────────────────────────── */

/** Siem Reap: Angkor Wat, five lotus-bud towers in a quincunx on its galleried terraces, moat and causeway. */
function angkorWat() {
  const k = new Kit();
  const sand = toon("#b39c76");
  const sandD = toon("#8d7a5b");
  const roof = toon("#7b6a50");
  const tower = toon("#ffffff", { vertexColors: true });
  const grass = toon("#6fa54a");
  const palm = toon("#3f8a45");
  const trunk = toon("#7a5a3a");
  const tiers = [[0.92, 0.66, 0.06], [0.66, 0.48, 0.1], [0.42, 0.32, 0.13]];
  let y = 0.02;
  k.add(grass, BOX(1.2, 0.02, 0.86), 0, 0.01, -0.06);
  for (const [w, d, h] of tiers) {
    k.add(sand, BOX(w, h, d), 0, y + h / 2, 0);
    // a gallery roof round each terrace
    for (const s of [-1, 1]) {
      k.add(roof, gableGeo(0.05, 0.03, w), 0, y + h, s * (d / 2 - 0.025), { ry: Math.PI / 2 });
      k.add(roof, gableGeo(0.05, 0.03, d - 0.05), s * (w / 2 - 0.025), y + h, 0);
    }
    k.add(sandD, BOX(w + 0.006, 0.01, d + 0.006), 0, y + h * 0.35, 0, { ink: false });
    // stairs and a porch on the front
    k.add(sandD, BOX(0.07, h, 0.05), 0, y + h / 2, d / 2 + 0.02, { rx: -0.35 });
    k.add(roof, gableGeo(0.09, 0.05, 0.06), 0, y + h, d / 2 - 0.005);
    y += h;
  }
  // lotus-bud towers: ribbed, banded sandstone
  const budGeo = (sc) => {
    const prof = [[0.055, 0], [0.055, 0.05], [0.062, 0.055], [0.062, 0.09]];
    for (let i = 0; i < 9; i++) {
      const t = i / 9;
      const r = 0.062 * (1 + 0.24 * Math.sin(t * Math.PI * 0.8)) * (1 - Math.pow(t, 2.2)) + 0.004;
      const yy = 0.09 + t * 0.42;
      prof.push([r + 0.007, yy], [r, yy + 0.025]);
    }
    prof.push([0.003, 0.53], [0, 0.56]);
    const geo = lathe(prof.map(([r, yy]) => [r * sc, yy * sc]), 8).toNonIndexed();
    geo.computeVertexNormals();
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    const a = new THREE.Color("#b9a27b");
    const b = new THREE.Color("#94805f");
    for (let i = 0; i < p.count; i += 3) {
      const yy = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3 / sc;
      const c = Math.floor(yy / 0.047) % 2 ? a : b;
      for (let j = 0; j < 3; j++) col.set([c.r, c.g, c.b], (i + j) * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return geo;
  };
  k.add(tower, budGeo(1.45), 0, y, 0);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.add(tower, budGeo(1.0), sx * 0.17, y - 0.02, sz * 0.12);
  // the causeway over the moat, and sugar palms
  k.add(sand, BOX(0.09, 0.02, 0.36), 0, 0.03, 0.5);
  for (const [x, z, h] of [[-0.45, 0.4, 0.3], [-0.52, 0.28, 0.24], [0.48, 0.38, 0.28]]) {
    k.add(trunk, CYL(0.008, 0.011, h, 6), x, h / 2, z, { inkT: 0.006 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      k.add(palm, SPH(1, 6, 4), x + Math.sin(a) * 0.04, h, z + Math.cos(a) * 0.04, { ry: a, sx: 0.015, sy: 0.012, sz: 0.06, ink: false });
    }
  }
  const g = k.build();
  for (const s of [-1, 1]) {
    const moat = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.22), toon("#4aa7c9"));
    moat.rotation.x = -Math.PI / 2;
    moat.position.set(s * 0.31, 0.022, 0.5);
    moat.userData.noInk = true;
    g.add(moat);
  }
  return g;
}

/** Batu Caves: the golden statue of Lord Murugan beside the rainbow stairs up to the cave. */
function batuCaves() {
  const k = new Kit();
  const rock = toon("#ffffff", { vertexColors: true });
  const gold = toon("#f0b93a", { emissive: "#7a4a00", emissiveIntensity: 0.25 });
  const goldD = toon("#c98d1f");
  const cave = toon("#1c1410");
  const plaza = toon("#b7b1a6");
  const white = toon("#f4f2ee");
  const rainbow = ["#e63946", "#f4822f", "#f7c531", "#58b947", "#2f9fd9", "#6a4fc9", "#e05aa8"].map((c) => toon(c));
  k.add(plaza, BOX(1.0, 0.03, 0.7), 0, 0.015, 0.05);
  // the limestone hill
  k.add(rock, karstGeo(0.92, 0.34, 9), 0.18, 0, -0.3, { sx: 1.5, sz: 0.62 });
  k.add(rock, karstGeo(0.62, 0.26, 4), -0.3, 0, -0.38, { sx: 1.3, sz: 0.6 });
  k.add(cave, SPH(1, 16, 10), 0.14, 0.63, -0.06, { sx: 0.17, sy: 0.075, sz: 0.06, ink: false });
  // 272 steps, painted in bands of colour
  const n = 15;
  for (let i = 0; i < n; i++) {
    const yy = 0.03 + i * 0.04;
    const z = 0.36 - i * 0.026;
    k.add(rainbow[i % rainbow.length], BOX(0.13, 0.04, 0.03), 0.14, yy + 0.02, z, { inkT: 0.006 });
  }
  for (const s of [-1, 1]) k.strut(white, V3(0.14 + s * 0.07, 0.08, 0.38), V3(0.14 + s * 0.07, 0.66, 0.0), 0.004, 4, { ink: false });
  // Lord Murugan, standing, spear (vel) in his right hand
  const x = -0.28, z = 0.16;
  k.add(goldD, CYL(0.1, 0.11, 0.05, 16), x, 0.055, z);
  const body = lathe([[0.075, 0], [0.072, 0.05], [0.062, 0.25], [0.052, 0.33], [0.045, 0.36], [0.058, 0.45], [0.066, 0.52], [0.05, 0.56], [0.022, 0.58], [0, 0.585]], 18);
  k.add(gold, body, x, 0.08, z, { sz: 0.72 });
  k.add(goldD, new THREE.TorusGeometry(0.05, 0.007, 6, 18), x, 0.42, z, { rx: Math.PI / 2, sy: 0.72, ink: false });
  k.add(gold, SPH(0.042, 14, 10), x, 0.705, z, { sy: 1.1 });
  k.add(gold, new THREE.ConeGeometry(0.04, 0.06, 10), x, 0.765, z);
  k.add(goldD, new THREE.ConeGeometry(0.026, 0.07, 10), x, 0.82, z);
  k.add(goldD, new THREE.TorusGeometry(0.04, 0.006, 6, 18), x, 0.745, z, { rx: Math.PI / 2, ink: false });
  // arms: left raised in blessing, right holding the vel
  k.strut(gold, V3(x - 0.06, 0.6, z), V3(x - 0.1, 0.48, z + 0.02), 0.018, 8);
  k.strut(gold, V3(x - 0.1, 0.48, z + 0.02), V3(x - 0.1, 0.58, z + 0.07), 0.016, 8);
  k.add(gold, SPH(0.02, 8, 6), x - 0.1, 0.6, z + 0.075, { sy: 1.4, ink: false });
  k.strut(gold, V3(x + 0.06, 0.6, z), V3(x + 0.105, 0.48, z + 0.02), 0.018, 8);
  k.strut(gold, V3(x + 0.105, 0.48, z + 0.02), V3(x + 0.12, 0.45, z + 0.08), 0.016, 8);
  k.add(gold, CYL(0.006, 0.006, 0.78, 6), x + 0.125, 0.46, z + 0.085, { inkT: 0.006 });
  k.add(gold, SPH(1, 10, 8), x + 0.125, 0.89, z + 0.085, { sx: 0.022, sy: 0.05, sz: 0.008 });
  return k.build();
}

/** George Town, Penang: Kek Lok Si's Pagoda of Ten Thousand Buddhas, Chinese below, a Burmese gold crown on top. */
function kekLokSi() {
  const k = new Kit();
  const wall = toon("#f3eee3");
  const eave = toon("#c97b3a");
  const eaveD = toon("#9a5527");
  const niche = toon("#5a3b22");
  const gold = toon("#f0bf45", { emissive: "#7a4d00", emissiveIntensity: 0.3 });
  const hill = toon("#4f9a45");
  mound(k, hill, 0.5, 0.06, 0, 0, 0.85);
  k.add(wall, CYL(0.22, 0.23, 0.05, 8), 0, 0.085, 0, { ry: Math.PI / 8 });
  let y = 0.11;
  for (let i = 0; i < 7; i++) {
    const r = 0.155 - i * 0.013;
    const h = 0.085 - i * 0.004;
    k.add(wall, CYL(r, r, h, 8), 0, y + h / 2, 0, { ry: Math.PI / 8 });
    for (let j = 0; j < 8; j++) {
      const a = (j / 8) * Math.PI * 2;
      k.add(niche, archGeo(0.03, 0.045), Math.sin(a) * r * 0.93, y + 0.012, Math.cos(a) * r * 0.93, { ry: a, ink: false });
    }
    y += h;
    k.add(eave, CYL(r + 0.005, r + 0.05, 0.028, 8), 0, y + 0.014, 0, { ry: Math.PI / 8 });
    k.add(eaveD, CYL(r + 0.051, r + 0.051, 0.006, 8), 0, y + 0.002, 0, { ry: Math.PI / 8, ink: false });
    for (let j = 0; j < 8; j++) {
      const a = (j / 8) * Math.PI * 2;
      k.add(eave, new THREE.ConeGeometry(0.008, 0.035, 5), Math.sin(a) * (r + 0.056), y + 0.012, Math.cos(a) * (r + 0.056), { ry: a, rx: 1.0, order: "YXZ", ink: false });
    }
    y += 0.028;
  }
  // the Burmese crown: bell, rings and spire in gold
  k.add(gold, lathe([[0.07, 0], [0.072, 0.02], [0.065, 0.05], [0.045, 0.08], [0.028, 0.1], [0.026, 0.12]], 16), 0, y, 0);
  for (let i = 0; i < 5; i++) k.add(gold, new THREE.TorusGeometry(0.024 - i * 0.004, 0.005, 5, 14), 0, y + 0.13 + i * 0.018, 0, { rx: Math.PI / 2, ink: false });
  k.add(gold, new THREE.ConeGeometry(0.014, 0.1, 10), 0, y + 0.25, 0);
  k.add(gold, SPH(0.008, 8, 6), 0, y + 0.31, 0, { ink: false });
  return k.build();
}

/** Chiang Rai: Wat Rong Khun, the White Temple, stacked white roofs with chofa horns and mirror sparkles. */
function whiteTemple() {
  const k = new Kit();
  const white = toon("#f7f9fb");
  const silver = toon("#a9c6e6");
  const glass = toon("#7fa9d4");
  const pond = toon("#6cc3e0");
  k.add(white, BOX(0.9, 0.04, 0.9), 0, 0.02, 0);
  k.add(pond, BOX(0.7, 0.005, 0.16), 0, 0.043, 0.33, { ink: false });
  k.add(white, BOX(0.09, 0.02, 0.24), 0, 0.055, 0.31);
  for (const s of [-1, 1]) k.add(silver, BOX(0.006, 0.02, 0.24), s * 0.045, 0.075, 0.31, { ink: false });
  // the hall, long axis towards the visitor
  k.add(white, BOX(0.3, 0.22, 0.4), 0, 0.15, -0.06);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.add(glass, archGeo(0.04, 0.1), s * 0.152, 0.08, -0.2 + i * 0.09, { ry: (s * Math.PI) / 2, ink: false });
  k.add(glass, archGeo(0.07, 0.13), 0, 0.06, 0.142, { ink: false });
  // three tiers of steep gables, each stepping out towards the front
  const sparkles = [];
  const roofs = [[0.42, 0.2, 0.5, 0.26, -0.06], [0.31, 0.18, 0.4, 0.39, -0.08], [0.2, 0.15, 0.28, 0.51, -0.1]];
  for (const [w, h, len, yy, z] of roofs) {
    k.add(white, gableGeo(w, h, len), 0, yy, z);
    // naga bargeboards along the gable edge, and a chofa horn at each end
    const sl = Math.atan2(h, w / 2);
    const edge = Math.hypot(h, w / 2);
    for (const zz of [z + len / 2 + 0.004, z - len / 2 - 0.004]) {
      for (const s of [-1, 1]) {
        k.add(silver, BOX(edge, 0.012, 0.012), (s * w) / 4, yy + h / 2, zz, { rz: -s * sl, inkT: 0.005 });
        // the naga fins: a row of little flames along the bargeboard
        for (let i = 1; i < 5; i++) {
          const f = i / 5;
          k.add(white, new THREE.ConeGeometry(0.006, 0.03, 4), s * (w / 2) * (1 - f), yy + h * f + 0.016, zz, { rz: -s * 0.5, ink: false });
        }
        for (let i = 0; i < 4; i++) sparkles.push(V3(s * (w / 2) * (1 - (i + 0.5) / 4), yy + h * ((i + 0.5) / 4) + 0.012, zz + (zz > z ? 0.014 : -0.014)));
      }
      // the pediment: a mirrored panel inside the gable
      const ped = new THREE.Shape();
      ped.moveTo(-w * 0.38, 0.012);
      ped.lineTo(w * 0.38, 0.012);
      ped.lineTo(0, h * 0.78);
      ped.closePath();
      k.add(silver, new THREE.ShapeGeometry(ped), 0, yy, zz + (zz > z ? 0.002 : -0.002), { ry: zz > z ? 0 : Math.PI, ink: false });
      const horn = new THREE.CatmullRomCurve3([V3(0, 0, 0), V3(0, 0.035, 0.008), V3(0, 0.055, 0.03)]);
      k.add(white, taperTube(horn, 8, 6, (t) => 0.008 * (1 - t) + 0.002), 0, yy + h - 0.004, zz, { ry: zz > z ? 0 : Math.PI, inkT: 0.005 });
    }
    for (let i = 0; i < 5; i++) k.add(white, new THREE.ConeGeometry(0.005, 0.03, 5), 0, yy + h + 0.012, z - len / 2 + (len * (i + 0.5)) / 5, { ink: false });
  }
  // a front porch roof and spires
  k.add(white, gableGeo(0.24, 0.1, 0.12), 0, 0.22, 0.18);
  for (const s of [-1, 1]) {
    k.add(white, new THREE.ConeGeometry(0.03, 0.22, 8), s * 0.26, 0.15, 0.12);
    k.add(white, CYL(0.035, 0.035, 0.04, 8), s * 0.26, 0.04, 0.12);
  }
  const g = k.build();
  const tw = twinkleLights(sparkles, ["#ffffff", "#dff0ff", "#cfe6ff"], 0.09, 3);
  g.add(tw.pts);
  g.userData.tick = tw.tick;
  return g;
}

/**
 * Venue text (the Media Library's venue field) → builder; `city` is the
 * fallback when a sighting has no famous venue, so every clip from Toronto
 * gets the CN Tower and the Falls. `wide` scales it down to fit.
 */
const CATALOG = [
  // HD models. The first `city` match wins, so these lead the coded ones.
  { id: "hd-cruise", re: /cruise\s*(port|terminal|cent(er|re))|\bport$|cruise\s*ship|solstice/i, city: /^(phu\s*my|laem\s*chabang)$/i, glb: "cruise-ship" },
  { id: "hd-post-office", re: /post\s*office/i, city: /^(ho\s*chi\s*minh(\s*city)?|hcmc|saigon|sài\s*gòn)$/i, glb: "post-office" },
  { id: "hd-ben-thanh", re: /b[eế]n\s*th[aà]nh/i, city: null, glb: "ben-thanh" },
  { id: "hd-palace", re: /independence\s*palace|reunification/i, city: null, glb: "independence-palace" },
  { id: "hd-notre-dame", re: /notre[\s-]*dame.*saigon|saigon.*notre[\s-]*dame/i, city: null, glb: "notre-dame" },
  { id: "hd-golden-bridge", re: /golden\s*bridge|c[aầ]u\s*v[aà]ng|b[aà]\s*n[aà]\s*hills/i, city: /^(da\s*nang|đà\s*nẵng)$/i, glb: "golden-bridge" },
  { id: "hd-hue", re: /hue\s*imperial|imperial\s*city/i, city: /^(hue|huế|chan\s*may)$/i, glb: "hue-gate" },
  { id: "hd-ha-long", re: /h[aạ]\s*long\s*bay|ti\s*top|sung\s*sot/i, city: /^h[aạ]\s*long(\s*city)?$/i, glb: "ha-long" },
  { id: "hd-junk", re: /victoria\s*harbour|star\s*ferry|junk/i, city: /^hong\s*kong$/i, glb: "junk" },
  { id: "hd-longtail", re: /long\s*-?tail/i, city: /^(ko(h)?\s*(samui|tao|pha[\s-]*ngan)|krabi|phuket)$/i, glb: "longtail" },
  { id: "hd-marina-bay-sands", re: /marina\s*bay\s*sands/i, city: /^singapore$/i, glb: "marina-bay-sands" },
  { id: "hd-wat-arun", re: /wat\s*arun|temple\s*of\s*(the\s*)?dawn/i, city: /^bangkok$/i, glb: "wat-arun" },
  { id: "toronto", re: null, city: /^toronto$/i, build: toronto },
  { id: "cn", re: /cn\s*tower/i, city: null, build: cnTower },
  { id: "niagara", re: /niagara/i, city: /^niagara(\s*falls)?$/i, build: niagaraFalls, wide: true },
  { id: "san-jose", re: /winchester/i, city: /^san\s*jos[eé]$/i, build: winchesterHouse, wide: true },
  { id: "golden-gate", re: /golden\s*gate/i, city: /^san\s*francisco$/i, build: goldenGate, wide: true },
  { id: "eiffel", re: /eiffel/i, city: /^paris$/i, build: eiffelTower },
  { id: "big-ben", re: /big\s*ben|elizabeth\s*tower|westminster/i, city: /^london$/i, build: bigBen },
  { id: "tokyo", re: /tokyo\s*tower/i, city: /^tokyo$/i, build: tokyoTower },
  { id: "opera", re: /opera\s*house/i, city: /^sydney$/i, build: operaHouse, wide: true },
  { id: "liberty", re: /statue\s*of\s*liberty|liberty\s*island/i, city: /^new\s*york(\s*city)?$/i, build: liberty },
  // Southeast Asia: the first `city` match wins, so each city's most iconic landmark comes first
  { id: "petronas", re: /petronas|klcc/i, city: /^(kuala\s*lumpur|kl)$/i, build: petronasTowers },
  { id: "merdeka-118", re: /merdeka\s*118|pnb\s*118/i, city: null, build: merdeka118 },
  { id: "batu-caves", re: /batu\s*caves?/i, city: /^(batu\s*caves|gombak)$/i, build: batuCaves, wide: true },
  { id: "sultan-abu-bakar", re: /sultan\s*abu\s*bakar|johor.*state\s*mosque/i, city: /^johor\s*bahru$/i, build: sultanAbuBakarMosque, wide: true },
  { id: "legoland-malaysia", re: /legoland/i, city: /^(iskandar\s*puteri|nusajaya)$/i, build: legolandGate, wide: true },
  { id: "kek-lok-si", re: /kek\s*lok\s*si/i, city: /^(george\s*town|penang|air\s*itam)$/i, build: kekLokSi },
  { id: "marina-bay-sands", re: /marina\s*bay\s*sands/i, city: /^singapore$/i, build: marinaBaySands, wide: true },
  { id: "merlion", re: /merlion/i, city: null, build: merlion },
  { id: "supertree-grove", re: /supertree|gardens\s*by\s*the\s*bay/i, city: null, build: supertreeGrove, wide: true },
  { id: "golden-bridge", re: /golden\s*bridge|c[aầ]u\s*v[aà]ng|b[aà]\s*n[aà]\s*hills/i, city: /^(da\s*nang|đà\s*nẵng)$/i, build: goldenBridge, wide: true },
  { id: "covered-bridge", re: /japanese\s*(covered\s*)?bridge|covered\s*bridge|ch[uù]a\s*c[aầ]u/i, city: /^(hoi\s*an|hội\s*an)$/i, build: coveredBridge, wide: true },
  { id: "landmark-81", re: /landmark\s*81/i, city: /^(ho\s*chi\s*minh(\s*city)?|hcmc|saigon|sài\s*gòn)$/i, build: landmark81 },
  { id: "turtle-tower", re: /turtle\s*tower|th[aá]p\s*r[uù]a|ho[aà]n\s*ki[eế]m/i, city: /^(hanoi|ha\s*noi|hà\s*nội)$/i, build: turtleTower, wide: true },
  { id: "ha-long-bay", re: /h[aạ]\s*long/i, city: /^h[aạ]\s*long(\s*city)?$/i, build: haLongBay, wide: true },
  { id: "wat-arun", re: /wat\s*arun|temple\s*of\s*(the\s*)?dawn/i, city: /^bangkok$/i, build: watArun, wide: true },
  { id: "big-buddha", re: /big\s*buddha/i, city: /^phuket$/i, build: bigBuddha },
  { id: "white-temple", re: /white\s*temple|wat\s*rong\s*khun/i, city: /^chiang\s*rai$/i, build: whiteTemple, wide: true },
  { id: "angkor-wat", re: /angkor/i, city: /^siem\s*reap$/i, build: angkorWat, wide: true },
];

export function landmarkFor(place, city = "") {
  if (place) {
    const hit = CATALOG.find((c) => c.re?.test(place));
    if (hit) return hit;
  }
  const c = (city || "").trim();
  return c ? (CATALOG.find((x) => x.city?.test(c)) ?? null) : null;
}

/* ── HD models and drawings ───────────────────────────────────────────────── */

const GLB_DIR = "/wanderwall/landmarks/";
/** HD models may be 1.7 wide, so they stand a little shorter than a coded tower. */
const HD_SIZE = 0.78;

/** Stands `obj` on y = 0, centred, 1 unit tall (or 1.7 wide, whichever comes first). */
function standUp(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const mid = box.getCenter(new THREE.Vector3());
  const k = 1 / Math.max(size.y, size.x / 1.7, 1e-6);
  const holder = new THREE.Group();
  obj.position.sub(new THREE.Vector3(mid.x, box.min.y, mid.z));
  holder.add(obj);
  holder.scale.setScalar(k);
  return holder;
}

/** A drawing with a clear background, standing like a paper cut-out. */
function cutOut(tex) {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const w = tex.image.width / tex.image.height;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, 1).translate(0, 0.5, 0),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, toneMapped: false }),
  );
}

/* ── the pop-up ───────────────────────────────────────────────────────────── */

/**
 * @param {THREE.Object3D} globe  the rotating globe group (landmarks ride on it)
 * @param {{reduced:boolean, loader:import("three/addons/loaders/GLTFLoader.js").GLTFLoader}} opts
 */
export function createLandmarks(globe, { reduced, loader }) {
  const cache = new Map();
  const added = new Map(); // "place|city" -> catalog-like entry for a place guests added
  let dead = false;
  let current = null; // { obj, t, out, size }
  const leaving = [];

  const m = new THREE.Matrix4();

  const addedKey = (place, city) => `${place}|${city}`;
  const entryFor = (place, city) => added.get(addedKey(place, city)) ?? landmarkFor(place, city);

  /** The standing group for `entry`: filled at once (coded) or when its file arrives. */
  function objectFor(entry) {
    let obj = cache.get(entry.id);
    if (obj) return obj;
    obj = new THREE.Group();
    const inner = new THREE.Group();
    obj.add(inner);
    cache.set(entry.id, obj);
    if (entry.build) {
      const built = entry.build();
      inner.add(built);
      inner.userData.tick = built.userData.tick;
      obj.userData.ready = true;
      return obj;
    }
    const arrived = (thing) => {
      if (dead) return;
      inner.add(thing);
      obj.userData.ready = true;
      if (current?.obj === obj) current.t = reduced ? 1 : 0; // pops up now, not half way
    };
    const failed = (e) => {
      console.warn("[wanderwall] landmark", entry.id, e);
      cache.delete(entry.id); // tried again the next time the place opens
    };
    const picture = () =>
      new THREE.TextureLoader().setCrossOrigin("anonymous").loadAsync(entry.picture).then((t) => arrived(cutOut(t)));
    const model = (url) => loader.loadAsync(url).then((g) => arrived(standUp(g.scene)));
    if (entry.glb) model(`${GLB_DIR}${entry.glb}.glb`).catch(failed);
    else if (entry.model) model(entry.model).catch(() => (entry.picture ? picture() : Promise.reject(new Error("no model")))).catch(failed);
    else picture().catch(failed);
    return obj;
  }

  /**
   * Shows the landmark for `place` (or, failing that, `city`) standing at world direction `dir` (unit)
   * on a sphere of radius `r`, `size` tall, facing the camera.
   */
  function show(place, city, dir, r, size, camera) {
    const entry = entryFor(place, city);
    const key = entry ? entry.id : null;
    if (current?.key === key) return false;
    hide();
    if (!entry) return false;
    const obj = objectFor(entry);
    // the same landmark may still be shrinking away from a moment ago: take it back
    const i = leaving.findIndex((l) => l.obj === obj);
    if (i >= 0) leaving.splice(i, 1);
    // basis: up = surface normal, x = the camera's right projected onto the ground
    // stand mostly upright on screen, leaning only a little with the curve
    const up = dir.clone().normalize();
    const stand = up.clone().lerp(new THREE.Vector3(0, 1, 0), 0.6).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    right.addScaledVector(stand, -right.dot(stand)).normalize();
    const fwd = new THREE.Vector3().crossVectors(right, stand);
    m.makeBasis(right, stand, fwd);
    const worldQ = new THREE.Quaternion().setFromRotationMatrix(m);
    globe.updateMatrixWorld();
    const inv = globe.quaternion.clone().invert();
    obj.quaternion.copy(inv).multiply(worldQ);
    obj.position.copy(up).multiplyScalar(r).applyQuaternion(inv);
    obj.userData.size = entry.build ? (entry.wide ? size * 0.62 : size) : size * HD_SIZE;
    obj.scale.setScalar(1e-3);
    globe.add(obj);
    current = { key, obj, t: reduced ? 1 : 0 };
    return true;
  }

  function hide() {
    if (!current) return;
    leaving.push({ obj: current.obj, t: 1 });
    current = null;
  }

  // a springy pop: overshoot, then settle (easeOutBack)
  const pop = (t) => {
    const c1 = 2.2;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  function update(dt, time) {
    if (current) {
      current.t = Math.min(1, current.t + dt / 0.75);
      const k = reduced ? 1 : Math.max(0.001, pop(current.t));
      const s = current.obj.userData.size * k;
      current.obj.scale.setScalar(s);
      // a gentle idle bob so it feels alive
      const inner = current.obj.children[0];
      inner.rotation.y = Math.sin(time * 0.6) * 0.05;
      inner.userData.tick?.(time);
    }
    for (let i = leaving.length - 1; i >= 0; i--) {
      const l = leaving[i];
      l.t -= dt / 0.3;
      if (l.t <= 0) {
        globe.remove(l.obj);
        leaving.splice(i, 1);
      } else l.obj.scale.setScalar(l.obj.userData.size * l.t * l.t);
    }
  }

  return {
    show,
    hide,
    update,
    /** Fetches what `place` will need, so it is there when the planet arrives. */
    preload(place, city) {
      const entry = entryFor(place, city);
      if (entry) objectFor(entry);
    },
    /** Places guests added that have a drawing or a model: [{ place, city, picture, model }]. */
    setAdded(list) {
      added.clear();
      for (const a of list) {
        if (!a.picture && !a.model) continue;
        // a drawing that has become a model is a new entry, not the cached drawing
        added.set(addedKey(a.place, a.city), { id: `added:${a.model ?? a.picture}`, picture: a.picture, model: a.model });
      }
    },
    /** Frees everything, on the planet or not. */
    destroy() {
      dead = true;
      for (const obj of cache.values()) globe.add(obj); // the scene's own clean-up finds them there
      cache.clear();
    },
    get active() { return !!current; },
  };
}

