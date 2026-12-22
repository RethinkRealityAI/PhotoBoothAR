/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Scenes, part 4: the shaders (GLSL ES 3.00). Every pass is one full-screen
 * triangle. `vUv` runs 0..1 with v UP in the canvas; camera and mask textures
 * are uploaded top row first, so they are read at (u, 1 - v).
 */

export const VERT = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }`;

const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o;
`;

const NOISE = `
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
`;

/**
 * The 256 mask to a clean edge: every pixel asks its neighbours in the mask
 * which side they are on, and listens most to those of its own colour, so the
 * edge follows the hair and shoulders in the full picture instead of the
 * mask's coarse steps.
 */
export const REFINE = `${HEAD}
uniform sampler2D uCam, uMask; uniform vec2 uCrop0, uCrop1;
vec3 cam(vec2 p){ return texture(uCam, mix(uCrop0, uCrop1, p)).rgb; }
void main(){
  vec2 p = vec2(vUv.x, 1. - vUv.y);
  vec3 c = cam(p);
  float m0 = texture(uMask, p).r;
  float sum = 0., w = 0.;
  const vec2 px = vec2(1. / 256.);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 q = p + vec2(float(x), float(y)) * px * 1.35;
    vec3 d = cam(q) - c;
    float k = exp(-dot(d, d) * 55. - float(x * x + y * y) * .16);
    sum += texture(uMask, q).r * k; w += k;
  }
  float m = sum / max(w, 1e-4);
  // Fully inside or outside stays put; only the band between is redrawn.
  m = mix(m, m0, smoothstep(.42, .5, abs(m0 - .5)));
  o = vec4(vec3(smoothstep(.26, .64, m)), 1.);
}`;

/** One direction of a 9-tap gaussian. */
export const BLUR = `${HEAD}
uniform sampler2D uTex; uniform vec2 uDir;
void main(){
  vec4 s = texture(uTex, vUv) * .2270;
  s += (texture(uTex, vUv + uDir * 1.385) + texture(uTex, vUv - uDir * 1.385)) * .3162;
  s += (texture(uTex, vUv + uDir * 3.231) + texture(uTex, vUv - uDir * 3.231)) * .0703;
  o = s;
}`;

/** The room without the guest, premultiplied, so blurring it never smears them into it. */
export const ROOM = `${HEAD}
uniform sampler2D uCam, uAlpha; uniform vec2 uCrop0, uCrop1;
void main(){
  float a = 1. - texture(uAlpha, vUv).r; a = a * a + .012;
  o = vec4(texture(uCam, mix(uCrop0, uCrop1, vec2(vUv.x, 1. - vUv.y))).rgb * a, a);
}`;

/** A real place, looked at the way the phone is held. */
export const WORLD = `${HEAD}
uniform sampler2D uWorld; uniform mat3 uAim; uniform vec2 uTan;
uniform float uHeading, uSpan, uVSpan, uFlip, uLod, uFull;
const float PI = 3.14159265;
void main(){
  vec2 n = vUv * 2. - 1.;
  vec3 d = normalize(uAim * vec3(n * uTan, -1.));
  float lon = atan(d.x, -d.z) * uFlip, lat = asin(clamp(d.y, -1., 1.));
  vec2 uv = vec2(uHeading + lon / uSpan, .5 - lat / uVSpan);
  if (uFull > .5) uv.y = clamp(uv.y, .002, .998);
  // Explicit derivatives: a wrap in longitude must not read the smallest mip.
  vec2 dx = vec2(uTan.x * 2. / uSpan, 0.) * dFdx(vUv.x), dy = vec2(0., uTan.y * 2. / uVSpan) * dFdy(vUv.y);
  float k = exp2(uLod);
  vec3 c = textureGrad(uWorld, uv, dx * k, dy * k).rgb;
  // A lens's gentle falloff ties the place to a camera picture.
  c *= 1. - .16 * dot(n, n) * .5;
  o = vec4(c, 1.);
}`;

