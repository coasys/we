/**
 * The theme studio's own reading of a theme: the few broad controls it leads with — how warm the
 * neutrals are, how much contrast the ramp spans — written as the theme's ordinary settings, and the
 * one-line summary each folded section shows of where it stands.
 *
 * Pure, so the studio stays a view of them and the rules can be tested without it.
 */
import type { ThemeOverrides } from '@we/schema-shared';

import {
  FONT_OPTIONS,
  RADIUS_OPTIONS,
  SHAPE_PRESETS,
  type ShapePreset,
  SPACING_PRESETS,
  type SpacingPreset,
} from './themeOptions';

// ─── Neutrals, cool to warm ────────────────────────────────────────────────────────────────────

/** The neutral hue at each end: a blue-grey and a paper. OKLCH angles. */
export const COOL_HUE = 250;
export const WARM_HUE = 70;
/** The neutral saturation at either end of the slider; the middle is a true grey. */
export const TEMPERATURE_SATURATION = 40;
/** What the ramp's neutral saturation is when a theme says nothing (`neutralSaturation`'s default). */
const DEFAULT_NEUTRAL_SATURATION = 20;

/**
 * How warm the neutrals read, from -1 (cool grey) through 0 (grey) to 1 (warm paper): how far the
 * neutral hue leans towards the warm end, times how saturated it is.
 */
export function neutralTemperature(theme: ThemeOverrides): number {
  const hue = theme.neutralHue;
  const saturation = theme.neutralSaturation ?? DEFAULT_NEUTRAL_SATURATION;
  if (hue === undefined) return 0;
  const lean = Math.cos(((hue - WARM_HUE) * Math.PI) / 180);
  return clamp((lean * saturation) / TEMPERATURE_SATURATION, -1, 1);
}

/** The neutral settings a temperature writes: the hue at its end, and the saturation its distance from grey. */
export function temperaturePatch(temperature: number): Pick<ThemeOverrides, 'neutralHue' | 'neutralSaturation'> {
  const t = clamp(temperature, -1, 1);
  return {
    neutralHue: t >= 0 ? WARM_HUE : COOL_HUE,
    neutralSaturation: Math.round(Math.abs(t) * TEMPERATURE_SATURATION),
  };
}

export function temperatureLabel(temperature: number): string {
  if (temperature <= -0.5) return 'Cool';
  if (temperature < -0.15) return 'Cool-ish';
  if (temperature <= 0.15) return 'Grey';
  if (temperature < 0.5) return 'Warm-ish';
  return 'Warm';
}

// ─── Contrast, soft to crisp ───────────────────────────────────────────────────────────────────

/** The span of the lightness ramp the contrast slider covers, in percent: softest to crispest. */
export const SPAN_MIN = 60;
export const SPAN_MAX = 120;

const percent = (value: string | number | undefined, fallback: number) => {
  if (value === undefined) return fallback;
  const n = parseFloat(String(value));
  return Number.isNaN(n) ? fallback : n;
};

/**
 * How much of the lightness ramp the theme spans — the distance between its darkest and lightest —
 * which is what contrast is in a theme: a narrow span is soft, a full one stark.
 */
export function contrastSpan(theme: ThemeOverrides): number {
  return percent(theme.lightnessCeiling, 100) - percent(theme.lightnessFloor, 0);
}

/** The ramp's ends at a new span, about the same middle, so the theme keeps its light or dark. */
export function spanPatch(
  theme: ThemeOverrides,
  span: number,
): Pick<ThemeOverrides, 'lightnessFloor' | 'lightnessCeiling'> {
  const floor = percent(theme.lightnessFloor, 0);
  const ceiling = percent(theme.lightnessCeiling, 100);
  const middle = (floor + ceiling) / 2;
  const half = clamp(span, SPAN_MIN, SPAN_MAX) / 2;
  const round = (n: number) => `${Math.round(n * 2) / 2}%`;
  return { lightnessFloor: round(Math.max(0, middle - half)), lightnessCeiling: round(middle + half) };
}

export function contrastLabel(span: number): string {
  if (span < 80) return 'Soft';
  if (span < 95) return 'Gentle';
  if (span <= 105) return 'Standard';
  return 'Crisp';
}

// ─── The accent, by name ───────────────────────────────────────────────────────────────────────

/** Names for hues around the OKLCH wheel, by the angle each starts at. */
const HUE_NAMES: [number, string][] = [
  [0, 'Rose'],
  [20, 'Red'],
  [45, 'Orange'],
  [75, 'Amber'],
  [100, 'Lime'],
  [125, 'Green'],
  [160, 'Moss'],
  [180, 'Teal'],
  [205, 'Cyan'],
  [230, 'Sky'],
  [250, 'Blue'],
  [270, 'Indigo'],
  [290, 'Violet'],
  [315, 'Purple'],
  [340, 'Pink'],
];

