/**
 * The DS-prop machinery every layout component and primitive is built on.
 *
 * The first test is the single most load-bearing one in the design system:
 * `DesignSystemProps` (the interface, in @we/design-types) and
 * `designSystemKeys` (five hand-maintained arrays, here) describe the same
 * surface and nothing else enforces that. A prop added to the interface but
 * not the arrays typechecks everywhere and is then silently dropped by every
 * Column/Row/Grid/Card splitProps call.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { DesignSystemProps } from '@we/design-types';
import { describe, expect, it } from 'vitest';

import {
  BASE_LAYOUT_SPECS,
  BASE_TYPOGRAPHY_SPECS,
  buildLayoutStyles,
  buildStateFragmentStyles,
  buildTierFragmentStyles,
  composeTransform,
  declCSS,
  designSystemKeys,
  filterProps,
  INTERACTIVE_SPECS,
  mapFlexAxes,
  mergeProps,
  parseBorder,
  resolveBorderWidth,
  resolveFontFamily,
  resolveLineHeight,
  resolveOpacity,
  safeClip,
  safeFilter,
  stateDeclCSS,
  tokenVar,
  zIndexVar,
} from './index';

describe('DesignSystemProps ↔ designSystemKeys invariant', () => {
  it('the interface and the key arrays agree exactly', () => {
    const typesSource = readFileSync(fileURLToPath(new URL('../../types/src/index.ts', import.meta.url)), 'utf-8');
    const match = typesSource.match(/export interface DesignSystemProps \{(.*?)\n\}/s);
    expect(match).not.toBeNull();
    const interfaceKeys = new Set([...match![1].matchAll(/^ {2}(\w+)\??:/gm)].map(([, name]) => name));
    const arrayKeys = new Set<string>(designSystemKeys);

    const missingFromArrays = [...interfaceKeys].filter((k) => !arrayKeys.has(k));
    const missingFromInterface = [...arrayKeys].filter((k) => !interfaceKeys.has(k));

    // A prop in the interface but not the arrays is accepted by TypeScript and
    // silently dropped at runtime; one in the arrays but not the interface is
    // dead weight. Both directions must be empty.
    expect(missingFromArrays).toEqual([]);
    expect(missingFromInterface).toEqual([]);
  });
});

describe('tokenVar', () => {
  it('resolves token names to CSS variables', () => {
    expect(tokenVar('space', '400')).toBe('var(--we-space-400)');
    expect(tokenVar('color', 'accent-500')).toBe('var(--we-color-accent-500)');
  });

  it('passes raw CSS values through', () => {
    expect(tokenVar('space', '16px')).toBe('16px');
    expect(tokenVar('color', '#fff')).toBe('#fff');
    expect(tokenVar('color', 'rgba(0,0,0,0.5)')).toBe('rgba(0,0,0,0.5)');
    expect(tokenVar('space', 'calc(100% - 8px)')).toBe('calc(100% - 8px)');
    expect(tokenVar('space', 'auto')).toBe('auto');
    expect(tokenVar('space', 'var(--custom)')).toBe('var(--custom)');
    // Container and dynamic viewport units: a part sized by the box it is in, not the window.
    expect(tokenVar('space', '1cqi')).toBe('1cqi');
    expect(tokenVar('space', '2.5cqmin')).toBe('2.5cqmin');
    expect(tokenVar('space', '100dvh')).toBe('100dvh');
  });

  it("treats bare '0' as a unitless CSS value, not a token", () => {
    expect(tokenVar('space', '0')).toBe('0');
  });

  it('falls back when no token is given', () => {
    expect(tokenVar('space', undefined)).toBe('0');
    expect(tokenVar('space', undefined, 'unset')).toBe('unset');
  });
});

describe('resolveFontFamily', () => {
  it('names the theme’s body and code faces by the variables a theme writes', () => {
    expect(resolveFontFamily('base')).toBe('var(--we-font-family)');
    expect(resolveFontFamily('mono')).toBe('var(--we-font-mono)');
    expect(resolveFontFamily('mozilla')).toBe('var(--we-font-family-mozilla)');
    expect(resolveFontFamily("'Georgia', serif")).toBe("'Georgia', serif");
  });
});

describe('zIndexVar', () => {
  it('maps layer names to variables and numbers to strings', () => {
    expect(zIndexVar('modal')).toBe('var(--we-z-modal)');
    expect(zIndexVar(10)).toBe('10');
    expect(zIndexVar('-1')).toBe('-1');
    expect(zIndexVar(undefined)).toBeUndefined();
  });
});

describe('parseBorder', () => {
  it('resolves the color token in a border shorthand', () => {
    expect(parseBorder('2px solid neutral-200')).toBe('2px solid var(--we-color-neutral-200)');
  });

  it('reads a 1px width as the theme’s hairline', () => {
    expect(parseBorder('1px solid border')).toBe('var(--we-border-width, 1px) solid var(--we-role-border)');
    expect(parseBorder('0.5px dashed border')).toBe('0.5px dashed var(--we-role-border)');
  });

  it('resolves the colour even when the width is already a variable', () => {
    expect(parseBorder('var(--we-border-width, 1px) solid border-hover')).toBe(
      'var(--we-border-width, 1px) solid var(--we-role-border-hover)',
    );
  });

  it('passes a colour written as CSS through whole', () => {
    expect(parseBorder('2px solid #ccc')).toBe('2px solid #ccc');
    expect(parseBorder('2px solid color-mix(in srgb, var(--we-role-accent) 30%, transparent)')).toBe(
      '2px solid color-mix(in srgb, var(--we-role-accent) 30%, transparent)',
    );
  });

  it('returns short values untouched and empty for nothing', () => {
    expect(parseBorder('none')).toBe('none');
    expect(parseBorder(undefined)).toBe('');
    expect(parseBorder(undefined, '2px solid neutral-100')).toBe('2px solid var(--we-color-neutral-100)');
  });
});

describe('mergeProps', () => {
  it('primary generic shorthands beat secondary specifics', () => {
    // The exact precedence the whole variant/size merge chain is built on:
    // an explicit p must override a default's px/pt, not merge under it.
    const merged = mergeProps({ p: '400' }, { px: '100', pt: '200' });
    expect(merged.px).toBe('400');
    expect(merged.pt).toBe('400');
    expect(merged.p).toBe('400');
  });

  it('primary specifics survive their own generic', () => {
    const merged = mergeProps({ p: '400', px: '600' }, {});
    expect(merged.px).toBe('600');
    expect(merged.py).toBe('400');
  });

  it('a prop naming fewer sides beats one naming more, all the way to the declaration', () => {
    const drawn = (props: Record<string, unknown>) => buildLayoutStyles(mergeProps(props, {}), 'column');
    expect(drawn({ p: '10px', px: '20px' }).padding).toBe('10px 20px 10px 20px');
    expect(drawn({ m: '1px', my: '2px', mt: '3px' }).margin).toBe('3px 1px 2px 1px');
    expect(drawn({ r: '8px', rt: '0' })['border-radius']).toBe('0 0 8px 8px');
    expect(drawn({ r: '0 100% 0 0' })['border-radius']).toBe('0 100% 0 0');
  });

  it('margin and radius follow the same rule', () => {
    const m = mergeProps({ m: '200' }, { ml: '500' });
    expect(m.ml).toBe('200');
    const r = mergeProps({ r: '300' }, { rtl: 'pill' });
    expect(r.rtl).toBe('300');
  });

  it('otherwise primary simply wins over secondary', () => {
    expect(mergeProps({ bg: 'accent-500' }, { bg: 'neutral-0', color: 'white' })).toEqual({
      bg: 'accent-500',
      color: 'white',
    });
  });
});

describe('mapFlexAxes', () => {
  it('ax is the main axis in a row, the cross axis in a column', () => {
    const row = mapFlexAxes({ ax: 'center', ay: 'end' }, 'row');
    expect(row.main).toBe('center');
    expect(row.cross).toBe('flex-end');

    const column = mapFlexAxes({ ax: 'center', ay: 'end' }, 'column');
    expect(column.main).toBe('flex-end');
    expect(column.cross).toBe('center');
  });

  it('maps the DS axis vocabulary onto CSS keywords', () => {
    expect(mapFlexAxes({ ay: 'between' }, 'column').main).toBe('space-between');
    expect(mapFlexAxes({ ax: 'stretch' }, 'column').cross).toBe('stretch');
  });

  // A name and the smaller time beside it line up on their words, not their boxes.
  it('aligns a row on its first baselines', () => {
    expect(mapFlexAxes({ ay: 'baseline' }, 'row').cross).toBe('baseline');
  });

  // A fade a template names is the theme's to restate; a number is as written.
  it('reads an opacity step through its variable, and a number as written', () => {
    expect(resolveOpacity('500')).toBe('var(--we-opacity-500)');
    expect(resolveOpacity(0.5)).toBe('0.5');
    expect(resolveOpacity('var(--we-x)')).toBe('var(--we-x)');
    expect(resolveOpacity(undefined)).toBeUndefined();
  });

  // A pull a template names follows the theme's spacing, on a margin or an offset and nowhere else.
  it('reads a negative space step as the step pulled the other way, for margins and offsets only', () => {
    expect(tokenVar('space', '-200')).toBe('calc(-1 * var(--we-space-200))');
    expect(tokenVar('space', '-8px')).toBe('-8px');
    const styles = buildLayoutStyles({ mt: '-300', left: '-50' }, 'column');
    expect(String(styles.margin).split(' 0')[0]).toBe('calc(-1 * var(--we-space-300))');
    expect(styles.left).toBe('calc(-1 * var(--we-space-50))');
    expect(tokenVar('space', '-200', '0', 'padding')).not.toContain('calc(-1');
  });

  // A stroke a template names is the theme's to restate, in a shorthand as well as on its own.
  it('reads a border-width step through its variable, alone and in a border', () => {
    expect(resolveBorderWidth('200')).toBe('var(--we-border-width-200)');
    expect(resolveBorderWidth('2px')).toBe('2px');
    expect(parseBorder('200 solid accent')).toBe('var(--we-border-width-200) solid var(--we-role-accent)');
    expect(parseBorder('1px solid border')).toBe('var(--we-border-width, 1px) solid var(--we-role-border)');
    expect(buildLayoutStyles({ borderWidth: '300' }, 'column')['border-width']).toBe('var(--we-border-width-300)');
  });
});

describe('filterProps', () => {
  it('keeps only listed keys with defined values', () => {
    expect(filterProps({ a: 1, b: undefined, c: 3 }, ['a', 'b'])).toEqual({ a: 1 });
  });
});

describe('buildLayoutStyles', () => {
  it('emits the structural flex baseline and resolved tokens', () => {
    const style = buildLayoutStyles({ gap: '300', p: '400', bg: 'neutral-0' }, 'column');
    expect(style.display).toBe('flex');
    expect(style['flex-direction']).toBe('column');
    expect(style['flex-wrap']).toBe('nowrap');
    expect(style.gap).toBe('var(--we-space-300)');
    expect(style.padding).toBe('var(--we-space-400) var(--we-space-400) var(--we-space-400) var(--we-space-400)');
    // bg emits the background-color longhand, never the shorthand — the
    // shorthand would reset background-image/position on every hover.
    expect(style['background-color']).toBe('var(--we-color-neutral-0)');
  });

  it('reverse flips the direction', () => {
    expect(buildLayoutStyles({ reverse: true }, 'row')['flex-direction']).toBe('row-reverse');
  });

  it('emits overflow-wrap only when asked — the default is the layout components’', () => {
    // Unconditional here would leak into every hover/active fragment, which
    // buildStateFragmentStyles builds from this same function and then prunes
    // by name. The default lives in createLayoutComponent's LAYOUT_DEFAULTS.
    expect(buildLayoutStyles({}, 'column')['overflow-wrap']).toBeUndefined();
    expect(buildLayoutStyles({ overflowWrap: 'anywhere' }, 'column')['overflow-wrap']).toBe('anywhere');
    expect(buildLayoutStyles({ overflowWrap: 'normal' }, 'column')['overflow-wrap']).toBe('normal');
  });
});

describe('composeTransform', () => {
  it('says nothing when there is nothing to say', () => {
    expect(composeTransform({})).toBeUndefined();
    expect(composeTransform({ transform: '' })).toBeUndefined();
  });

  it('passes an explicit transform through untouched', () => {
    expect(composeTransform({ transform: 'skew(4deg)' })).toBe('skew(4deg)');
  });

  it('reads a bare number as px, and a bare rotation as degrees', () => {
    expect(composeTransform({ x: 40, y: 120 })).toBe('translate(40px, 120px)');
    expect(composeTransform({ rotate: -3 })).toBe('rotate(-3deg)');
  });

  it('keeps one translate when only one axis is given', () => {
    expect(composeTransform({ x: 40 })).toBe('translate(40px, 0)');
    expect(composeTransform({ y: 40 })).toBe('translate(0, 40px)');
  });

  it('places at zero rather than treating it as absent', () => {
    // `0` is a coordinate, and the falsy-number trap is exactly how a card at the origin ends up
    // drawn wherever the flow happened to put it.
    expect(composeTransform({ x: 0, y: 0 })).toBe('translate(0px, 0px)');
  });

  it('takes a unit-carrying string verbatim', () => {
    expect(composeTransform({ x: '2rem', rotate: '0.25turn' })).toBe('translate(2rem, 0) rotate(0.25turn)');
  });

  it('reads a numeric string as a number — an attribute took the long way round', () => {
    // `<we-image x="40">` arrives here as a string. `40` is not a valid CSS length, so passing it
    // through verbatim would make the whole declaration invalid and drop the rotation with it.
    expect(composeTransform({ x: '40', rotate: '-3' })).toBe('translate(40px, 0) rotate(-3deg)');
  });

  it('places and turns first, then does what the caller asked', () => {
    // The other order rotates the frame the offsets are measured in, so `x` would mean something
    // different at every angle.
    expect(composeTransform({ x: 10, rotate: 5, transform: 'scale(2)' })).toBe(
      'translate(10px, 0) rotate(5deg) scale(2)',
    );
  });

  it('reaches the computed style, which is what tiers and states are built from', () => {
    expect(buildLayoutStyles({ x: 40, y: 120, rotate: -3 }, 'column').transform).toBe(
      'translate(40px, 120px) rotate(-3deg)',
    );
    expect(buildStateFragmentStyles({ x: 8 }, 'column').transform).toBe('translate(8px, 0)');
  });
});

describe('overflow-wrap default', () => {
  /**
   * The bug this exists for: a transcriber emitted one 200-character "word" into a call card, and
   * the card — and the route holding it — stretched off the screen. A flex item and a `1fr` grid
   * track are both sized by min-content, so an unbreakable string propagates its width all the way
   * out. Every typography component now declares a break, with the value that actually shrinks
   * min-content.
   */
  it('every typography component gets a breakable default it can still override', () => {
    const spec = BASE_TYPOGRAPHY_SPECS.find(([cssProp]) => cssProp === 'overflow-wrap');
    expect(spec).toBeDefined();
    // The fallback is what makes it a default: the DS stylesheet is adopted last, so a var() with
    // no fallback would resolve invalid-at-computed-value-time and clobber any earlier rule.
    expect(declCSS('--we-text-', spec!)).toBe('overflow-wrap: var(--we-text-overflow-wrap, anywhere);');
  });

  it('is anywhere, not break-word', () => {
    // `break-word` breaks in the same places and does NOT reduce min-content width, so under it the
    // long string still pushes its container wider than the viewport. It is the value that looks
    // right and does not fix the bug; pinning it here so nobody "simplifies" it back.
    const [, , fallback] = BASE_TYPOGRAPHY_SPECS.find(([cssProp]) => cssProp === 'overflow-wrap')!;
    expect(fallback).toBe('anywhere');
  });
});

