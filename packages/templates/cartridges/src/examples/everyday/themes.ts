/**
 * Everyday's three looks. Each was drawn as a finished palette and is pinned role for role, so no
 * piece of the kit names a colour and any of the three can be put on a page made of them.
 *
 * Noticeboard is a village hall's board: cool white, cobalt, marigold. Ledger is a register kept by
 * hand: celadon stock, oxblood, hairlines and square corners. Lantern is the hall after dark:
 * aubergine, apricot and mint, with big soft corners and no lines.
 */
import { readFileSync } from 'node:fs';

import type { BundleTheme } from '@we/schema-shared';
import type { FixtureTheme } from '@we/template-fixtures';

const font = (file: string) =>
  `data:font/woff2;base64,${readFileSync(new URL(`./assets/${file}`, import.meta.url)).toString('base64')}`;

const BRICOLAGE = { family: 'EV Bricolage', src: font('bricolage.woff2'), weight: '200 800' };
const INSTRUMENT = { family: 'EV Instrument', src: font('instrument-sans.woff2'), weight: '400 700' };
const YOUNG = { family: 'EV Young Serif', src: font('young-serif.woff2'), weight: '400' };
const FIGTREE = { family: 'EV Figtree', src: font('figtree.woff2'), weight: '300 900' };
const stack = (family: string, fallback = 'system-ui, sans-serif') => `'${family}', ${fallback}`;

/** A colour as it is used: filled, as a tint behind words, and as the words on that tint. */
type Tone = [solid: string, soft: string, text: string];

interface Palette {
  page: string;
  surface: string;
  sunken: string;
  ink: string;
  muted: string;
  faint: string;
  line: string;
  lineStrong: string;
  hover: string;
  active: string;
  accent: Tone;
  accentHover: string;
  accentActive: string;
  onAccent: string;
  onWarning: string;
  onSolid: string;
  danger: Tone;
  success: Tone;
  warning: Tone;
  blue: Tone;
  pink: Tone;
  teal: Tone;
  purple: Tone;
}

const tone = (name: string, [solid, soft, text]: Tone) => ({
  [name]: solid,
  [`${name}Soft`]: soft,
  [`${name}Text`]: text,
});

const roles = (p: Palette) => ({
  page: p.page,
  chrome: p.page,
  surface: p.surface,
  surfaceRaised: p.surface,
  surfaceSunken: p.sunken,
  surfaceInverse: p.ink,
  onInverse: p.page,
  surfaceHover: p.hover,
  surfaceActive: p.active,
  itemHover: p.hover,
  field: p.surface,
  fieldHover: p.hover,
  controlSurface: p.sunken,
  text: p.ink,
  textMuted: p.muted,
  textFaint: p.faint,
  border: p.line,
  borderStrong: p.lineStrong,
  borderHover: p.faint,
  focus: p.accent[0],
  ...tone('accent', p.accent),
  accentHover: p.accentHover,
  accentActive: p.accentActive,
  accentBorder: p.accent[0],
  onAccent: p.onAccent,
  selected: p.accent[1],
  ...tone('danger', p.danger),
  onDanger: p.onSolid,
  ...tone('success', p.success),
  onSuccess: p.onSolid,
  ...tone('warning', p.warning),
  onWarning: p.onWarning,
  ...tone('orange', p.warning),
  ...tone('yellow', p.warning),
  ...tone('blue', p.blue),
  ...tone('pink', p.pink),
  ...tone('teal', p.teal),
  ...tone('purple', p.purple),
});

/** The type roles every look shares: the display face set tight, labels in sentence case. */
const typeStyles = (heading: { family: string; weight: number; letterSpacing: string; lineHeight: string }) => ({
  heading,
  body: { lineHeight: '1.5' },
  overline: { weight: 600, size: '13px', letterSpacing: '0', textTransform: 'none' },
  control: { weight: 600 },
});

