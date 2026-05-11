import { describe, expect, it } from 'vitest';
import { getShaderDefinition, shaderRegistry } from './registry';

describe('shader registry', () => {
  it('ships the required greyscale dither shader', () => {
    const shader = getShaderDefinition('greyscale-dither');

    expect(shader.label).toBe('Greyscale Dither');
    expect(shader.fragmentSource).toContain('bayer4');
  });

  it('falls back to the primary shader for unknown ids', () => {
    expect(getShaderDefinition('missing')).toBe(shaderRegistry[0]);
  });

  it('includes additional creator shaders', () => {
    expect(getShaderDefinition('mosaic-halftone').fragmentSource).toContain('bayer4');
    expect(getShaderDefinition('silhouette-noise').fragmentSource).toContain('random');
  });
});
