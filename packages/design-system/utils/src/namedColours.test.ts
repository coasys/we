import { describe, expect, it } from 'vitest';

import { colorValueCss } from './colorValue';
import { gradientColours, parseBorder, resolveRing, tokenVar } from './index';
import { colourWords, isNamedColourShape, namedColourProblem, roleValueCss } from './namedColours';

describe("a theme's own colours, as a template names them", () => {
  it("reads a name no role has as the theme's colour, wherever a colour is read", () => {
    expect(tokenVar('color', 'gutter')).toBe('var(--we-role-gutter)');
    expect(tokenVar('color', 'text-strong')).toBe('var(--we-role-text-strong)');
    expect(parseBorder('1px solid gutter')).toBe('var(--we-border-width, 1px) solid var(--we-role-gutter)');
    expect(colorValueCss('wash', '')).toBe('var(--we-role-wash)');
  });

  it('leaves the built-in roles, ramp steps and CSS colours as they were', () => {
    expect(tokenVar('color', 'surface-sunken')).toBe('var(--we-role-surface-sunken)');
    expect(tokenVar('color', 'accent-500')).toBe('var(--we-color-accent-500)');
    expect(tokenVar('color', 'white')).toBe('var(--we-color-white)');
    expect(tokenVar('color', 'transparent')).toBe('transparent');
    expect(isNamedColourShape('navy')).toBe(false);
    expect(isNamedColourShape('teal-400')).toBe(false);
    expect(isNamedColourShape('gradient-headline')).toBe(false);
    expect(isNamedColourShape('ui-200')).toBe(false);
  });

  it("names the theme's colour in a gradient, a ring and a shadow, and nothing CSS already reads", () => {
    expect(gradientColours('linear-gradient(to right, wash 10%, teal-400, transparent)')).toBe(
      'linear-gradient(to right, var(--we-role-wash) 10%, var(--we-color-teal-400), transparent)',
    );
    expect(gradientColours('radial-gradient(circle at 70% 0%, accent-soft, #abc123 70%)')).toBe(
      'radial-gradient(circle at 70% 0%, var(--we-role-accent-soft), #abc123 70%)',
    );
    expect(gradientColours('linear-gradient(in oklch longer hue, red, navy)')).toBe(
      'linear-gradient(in oklch longer hue, red, navy)',
    );
    expect(resolveRing('0 3px 0 accent')).toBe('0 3px 0 var(--we-role-accent)');
    expect(resolveRing('inset 0 0 0 1px gutter')).toBe('inset 0 0 0 1px var(--we-role-gutter)');
    expect(resolveRing('0 0 0 3px rgba(199, 58, 58, 0.12)')).toBe('0 0 0 3px rgba(199, 58, 58, 0.12)');
    expect(tokenVar('shadow', '0 1px 2px wash')).toBe('0 1px 2px var(--we-role-wash)');
    expect(colourWords('0 0 0 2px var(--we-role-border)')).toBe('0 0 0 2px var(--we-role-border)');
  });
});

describe("a theme's own colours, as the theme writes them", () => {
  const named = new Set(['gutter', 'wash']);

  it('takes a literal, a ramp position or another role, either spelling', () => {
    expect(roleValueCss('#2e2848', named)).toBe('#2e2848');
    expect(roleValueCss('accent-50', named)).toBe('var(--we-color-accent-50)');
    expect(roleValueCss('textMuted', named)).toBe('var(--we-role-text-muted)');
    expect(roleValueCss('text-muted', named)).toBe('var(--we-role-text-muted)');
    expect(roleValueCss('gutter', named)).toBe('var(--we-role-gutter)');
  });

  it('passes through what a pin could always say', () => {
    expect(roleValueCss('var(--we-role-page)', named)).toBe('var(--we-role-page)');
    expect(roleValueCss('oklch(53% 0.18 266)', named)).toBe('oklch(53% 0.18 266)');
    expect(roleValueCss('white', named)).toBe('white');
    expect(roleValueCss('red', named)).toBe('red');
  });

  it('refuses a name a template could not write', () => {
    expect(namedColourProblem('textStrong')).toBeUndefined();
    expect(namedColourProblem('gutter')).toBeUndefined();
    expect(namedColourProblem('navy')).toMatch(/CSS already has/);
    expect(namedColourProblem('teal-400')).toMatch(/ramp position/);
    expect(namedColourProblem('gradient-x')).toMatch(/gradient-/);
    expect(namedColourProblem('2tone')).toMatch(/not a name/);
  });
});
