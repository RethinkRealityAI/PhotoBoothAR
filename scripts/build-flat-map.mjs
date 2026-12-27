/**
 * Builds public/wanderwall/flat.bin: the coastlines and borders the Wanderwall
 * trip map draws (src/wanderwall/flatMap.ts reads it).
 *
 * Source: Natural Earth 1:10m countries (public domain), as packed by the npm
 * package `world-atlas` (not a dependency of this repo):
 *   mkdir /tmp/atlas && cd /tmp/atlas && npm pack world-atlas@2.0.2 && tar xzf *.tgz
 *   node scripts/build-flat-map.mjs /tmp/atlas/package/countries-10m.json
 *
 * Format, little endian: "BWFM", u16 countries; per country 2 ASCII letters
 * (ISO alpha-2, "--" unknown), u16 rings; per ring u16 points, then lng and lat
 * per point in 1/180 of a degree, each as the step from the point before it,
 * zigzagged into a base-128 varint (most steps are one byte).
 */
import { readFileSync, writeFileSync } from 'node:fs';

const TOLERANCE = 0.03; // degrees a coast may move
const MIN_AREA = 0.006; // square degrees: smaller islets are left out
const UNIT = 180;

const topo = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { scale, translate } = topo.transform;
const arcs = topo.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
});

/** Douglas-Peucker; run per arc, so neighbours keep sharing one border. */
function simplify(p) {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  // a closed arc has no chord to measure from: start with its farthest point
  const stack = [[0, p.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop();
    const [ax, ay] = p[a];
    const dx = p[b][0] - ax;
    const dy = p[b][1] - ay;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let most = TOLERANCE;
    for (let i = a + 1; i < b; i++) {
      const ex = p[i][0] - ax;
      const ey = p[i][1] - ay;
      const d = len < 1e-9 ? Math.hypot(ex, ey) : Math.abs(ex * dy - ey * dx) / len;
      if (d > most) { most = d; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
const light = arcs.map(simplify);
const area = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0) / 2);
const ringOf = (refs) => refs.flatMap((i, n) => {
  const arc = i >= 0 ? light[i] : [...light[~i]].reverse();
  return n === 0 ? arc : arc.slice(1);
});

const names = new Intl.DisplayNames('en', { type: 'region' });
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/\bst\b\.?/g, 'saint').replace(/[^a-z]/g, '');
const codeOf = new Map();
for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
  const cc = String.fromCharCode(a, b);
  let n = null;
  // retired codes carry today's names too (VD is "Vietnam")
  if (Intl.getCanonicalLocales(`und-${cc}`)[0] !== `und-${cc}`) continue;
  try { n = names.of(cc); } catch { /* not a region */ }
  if (n && n !== cc && !codeOf.has(plain(n))) codeOf.set(plain(n), cc);
}
// Natural Earth shortens these
const EXTRA = { 'United States of America': 'US', 'Dem. Rep. Congo': 'CD', Congo: 'CG', "Côte d'Ivoire": 'CI', 'Dominican Rep.': 'DO', 'Central African Rep.': 'CF', 'Eq. Guinea': 'GQ', eSwatini: 'SZ', 'W. Sahara': 'EH', 'S. Sudan': 'SS', 'Solomon Is.': 'SB', Czechia: 'CZ', Macedonia: 'MK', 'Bosnia and Herz.': 'BA', Myanmar: 'MM', Turkey: 'TR', Palestine: 'PS', 'Hong Kong': 'HK', Macao: 'MO', 'Cook Is.': 'CK', 'Marshall Is.': 'MH', 'Fr. Polynesia': 'PF', 'Cayman Is.': 'KY', 'Turks and Caicos Is.': 'TC', 'British Virgin Is.': 'VG', 'U.S. Virgin Is.': 'VI', 'Faeroe Is.': 'FO', 'Falkland Is.': 'FK', 'N. Mariana Is.': 'MP', 'Antigua and Barb.': 'AG', 'St. Vin. and Gren.': 'VC', 'Sao Tome and Principe': 'ST' };

function varint(out, n) {
  let z = n >= 0 ? n * 2 : -n * 2 - 1;
  while (z > 127) { out.push((z & 127) | 128); z >>= 7; }
  out.push(z);
}

const parts = [];
let rings = 0;
let points = 0;
const unknown = [];
const out = [];
for (const g of topo.objects.countries.geometries) {
  const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
  const name = g.properties?.name ?? '';
  const cc = EXTRA[name] ?? codeOf.get(plain(name)) ?? null;
  if (cc === null) unknown.push(name);
  const kept = polys.map((poly) => ringOf(poly[0])).filter((r) => r.length >= 4 && area(r) >= MIN_AREA);
  if (kept.length > 0) out.push({ cc: cc ?? '--', kept });
}
const head = Buffer.alloc(6);
head.write('BWFM', 0, 'ascii');
head.writeUInt16LE(out.length, 4);
parts.push(head);
for (const c of out) {
  const h = Buffer.alloc(4);
  h.write(c.cc, 0, 'ascii');
  h.writeUInt16LE(c.kept.length, 2);
  parts.push(h);
  for (const r of c.kept) {
    const open = r.slice(0, -1); // the reader closes the ring
    const bytes = [open.length & 255, open.length >> 8];
    let px = 0;
    let py = 0;
    for (const [lng, lat] of open) {
      const x = Math.round(lng * UNIT);
      const y = Math.round(lat * UNIT);
      varint(bytes, x - px);
      varint(bytes, y - py);
      px = x;
      py = y;
    }
    parts.push(Buffer.from(bytes));
    rings += 1;
    points += open.length;
  }
}
const file = Buffer.concat(parts);
writeFileSync(new URL('../public/wanderwall/flat.bin', import.meta.url), file);
console.log(`${out.length} countries, ${rings} rings, ${points} points, ${file.length} bytes; no code for: ${unknown.join(', ') || 'none'}`);
