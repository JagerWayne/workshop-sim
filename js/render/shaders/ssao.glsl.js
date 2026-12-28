// SSAO shaders (GLSL 300 es). Input: a half-res view-normal + depth prepass.
export const SSAO_VERT = `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// Hemisphere kernel rotated per pixel by a tiled 4x4 noise texture; occluders are compared in view space.
export const SSAO_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tNoise;
uniform vec2 uSize;
uniform mat4 uProj;
uniform mat4 uInvProj;
uniform float uRadius;
uniform float uBias;
uniform vec3 uKernel[16];
out vec4 outColor;

// textureLod: these lookups sit inside loops with varying coordinates, where implicit derivatives are undefined
vec3 viewPos(vec2 uv) {
  float d = textureLod(tDepth, uv, 0.0).r;
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return v.xyz / v.w;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (texture(tDepth, uv).r >= 1.0) { outColor = vec4(1.0); return; } // sky: nothing to occlude
  vec3 P = viewPos(uv);
  vec3 N = normalize(texture(tNormal, uv).xyz * 2.0 - 1.0);
  vec3 r = texture(tNoise, gl_FragCoord.xy / 4.0).xyz * 2.0 - 1.0;
  vec3 T = normalize(r - N * dot(r, N));
  mat3 TBN = mat3(T, cross(N, T), N);
  float occ = 0.0;
  for (int i = 0; i < 16; i++) {
    vec3 S = P + TBN * uKernel[i] * uRadius;
    vec4 c = uProj * vec4(S, 1.0);
    float sceneZ = viewPos(c.xy / c.w * 0.5 + 0.5).z;
    // a sample counts only when the surface in front of it is close, so far walls do not darken nearby corners
    float range = smoothstep(0.0, 1.0, uRadius / max(abs(P.z - sceneZ), 1e-4));
    occ += (sceneZ >= S.z + uBias ? 1.0 : 0.0) * range;
  }
  outColor = vec4(vec3(1.0 - occ / 16.0), 1.0);
}
`;

// Depth-aware 4x4 box blur: a neighbour across a depth edge gets no weight, so halos stay out.
export const SSAO_BLUR_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tAO;
uniform sampler2D tDepth;
uniform vec2 uSize;
uniform mat4 uInvProj;
out vec4 outColor;

float linZ(vec2 uv) {
  float d = textureLod(tDepth, uv, 0.0).r;
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return (v / v.w).z;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float z0 = linZ(uv), sum = 0.0, wsum = 0.0;
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec2 o = vec2(float(x), float(y)) / uSize;
    float w = abs(linZ(uv + o) - z0) < 0.05 * abs(z0) + 0.02 ? 1.0 : 0.0;
    sum += textureLod(tAO, uv + o, 0.0).r * w;
    wsum += w;
  }
  outColor = vec4(vec3(wsum > 0.0 ? sum / wsum : texture(tAO, uv).r), 1.0);
}
`;
