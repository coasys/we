import type { BundleTheme } from '@we/schema-shared';

import { glowTheme } from '../coasys/themes.ts';

/**
 * The two looks of Coasys calm.
 *
 * Dark is the shipping Coasys Glow, imported as it is. Glow is dark only, so light is its
 * counterpart: `coasysGlowLight` is built from Glow's own overrides and changes only what light
 * must change — polarity, the lightness range, the surface and text roles (Coasys Connect's light
 * paper), and the pastel palette, darkened so it can be read on white. Everything else is Glow's:
 * the hues and saturations, 22px cards, pill controls, flat shadows, strong glow, Bricolage Grotesque
 * (carried in Glow as a `data:` URL), the type roles and eyebrows, the outline button, the tree rows
 * and the tinted families.
 */
const glow = glowTheme.overrides;

/**
 * A card on the canvas, as the mockups draw one: its kind small, bold and upper case in the kind's colour
 * over a bold title in larger type, lines close together, a 14px corner, no shadow.
 */
const CANVAS_CARD = {
  'graph-card': {
    radius: '14px',
    padding: '10px 13px',
    fontSize: '14px',
    gap: '4px',
    shadow: 'none',
    selected: { borderWidth: '1.5px' },
  },
  'graph-card-kind': { fontSize: '0.6em', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' },
  'graph-card-title': { fontWeight: 700 },
  // The place a card has got to in its flow: a quiet line under the title, smaller than the title.
  'graph-card-state': { fontSize: '0.8em' },
};

const glowComponents = (glow.components ?? {}) as Record<string, unknown>;

export const coasysGlowDark: BundleTheme = {
  ...glowTheme,
  overrides: { ...glow, components: { ...glowComponents, ...CANVAS_CARD } },
};

/** Glow's roles that are not dark's own pins (surfaces, text levels, mint text): its tinted families. */
const DARK_PINS = new Set([
  'page',
  'chrome',
  'surfaceSunken',
  'surface',
  'surfaceRaised',
  'border',
  'borderStrong',
  'text',
  'textMuted',
  'textFaint',
  'onAccent',
  'accentText',
  'accentHover',
]);
const tints = Object.fromEntries(
  Object.entries((glow.roles ?? {}) as Record<string, string>).filter(([role]) => !DARK_PINS.has(role)),
);
const glowType = (glow.typeStyles ?? {}) as Record<string, Record<string, unknown>>;

export const coasysGlowLight: BundleTheme = {
  id: 'coasys-glow-light',
  name: 'Coasys Glow (light)',
  icon: 'sun',
  overrides: {
    ...(glow as object),
    components: { ...glowComponents, ...CANVAS_CARD },
    polarity: 'light',
    lightnessFloor: '0%',
    lightnessCeiling: '100%',
    // Connect's paper is a cool green-grey, not Glow's violet-grey: pressed and soft fills follow the neutral.
    neutralHue: 165,
    neutralSaturation: 18,
    accentLightness: 70,
    successLightness: 40,
    warningLightness: 55,
    dangerLightness: 45,
    palette: {
      lightness: 12,
      hues: {
        purple: { hue: 311, saturation: 60, lightness: 45 },
        cyan: { hue: 220, saturation: 70, lightness: 45 },
        orange: { hue: 50, saturation: 90, lightness: 40 },
        green: { hue: 156, saturation: 63, lightness: 36 },
      },
    },
    // Glow's page haze is for a dark page; the light page is flat paper.
    surfaceImages: undefined,
    roles: {
      ...tints,
      page: '#f5faf8',
      chrome: '#f5faf8',
      surfaceSunken: '#eaf3ef',
      surface: '#ffffff',
      surfaceRaised: '#ffffff',
      border: '#cfe0d9',
      borderStrong: '#a9c4b9',
      text: '#131533',
      textMuted: '#50586b',
      textFaint: '#6b7385',
      accent: '#4fd6a0',
      onAccent: '#131533',
      accentText: '#0b7a4b',
      accentHover: '#88f3b4',
    },
    typeStyles: {
      ...glowType,
      // Glow's eyebrow is text-faint on indigo; on paper it takes the accent ink.
      overline: { ...glowType.overline, color: 'accent-text' },
    },
  },
};
