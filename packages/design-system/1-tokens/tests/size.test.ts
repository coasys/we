import { describe, expect, it } from 'vitest';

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
