/**
 * What a theme's type roles and component overrides become.
 *
 * Each is a variable a component's chain reads; the chains themselves are pinned in the primitives'
 * tests. These pin the spellings: a token name becomes its variable, a role its role, a raw value
 * passes through, and a variant gets the double dash that keeps it apart from a component's name.
 */
import { GLOW_SHADOW } from '@we/tokens';
import { describe, expect, it } from 'vitest';

import { writeScales } from './componentStyles';
import type { ThemeOverrides } from './overrides';
import { fillStateDeltas, stateDelta, themeParametersToStyle } from './themeStyles';

describe('typeStyles', () => {
  it('writes each key a role sets, resolving token names', () => {
    const style = themeParametersToStyle({
      typeStyles: {
        heading: { weight: 300, letterSpacing: 'tight', family: "'Bricolage', serif", color: 'accent-text' },
        overline: { textTransform: 'uppercase', lineHeight: 'snug' },
      },
    });
    expect(style['--we-type-heading-weight']).toBe('var(--we-font-weight-300)');
    expect(style['--we-type-heading-letter-spacing']).toBe('var(--we-letter-spacing-tight)');
    expect(style['--we-type-heading-family']).toBe("'Bricolage', serif");
    expect(style['--we-type-heading-color']).toBe('var(--we-role-accent-text)');
    expect(style['--we-type-overline-text-transform']).toBe('uppercase');
    expect(style['--we-type-overline-line-height']).toBe('var(--we-line-height-snug)');
  });

  // The token `normal` is WE's 1.5; a design's CSS `normal` is the face's own leading, `'font'`.
  it("writes 'font' as the face's own leading, and 'normal' as the token", () => {
    const style = themeParametersToStyle({
      typeStyles: { body: { lineHeight: 'font' }, title: { lineHeight: 'normal' } },
    });
    expect(style['--we-type-body-line-height']).toBe('normal');
    expect(style['--we-type-title-line-height']).toBe('var(--we-line-height-normal)');
  });

  // A theme may be applied inside another, whose headings would otherwise show through it.
  it('clears what it does not set', () => {
    const style = themeParametersToStyle({ typeStyles: { heading: { weight: 'semibold' } } });
    expect(style['--we-type-heading-weight']).toBe('var(--we-font-weight-semibold)');
    expect(style['--we-type-heading-color']).toBe('initial');
    expect(style['--we-type-body-family']).toBe('initial');
  });

  // A design's body size is the size of its running text, not only of `we-text variant="body"`.
  it('sizes the text it applies to by the body size, only where one is stated', () => {
    const sized = themeParametersToStyle({ typeStyles: { body: { size: '200', lineHeight: '20px' } } });
    expect(sized['--we-type-body-size']).toBe('var(--we-font-size-200)');
    expect(sized['font-size']).toBe('var(--we-type-body-size)');
    expect(themeParametersToStyle({ typeStyles: { body: { lineHeight: '20px' } } })['font-size']).toBeUndefined();
  });
});

