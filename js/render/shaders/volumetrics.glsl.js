// GLSL for js/render/volumetrics.js. Three.js ShaderMaterial, WebGL2, GLSL ES 3.00 via three's prefix.

// Fullscreen triangle: no matrices needed, position.xy is already clip space.
export const VOL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// Half-res single-scattering march through the lamp's spot cone.
// Output: rgb = in-scattered light (linear, HDR), a = scene distance from the camera
// (used by the composite pass for depth-aware upsampling).
export const VOL_RAYMARCH_FRAG = /* glsl */ `
precision highp float;
precision highp int;
#define PI 3.14159265
uniform sampler2D tDepth;
uniform sampler2D tShadow;
uniform mat4 uInvViewProj;
uniform mat4 uLampShadow;
uniform vec3 uCamPos;
uniform vec3 uLampPos;
uniform vec3 uLampDir;
uniform vec3 uLampColor;
uniform float uCosOuter;
uniform float uCosInner;
uniform float uDecay;
uniform float uRange;
uniform float uDensity;
uniform float uG;
uniform float uFar;
uniform float uUseShadow;
uniform float uShadowBias;
uniform int uSteps;
varying vec2 vUv;

// three.js packs shadow depth into RGBA8 (packDepthToRGBA); this is the inverse.
float unpackDepth(vec4 v) {
  return dot(v, vec4(255.0 / 256.0, 255.0 / 65536.0, 255.0 / 16777216.0, 1.0 / 16777216.0));
}

// interleaved gradient noise: per-pixel jitter of the march start, no banding
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  float d = texture2D(tDepth, vUv).x;
  // d == 1 is the cleared background: it reconstructs onto the far plane, so clamp to uFar
  vec4 wp = uInvViewProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 p = wp.xyz / wp.w;
  vec3 toP = p - uCamPos;
  float sceneDist = min(length(toP), uFar);
  vec3 rd = toP / max(length(toP), 1e-6);

  // only march inside the lamp's range sphere: beyond it the cone has no light
  vec3 oc = uCamPos - uLampPos;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - uRange * uRange;
  float disc = b * b - c;
  if (disc <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, sceneDist); return; }
  float sq = sqrt(disc);
  float t0 = max(-b - sq, 0.0);
  float t1 = min(-b + sq, sceneDist);
  if (t1 <= t0) { gl_FragColor = vec4(0.0, 0.0, 0.0, sceneDist); return; }

  float stepLen = (t1 - t0) / float(uSteps);
  float jitter = ign(gl_FragCoord.xy);

  // Henyey-Greenstein; light travels along uLampDir, viewer looks back along -rd
  float cs = -dot(rd, uLampDir);
  float denom = 1.0 + uG * uG - 2.0 * uG * cs;
  float phase = (1.0 - uG * uG) / (4.0 * PI * denom * sqrt(denom));

  float T = 1.0;
  float acc = 0.0;
  float stepT = exp(-uDensity * stepLen);
  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= uSteps) break;
    float ti = t0 + stepLen * (float(i) + jitter);
    vec3 q = uCamPos + rd * ti;
    vec3 lv = q - uLampPos;
    float dl = max(length(lv), 1e-3);
    float spot = smoothstep(uCosOuter, uCosInner, dot(lv / dl, uLampDir));
    if (spot > 0.0) {
      // clamp near the lamp: 1/d^decay would blow up inside the housing
      float fall = spot * clamp(1.0 - dl / uRange, 0.0, 1.0) / max(pow(dl, uDecay), 1.0);
      float vis = 1.0;
      if (uUseShadow > 0.5) {
        vec4 sc = uLampShadow * vec4(q, 1.0);
        vec3 s = sc.xyz / sc.w;
        if (s.x >= 0.0 && s.x <= 1.0 && s.y >= 0.0 && s.y <= 1.0 && s.z <= 1.0) {
          vis = step(s.z + uShadowBias, unpackDepth(texture2D(tShadow, s.xy)));
        }
      }
      acc += fall * vis * T;
    }
    T *= stepT;
  }

  vec3 L = uLampColor * phase * uDensity * stepLen * acc;
  gl_FragColor = vec4(L, sceneDist);
}`;

// Depth-aware upsample of the half-res scattering onto the full-res HDR target.
// Blended additively by the caller (ONE, ONE on rgb; alpha untouched).
export const VOL_COMPOSITE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tVol;
uniform sampler2D tDepth;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec2 uVolSize;
uniform float uFar;
varying vec2 vUv;

float sceneDist(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 wp = uInvViewProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return min(length(wp.xyz / wp.w - uCamPos), uFar);
}

// weight = bilinear * depth similarity; the 0.01 floor keeps bilinear as the fallback at edges
void tap(vec2 uv, float bw, float dF, inout vec3 sum, inout float wsum) {
  vec4 s = texture2D(tVol, uv);
  float rel = abs(s.a - dF) / max(dF, 1e-3);
  float w = bw * (0.01 + exp(-rel * 40.0));
  sum += s.rgb * w;
  wsum += w;
}

void main() {
  float dF = sceneDist(vUv);
  vec2 p = vUv * uVolSize - 0.5;
  vec2 f = fract(p);
  vec2 base = (floor(p) + 0.5) / uVolSize;
  vec2 texel = 1.0 / uVolSize;
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  tap(base, (1.0 - f.x) * (1.0 - f.y), dF, sum, wsum);
  tap(base + vec2(texel.x, 0.0), f.x * (1.0 - f.y), dF, sum, wsum);
  tap(base + vec2(0.0, texel.y), (1.0 - f.x) * f.y, dF, sum, wsum);
  tap(base + texel, f.x * f.y, dF, sum, wsum);
  gl_FragColor = vec4(sum / max(wsum, 1e-6), 0.0);
}`;
