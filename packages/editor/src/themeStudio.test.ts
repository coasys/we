import { describe, expect, it } from 'vitest';

import { measureContrast, measureElevation, roleContrast } from './themeAudit';
import { SHAPE_PRESETS } from './themeOptions';
import {
  colourSummary,
  componentsSummary,
  contrastLabel,
  contrastSpan,
  COOL_HUE,
  cssSummary,
  depthSummary,
  hueName,
  neutralTemperature,
  presetOf,
  shapeSummary,
  spanPatch,
  temperaturePatch,
  textureSummary,
  typeSummary,
  WARM_HUE,
} from './themeStudio';

describe('neutral temperature', () => {
  it('reads a theme with no neutral hue as grey', () => {
    expect(neutralTemperature({})).toBe(0);
  });

  it('round-trips through the patch it writes, at both ends and the middle', () => {
    for (const t of [-1, -0.5, 0.25, 1]) {
      expect(neutralTemperature(temperaturePatch(t))).toBeCloseTo(t, 1);
    }
    expect(temperaturePatch(-0.5).neutralHue).toBe(COOL_HUE);
    expect(temperaturePatch(0.5).neutralHue).toBe(WARM_HUE);
    expect(temperaturePatch(0).neutralSaturation).toBe(0);
  });

  it('reads a blue-grey theme as cool', () => {
    expect(neutralTemperature({ neutralHue: 258, neutralSaturation: 30 })).toBeLessThan(-0.5);
  });
});

describe('contrast span', () => {
  it('is the distance between the ramp’s ends, defaulting to the whole of it', () => {
    expect(contrastSpan({})).toBe(100);
    expect(contrastSpan({ lightnessFloor: '20%', lightnessCeiling: '121%' })).toBe(101);
  });

  it('narrows or widens about the same middle, so a dark theme stays dark', () => {
    const dark = { lightnessFloor: '20%', lightnessCeiling: '120%' };
    const soft = spanPatch(dark, 70);
    expect(soft).toEqual({ lightnessFloor: '35%', lightnessCeiling: '105%' });
    expect(contrastSpan(soft)).toBe(70);
    expect(contrastLabel(70)).toBe('Soft');
  });

  it('never takes the floor below zero', () => {
    expect(spanPatch({}, 120).lightnessFloor).toBe('0%');
  });
});

describe('summaries', () => {
  it('names the accent and the neutrals', () => {
    expect(hueName(255)).toBe('Blue');
    expect(hueName(360 + 160)).toBe('Moss');
    expect(colourSummary({ accentHue: 255, neutralHue: COOL_HUE, neutralSaturation: 40 })).toBe(
      'Blue accent · cool neutrals',
    );
  });

  it('says the face and the heading weight', () => {
    expect(typeSummary({})).toBe('DM Sans');
    expect(typeSummary({ fontFamily: "'Mozilla Text', serif", typeStyles: { heading: { weight: '650' } } })).toBe(
      'Mozilla Text · 650 headings',
    );
  });

  it('names a shape preset, or the corners it sets', () => {
    expect(presetOf({ ...SHAPE_PRESETS.pill }, SHAPE_PRESETS)).toBe('pill');
    expect(shapeSummary({ ...SHAPE_PRESETS.pill })).toBe('Pill corners');
    expect(shapeSummary({ surfaceRadius: 'var(--we-radius-400)', controlRadius: 'var(--we-radius-pill)' })).toBe(
      'LG cards · pill buttons',
    );
  });

  it('counts what is set and says none otherwise', () => {
    expect(depthSummary({ shadowIntensity: 'subtle', surfaceBlur: 8 })).toBe('Subtle shadows · 8px blur');
    expect(textureSummary({})).toBe('None');
    expect(textureSummary({ surfaceImages: { page: 'linear-gradient(red, blue)' } })).toBe('1 surface');
    expect(componentsSummary({ components: { button: { radius: '0' }, card: { shadow: 'lg' } } })).toBe('2 changed');
    expect(cssSummary('')).toBe('None');
    expect(cssSummary('a {\n  color: red;\n}\n')).toBe('3 lines');
  });
});

describe('the audit', () => {
  const black = 'rgb(0, 0, 0)';
  const white = 'rgb(255, 255, 255)';

  it('passes dark text on a light page, and fails grey on grey', () => {
    expect(measureContrast({ text: black, page: white }).some((f) => f.fg === 'text')).toBe(false);
    const findings = measureContrast({ text: 'rgb(150, 150, 150)', page: 'rgb(170, 170, 170)' });
    expect(findings.find((f) => f.fg === 'text' && f.bg === 'page')?.apcaOnly).toBe(false);
  });

  it('says when the surfaces stack upside down', () => {
    expect(measureElevation({ page: white, surface: black, surfaceRaised: black, surfaceSunken: black })).toEqual([
      'Cards sit below the page, so they read as holes rather than objects.',
    ]);
  });

  it('measures one role against the surface its pair names', () => {
    expect(roleContrast({ text: black, page: white }, 'text')).toMatchObject({ passes: true, against: 'page' });
    expect(roleContrast({}, 'surface')).toBeNull();
  });
});