describe('components', () => {
  it('clears what a built-in theme sets and this one does not', () => {
    const name = '--we-theme-text--heading-md-text';
    expect(themeParametersToStyle({ themeName: 'dark' })[name]).toBe('var(--we-role-accent-text)');
    expect(themeParametersToStyle({ polarity: 'light' })[name]).toBe('initial');
  });

  it('writes glass as the backdrop filter it draws', () => {
    const style = themeParametersToStyle({
      components: { card: { glass: '16px' }, menu: { glass: 'blur(8px) saturate(1.4)' }, popover: { glass: 'none' } },
    });
    expect(style['--we-theme-card-glass']).toBe('blur(16px)');
    expect(style['--we-theme-menu-glass']).toBe('blur(8px) saturate(1.4)');
    expect(style['--we-theme-popover-glass']).toBe('none');
  });

  // A gradient is an image: it rides its own variable, and the colour fill is left alone.
  it('writes a gradient fill as the component’s fill image', () => {
    const style = themeParametersToStyle({
      components: {
        button: { fill: 'gradient-accent', variants: { solid: { fill: 'linear-gradient(90deg, #f0f, #0ff)' } } },
      },
    });
    expect(style['--we-theme-button-fill-image']).toBe('var(--we-gradient-accent)');
    expect(style['--we-theme-button--solid-fill-image']).toBe('linear-gradient(90deg, #f0f, #0ff)');
    expect(style['--we-theme-button-fill']).toBeUndefined();
  });

  it('writes the family keys under the component’s name', () => {
    const style = themeParametersToStyle({
      components: { button: { radius: 'pill', padding: '200 400', fill: 'surfaceRaised', borderWidth: '1.5px' } },
    });
    expect(style['--we-theme-button-radius']).toBe('var(--we-radius-pill)');
    expect(style['--we-theme-button-padding']).toBe('var(--we-space-200) var(--we-space-400)');
    expect(style['--we-theme-button-fill']).toBe('var(--we-role-surface-raised)');
    expect(style['--we-theme-button-border-width']).toBe('1.5px');
  });

  it('writes a shadow token as a shadow, glow included', () => {
    const style = themeParametersToStyle({ components: { card: { shadow: 'glow' }, modal: { shadow: 'lg' } } });
    // `glow` has no variable; written as the bare word it was a box-shadow of nothing.
    expect(style['--we-theme-card-shadow']).toBe(GLOW_SHADOW);
    expect(style['--we-theme-modal-shadow']).toBe('var(--we-shadow-lg)');
  });

  it('keeps a variant apart with a double dash', () => {
    const style = themeParametersToStyle({ components: { button: { variants: { soft: { borderWidth: '1.5px' } } } } });
    expect(style['--we-theme-button--soft-border-width']).toBe('1.5px');
    expect(style['--we-theme-button-border-width']).toBeUndefined();
  });

  it('writes a state’s colours beside the resting keys', () => {
    const style = themeParametersToStyle({
      components: {
        button: {
          variants: { outline: { hover: { fill: 'accent', text: 'on-accent' }, active: { border: 'accent' } } },
        },
      },
    });
    expect(style['--we-theme-button--outline-hover-fill']).toBe('var(--we-role-accent)');
    expect(style['--we-theme-button--outline-hover-text']).toBe('var(--we-role-on-accent)');
    expect(style['--we-theme-button--outline-active-border']).toBe('var(--we-role-accent)');
    expect(style['--we-theme-button--outline-fill']).toBeUndefined();
  });

  it('writes the selected, focus and disabled states, with a width and a shadow', () => {
    const style = themeParametersToStyle({
      components: {
        tab: { fill: 'chrome', selected: { fill: 'surface', border: 'accent', borderWidth: '3px' } },
        tag: { hover: { shadow: 'sm' }, focus: { fill: 'accent-soft' }, disabled: { text: 'text-faint' } },
      },
    });
    expect(style['--we-theme-tab-fill']).toBe('var(--we-role-chrome)');
    expect(style['--we-theme-tab-selected-fill']).toBe('var(--we-role-surface)');
    expect(style['--we-theme-tab-selected-border']).toBe('var(--we-role-accent)');
    expect(style['--we-theme-tab-selected-border-width']).toBe('3px');
    expect(style['--we-theme-tag-hover-shadow']).toBe('var(--we-shadow-sm)');
    expect(style['--we-theme-tag-focus-fill']).toBe('var(--we-role-accent-soft)');
    expect(style['--we-theme-tag-disabled-text']).toBe('var(--we-role-text-faint)');
  });

  it('writes a border style, and the sides a component draws as widths of the rest', () => {
    const style = themeParametersToStyle({
      components: { input: { borderSides: 'bottom', borderStyle: 'dashed' }, tag: { borderSides: 'x' } },
    });
    expect(style['--we-theme-input-border-style']).toBe('dashed');
    expect(style['--we-theme-input-border-top-width']).toBe('0px');
    expect(style['--we-theme-input-border-left-width']).toBe('0px');
    expect(style['--we-theme-input-border-bottom-width']).toBeUndefined();
    expect(style['--we-theme-tag-border-top-width']).toBe('0px');
    expect(style['--we-theme-tag-border-left-width']).toBeUndefined();
  });

  it('writes a border colour or width without a style as a solid border to add, for a component or a variant', () => {
    const style = themeParametersToStyle({
      components: {
        badge: { border: 'accent' },
        button: { variants: { solid: { borderWidth: '2px' } }, sizes: { sm: { borderWidth: '3px' } } },
        tag: { border: 'accent', borderStyle: 'dashed' },
      },
    });
    expect(style['--we-theme-badge-added-border-style']).toBe('solid');
    expect(style['--we-theme-button--solid-added-border-style']).toBe('solid');
    // A size says how thick, not whether; a style said is the style.
    expect(Object.keys(style).filter((k) => k.includes('button-size-sm-added'))).toEqual([]);
    expect(style['--we-theme-button-added-border-style']).toBeUndefined();
    expect(style['--we-theme-tag-added-border-style']).toBeUndefined();
  });

  it("writes the input's own padding and corner apart from the field family's", () => {
    const style = themeParametersToStyle({
      inputPadding: '0 14px',
      inputRadius: '3px',
      components: { input: { padding: '0 20px', radius: '2px' }, select: { padding: '0 16px' } },
    });
    expect(style['--we-theme-input-padding']).toBe('0 14px');
    expect(style['--we-theme-input-radius']).toBe('3px');
    expect(style['--we-theme-input-own-padding']).toBe('var(--we-space-0) 20px');
    expect(style['--we-theme-input-own-radius']).toBe('2px');
    expect(style['--we-theme-select-padding']).toBe('var(--we-space-0) 16px');
  });

  it("writes the input's own padding and corner apart from the family's even with no family set", () => {
    const style = themeParametersToStyle({ components: { input: { padding: '0 20px' } } });
    expect(style['--we-theme-input-own-padding']).toBe('var(--we-space-0) 20px');
    expect(style['--we-theme-input-padding']).not.toBe('var(--we-space-0) 20px');
  });

  it("writes a theme's own shadows over the steps, and the one a surface rests at", () => {
    const layered = '0 1px 3px rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)';
    const style = themeParametersToStyle({ shadowIntensity: 'dramatic', shadows: { md: layered, surface: 'sm' } });
    expect(style['--we-shadow-md']).toBe(layered);
    expect(style['--we-theme-shadow']).toBe('var(--we-shadow-sm)');
    expect(themeParametersToStyle({ shadows: { surface: 'none' } })['--we-theme-shadow']).toBe('none');
    // The steps it leaves alone are the derived defaults.
    expect(style['--we-shadow-lg']).toContain('--we-role-shadow-color');
  });

  it("writes a theme's own durations and curves over the speed preset", () => {
    const style = themeParametersToStyle({
      animationSpeed: 'slow',
      motion: { durations: { '200': '120ms' }, easings: { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)' } },
    });
    expect(style['--we-transition-200']).toBe('120ms');
    expect(style['--we-ease-out']).toBe('cubic-bezier(0.2, 0.8, 0.2, 1)');
    // A step it leaves alone keeps the preset's.
    expect(style['--we-transition-300']).not.toBe('120ms');
    expect(style['--we-transition-300']).toBeDefined();
  });

  it("writes a component's type keys and each heading level", () => {
    const style = themeParametersToStyle({
      components: {
        badge: { fontSize: '100', fontWeight: 'semibold', letterSpacing: 'wide', textTransform: 'uppercase' },
        link: { textDecoration: 'underline' },
      },
      typeStyles: { heading: { levels: { xl: { size: '48px', weight: 800 }, sm: { lineHeight: '1.3' } } } },
    });
    expect(style['--we-theme-badge-font-size']).toBe('var(--we-font-size-100)');
    expect(style['--we-theme-badge-font-weight']).toBe('var(--we-font-weight-semibold)');
    expect(style['--we-theme-badge-letter-spacing']).toBe('var(--we-letter-spacing-wide)');
    expect(style['--we-theme-badge-text-transform']).toBe('uppercase');
    expect(style['--we-theme-link-text-decoration']).toBe('underline');
    // In pixels, written to follow the reader's text size.
    expect(style['--we-type-heading-xl-size']).toBe('calc(3rem * var(--we-theme-scoped-font-scale, 1))');
    expect(style['--we-type-heading-xl-weight']).toBe('var(--we-font-weight-800)');
    expect(style['--we-type-heading-sm-line-height']).toBe('1.3');
    // Every level is written, so a theme below another does not inherit its levels.
    expect(style['--we-type-heading-md-size']).toBe('initial');
  });

  it("keeps a component's own type keys over the role its type names", () => {
    const style = themeParametersToStyle({ components: { tag: { type: 'caption', fontWeight: '600' } } });
    expect(style['--we-theme-tag-font-weight']).toBe('var(--we-font-weight-600)');
    // The keys it does not state are the role's.
    expect(style['--we-theme-tag-font-size']).toBe('var(--we-type-caption-size)');
  });

  it('writes a corner shorthand, each corner resolved', () => {
    const style = themeParametersToStyle({ components: { blockquote: { radius: '0 300 8px surface' } } });
    expect(style['--we-theme-blockquote-radius']).toBe(
      'var(--we-radius-0) var(--we-radius-300) 8px var(--we-theme-surface-radius)',
    );
  });

  it('writes every role key a heading level states, its face and colour included', () => {
    const style = themeParametersToStyle({
      typeStyles: {
        heading: { levels: { display: { family: 'Georgia, serif', textTransform: 'uppercase', color: 'accent' } } },
      },
    });
    expect(style['--we-type-heading-display-family']).toBe('Georgia, serif');
    expect(style['--we-type-heading-display-text-transform']).toBe('uppercase');
    expect(style['--we-type-heading-display-color']).toBe('var(--we-role-accent)');
    expect(style['--we-type-heading-xl-family']).toBe('initial');
  });

  it('writes the parts a component reads, and nothing else', () => {
    const style = themeParametersToStyle({
      components: {
        switch: {
          parts: { thumb: { fill: 'text', width: '14px', radius: 'pill' }, track: { selected: { fill: 'green' } } },
        },
        // Not a part the switch reads, and not a component with parts: nothing written.
        badge: { parts: { base: { fill: 'accent' } } },
      },
    });
    expect(style['--we-theme-switch__thumb-fill']).toBe('var(--we-role-text)');
    expect(style['--we-theme-switch__thumb-width']).toBe('14px');
    expect(style['--we-theme-switch__thumb-radius']).toBe('var(--we-radius-pill)');
    expect(style['--we-theme-switch__track-selected-fill']).toBe('var(--we-role-green)');
    expect(Object.keys(style).filter((k) => k.startsWith('--we-theme-badge__'))).toEqual([]);
  });

  it("writes a part's gradient fill as the image it draws, and a colour stop's as a colour", () => {
    const style = themeParametersToStyle({
      components: {
        'progress-bar': { parts: { fill: { fill: 'gradient-accent' } } },
        switch: { parts: { track: { selected: { fill: 'linear-gradient(90deg, red, blue)' } } } },
        slider: { parts: { range: { fill: 'gradient-accent' } } },
      },
    });
    expect(style['--we-theme-progress-bar__fill-fill']).toBe('var(--we-gradient-accent)');
    expect(style['--we-theme-switch__track-selected-fill']).toBe('linear-gradient(90deg, red, blue)');
    // Refused by the validator; written as the role it names, as any bare word is.
    expect(style['--we-theme-slider__range-fill']).toBe('var(--we-role-gradient-accent)');
  });

  it("passes a design's own colour through, wherever a colour key is, and keeps a bare word a role", () => {
    const style = themeParametersToStyle({
      components: {
        button: {
          fill: '#1d1d1f',
          text: 'rgb(255 255 255 / 0.9)',
          border: 'transparent',
          hover: { fill: 'oklch(0.3 0.02 260)', border: 'color-mix(in srgb, #000 20%, transparent)' },
          selected: { text: 'var(--brand-ink)' },
        },
        switch: { parts: { thumb: { fill: 'hsl(0 0% 100%)' } } },
        tag: { fill: 'surfaceRaised', text: 'green' },
      },
    });
    expect(style['--we-theme-button-fill']).toBe('#1d1d1f');
    expect(style['--we-theme-button-text']).toBe('rgb(255 255 255 / 0.9)');
    expect(style['--we-theme-button-border']).toBe('transparent');
    expect(style['--we-theme-button-hover-fill']).toBe('oklch(0.3 0.02 260)');
    expect(style['--we-theme-button-hover-border']).toBe('color-mix(in srgb, #000 20%, transparent)');
    expect(style['--we-theme-button-selected-text']).toBe('var(--brand-ink)');
    expect(style['--we-theme-switch__thumb-fill']).toBe('hsl(0 0% 100%)');
    // Roles share their words with CSS's named colours; a bare word is always the role.
    expect(style['--we-theme-tag-fill']).toBe('var(--we-role-surface-raised)');
    expect(style['--we-theme-tag-text']).toBe('var(--we-role-green)');
  });

  it('points a component’s type keys at another role, colour included', () => {
    const style = themeParametersToStyle({ components: { tooltip: { type: 'overline' } } });
    expect(style['--we-theme-tooltip-font-weight']).toBe('var(--we-type-overline-weight)');
    expect(style['--we-theme-tooltip-text-transform']).toBe('var(--we-type-overline-text-transform)');
    expect(style['--we-theme-tooltip-text']).toBe('var(--we-type-overline-color)');
  });

  it('lets an explicit text colour win over the one a type role brings', () => {
    const style = themeParametersToStyle({ components: { tooltip: { type: 'overline', text: 'text-muted' } } });
    expect(style['--we-theme-tooltip-text']).toBe('var(--we-role-text-muted)');
  });

  it('refuses a name that could not be a variable', () => {
    const style = themeParametersToStyle({ components: { 'a;b': { radius: '0' } } });
    expect(Object.keys(style).some((k) => k.includes('a;b'))).toBe(false);
  });

  it('drops a value that would fetch', () => {
    const style = themeParametersToStyle({ components: { card: { fill: 'x)url(https://e.example/x' } } });
    expect(Object.values(style).some((v) => v.includes('url('))).toBe(false);
  });
});

describe('surfaceImages', () => {
  it('writes a gradient for the surface role it names', () => {
    const style = themeParametersToStyle({
      surfaceImages: { page: 'radial-gradient(circle at 20% 10%, oklch(80% 0.1 300 / 40%), transparent 60%)' },
    });
    expect(style['--we-surface-image-page']).toContain('radial-gradient(');
  });

  it('drops anything that is not a gradient, a fetch above all', () => {
    const style = themeParametersToStyle({
      surfaceImages: { surface: 'url(https://e.example/beacon.png)', surfaceRaised: 'red' },
    });
    expect(style['--we-surface-image-surface']).toBe('none');
    expect(style['--we-surface-image-surface-raised']).toBe('none');
  });

  it('writes none for every surface it has no image for, so a theme inside another does not wear its images', () => {
    const style = themeParametersToStyle({ surfaceImages: { page: 'linear-gradient(red, blue)' } });
    expect(style['--we-surface-image-page']).toBe('linear-gradient(red, blue)');
    for (const role of ['chrome', 'surface', 'surface-raised', 'surface-sunken'])
      expect(style[`--we-surface-image-${role}`]).toBe('none');
  });
});

describe('writeScales', () => {
  const write = (scales: ThemeOverrides['scales']) => {
    const into: Record<string, string> = {};
    writeScales({ scales }, into);
    return into;
  };

  // A page's rhythm (24, 28, 32px; 72 and 80px sections) needs the half steps above 500 as well.
  it('takes opacity steps from 0 to 1 and drops anything else', () => {
    const vars = write({ opacity: { '500': '0.6', '800': '1.5', '850': 'half' } });
    expect(vars['--we-theme-opacity-500']).toBe('0.6');
    expect(vars['--we-theme-opacity-800']).toBe('initial');
    expect(vars['--we-theme-opacity-850']).toBe('initial');
  });

  it('keeps a border-width step in px, the stroke not growing with the text, and drops anything else', () => {
    const vars = write({ borderWidth: { '200': '1.75px', '300': '-1px', '400': 'thick' } });
    expect(vars['--we-theme-border-width-200']).toBe('1.75px');
    expect(vars['--we-theme-border-width-300']).toBe('initial');
    expect(vars['--we-theme-border-width-400']).toBe('initial');
  });

  it('takes the upper space half steps, 550 to 950', () => {
    const vars = write({ space: { '550': '28px', '750': '44px', '950': '80px' } });
    expect(vars['--we-theme-space-550']).toBe('1.75rem');
    expect(vars['--we-theme-space-750']).toBe('2.75rem');
    expect(vars['--we-theme-space-950']).toBe('5rem');
  });

  it("writes a theme's own step, in rem so text size still moves it", () => {
    const vars = write({ space: { '250': '10px' }, fontSize: { '50': '11px' }, radius: { '450': '0.6rem' } });
    expect(vars['--we-theme-space-250']).toBe('0.625rem');
    expect(vars['--we-theme-font-size-50']).toBe('0.6875rem');
    expect(vars['--we-theme-radius-450']).toBe('0.6rem');
  });

  it('writes a weight step or a weight name as a weight, and refuses a length there', () => {
    const vars = write({ fontWeight: { '600': '560', bold: '720', '300': '12px' } });
    expect(vars['--we-theme-font-weight-600']).toBe('560');
    expect(vars['--we-theme-font-weight-bold']).toBe('720');
    expect(vars['--we-theme-font-weight-300']).toBe('initial');
  });

  it('clears every step it does not set, so a theme inside another keeps none of the outer steps', () => {
    const vars = write({ space: { '250': '10px' } });
    expect(vars['--we-theme-space-300']).toBe('initial');
    expect(vars['--we-theme-component-height-md']).toBe('initial');
  });

  it('drops anything that is not a length, and never writes the shapes or zero', () => {
    const vars = write({
      space: { '250': 'url(x)', '0': '4px' },
      radius: { pill: '3px', '300': 'calc(var(--x) + 2px)' },
    });
    expect(vars['--we-theme-space-250']).toBe('initial');
    expect(vars['--we-theme-radius-300']).toBe('initial');
    expect(vars).not.toHaveProperty('--we-theme-space-0');
    expect(vars).not.toHaveProperty('--we-theme-radius-pill');
  });
});

describe('per size', () => {
  it("writes a role's size per component size, leaving its one size unset", () => {
    const style = themeParametersToStyle({ typeStyles: { control: { size: { sm: '150', md: '13.5px' } } } });
    expect(style['--we-type-control-size']).toBe('initial');
    expect(style['--we-type-control-size-sm']).toBe('var(--we-font-size-150)');
    expect(style['--we-type-control-size-md']).toBe('calc(0.84375rem * var(--we-theme-scoped-font-scale, 1))');
    expect(style['--we-type-control-size-lg']).toBe('initial');
  });

  it('clears every size of a role a theme sizes once, so an outer theme keeps none', () => {
    const style = themeParametersToStyle({ typeStyles: { control: { size: '200' } } });
    expect(style['--we-type-control-size']).toBe('var(--we-font-size-200)');
    expect(style['--we-type-control-size-sm']).toBe('initial');
  });

  it("writes a component's keys for one size", () => {
    const style = themeParametersToStyle({
      components: { button: { sizes: { sm: { padding: '0 250', radius: '8px', type: 'caption' } } } },
    });
    expect(style['--we-theme-button-size-sm-padding']).toBe('var(--we-space-0) var(--we-space-250)');
    expect(style['--we-theme-button-size-sm-radius']).toBe('8px');
    expect(style['--we-theme-button-size-sm-font-size']).toBe('var(--we-type-caption-size)');
    expect(style).not.toHaveProperty('--we-theme-button-size-md-padding');
  });
});

describe('stateSteps and gradients', () => {
  it("writes a theme's own hover and press step, as the negative lightness the ramp formula adds", () => {
    const style = themeParametersToStyle({ polarity: 'dark', stateSteps: { hover: 0.02, active: 0.04 } });
    expect(style['--we-state-hover']).toBe('-0.02');
    expect(style['--we-state-active']).toBe('-0.04');
  });

  it("moves each family fill's own state by the theme's step, away from its label", () => {
    const fill = { r: 230, g: 100, b: 25, a: 1 };
    const darkLabel = { r: 0, g: 0, b: 0, a: 1 };
    const steps = { hover: 0.02, active: 0.03 };
    expect(stateDelta(fill, darkLabel, 'hover')).toBeCloseTo(0.05);
    expect(stateDelta(fill, darkLabel, 'hover', steps)).toBeCloseTo(0.02);
    expect(stateDelta(fill, { r: 255, g: 255, b: 255, a: 1 }, 'active', steps)).toBeCloseTo(-0.03);
    // The legibility search checks the states this theme will render, not the default ones.
    expect(fillStateDeltas('light', steps)).toEqual([0, -0.02, -0.03]);
    expect(fillStateDeltas('light')).toEqual([0, -0.05, -0.09]);
  });

  it("writes a theme's own accent gradient over the one drawn from the hue", () => {
    const gradient = 'linear-gradient(90deg, #7c3aed, #db2777)';
    expect(themeParametersToStyle({ gradients: { accent: gradient } })['--we-gradient-accent']).toBe(gradient);
    expect(themeParametersToStyle({ accentHue: 40, gradients: { accent: gradient } })['--we-gradient-accent']).toBe(
      gradient,
    );
  });
});

describe('scrollbar, fluid steps, a corner factor and carried images', () => {
  it("writes a theme's scrollbar, and the defaults where it says nothing", () => {
    const style = themeParametersToStyle({
      scrollbar: { width: '8px', thumb: 'border-strong', thumbHover: '#888', radius: '200' },
    });
    expect(style['--we-scrollbar-width']).toBe('8px');
    expect(style['--we-scrollbar-thumb-background']).toBe('var(--we-role-border-strong)');
    expect(style['--we-scrollbar-thumb-hover-background']).toBe('#888');
    expect(style['--we-scrollbar-thumb-border-radius']).toBe('var(--we-radius-200)');
    const plain = themeParametersToStyle({});
    expect(plain['--we-scrollbar-width']).toBe('10px');
    expect(plain['--we-scrollbar-thumb-hover-background']).toBe('var(--we-scrollbar-thumb-background)');
  });

  it('writes a fluid step, its pixels in rem, and drops one with anything else inside', () => {
    const into: Record<string, string> = {};
    writeScales(
      { scales: { fontSize: { '600': 'clamp(18px, 2vw + 1rem, 28px)', '700': 'clamp(1rem, var(--x), 2rem)' } } },
      into,
    );
    expect(into['--we-theme-font-size-600']).toBe('clamp(1.125rem, 2vw + 1rem, 1.75rem)');
    expect(into['--we-theme-font-size-700']).toBe('initial');
  });

  it('writes the corner factor', () => {
    expect(themeParametersToStyle({ radiusScale: 0.5 })['--we-theme-radius-scale']).toBe('0.5');
  });

  it('writes a surface image the theme carries, and refuses one it would fetch', () => {
    const photo = 'url(data:image/png;base64,iVBORw0KGgo=)';
    const style = themeParametersToStyle({
      surfaceImages: { page: `linear-gradient(red, blue), ${photo}`, surface: 'url(https://example.com/p.png)' },
    });
    expect(style['--we-surface-image-page']).toBe(`linear-gradient(red, blue), ${photo}`);
    expect(style['--we-surface-image-surface']).toBe('none');
  });
});
