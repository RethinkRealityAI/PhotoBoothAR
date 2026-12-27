/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The plain pieces every AR set is built from: 3D lettering, a lit stage,
 * lettering on the floor, a 3D model, a picture cut out and stood up.
 */
import * as THREE from 'three';
import { easeInOut, easeOut, flag, hex, num, oneOf, overshoot, ramp, str, strs } from '../../arSet';
import { resolveSceneImageUrl } from '../../../sceneThemes';
import { buildStandeeWalls, gridFromImageData } from '../../standeeMesh';
import type { BuiltPiece, PieceBuilder } from '../build';
import { CLIP_VERT, CLIP_VERT_PARS, FINISHES, GLOW_BLEND, TYPE_FONTS, type SetKit } from '../kit';

const ARRIVALS = ['none', 'drop', 'pop', 'flip'] as const;

/**
 * 3D words. params: text (or lines[]), font, height, maxWidth, depth, face +
 * color (front), side + sideColor (edges), shine (lit from inside, 0-1),
 * arrive (letters one by one: drop | pop | flip), step (s between letters), gap.
 */
export const letters: PieceBuilder = async (kit, { params: p }) => {
  const lines = strs(p, 'lines', [str(p, 'text')], 5).map((s) => kit.say(s)).filter((s) => s !== '');
  const font = oneOf(p, 'font', TYPE_FONTS, 'playfair');
  const face = kit.mat(oneOf(p, 'face', FINISHES, 'lacquer'), str(p, 'color', '#ffffff'));
  const side = kit.mat(oneOf(p, 'side', FINISHES, 'gold'), str(p, 'sideColor', '#ffffff'));
  const shine = num(p, 'shine', 0, 0, 1);
  if (shine > 0) { face.emissive = new THREE.Color(kit.color(str(p, 'color', '#ffffff'))); face.emissiveIntensity = shine; }
  const height = num(p, 'height', 0.25, 0.02, 2), gap = num(p, 'gap', 0.35, 0, 2);
  const arrive = oneOf(p, 'arrive', ARRIVALS, 'none'), step = num(p, 'step', 0.07, 0, 1);
  const object = new THREE.Group(), all: THREE.Mesh[] = [];
  let y = 0;
  for (const text of [...lines].reverse()) {
    const l = await kit.letters(text, font, face, side, { height, maxWidth: num(p, 'maxWidth', 2.4, 0.1, 6), depth: num(p, 'depth', height * 0.2, 0.002, 1), tracking: num(p, 'tracking', 0.02, -0.2, 1) });
    l.group.position.y = y;
    object.add(l.group);
    all.unshift(...l.glyphs);
    y += l.height * (1 + gap);
  }
  return {
    object, height: y,
    tick: arrive === 'none' ? undefined : (t) => {
      all.forEach((g, i) => {
        const own = t - i * step, u = ramp(own, arrive === 'drop' ? 0.7 : 0.45);
        g.visible = own >= 0;
        if (arrive === 'drop') { g.position.y = 1.4 * (1 - overshoot(u, 0.9)); g.rotation.z = (1 - easeOut(u)) * (i % 2 ? 0.5 : -0.5); }
        else if (arrive === 'pop') g.scale.setScalar(Math.max(0.001, overshoot(u, 2.4)));
        else g.rotation.y = (1 - easeOut(u)) * Math.PI;
      });
    },
  };
};

/**
 * A low round stage: gloss top, metal lip, rings of light that chase.
 * params: r, h, color, light, rings (0-3), steps (1-2).
 */
