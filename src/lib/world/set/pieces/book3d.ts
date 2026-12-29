/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The book launch as solid things on the real floor: a tower of words that land
 * on one another, a line of standing letters written by a gold fountain pen,
 * and the issue line in small gold letters. The book itself is in book.ts.
 */
import * as THREE from 'three';
import type { CoverFontId } from '../../../cover/templates';
import { easeInOut, easeOut, num, oneOf, overshoot, ramp, str, strs } from '../../arSet';
import { resolveSceneImageUrl } from '../../../sceneThemes';
import type { PieceBuilder } from '../build';
import { TYPE_FONTS, type SetKit } from '../kit';
import { shadow } from './basics';
import { gilt, GlyphRun } from './book';
import { PINK } from './bookArt';

/** Bright gold for faces: a mirror finish alone goes black where the room gives it nothing. */
function foil(kit: SetKit): THREE.MeshPhysicalMaterial {
  const m = kit.mat('gold');
  m.color.set('#ffc85a'); m.metalness = 0.55; m.emissive.set('#f0a030'); m.emissiveIntensity = 0.55;
  return m;
}

const parts = (s: string) => s.split('/').map((x) => x.trim()).filter((x) => x !== '');

/**
 * Words stacked like blocks, each as wide as the tower. They fall one by one,
 * the lowest first, and the pile gives under every landing.
 * params: text ("top / middle / bottom"), hot (the lines in pink, counted from
 * the top), width (m), depth, font, step (s between words), twist (deg),
 * crown (short word or number in solid gold, in crownFont, that lands last).
 */
const wordTower: PieceBuilder = async (kit, { params: p }) => {
  const crown = kit.say(str(p, 'crown')), words = parts(kit.say(str(p, 'text'))).slice(0, 6).map((s) => s.toUpperCase());
  const lines = crown === '' ? words : [crown, ...words], off = lines.length - words.length;
  if (lines.length === 0) throw new Error('wordTower without words');
  const width = num(p, 'width', 0.56, 0.1, 3), depth = num(p, 'depth', 0.15, 0.01, 1), step = num(p, 'step', 0.42, 0.05, 3);
  const twist = THREE.MathUtils.degToRad(num(p, 'twist', 5, 0, 30)), font = oneOf(p, 'font', TYPE_FONTS, 'anton') as CoverFontId;
  const hot = Array.isArray(p.hot) ? p.hot : [words.length - 1], crownFont = oneOf(p, 'crownFont', TYPE_FONTS, 'abril') as CoverFontId;
  const gold = gilt(kit), white = kit.lamp('#ffffff'), pink = kit.lamp(PINK);
  const shine = foil(kit);
  const object = new THREE.Group(), GAP = 0.006;
  const rows = await Promise.all(lines.map(async (text, i) => {
    const face = i < off ? shine : hot.includes(i - off) ? pink : white, bevel = 0.007;
    const l = await kit.letters(text, i < off ? crownFont : font, face, gold, { height: 2, maxWidth: width - bevel * 2, depth, bevel, tracking: 0.03 });
    const run = new GlyphRun(kit, l.glyphs.map((g) => ({ geo: g.geometry, home: g.position.clone(), mats: [face, gold] })));
    // Round letters hang under the line and over the capitals: measure what is really there.
    const box = new THREE.Box3().setFromObject(run.group), lift = -box.min.y;
    run.group.position.y = lift;
    const block = new THREE.Group(); block.add(run.group); object.add(block);
    return { block, h: box.max.y - box.min.y };
  }));
  const low = [...rows].reverse(); // the lowest first
  let y = 0;
  const at = low.map((r) => { const v = y; y += r.h + GAP; return v; });
  const dark = shadow(kit, width * 1.45, depth * 3.4, 0.7);
  object.add(dark);
  const FALL = 0.42;
  return {
    object, height: y,
    tick(t, clock) {
      let sink = 0; // how much the words below have given
      const give = low.map((_, i) => { // squash of word i, from its own landing and every later one
        let s = 0;
        for (let k = i; k < low.length; k++) {
          const since = t - k * step - FALL;
          if (since > 0 && since < 1.2) s += Math.exp(-since * 8) * Math.cos(since * 22) * (k === i ? 0.13 : 0.06 / (k - i));
        }
        return s;
      });
      dark.scale.setScalar(Math.max(0.001, ramp(t, FALL) ** 2));
      low.forEach((r, i) => {
        const u = (t - i * step) / FALL, side = i % 2 === 0 ? 1 : -1, drop = u >= 1 ? 0 : 1 - Math.max(0, u) ** 2;
        r.block.visible = u >= 0;
        r.block.position.y = at[i] - sink + drop * (2.7 - at[i]);
        r.block.scale.y = 1 - give[i];
        r.block.rotation.set(0, side * twist * (i === 0 ? 0.4 : 1) + drop * side * 1.1 + Math.sin(clock * 0.6 + i) * 0.012, drop * side * 0.22);
        sink += r.h * give[i];
      });
    },
  };
};

