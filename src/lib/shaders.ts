/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * WebGL procedural shader EFFECTS for the Hope Gala booth.
 *
 * These are "cool" effects designed to additively layer over the camera frame
 * (screen-blend aesthetics) so they COMBINE beautifully with decorative frames
 * composited on top. WebGL1 / GLSL ES 1.00 for mobile-Safari compatibility.
 *
 * Plus a special `golden-disintegration` dissolve (driven by uFade 0→1) used
 * for the magical send-off animation.
 */

export interface ShaderParam {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

export interface ShaderDef {
  id: string;
  name: string;
  description: string;
  animated: boolean;
  /** special effects (e.g. the dissolve) are not offered as booth filters */
  special?: boolean;
  /** OPT-IN seasonal filter: offered in the studio and LooksPicker, but an
   *  event's empty shaderIds ("show everything") never includes it
   *  (catalog.ts `pick`). Same contract as BuiltinBorder.seasonal. */
  seasonal?: 'christmas';
  fragment: string;
  params: ShaderParam[];
}

const VERTEX = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 1.0 - (aPos.y * 0.5 + 0.5));
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/** Shared header: precision, uniforms, varying + common helpers. */
const HEADER = `
precision highp float;
uniform sampler2D uTexture;
uniform float uTime;
uniform vec2 uResolution;
uniform float uIntensity;
uniform float uWarmth;
uniform float uContrast;
uniform float uVignette;
uniform float uGrain;
uniform float uBloom;
uniform float uSparkle;
uniform float uFade;
varying vec2 vUv;

float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 screenBlend(vec3 a, vec3 b){ return 1.0 - (1.0 - a) * (1.0 - b); }
`;

/**
 * Real glitter and real lens bokeh, for every sparkle effect. No drawn stars:
 * a fleck is a tiny tumbling mirror that is dull most of the time and blazes
 * for an instant, and a light behind the focus is a disc with a brighter rim.
 * One hashed cell per layer, so a pixel costs a few hashes, not a 28-star loop.
 * `side` keeps the big lights off the face (0 in the middle, 1 at the edges).
 */
const GLITTER = `
vec4 fleckLayer(vec2 uv, float scale, float fall, float seed){
  vec2 q = vec2(uv.x + 0.012 * sin(uTime * 0.7 + uv.y * 6.0 + seed), uv.y - uTime * fall) * scale + seed * 7.3;
  vec2 id = floor(q);
  float h = hash21(id + seed), h2 = hash21(id + seed + 5.3);
  vec2 f = fract(q) - 0.5 - (vec2(h2, fract(h * 17.0)) - 0.5) * 0.62;
  float turn = abs(sin(uTime * (0.7 + 1.9 * h2) + h * 40.0));
  float rot = h * 20.0 + uTime * (h2 - 0.5) * 2.0;
  f = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * f;
  float size = 0.045 + 0.055 * h2;
  float plate = smoothstep(1.0, 0.55, max(abs(f.x) / size, abs(f.y) / (size * (0.25 + 0.75 * turn))));
  float blaze = pow(turn, 26.0);
  float halo = exp(-dot(f, f) / (size * size * 3.2)) * blaze;
  return vec4(plate * (0.16 + 0.55 * turn * turn), halo + plate * blaze, h, step(0.45, hash21(id + seed + 9.1)));
}
vec4 bokehLayer(vec2 uv, float scale, float seed){
  vec2 q = uv * scale + vec2(0.05 * sin(uTime * 0.21 + seed), -uTime * 0.035 + seed * 3.7);
  vec2 id = floor(q);
  float h = hash21(id + seed), h2 = hash21(id + seed + 3.1);
  float rad = 0.16 + 0.17 * h2;
  float d = length(fract(q) - 0.5 - (vec2(h2, fract(h * 13.0)) - 0.5) * (1.0 - 2.0 * rad) * 0.9);
  float disc = smoothstep(rad, rad * 0.93, d) * (0.62 + 0.38 * smoothstep(rad * 0.5, rad * 0.96, d));
  return vec4(disc * (0.55 + 0.45 * sin(uTime * (0.5 + h) + h2 * 20.0)), h, h2, step(0.52, hash21(id + seed + 6.4)));
}
float sideWeight(vec2 uv){ return smoothstep(0.16, 0.52, length((uv - vec2(0.5, 0.52)) * vec2(1.0, 0.86))); }
`;

const compose = (effect: string) => `${HEADER}\n${effect}`;

