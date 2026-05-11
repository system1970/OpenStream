import type { ShaderDefinition } from '../types';

const passthroughFragment = `
precision mediump float;
uniform sampler2D u_texture;
varying vec2 v_texCoord;

void main() {
  gl_FragColor = texture2D(u_texture, v_texCoord);
}
`;

const ditherFragment = `
precision mediump float;
uniform sampler2D u_texture;
uniform float u_pixelSize;
uniform float u_contrast;
uniform vec2 u_resolution;
varying vec2 v_texCoord;

float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int i = y * 4 + x;
  if (i == 0) return 0.0 / 16.0;
  if (i == 1) return 8.0 / 16.0;
  if (i == 2) return 2.0 / 16.0;
  if (i == 3) return 10.0 / 16.0;
  if (i == 4) return 12.0 / 16.0;
  if (i == 5) return 4.0 / 16.0;
  if (i == 6) return 14.0 / 16.0;
  if (i == 7) return 6.0 / 16.0;
  if (i == 8) return 3.0 / 16.0;
  if (i == 9) return 11.0 / 16.0;
  if (i == 10) return 1.0 / 16.0;
  if (i == 11) return 9.0 / 16.0;
  if (i == 12) return 15.0 / 16.0;
  if (i == 13) return 7.0 / 16.0;
  if (i == 14) return 13.0 / 16.0;
  return 5.0 / 16.0;
}

void main() {
  vec2 pixelated = floor(v_texCoord * u_resolution / u_pixelSize) * u_pixelSize / u_resolution;
  vec4 color = texture2D(u_texture, pixelated);
  float grey = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  grey = clamp((grey - 0.5) * u_contrast + 0.5, 0.0, 1.0);
  float threshold = bayer4(gl_FragCoord.xy / max(u_pixelSize, 1.0));
  float dithered = grey > threshold ? 1.0 : 0.0;
  gl_FragColor = vec4(vec3(dithered), color.a);
}
`;

const mosaicHalftoneFragment = `
precision mediump float;
uniform sampler2D u_texture;
uniform float u_blockSize;
uniform float u_levels;
uniform float u_halftoneStrength;
uniform vec2 u_resolution;
varying vec2 v_texCoord;

float bayer4(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  int i = y * 4 + x;
  if (i == 0) return 0.0 / 16.0;
  if (i == 1) return 8.0 / 16.0;
  if (i == 2) return 2.0 / 16.0;
  if (i == 3) return 10.0 / 16.0;
  if (i == 4) return 12.0 / 16.0;
  if (i == 5) return 4.0 / 16.0;
  if (i == 6) return 14.0 / 16.0;
  if (i == 7) return 6.0 / 16.0;
  if (i == 8) return 3.0 / 16.0;
  if (i == 9) return 11.0 / 16.0;
  if (i == 10) return 1.0 / 16.0;
  if (i == 11) return 9.0 / 16.0;
  if (i == 12) return 15.0 / 16.0;
  if (i == 13) return 7.0 / 16.0;
  if (i == 14) return 13.0 / 16.0;
  return 5.0 / 16.0;
}

void main() {
  vec2 blockUv = floor(v_texCoord * u_resolution / u_blockSize) * u_blockSize / u_resolution;
  vec4 color = texture2D(u_texture, blockUv);
  float grey = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  float levels = max(u_levels, 2.0);
  grey = floor(grey * levels) / (levels - 1.0);
  float threshold = bayer4(gl_FragCoord.xy / max(u_blockSize * 0.5, 1.0));
  float ink = grey > threshold ? 1.0 : 0.0;
  vec3 poster = vec3(grey);
  vec3 halftone = vec3(ink);
  gl_FragColor = vec4(mix(poster, halftone, u_halftoneStrength), color.a);
}
`;

const silhouetteNoiseFragment = `
precision mediump float;
uniform sampler2D u_texture;
uniform float u_edgeStrength;
uniform float u_threshold;
uniform float u_noiseAmount;
uniform vec2 u_resolution;
varying vec2 v_texCoord;

float random(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 px = 1.0 / u_resolution;
  float center = dot(texture2D(u_texture, v_texCoord).rgb, vec3(0.299, 0.587, 0.114));
  float left = dot(texture2D(u_texture, v_texCoord - vec2(px.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
  float right = dot(texture2D(u_texture, v_texCoord + vec2(px.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
  float up = dot(texture2D(u_texture, v_texCoord - vec2(0.0, px.y)).rgb, vec3(0.299, 0.587, 0.114));
  float down = dot(texture2D(u_texture, v_texCoord + vec2(0.0, px.y)).rgb, vec3(0.299, 0.587, 0.114));
  float edge = abs(left - right) + abs(up - down);
  float silhouette = center > u_threshold ? 1.0 : 0.0;
  float grain = random(floor(gl_FragCoord.xy / 3.0));
  float value = max(silhouette * 0.74, smoothstep(0.05, 0.32, edge * u_edgeStrength));
  value = mix(value, grain, u_noiseAmount);
  gl_FragColor = vec4(vec3(value), 1.0);
}
`;

export const shaderRegistry: ShaderDefinition[] = [
  {
    id: 'greyscale-dither',
    label: 'Greyscale Dither',
    fragmentSource: ditherFragment,
    uniforms: {
      pixelSize: { label: 'Pixel Size', min: 1, max: 12, step: 1, defaultValue: 3 },
      contrast: { label: 'Contrast', min: 0.5, max: 2.5, step: 0.01, defaultValue: 1.08 },
    },
  },
  {
    id: 'mosaic-halftone',
    label: 'Mosaic Halftone',
    fragmentSource: mosaicHalftoneFragment,
    uniforms: {
      blockSize: { label: 'Block Size', min: 6, max: 42, step: 1, defaultValue: 18 },
      levels: { label: 'Levels', min: 2, max: 8, step: 1, defaultValue: 3 },
      halftoneStrength: { label: 'Halftone', min: 0, max: 1, step: 0.01, defaultValue: 0.88 },
    },
  },
  {
    id: 'silhouette-noise',
    label: 'Silhouette Noise',
    fragmentSource: silhouetteNoiseFragment,
    uniforms: {
      edgeStrength: { label: 'Edges', min: 1, max: 12, step: 0.1, defaultValue: 6.5 },
      threshold: { label: 'Silhouette', min: 0.1, max: 0.9, step: 0.01, defaultValue: 0.46 },
      noiseAmount: { label: 'Noise', min: 0, max: 0.7, step: 0.01, defaultValue: 0.22 },
    },
  },
  {
    id: 'passthrough',
    label: 'Passthrough',
    fragmentSource: passthroughFragment,
    uniforms: {},
  },
];

export function getShaderDefinition(id: string): ShaderDefinition {
  return shaderRegistry.find((shader) => shader.id === id) ?? shaderRegistry[0];
}
