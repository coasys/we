/**
 * The two expression functions a space's own hue is drawn and chosen with: `seededCover(id, hue)`
 * draws it, and `hueOf(colour)` turns what a colour picker gives into one.
 */
import { seededCover, seededHue } from '@we/design-utils';
import { getFunction } from '@we/expressions';
import { beforeAll, describe, expect, it } from 'vitest';

import { defineRendererFunctions } from '../src/rendererFunctions';

const call = (name: string, ...args: unknown[]) => getFunction(name)!.impl(args, { context: {}, stores: {} });

beforeAll(() => defineRendererFunctions());

describe('seededCover in an expression', () => {
  it('takes a hue as its second argument', () => {
    expect(call('seededCover', 'space-1', 200)).toBe(seededCover('space-1', 200));
    expect(call('seededCover', 'space-1', 200)).not.toBe(seededCover('space-1'));
  });

  it('draws the id’s own cover with no hue, or a hue that is not a number', () => {
    const today = seededCover('space-1');
    expect(call('seededCover', 'space-1')).toBe(today);
    expect(call('seededCover', 'space-1', undefined)).toBe(today);
    expect(call('seededCover', 'space-1', '')).toBe(today);
    expect(call('seededCover', 'space-1', '200')).toBe(today);
  });

  it('still draws nothing for a seed that is not text', () => {
    expect(call('seededCover', undefined, 200)).toBe('');
  });
});

describe('hueOf in an expression', () => {
  it('reads a palette name, and a CSS colour', () => {
    expect(call('hueOf', 'teal')).toBe(185);
    expect(call('hueOf', '#ff0000')).toBe(29);
    expect(call('hueOf', 'oklch(0.7 0.15 145)')).toBe(145);
  });

  it('gives neutral, a grey and anything else no hue', () => {
    expect(call('hueOf', 'neutral')).toBeUndefined();
    expect(call('hueOf', '#777777')).toBeUndefined();
    expect(call('hueOf', undefined)).toBeUndefined();
  });
});

describe('seededHue in an expression', () => {
  it('is the hue an id wears with none chosen, and nothing for a seed that is not text', () => {
    expect(call('seededHue', 'space-1')).toBe(seededHue('space-1'));
    expect(call('seededHue', undefined)).toBeUndefined();
    expect(call('seededHue', '')).toBeUndefined();
  });
});
