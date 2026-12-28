// GLSL ES 3.00 sources for js/render/bloom.js. Used with THREE.RawShaderMaterial
// and glslVersion: THREE.GLSL3, which makes three emit `#version 300 es` first;
// a hand-written #version line would land after three's #define header and fail.
//
// Pass uniforms (all passes share BLOOM_VERT):
//   prefilter / downsample: tSrc, uTexel (1 / tSrc size), [uThreshold, uKnee for prefilter]
//   upsample:               tSrc, uTexel (1 / tSrc size)   (written additively)
//   composite:              tScene, tBloom, uIntensity
// Why 4 taps at +-0.5 texel: at half resolution that is an exact 2x2 box filter,
// so each downsample level averages exactly the texels it covers.

export const BLOOM_VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const HEAD = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D tSrc;
uniform vec2 uTexel;
`;

export const BLOOM_PREFILTER_FRAG = HEAD + /* glsl */ `
uniform float uThreshold;
uniform float uKnee;

// Karis weight: stops a single hot pixel from dominating the first mip (fireflies).
float karis(vec3 c) {
  return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)));
}

// Soft knee: ramps in over [threshold - knee, threshold + knee] so there's no hard edge.
vec3 softThreshold(vec3 c) {
  float lum = max(max(c.r, c.g), c.b);
  float rq = clamp(lum - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  rq = rq * rq / (4.0 * uKnee + 1e-5);
  float w = max(rq, lum - uThreshold) / max(lum, 1e-5);
  return c * max(w, 0.0);
}

void main() {
  vec2 o = uTexel * 0.5;
  vec3 a = texture(tSrc, vUv + vec2(-o.x, -o.y)).rgb;
  vec3 b = texture(tSrc, vUv + vec2( o.x, -o.y)).rgb;
  vec3 c = texture(tSrc, vUv + vec2(-o.x,  o.y)).rgb;
  vec3 d = texture(tSrc, vUv + vec2( o.x,  o.y)).rgb;
  float wa = karis(a), wb = karis(b), wc = karis(c), wd = karis(d);
  vec3 s = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
  fragColor = vec4(softThreshold(s), 1.0);
}`;

export const BLOOM_DOWN_FRAG = HEAD + /* glsl */ `
void main() {
  vec2 o = uTexel * 0.5;
  vec3 s = texture(tSrc, vUv + vec2(-o.x, -o.y)).rgb
         + texture(tSrc, vUv + vec2( o.x, -o.y)).rgb
         + texture(tSrc, vUv + vec2(-o.x,  o.y)).rgb
         + texture(tSrc, vUv + vec2( o.x,  o.y)).rgb;
  fragColor = vec4(s * 0.25, 1.0);
}`;

// 3x3 tent. Runs with additive blending, so it accumulates into the coarser-to-finer mip
// instead of overwriting it; fragment alpha must stay 1 since AdditiveBlending multiplies by it.
export const BLOOM_UP_FRAG = HEAD + /* glsl */ `
void main() {
  vec2 t = uTexel;
  vec3 s = texture(tSrc, vUv).rgb * 4.0;
  s += (texture(tSrc, vUv + vec2(-t.x, 0.0)).rgb + texture(tSrc, vUv + vec2(t.x, 0.0)).rgb
      + texture(tSrc, vUv + vec2(0.0, -t.y)).rgb + texture(tSrc, vUv + vec2(0.0, t.y)).rgb) * 2.0;
  s += texture(tSrc, vUv + vec2(-t.x, -t.y)).rgb + texture(tSrc, vUv + vec2(t.x, -t.y)).rgb
     + texture(tSrc, vUv + vec2(-t.x,  t.y)).rgb + texture(tSrc, vUv + vec2(t.x,  t.y)).rgb;
  fragColor = vec4(s / 16.0, 1.0);
}`;

export const BLOOM_COMPOSITE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uIntensity;
void main() {
  vec3 s = texture(tScene, vUv).rgb;
  vec3 b = texture(tBloom, vUv).rgb;
  fragColor = vec4(s + b * uIntensity, 1.0);
}`;
