/**
 * Shared Ground's two looks: Paper, black ink on warm off-white, and Grove, the declaration's green.
 *
 * Both are pinned role for role, because the target is a finished palette. The design leans on four
 * roles and leaves the rest derived:
 *
 * - `page` and `text` are the paper and the ink. The living drawings take the ink, so they follow.
 * - `surfaceInverse` / `onInverse` are what the page floods to when the reader reaches the
 *   declaration: green on Paper, paper on Grove. A flood is the page turning to its inverse, so it
 *   is a role, not a colour any node names.
 * - `accent` is the near-black green of the "Sign the declaration" button, and the ink the drawings
 *   darken to where they are active.
 *
 * Type is WE's own Mozilla Text throughout, a variable sans set light (400 display, 350 body), with
 * the labels in the system monospace on the `overline` role: 10px capitals tracked out.
 */
import type { BundleTheme } from '@we/schema-shared';
import type { FixtureTheme } from '@we/template-fixtures';

const SANS = "'Mozilla Text', 'DM Sans', system-ui, sans-serif";
/** The theme's mono face, the system stack WE ships, named in full so the label role can take it. */
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";

const typeStyles = {
  heading: { family: SANS, weight: 400, letterSpacing: '-0.025em', lineHeight: '1.06' },
  body: { family: SANS, weight: 350, letterSpacing: '-0.012em', lineHeight: '1.32' },
  control: { family: SANS, weight: 450, letterSpacing: '-0.01em' },
  overline: {
    family: MONO,
    size: '10px',
    weight: 400,
    letterSpacing: '0.055em',
    lineHeight: '1.3',
    textTransform: 'uppercase' as const,
  },
};

/** Square corners, hairline rules, no shadows: a printed page. */
const shape = {
  surfaceRadius: '0px',
  controlRadius: '0px',
  inputRadius: '0px',
  borderWidth: '1px',
  shadowIntensity: 'flat' as const,
  // A link fades to 0.58 under the pointer, between the scale's 550 and 600: its 600 is restated.
  scales: { opacity: { '600': '0.58' } },
};

/** Paper: the default. Black ink on #f7f6f5, rules at #d5d7d4. */
export const paper: FixtureTheme = {
  id: 'shared-ground-paper',
  name: 'Paper',
  icon: 'file',
  overrides: {
    // The current version, so nothing is migrated: an unversioned theme is read as version 1, whose
    // `accentText` is renamed to `onAccent` on the way in.
    schemaVersion: 7,
    polarity: 'light',
    neutralSaturation: 0,
    accentHue: 150,
    fontFamily: SANS,
    headingFontFamily: SANS,
    monoFontFamily: MONO,
    typeStyles,
    ...shape,
    roles: {
      page: '#f7f6f5',
      chrome: '#f7f6f5',
      surface: '#f7f6f5',
      surfaceRaised: '#ffffff',
      surfaceSunken: '#efeeec',
      surfaceHover: '#efeeec',
      // The flood: the declaration's green, and the paper set on it.
      surfaceInverse: '#1d3222',
      onInverse: '#f4f3ef',
      text: '#0b0b0b',
      textMuted: '#4b4f4c',
      textFaint: '#7d817e',
      border: '#d5d7d4',
      borderStrong: '#0b0b0b',
      borderHover: '#a9aca8',
      field: 'transparent',
      fieldHover: '#efeeec',
      focus: '#23764a',
      textSelection: 'rgb(35 118 74 / 0.22)',
      accent: '#0b1c13',
      accentHover: '#17492f',
      accentActive: '#17492f',
      onAccent: '#f7f6f5',
      accentSoft: '#e7ebe6',
      accentText: '#17492f',
      accentBorder: '#9fb3a3',
      selected: '#e7ebe6',
    },
  },
};

/**
 * Grove: the declaration's green as the whole page, paper-coloured ink, and a fine grain over it.
 * Its flood runs the other way, to paper.
 */
export const grove: BundleTheme = {
  id: 'shared-ground-grove',
  name: 'Grove',
  icon: 'tree',
  overrides: {
    schemaVersion: 7,
    polarity: 'dark',
    neutralSaturation: 12,
    accentHue: 150,
    fontFamily: SANS,
    headingFontFamily: SANS,
    monoFontFamily: MONO,
    typeStyles,
    ...shape,
    texture: { grain: 0.35, grainScale: 1.2, blend: 'soft-light', opacity: 0.55 },
    roles: {
      page: '#1d3222',
      chrome: '#1d3222',
      surface: '#1d3222',
      surfaceRaised: '#243a29',
      surfaceSunken: '#182a1c',
      surfaceHover: '#243a29',
      surfaceInverse: '#f7f6f5',
      onInverse: '#0b0b0b',
      text: '#f4f3ef',
      textMuted: '#c3cbc2',
      textFaint: '#8e9a8f',
      border: '#4a5d4d',
      borderStrong: '#f4f3ef',
      borderHover: '#6f8272',
      field: 'transparent',
      fieldHover: '#243a29',
      focus: '#a8d6ad',
      textSelection: 'rgb(168 214 173 / 0.28)',
      accent: '#efce80',
      accentHover: '#e9b681',
      accentActive: '#e9b681',
      onAccent: '#1d3222',
      accentSoft: '#2d4532',
      accentText: '#efce80',
      accentBorder: '#8d7b4c',
      selected: '#2d4532',
    },
  },
};