export const noticeboard: FixtureTheme = {
  id: 'everyday-noticeboard',
  name: 'Noticeboard',
  icon: 'push-pin',
  overrides: {
    schemaVersion: 7,
    polarity: 'light',
    accentHue: 266,
    fontFamily: stack('EV Instrument'),
    headingFontFamily: stack('EV Bricolage'),
    fontFaces: [BRICOLAGE, INSTRUMENT],
    typeStyles: typeStyles({
      family: stack('EV Bricolage'),
      weight: 720,
      letterSpacing: '-0.035em',
      lineHeight: '1.06',
    }),
    surfaceRadius: '14px',
    controlRadius: '9px',
    inputRadius: '9px',
    avatarRadius: '50%',
    shadowIntensity: 'flat',
    roles: roles({
      page: '#f1f3fa',
      surface: '#ffffff',
      sunken: '#e6eaf6',
      ink: '#131a3a',
      muted: '#4c5475',
      faint: '#646c8e',
      line: '#d5dbee',
      lineStrong: '#131a3a',
      hover: '#e9edf8',
      active: '#dde3f3',
      accent: ['#2541d8', '#e0e6ff', '#2036b8'],
      accentHover: '#1e37bd',
      accentActive: '#1a2fa1',
      onAccent: '#ffffff',
      onWarning: '#131a3a',
      onSolid: '#ffffff',
      danger: ['#d02f3c', '#fde4e4', '#ab1f2c'],
      success: ['#12855b', '#d8f2e6', '#0b6544'],
      warning: ['#ffb81f', '#fff0cc', '#7d5200'],
      blue: ['#2541d8', '#e0e6ff', '#2036b8'],
      pink: ['#f47ba5', '#fde3ed', '#a3265a'],
      teal: ['#2bb39a', '#d5f3ec', '#0b6656'],
      purple: ['#7a5bd6', '#ebe5fb', '#5636ad'],
    }),
  },
};

export const ledger: BundleTheme = {
  id: 'everyday-ledger',
  name: 'Ledger',
  icon: 'book-bookmark',
  overrides: {
    schemaVersion: 7,
    polarity: 'light',
    accentHue: 28,
    fontFamily: stack('EV Instrument'),
    headingFontFamily: stack('EV Young Serif', 'Georgia, serif'),
    fontFaces: [YOUNG, INSTRUMENT],
    typeStyles: typeStyles({
      family: stack('EV Young Serif', 'Georgia, serif'),
      weight: 400,
      letterSpacing: '-0.015em',
      lineHeight: '1.1',
    }),
    surfaceRadius: '0px',
    controlRadius: '0px',
    inputRadius: '0px',
    avatarRadius: '50%',
    shadowIntensity: 'flat',
    roles: roles({
      page: '#e6ece2',
      surface: '#f4f7f0',
      sunken: '#d9e2d4',
      ink: '#1b2921',
      muted: '#465449',
      faint: '#5c6a5f',
      line: '#b7c4b3',
      lineStrong: '#1b2921',
      hover: '#dde5d8',
      active: '#d0dacb',
      accent: ['#85281f', '#eeddd2', '#7a2219'],
      accentHover: '#712018',
      accentActive: '#5f1a13',
      onAccent: '#fdf4ee',
      onWarning: '#1b2921',
      onSolid: '#f4f7f0',
      danger: ['#b3261a', '#f3dcd3', '#93190f'],
      success: ['#2c6b49', '#cfe3d2', '#1f5237'],
      warning: ['#c88a1e', '#efe5c4', '#6b4a08'],
      blue: ['#35566f', '#d3dfe4', '#27445a'],
      pink: ['#a3566a', '#ecdcdb', '#7b3448'],
      teal: ['#3c7f74', '#cbe2db', '#215a50'],
      purple: ['#66577f', '#dfdbe4', '#4a3d62'],
    }),
  },
};

export const lantern: BundleTheme = {
  id: 'everyday-lantern',
  name: 'Lantern',
  icon: 'lamp',
  overrides: {
    schemaVersion: 7,
    polarity: 'dark',
    accentHue: 62,
    fontFamily: stack('EV Figtree'),
    headingFontFamily: stack('EV Figtree'),
    fontFaces: [FIGTREE],
    typeStyles: typeStyles({
      family: stack('EV Figtree'),
      weight: 750,
      letterSpacing: '-0.03em',
      lineHeight: '1.08',
    }),
    surfaceRadius: '24px',
    controlRadius: '9999px',
    inputRadius: '9999px',
    avatarRadius: '50%',
    shadowIntensity: 'flat',
    roles: roles({
      page: '#1b1322',
      surface: '#281d31',
      sunken: '#34273e',
      ink: '#f8eef3',
      muted: '#c5b3c9',
      faint: '#a693ac',
      line: '#3b2d46',
      lineStrong: '#6a5577',
      hover: '#30243a',
      active: '#3b2d46',
      accent: ['#ffab66', '#4a2f2b', '#ffbe88'],
      accentHover: '#ffbb82',
      accentActive: '#f59a50',
      onAccent: '#2b1608',
      onWarning: '#2b1608',
      onSolid: '#1b1322',
      danger: ['#ff7a7a', '#4d2430', '#ff9f9f'],
      success: ['#7fe0b4', '#1f4039', '#93ebc4'],
      warning: ['#ffd76a', '#463a26', '#ffdf8a'],
      blue: ['#8fb4ff', '#2a3357', '#adc8ff'],
      pink: ['#ff8fc0', '#4c2542', '#ffacd0'],
      teal: ['#7fe0b4', '#1f4039', '#93ebc4'],
      purple: ['#b99bff', '#38294f', '#cdb8ff'],
    }),
  },
};
