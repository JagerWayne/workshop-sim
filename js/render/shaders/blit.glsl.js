// HDR-to-canvas copy with the sRGB transfer curve and no tone curve. Used for the heatmap (its colours must
// match the legend exactly) and when tone mapping is off. uOrigin/uSize map the viewport onto the source.
export const BLIT_VERT = `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const BLIT_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tSrc;
uniform vec2 uOrigin;
uniform vec2 uSize;
out vec4 outColor;
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec3 c = texture(tSrc, (gl_FragCoord.xy - uOrigin) / uSize).rgb;
  outColor = vec4(toSRGB(max(c, vec3(0.0))), 1.0);
}
`;