export const SHADERS: ShaderDef[] = [
  {
    id: 'none',
    name: 'Au Naturel',
    description: 'No effect — pure camera.',
    animated: false,
    fragment: compose(`void main(){ gl_FragColor = texture2D(uTexture, vUv); }`),
    params: [],
  },

  {
    id: 'champagne-sparkle',
    name: 'Champagne Sparkle',
    description: 'Gold glitter falling and catching the light, with soft golden lights out of focus behind.',
    animated: true,
    fragment: compose(`${GLITTER}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec2 uv = vUv * vec2(uResolution.x / uResolution.y, 1.0);
  vec3 col = base.rgb;
  float side = sideWeight(vUv);
  for (int k = 0; k < 2; k++) {
    vec4 b = bokehLayer(uv, 5.2 + 3.1 * float(k), 1.0 + float(k) * 4.0);
    vec3 tint = mix(vec3(1.0, 0.66, 0.26), vec3(1.0, 0.86, 0.60), b.y);
    col = screenBlend(col, tint * b.x * b.w * side * uSparkle * 0.55);
  }
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec4 g = fleckLayer(uv, 15.0 + 9.0 * fk, 0.060 - 0.014 * fk, 2.0 + fk * 3.0);
    vec3 gold = mix(vec3(0.86, 0.54, 0.16), vec3(1.0, 0.86, 0.52), g.z);
    float w = g.w * (0.35 + 0.65 * side) * uSparkle;
    col = mix(col, gold, clamp(g.x * w * 1.25, 0.0, 1.0));
    col = screenBlend(col, clamp(vec3(1.0, 0.94, 0.78) * g.y * w * 1.3, 0.0, 1.0));
  }
  col = mix(col, col * vec3(1.05, 1.01, 0.88), uWarmth * 0.4);
  gl_FragColor = vec4(col, base.a);
}`),
    params: [
      { key: 'uSparkle', label: 'Sparkle', min: 0, max: 1.2, step: 0.01, default: 0.75 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.5 },
    ],
  },

  {
    // A mirror ball over the dance floor: its spots slide across the ROOM, so
    // they light what they fall on instead of lying over the picture.
    id: 'disco-ball',
    name: 'Disco Ball',
    description: 'Mirror-ball lights sweeping over you and the room, in warm white and party colours.',
    animated: true,
    fragment: compose(`
vec3 spots(vec2 p, float spin, float scale, float seed){
  // Rows of mirrors on a ball, thrown flat: rows bow, and the outer ones run faster.
  vec2 q = p - vec2(0.28, -0.35);
  float r = length(q), a = atan(q.x, q.y);
  vec2 g = vec2(a * scale * 0.95 + spin * uTime, r * scale * 1.15 + seed);
  g.x += 0.5 * mod(floor(g.y), 2.0);
  vec2 id = floor(g);
  float h = hash21(id + seed);
  vec2 f = abs(fract(g) - 0.5) / vec2(0.24, 0.30);
  // A square of mirror gone soft in flight.
  float s = smoothstep(1.0, 0.35, pow(pow(f.x, 3.0) + pow(f.y, 3.0), 0.333));
  vec3 tint = h < 0.55 ? vec3(1.0, 0.95, 0.84) : h < 0.70 ? vec3(1.0, 0.42, 0.72) : h < 0.85 ? vec3(0.42, 0.72, 1.0) : vec3(0.80, 0.56, 1.0);
  return tint * s * (0.35 + 0.65 * fract(h * 7.0)) * step(0.22, fract(h * 23.0));
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec2 uv = vUv * vec2(uResolution.x / uResolution.y, 1.0);
  vec3 col = base.rgb;
  // The lights go down first, or the spots have nothing to do.
  col = mix(col, col * vec3(0.66, 0.60, 0.80), uContrast * 0.75);
  vec3 light = spots(uv, 0.30, 7.6, 1.0) + spots(uv, -0.18, 4.6, 6.0) * 0.5;
  // Light multiplies the surface under it, with a little haze in the air.
  col += base.rgb * light * 1.15 * uIntensity + light * 0.07 * uIntensity;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Lights', min: 0, max: 1.4, step: 0.05, default: 0.95 },
      { key: 'uContrast', label: 'Dim the room', min: 0, max: 1, step: 0.05, default: 0.6 },
    ],
  },

  {
    // The portrait photographer's trick: string lights far behind the lens's focus.
    id: 'gold-bokeh',
    name: 'Gold Bokeh',
    description: 'Big soft lights glowing out of focus around you, like a portrait taken at night.',
    animated: true,
    fragment: compose(`${GLITTER}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec2 uv = vUv * vec2(uResolution.x / uResolution.y, 1.0);
  vec3 col = base.rgb;
  float side = sideWeight(vUv);
  col *= 1.0 - 0.34 * side * uContrast;
  col = mix(col, col * vec3(1.07, 1.0, 0.88), uWarmth * 0.5);
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    vec4 b = bokehLayer(uv, 3.1 + 1.7 * fk, 2.0 + fk * 4.3);
    vec3 tint = b.y < 0.6 ? vec3(1.0, 0.72, 0.34) : b.y < 0.85 ? vec3(1.0, 0.88, 0.68) : vec3(1.0, 0.45, 0.36);
    col = screenBlend(col, tint * b.x * b.w * side * uIntensity * (0.95 - 0.12 * fk));
  }
  gl_FragColor = vec4(col, base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Lights', min: 0, max: 1.3, step: 0.05, default: 0.9 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uContrast', label: 'Dim the edges', min: 0, max: 1, step: 0.05, default: 0.6 },
    ],
  },

  {
    id: 'golden-hour-bloom',
    name: 'Golden Hour Bloom',
    description: 'Warm champagne glow that screen-blends across the highlights.',
    animated: false,
    fragment: compose(`
vec3 sampleBlur(sampler2D tex, vec2 uv, float radius){
  vec3 acc = texture2D(tex, uv).rgb * 0.25;
  vec2 px = radius / uResolution;
  acc += texture2D(tex, uv + vec2( px.x, 0.0)).rgb * 0.125;
  acc += texture2D(tex, uv + vec2(-px.x, 0.0)).rgb * 0.125;
  acc += texture2D(tex, uv + vec2(0.0,  px.y)).rgb * 0.125;
  acc += texture2D(tex, uv + vec2(0.0, -px.y)).rgb * 0.125;
  acc += texture2D(tex, uv + vec2( px.x,  px.y)).rgb * 0.0625;
  acc += texture2D(tex, uv + vec2(-px.x,  px.y)).rgb * 0.0625;
  acc += texture2D(tex, uv + vec2( px.x, -px.y)).rgb * 0.0625;
  acc += texture2D(tex, uv + vec2(-px.x, -px.y)).rgb * 0.0625;
  vec2 px2 = px * 2.5;
  acc += texture2D(tex, uv + vec2( px2.x, 0.0)).rgb * 0.03125;
  acc += texture2D(tex, uv + vec2(-px2.x, 0.0)).rgb * 0.03125;
  acc += texture2D(tex, uv + vec2(0.0,  px2.y)).rgb * 0.03125;
  acc += texture2D(tex, uv + vec2(0.0, -px2.y)).rgb * 0.03125;
  return acc;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 scene = base.rgb;
  scene = clamp((scene - 0.5) * uContrast + 0.5, 0.0, 1.0);
  vec3 glow = sampleBlur(uTexture, vUv, 6.0) * 0.5;
  glow += sampleBlur(uTexture, vUv, 14.0) * 0.3;
  glow += sampleBlur(uTexture, vUv, 28.0) * 0.2;
  glow = max(glow - vec3(0.4), vec3(0.0)) * 2.5;
  vec3 goldTint = vec3(1.0, 0.88, 0.55);
  glow = glow * mix(vec3(1.0), goldTint, uWarmth);
  vec3 result = screenBlend(scene, glow * uBloom);
  float dist = length(vUv - 0.5) * 1.414;
  result *= 1.0 - smoothstep(0.5, 1.2, dist * uVignette * 1.5);
  result += vec3(0.04, 0.02, 0.0) * uWarmth * (1.0 - luma(result));
  gl_FragColor = vec4(clamp(result, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uBloom', label: 'Bloom', min: 0, max: 1, step: 0.01, default: 0.6 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1.5, step: 0.05, default: 0.6 },
      { key: 'uVignette', label: 'Vignette', min: 0, max: 1, step: 0.05, default: 0.4 },
      { key: 'uContrast', label: 'Contrast', min: 0.5, max: 2, step: 0.05, default: 1.1 },
    ],
  },

  {
    id: 'prismatic-holo',
    name: 'Prismatic Holo',
    description: 'Iridescent holographic shimmer with radial chromatic split.',
    animated: true,
    fragment: compose(`
vec3 hueShift(vec3 col, float h){
  float c = cos(h), s = sin(h);
  mat3 rot = mat3(
    0.299 + 0.701*c + 0.168*s, 0.587 - 0.587*c + 0.330*s, 0.114 - 0.114*c - 0.497*s,
    0.299 - 0.299*c - 0.328*s, 0.587 + 0.413*c + 0.035*s, 0.114 - 0.114*c + 0.292*s,
    0.299 - 0.300*c + 1.250*s, 0.587 - 0.588*c - 1.050*s, 0.114 + 0.886*c - 0.203*s
  );
  return clamp(rot * col, 0.0, 1.0);
}
void main(){
  vec2 centered = vUv - 0.5;
  float dist = length(centered);
  vec2 dir = normalize(centered + 0.0001);
  float strength = uIntensity * 0.025 * dist;
  vec2 uvR = vUv - dir * strength * 1.2;
  vec2 uvB = vUv + dir * strength * 0.8;
  float r = texture2D(uTexture, clamp(uvR, 0.001, 0.999)).r;
  float g = texture2D(uTexture, vUv).g;
  float b = texture2D(uTexture, clamp(uvB, 0.001, 0.999)).b;
  vec3 aberrated = vec3(r, g, b);
  float holoHue = 0.83 + dist * 2.2 + uTime * 0.25;
  vec3 iridescent = hueShift(vec3(0.82, 0.72, 0.38), holoHue);
  float rim = smoothstep(0.0, 0.5, dist);
  float shimmer = 0.5 + 0.5 * sin(dist * 18.0 - uTime * 2.0);
  vec3 result = screenBlend(aberrated, iridescent * rim * shimmer * uIntensity * 0.55);
  result = mix(result, result * vec3(1.03, 1.0, 0.90), uWarmth * 0.3);
  gl_FragColor = vec4(result, 1.0);
}`),
    params: [
      { key: 'uIntensity', label: 'Intensity', min: 0, max: 1, step: 0.01, default: 0.5 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.4 },
    ],
  },

  {
    id: 'aureate-god-rays',
    name: 'Aureate God Rays',
    description: 'Warm golden light shafts radiating through the scene.',
    animated: true,
    fragment: compose(`
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec2 lightPos = vec2(0.50 + sin(uTime * 0.12) * 0.04, 0.88 + cos(uTime * 0.09) * 0.02);
  vec2 delta = (vUv - lightPos);
  const int NUM_SAMPLES = 20;
  float density = 0.85;
  float weight = 0.015;
  float decay = 0.965;
  vec2 marchStep = delta * (density / float(NUM_SAMPLES));
  vec2 sUV = vUv;
  float illum = 1.0;
  vec3 rays = vec3(0.0);
  for (int i = 0; i < NUM_SAMPLES; i++) {
    sUV -= marchStep;
    vec3 s = texture2D(uTexture, clamp(sUV, 0.001, 0.999)).rgb;
    s = max(s - vec3(0.45), vec3(0.0)) * 2.2;
    rays += s * illum * weight;
    illum *= decay;
  }
  rays *= 0.9;
  vec3 goldRay = vec3(0.95, 0.80, 0.40);
  rays = rays * mix(vec3(1.0), goldRay, uWarmth);
  vec3 result = screenBlend(base.rgb, rays * uIntensity * uBloom * 1.5);
  gl_FragColor = vec4(result, base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Intensity', min: 0, max: 1, step: 0.01, default: 0.6 },
      { key: 'uBloom', label: 'Rays', min: 0, max: 1, step: 0.05, default: 0.5 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.7 },
    ],
  },

  {
    id: 'velvet-film',
    name: 'Velvet Film',
    description: 'Cinematic film grain, warm grade and an oval vignette.',
    animated: true,
    fragment: compose(`
float filmGrain(vec2 uv, float t){
  float n = hash21(uv * vec2(1920.0, 1080.0) + vec2(t * 137.0, t * 59.0));
  n += hash21(uv * vec2(640.0, 480.0) - vec2(t * 83.0, t * 107.0));
  return (n - 1.0) * 0.5;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 scene = base.rgb;
  scene = (scene - 0.5) * uContrast + 0.5;
  float lum = luma(scene);
  scene += vec3(0.05, 0.02, 0.0) * (1.0 - lum) * uWarmth;
  scene += vec3(0.02, 0.01, -0.01) * lum * uWarmth * 0.5;
  vec3 grey = vec3(luma(scene));
  scene = mix(grey, scene * vec3(1.06, 1.02, 0.93), 1.0 + uWarmth * 0.15);
  float grain = filmGrain(vUv, uTime);
  float lumMask = smoothstep(0.0, 0.3, lum) * (1.0 - smoothstep(0.7, 1.0, lum));
  scene += grain * uGrain * lumMask * 0.12;
  vec2 vigUV = (vUv - 0.5) * vec2(1.0, 1.3);
  float vig = 1.0 - smoothstep(0.45, 0.90, length(vigUV) * uVignette * 1.8);
  scene *= vig;
  scene += vec3(0.04, 0.02, 0.0) * (1.0 - vig) * uWarmth;
  gl_FragColor = vec4(clamp(scene, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uGrain', label: 'Grain', min: 0, max: 1, step: 0.01, default: 0.35 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uContrast', label: 'Contrast', min: 0.5, max: 2, step: 0.05, default: 1.15 },
      { key: 'uVignette', label: 'Vignette', min: 0, max: 1, step: 0.05, default: 0.55 },
    ],
  },

  {
    id: 'crystalline-kaleidoscope',
    name: 'Crystalline Kaleidoscope',
    description: 'Living jewel symmetry mirrored over the live image.',
    animated: true,
    fragment: compose(`
vec2 kaleido(vec2 uv, float segments){
  vec2 c = uv - 0.5;
  float r = length(c);
  float a = atan(c.y, c.x);
  float segAngle = 3.14159265 / segments;
  a = mod(a, segAngle * 2.0);
  if (a > segAngle) a = segAngle * 2.0 - a;
  return vec2(cos(a), sin(a)) * r + 0.5;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  float angle = uTime * 0.05;
  float cosA = cos(angle), sinA = sin(angle);
  vec2 centered = vUv - 0.5;
  centered = vec2(cosA * centered.x - sinA * centered.y, sinA * centered.x + cosA * centered.y);
  vec2 rotUV = centered + 0.5;
  vec2 kUV = clamp(kaleido(rotUV, 8.0), 0.001, 0.999);
  vec4 kSample = texture2D(uTexture, kUV);
  vec3 result = mix(base.rgb, kSample.rgb, uIntensity * 0.65);
  result = screenBlend(result, kSample.rgb * uIntensity * 0.25);
  gl_FragColor = vec4(result, base.a);
}`),
    params: [{ key: 'uIntensity', label: 'Mirror', min: 0, max: 1, step: 0.01, default: 0.5 }],
  },

  {
    id: 'celestial-lens-flare',
    name: 'Celestial Lens Flare',
    description: 'Cinematic anamorphic lens flare with gold ghosts and starburst.',
    animated: true,
    fragment: compose(`
vec3 flareGhost(vec2 uv, vec2 src, float offset, float size, vec3 col){
  vec2 axis = vec2(0.5) - src;
  vec2 gPos = src + axis * offset;
  float d = length(uv - gPos);
  float ghost = smoothstep(size, 0.0, d);
  float ring = smoothstep(size * 0.3, size * 0.25, d) * smoothstep(size, size * 0.7, d) * 0.6;
  return (ghost + ring) * col;
}
vec3 anamorphicStreak(vec2 uv, vec2 src, float thickness, float len, vec3 col){
  float dy = abs(uv.y - src.y);
  float dx = abs(uv.x - src.x);
  float streak = smoothstep(thickness, 0.0, dy) * smoothstep(len, len * 0.3, dx);
  streak *= exp(-dx * 8.0);
  return streak * col;
}
float haloRing(vec2 uv, vec2 src, float radius, float width){
  float d = length(uv - src);
  return smoothstep(width, 0.0, abs(d - radius));
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec2 uv = vUv;
  vec2 src = vec2(0.78 + sin(uTime * 0.07) * 0.04, 0.82 + cos(uTime * 0.11) * 0.03);
  vec3 srcColor = texture2D(uTexture, clamp(src, 0.001, 0.999)).rgb;
  float gate = smoothstep(0.3, 0.7, luma(srcColor)) * uIntensity;
  vec3 goldA = vec3(0.831, 0.686, 0.216);
  vec3 goldB = vec3(0.950, 0.820, 0.500);
  vec3 ivory = vec3(1.000, 0.980, 0.940);
  vec3 flare = vec3(0.0);
  flare += flareGhost(uv, src, 0.35, 0.030, goldA * 0.9);
  flare += flareGhost(uv, src, 0.55, 0.018, goldB * 0.7);
  flare += flareGhost(uv, src, 0.75, 0.040, ivory * 0.5);
  flare += flareGhost(uv, src, 1.00, 0.022, goldA * 0.8);
  flare += flareGhost(uv, src, 1.30, 0.012, goldB * 0.6);
  float halo = haloRing(uv, src, 0.18, 0.010);
  float haloR = haloRing(uv, src, 0.182, 0.008);
  float haloB = haloRing(uv, src, 0.178, 0.008);
  flare += vec3(haloR, halo, haloB) * goldB * 0.5;
  flare += anamorphicStreak(uv, src, 0.002, 0.8, goldA * 1.2);
  float angle = atan(uv.y - src.y, uv.x - src.x);
  float starburst = pow(abs(sin(angle * 2.0 + uTime * 0.5)), 12.0);
  float sLen = smoothstep(0.25, 0.0, length(uv - src));
  flare += starburst * sLen * goldA * 0.7;
  flare = mix(flare, flare * vec3(1.1, 0.95, 0.7), uWarmth * 0.4);
  gl_FragColor = vec4(base.rgb + flare * gate, base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Intensity', min: 0, max: 1, step: 0.01, default: 0.55 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.6 },
    ],
  },

  {
    id: 'aurora-lumina',
    name: 'Aurora Lumina',
    description: 'Soft gold-and-ivory aurora curtains drifting over the frame.',
    animated: true,
    fragment: compose(`
float auroraWave(vec2 uv, float speed, float freq, float phase){
  float n1 = sin(uv.x * freq + uTime * speed + phase);
  float n2 = sin(uv.x * freq * 1.7 + uTime * speed * 0.7 + phase * 1.3);
  float n3 = sin(uv.x * freq * 0.4 + uTime * speed * 1.3 + phase * 0.7);
  return (n1 + n2 * 0.5 + n3 * 0.3) / 1.8;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec2 uv = vUv;
  float heightMask = smoothstep(0.0, 0.55, uv.y) * (1.0 - smoothstep(0.75, 1.0, uv.y));
  heightMask *= (1.0 - smoothstep(0.35, 0.0, uv.y));
  vec3 aurora = vec3(0.0);
  float w1 = auroraWave(uv, 0.4, 4.0, 0.0);
  float band1 = smoothstep(0.0, 0.12, w1 * 0.5 + uv.y - 0.65) * (1.0 - smoothstep(0.12, 0.28, w1 * 0.5 + uv.y - 0.65));
  aurora += max(band1, 0.0) * vec3(0.9, 0.75, 0.3) * 1.2;
  float w2 = auroraWave(uv, 0.28, 5.5, 2.09);
  float band2 = smoothstep(0.0, 0.10, w2 * 0.4 + uv.y - 0.70) * (1.0 - smoothstep(0.10, 0.22, w2 * 0.4 + uv.y - 0.70));
  aurora += max(band2, 0.0) * vec3(0.99, 0.95, 0.87) * 0.8;
  float w3 = auroraWave(uv, 0.55, 3.0, 4.19);
  float band3 = smoothstep(0.0, 0.15, w3 * 0.6 + uv.y - 0.60) * (1.0 - smoothstep(0.15, 0.30, w3 * 0.6 + uv.y - 0.60));
  aurora += max(band3, 0.0) * vec3(1.0, 0.70, 0.25) * 0.6;
  aurora *= heightMask;
  aurora *= 0.7 + 0.3 * sin(uTime * 1.2 + uv.x * 3.0);
  float str = uIntensity * (0.5 + uBloom * 0.5);
  vec3 result = screenBlend(base.rgb, aurora * str);
  result = mix(result, result * vec3(1.04, 1.01, 0.91), uWarmth * 0.25);
  gl_FragColor = vec4(result, base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Intensity', min: 0, max: 1, step: 0.01, default: 0.5 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.7 },
      { key: 'uBloom', label: 'Glow', min: 0, max: 1, step: 0.05, default: 0.4 },
    ],
  },

  {
    id: 'neon-pulse',
    name: 'Neon Pulse',
    description: 'Magenta/cyan laser scanlines + chromatic bloom pulsing to the beat.',
    animated: true,
    fragment: compose(`
void main(){
  vec2 uv = vUv;
  float ca = 0.004 * uIntensity;
  vec3 col = vec3(
    texture2D(uTexture, uv + vec2(ca, 0.0)).r,
    texture2D(uTexture, uv).g,
    texture2D(uTexture, uv - vec2(ca, 0.0)).b);
  float beat = 0.6 + 0.4 * sin(uTime * 3.0);
  float lines = smoothstep(0.92, 1.0, sin((uv.y + uTime * 0.15) * 130.0));
  vec3 neon = mix(vec3(1.0, 0.18, 0.61), vec3(0.10, 0.89, 1.0), uv.y);
  vec3 glow = neon * lines * beat * uIntensity;
  gl_FragColor = vec4(screenBlend(col, glow), 1.0);
}`),
    params: [{ key: 'uIntensity', label: 'Intensity', min: 0, max: 1.5, step: 0.05, default: 0.8 }],
  },

  {
    id: 'holo-bloom',
    name: 'Holo Bloom',
    description: 'Iridescent oil-slick sheen cycles over highlights with time.',
    animated: true,
    fragment: compose(`
void main(){
  vec4 base = texture2D(uTexture, vUv);
  float lum = luma(base.rgb);
  float hue = vUv.x * 0.6 + vUv.y * 0.4 + uTime * 0.18;
  vec3 irid = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + hue));
  float mask = smoothstep(0.45, 0.85, lum);
  vec3 sheen = irid * mask * uBloom;
  gl_FragColor = vec4(screenBlend(base.rgb, sheen), base.a);
}`),
    params: [{ key: 'uBloom', label: 'Bloom', min: 0, max: 1.5, step: 0.05, default: 0.7 }],
  },

  {
    id: 'laser-sparkle',
    name: 'Laser Sparkle',
    description: 'Foil glitter in pink, blue and violet, with club lights glowing out of focus.',
    animated: true,
    fragment: compose(`${GLITTER}
vec3 party(float h){
  return h < 0.34 ? vec3(1.0, 0.18, 0.61) : h < 0.67 ? vec3(0.10, 0.82, 1.0) : vec3(0.72, 0.36, 1.0);
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec2 uv = vUv * vec2(uResolution.x / uResolution.y, 1.0);
  vec3 col = base.rgb;
  float side = sideWeight(vUv);
  for (int k = 0; k < 2; k++) {
    vec4 b = bokehLayer(uv, 4.6 + 3.3 * float(k), 3.0 + float(k) * 5.0);
    col = screenBlend(col, party(b.y) * b.x * b.w * side * uSparkle * 0.55);
  }
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec4 g = fleckLayer(uv, 15.0 + 9.0 * fk, 0.062 - 0.014 * fk, 5.0 + fk * 3.0);
    vec3 foil = party(fract(g.z * 7.0));
    float w = g.w * (0.35 + 0.65 * side) * uSparkle * 0.85;
    col = mix(col, foil, clamp(g.x * w * 1.25, 0.0, 1.0));
    col = screenBlend(col, clamp(mix(foil, vec3(1.0), 0.72) * g.y * w * 1.3, 0.0, 1.0));
  }
  gl_FragColor = vec4(col, base.a);
}`),
    params: [{ key: 'uSparkle', label: 'Sparkle', min: 0, max: 1.5, step: 0.05, default: 0.9 }],
  },

  {
    id: 'pink-noir-glow',
    name: 'Pink Noir Glow',
    description: 'Hot-pink bloom on the highlights, a soft neon-pink edge glow and twinkling pink and gold glitter.',
    animated: true,
    fragment: compose(`
vec3 blur9(vec2 uv, float radius){
  vec2 px = radius / uResolution;
  vec3 acc = texture2D(uTexture, uv).rgb * 0.2;
  acc += texture2D(uTexture, uv + vec2( px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0,  px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + px).rgb * 0.1;
  acc += texture2D(uTexture, uv - px).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(px.x, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, px.y)).rgb * 0.1;
  return acc;
}
${GLITTER}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 pink = vec3(1.0, 0.18, 0.60);
  vec3 blush = vec3(1.0, 0.62, 0.82);
  vec3 gold = vec3(0.95, 0.77, 0.43);
  // Highlights bloom pink; the screen blend keeps skin natural in the mids.
  vec3 glow = blur9(vUv, 8.0) * 0.55 + blur9(vUv, 22.0) * 0.45;
  glow = max(glow - vec3(0.45), vec3(0.0)) * 2.2;
  glow = vec3(luma(glow)) * mix(blush, pink, 0.55);
  vec3 col = screenBlend(base.rgb, glow * uBloom);
  // A gentle rose grade in the shadows.
  col += pink * 0.06 * uWarmth * (1.0 - luma(col));
  // Neon edge: a soft pink halo hugging the frame, breathing slowly.
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.0, 0.11, min(e.x, e.y * (uResolution.y / uResolution.x)));
  float breathe = 0.75 + 0.25 * sin(uTime * 1.6);
  col = screenBlend(col, pink * edge * edge * uIntensity * breathe * 0.85);
  // Pink and gold glitter.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 uv = vUv * aspect;
  vec3 spark = vec3(0.0);
  float side = sideWeight(vUv);
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    vec4 g = fleckLayer(uv, 16.0 + 11.0 * fk, 0.045 - 0.012 * fk, 4.0 + fk * 3.0);
    vec3 foil = mix(pink, mix(gold, vec3(1.0), 0.35), step(0.5, g.z));
    spark += (foil * g.x + mix(foil, vec3(1.0), 0.7) * g.y) * g.w * (0.4 + 0.6 * side);
  }
  col += spark * uSparkle * 1.3;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uBloom', label: 'Pink glow', min: 0, max: 1.2, step: 0.05, default: 0.7 },
      { key: 'uIntensity', label: 'Edge glow', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uSparkle', label: 'Glitter', min: 0, max: 1.2, step: 0.05, default: 0.7 },
      { key: 'uWarmth', label: 'Rose tint', min: 0, max: 1, step: 0.05, default: 0.5 },
    ],
  },

  {
    // Christmas, OPT-IN: never in an empty shaderIds allow-list (catalog.ts pick).
    id: 'snowfall-glow',
    name: 'Snowfall Glow',
    description: 'Soft snow drifting down through warm candle-light, with gentle bokeh and a cosy vignette.',
    animated: true,
    seasonal: 'christmas',
    fragment: compose(`
// One depth layer of falling flakes: a hashed grid scrolled downward (+y is
// down in vUv) with a slow per-column sway. Returns flake brightness.
float snowLayer(vec2 uv, float scale, float speed, float size, float density, float seed){
  vec2 p = uv * scale;
  p.y -= uTime * speed;
  p.x += sin(uTime * 0.55 + p.y * 0.9 + seed) * 0.22;
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  float h = hash21(cell + seed);
  if (h > density) return 0.0;
  vec2 off = vec2(hash21(cell + seed + 1.7), hash21(cell + seed + 3.1)) - 0.5;
  float d = length(f - off * 0.6);
  float tw = 0.75 + 0.25 * sin(uTime * (1.0 + h * 2.0) + h * 40.0);
  return smoothstep(size, size * 0.2, d) * tw;
}
// Large out-of-focus discs: soft body with a slightly brighter rim.
float bokehLayer(vec2 uv, float scale, float speed, float seed){
  vec2 p = uv * scale;
  p.y -= uTime * speed;
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  float h = hash21(cell + seed);
  if (h > 0.35) return 0.0;
  vec2 off = vec2(hash21(cell + seed + 5.3), hash21(cell + seed + 7.9)) - 0.5;
  float d = length(f - off * 0.4);
  float r = 0.12 + h * 0.3;
  float body = smoothstep(r, r * 0.35, d);
  float rim = smoothstep(r * 0.55, r * 0.85, d) * smoothstep(r, r * 0.85, d);
  return body * 0.28 + rim * 0.12;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 col = base.rgb;
  // Candle-light grade: warm the mids, lift the shadows a touch toward amber.
  vec3 warm = col * vec3(1.07, 0.99, 0.86) + vec3(0.035, 0.018, 0.0) * (1.0 - luma(col));
  col = mix(col, warm, uWarmth);
  float hi = smoothstep(0.55, 1.0, luma(col));
  col = screenBlend(col, vec3(1.0, 0.72, 0.38) * hi * 0.22 * uWarmth);
  // Vignette, tinted warm-dark so the edges glow like firelight.
  float r = length((vUv - 0.5) * vec2(1.15, 1.0));
  float vig = smoothstep(0.32, 0.9, r);
  col = mix(col, col * vec3(0.55, 0.42, 0.36), vig * uVignette);
  // Snow: three parallax layers + bokeh, thinner over the centre so faces stay clear.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 uv = vUv * aspect;
  float snow = snowLayer(uv, 7.0, 0.05, 0.16, 0.55, 1.0) * 0.55
             + snowLayer(uv, 13.0, 0.09, 0.14, 0.45, 7.0) * 0.8
             + snowLayer(uv, 22.0, 0.16, 0.12, 0.40, 13.0);
  float bok = bokehLayer(uv, 5.0, 0.03, 21.0);
  float centre = smoothstep(0.12, 0.42, length((vUv - vec2(0.5, 0.42)) * vec2(1.0, 0.8)));
  float amount = uSparkle * mix(0.45, 1.0, centre);
  vec3 flakeCol = vec3(1.0, 0.98, 0.95);
  col = screenBlend(col, flakeCol * clamp(snow, 0.0, 1.0) * amount);
  col = screenBlend(col, vec3(1.0, 0.86, 0.66) * bok * amount * 0.6);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uSparkle', label: 'Snow', min: 0, max: 1.5, step: 0.05, default: 0.85 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uVignette', label: 'Vignette', min: 0, max: 1, step: 0.05, default: 0.6 },
    ],
  },

  {
    // Christmas, OPT-IN like snowfall-glow. One pass, no loops: phone-cheap.
    id: 'winter-frost',
    name: 'Winter Frost',
    description: 'A crisp winter grade with frost creeping in from the edges, glinting crystals and light snow.',
    animated: true,
    seasonal: 'christmas',
    fragment: compose(`
float vnoise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 col = base.rgb;
  float l = luma(col);
  // Winter grade: a little less saturation, cool shadows, silvery highlights.
  vec3 cool = mix(vec3(l), col, 0.82) * vec3(0.94, 1.0, 1.07) + vec3(0.0, 0.012, 0.035) * (1.0 - l);
  col = mix(col, cool, uIntensity);
  col = screenBlend(col, vec3(0.78, 0.88, 1.0) * smoothstep(0.62, 1.0, l) * 0.18 * uIntensity);
  // Frost creeping in from the edges: a noisy rim, thickest in the corners.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 uv = vUv * aspect;
  float n = vnoise(uv * 14.0) * 0.6 + vnoise(uv * 37.0) * 0.4;
  float r = length((vUv - 0.5) * vec2(1.0, 0.82));
  float frost = smoothstep(0.34, 0.66, r + (n - 0.5) * 0.22) * uVignette;
  // Fine crystalline grain inside the frost, so it reads as ice, not fog.
  float grain = vnoise(uv * 110.0);
  vec3 ice = vec3(0.86, 0.93, 1.0);
  col = mix(col, screenBlend(col, ice), frost * (0.55 + 0.25 * grain));
  // Glints twinkling in the frost.
  vec2 g = uv * 46.0;
  vec2 cell = floor(g);
  float h = hash21(cell);
  float tw = smoothstep(0.92, 1.0, sin(uTime * (1.5 + h * 3.0) + h * 30.0));
  col += vec3(1.0) * step(0.93, h) * tw * smoothstep(0.18, 0.0, length(fract(g) - 0.5)) * frost;
  // Light snow drifting down over everything (+y is down in vUv).
  vec2 sp = uv * 9.0;
  sp.y -= uTime * 0.07;
  sp.x += sin(uTime * 0.5 + sp.y) * 0.2;
  vec2 sc = floor(sp);
  vec2 so = vec2(hash21(sc + 1.3), hash21(sc + 2.7)) - 0.5;
  float flake = hash21(sc + 4.0) < 0.4 ? smoothstep(0.12, 0.03, length(fract(sp) - 0.5 - so * 0.6)) : 0.0;
  col = screenBlend(col, vec3(1.0) * flake * uSparkle);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Winter tone', min: 0, max: 1, step: 0.05, default: 0.8 },
      { key: 'uVignette', label: 'Frost', min: 0, max: 1, step: 0.05, default: 0.75 },
      { key: 'uSparkle', label: 'Snow', min: 0, max: 1.2, step: 0.05, default: 0.7 },
    ],
  },

  {
    // Christmas, OPT-IN. One pass, no loops.
    id: 'fireside-glow',
    name: 'Fireside Glow',
    description: 'Cosy firelight: a warm flickering grade, a hearth glow from below and embers drifting up.',
    animated: true,
    seasonal: 'christmas',
    fragment: compose(`
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 col = base.rgb;
  float l = luma(col);
  // Firelight: warm everything, richest in the shadows, with a slow living flicker.
  float flick = 0.92 + 0.05 * sin(uTime * 7.3) + 0.03 * sin(uTime * 13.1 + 1.7) + 0.02 * sin(uTime * 3.1);
  vec3 warm = col * vec3(1.12, 0.98, 0.8) + vec3(0.06, 0.025, 0.0) * (1.0 - l);
  col = mix(col, warm * flick, uWarmth);
  // Glow rising from below, as if from a hearth just out of frame (+y is down).
  float below = smoothstep(0.35, 1.05, vUv.y);
  col = screenBlend(col, vec3(1.0, 0.45, 0.12) * below * 0.35 * uWarmth * flick);
  float r = length((vUv - vec2(0.5, 0.45)) * vec2(1.1, 1.0));
  col = mix(col, col * vec3(0.5, 0.34, 0.26), smoothstep(0.35, 0.95, r) * uVignette);
  // Embers drifting up, swaying, winking in and out.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 e = vUv * aspect * 10.0;
  e.y += uTime * 0.35;
  e.x += sin(uTime * 0.9 + e.y * 1.3) * 0.25;
  vec2 ec = floor(e);
  float eh = hash21(ec + 9.0);
  vec2 eo = vec2(hash21(ec + 2.2), hash21(ec + 5.9)) - 0.5;
  float ember = eh < 0.22 ? smoothstep(0.09, 0.0, length(fract(e) - 0.5 - eo * 0.6)) : 0.0;
  ember *= 0.6 + 0.4 * sin(uTime * (3.0 + eh * 9.0) + eh * 50.0);
  ember *= smoothstep(0.1, 0.75, vUv.y);
  float centre = smoothstep(0.1, 0.38, length((vUv - vec2(0.5, 0.42)) * vec2(1.0, 0.8)));
  col = screenBlend(col, vec3(1.0, 0.55, 0.15) * ember * uSparkle * mix(0.35, 1.0, centre) * 1.4);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uWarmth', label: 'Firelight', min: 0, max: 1, step: 0.05, default: 0.75 },
      { key: 'uSparkle', label: 'Embers', min: 0, max: 1.5, step: 0.05, default: 0.8 },
      { key: 'uVignette', label: 'Vignette', min: 0, max: 1, step: 0.05, default: 0.55 },
    ],
  },

  {
    // Christmas, OPT-IN. One pass, no loops.
    id: 'polar-lights',
    name: 'Polar Lights',
    description: 'An arctic night grade with green and violet aurora rippling across the top and twinkling stars.',
    animated: true,
    seasonal: 'christmas',
    fragment: compose(`
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 col = base.rgb;
  float l = luma(col);
  // Arctic night: teal-blue shadows, highlights kept clean.
  vec3 night = col * vec3(0.86, 0.96, 1.08) + vec3(0.0, 0.02, 0.05) * (1.0 - l);
  col = mix(col, night, uIntensity * 0.8);
  // Two aurora ribbons across the top, rippling sideways, combed into fine rays.
  vec2 uv = vUv;
  float x = uv.x;
  float w1 = sin(x * 5.0 + uTime * 0.35) * 0.05 + sin(x * 11.0 - uTime * 0.6) * 0.025;
  float w2 = sin(x * 4.0 - uTime * 0.28 + 1.7) * 0.06 + sin(x * 9.0 + uTime * 0.5) * 0.02;
  float d1 = (uv.y - (0.12 + w1)) / 0.07;
  float d2 = (uv.y - (0.21 + w2)) / 0.055;
  // Curtains hang down from each ribbon: a longer fade below than above.
  float b1 = exp(-d1 * d1 * (d1 < 0.0 ? 2.4 : 1.1));
  float b2 = exp(-d2 * d2 * (d2 < 0.0 ? 2.4 : 1.2));
  // Soft folds in the curtain, irregular rather than a comb of stripes.
  float rays = 0.78 + 0.13 * sin(x * 47.0 + sin(x * 7.0 + uTime * 0.7) * 3.0) + 0.09 * sin(x * 83.0 - uTime * 0.4);
  vec3 green = vec3(0.2, 1.0, 0.55);
  vec3 tint = mix(vec3(0.1, 0.8, 0.9), vec3(0.6, 0.35, 1.0), 0.5 + 0.5 * sin(x * 3.0 + uTime * 0.2));
  vec3 aur = (green * b1 + tint * b2 * 0.8) * rays;
  aur *= 0.75 + 0.25 * sin(uTime * 0.9 + x * 4.0);
  float top = 1.0 - smoothstep(0.26, 0.42, uv.y);
  col = screenBlend(col, aur * top * uBloom * 0.85);
  col = screenBlend(col, green * 0.05 * uBloom * top);
  // Stars twinkling in the sky above.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 g = vUv * aspect * 60.0;
  vec2 c = floor(g);
  float h = hash21(c + 17.0);
  float star = step(0.965, h) * smoothstep(0.16, 0.0, length(fract(g) - 0.5));
  star *= 0.5 + 0.5 * sin(uTime * (1.0 + h * 4.0) + h * 70.0);
  col = screenBlend(col, vec3(0.9, 0.95, 1.0) * star * (1.0 - smoothstep(0.2, 0.45, uv.y)) * uSparkle);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Night tone', min: 0, max: 1, step: 0.05, default: 0.7 },
      { key: 'uBloom', label: 'Aurora', min: 0, max: 1.5, step: 0.05, default: 0.9 },
      { key: 'uSparkle', label: 'Stars', min: 0, max: 1.5, step: 0.05, default: 0.8 },
    ],
  },

  {
    id: 'golden-disintegration',
    name: 'Golden Disintegration',
    description: 'Magical dissolve into gold dust — used for the send-off.',
    animated: true,
    special: true,
    fragment: compose(`
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbmNoise(vec2 p){ return vnoise(p) * 0.65 + vnoise(p * 2.1 + vec2(1.7, 9.2)) * 0.35; }
float dustParticle(vec2 uv, vec2 center, float size){ return smoothstep(size, 0.0, length(uv - center)); }
void main(){
  vec2 uv = vUv;
  vec4 base = texture2D(uTexture, uv);
  float n = fbmNoise(uv * 6.0);
  n += vnoise(uv * 18.0 + vec2(uTime * 0.5)) * 0.15;
  n = clamp(n, 0.0, 1.0);
  n = mix(n, n * (1.0 - uv.y * 0.4), 0.5);
  float threshold = uFade;
  float edgeWidth = 0.08;
  float onEdge = smoothstep(threshold, threshold + edgeWidth, n) * (1.0 - smoothstep(threshold + edgeWidth, threshold + edgeWidth + 0.04, n));
  float emberBright = clamp(1.0 - (n - threshold) / edgeWidth, 0.0, 1.0);
  vec3 emberColor = mix(vec3(1.0, 0.60, 0.10), vec3(0.95, 0.82, 0.30), emberBright);
  vec3 ember = emberColor * onEdge * 2.5;
  vec3 dust = vec3(0.0);
  for (int i = 0; i < 20; i++) {
    float fi = float(i);
    vec2 seed = vec2(fi * 0.137, fi * 0.271);
    float spawnN = fbmNoise(seed * 3.0);
    if (spawnN < threshold) {
      vec2 origin = vec2(hash21(seed), hash21(seed + 0.5));
      float speed = 0.15 + hash21(seed + 1.0) * 0.25;
      float sway = sin(uTime * 1.2 + fi * 0.8) * 0.04;
      float life = clamp((threshold - spawnN) / 0.6, 0.0, 1.0);
      vec2 pos = fract(origin + vec2(sway, speed * life * uFade));
      float sz = 0.005 + hash21(seed + 2.0) * 0.008;
      float twinkle = 0.5 + 0.5 * sin(uTime * 3.0 + fi * 1.9);
      float alpha = dustParticle(uv, pos, sz) * (1.0 - life * 0.85) * twinkle;
      vec3 goldDust = mix(vec3(0.831, 0.686, 0.216), vec3(0.984, 0.953, 0.851), hash21(seed + 3.0));
      dust += goldDust * alpha * 1.8;
    }
  }
  float alive = step(threshold, n);
  vec3 result = base.rgb * alive + ember * uIntensity + dust * uIntensity;
  result = mix(result, result * vec3(1.06, 0.98, 0.80), uWarmth * 0.4);
  float compositeAlpha = mix(base.a, 0.0, smoothstep(0.85, 1.0, uFade));
  gl_FragColor = vec4(clamp(result, 0.0, 1.0), compositeAlpha);
}`),
    params: [
      { key: 'uFade', label: 'Dissolve', min: 0, max: 1, step: 0.01, default: 0 },
      { key: 'uIntensity', label: 'Intensity', min: 0, max: 1, step: 0.05, default: 1 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.8 },
    ],
  },

  {
    // Christmas, OPT-IN (the Riviera Christmas theme pack's own Effect): a
    // painted 70s beach-house afternoon. Highlights bloom peach, the frame's
    // edge shimmers like pool light, and gold flecks drift through. One pass.
    id: 'riviera-glow',
    name: 'Riviera Glow',
    description: 'Golden-hour peach bloom, a pool-light shimmer round the edges and drifting gold flecks.',
    animated: true,
    seasonal: 'christmas',
    fragment: compose(`
vec3 blur9(vec2 uv, float radius){
  vec2 px = radius / uResolution;
  vec3 acc = texture2D(uTexture, uv).rgb * 0.2;
  acc += texture2D(uTexture, uv + vec2( px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0,  px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + px).rgb * 0.1;
  acc += texture2D(uTexture, uv - px).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(px.x, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, px.y)).rgb * 0.1;
  return acc;
}
float fleck(vec2 uv, vec2 c, float size, float phase){
  vec2 d = uv - c;
  float core = smoothstep(size, 0.0, length(d));
  float rays = smoothstep(size * 3.5, 0.0, abs(d.x) + abs(d.y) * 5.0) + smoothstep(size * 3.5, 0.0, abs(d.y) + abs(d.x) * 5.0);
  return (core + rays * 0.3) * pow(0.5 + 0.5 * sin(phase), 2.0);
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 peach = vec3(1.0, 0.70, 0.55);
  vec3 butter = vec3(1.0, 0.88, 0.58);
  vec3 pool = vec3(0.55, 0.82, 0.90);
  vec3 gold = vec3(0.96, 0.78, 0.40);
  // Golden-hour bloom: only the highlights glow, tinted peach-to-butter.
  vec3 glow = blur9(vUv, 9.0) * 0.55 + blur9(vUv, 24.0) * 0.45;
  // High threshold: a bright sky must not haze the whole picture.
  glow = max(glow - vec3(0.72), vec3(0.0)) * 3.0;
  glow = vec3(luma(glow)) * mix(peach, butter, 0.4);
  vec3 col = screenBlend(base.rgb, glow * uBloom * 0.8);
  // A warm golden-hour grade: peach in the shadows, softer blue, a touch more colour.
  col = mix(col, col * vec3(1.08, 1.0, 0.86) + peach * 0.04, uWarmth);
  col = mix(vec3(luma(col)), col, 1.0 + 0.18 * uWarmth);
  // Pool-light shimmer hugging the edges: moving caustic ripples.
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.0, 0.13, min(e.x, e.y * (uResolution.y / uResolution.x)));
  vec2 q = vUv * vec2(9.0, 16.0);
  float caustic = sin(q.x * 1.7 + uTime * 1.1 + sin(q.y * 1.3 + uTime * 0.7)) * sin(q.y * 1.9 - uTime * 0.9 + sin(q.x * 1.1));
  caustic = smoothstep(0.35, 1.0, caustic);
  col = screenBlend(col, pool * edge * (0.35 + 0.65 * caustic) * uIntensity * 0.7);
  // Gold flecks drifting upward like sunlit champagne.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 uv = vUv * aspect;
  vec3 spark = vec3(0.0);
  for (int i = 0; i < 20; i++) {
    float fi = float(i);
    vec2 cell = vec2(mod(fi, 5.0), floor(fi / 5.0)) / vec2(5.0, 4.0);
    vec2 c = (cell + vec2(hash21(cell + 0.4), hash21(cell + 0.8)) * 0.9);
    c.y = fract(c.y - uTime * (0.015 + hash21(cell + 1.9) * 0.02));
    c.x += sin(uTime * 0.3 + fi) * 0.012;
    c *= aspect;
    float sz = 0.003 + hash21(cell + 1.7) * 0.005;
    float ph = uTime * (0.8 + hash21(cell + 2.3) * 1.6) + hash21(cell + 3.1) * 6.28318;
    spark += fleck(uv, c, sz, ph) * mix(gold, vec3(1.0, 0.96, 0.86), step(0.6, hash21(cell + 4.4)));
  }
  col += spark * uSparkle * 1.2;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uBloom', label: 'Golden glow', min: 0, max: 1.2, step: 0.05, default: 0.65 },
      { key: 'uIntensity', label: 'Pool shimmer', min: 0, max: 1, step: 0.05, default: 0.55 },
      { key: 'uSparkle', label: 'Gold flecks', min: 0, max: 1.2, step: 0.05, default: 0.7 },
      { key: 'uWarmth', label: 'Warmth', min: 0, max: 1, step: 0.05, default: 0.6 },
    ],
  },

  {
    // The voyage set (Voyage Horizon). General effects, offered to every event:
    // each lives in the grade and at the edges, so faces stay natural.
    // Hue and Da Nang lantern nights: amber grade, lantern orbs rising up the sides.
    id: 'lantern-glow',
    name: 'Lantern Glow',
    description: 'A warm amber evening with soft lantern lights drifting up the edges.',
    animated: true,
    fragment: compose(`
vec3 blur9(vec2 uv, float radius){
  vec2 px = radius / uResolution;
  vec3 acc = texture2D(uTexture, uv).rgb * 0.2;
  acc += texture2D(uTexture, uv + vec2( px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0,  px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + px).rgb * 0.1;
  acc += texture2D(uTexture, uv - px).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(px.x, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, px.y)).rgb * 0.1;
  return acc;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 amber = vec3(1.0, 0.66, 0.26);
  vec3 ember = vec3(1.0, 0.40, 0.14);
  vec3 honey = vec3(1.0, 0.86, 0.55);
  // Only the highlights glow, tinted like paper-lantern light.
  vec3 glow = blur9(vUv, 8.0) * 0.55 + blur9(vUv, 22.0) * 0.45;
  glow = max(glow - vec3(0.66), vec3(0.0)) * 2.8;
  glow = vec3(luma(glow)) * mix(amber, honey, 0.5);
  vec3 col = screenBlend(base.rgb, glow * uBloom * 0.8);
  // Amber evening grade: warm the picture, lift the shadows towards amber.
  float l = luma(col);
  col = mix(col, col * vec3(1.12, 0.98, 0.76) + amber * 0.07 * (1.0 - l), uWarmth);
  // Lanterns: soft out-of-focus orbs rising slowly up the two sides.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 uv = vUv * aspect;
  vec3 orbs = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float h1 = hash11(fi * 1.7 + 0.3), h2 = hash11(fi * 2.9 + 4.1), h3 = hash11(fi * 4.3 + 7.7);
    float side = mod(fi, 2.0);
    float inset = h1 * h1 * 0.20;
    vec2 c = vec2(side < 0.5 ? inset : 1.0 - inset, fract(h2 - uTime * (0.012 + 0.016 * h3)));
    c.x += sin(uTime * 0.35 + fi * 2.3) * 0.012;
    // Nearer the middle, smaller and fainter: the face stays clear.
    float size = (0.030 + 0.050 * h3) * (1.0 - 0.45 * inset / 0.20);
    float d = length(uv - c * aspect) / size;
    float flick = 0.86 + 0.14 * sin(uTime * (1.5 + 2.5 * h1) + fi * 9.0);
    float disc = smoothstep(1.0, 0.72, d);
    float halo = exp(-d * d * 0.55);
    // Fade in at the bottom and out at the top, so nothing pops.
    float life = smoothstep(1.0, 0.86, c.y) * smoothstep(0.0, 0.10, c.y);
    // Paper glowing round a brighter flame.
    vec3 paper = mix(ember, amber, h2);
    orbs += (paper * (disc * 0.62 + halo * 0.42) + honey * exp(-d * d * 3.2) * 0.55) * flick * life * (1.0 - 0.5 * inset / 0.20);
  }
  col = screenBlend(col, orbs * uIntensity);
  // A gentle warm vignette.
  vec2 v = (vUv - 0.5) * vec2(1.0, 1.1);
  float vig = smoothstep(0.42, 0.95, length(v) * 1.35);
  col *= mix(vec3(1.0), vec3(0.62, 0.50, 0.44), vig * uVignette);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Lanterns', min: 0, max: 1.2, step: 0.05, default: 0.8 },
      { key: 'uBloom', label: 'Lantern glow', min: 0, max: 1.2, step: 0.05, default: 0.6 },
      { key: 'uWarmth', label: 'Amber', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uVignette', label: 'Vignette', min: 0, max: 1, step: 0.05, default: 0.45 },
    ],
  },

  {
    // Hong Kong harbour at night: cool grade, magenta and cyan neon bokeh and
    // thin light streaks, all kept to the edges.
    id: 'harbour-neon',
    name: 'Harbour Neon',
    description: 'A cool city-night look with magenta and cyan neon lights glowing round the edges.',
    animated: true,
    fragment: compose(`
vec3 blur9(vec2 uv, float radius){
  vec2 px = radius / uResolution;
  vec3 acc = texture2D(uTexture, uv).rgb * 0.2;
  acc += texture2D(uTexture, uv + vec2( px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0,  px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + px).rgb * 0.1;
  acc += texture2D(uTexture, uv - px).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(px.x, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, px.y)).rgb * 0.1;
  return acc;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 magenta = vec3(1.0, 0.16, 0.66);
  vec3 cyan = vec3(0.10, 0.88, 1.0);
  vec3 lamp = vec3(1.0, 0.62, 0.24);
  // Subtle bloom: highlights pick up the neon, cyan on one side and magenta on the other.
  vec3 glow = blur9(vUv, 8.0) * 0.55 + blur9(vUv, 22.0) * 0.45;
  glow = max(glow - vec3(0.62), vec3(0.0)) * 2.4;
  glow = vec3(luma(glow)) * mix(cyan, magenta, smoothstep(0.2, 0.8, vUv.x));
  vec3 col = screenBlend(base.rgb, glow * uBloom * 0.55);
  // Night grade: cooler, a little deeper, blue-violet in the shadows. Skin keeps its colour.
  float l = luma(col);
  vec3 night = col * vec3(0.90, 0.97, 1.10);
  night = (night - 0.5) * 1.10 + 0.5;
  night += vec3(0.035, 0.0, 0.075) * (1.0 - l);
  col = mix(col, night, uContrast);
  // How near the frame's edge this pixel is (1 at the edge, 0 well inside).
  vec2 e = min(vUv, 1.0 - vUv);
  float ed = min(e.x, e.y * (uResolution.y / uResolution.x));
  float edge = 1.0 - smoothstep(0.03, 0.34, ed);
  // Neon bokeh: soft discs with a brighter rim, breathing slowly.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 uv = vUv * aspect;
  vec3 bokeh = vec3(0.0);
  for (int i = 0; i < 18; i++) {
    float fi = float(i);
    float h1 = hash11(fi * 1.9 + 0.7), h2 = hash11(fi * 3.1 + 2.3), h3 = hash11(fi * 5.3 + 6.1);
    // Scattered round the border: sides first, some along the top and bottom.
    float along = fract(h1 + fi * 0.37);
    float inset = h2 * h2 * 0.16;
    float which = mod(fi, 3.0);
    vec2 c = which < 0.5 ? vec2(inset, along) : which < 1.5 ? vec2(1.0 - inset, along) : vec2(along, h3 < 0.5 ? inset * 0.55 : 1.0 - inset * 0.55);
    c += vec2(sin(uTime * 0.22 + fi * 1.3), cos(uTime * 0.18 + fi * 2.1)) * 0.012;
    float size = 0.022 + 0.042 * h3;
    float d = length(uv - c * aspect) / size;
    float disc = smoothstep(1.0, 0.86, d);
    float rim = smoothstep(0.30, 0.0, abs(d - 0.88));
    float breathe = 0.55 + 0.45 * sin(uTime * (0.6 + 1.2 * h1) + fi * 4.0);
    vec3 tint = h2 < 0.44 ? magenta : h2 < 0.88 ? cyan : lamp;
    bokeh += tint * (disc * 0.30 + rim * 0.16 + exp(-d * d * 0.4) * 0.10) * breathe;
  }
  col = screenBlend(col, bokeh * edge * uSparkle);
  // Light streaks: thin anamorphic lines that reach in from the sides and fade.
  vec3 streaks = vec3(0.0);
  for (int j = 0; j < 5; j++) {
    float fj = float(j);
    float y = fract(0.13 + fj * 0.197 + 0.02 * sin(uTime * 0.15 + fj));
    float dy = (vUv.y - y) * uResolution.y / uResolution.x;
    float fromLeft = mod(fj, 2.0) < 0.5 ? 1.0 : 0.0;
    float x = fromLeft > 0.5 ? vUv.x : 1.0 - vUv.x;
    float reach = 0.20 + 0.12 * sin(uTime * (0.4 + 0.13 * fj) + fj * 2.0);
    float line = exp(-dy * dy / 0.00005) + 0.45 * exp(-dy * dy / 0.0012);
    streaks += (mod(fj, 2.0) < 0.5 ? cyan : magenta) * line * smoothstep(reach, 0.0, x);
  }
  col = screenBlend(col, streaks * uIntensity * 0.55);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uSparkle', label: 'Neon lights', min: 0, max: 1.2, step: 0.05, default: 0.8 },
      { key: 'uIntensity', label: 'Light streaks', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uBloom', label: 'Bloom', min: 0, max: 1.2, step: 0.05, default: 0.5 },
      { key: 'uContrast', label: 'Night tone', min: 0, max: 1, step: 0.05, default: 0.65 },
    ],
  },

  {
    // Ko Samui, the Sunset Bar: golden-pink haze, a sun flare from the top
    // corner and a slow film light leak down one side.
    id: 'tropic-sunset',
    name: 'Tropic Sunset',
    description: 'Golden-pink sunset haze, a soft sun flare from the corner and a slow light leak.',
    animated: true,
    fragment: compose(`
vec3 blur9(vec2 uv, float radius){
  vec2 px = radius / uResolution;
  vec3 acc = texture2D(uTexture, uv).rgb * 0.2;
  acc += texture2D(uTexture, uv + vec2( px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0,  px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + px).rgb * 0.1;
  acc += texture2D(uTexture, uv - px).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(px.x, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, px.y)).rgb * 0.1;
  return acc;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 gold = vec3(1.0, 0.78, 0.40);
  vec3 pink = vec3(1.0, 0.52, 0.62);
  vec3 coral = vec3(1.0, 0.42, 0.22);
  // Highlights bloom peach.
  vec3 glow = blur9(vUv, 9.0) * 0.55 + blur9(vUv, 24.0) * 0.45;
  glow = max(glow - vec3(0.70), vec3(0.0)) * 3.0;
  glow = vec3(luma(glow)) * mix(gold, pink, 0.35);
  vec3 col = screenBlend(base.rgb, glow * uBloom * 0.8);
  // Sunset haze: pink overhead melting to gold below, plus a warm grade.
  vec3 haze = mix(pink, gold, smoothstep(0.0, 0.85, vUv.y));
  vec2 e = min(vUv, 1.0 - vUv);
  float mid = smoothstep(0.0, 0.30, min(e.x, e.y));
  col = mix(col, screenBlend(col * vec3(1.07, 0.98, 0.88), haze * (0.20 - 0.09 * mid)), uWarmth);
  col = mix(vec3(luma(col)), col, 1.0 + 0.12 * uWarmth);
  // Sun flare from the top right corner: a soft bloom, a few slow rays, two faint ghosts.
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 uv = vUv * aspect;
  vec2 sun = vec2(0.97, 0.02) * aspect;
  vec2 sd = uv - sun;
  float dist = length(sd);
  float ang = atan(sd.y, sd.x);
  float flare = exp(-dist * 2.6) * 0.55 + exp(-dist * dist * 36.0) * 0.75;
  float rays = pow(0.5 + 0.5 * sin(ang * 11.0 + sin(uTime * 0.17) * 1.4), 5.0) + 0.6 * pow(0.5 + 0.5 * sin(ang * 23.0 - uTime * 0.11), 8.0);
  flare += rays * exp(-dist * 2.3) * 0.22;
  vec3 sunLight = mix(vec3(1.0, 0.90, 0.66), coral, smoothstep(0.0, 0.9, dist)) * flare;
  vec2 axis = vec2(0.5, 0.5) * aspect - sun;
  float g1 = length(uv - (sun + axis * 0.62)) / 0.045;
  float g2 = length(uv - (sun + axis * 1.72)) / 0.085;
  sunLight += pink * smoothstep(1.0, 0.8, g1) * 0.07 + gold * smoothstep(1.0, 0.9, g2) * 0.05 * smoothstep(0.55, 1.0, g2);
  col = screenBlend(col, sunLight * uIntensity * (0.92 + 0.08 * sin(uTime * 0.6)));
  // Light leak: warm film burn wandering slowly along the left edge.
  float wave = 0.10 * sin(vUv.y * 3.1 + uTime * 0.23) + 0.05 * sin(vUv.y * 7.3 - uTime * 0.31);
  float reach = 0.20 + 0.10 * sin(uTime * 0.19) + wave;
  float leak = smoothstep(reach, 0.0, vUv.x) * (0.55 + 0.45 * sin(vUv.y * 2.2 + uTime * 0.13 + 1.0));
  vec3 leakCol = mix(coral, vec3(1.0, 0.30, 0.52), 0.5 + 0.5 * sin(vUv.y * 4.0 - uTime * 0.2));
  col = screenBlend(col, leakCol * leak * leak * uSparkle * 0.85);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Sun flare', min: 0, max: 1.2, step: 0.05, default: 0.75 },
      { key: 'uSparkle', label: 'Light leak', min: 0, max: 1.2, step: 0.05, default: 0.6 },
      { key: 'uWarmth', label: 'Sunset haze', min: 0, max: 1, step: 0.05, default: 0.65 },
      { key: 'uBloom', label: 'Glow', min: 0, max: 1.2, step: 0.05, default: 0.5 },
    ],
  },

  {
    // Chaweng Beach at noon: hard sun from the top left, sea light dancing
    // along the bottom and glints popping like sun on small waves.
    id: 'beach-day',
    name: 'Beach Day',
    description: 'Bright noon sun, turquoise sea light rippling up from below and glints like sun on the waves.',
    animated: true,
    fragment: compose(`
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 col = base.rgb;
  float asp = uResolution.x / uResolution.y;
  vec2 uv = vec2(vUv.x * asp, vUv.y);
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.03, 0.34, min(e.x, e.y * 1.3));
  // Holiday grade: warm skin, turquoise shadows, a little more colour.
  float l = luma(col);
  vec3 shade = mix(vec3(0.86, 1.05, 1.08), vec3(1.05, 1.01, 0.93), smoothstep(0.12, 0.62, l));
  col = mix(col, col * shade, uWarmth);
  col = mix(vec3(luma(col)), col, 1.0 + 0.20 * uWarmth);
  // Sun from the top left: a soft disc, slow rays and a rainbow ring.
  vec2 sd = uv - vec2(0.03 * asp, -0.02);
  float dist = length(sd);
  float ang = atan(sd.y, sd.x);
  float rays = pow(0.5 + 0.5 * sin(ang * 13.0 + 1.3 * sin(uTime * 0.15)), 5.0) + 0.6 * pow(0.5 + 0.5 * sin(ang * 29.0 - uTime * 0.12), 7.0);
  float sun = exp(-dist * dist * 40.0) * 0.8 + exp(-dist * 3.2) * 0.42 + rays * exp(-dist * 2.6) * 0.20;
  col = screenBlend(col, vec3(1.0, 0.95, 0.78) * sun * uIntensity);
  float ring = dist - 0.50;
  vec3 bow = vec3(exp(-pow((ring - 0.016) / 0.012, 2.0)), exp(-pow(ring / 0.012, 2.0)), exp(-pow((ring + 0.016) / 0.012, 2.0)));
  col = screenBlend(col, bow * 0.13 * uIntensity * (0.35 + 0.65 * edge));
  // Sea light: bright bands wobbling up from the bottom and out at the sides.
  float low = smoothstep(0.62, 1.0, vUv.y);
  float w = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = uv * (7.0 + 4.0 * fi) + vec2(uTime * (0.22 - 0.13 * fi), uTime * 0.10 + fi * 3.7);
    float wob = sin(q.x + 1.7 * sin(q.y * 1.3 + uTime * 0.5)) + sin(q.y * 1.9 + 1.5 * sin(q.x * 0.8 - uTime * 0.4));
    w += pow(1.0 - abs(wob) * 0.5, 9.0);
  }
  col = screenBlend(col, vec3(0.48, 1.0, 0.96) * w * (0.40 * low + 0.14 * edge) * uBloom);
  // Glints: four-point stars that pop and fade, kept off the middle of the picture.
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    vec2 g = uv * (7.0 + 5.0 * fk) + fk * 11.3;
    vec2 id = floor(g);
    float h = hash21(id + fk * 19.0);
    float beat = floor(uTime * (0.55 + 0.5 * h) + h * 9.0);
    float life = fract(uTime * (0.55 + 0.5 * h) + h * 9.0);
    float on = step(0.72, hash21(id + beat * 0.37 + fk));
    vec2 f = fract(g) - 0.5 - (vec2(hash21(id + beat), hash21(id + beat + 4.1)) - 0.5) * 0.5;
    float star = exp(-abs(f.x) * 34.0 - abs(f.y) * 5.0) + exp(-abs(f.y) * 34.0 - abs(f.x) * 5.0) + exp(-dot(f, f) * 260.0);
    star *= smoothstep(0.5, 0.3, max(abs(f.x), abs(f.y)));
    col = screenBlend(col, vec3(1.0, 0.98, 0.90) * star * on * sin(life * 3.14159) * max(low, edge) * uSparkle);
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Sun', min: 0, max: 1.2, step: 0.05, default: 0.75 },
      { key: 'uBloom', label: 'Sea light', min: 0, max: 1.2, step: 0.05, default: 0.7 },
      { key: 'uSparkle', label: 'Glints', min: 0, max: 1.2, step: 0.05, default: 0.9 },
      { key: 'uWarmth', label: 'Holiday colour', min: 0, max: 1, step: 0.05, default: 0.65 },
    ],
  },

  {
    // The sea days and the islands: light falling through clear water, with
    // caustics and bubbles kept to the sides so faces stay clean.
    id: 'deep-blue',
    name: 'Under the Sea',
    description: 'Clear blue water: sunbeams from above, light rippling at the edges and bubbles rising past.',
    animated: true,
    fragment: compose(`
/* The bright net that sunlight draws through moving water. */
float caustic(vec2 p, float t){
  vec2 i = p;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float fn = float(n);
    float tt = t * (1.0 - 0.28 * fn);
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) * 200.0 + 0.001), p.y / (cos(i.y + tt) * 200.0 + 0.001)));
  }
  c = 1.17 - pow(c / 4.0, 1.4);
  return pow(abs(c), 8.0);
}
void main(){
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.02, 0.30, min(e.x, e.y * 1.5));
  // The picture sways, only toward the sides, as if seen through a mask.
  vec2 sway = vec2(sin(vUv.y * 13.0 + uTime * 1.1), cos(vUv.x * 11.0 - uTime * 0.9)) * 0.006 * edge * uIntensity;
  vec4 base = texture2D(uTexture, clamp(vUv + sway, 0.0, 1.0));
  vec3 col = base.rgb;
  float l = luma(col);
  // Water takes the red first, and more of it lower down and out at the sides.
  vec3 sea = mix(vec3(0.10, 0.62, 0.78), vec3(0.02, 0.20, 0.46), smoothstep(0.0, 1.0, vUv.y));
  float deep = uWarmth * (0.26 + 0.62 * edge);
  vec3 wet = col * vec3(0.74, 1.00, 1.10) + sea * (0.10 + 0.16 * (1.0 - l));
  col = mix(col, wet, uWarmth);
  col = mix(col, sea * (0.30 + 0.95 * l), deep * 0.72);
  float asp = uResolution.x / uResolution.y;
  // Sunbeams fanning down from the surface.
  vec2 s = vec2((vUv.x - 0.42) * asp, vUv.y + 0.28);
  float ang = atan(s.x, s.y);
  float shafts = pow(0.5 + 0.5 * sin(ang * 19.0 + uTime * 0.23 + 1.4 * sin(uTime * 0.11)), 3.0) + 0.7 * pow(0.5 + 0.5 * sin(ang * 37.0 - uTime * 0.31), 4.0);
  col = screenBlend(col, vec3(0.62, 0.97, 1.0) * shafts * smoothstep(0.86, 0.0, vUv.y) * (0.10 + 0.24 * edge) * uIntensity);
  // Caustics, brightest at the sides and the floor.
  vec2 cp = mod(vec2(vUv.x * asp, vUv.y) * 11.0, 6.28318) - 250.0;
  float net = clamp(caustic(cp, uTime * 0.55 + 23.0), 0.0, 1.0);
  col = screenBlend(col, vec3(0.68, 1.0, 0.98) * net * (0.05 + 0.60 * edge) * uIntensity);
  // Bubbles climbing the sides, each one a thin bright shell with a glint.
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float sc = 6.0 + 4.5 * fk;
    vec2 q = vec2(vUv.x * asp, vUv.y + uTime * (0.075 + 0.035 * fk)) * sc + fk * 7.3;
    vec2 id = floor(q);
    float h = hash21(id + fk * 31.0), h2 = hash21(id + 9.7 + fk);
    if (h > 0.56) {
      vec2 f = fract(q) - 0.5;
      f.x += 0.09 * sin(uTime * (1.2 + h2) + h * 30.0);
      f -= (vec2(h2, fract(h * 17.0)) - 0.5) * 0.26;
      float r = 0.07 + 0.17 * h2;
      float dd = length(f) / r;
      float shell = smoothstep(0.60, 0.97, dd) * smoothstep(1.06, 0.97, dd);
      float glint = smoothstep(0.30, 0.0, length(f / r - vec2(-0.38, -0.42)));
      float body = smoothstep(1.0, 0.0, dd) * 0.10;
      col = screenBlend(col, vec3(0.84, 1.0, 1.0) * (shell * 0.72 + glint + body) * smoothstep(0.10, 0.75, edge) * uSparkle);
    }
  }
  float v = smoothstep(0.45, 0.95, length((vUv - 0.5) * vec2(1.0, 1.15)));
  col *= 1.0 - v * uVignette * vec3(0.95, 0.70, 0.52);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Light in the water', min: 0, max: 1.2, step: 0.05, default: 0.8 },
      { key: 'uSparkle', label: 'Bubbles', min: 0, max: 1.2, step: 0.05, default: 0.85 },
      { key: 'uWarmth', label: 'Depth of blue', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uVignette', label: 'Vignette', min: 0, max: 1, step: 0.05, default: 0.45 },
    ],
  },

  {
    // New Year's Eve in Hong Kong: fireworks going off behind your shoulders
    // and gold leaf falling, over a warm midnight grade.
    id: 'midnight-gold',
    name: 'Midnight Gold',
    description: 'Fireworks bursting at the sides and gold leaf falling, in warm midnight light.',
    animated: true,
    fragment: compose(`
/* One burst on its own clock: rays with a spark at each tip, drooping as they fade. */
vec3 burst(vec2 uv, vec2 at, float seed, float period, float asp){
  float tt = uTime / period + hash11(seed) * 5.0;
  float n = floor(tt), u = fract(tt);
  float h = hash11(seed + n * 3.1);
  vec2 c = at + (vec2(hash11(seed + n * 1.7), hash11(seed + n * 2.3)) - 0.5) * vec2(0.10 * asp, 0.16);
  vec2 q = uv - c;
  float grow = 1.0 - exp(-4.6 * u);
  q.y -= 0.050 * u * u;
  float R = (0.105 + 0.060 * h) * grow;
  float r = length(q);
  if (r > 0.24) return vec3(0.0);
  float a = atan(q.y, q.x) / 6.28318 + 0.5;
  float glow = 0.0;
  for (int ring = 0; ring < 2; ring++) {
    float m = ring == 0 ? 22.0 : 12.0;
    float reach = R * (ring == 0 ? 1.0 : 0.58);
    float j = floor(a * m);
    float hj = hash21(vec2(j, seed + n + float(ring) * 9.0));
    float ja = (j + 0.5 + 0.3 * (hj - 0.5)) / m * 6.28318 - 3.14159;
    vec2 dir = vec2(cos(ja), sin(ja));
    float al = dot(q, dir), ac = length(q - dir * al);
    float len = reach * (0.82 + 0.28 * hj);
    glow += smoothstep(len * 0.25, len, al) * step(al, len) * exp(-ac * ac * 420000.0) * 0.85;
    vec2 tip = q - dir * len;
    glow += exp(-dot(tip, tip) * 120000.0) * (u > 0.45 ? 0.45 + 0.55 * sin(uTime * 26.0 + hj * 50.0) : 1.0) * 1.3;
  }
  vec3 tint = h < 0.45 ? vec3(1.0, 0.77, 0.34) : h < 0.72 ? vec3(1.0, 0.93, 0.78) : h < 0.86 ? vec3(0.66, 0.60, 1.0) : vec3(1.0, 0.45, 0.52);
  float fade = pow(1.0 - u, 1.35);
  return (tint * 1.25 + 0.22) * glow * fade + tint * exp(-r * r * 130.0) * pow(1.0 - u, 3.5) * 0.55;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 col = base.rgb;
  float l = luma(col);
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.04, 0.32, min(e.x, e.y * 1.4));
  // Midnight: shadows go blue, highlights go champagne, the sides fall away.
  vec3 night = mix(col * vec3(0.60, 0.66, 1.02) + vec3(0.010, 0.014, 0.055), col * vec3(1.09, 0.98, 0.82), smoothstep(0.20, 0.72, l));
  col = mix(col, night, uContrast);
  col *= 1.0 - 0.52 * edge * uContrast;
  float asp = uResolution.x / uResolution.y;
  vec2 uv = vec2(vUv.x * asp, vUv.y);
  vec3 sky = vec3(0.0);
  sky += burst(uv, vec2(0.13 * asp, 0.15), 1.0, 2.7, asp);
  sky += burst(uv, vec2(0.87 * asp, 0.12), 2.0, 3.1, asp);
  sky += burst(uv, vec2(0.52 * asp, 0.07), 3.0, 3.7, asp);
  sky += burst(uv, vec2(0.07 * asp, 0.42), 4.0, 3.4, asp);
  sky += burst(uv, vec2(0.93 * asp, 0.40), 5.0, 2.9, asp);
  col = screenBlend(col, clamp(sky, 0.0, 1.0) * uIntensity);
  // Gold leaf: small flakes tumbling down, catching the light as they turn.
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float sc = 13.0 + 8.0 * fk;
    vec2 q = vec2(uv.x + 0.02 * sin(uTime * 0.6 + uv.y * 5.0 + fk), uv.y - uTime * (0.085 - 0.018 * fk)) * sc + fk * 4.1;
    vec2 id = floor(q);
    float h = hash21(id + fk * 17.0), h2 = hash21(id + 5.3 + fk);
    if (h > 0.60) {
      vec2 f = fract(q) - 0.5 - (vec2(h2, fract(h * 13.0)) - 0.5) * 0.5;
      float rot = uTime * (0.8 + 2.0 * h2) + h * 40.0;
      f = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * f;
      float turn = sin(uTime * (1.6 + 2.6 * h) + h2 * 20.0);
      float leaf = smoothstep(1.0, 0.72, max(abs(f.x) / 0.115, abs(f.y) / (0.030 + 0.075 * abs(turn))));
      vec3 gold = mix(vec3(0.72, 0.43, 0.10), vec3(1.0, 0.90, 0.58), pow(abs(turn), 1.5));
      float a = leaf * (0.10 + 0.90 * smoothstep(0.0, 0.7, edge)) * uSparkle;
      col = mix(col, gold, clamp(a, 0.0, 1.0) * 0.92);
      col = screenBlend(col, vec3(1.0, 0.90, 0.62) * leaf * pow(abs(turn), 14.0) * a * 0.8);
    }
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Fireworks', min: 0, max: 1.2, step: 0.05, default: 0.95 },
      { key: 'uSparkle', label: 'Gold leaf', min: 0, max: 1.2, step: 0.05, default: 0.85 },
      { key: 'uContrast', label: 'Midnight tone', min: 0, max: 1, step: 0.05, default: 0.7 },
    ],
  },

  {
    // The stage fountain at midnight: a curtain of golden sparks pouring from
    // the top corners, thinning out before it reaches the faces in the middle.
    id: 'golden-cascade',
    name: 'Golden Cascade',
    description: 'A waterfall of golden sparks pouring down both sides, like stage fireworks at midnight.',
    animated: true,
    fragment: compose(`
/* One sheet of falling sparks: thin threads, each a bright head with a cooling tail. */
vec3 sparks(vec2 uv, float t, float cols, float seed, float reach){
  float sway = 0.018 * sin(uv.y * 5.0 + t * 0.7 + seed) + 0.006 * sin(uv.y * 23.0 - t * 2.3 + seed);
  float gx = (uv.x + sway * uv.y) * cols;
  float id = floor(gx);
  float h = hash11(id * 1.37 + seed), h2 = hash11(id * 2.71 + seed + 9.0);
  float across = gx - id - 0.5 - (h2 - 0.5) * 0.55;
  float fall = uv.y * (0.55 + 0.35 * h) + 0.42 * uv.y * uv.y;
  float run = fall * (3.2 + 2.2 * h2) - t * (1.15 + 0.7 * h) + h * 17.0;
  float drop = floor(run), u = fract(run);
  float hd = hash21(vec2(id, drop + seed));
  float tail = pow(u, 5.0) * step(0.22, hd);
  float width = mix(0.045, 0.13, u);
  float line = exp(-across * across / (width * width));
  float end = reach * (0.62 + 0.55 * h);
  float life = smoothstep(end, end * 0.35, uv.y);
  float tw = 0.65 + 0.35 * sin(t * (18.0 + 22.0 * hd) + hd * 60.0);
  float heat = clamp(u * life, 0.0, 1.0);
  vec3 c = mix(vec3(0.86, 0.32, 0.05), vec3(1.0, 0.72, 0.28), smoothstep(0.1, 0.6, heat));
  c = mix(c, vec3(1.0, 0.95, 0.78), smoothstep(0.75, 1.0, heat));
  return c * line * tail * life * tw;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  vec3 col = base.rgb;
  float asp = uResolution.x / uResolution.y;
  vec2 uv = vec2(vUv.x * asp, vUv.y);
  float side = min(vUv.x, 1.0 - vUv.x);
  // Full at the sides, a light veil across the top, nothing over the faces.
  float curtain = 1.0 - smoothstep(0.05, 0.30, side);
  float veil = (1.0 - smoothstep(0.02, 0.22, vUv.y)) * 0.75;
  float where = clamp(max(curtain, veil), 0.0, 1.0);
  float l = luma(col);
  vec3 warm = mix(col * vec3(0.80, 0.68, 0.66) + vec3(0.020, 0.008, 0.0), col * vec3(1.10, 1.00, 0.84), smoothstep(0.12, 0.70, l));
  col = mix(col, warm, uContrast);
  col *= 1.0 - 0.45 * uContrast * (1.0 - smoothstep(0.0, 0.26, side));
  vec3 s = vec3(0.0);
  s += sparks(uv, uTime, 46.0, 1.0, 1.02);
  s += sparks(uv + vec2(0.013, 0.0), uTime * 1.12, 74.0, 23.0, 0.86) * 0.85;
  s += sparks(uv + vec2(0.031, 0.0), uTime * 0.86, 118.0, 57.0, 0.70) * 0.65;
  // The mouths of the fountain glow, and warm the air round them.
  float glow = exp(-vUv.y * 5.5) * (0.35 + 0.65 * curtain) * (0.90 + 0.10 * sin(uTime * 7.0));
  s = s * where * 1.55 + vec3(1.0, 0.62, 0.22) * (glow * 0.34 + curtain * 0.07 * (1.0 - vUv.y * 0.7));
  col = screenBlend(col, clamp(s, 0.0, 1.0) * uIntensity);
  // Stray embers drifting off the curtain, catching as they turn.
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    vec2 q = vec2(uv.x + 0.03 * sin(uTime * 0.8 + uv.y * 6.0 + fk * 2.0), uv.y - uTime * (0.16 - 0.05 * fk)) * (17.0 + 9.0 * fk) + fk * 7.3;
    vec2 id = floor(q);
    float h = hash21(id + fk * 31.0), h2 = hash21(id + 4.7);
    if (h > 0.72) {
      vec2 f = fract(q) - 0.5 - (vec2(h2, fract(h * 11.0)) - 0.5) * 0.6;
      float on = pow(0.5 + 0.5 * sin(uTime * (3.0 + 5.0 * h2) + h * 40.0), 3.0);
      float p = exp(-dot(f, f) * 420.0) + 0.25 * exp(-dot(f, f) * 60.0);
      col = screenBlend(col, vec3(1.0, 0.80, 0.42) * p * on * uSparkle * (0.12 + 0.88 * (1.0 - smoothstep(0.12, 0.38, side))));
    }
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uIntensity', label: 'Sparks', min: 0, max: 1.2, step: 0.05, default: 1 },
      { key: 'uSparkle', label: 'Embers', min: 0, max: 1.2, step: 0.05, default: 0.8 },
      { key: 'uContrast', label: 'Warm tone', min: 0, max: 1, step: 0.05, default: 0.6 },
    ],
  },

  {
    // A warm shower in Saigon or Bangkok: drops running down the glass at the
    // sides, each one bending the city lights behind it.
    id: 'city-rain',
    name: 'City Rain',
    description: 'Raindrops running down the glass, with soft city lights glowing behind them.',
    animated: true,
    fragment: compose(`
/* Height of the water on the glass: beads that sit, and drops that run and leave a trail. */
float water(vec2 uv, float t){
  float m = 0.0;
  vec2 g = uv * 15.0;
  vec2 gi = floor(g);
  float h = hash21(gi);
  vec2 gf = fract(g) - 0.5 - (vec2(hash21(gi + 3.1), hash21(gi + 7.7)) - 0.5) * 0.6;
  float life = fract(t * 0.09 + h * 9.0);
  m += 0.9 * smoothstep(0.30 * h, 0.0, length(gf * vec2(1.0, 0.86))) * step(0.45, h) * smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.7, life);
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    vec2 a = vec2(9.0 + 5.0 * fk, 1.3 + 0.7 * fk);
    vec2 q = uv * a;
    float colId = floor(q.x);
    float ch = hash11(colId * 1.7 + fk * 40.0);
    q.y -= t * (0.16 + 0.12 * ch) + ch * 9.0;
    vec2 id = vec2(colId, floor(q.y));
    vec2 f = vec2(fract(q.x) - 0.5, fract(q.y));
    float n = hash21(id + fk * 11.0);
    float wob = sin(uv.y * 22.0 + n * 20.0) * 0.12 * (0.5 - abs(n - 0.5));
    float x = f.x - (n - 0.5) * 0.5 - wob;
    float fallT = fract(t * (0.13 + 0.06 * n) + n * 7.0);
    float y = 0.12 + 0.76 * smoothstep(0.0, 1.0, fallT + 0.12 * sin(fallT * 18.0));
    vec2 d = vec2(x, (f.y - y) * a.x / a.y);
    float drop = smoothstep(0.30, 0.0, length(d * vec2(1.0, 0.74)));
    float trail = smoothstep(0.11, 0.0, abs(x)) * smoothstep(y, y - 0.05, f.y) * smoothstep(y - 0.60, y - 0.05, f.y);
    float beads = smoothstep(0.16, 0.0, length(vec2(x, fract(f.y * 11.0) - 0.5) * vec2(1.0, 0.35))) * smoothstep(y, y - 0.08, f.y) * smoothstep(y - 0.62, y - 0.1, f.y);
    m += (drop * 1.2 + trail * 0.30 + beads * 0.45) * step(0.32, n);
  }
  return m;
}
vec3 blur9(vec2 uv, float radius){
  vec2 px = radius / uResolution;
  vec3 acc = texture2D(uTexture, uv).rgb * 0.2;
  acc += texture2D(uTexture, uv + vec2( px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, 0.0)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0,  px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(0.0, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + px).rgb * 0.1;
  acc += texture2D(uTexture, uv - px).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(px.x, -px.y)).rgb * 0.1;
  acc += texture2D(uTexture, uv + vec2(-px.x, px.y)).rgb * 0.1;
  return acc;
}
/* Out-of-focus city lights: soft discs in amber, rose and blue. */
vec3 city(vec2 uv, float asp){
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float h1 = hash11(fi * 2.31 + 1.0), h2 = hash11(fi * 5.77 + 4.0), h3 = hash11(fi * 1.13 + 8.0);
    float left = mod(fi, 2.0);
    vec2 c = vec2((left < 0.5 ? h1 * 0.24 : 1.0 - h1 * 0.24) * asp, h2);
    if (fi > 11.0) c = vec2(h1 * asp, fi > 13.5 ? h2 * 0.10 : 1.0 - h2 * 0.09);
    float size = 0.030 + 0.045 * h3;
    float d = length(uv - c) / size;
    vec3 tint = h3 < 0.45 ? vec3(1.0, 0.62, 0.24) : h3 < 0.70 ? vec3(1.0, 0.30, 0.42) : h3 < 0.88 ? vec3(0.30, 0.66, 1.0) : vec3(0.42, 1.0, 0.72);
    float disc = smoothstep(1.0, 0.84, d) * 0.42 + smoothstep(0.22, 0.0, abs(d - 0.90)) * 0.20 + exp(-d * d * 0.5) * 0.16;
    acc += tint * disc * (0.75 + 0.25 * sin(uTime * (0.4 + h1) + fi * 3.0));
  }
  return acc;
}
void main(){
  vec4 base = texture2D(uTexture, vUv);
  float asp = uResolution.x / uResolution.y;
  vec2 uv = vec2(vUv.x * asp, vUv.y);
  vec2 e = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.05, 0.30, min(e.x, e.y * 1.3));
  // The slope of the water bends what is behind it.
  vec2 o = vec2(0.0022, 0.0);
  float w = water(uv, uTime);
  vec2 slope = vec2(water(uv + o.xy, uTime) - w, water(uv + o.yx, uTime) - w);
  float wet = clamp(w, 0.0, 1.0) * edge * uSparkle;
  vec2 bend = slope * 0.10 * edge * uSparkle;
  // Mist on the glass at the sides; a drop wipes it clear.
  float mist = edge * (1.0 - smoothstep(0.05, 0.45, w)) * uFade;
  vec3 sharp = texture2D(uTexture, clamp(vUv - bend, 0.0, 1.0)).rgb;
  vec3 soft = blur9(vUv, 9.0) * 0.55 + blur9(vUv, 22.0) * 0.45;
  vec3 col = mix(sharp, soft, clamp(mist * 1.25, 0.0, 1.0));
  float l = luma(col);
  // An evening grade: teal in the shadows, amber on skin.
  vec3 dusk = mix(col * vec3(0.72, 0.88, 1.06) + vec3(0.0, 0.012, 0.035), col * vec3(1.07, 0.99, 0.87), smoothstep(0.18, 0.66, l));
  col = mix(col, dusk, uContrast);
  col *= 1.0 - 0.40 * edge * uContrast;
  vec3 lights = city(uv - bend * vec2(asp, 1.0) * 1.8, asp);
  col = screenBlend(col, clamp(lights, 0.0, 1.0) * edge * uIntensity);
  // Each drop carries a bright rim on its lit side and a dark one below.
  float lit = clamp((-slope.x - slope.y) * 3.2, -1.0, 1.0);
  col += (max(lit, 0.0) * vec3(0.92, 0.96, 1.0) * 0.85 + min(lit, 0.0) * 0.28) * wet;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`),
    params: [
      { key: 'uSparkle', label: 'Rain', min: 0, max: 1.2, step: 0.05, default: 0.95 },
      { key: 'uIntensity', label: 'City lights', min: 0, max: 1.2, step: 0.05, default: 0.8 },
      { key: 'uFade', label: 'Mist on the glass', min: 0, max: 1, step: 0.05, default: 0.6 },
      { key: 'uContrast', label: 'Evening tone', min: 0, max: 1, step: 0.05, default: 0.6 },
    ],
  },
];