describe('semantic roles as colour prop values', () => {
  /**
   * A template could not name a role before this — only spell out its variable — so templates used
   * scale positions, which cannot express a relationship that inverts between light and dark.
   */
  it('resolves a kebab-cased role name to its variable', () => {
    expect(tokenVar('color', 'surface-sunken')).toBe('var(--we-role-surface-sunken)');
    expect(tokenVar('color', 'surface-raised')).toBe('var(--we-role-surface-raised)');
    expect(tokenVar('color', 'text-muted')).toBe('var(--we-role-text-muted)');
    expect(tokenVar('color', 'overlay')).toBe('var(--we-role-overlay)');
  });

  it('leaves scale positions and raw CSS alone', () => {
    expect(tokenVar('color', 'neutral-100')).toBe('var(--we-color-neutral-100)');
    expect(tokenVar('color', 'accent-500')).toBe('var(--we-color-accent-500)');
    expect(tokenVar('color', '#1a1a1e')).toBe('#1a1a1e');
    expect(tokenVar('color', 'transparent')).toBe('transparent');
  });

  it('only applies to colour props', () => {
    // `surface` is a role, and also not a space token — a space prop naming it is a mistake, and
    // resolving it to a colour would hide that behind a plausible-looking variable.
    expect(tokenVar('space', 'surface')).toBe('var(--we-space-surface)');
  });

  /**
   * A colour written in the space the design system is itself built in.
   *
   * Only `oklch(from …)` was admitted — the elevation stack's own shape — so every other spelling
   * came back as `var(--we-color-oklch(90% 0.045 288))`, a variable name built out of an
   * expression, and the element painted nothing with no diagnostic anywhere. Reachable three ways:
   * `we-color-picker` offers **oklch** as an output format, a theme can pin a role in one, and a
   * card fill that must not invert with the polarity is most naturally written this way.
   */
  it('passes a modern colour function through, not only `oklch(from …)`', () => {
    expect(tokenVar('color', 'oklch(90% 0.045 288)')).toBe('oklch(90% 0.045 288)');
    expect(tokenVar('color', 'oklch(0.9 0.045 288 / 0.5)')).toBe('oklch(0.9 0.045 288 / 0.5)');
    expect(tokenVar('color', 'oklch(from var(--we-role-page) calc(l - 0.035) c h)')).toBe(
      'oklch(from var(--we-role-page) calc(l - 0.035) c h)',
    );
    expect(tokenVar('color', 'oklab(59% 0.1 0.1)')).toBe('oklab(59% 0.1 0.1)');
    expect(tokenVar('color', 'lch(59% 0.1 120)')).toBe('lch(59% 0.1 120)');
    expect(tokenVar('color', 'lab(59% 0.1 0.1)')).toBe('lab(59% 0.1 0.1)');
    expect(tokenVar('color', 'hwb(194 0% 0%)')).toBe('hwb(194 0% 0%)');
    expect(tokenVar('color', 'color(display-p3 1 0.5 0)')).toBe('color(display-p3 1 0.5 0)');
  });

  it('resolves a border shorthand naming a role', () => {
    expect(parseBorder('2px solid border')).toBe('2px solid var(--we-role-border)');
    expect(parseBorder('2px solid border-strong')).toBe('2px solid var(--we-role-border-strong)');
  });
});

