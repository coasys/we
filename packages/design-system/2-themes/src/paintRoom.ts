/**
 * How far past its own box anything in a theme can paint: the room a scrolling box keeps inside its
 * edges so a glow or a ring drawn by what it holds is not cut off flat.
 *
 * Measured from the theme rather than assumed. The glow is the usual reach (`glowIntensity`, as wide
 * as `shadow: 'glow'` spreads), but a theme may draw its own: a selected card lit wider than the glow,
 * a tile ringed a gap off its edge. Every halo the theme declares on a component, in any state or
 * variant, counts: a shadow centred on its box, a glow or a ring. A drop shadow does not (an offset
 * layer, a modal's `0 24px 60px`, or a token such as `'md'`): it lifts something floating, which does
 * not sit inside a scroller's edge, and counting the modal's put 84px of room round every list.
 *
 * Written as `--we-paint-room`, read where a box scrolls (`scrollRoomPadding` in @we/design-utils).
 * A theme that paints nothing past its boxes writes 0, and nothing moves.
 */
import type { ThemeOverrides } from './overrides';

/** How far `shadow: 'glow'` reaches at each `glowIntensity`, in px: its blur. */
export const GLOW_REACH: Record<NonNullable<ThemeOverrides['glowIntensity']>, number> = {
  none: 0,
  subtle: 10,
  medium: 16,
  strong: 24,
};

/** The variable a scrolling box reads its room from. */
export const PAINT_ROOM_VAR = '--we-paint-room';

/** Splits a shadow list at its top-level commas, so `color-mix(…, …)` stays one layer. */
function layers(shadow: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < shadow.length; i++) {
    const c = shadow[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      out.push(shadow.slice(start, i));
      start = i + 1;
    }
  }
  out.push(shadow.slice(start));
  return out.map((l) => l.trim()).filter(Boolean);
}

/** Drops any `(…)` group, so the lengths a layer is made of are what is left to read. */
function withoutFunctions(layer: string): string {
  let out = '';
  let depth = 0;
  for (const c of layer) {
    if (c === '(') depth++;
    if (depth === 0) out += c;
    if (c === ')') depth--;
  }
  return out;
}

/**
 * How far one shadow value's halos paint past its box, in px: its centred layers. Inset layers paint
 * inside and an offset layer is a drop shadow (see the module comment), so neither counts;
 * `glow` is the glow's reach; another word (a token, `none`) counts nothing. A length in anything but
 * px, or a `var()` in a length's place, cannot be measured here and counts nothing either.
 */
export function shadowReach(shadow: string, glow: number): number {
  const value = shadow.trim();
  if (value === 'glow') return glow;
  let reach = 0;
  for (const layer of layers(value)) {
    if (/\binset\b/.test(layer)) continue;
    const lengths = withoutFunctions(layer)
      .split(/\s+/)
      .filter((part) => /^-?\d*\.?\d+(px)?$/.test(part))
      .map((part) => parseFloat(part));
    if (lengths.length < 2) continue;
    const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
    if (x !== 0 || y !== 0) continue;
    reach = Math.max(reach, Math.max(0, blur) + Math.max(0, spread));
  }
  return reach;
}

/** Every `shadow` a theme declares on its components, at any depth: states, variants, sizes, parts. */
function componentShadows(node: unknown, found: string[] = []): string[] {
  if (!node || typeof node !== 'object') return found;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (typeof value === 'string' && /(^|-)shadow$/i.test(key)) found.push(value);
    else if (typeof value === 'object') componentShadows(value, found);
  }
  return found;
}

/** The theme's paint room, in px. */
export function paintRoom(theme: Pick<ThemeOverrides, 'glowIntensity' | 'components'>): number {
  const glow = theme.glowIntensity ? GLOW_REACH[theme.glowIntensity] : 0;
  const declared = componentShadows(theme.components).map((s) => shadowReach(s, glow));
  // `shadow: 'glow'` on a template's card is not in the theme, so the glow counts whether or not a
  // component names it.
  return Math.ceil(Math.max(glow, ...declared));
}