export const SHADER_MAP: Record<string, ShaderDef> = Object.fromEntries(SHADERS.map((s) => [s.id, s]));

/** Effects offered as booth/studio filters (excludes 'none' and special effects). */
export const FILTER_SHADERS: ShaderDef[] = SHADERS.filter((s) => s.id !== 'none' && !s.special);

/**
 * Per-shader default uniform map, built once and frozen. A shader's defaults are
 * constant for its id, but `defaultParams` was called on EVERY rendered frame
 * (StageCanvas' rAF loop) and again inside `draw` — two `Object.fromEntries`
 * allocations plus an array per frame, per runner, forever. The hot path reads
 * this frozen instance directly; `defaultParams` still hands out a fresh copy
 * because its callers store the result on a draft/experience and mutate it.
 */
const DEFAULT_PARAMS_CACHE = new Map<string, Readonly<Record<string, number>>>();

/** The shared, frozen defaults for `shaderId` — never mutate; never allocates
 *  after the first call. Unknown id ⇒ a frozen empty map (same as before). */
export function defaultParamsFrozen(shaderId: string): Readonly<Record<string, number>> {
  const hit = DEFAULT_PARAMS_CACHE.get(shaderId);
  if (hit) return hit;
  const def = SHADER_MAP[shaderId];
  const built = Object.freeze(
    def ? Object.fromEntries(def.params.map((p) => [p.key, p.default])) : {},
  ) as Readonly<Record<string, number>>;
  DEFAULT_PARAMS_CACHE.set(shaderId, built);
  return built;
}