describe('overflow on [part="base"]', () => {
  /*
    The generated sheet emits the overflow longhands after the shorthand in the same block, so they
    replace it. Without a fallback, an unset --we-x-overflow-x made the declaration invalid at
    computed-value time and resolved to `visible` — which discarded the `overflow` DS prop entirely
    AND beat any overflow rule a component wrote for itself, since the generated sheet is adopted
    last. A modal with more rows than it had room for spilled down the page instead of scrolling.
  */
  const decl = (cssProp: string) =>
    BASE_LAYOUT_SPECS.filter(([p]) => p === cssProp).map((spec) => declCSS('--we-modal-', spec))[0];

  it('lets the longhands fall back to the shorthand they replace', () => {
    expect(decl('overflow-x')).toBe('overflow-x: var(--we-modal-overflow-x, var(--we-modal-overflow));');
    expect(decl('overflow-y')).toBe('overflow-y: var(--we-modal-overflow-y, var(--we-modal-overflow));');
  });

  it('still declares the shorthand itself', () => {
    expect(decl('overflow')).toBe('overflow: var(--we-modal-overflow);');
  });

  it('resolves {p} against the default prefix in state rules too', () => {
    const spec = BASE_LAYOUT_SPECS.find(([p]) => p === 'overflow-x')!;
    expect(stateDeclCSS('--we-modal-hover-', '--we-modal-', spec)).toBe(
      'overflow-x: var(--we-modal-hover-overflow-x, var(--we-modal-overflow-x, var(--we-modal-overflow)));',
    );
  });
});