/** Fireworks: rings of sparks, each found by folding the angle, so a burst costs three rings, not sixty sparks. */
const FIREWORKS = `
vec3 burst(vec2 p, vec2 c, float t, float seed, vec3 col){
  if (t < 0. || t > 1.) return vec3(0.);
  vec2 d = p - c; d.y += t * t * .16;
  float r = length(d), a = atan(d.y, d.x);
  float open = 1. - pow(1. - t, 3.);
  float fade = pow(1. - t, 1.4);
  vec3 s = vec3(0.);
  for (int k = 0; k < 3; k++) {
    float n = 13. + float(k) * 7. + floor(seed * 5.);
    float sec = 6.28318 / n, id = floor(a / sec + float(k) * .37 + seed * 9.);
    float ca = (id + .5 - float(k) * .37 - seed * 9.) * sec;
    float R = open * (.13 + .1 * float(k)) * (.8 + .4 * h11(id + seed * 71. + float(k) * 13.));
    vec2 q = d - R * vec2(cos(ca), sin(ca));
    float along = clamp((R - r) / max(R * .5, 1e-3), 0., 1.);
    float spark = 1.6e-5 / (dot(q, q) + 1.4e-5);
    // the trail each spark leaves on its way out
    float off = abs(sin(a - ca)) * r;
    float tail = exp(-off * off * 9000.) * step(r, R) * pow(1. - along, 2.) * .5;
    float tw = .65 + .35 * sin(t * 60. + id * 9.);
    s += mix(col, vec3(1.), spark * .7) * (spark * tw + tail);
  }
  s += col * exp(-r * r * 220.) * pow(1. - t, 9.) * 2.;
  return s * fade;
}`;

/** The room behind the guest. uMood: 0 blur, 1 colour pop, 2 aura, 3 name, 4 fireworks, 5 only dimmed (Motion Trail). */
export const MOOD = `${HEAD}
uniform sampler2D uCam, uRoom, uAlpha, uGlow, uText;
uniform vec2 uCrop0, uCrop1; uniform float uTime, uAspect, uFlip; uniform int uMood;
uniform vec3 uA, uB;
${NOISE}
${FIREWORKS}
vec3 cam(){ return texture(uCam, mix(uCrop0, uCrop1, vec2(vUv.x, 1. - vUv.y))).rgb; }
vec3 room(){ vec4 r = texture(uRoom, vUv); return r.rgb / max(r.a, 1e-4); }
float luma(vec3 c){ return dot(c, vec3(.299, .587, .114)); }
void main(){
  vec2 p = vec2((vUv.x - .5) * uAspect, vUv.y);
  vec3 soft = room(), c;
  float near = 1. - texture(uAlpha, vUv).r;
  if (uMood == 0) {                       // blur
    c = soft; c += pow(max(soft - .55, 0.), vec3(1.4)) * .8;
  } else if (uMood == 1) {                // colour pop
    float l = luma(cam()); l = mix(l, l * l * (3. - 2. * l), .55);
    c = vec3(l) * vec3(.97, .99, 1.03) * .92;
  } else {
    float l = luma(soft);
    vec3 deep = mix(uB, uA, vUv.y) * .10 + vec3(.012, .014, .03);
    c = deep + soft * vec3(.34, .36, .46) * (.35 + .65 * l);
    vec2 g = texture(uGlow, vUv).rg;
    if (uMood == 2) {                     // aura
      float wide = g.g, tight = g.r;
      float t = uTime;
      float wave = .5 + .5 * sin(vUv.y * 9. - t * 2.6 + sin(vUv.x * 7. + t) * 1.3);
      vec3 hue = mix(uA, uB, wave);
      float line = smoothstep(.10, .34, tight) * near;
      c += hue * wide * near * 1.35;
      c += mix(hue, vec3(1.), .45) * line * (1.1 + .25 * sin(t * 5.));
      float ring = fract(t * .55);        // a pulse that leaves the body
      c += hue * exp(-pow((wide - (1. - ring) * .62) * 13., 2.)) * (1. - ring) * near * .9;
    } else if (uMood == 3) {              // name in lights
      vec2 q = vec2((vUv.x - .5) * uFlip, vUv.y - .775);
      vec2 tuv = vec2(q.x / .94 + .5, .5 - q.y / (.94 * uAspect * .5));
      vec4 t = vec4(0.);
      if (tuv.x > 0. && tuv.x < 1. && tuv.y > 0. && tuv.y < 1.) t = texture(uText, tuv);
      float buzz = .93 + .07 * sin(uTime * 41.) * step(.93, h11(floor(uTime * 7.)));
      float on = smoothstep(0., .7, uTime) * buzz;
      c += uA * .30 * exp(-dot(q, q) * 9.) * on;
      c += uB * .16 * exp(-pow(vUv.y - .1, 2.) * 40.) * on;
      c = c * (1. - t.a * .35 * on) + t.rgb * on;
    } else if (uMood == 4) {              // fireworks
      for (int i = 0; i < 5; i++) {
        float f = float(i), life = 1.7 + h11(f + 3.) * .8;
        float at = uTime / life + h11(f * 7. + 1.), n = floor(at);
        vec2 r = h22(vec2(f * 13. + 5., n));
        vec2 at0 = vec2((r.x - .5) * uAspect * .95, .56 + r.y * .36);
        vec3 col = mix(uA, uB, step(.5, h11(n + f * 5.)));
        col = mix(col, vec3(1., .86, .6), step(.7, h11(n * 3. + f)));
        float t = fract(at);
        c += burst(p, at0, t, h11(n + f * 31.), col);
        c += col * .10 * pow(1. - t, 3.) * exp(-dot(p - at0, p - at0) * 5.);
      }
    }
  }
  o = vec4(c, 1.);
}`;

