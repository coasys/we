import { describe, expect, it } from 'vitest';

import type { ThemeOverrides } from './overrides';
import { THEME_PRESETS } from './presets';
import { themeProblems } from './themeProblems';

const paths = (theme: ThemeOverrides) => themeProblems(theme).map((p) => p.path);

describe('themeProblems', () => {
  it('takes a gradient by any name, and refuses a name it cannot draw or a value that is no gradient', () => {
    expect(themeProblems({ gradients: { headline: 'linear-gradient(90deg, teal-400, accent)' } })).toEqual([]);
    expect(themeProblems({ gradients: { Headline: 'linear-gradient(red, blue)' } }).map((p) => p.path)).toEqual([
      'gradients.Headline',
    ]);
    expect(themeProblems({ gradients: { brand: '#f00' } }).map((p) => p.path)).toEqual(['gradients.brand']);
  });

  it('finds nothing in a theme that is all roles, colours, steps and gradients', () => {
    expect(
      themeProblems({
        components: {
          button: { fill: 'accent', text: '#fff', radius: 'control', shadow: 'sm', hover: { fill: 'accent-hover' } },
          card: { glass: '12px' },
          // Rounded on the side away from its rule: one to four corners, as CSS writes them.
          blockquote: { radius: '0 8px 8px 0' },
          badge: { fill: 'gradient-accent', variants: { soft: { fill: 'radial-gradient(circle, red, blue)' } } },
          switch: { parts: { thumb: { fill: 'rgb(255 255 255)' }, track: { selected: { fill: 'success' } } } },
        },
        typeStyles: { label: { color: 'text-muted' } },
        scales: { space: { '400': '15px' }, fontSize: { '600': 'clamp(18px, 2vw + 1rem, 28px)' } },
        surfaceImages: { page: 'radial-gradient(circle, red, transparent)' },
        scrollbar: { thumb: 'border-strong', radius: 'pill' },
      }),
    ).toEqual([]);
  });

  it("takes a gradient for a part's fill, which the part paints as its background", () => {
    expect(
      themeProblems({
        components: {
          'progress-bar': { parts: { fill: { fill: 'gradient-accent' } } },
          switch: { parts: { track: { selected: { fill: 'linear-gradient(90deg, red, blue)' } } } },
        },
      }),
    ).toEqual([]);
  });

  it("refuses a gradient for a part's text, and for a fill that is a colour stop", () => {
    const problems = themeProblems({
      components: {
        checkbox: { parts: { check: { text: 'gradient-accent' } } },
        slider: { parts: { track: { fill: 'gradient-accent' } } },
      },
    });
    expect(problems.map((p) => p.path)).toEqual([
      'components.checkbox.parts.check.text',
      'components.slider.parts.track.fill',
    ]);
    expect(problems[1].problem).toContain('colour stop');
  });

  // `red` and `lime` would be fine: the palette's hues are roles.
  it('finds a colour word that names no role, wherever a colour goes', () => {
    expect(
      paths({
        components: {
          button: { fill: 'crimson', hover: { text: 'blue-ish' }, variants: { soft: { border: 'grey' } } },
          switch: { parts: { thumb: { fill: 'white' }, track: { selected: { fill: 'chartreuse' } } } },
        },
        typeStyles: { label: { color: 'muted' } },
        scrollbar: { thumb: 'smoke' },
      }),
    ).toEqual([
      'components.button.fill',
      'components.button.hover.text',
      'components.button.variants.soft.border',
      'components.switch.parts.thumb.fill',
      'components.switch.parts.track.selected.fill',
      'typeStyles.label.color',
      'scrollbar.thumb',
    ]);
  });

  it('finds a step the writer would drop, an image that would fetch, and a radius or shadow that is nothing', () => {
    expect(
      paths({
        scales: { space: { '400': '15' }, fontWeight: { '600': 'heavy' } },
        surfaceImages: { page: 'url(https://example.com/p.png)' },
        components: { card: { radius: 'roundish', shadow: 'soft' } },
        // Not a step the type allows, as a theme written in JSON might say anyway.
        motion: { durations: { '250': '200ms' } as Record<string, string> },
      }),
    ).toEqual(
      expect.arrayContaining([
        'scales.space.400',
        'scales.fontWeight.600',
        'surfaceImages.page',
        'components.card.radius',
        'components.card.shadow',
        'motion.durations.250',
      ]),
    );
  });

  it("checks a variant's sizes and parts, and finds them where nothing reads them", () => {
    const theme: ThemeOverrides = {
      components: {
        card: { variants: { today: { sizes: { sm: { padding: '6px', fill: 'nowhere' } } } } },
        switch: { variants: { compact: { parts: { thumb: { width: '10px', fill: 'nowhere' } } } } },
        button: { variants: { soft: { sizes: { sm: { padding: '4px' } } } } },
        slider: { variants: { thin: { parts: { track: { fill: 'accent' } } } } },
      },
    };
    expect(paths(theme).sort()).toEqual(
      [
        'components.button.variants.soft.sizes',
        'components.card.variants.today.sizes.sm.fill',
        'components.slider.variants.thin.parts',
        'components.switch.variants.compact.parts.thumb.fill',
      ].sort(),
    );
  });

  it('finds nothing in any built-in theme', () => {
    for (const [name, preset] of Object.entries(THEME_PRESETS)) {
      expect(themeProblems(preset as ThemeOverrides), name).toEqual([]);
      for (const side of ['light', 'dark'] as const) {
        const sideTheme = (preset as ThemeOverrides)[side];
        if (sideTheme) expect(themeProblems(sideTheme), `${name}.${side}`).toEqual([]);
      }
    }
  });
});
