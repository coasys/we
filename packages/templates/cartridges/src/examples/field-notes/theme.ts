import { readFileSync } from 'node:fs';

import type { FixtureTheme } from '@we/template-fixtures';

const font = (file: string) =>
  `data:font/woff;base64,${readFileSync(new URL(`./assets/${file}`, import.meta.url)).toString('base64')}`;

/** The three faces the design is set in, under the names the theme gives them. */
export const PRESS = "'FN Press', 'Arial Narrow', sans-serif";
export const COND = "'FN Cond', 'Arial Narrow', sans-serif";
export const MONO = "'FN Mono', 'Courier New', monospace";
const SERIF = "Georgia, 'Times New Roman', serif";

/**
 * Newsprint: grey paper, black ink, one bold narrow face for everything that shouts.
 *
 * Greys only — the neutrals carry no hue and the accent is the ink itself, so a solid button is a
 * black chip and a selected filter inverts. The palette keeps its colour for the disciplines' spot
 * marks. Four faces, each a type role: Press (Liberation Sans Narrow Bold) for every heading, Cond
 * (Open Sans Condensed Bold) as the body face and every control, Mono (DejaVu Sans Mono) for the
 * micro kickers, and Georgia for reading copy. Corners are small (6px panels, 3px controls), and a
 * procedural grain lies over everything as it does in print.
 *
 * The faces are open-licence subsets (SIL OFL / the Liberation and DejaVu licences), carried here.
 */
export const fieldNotesTheme: FixtureTheme = {
  id: 'field-notes-newsprint',
  name: 'Newsprint',
  icon: 'newspaper',
  overrides: {
    // The version it was written against, so a later migration knows what it has.
    schemaVersion: 7,
    polarity: 'light',
    neutralSaturation: 0,
    saturation: 75,
    lightnessFloor: '8%',
    lightnessCeiling: '96%',
    fontFamily: COND,
    headingFontFamily: PRESS,
    monoFontFamily: MONO,
    fontFaces: [
      { family: 'FN Press', src: font('press.woff'), weight: '100 900' },
      { family: 'FN Cond', src: font('condensed.woff'), weight: '100 900' },
      // One weight, so a bold run in mono is the synthetic bold the design's nav uses.
      { family: 'FN Mono', src: font('mono.woff'), weight: '400' },
    ],
    typeStyles: {
      heading: { weight: 700, letterSpacing: '-0.04em', lineHeight: '0.95', textTransform: 'uppercase' },
      body: { family: SERIF, weight: 400, lineHeight: '1.3' },
      label: { family: COND, weight: 700, textTransform: 'uppercase', letterSpacing: '-0.02em' },
      control: { family: COND, weight: 700, textTransform: 'uppercase', letterSpacing: '0' },
      overline: {
        family: MONO,
        size: 'clamp(9px, 0.72cqi, 12px)',
        weight: 400,
        letterSpacing: '-0.055em',
        lineHeight: '1.22',
        textTransform: 'uppercase',
      },
    },
    texture: { grain: 0.25, blend: 'multiply', opacity: 0.2 },
    surfaceRadius: '6px',
    controlRadius: '3px',
    inputRadius: '3px',
    borderWidth: '1.4px',
    shadowIntensity: 'flat',
    roles: {
      page: '#e9e9e9',
      chrome: '#e9e9e9',
      // The grey panels and cards.
      surface: '#cecece',
      // The plate grey under an image that has not arrived, and a list row lifted.
      surfaceSunken: '#cbcbcb',
      surfaceHover: '#cbcbcb',
      surfaceInverse: '#191919',
      onInverse: '#e0e0e0',
      text: '#161616',
      textMuted: '#4a4a4a',
      textFaint: '#777777',
      border: '#969696',
      borderStrong: '#161616',
      // The ink is the accent: a solid button is a black chip.
      accent: '#161616',
      accentHover: '#363636',
      accentActive: '#414141',
      onAccent: '#e9e9e9',
      accentText: '#161616',
    },
  },
};