/** The guest, lit by where they now stand. Premultiplied. */
export const PERSON = `${HEAD}
uniform sampler2D uCam, uAlpha, uGlow, uBack; uniform vec2 uCrop0, uCrop1;
uniform vec3 uTint; uniform float uGain, uWrap;
void main(){
  float a = texture(uAlpha, vUv).r;
  vec3 c = texture(uCam, mix(uCrop0, uCrop1, vec2(vUv.x, 1. - vUv.y))).rgb;
  c = pow(c, vec3(1.02)) * uTint * uGain;
  // Light from behind spills over the edges, strongest where the back is bright.
  float edge = 1. - smoothstep(.45, .98, texture(uGlow, vUv).r);
  vec3 back = texture(uBack, vUv).rgb;
  c = 1. - (1. - clamp(c, 0., 1.)) * (1. - back * edge * uWrap);
  o = vec4(c * a, a);
}`;

/** The guest's cut-out alone (a copy to keep). The picture's sides fade: a shoulder cut by the frame must not show a straight edge. */
export const CUTOUT = `${HEAD}
uniform sampler2D uCam, uAlpha; uniform vec2 uCrop0, uCrop1;
void main(){
  float a = texture(uAlpha, vUv).r;
  a *= smoothstep(0., .07, vUv.x) * smoothstep(0., .07, 1. - vUv.x);
  o = vec4(texture(uCam, mix(uCrop0, uCrop1, vec2(vUv.x, 1. - vUv.y))).rgb * a, a);
}`;

/** A kept copy, standing on the bottom edge at its own size. uFlat > 0 paints it in one colour (Motion Trail). */
export const COPY = `${HEAD}
uniform sampler2D uTex, uBack; uniform vec2 uAt; uniform float uScale, uTurn, uGain, uAlphaK, uFlat;
uniform vec3 uTint, uInk;
void main(){
  vec2 q = vec2((vUv.x - .5 - uAt.x) / uScale * uTurn + .5, (vUv.y - uAt.y) / uScale);
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) { o = vec4(0.); return; }
  vec4 t = texture(uTex, q);
  vec3 c = t.rgb * uTint * uGain;
  float l = dot(t.rgb, vec3(.299, .587, .114));
  c = mix(c, uInk * (l * 1.1 + .28 * t.a), uFlat);
  vec3 back = texture(uBack, vUv).rgb;
  c = mix(c, back * t.a, (1. - uFlat) * .10);
  o = vec4(c, t.a) * uAlphaK;
}`;