export function defaultParams(shaderId: string): Record<string, number> {
  return { ...defaultParamsFrozen(shaderId) };
}

const UNIFORM_NAMES = [
  'uIntensity', 'uWarmth', 'uContrast', 'uVignette', 'uGrain', 'uBloom', 'uSparkle', 'uFade',
] as const;
type UniformName = (typeof UNIFORM_NAMES)[number];

/** Shared empty override map, so the common `draw(src, id)` call allocates none. */
const NO_PARAMS: Readonly<Record<string, number>> = Object.freeze({});

/**
 * Which video frame the runner's drawing buffer currently holds.
 *
 * The rAF loop runs at display rate (~60Hz) while a camera yields ~30fps, so
 * every other pass re-uploaded and re-shaded a byte-identical video frame. The
 * runner canvas is created with `preserveDrawingBuffer: true`, so the previous
 * output is still there to composite — the shade itself is the only wasted work.
 * Same idea as the detection gate in src/lib/faceDetectClock.ts, and pure for
 * the same reason: the policy is testable in node without WebGL.
 */
export interface ShadeGate {
  /** `video.currentTime` of the frame in the buffer; -1 = nothing usable. */
  time: number;
  /** Shader id that produced it. */
  id: string;
  /** Buffer size it was drawn at. */
  w: number;
  h: number;
}

