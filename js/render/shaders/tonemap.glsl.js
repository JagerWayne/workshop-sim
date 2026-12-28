// GLSL ES 3.00 sources for js/render/tonemap.js (THREE.RawShaderMaterial).
//
// Uniforms: tSrc (linear HDR), uExposure (2^EV), uContrast, uSaturation,
//           uVignette (0..1), uAspect (viewport w/h), uDither (0 or 1).
// Output: sRGB-encoded, 8-bit-ready colour in the bound framebuffer.

export const TONEMAP_VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// The ACES matrices and RRT/ODT fit are copied from three's ACESFilmicToneMapping so that
// the output matches a ShaderMaterial using renderer.toneMapping = ACESFilmicToneMapping.
// The `/ 0.6` below is three's own normalisation, which makes exposure 1.0 mean the same thing.
export const TONEMAP_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D tSrc;
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uVignette;
uniform float uAspect;
uniform float uDither;

const mat3 ACESInputMat = mat3(
  vec3(0.59719, 0.07600, 0.02840),
  vec3(0.35458, 0.90834, 0.13383),
  vec3(0.04823, 0.01566, 0.83777)
);
const mat3 ACESOutputMat = mat3(
  vec3( 1.60475, -0.10208, -0.00327),
  vec3(-0.53108,  1.10813, -0.07276),
  vec3(-0.07367, -0.00605,  1.07602)
);

vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

vec3 acesFilmic(vec3 c) {
  c = ACESInputMat * c;
  c = RRTAndODTFit(c);
  c = ACESOutputMat * c;
  return clamp(c, 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

// Triangular-PDF noise (sum of two hashes) so the 1/255 dither has no mean shift.
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec3 c = texture(tSrc, vUv).rgb * uExposure / 0.6;
  c = acesFilmic(c);

  c = linearToSRGB(c);
  // contrast after encoding: around 0.5 in linear light it would push every shadow to black
  c = (c - 0.5) * uContrast + 0.5;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, uSaturation);

  vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
  float r = length(d) / length(vec2(uAspect * 0.5, 0.5));
  c *= 1.0 - uVignette * smoothstep(0.5, 1.0, r);

  c = clamp(c, 0.0, 1.0);

  float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 17.0) - 1.0;
  c += n * uDither / 255.0;

  fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