/**
 * Letters that stand on the floor, written by a fountain pen: it runs along the
 * line, each letter comes up behind the nib, sets the full stop, and lies down under the
 * last line like an underline (standing up it hid the words behind it).
 * params: lines[] (back to front), height (of a capital, m), maxWidth, row (m
 * between the lines), lean (deg back), hot (index of the pink line), font,
 * pen (.glb: nib at 0, barrel up, 1 m), penSize (m), speed (s a line).
 */
const penLine: PieceBuilder = async (kit, { params: p }) => {
  const lines = strs(p, 'lines', [], 3).map((s) => kit.say(s)).filter((s) => s !== '');
  if (lines.length === 0) throw new Error('penLine without lines');
  const height = num(p, 'height', 0.14, 0.02, 1), maxWidth = num(p, 'maxWidth', 1.05, 0.2, 4), row = num(p, 'row', 0.24, 0, 2);
  const lean = THREE.MathUtils.degToRad(num(p, 'lean', 18, 0, 60)), hot = num(p, 'hot', lines.length - 1, -1, 9), speed = num(p, 'speed', 1, 0.2, 6);
  const font = oneOf(p, 'font', TYPE_FONTS, 'playfair') as CoverFontId, size = num(p, 'penSize', 0.5, 0.05, 2);
  const gold = gilt(kit), white = kit.lamp('#ffffff'), pink = kit.lamp(PINK), object = new THREE.Group();
  // One size for all: the longest line decides it.
  const longest = lines.reduce((a, l) => (l.length > a.length ? l : a), '');
  const cap = Math.min(height, (await kit.letters(longest, font, white, gold, { height, maxWidth, bevel: 0 })).height);
  const slant = new THREE.Matrix4().makeShear(0, 0, 0.16, 0, 0, 0);
  const rows = await Promise.all(lines.map(async (text, i) => {
    const face = i === hot ? pink : white;
    const l = await kit.letters(text, font, face, gold, { height: cap, maxWidth: maxWidth * 1.05, depth: cap * 0.34, bevel: cap * 0.026, tracking: 0.03 });
    const run = new GlyphRun(kit, l.glyphs.map((g) => {
      if (!g.geometry.userData.leant) { g.geometry.applyMatrix4(slant); g.geometry.userData.leant = true; }
      return { geo: g.geometry, home: g.position.clone(), mats: [face, gold] };
    }));
    const foot = -new THREE.Box3().setFromObject(run.group).min.y;
    const line = new THREE.Group(); line.add(run.group);
    // Leaning back brings the front edge of the feet up: stand it on its back edge again.
    line.rotation.x = -lean; line.position.set(0, foot * Math.cos(lean) + cap * 0.17 * Math.sin(lean), (i - (lines.length - 1)) * row);
    const sh = shadow(kit, l.width * 1.12, cap * 2.1, 0.55); sh.position.z = line.position.z;
    object.add(line, sh);
    return { run, sh, x: l.glyphs.map((g) => g.position.x), half: l.width / 2, z: line.position.z };
  }));
  const url = resolveSceneImageUrl(p.pen);
  const pen = new THREE.Group(), hold = new THREE.Group();
  if (url) { const m = await kit.model(url, size); hold.add(m.group); }
  hold.rotation.y = THREE.MathUtils.degToRad(num(p, 'penSpin', 0, -360, 360));
  pen.add(hold); object.add(pen);
  pen.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.map) { m.color.set('#ffe6c4'); m.emissiveMap = m.map; m.emissive = new THREE.Color('#ffdfc0'); m.emissiveIntensity = 0.45; } });
  const HOP = 0.32, turn = speed + HOP, all = turn * rows.length, front = cap * 0.3;
  const last = rows[rows.length - 1], rest = new THREE.Vector3(last.half + cap * 0.42, 0, last.z + 0.02);
  const dot = new THREE.Mesh(kit.own(new THREE.SphereGeometry(cap * 0.16, 24, 16)), pink); // the full stop
  dot.position.copy(rest).setY(cap * 0.15); object.add(dot);
  const lie = new THREE.Vector3(last.half - size * 1.15, size * 0.045, last.z + cap * 1.25);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  return {
    object, height: cap,
    tick(t, clock) {
      rows.forEach((r, i) => {
        const own = t - 0.35 - i * turn, along = -r.half + 2 * r.half * ramp(own, speed);
        r.x.forEach((x, k) => {
          const since = own <= 0 ? -1 : along < x - 0.02 ? -1 : own - ((x + r.half) / (2 * r.half)) * speed, u = ramp(since, 0.5);
          r.run.pose[k].set(since < 0 ? 0 : -cap * 0.5 * (1 - easeOut(u)) + 0.02 * Math.sin(u * Math.PI), 0, since < 0 ? 0 : Math.max(0.001, overshoot(u, 2.2)), (1 - easeOut(u)) * 0.9);
        });
        r.sh.visible = own > 0; r.sh.scale.x = Math.max(0.001, ramp(own, speed)); r.sh.position.x = -r.half * (1 - ramp(own, speed));
      });
      // The pen: down from above, along each line, over to the next, onto the full stop, then down on the floor.
      const w = t - 0.35, i = Math.min(rows.length - 1, Math.max(0, Math.floor(w / turn))), r = rows[i], own = w - i * turn;
      const end = easeInOut(ramp(w - all + HOP, 0.55)), down = easeInOut(ramp(w - all + HOP - 0.65, 0.8));
      if (w < 0) { const e = easeOut(ramp(t, 0.35)); pen.position.set(-rows[0].half + (1 - e) * 0.5, (1 - e) * 1.6, rows[0].z + front); }
      else if (own <= speed) {
        const u = own / speed;
        pen.position.set(-r.half + 2 * r.half * u, cap * (0.35 + 0.35 * Math.sin(own * 38)), r.z + front);
      } else if (i < rows.length - 1) {
        const u = easeInOut(ramp(own - speed, HOP)), n = rows[i + 1];
        a.set(r.half, 0, r.z + front); b.set(-n.half, 0, n.z + front);
        pen.position.lerpVectors(a, b, u); pen.position.y = Math.sin(u * Math.PI) * 0.4 + cap * 0.35;
      } else {
        a.set(r.half, cap * 0.35, r.z + front); b.copy(rest).setY(cap * 0.3);
        pen.position.lerpVectors(a, b, end); pen.position.y += Math.sin(end * Math.PI) * 0.35;
        pen.position.lerp(lie, down); pen.position.y += Math.sin(down * Math.PI) * 0.12;
      }
      pen.visible = t >= 0;
      const writing = 1 - end;
      pen.rotation.set((0.28 * writing + 0.05) * (1 - down), 0.05 * down, (-0.62 * writing - 0.12 * end) * (1 - down) - (Math.PI / 2 - 0.02) * down + (own < speed && w > 0 ? Math.sin(own * 38 + 1) * 0.05 : 0));
      hold.rotation.y = THREE.MathUtils.degToRad(num(p, 'penSpin', 0, -360, 360)) + (end > 0 && end < 1 ? end * Math.PI * 2 : 0);
      dot.scale.setScalar(Math.max(0.001, overshoot(ramp(w - all + HOP - 0.45, 0.35), 2)));
    },
  };
};