/** What drifts past in front: 1 snow, 2 gold dust, 3 confetti, 4 petals. Premultiplied. */
export const FRONT = `${HEAD}
uniform float uTime, uAspect; uniform int uKind; uniform vec3 uA, uB;
${NOISE}
void main(){
  vec4 s = vec4(0.);
  // The nearest, biggest pieces keep to the edges: none may cover a face.
  float edge = smoothstep(.75, 1.15, length((vUv - vec2(.5, .52)) / vec2(.44, .40)));
  for (int i = 0; i < 4; i++) {
    float f = float(i), depth = f / 3.;                 // 0 = far, 1 = close
    float n = uKind == 2 ? mix(9., 4., depth) : mix(8., 2.6, depth);
    float fall = uKind == 1 ? mix(.035, .10, depth) : uKind == 2 ? -.018 - .012 * f : mix(.07, .17, depth);
    vec2 p = vec2((vUv.x - .5) * uAspect, vUv.y + uTime * fall);
    p.x += sin(uTime * (.4 + .1 * f) + vUv.y * 3. + f * 2.) * .02 * (1. + f);
    vec2 g = p * n + f * 17.3, id = floor(g), q = fract(g) - .5;
    vec2 r = h22(id + f * 41.);
    float here = step(uKind == 2 ? .35 : .42, h21(id * 1.7 + f));
    if (uKind != 2) here *= mix(1., edge, smoothstep(.2, .6, depth));
    q -= (r - .5) * .5;
    float ph = r.x * 6.28 + uTime * (1. + r.y * 2.);
    if (uKind == 1) {
      float soft = mix(.35, .8, depth), R = mix(.05, .15, depth) * (.6 + .6 * r.y);
      float a = smoothstep(R, R * (1. - soft), length(q)) * here * mix(.75, .5, depth);
      s = mix(s, vec4(vec3(.97, .98, 1.), 1.), a);
    } else if (uKind == 2) {
      float tw = pow(.5 + .5 * sin(ph * 1.6), 3.);
      float d = dot(q, q), a = (.0007 / (d + .0009) + .10 * exp(-d * 90.) * depth) * here * tw;
      a *= smoothstep(.5, .3, max(abs(q.x), abs(q.y)));
      s.rgb += vec3(1., .82, .5) * a * .8;               // light only: no alpha
    } else {
      float ca = cos(ph), sa = sin(ph); q = mat2(ca, -sa, sa, ca) * q;
      float flip = abs(cos(ph * 1.7));
      vec3 col = r.x < .4 ? uA : r.x < .75 ? uB : vec3(1., .93, .8);
      float a;
      if (uKind == 3) { vec2 b = abs(q / vec2(.075, .05 * flip + .006)); a = 1. - smoothstep(.85, 1.1, max(b.x, b.y)); }
      else { col = mix(vec3(1., .74, .80), vec3(1., .93, .93), r.y); vec2 b = q / vec2(.11, .06 * flip + .015); a = 1. - smoothstep(.7, 1.05, length(b) + b.x * .25); }
      a *= here * mix(1., .8, depth);
      s = mix(s, vec4(col * (.72 + .4 * flip), 1.), a);
    }
  }
  o = s;
}`;

export const PLAIN = `${HEAD}
uniform sampler2D uTex; void main(){ o = texture(uTex, vUv); }`;

export const PACK = `${HEAD}
uniform sampler2D uTex, uWide; void main(){ o = vec4(texture(uTex, vUv).r, texture(uWide, vUv).r, 0., 1.); }`;
