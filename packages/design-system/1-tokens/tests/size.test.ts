import { describe, expect, it } from 'vitest';

import { fontWeight, WEIGHT_ALIASES } from '../src/font';
import { AVATAR_SIZE_ALIASES, avatarSize, isSizeStep, size, SIZE_ALIASES } from '../src/size';

describe('size names and steps', () => {
  it('gives each name the length of the step it stands for', () => {
    for (const [name, step] of Object.entries(SIZE_ALIASES)) expect(size[name as keyof typeof size]).toBe(size[step]);
    for (const [name, step] of Object.entries(AVATAR_SIZE_ALIASES))
      expect(avatarSize[name as keyof typeof avatarSize]).toBe(size[step]);
  });

  it('makes each step 4px per 100', () => {
    for (const [step, length] of Object.entries(size)) {
      if (!isSizeStep(step)) continue;
      expect(parseFloat(length) * 16).toBeCloseTo(Number(step) / 25);
    }
  });
});

describe('weight names and steps', () => {
  it('gives each weight name the weight of the step it stands for', () => {
    for (const [name, step] of Object.entries(WEIGHT_ALIASES))
      expect(fontWeight[name as keyof typeof fontWeight]).toBe(fontWeight[step]);
  });
});

describe('opacity steps', () => {
  it('names each opacity in thousandths, every 0.05, and reads a theme first', async () => {
    const { opacity } = await import('../src/opacity');
    const { THEME_DERIVED_VARIABLES } = await import('../src/themeInputs');
    for (const [step, value] of Object.entries(opacity)) {
      expect(Number(value)).toBeCloseTo(Number(step) / 1000);
      expect(THEME_DERIVED_VARIABLES[`--we-opacity-${step}`]).toBe(`var(--we-theme-opacity-${step}, ${value})`);
    }
    expect(Object.keys(opacity)).toHaveLength(19);
  });
});
