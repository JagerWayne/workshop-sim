// Overlay for a horizontal mirror (bench top). Samples the mirrored-pass target at screen UVs,
// bent by a static ripple normal, and blends with Fresnel so grazing angles read as a mirror.
// Ends with colorspace_fragment because the target holds linear values and the canvas expects output space.

export const REFLECT_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const REFLECT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tReflect;
uniform vec2 uResolution;
uniform vec3 uCamPos;
uniform float uStrength;
uniform float uDistortion;
varying vec3 vWorld;

// ripples from world xz only, so no texture fetch is spent on the normal
vec3 perturbNormal(vec2 p) {
  vec2 r = vec2(
    sin(p.x * 9.0 + p.y * 4.0) + .5 * sin(p.x * 23.0 - p.y * 17.0),
    cos(p.y * 7.0 - p.x * 5.0) + .5 * cos(p.x * 19.0 + p.y * 13.0));
  return normalize(vec3(r.x * .15, 1.0, r.y * .15));
}

void main() {
  vec3 N = perturbNormal(vWorld.xz);
  vec3 V = normalize(uCamPos - vWorld);
  float fresnel = .04 + .96 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  vec2 uv = gl_FragCoord.xy / uResolution + N.xz * uDistortion;
  vec3 refl = texture2D(tReflect, uv).rgb;
  // the floor keeps a faint mirror visible at top-down angles, where Fresnel is near zero
  float a = clamp(uStrength * (.35 + fresnel), 0.0, 1.0);
  gl_FragColor = vec4(refl, a);
  #include <colorspace_fragment>
}
`;