export function createShadeGate(): ShadeGate {
  return { time: -1, id: '', w: 0, h: 0 };
}

/**
 * May the buffer be composited again instead of re-shaded?
 *
 * Only when the video clock, the shader and the buffer size all match. A
 * non-finite or non-positive `time` means "no usable video clock" (the element
 * has not started, or the browser froze the clock) and never reuses — going
 * stale is far worse than one redundant shade, exactly as the detect gate's
 * watchdog reasons.
 */
export function canReuseShade(
  gate: ShadeGate, time: number, id: string, w: number, h: number,
): boolean {
  if (!Number.isFinite(time) || time <= 0) return false;
  return gate.time === time && gate.id === id && gate.w === w && gate.h === h;
}

/** Record that the buffer now holds `time`/`id` at `w`x`h`. */
export function markShaded(gate: ShadeGate, time: number, id: string, w: number, h: number): void {
  gate.time = Number.isFinite(time) ? time : -1;
  gate.id = id;
  gate.w = w;
  gate.h = h;
}

/** The shade failed or the buffer is no longer trustworthy — force a redraw. */
export function invalidateShadeGate(gate: ShadeGate): void {
  gate.time = -1;
}

/**
 * Renders source frames through a shader to an internal canvas.
 * Reuse one instance for live preview; call draw() per frame.
 */