describe('what the state and tier axes cover', () => {
  /*
    `INTERACTIVE_SPECS` is the surface both varying axes share — the state bags and the tier bags go
    through the same `toInteractiveVars` pipeline over it. So this table is the answer to "does
    `mdUpProps: { left: '300px' }` do anything", and the answer is no.

    Locked down rather than merely commented because the failure is silent in every direction: the
    bag is `Partial<DesignSystemProps>` so it typechecks, the validator accepts any DS prop in a
    tier bag, and an unwritten variable renders as the base value — which looks exactly like a
    breakpoint that has not been crossed yet.
  */
  const covered = new Set(INTERACTIVE_SPECS.map(([cssProp]) => cssProp));

  it('excludes positioning, on both axes', () => {
    for (const cssProp of ['position', 'top', 'right', 'bottom', 'left']) {
      expect(covered.has(cssProp)).toBe(false);
    }
  });

  it('covers transform, which is how a tier moves something instead', () => {
    // The `x`/`y`/`rotate` props compose into this one, so they tier and state for free — and are
    // the only spelling of "put it there" that does.
    expect(covered.has('transform')).toBe(true);
  });

  it('turns a box round at a breakpoint, its axes with it', () => {
    const { style, direction } = buildTierFragmentStyles({ direction: 'row', gap: '300' }, { ay: 'center' }, 'column');
    expect(direction).toBe('row');
    expect(style['flex-direction']).toBe('row');
    // `ay` is down whichever way the box runs: the cross axis of a row, the main one of a column.
    expect(style['align-items']).toBe('center');
    expect(style['justify-content']).toBe('normal');
    expect(buildTierFragmentStyles({ gap: '300' }, { ay: 'center' }, 'column').style).toEqual({
      gap: 'var(--we-space-300)',
    });
  });

  it('covers a grid’s tracks', () => {
    expect(covered.has('grid-template-columns')).toBe(true);
    expect(covered.has('grid-template-rows')).toBe(true);
  });

  it('covers the rest of the box a breakpoint usually changes', () => {
    for (const cssProp of ['width', 'height', 'z-index', 'padding', 'gap', 'font-size']) {
      expect(covered.has(cssProp)).toBe(true);
    }
  });
});

