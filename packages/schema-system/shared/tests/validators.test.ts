import { COMPONENT_THEME_KEYS, COMPONENT_THEME_STATES } from '@we/tokens';
import { describe, expect, it } from 'vitest';

import type { ThemeOverrides } from '../src/types';
import { validateStructure } from '../src/validators';

describe('validators', () => {
  it('validates a node successfully', () => {
    const node = { type: 'div' };
    const res = validateStructure(node);
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it('returns errors for invalid node', () => {
    const node = { type: 'div', unknown: 1 };
    const res = validateStructure(node);
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors[0]).toHaveProperty('path');
    expect(res.errors[0]).toHaveProperty('message');
    expect(res.errors[0]).toHaveProperty('severity', 'error');
  });

  it('validates SchemaNode without meta', () => {
    const node = { type: 'root' };
    const res = validateStructure(node);
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it('validates TemplateSchema with meta and reports icon type error', () => {
    const template = { type: 'root', meta: { name: 'T', description: 'd', icon: 123 } };
    const res = validateStructure(template);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.path.includes('meta'))).toBe(true);
  });

  it('reports array children item errors', () => {
    const node = { type: 'div', children: [123] };
    const res = validateStructure(node);
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it('checks a panel’s opening box as numbers', () => {
    const meta = (box: unknown) => ({
      type: 'root',
      meta: { name: 'T', description: 'd', icon: 'x', panels: [{ id: 'key', snap: 'top-right', box }] },
    });

    expect(validateStructure(meta({ width: 252, height: 545 })).valid).toBe(true);
    expect(validateStructure(meta({ height: 545 })).valid).toBe(true);
    // A CSS length would pass an unlisted key unchecked and resolve to NaN in the dock geometry.
    const res = validateStructure(meta({ width: '252px' }));
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.path.includes('box'))).toBe(true);
  });

  it('reports multiple nested errors in TemplateSchema', () => {
    const template = {
      type: 'root',
      meta: { name: 123, description: [], icon: null },
      routes: [{ path: 123 }],
    };
    const res = validateStructure(template);
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
  });
});

const themed = (theme: Record<string, unknown>) => ({ type: 'Column', theme, children: [] });

describe('a node-scoped theme', () => {
  it('accepts the current theme vocabulary', () => {
    const theme: Required<ThemeOverrides> = {
      schemaVersion: 6,
      themeName: 'dark',
      tints: 'wash',
      accentHue: 160,
      successHue: 145,
      warningHue: 80,
      dangerHue: 25,
      neutralHue: 278,
      saturation: 60,
      neutralSaturation: 22,
      accentSaturation: 45,
      successSaturation: 45,
      warningSaturation: 45,
      dangerSaturation: 45,
      palette: { saturation: 30, lightness: 10, hues: { purple: { hue: 305, lightness: 70 } } },
      accentLightness: 85,
      dangerLightness: 60,
      successLightness: 60,
      warningLightness: 70,
      polarity: 'dark',
      lightnessFloor: '16%',
      lightnessCeiling: '104%',
      roles: { page: 'oklch(18.5% 0.04 278)', accent: 'oklch(85% 0.12 160)', onAccent: 'oklch(20% 0.045 278)' },
      fontFamily: 'Inter, sans-serif',
      headingFontFamily: 'Fraunces, serif',
      monoFontFamily: 'JetBrains Mono, monospace',
      letterSpacing: '0.01em',
      lineHeight: '1.5',
      fontScale: 1.125,
      iconWeight: 'light',
      iconTextScale: 1.2,
      shadows: { md: '0 2px 4px rgb(0 0 0 / 0.2)', surface: 'sm' },
      motion: { durations: { '200': '120ms' }, easings: { out: 'linear' } },
      stateSteps: { hover: 0.03, active: 0.06 },
      gradients: { accent: 'linear-gradient(90deg, red, blue)' },
      scrollbar: { width: '8px', thumb: 'border-strong', thumbHover: '#888', radius: 'pill', inset: '2px' },
      glowIntensity: 'medium',
      surfaceImages: { surface: 'linear-gradient(red, blue)' },
      contrast: { more: { roles: { border: '#000' } } },
      fontFaces: [{ family: 'Face', src: 'data:font/woff2;base64,AAAA' }],
      texture: { grain: 0.4, blend: 'multiply', opacity: 0.5 },
      typeStyles: { heading: { weight: 300, letterSpacing: '-0.01em', color: 'accent-text' } },
      scales: { space: { '250': '10px' }, fontSize: { '50': '11px' } },
      components: { button: { radius: '0', variants: { soft: { borderWidth: '1.5px' } } } },
      controlRadius: '999px',
      surfaceRadius: '20px',
      tileRadius: '0',
      inputRadius: '14px',
      itemRadius: '6px',
      avatarRadius: '999px',
      borderWidth: '1px',
      stateDuration: '120ms',
      focusRingWidth: '2px',
      focusRingOffset: '2px',
      paragraphSpacing: '24px',
      controlPaddingX: '16px',
      controlGap: '8px',
      controlHeightOffset: '4px',
      surfacePadding: '24px',
      surfaceGap: '16px',
      tightGap: '4px',
      relatedGap: '8px',
      peersGap: '12px',
      regionGap: '24px',
      linesGap: '2px',
      groupGap: '16px',
      itemPaddingX: '12px',
      itemPaddingY: '8px',
      barPaddingX: '16px',
      barPaddingY: '12px',
      gutter: '16px',
      linkUnderlineOffset: '3px',
      linkUnderlineThickness: '1px',
      linkHoverUnderline: true,
      proseLinkUnderline: false,
      inputPadding: '12px',
      spacingScale: 1.1,
      radiusScale: 1,
      disabledOpacity: 0.5,
      shadowIntensity: 'subtle',
      surfaceOpacity: 0.9,
      surfaceBlur: 12,
      animationSpeed: 'fast',
      light: { polarity: 'light', lightnessFloor: '0%', roles: { page: '#fafafa' } },
      dark: { polarity: 'dark' },
    };
    expect(validateStructure(themed(theme)).errors).toEqual([]);
  });

  it('accepts every key a component can be themed by, for every size and every variant', () => {
    // Kept in step with the design system's list, which this schema once fell behind (iconSize).
    const SAMPLE: Record<string, string> = {
      type: 'body',
      borderStyle: 'dashed',
      borderSides: 'bottom',
      textTransform: 'uppercase',
      fontStyle: 'italic',
      fontFamily: 'heading',
      fontWeight: '600',
      fill: 'accent',
      text: '#fff',
      border: 'border',
      icon: 'text-faint',
      shadow: 'sm',
    };
    const one = Object.fromEntries(COMPONENT_THEME_KEYS.map((key) => [key, SAMPLE[key] ?? '1px'] as const));
    const theme = { components: { button: { ...one, sizes: { sm: one }, variants: { soft: one } } } };
    expect(validateStructure(themed(theme)).errors).toEqual([]);
  });

  it('accepts every state a component can be themed in, checked beside selected', () => {
    const look = { fill: 'accent-soft', text: 'text', border: 'border', borderWidth: '1px', shadow: 'sm' };
    const states = Object.fromEntries(COMPONENT_THEME_STATES.map((state) => [state, look] as const));
    expect(states).toHaveProperty('checked');
    const theme = { components: { 'table-row': { ...states, variants: { header: states } } } };
    expect(validateStructure(themed(theme)).errors).toEqual([]);
  });

  it("accepts a field's invalid state, and a type role or variant the theme names", () => {
    const theme = {
      roles: { alarm: '#be1e2d' },
      typeStyles: { kicker: { weight: 700, color: 'alarm' } },
      components: {
        input: { invalid: { border: 'alarm', fill: 'danger-soft', text: 'danger-text', shadow: '0 0 0 3px alarm' } },
        select: { variants: { quiet: { invalid: { border: 'danger' } } } },
        button: { type: 'kicker', variants: { pill: { radius: 'pill' } } },
      },
    };
    expect(validateStructure(themed(theme)).errors).toEqual([]);
    expect(validateStructure(themed({ components: { button: { type: 'kicker' } } })).valid).toBe(false);
  });

  it("accepts a variant's own sizes and parts where a component reads them, and refuses them elsewhere", () => {
    const theme = {
      components: {
        card: { variants: { today: { sizes: { sm: { padding: '6px' } } } } },
        switch: { variants: { compact: { parts: { thumb: { width: '10px' } } } } },
      },
    };
    expect(validateStructure(themed(theme)).errors).toEqual([]);
    const elsewhere = validateStructure(
      themed({ components: { button: { variants: { soft: { sizes: { sm: { padding: '4px' } } } } } } }),
    );
    expect(elsewhere.valid).toBe(false);
    expect(JSON.stringify(elsewhere.errors)).toContain('components.button.variants.soft.sizes');
  });

  it('refuses a value the theme writer would drop, saying where and why', () => {
    const { valid, errors } = validateStructure(
      themed({ components: { button: { fill: 'crimson' } }, scales: { space: { '400': '15' } } }),
    );
    expect(valid).toBe(false);
    const messages = errors.map((e) => JSON.stringify(e));
    expect(messages.some((m) => m.includes('components.button.fill') && m.includes('not a role or a colour'))).toBe(
      true,
    );
    expect(messages.some((m) => m.includes('scales.space.400'))).toBe(true);
  });

  it('refuses a side that names bookkeeping or another side', () => {
    expect(validateStructure(themed({ light: { schemaVersion: 6 } })).valid).toBe(false);
    expect(validateStructure(themed({ light: { dark: {} } })).valid).toBe(false);
  });

  it('accepts it at a template root', () => {
    const template = {
      id: 'themed',
      schemaVersion: 1,
      meta: { name: 'Themed', description: 'A themed template', icon: 'palette' },
      type: 'Column',
      theme: { schemaVersion: 6, polarity: 'dark', roles: { page: '#111' }, surfaceRadius: '20px' },
      children: [],
    };
    expect(validateStructure(template).errors).toEqual([]);
  });

  it('still accepts the keys polarity and the lightness range replaced', () => {
    expect(validateStructure(themed({ multiplier: -1, subtractor: '112%' })).valid).toBe(true);
  });

  it('accepts a role the token table defines', () => {
    expect(validateStructure(themed({ roles: { borderHover: '#333' } })).valid).toBe(true);
  });

  it('refuses a key the theme vocabulary does not have', () => {
    const { valid, errors } = validateStructure(themed({ polarity: 'dark', glow: '1' }));
    expect(valid).toBe(false);
    expect(errors.map((e) => e.message).join(' ')).toContain('glow');
  });

  it('takes a name the token table does not define as a colour of its own', () => {
    expect(validateStructure(themed({ roles: { sparkle: '#fff', wash: 'accent-50' } })).valid).toBe(true);
  });

  it('refuses a colour name a template could not write, and a pin that is no colour', () => {
    expect(validateStructure(themed({ roles: { navy: '#fff' } })).valid).toBe(false);
    expect(validateStructure(themed({ roles: { 'teal-400': '#fff' } })).valid).toBe(false);
    expect(validateStructure(themed({ roles: { sparkle: 'glittery' } })).valid).toBe(false);
  });

  it('refuses a value of the wrong type', () => {
    expect(validateStructure(themed({ polarity: 'dim' })).valid).toBe(false);
    expect(validateStructure(themed({ surfaceRadius: 20 })).valid).toBe(false);
  });
});
