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

  it('names the room the design keeps restating by its job, on two readings or more', () => {
    const spaced = pickTokens({
      ...reading,
      gaps: [
        { across: false, gap: 4, lines: true, icon: false },
        { across: false, gap: 4, lines: true, icon: false },
        { across: true, gap: 6, lines: false, icon: true },
        { across: true, gap: 6, lines: false, icon: true },
        // Rows and columns alike: the closer of the two commonest is related, the looser peers.
        { across: true, gap: 12, lines: false, icon: false },
        { across: false, gap: 12, lines: false, icon: false },
        { across: false, gap: 16, lines: false, icon: false },
        { across: true, gap: 16, lines: false, icon: false },
        { across: false, gap: 16, lines: false, icon: false },
        // Once is one place's habit: not taken.
        { across: false, gap: 40, lines: false, icon: false },
      ],
      insets: [
        { kind: 'item', x: 14, y: 10, even: true, fill: null },
        { kind: 'item', x: 14, y: 10, even: true, fill: null },
        { kind: 'bar', x: 24, y: 12, even: true, fill: null },
        { kind: 'bar', x: 24, y: 12, even: true, fill: null },
        { kind: 'gutter', x: 32, y: 0, even: true, fill: null },
        { kind: 'gutter', x: 32, y: 0, even: true, fill: null },
        { kind: 'box', x: 20, y: 20, even: true, fill: 'rgb(28, 30, 36)' },
        { kind: 'box', x: 20, y: 20, even: true, fill: 'rgb(28, 30, 36)' },
        // A filled box that is not the surface is some other thing's inset.
        { kind: 'box', x: 8, y: 8, even: true, fill: 'rgb(99, 102, 241)' },
        { kind: 'box', x: 8, y: 8, even: true, fill: 'rgb(99, 102, 241)' },
      ],
    });
    expect(spaced.tokens).toMatchObject({
      '--we-theme-lines-gap': '4px',
      '--we-theme-tight-gap': '6px',
      '--we-theme-related-gap': '12px',
      '--we-theme-peers-gap': '16px',
      '--we-theme-surface-padding': '20px',
      '--we-theme-item-padding-x': '14px',
      '--we-theme-item-padding-y': '10px',
      '--we-theme-bar-padding-x': '24px',
      '--we-theme-bar-padding-y': '12px',
      '--we-theme-gutter': '32px',
    });
    expect(spaced.report.find((line: string) => line.startsWith('column gaps'))).toContain('40px (1)');
  });

  it('takes no family from a design that shows each spacing once', () => {
    const once = pickTokens({
      ...reading,
      gaps: [
        { across: true, gap: 12, lines: false, icon: false },
        // One recurring value could be either related or peers: not taken.
        { across: true, gap: 16, lines: false, icon: false },
        { across: false, gap: 16, lines: false, icon: false },
      ],
      insets: [],
    });
    expect(Object.keys(once.tokens).filter((k) => /gap|padding|gutter/.test(k))).toEqual([]);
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

  it('ranks text by how far it stands from the page, not by how much of it there is', () => {
    const quietLead = {
      ...reading,
      words: [
        // A long muted lead paragraph and a short bright headline: the headline is the text.
        { colour: 'rgb(150, 152, 160)', chars: 600, family: 'Inter, sans-serif', size: '20px', weight: '400' },
        { colour: 'rgb(235, 235, 240)', chars: 80, family: 'Inter, sans-serif', size: '64px', weight: '400' },
        // Words on a fill of their own (a light sidebar) are some other role's, and only reported.
        {
          colour: 'rgb(20, 20, 20)',
          ground: 'rgb(240, 240, 240)',
          chars: 900,
          family: 'Inter',
          size: '14px',
          weight: '400',
        },
      ],
    };
    const { tokens, report } = pickTokens(quietLead);
    expect(tokens['--we-role-text']).toBe('rgb(235, 235, 240)');
    expect(tokens['--we-role-text-muted']).toBe('rgb(150, 152, 160)');
    expect(tokens['--we-role-text-faint']).toBeUndefined();
    expect(report.join('\n')).toContain('rgb(20, 20, 20) on rgb(240, 240, 240)');
  });

  it("takes the border from rules and cards, not from a control's outline", () => {
    const outlined = {
      ...reading,
      borders: [
        { colour: 'rgb(159, 176, 166)', width: '1px', control: true },
        { colour: 'rgb(159, 176, 166)', width: '1px', control: true },
        { colour: 'rgb(38, 48, 44)', width: '1px', control: false },
      ],
    };
    expect(pickTokens(outlined).tokens['--we-role-border']).toBe('rgb(38, 48, 44)');
  });

  it('finds the accent in a design with no coloured button, from its hued fills', () => {
    const badgesOnly = {
      ...reading,
      controls: [{ fill: 'rgb(40, 42, 50)', text: 'rgb(235, 235, 240)', radius: '8px', height: 36 }],
      fills: [
        ...reading.fills.filter((f) => f.colour !== 'rgb(99, 102, 241)'),
        // A pale tint is the accent's soft fill, not the accent.
        { colour: 'rgb(251, 230, 220)', area: 9000, radius: '50%', bordered: false },
        { colour: 'rgb(217, 101, 59)', area: 800, radius: '999px', bordered: false },
      ],
      words: [
        ...reading.words,
        {
          colour: 'rgb(255, 255, 255)',
          ground: 'rgb(217, 101, 59)',
          chars: 2,
          family: 'Inter',
          size: '12px',
          weight: '600',
        },
      ],
    };
    const { tokens } = pickTokens(badgesOnly);
    expect(tokens['--we-role-accent']).toBe('rgb(217, 101, 59)');
    expect(tokens['--we-role-on-accent']).toBe('rgb(255, 255, 255)');
  });
});
