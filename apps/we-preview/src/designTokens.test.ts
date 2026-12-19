import { describe, expect, it } from 'vitest';

// @ts-expect-error -- a plain script module beside the shoot and measure scripts, without types
import { describeColour, pickTokens, tokensCss } from '../scripts/designTokens.mjs';

const reading = {
  body: { fill: 'rgb(16, 18, 22)', family: 'Inter, sans-serif', size: '15px' },
  fills: [
    { colour: 'rgb(28, 30, 36)', area: 90000, radius: '12px', bordered: false },
    { colour: 'rgb(40, 42, 50)', area: 2000, radius: '0px', bordered: false },
    { colour: 'rgb(99, 102, 241)', area: 1500, radius: '8px', bordered: false },
  ],
  words: [
    { colour: 'rgb(235, 235, 240)', chars: 400, family: 'Inter, sans-serif', size: '15px', weight: '400' },
    { colour: 'rgb(150, 152, 160)', chars: 120, family: 'Inter, sans-serif', size: '13px', weight: '400' },
  ],
  borders: [{ colour: 'rgb(50, 52, 60)', width: '1px' }],
  controls: [
    { fill: 'rgb(99, 102, 241)', text: 'rgb(255, 255, 255)', radius: '8px', height: 36 },
    { fill: 'rgb(40, 42, 50)', text: 'rgb(235, 235, 240)', radius: '8px', height: 36 },
  ],
  fields: [{ radius: '6px', border: 'rgb(50, 52, 60)', fill: null }],
  shadows: [],
  headings: ['Inter, sans-serif'],
  code: ['"JetBrains Mono", monospace'],
};

describe('a draft theme measured from a design', () => {
  const picked = pickTokens(reading);

  it('names each value by what it is used for', () => {
    expect(picked.scheme).toBe('dark');
    expect(picked.tokens).toEqual({
      '--we-role-page': 'rgb(16, 18, 22)',
      '--we-role-surface': 'rgb(28, 30, 36)',
      '--we-role-text': 'rgb(235, 235, 240)',
      '--we-role-text-muted': 'rgb(150, 152, 160)',
      // The hued button, not the grey one.
      '--we-role-accent': 'rgb(99, 102, 241)',
      '--we-role-on-accent': 'rgb(255, 255, 255)',
      '--we-role-border': 'rgb(50, 52, 60)',
      '--we-font-family': 'Inter, sans-serif',
      '--we-font-mono': '"JetBrains Mono", monospace',
      '--we-theme-surface-radius': '12px',
      '--we-theme-control-radius': '8px',
      '--we-theme-input-radius': '6px',
    });
  });

  it('writes them as a stylesheet the tokens reader takes', () => {
    const css = tokensCss(picked, 'design.html');
    expect(css).toContain('color-scheme: dark;');
    expect(css).toContain('--we-role-accent: rgb(99, 102, 241);');
  });

  it('tells a hue from a grey in the forms computed style gives', () => {
    expect(describeColour('rgb(99, 102, 241)').hued).toBe(true);
    expect(describeColour('rgb(40, 42, 50)').hued).toBe(false);
    expect(describeColour('oklch(0.6 0.2 260)')).toEqual({ lightness: 0.6, hued: true });
  });
});