/**
 * Centered cover-crop rect: the sub-rect of a srcW×srcH source that fills a
 * destination of aspect `dstAspect` (w/h) without stretching — the same crop
 * StageCanvas.coverFit and CSS object-cover perform. Pure, node-testable.
 */
export function coverCropRect(
  srcW: number,
  srcH: number,
  dstAspect: number,
): { sx: number; sy: number; sw: number; sh: number } {
  let sw = srcW, sh = srcH, sx = 0, sy = 0;
  const srcA = srcW / srcH;
  if (srcA > dstAspect) { sw = srcH * dstAspect; sx = (srcW - sw) / 2; }
  else if (srcA < dstAspect) { sh = srcW / dstAspect; sy = (srcH - sh) / 2; }
  return { sx, sy, sw, sh };
}

/**
 * A linked program plus every location it needs, resolved ONCE at compile time.
 * `getUniformLocation` is a string lookup into the linked program; `draw` did
 * eleven of them on every frame for a set that cannot change after linking.
 */
interface CompiledShader {
  program: WebGLProgram;
  aPos: number;
  uTexture: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uniforms: Record<UniformName, WebGLUniformLocation | null>;
}

export class ShaderRunner {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private programs = new Map<string, CompiledShader>();
  private buffer: WebGLBuffer | null = null;
  private texture: WebGLTexture | null = null;
  private cropCanvas: HTMLCanvasElement | null = null;
  private start = performance.now();
  /** Set by dispose(); makes every later call a no-op instead of a throw. */
  private disposed = false;