describe('corners', () => {
  it('takes each corner in turn, tokens among them, as border-radius does', () => {
    const corners = (props: DesignSystemProps) => buildLayoutStyles(props, 'row')['border-radius'];
    expect(corners({ r: '12px' })).toBe('12px 12px 12px 12px');
    expect(corners({ r: '0 100% 0 0' })).toBe('0 100% 0 0');
    expect(corners({ r: '0 50%' })).toBe('0 50% 0 50%');
    expect(corners({ r: '400 400 0 0' })).toBe('var(--we-radius-400) var(--we-radius-400) 0 0');
    // A function holds its own spaces, and a side written apart still wins.
    expect(corners({ r: 'min(1px, 2px)', rtl: '0' })).toBe('0 min(1px, 2px) min(1px, 2px) min(1px, 2px)');
  });
});

describe('filter, blend and clip', () => {
  it('draw a picture differently, mix it in, and cut its box', () => {
    const style = buildLayoutStyles(
      { filter: 'grayscale(1) contrast(1.1)', blend: 'multiply', clip: 'polygon(0 0, 100% 0, 100% 70%, 0 100%)' },
      'row',
    );
    expect(style.filter).toBe('grayscale(1) contrast(1.1)');
    expect(style['mix-blend-mode']).toBe('multiply');
    expect(style['clip-path']).toBe('polygon(0 0, 100% 0, 100% 70%, 0 100%)');
  });

  it('take nested functions in an argument', () => {
    expect(safeFilter('drop-shadow(0 2px 6px rgb(0 0 0 / 0.3))')).toBe('drop-shadow(0 2px 6px rgb(0 0 0 / 0.3))');
    expect(safeClip('polygon(0 0, calc(100% - 2rem) 0, 100% calc(50% + var(--x, 1px)))')).toBeDefined();
    expect(safeClip("path('M0 0 L10 0 L10 10 Z')")).toBe("path('M0 0 L10 0 L10 10 Z')");
    expect(safeClip('inset(0 0 12px 0 round 8px) border-box')).toBe('inset(0 0 12px 0 round 8px) border-box');
  });

  it('name nothing outside the page: a reference to an SVG filter or shape is dropped, however spelt', () => {
    for (const bad of [
      'url(#ink)',
      'url(https://x.example/f.svg#a)',
      'grayscale(1) url(#a)',
      'u\\72 l(#a)',
      'sepia(1) \\75rl(#a)',
    ])
      expect(safeFilter(bad), bad).toBeUndefined();
    expect(safeClip('url(#shape)')).toBeUndefined();
    expect(safeClip('polygon(0 0) url(#a)')).toBeUndefined();
    expect(buildLayoutStyles({ filter: 'url(#ink)' }, 'row').filter).toBeUndefined();
  });

  it('drop what is not a filter, a blend mode or a shape', () => {
    expect(safeFilter('expression(alert(1))')).toBeUndefined();
    expect(safeFilter('grayscale(1); color: red')).toBeUndefined();
    expect(safeClip('margin-box')).toBeUndefined();
    expect(buildLayoutStyles({ blend: 'plus-lighter' as never }, 'row')['mix-blend-mode']).toBeUndefined();
  });

  it('vary with state and tier, beside transform', () => {
    const covered = new Set(INTERACTIVE_SPECS.map(([cssProp]) => cssProp));
    for (const cssProp of ['filter', 'mix-blend-mode', 'clip-path']) expect(covered.has(cssProp)).toBe(true);
  });
});

