/**
 * `audit:literals` reports each kind of look value a template can write out, and leaves alone what
 * the theme already reaches: a step, a name, a token, a variable, an expression, layout.
 */
import { describe, expect, it } from 'vitest';

import { lookLiterals } from '../src/cli/literalRules';

const on = (props: Record<string, unknown>, type = 'Row') => lookLiterals(type, props);

describe('lookLiterals', () => {
  it('reports lengths on spacing, corners and type, margins included', () => {
    expect(on({ gap: '10px', p: '0.75rem', r: '6px', fontSize: '13px', mt: '-6px', mx: '4px' })).toEqual([
      'gap=10px',
      'p=0.75rem',
      'r=6px',
      'fontSize=13px',
      'mt=-6px',
      'mx=4px',
    ]);
  });

  it('leaves steps, names, variables, expressions and layout alone', () => {
    expect(
      on({
        gap: '250',
        p: 'surface',
        r: 'control',
        fontSize: '150',
        m: 'auto',
        mt: '0',
        width: '320px',
        flex: '1',
        pt: 'var(--we-space-200)',
        pb: { $: 'x ? "10px" : "0"' },
      }),
    ).toEqual([]);
  });

  it('reports a fixed size on a sized component, not on a layout box or a field width', () => {
    expect(on({ height: '34px', size: '18px' }, 'we-button')).toEqual(['height=34px', 'size=18px']);
    expect(on({ height: '34px' }, 'Row')).toEqual([]);
    expect(on({ width: '240px' }, 'we-input')).toEqual([]);
    expect(on({ size: '450' }, 'we-icon')).toEqual([]);
  });

  it('reports a weight off the weight scale', () => {
    expect(on({ fontWeight: 600 })).toEqual(['fontWeight=600']);
    expect(on({ fontWeight: '650' })).toEqual(['fontWeight=650']);
    expect(on({ fontWeight: 'normal' })).toEqual(['fontWeight=normal']);
    expect(on({ fontWeight: '600' })).toEqual([]);
    expect(on({ fontWeight: 'semibold' })).toEqual([]);
    expect(on({ fontWeight: { $: 'a ? "600" : "400"' } })).toEqual([]);
  });

  it("reports a face that is not one of the theme's", () => {
    expect(on({ fontFamily: 'Arial, sans-serif' })).toEqual(['fontFamily=Arial, sans-serif']);
    expect(on({ fontFamily: 'boldonse' })).toEqual(['fontFamily=boldonse']);
    expect(on({ fontFamily: 'heading' })).toEqual([]);
    expect(on({ fontFamily: 'mono' })).toEqual([]);
  });

  it('reports an opacity between 0 and 1, not one read from the theme', () => {
    expect(on({ opacity: 0.6 })).toEqual(['opacity=0.6']);
    expect(on({ opacity: 0 })).toEqual([]);
    expect(on({ opacity: 1 })).toEqual([]);
    expect(on({ opacity: 'var(--we-theme-disabled-opacity)' })).toEqual([]);
  });

  it('reports a border wider than a hairline, a written-out shadow and a duration', () => {
    expect(on({ borderLeft: '3px solid accent', borderWidth: '2px' })).toEqual([
      'borderLeft=3px solid accent',
      'borderWidth=2px',
    ]);
    expect(on({ border: '1px solid border' })).toEqual([]);
    expect(on({ shadow: '0 2px 12px rgb(0 0 0 / 0.12)' })).toEqual(['shadow=0 2px 12px rgb(0 0 0 / 0.12)']);
    expect(on({ shadow: 'md' })).toEqual([]);
    // Every step and side of the theme's shadow scale is the theme's: `top` casts upward.
    for (const step of ['xs', 'xxl', 'left', 'right', 'top', 'bottom', 'glow', 'none'])
      expect(on({ shadow: step })).toEqual([]);
    expect(on({ transition: 'opacity 200ms ease' })).toEqual(['transition=opacity 200ms ease']);
    expect(on({ transition: 'opacity var(--we-transition-100)' })).toEqual([]);
  });

  it('reports look written in raw CSS, in either spelling', () => {
    expect(
      on({
        styles: {
          padding: '10px 12px',
          'font-size': '13px',
          borderRadius: '6px',
          'box-shadow': '0 1px 2px black',
          fontWeight: 650,
          transition: 'width 80ms linear',
          width: '100%',
          display: 'contents',
          '--we-resize-handle-line': '3px',
        },
      }),
    ).toEqual([
      'styles.padding=10px 12px',
      'styles.font-size=13px',
      'styles.borderRadius=6px',
      'styles.box-shadow=0 1px 2px black',
      'styles.fontWeight=650',
      'styles.transition=width 80ms linear',
    ]);
  });

  it('does not report an expression in raw CSS, as it does not on a prop', () => {
    expect(
      on({
        styles: {
          opacity: { $: 'open ? 0.4 : 1' },
          transition: { $: "open ? 'opacity 300ms ease' : 'none'" },
          padding: '10px',
        },
      }),
    ).toEqual(['styles.padding=10px']);
  });

  it('reports the same values inside state and width props', () => {
    expect(on({ hoverProps: { gap: '10px', opacity: 0.8 }, mdUpProps: { p: '12px' } })).toEqual([
      'hoverProps.gap=10px',
      'hoverProps.opacity=0.8',
      'mdUpProps.p=12px',
    ]);
  });
  it('reports a colour written out, alone or in a shorthand', () => {
    expect(
      on({
        bg: '#f4f1ea',
        color: 'rgb(58, 54, 47)',
        ring: '0 0 0 2px #fff',
        border: '1px solid #e2ddd3',
        borderColor: 'oklch(70% 0.1 250)',
        hoverProps: { bg: 'hsl(40 30% 90%)' },
      }),
    ).toEqual([
      'bg=#f4f1ea',
      'color=rgb(58, 54, 47)',
      'ring=0 0 0 2px #fff',
      'border=1px solid #e2ddd3',
      'borderColor=oklch(70% 0.1 250)',
      'hoverProps.bg=hsl(40 30% 90%)',
    ]);
  });

  it("leaves a colour that is the theme's alone: a role, a palette position, a variable, a mix of them", () => {
    expect(
      on({
        bg: 'surface-sunken',
        color: 'text-muted',
        ring: '0 0 0 2px accent',
        border: '1px solid border',
        borderColor: 'blue-500',
      }),
    ).toEqual([]);
    expect(on({ bg: 'var(--we-role-page)', color: 'color-mix(in oklch, accent 40%, transparent)' })).toEqual([]);
  });

  it("reports a colour written out in a shape's marks", () => {
    expect(
      on(
        {
          marks: [
            { d: 'M0 0H10', stroke: '#c0392b' },
            { r: 4, fill: 'rgb(0 0 0 / 0.5)' },
            { r: 2, fill: 'accent', stroke: 'currentColor' },
          ],
        },
        'we-shape',
      ),
    ).toEqual(['marks.0.stroke=#c0392b', 'marks.1.fill=rgb(0 0 0 / 0.5)']);
    expect(on({ marks: { $: 'local.marks' } }, 'we-shape')).toEqual([]);
  });

  it('reports the focus colour worn outside a focus state, and not inside one', () => {
    expect(
      on({
        ring: '0 0 0 2px var(--we-ring-color)',
        border: '1px solid var(--we-role-focus)',
        focusProps: { ring: '0 0 0 2px var(--we-ring-color)' },
      }),
    ).toEqual(['ring=0 0 0 2px var(--we-ring-color)', 'border=1px solid var(--we-role-focus)']);
  });
});