export const platform: PieceBuilder = (kit, { params: p }) => {
  const r = num(p, 'r', 1.1, 0.2, 3), h = num(p, 'h', 0.05, 0.01, 0.5), light = str(p, 'light', 'accent');
  const steps = Math.round(num(p, 'steps', 1, 1, 2)), rings = Math.round(num(p, 'rings', 2, 0, 3));
  const object = new THREE.Group();
  const body = kit.mat('lacquer', str(p, 'color', '#0c090c')), lip = kit.mat('gold');
  const lit = new THREE.Color(kit.color(light));
  const strips: THREE.MeshBasicMaterial[] = [];
  for (let s = 0; s < steps; s++) {
    const R = r - s * 0.22, y = s * h;
    const disc = new THREE.Mesh(kit.own(new THREE.CylinderGeometry(R, R + 0.012, h, 96)), body);
    disc.position.y = y + h / 2;
    const edge = new THREE.Mesh(kit.own(new THREE.TorusGeometry(R, 0.007, 8, 128)), lip);
    edge.rotation.x = Math.PI / 2; edge.position.y = y + h;
    const m = kit.lamp('#ffffff'); m.color.copy(lit); strips.push(m);
    const strip = new THREE.Mesh(kit.own(new THREE.TorusGeometry(R + 0.014, 0.009, 8, 128)), m);
    strip.rotation.x = Math.PI / 2; strip.position.y = y + h * 0.35;
    object.add(disc, edge, strip);
  }
  const top = steps * h + 0.002, R = r - (steps - 1) * 0.22;
  const face = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, clipping: true,
    uniforms: { uT: { value: 0 }, uC: { value: lit }, uRings: { value: rings }, uOn: { value: 1 } },
    vertexShader: `varying vec2 vP; ${CLIP_VERT_PARS}\nvoid main(){ vP = uv * 2. - 1.; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; ${CLIP_VERT}\n}`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform float uT, uRings, uOn; uniform vec3 uC; varying vec2 vP;
      void main(){
        #include <clipping_planes_fragment>
        float r = length(vP), g = 0.;
        for (float i = 0.; i < 3.; i++) { if (i >= uRings) break;
          float R = .9 - i * .24, d = abs(r - R), on = .55 + .45 * sin(uT * 2.2 - i * 1.4);
          g += (exp(-d * 260.) * 1.1 + exp(-d * 34.) * .34) * on; }
        g += (1. - smoothstep(.0, .95, r)) * .10;
        vec3 c = min((uC + exp(-abs(r - .9) * 300.) * .4) * g * uOn, vec3(1.));
        c *= 1. - smoothstep(.97, 1., r);
        gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
      }`,
  }));
  const sheen = new THREE.Mesh(kit.own(new THREE.PlaneGeometry(R * 2, R * 2)), face);
  sheen.rotation.x = -Math.PI / 2; sheen.position.y = top; sheen.renderOrder = 3;
  // The light it throws on the real floor.
  const spill = kit.glow(light, r * 3.1, r * 3.1, 0.5);
  spill.rotation.x = -Math.PI / 2; spill.position.y = 0.004; spill.renderOrder = 0;
  object.add(sheen, spill);
  return {
    object, height: steps * h,
    tick(t, clock) {
      const on = easeInOut(ramp(t - 0.5, 0.8));
      face.uniforms.uT.value = clock; face.uniforms.uOn.value = on;
      spill.material.uniforms.uPower.value = 0.5 * on * (0.88 + 0.12 * Math.sin(clock * 2.2));
      for (const m of strips) m.color.copy(lit).multiplyScalar(0.25 + 0.75 * on);
    },
  };
};

const FLOOR_FACES = { playfair: "italic 700 100px 'Playfair Display'", abril: "400 100px 'Abril Fatface'", anton: "400 100px 'Anton'", cinzel: "700 100px 'Cinzel'", limelight: "400 100px 'Limelight'", fredoka: "700 100px 'Fredoka'" } as const;

/**
 * Words of light on the floor, written on from left to right.
 * params: lines[], font, width (m), color, plate (a dark mat under them, 0-1), underline.
 */
export const floorText: PieceBuilder = async (kit, { params: p }) => {
  const lines = strs(p, 'lines', [str(p, 'text')], 4).map((s) => kit.say(s)).filter((s) => s !== '');
  const font = oneOf(p, 'font', TYPE_FONTS, 'playfair') as keyof typeof FLOOR_FACES;
  await kit.fonts([font]);
  const W = 1024, pad = 60, width = num(p, 'width', 1.4, 0.2, 5);
  const css = (px: number) => FLOOR_FACES[font].replace('100px', `${px}px`);
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = css(100);
  const px = Math.min(230, ...lines.map((l) => 100 * (W - pad * 2) / Math.max(1, probe.measureText(l).width)));
  const lead = px * 1.12, under = flag(p, 'underline');
  const H = Math.round(lead * lines.length + pad * 2 + (under ? px * 0.35 : 0));
  const tex = kit.paint(W, H, (g) => {
    g.font = css(px); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    lines.forEach((l, i) => g.fillText(l, W / 2, pad + lead * (i + 0.5)));
    if (under) {
      const y = pad + lead * lines.length + px * 0.12;
      g.beginPath(); g.moveTo(W * 0.2, y + 10); g.quadraticCurveTo(W * 0.5, y - 14, W * 0.82, y - 8); g.quadraticCurveTo(W * 0.5, y + 4, W * 0.2, y + 10); g.fill();
    }
  });
  const h = width * H / W;
  const mat = kit.own(new THREE.ShaderMaterial({
    ...GLOW_BLEND, side: THREE.DoubleSide,
    uniforms: { uMap: { value: tex }, uC: { value: new THREE.Color(kit.color(str(p, 'color', '#ffffff'))) }, uOn: { value: 1 }, uPlate: { value: num(p, 'plate', 0.55, 0, 1) }, uPulse: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uC; uniform float uOn, uPlate, uPulse; varying vec2 vUv;
      void main(){
        float wipe = uOn * 1.2 - .1, on = 1. - smoothstep(wipe - .06, wipe, vUv.x);
        float ink = texture2D(uMap, vUv).a, halo = 0.;
        for (float i = 0.; i < 8.; i++) { float a = i * .785; halo += textureLod(uMap, vUv + vec2(cos(a), sin(a) * ${(W / H).toFixed(3)}) * .013, 3.).a; }
        halo /= 8.;
        float tip = exp(-pow((vUv.x - wipe) * 26., 2.)) * step(.001, uOn) * step(uOn, .999);
        vec2 q = abs(vUv * 2. - 1.); float mat = (1. - smoothstep(.55, 1., q.x)) * (1. - smoothstep(.45, 1., q.y)) * uPlate * smoothstep(0., .5, uOn);
        vec3 c = mix(uC, vec3(1.), .55 * ink) * max(ink, halo * .75) * on * uPulse + mix(uC, vec3(1.), .5) * tip * .5 * mat;
        c = min(c, vec3(1.)); float l = max(c.r, max(c.g, c.b));
        gl_FragColor = vec4(c, l + mat * (1. - l));
      }`,
  }));
  const mesh = new THREE.Mesh(kit.own(new THREE.PlaneGeometry(width, h)), mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.008; mesh.renderOrder = 4;
  const object = new THREE.Group(); object.add(mesh);
  return { object, height: 0.01, tick(t, clock) { mat.uniforms.uOn.value = easeInOut(ramp(t, 1.4)); mat.uniforms.uPulse.value = 0.92 + 0.08 * Math.sin(clock * 1.8); } };
};

