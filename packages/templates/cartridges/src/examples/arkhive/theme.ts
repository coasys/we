import { readFileSync } from 'node:fs';

import type { FixtureTheme } from '@we/template-fixtures';

/** Archivo Variable (SIL OFL 1.1, licence beside it in `assets/archivo-OFL.txt`), weight and width axes. */
const ARCHIVO = `data:font/woff2;base64,${readFileSync(new URL('./assets/archivo.woff2', import.meta.url)).toString('base64')}`;

/** The one family the design is set in. */
export const FACE = "'Archivo', 'Arial', sans-serif";

/**
 * The design's colours by their own names, for the marks drawn from data (seals, the Mementer, the
 * tale's timeline) where no role says the same thing. Everything a component draws reads the roles
 * below instead.
 */
export const INK = '#000000';
export const PAPER = '#eef0ea';
/** Secondary text: 5.9:1 on paper. */
export const PENCIL = '#5f615a';
/** Play, and each screen's one main action. */
export const GREEN = '#4fc214';
/** Time passed and settled; a card's back; "done". */
export const SAND = '#e1ddc8';
/** Now; the focus ring; unread; "waiting". */
export const BLUE = '#0078bf';
/** The Mementer's life ring, and one of the makers' inks. */
export const SUN = '#b8760b';
/** The Mementer's Game ring. */
export const MOON = '#58688c';
export const ERROR = '#b3261e';
/** The four inks a maker's seal is drawn in, picked by a hash of the maker's name. */
export const MAKER_INKS = [INK, BLUE, '#3f9a10', SUN] as const;

/**
 * Arkhive: paper, ink and one green.
 *
 * Light only. Every rule and border is ink at 2px, controls are pills, cards and panels are square.
 * One face, Archivo, does everything by weight and width: page titles at 900 set wide (118%),
 * section heads at 800/108%, the words on a button at 800/112%, reading copy at 400 and normal
 * width. Green is play and the one main action on a screen (a solid button), blue is now and the
 * focus ring, sand is time that has passed.
 */
export const arkhiveTheme: FixtureTheme = {
  id: 'arkhive-paper',
  name: 'Arkhive',
  icon: 'dot-outline',
  overrides: {
    schemaVersion: 7,
    polarity: 'light',
    neutralSaturation: 6,
    saturation: 80,
    lightnessFloor: '0%',
    lightnessCeiling: '100%',
    fontFamily: FACE,
    headingFontFamily: FACE,
    monoFontFamily: "ui-monospace, 'DejaVu Sans Mono', monospace",
    fontFaces: [{ family: 'Archivo', src: ARCHIVO, weight: '100 900', stretch: '62% 125%' }],
    typeStyles: {
      heading: { weight: 900, stretch: '118%', letterSpacing: '0', lineHeight: '1.05' },
      body: { size: '17px', weight: 400, lineHeight: '1.45' },
      label: { weight: 700, letterSpacing: '0', textTransform: 'none' },
      control: { weight: 800, stretch: '112%', letterSpacing: '0', textTransform: 'none' },
      badge: { size: '13px', weight: 700, letterSpacing: '0', textTransform: 'none' },
      overline: { size: '13px', weight: 800, stretch: '108%', letterSpacing: '0.02em', textTransform: 'none' },
    },
    surfaceRadius: '0px',
    controlRadius: '999px',
    inputRadius: '4px',
    borderWidth: '2px',
    focusRingWidth: '3px',
    shadowIntensity: 'flat',
    // Every control that frames itself is framed in ink: an outline pill, a text box, a select, the
    // answer bar.
    // The `border` role stays the faint row rule for everything else.
    components: {
      button: { variants: { outline: { border: 'border-strong', hover: { border: 'border-strong' } } } },
      input: { border: 'border-strong' },
      textarea: { border: 'border-strong' },
      select: { border: 'border-strong' },
      'capture-bar': { border: 'border-strong' },
    },
    roles: {
      page: PAPER,
      chrome: PAPER,
      surface: PAPER,
      surfaceRaised: PAPER,
      // Sand: what has passed, a card's back, a well.
      surfaceSunken: SAND,
      surfaceHover: 'color-mix(in srgb, #000000 6%, #eef0ea)',
      surfaceInverse: INK,
      onInverse: PAPER,
      text: INK,
      textMuted: PENCIL,
      textFaint: PENCIL,
      // Row rules are ink at 13%; every border that frames something is ink.
      border: 'color-mix(in srgb, #000000 13%, transparent)',
      borderStrong: INK,
      // Inputs are white, framed in ink.
      field: '#ffffff',
      fieldHover: '#ffffff',
      // A segmented control's chosen part: ink, with paper words.
      selected: INK,
      onSelected: PAPER,
      controlSurface: 'color-mix(in srgb, #000000 8%, transparent)',
      accent: GREEN,
      accentHover: '#46ad12',
      accentActive: '#3f9a10',
      onAccent: INK,
      accentText: '#2f7a0b',
      accentSoft: 'color-mix(in srgb, #4fc214 32%, transparent)',
      focus: BLUE,
      success: GREEN,
      onSuccess: INK,
      successSoft: 'color-mix(in srgb, #4fc214 32%, transparent)',
      warning: SUN,
      danger: ERROR,
      dangerSoft: 'color-mix(in srgb, #b3261e 14%, transparent)',
      blue: BLUE,
      blueSoft: 'color-mix(in srgb, #0078bf 16%, transparent)',
      orange: SUN,
      purple: MOON,
      green: GREEN,
      yellow: SAND,
    },
  },
};
