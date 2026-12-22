/**
 * Every control in the theme editor moves every built-in theme.
 *
 * A theme can state a colour so that no control reaches it: `oklch(0.67 0.155 255)` is exact and
 * dead, and moving the accent hue leaves the primary button where it was. That is how `slate` was
 * first written, on both its sides, and nothing failed. This moves each control on each theme and
 * side, and checks that the colours that control is about move with it. See "Writing a preset" in
 * docs/architecture/theming.md.
 */
import { describe, expect, it } from 'vitest';

import { roleColor } from './contrastCheck';
import type { ThemeOverrides, ThemeRole } from './overrides';
import { THEME_PRESETS } from './presets';
import { themeSides, withThemeSide } from './sides';

/** A control, how to move it from where the theme has it, and the roles that must follow. */
const CONTROLS: { name: string; move: (t: ThemeOverrides) => ThemeOverrides; roles: ThemeRole[] }[] = [
  {
    name: 'accent hue',
    move: (t) => ({ ...t, accentHue: ((t.accentHue ?? 288) + 40) % 360 }),
    roles: ['accent', 'accentText'],
  },
  {
    name: 'neutral hue',
    move: (t) => ({
      ...t,
      neutralHue: ((t.neutralHue ?? t.accentHue ?? 288) + 40) % 360,
      neutralSaturation: Math.max(t.neutralSaturation ?? 10, 10),
    }),
    // Borders rather than the card: a light theme's card is often pure white, which has no hue to move.
    roles: ['border', 'borderStrong'],
  },
  {
    name: 'success hue',
    move: (t) => ({ ...t, successHue: ((t.successHue ?? 145) + 40) % 360 }),
    roles: ['success', 'successText'],
  },
  {
    name: 'saturation',
    move: (t) => ({ ...t, saturation: (t.saturation ?? 60) / 2, accentSaturation: undefined }),
    roles: ['accent'],
  },
  {
    name: 'neutral saturation',
    move: (t) => ({ ...t, neutralSaturation: (t.neutralSaturation ?? 10) + 20 }),
    roles: ['border', 'borderStrong'],
  },
];

const differs = (a: ReturnType<typeof roleColor>, b: ReturnType<typeof roleColor>) =>
  !a || !b || Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) + Math.abs(a.a - b.a) * 255 > 1.5;

for (const [id, preset] of Object.entries(THEME_PRESETS)) {
  const sides = themeSides(preset.parameters);
  for (const side of sides.length
    ? (['dark', 'light'] as const).filter((s) => s === 'dark' || sides.includes(s))
    : [undefined]) {
    describe(`${id}${side ? ` (${side})` : ''}`, () => {
      const base = withThemeSide(preset.parameters, side);
      for (const control of CONTROLS) {
        it(`follows the ${control.name}`, () => {
          const moved = control.move(base);
          const stuck = control.roles.filter((role) => !differs(roleColor(role, base), roleColor(role, moved)));
          expect(stuck, `${id}: ${stuck.join(', ')} did not move with the ${control.name}`).toEqual([]);
        });
      }
    });
  }
}