/** A 3D model of ours. params: src (.glb), height (m), shadow, glow (its own colours lit a little, 0-1). */
export const model: PieceBuilder = async (kit, { params: p }) => {
  const url = resolveSceneImageUrl(p.src);
  if (!url || !/\.glb$/i.test(url)) throw new Error('model without a src');
  const { group, w } = await kit.model(url, num(p, 'height', 0.6, 0.02, 4));
  const lift = num(p, 'glow', 0, 0, 1);
  if (lift > 0) group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m?.map && !m.emissiveMap) { m.emissiveMap = m.map; m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = lift; }
  });
  if (flag(p, 'shadow', true)) group.add(shadow(kit, w * 1.5, w * 1.1));
  return { object: group };
};

/** A soft dark patch where something meets the floor. */
export function shadow(kit: SetKit, w: number, d: number, strength = 0.5): THREE.Mesh {
  const tex = kit.paint(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 2, 64, 64, 63);
    r.addColorStop(0, `rgba(0,0,0,${strength})`); r.addColorStop(0.5, `rgba(0,0,0,${strength * 0.42})`); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const m = new THREE.Mesh(kit.own(new THREE.PlaneGeometry(w, d)), kit.own(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.003; m.renderOrder = 0;
  return m;
}

/**
 * A transparent picture stood up as a thick board cut to its own outline.
 * params: src (.webp/.png with clear edges), height (m), depth, edge (colour of the cut), shadow.
 */
export const cutout: PieceBuilder = async (kit, { params: p }): Promise<BuiltPiece> => {
  const url = resolveSceneImageUrl(p.src);
  if (!url) throw new Error('cutout without a src');
  const { texture, aspect, img } = await kit.image(url);
  const h = num(p, 'height', 1, 0.05, 4), w = h * aspect, depth = num(p, 'depth', 0.03, 0.002, 0.3);
  const object = new THREE.Group();
  const front = new THREE.Mesh(kit.own(new THREE.PlaneGeometry(w, h)), kit.own(new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.03, toneMapped: false })));
  front.position.set(0, h / 2, depth / 2 + 0.001); front.renderOrder = 5;
  const back = new THREE.Mesh(front.geometry, kit.own(new THREE.MeshStandardMaterial({ map: texture, color: '#2b2b30', alphaTest: 0.5, roughness: 0.7 })));
  back.position.set(0, h / 2, -depth / 2 - 0.001); back.rotation.y = Math.PI;
  object.add(front, back);
  // Outline from a small copy: a big picture would cost a long pause on a phone.
  const gw = Math.min(480, img.naturalWidth), gh = Math.max(8, Math.round(gw / aspect));
  const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, gw, gh);
  const wall = buildStandeeWalls(gridFromImageData(g.getImageData(0, 0, gw, gh).data, gw, gh, 3), { width: w, height: h, depth });
  const geo = kit.own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(wall.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(wall.normals, 3));
  object.add(new THREE.Mesh(geo, kit.own(new THREE.MeshStandardMaterial({ color: hex(p, 'edge', '#f4efe6'), roughness: 0.6, side: THREE.DoubleSide }))));
  if (flag(p, 'shadow', true)) object.add(shadow(kit, w * 1.25, 0.5));
  return { object, height: h };
};