/** A hue's name: the last named angle at or below it. */
export function hueName(hue: number): string {
  const h = ((hue % 360) + 360) % 360;
  let name = HUE_NAMES[0][1];
  for (const [at, n] of HUE_NAMES) if (h >= at) name = n;
  return name;
}

/** Accent hues to offer as one-press suggestions, spread round the wheel. */
export const ACCENT_SUGGESTIONS = [155, 195, 255, 40, 330];

// ─── Section summaries ─────────────────────────────────────────────────────────────────────────

const labelOf = (options: { value: string; label: string }[], value: string | undefined, fallback: string) =>
  options.find((o) => o.value === (value ?? ''))?.label ?? fallback;

/** The first face named in a font stack, unquoted. */
function faceOf(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const known = FONT_OPTIONS.find((o) => o.value === stack);
  if (known && known.value !== 'default') return known.label;
  const first = stack
    .split(',')[0]
    ?.trim()
    .replace(/^['"]|['"]$/g, '');
  return first || undefined;
}

function matchesPreset<T extends Record<string, string | undefined>>(theme: ThemeOverrides, preset: T): boolean {
  return Object.entries(preset).every(([key, value]) => (theme[key as keyof ThemeOverrides] ?? undefined) === value);
}

/** Which of a set of presets the theme matches exactly, if any. */
export function presetOf<P extends string>(
  theme: ThemeOverrides,
  presets: Record<P, Record<string, string | undefined>>,
): P | undefined {
  return (Object.keys(presets) as P[]).find((name) => matchesPreset(theme, presets[name]));
}

export function colourSummary(theme: ThemeOverrides): string {
  const accent = theme.accentHue !== undefined ? `${hueName(theme.accentHue)} accent` : 'Default accent';
  return `${accent} · ${temperatureLabel(neutralTemperature(theme)).toLowerCase()} neutrals`;
}

export function typeSummary(theme: ThemeOverrides): string {
  const face = faceOf(theme.fontFamily) ?? 'DM Sans';
  const weight = theme.typeStyles?.heading?.weight;
  return weight ? `${face} · ${weight} headings` : face;
}

const SHAPE_NAMES: Record<ShapePreset, string> = {
  sharp: 'Sharp',
  default: 'Default',
  rounded: 'Rounded',
  pill: 'Pill',
};
const SPACING_NAMES: Record<SpacingPreset, string> = { compact: 'compact', comfortable: 'normal', spacious: 'roomy' };

export function shapeSummary(theme: ThemeOverrides): string {
  const preset = presetOf(theme, SHAPE_PRESETS);
  const shape = preset
    ? `${SHAPE_NAMES[preset]} corners`
    : `${labelOf(RADIUS_OPTIONS, theme.surfaceRadius, 'Custom')} cards · ${labelOf(RADIUS_OPTIONS, theme.controlRadius, 'custom').toLowerCase()} buttons`;
  const spacing = presetOf(theme, SPACING_PRESETS);
  return spacing && spacing !== 'comfortable' ? `${shape} · ${SPACING_NAMES[spacing]}` : shape;
}

const SHADOW_NAMES: Record<string, string> = {
  flat: 'Flat',
  subtle: 'Subtle shadows',
  elevated: 'Elevated shadows',
  dramatic: 'Dramatic shadows',
};

export function depthSummary(theme: ThemeOverrides): string {
  const shadows = theme.shadowIntensity
    ? (SHADOW_NAMES[theme.shadowIntensity] ?? theme.shadowIntensity)
    : 'Default shadows';
  const blur = theme.surfaceBlur ? ` · ${theme.surfaceBlur}px blur` : '';
  const opacity =
    theme.surfaceOpacity !== undefined && theme.surfaceOpacity < 1
      ? ` · ${Math.round(theme.surfaceOpacity * 100)}% surfaces`
      : '';
  return `${shadows}${blur}${opacity}`;
}

export function textureSummary(theme: ThemeOverrides): string {
  const n = Object.values(theme.surfaceImages ?? {}).filter(Boolean).length;
  return n === 0 ? 'None' : n === 1 ? '1 surface' : `${n} surfaces`;
}

const SPEED_NAMES: Record<string, string> = { none: 'None', fast: 'Fast', normal: 'Normal', slow: 'Slow' };

export function motionSummary(theme: ThemeOverrides): string {
  return SPEED_NAMES[theme.animationSpeed ?? 'normal'] ?? 'Normal';
}

export function componentsSummary(theme: ThemeOverrides): string {
  const n = Object.keys(theme.components ?? {}).length;
  return n === 0 ? 'None changed' : `${n} changed`;
}

export function cssSummary(css: string | null | undefined): string {
  const lines = (css ?? '').split('\n').filter((line) => line.trim()).length;
  return lines === 0 ? 'None' : lines === 1 ? '1 line' : `${lines} lines`;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