  constructor(width = 1080, height = 1920) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.gl =
      (this.canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true }) as WebGLRenderingContext) ||
      (this.canvas.getContext('experimental-webgl') as WebGLRenderingContext) ||
      null;
    if (this.gl) this.init();
  }

  get available() {
    return !!this.gl;
  }

  /**
   * Assigning `canvas.width`/`height` resets the drawing buffer and the GL
   * state EVEN WHEN THE VALUE IS UNCHANGED (HTML spec: the setter always
   * reallocates). StageCanvas calls this once per rendered frame with the same
   * constants, so every frame threw away a 1080x1920 buffer to allocate an
   * identical one. Only a real size change may touch the attributes.
   */
  resize(width: number, height: number) {
    if (this.disposed) return;
    const canvas = this.canvas;
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    this.gl?.viewport(0, 0, width, height);
  }

  /**
   * Restart the `uTime` origin. Callers that used to construct a throw-away
   * runner per capture got `uTime ~= 0` in every shot for free; reusing one
   * runner keeps that guarantee explicit instead of drifting with the session.
   */
  resetClock() {
    this.start = performance.now();
  }

  private init() {
    const gl = this.gl!;
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  private compile(def: ShaderDef): CompiledShader | null {
    const gl = this.gl!;
    const cached = this.programs.get(def.id);
    if (cached) return cached;
    // A LOST context (iOS caps live WebGL contexts per page and drops the
    // oldest) answers createShader/createProgram with null, and passing that
    // null to shaderSource THROWS — seen on real iPhones in client_errors
    // ("Argument 1 ('shader') to WebGLRenderingContext.shaderSource must be an
    // instance of WebGLShader"). Return null like a compile failure does, and
    // cache nothing, so a restored context can compile on a later call.
    const vs = gl.createShader(gl.VERTEX_SHADER);
    if (!vs) return null;
    gl.shaderSource(vs, VERTEX);
    gl.compileShader(vs);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (!fs) return null;
    gl.shaderSource(fs, def.fragment);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      console.error(`[shaders] ${def.id} compile error:`, gl.getShaderInfoLog(fs));
      return null;
    }
    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(`[shaders] ${def.id} link error:`, gl.getProgramInfoLog(prog));
      return null;
    }
    // Locations are fixed once the program is linked — resolve them all here so
    // the per-frame path does zero string lookups.
    const uniforms = {} as Record<UniformName, WebGLUniformLocation | null>;
    for (const name of UNIFORM_NAMES) uniforms[name] = gl.getUniformLocation(prog, name);
    const compiled: CompiledShader = {
      program: prog,
      aPos: gl.getAttribLocation(prog, 'aPos'),
      uTexture: gl.getUniformLocation(prog, 'uTexture'),
      uTime: gl.getUniformLocation(prog, 'uTime'),
      uResolution: gl.getUniformLocation(prog, 'uResolution'),
      uniforms,
    };
    this.programs.set(def.id, compiled);
    return compiled;
  }

  /**
   * Draw `source` through shader `shaderId`. Returns the runner canvas (or null
   * if WebGL is unavailable / source not ready). drawImage it onto your target.
   * `paramOverrides` lets callers animate uniforms (e.g. uFade for the dissolve).
   */
  draw(
    source: TexImageSource,
    shaderId: string,
    params: Readonly<Record<string, number>> = NO_PARAMS,
    _legacyFlip?: boolean, // accepted for backward-compat; flipping is handled by callers
  ): HTMLCanvasElement | null {
    void _legacyFlip;
    const gl = this.gl;
    if (!gl) return null;
    const def = SHADER_MAP[shaderId] ?? SHADER_MAP['none'];
    const shader = this.compile(def);
    if (!shader) return null;

    gl.useProgram(shader.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(shader.aPos);
    gl.vertexAttribPointer(shader.aPos, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.aspectCropped(source));
    } catch {
      return null; // source not decodable yet
    }
    gl.uniform1i(shader.uTexture, 0);
    gl.uniform1f(shader.uTime, (performance.now() - this.start) / 1000);
    gl.uniform2f(shader.uResolution, this.canvas.width, this.canvas.height);

    // Was `{ ...defaultParams(id), ...params }` — two objects per frame. The
    // `in` test keeps the spread's exact semantics: a key PRESENT on `params`
    // wins even when its value is undefined (and then falls to 0), which a
    // bare `??` chain would silently resolve to the default instead.
    const defaults = defaultParamsFrozen(def.id);
    for (const name of UNIFORM_NAMES) {
      const l = shader.uniforms[name];
      if (!l) continue;
      const v = name in params ? params[name] : defaults[name];
      gl.uniform1f(l, v ?? 0);
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  /**
   * The vertex/fragment pipeline maps the full texture onto the full canvas,
   * so a source whose aspect differs from the canvas would be STRETCHED (the
   * "zoomed and distorted" live-filter view — camera feeds are 4:3/16:9, the
   * stage is 9:16). Center-crop mismatched sources onto a scratch canvas first
   * so every caller (studio 2D filter, preview, booth) shows the exact same
   * cover-fit framing as the raw video. Equal-aspect sources (e.g. the capture
   * dissolve, fed an already-9:16 canvas) pass through untouched.
   */
  private aspectCropped(source: TexImageSource): TexImageSource {
    let sw = 0, sh = 0;
    if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
      sw = source.videoWidth; sh = source.videoHeight;
    } else if ('width' in source && 'height' in source) {
      sw = Number(source.width); sh = Number(source.height);
    }
    if (!sw || !sh) return source;
    if (source instanceof ImageData) return source; // not drawImage-able; no caller passes one
    const dstA = this.canvas.width / this.canvas.height;
    if (Math.abs(sw / sh - dstA) < 0.01) return source;
    const { sx, sy, sw: cw, sh: ch } = coverCropRect(sw, sh, dstA);
    if (!this.cropCanvas) this.cropCanvas = document.createElement('canvas');
    if (this.cropCanvas.width !== this.canvas.width || this.cropCanvas.height !== this.canvas.height) {
      this.cropCanvas.width = this.canvas.width;
      this.cropCanvas.height = this.canvas.height;
    }
    const ctx = this.cropCanvas.getContext('2d');
    if (!ctx) return source;
    ctx.drawImage(source as CanvasImageSource, sx, sy, cw, ch, 0, 0, this.cropCanvas.width, this.cropCanvas.height);
    return this.cropCanvas;
  }

  /**
   * Release EVERYTHING, including the WebGL context itself.
   *
   * Deleting the program/texture/buffer frees GPU objects but leaves the
   * context alive until GC eventually collects the canvas — and mobile Safari
   * caps the number of LIVE contexts per page (older ones get force-lost). The
   * booth already holds 2-3, and `capturePhoto` used to mint another on every
   * shutter press, so a busy guest could silently kill the preview's context.
   * `WEBGL_lose_context.loseContext()` gives it back immediately.
   *
   * After this the runner is inert, not broken: `available` is false, `draw`
   * returns null and `resize` is a no-op, so a caller holding a stale reference
   * degrades instead of throwing.
   */
  dispose() {
    this.disposed = true;
    const gl = this.gl;
    if (!gl) return;
    this.programs.forEach((s) => gl.deleteProgram(s.program));
    this.programs.clear();
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    this.texture = null;
    this.buffer = null;
    this.cropCanvas = null;
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      /* extension unavailable — the deletes above are still the best we can do */
    }
    this.gl = null;
  }
}