describe('tone on a layout component', () => {
  /*
    A Card or a Column has no Lit host to set variables on, so `buildLayoutStyles` writes them into
    the inline style it returns — first, so a `bg: 'accent-soft'` on the same element resolves against
    the toned accent.
  */
  it('re-points the accent in the inline style', () => {
    const style = buildLayoutStyles({ tone: 'danger', bg: 'accent-soft' }, 'column');
    expect(style['--we-role-accent']).toBe('var(--we-role-danger)');
    expect(style['--we-role-accent-soft']).toBe('var(--we-role-danger-soft)');
  });

  it('writes nothing for an untoned one', () => {
    const style = buildLayoutStyles({}, 'column');
    expect(Object.keys(style).some((k) => k.startsWith('--we-role-'))).toBe(false);
  });

  // Type a design states in pixels follows the reader's text size, as the steps do.
  it('writes a pixel font size or leading to follow the text size, and leaves other lengths alone', () => {
    const scaled = (rem: string) => `calc(${rem} * var(--we-theme-scoped-font-scale, 1))`;
    expect(tokenVar('font-size', '15px')).toBe(scaled('0.9375rem'));
    expect(resolveLineHeight('22px')).toBe(scaled('1.375rem'));
    expect(tokenVar('font-size', '1.2em')).toBe('1.2em');
    expect(resolveLineHeight('1.4')).toBe('1.4');
    expect(resolveLineHeight('font')).toBe('normal');
    expect(resolveLineHeight('normal')).toBe('var(--we-line-height-normal)');
    expect(tokenVar('space', '15px')).toBe('15px');
    expect(buildLayoutStyles({ fontSize: '12px' }, 'column')['font-size']).toBe(scaled('0.75rem'));
  });

  // An inset family is one length across and another down; each side reads its own.
  it('reads an inset family per axis on each side', () => {
    const x = 'var(--we-theme-item-padding-x, var(--we-space-300))';
    const y = 'var(--we-theme-item-padding-y, var(--we-space-200))';
    expect(buildLayoutStyles({ p: 'item' }, 'column').padding).toBe(`${y} ${x} ${y} ${x}`);
    expect(buildLayoutStyles({ px: 'gutter', py: '200' }, 'column').padding).toBe(
      'var(--we-space-200) var(--we-theme-gutter, var(--we-space-400)) var(--we-space-200) var(--we-theme-gutter, var(--we-space-400))',
    );
    expect(buildLayoutStyles({ p: 'surface' }, 'column').padding).toContain('--we-theme-surface-padding');
  });
});

describe('an inverse surface', () => {
  it('re-points the field roles inside a layout box whose bg is surface-inverse, and nowhere else', async () => {
    const { buildLayoutStyles } = await import('./index');
    const inverse = buildLayoutStyles({ bg: 'surface-inverse' }, 'column');
    expect(inverse['--we-role-field']).toBe('var(--we-role-field-inverse)');
    expect(inverse['--we-role-field-border']).toBe('var(--we-role-field-inverse-border)');
    expect(inverse['--we-role-field-hover']).toBe('var(--we-role-field-inverse-hover)');
    expect(inverse['--we-role-field-border-hover']).toBe('var(--we-role-field-inverse-border-hover)');
    const card = buildLayoutStyles({ bg: 'surface' }, 'column');
    expect(Object.keys(card).filter((key) => key.startsWith('--we-role-field'))).toEqual([]);
  });
});
