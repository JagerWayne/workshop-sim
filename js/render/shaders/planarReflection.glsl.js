// Overlay for a horizontal mirror (bench top). Samples the mirrored-pass target through the mirror camera,
// and blends with Fresnel so grazing angles read as a mirror.
// Ends with colorspace_fragment because the target holds linear values and the canvas expects output space.

export const REFLECT_VERT = /* glsl */ `
uniform mat4 uTextureMatrix;
varying vec3 vWorld;
varying vec4 vMirror;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vMirror = uTextureMatrix * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const REFLECT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tReflect;
uniform vec3 uCamPos;
uniform float uStrength;
varying vec3 vWorld;
varying vec4 vMirror;

void main() {
  vec3 N = vec3(0.0, 1.0, 0.0); // flat: ripples on a painted bench showed as hatching
  vec3 V = normalize(uCamPos - vWorld);
  float fresnel = .04 + .96 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  vec3 refl = texture2DProj(tReflect, vMirror).rgb;
  // the floor keeps a faint mirror visible at top-down angles, where Fresnel is near zero
  float a = clamp(uStrength * (.35 + fresnel), 0.0, 1.0);
  gl_FragColor = vec4(refl, a);
  #include <colorspace_fragment>
}
`;
