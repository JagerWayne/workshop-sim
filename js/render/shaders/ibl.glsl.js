// GLSL for the procedural sky seen through the environment room's window.
// Output is linear HDR, captured by PMREMGenerator.fromScene from the room origin,
// so the view direction is the world position of the fragment (the room is centred on 0).
// Rayleigh and Mie terms with an analytic air-mass; constants were hand-tuned, not fitted to measured data.

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

export const SKY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uExposure;
uniform float uHaze;
varying vec3 vDir;
const float PI = 3.14159265;
// relative Rayleigh coefficients per RGB channel: blue scatters most, which gives the blue sky
const vec3 BETA_R = vec3(.0058, .0135, .0331);
float phaseR(float c) { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
float phaseM(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}
void main() {
  vec3 d = normalize(vDir);
  if (d.y < 0.0) { gl_FragColor = vec4(vec3(.08, .075, .07) * uExposure, 1.0); return; }
  float c = clamp(dot(d, uSunDir), -1.0, 1.0);
  float airMass = 1.0 / (d.y + .1);
  vec3 beta = BETA_R + uHaze;
  // path saturates toward the horizon, so the sky brightens and whitens there
  vec3 layer = (1.0 - exp(-beta * airMass * 40.0));
  vec3 sky = (BETA_R * phaseR(c) + uHaze * phaseM(c, .76)) / beta * layer * 2.0;
  float disc = smoothstep(.9994, .9998, c) * 40.0;
  gl_FragColor = vec4((sky + disc * vec3(1.0, .93, .8)) * uExposure, 1.0);
}
`;