/**
 * One line of small standing letters, words between * in gold.
 * params: text, height, maxWidth, font, step (s between letters).
 */
const issueLine: PieceBuilder = async (kit, { params: p }) => {
  const said = kit.say(str(p, 'text')).toUpperCase(), plain = said.replace(/\*/g, '');
  const h = num(p, 'height', 0.08, 0.01, 1), step = num(p, 'step', 0.03, 0, 1);
  const gold = gilt(kit), white = kit.lamp('#ffffff'), shine = foil(kit);
  shine.color.set('#ffdc94'); shine.emissive.set('#ffbe55'); shine.emissiveIntensity = 0.8; // small letters in front of a pink light
  const l = await kit.letters(plain, oneOf(p, 'font', TYPE_FONTS, 'anton') as CoverFontId, white, gold, { height: h, maxWidth: num(p, 'maxWidth', 1.5, 0.1, 5), depth: h * 0.45, bevel: h * 0.05, tracking: 0.09 });
  // Which printed letters stand between the stars.
  const hot: boolean[] = []; let on = false;
  for (const ch of said) { if (ch === '*') on = !on; else if (ch !== ' ') hot.push(on); }
  const run = new GlyphRun(kit, l.glyphs.map((g, i) => ({ geo: g.geometry, home: g.position.clone(), mats: [hot[i] ? shine : white, gold] })));
  return {
    object: run.group, height: l.height,
    tick(t, clock) {
      for (let i = 0; i < run.count; i++) {
        const own = t - Math.abs(i - run.count / 2) * step * 2, u = ramp(own, 0.5);
        run.pose[i].set(0.003 * Math.sin(clock * 1.6 - i * 0.4), 0, own < 0 ? 0 : Math.max(0.001, overshoot(u, 1.8)), (1 - easeOut(u)) * 2.4);
      }
    },
  };
};

export const book3dPieces: Record<string, PieceBuilder> = { wordTower, penLine, issueLine };
