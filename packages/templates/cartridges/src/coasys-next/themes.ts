import type { BundleTheme } from '@we/schema-shared';

import { coasysTheme, glowTheme } from '../coasys/themes.ts';

/** Glow's own component looks, which the variant keeps but for the tree's selected row. */
const glowComponents = glowTheme.overrides.components as { tree: Record<string, unknown> } & Record<string, unknown>;

/**
 * Glow as the redesign wears it. Two changes from the old app's:
 *
 * - The row you are on is lifted, with no bar on its leading edge. The redesign's one "selected" look
 *   is a fill (and, on a card, the theme's glow); the 3px mint bar was a second.
 * - Tiles are round: the rail's spaces and icons, and the space's picture on its card, as Nico's
 *   mockups draw them.
 */
export const glowNextTheme: BundleTheme = {
  ...glowTheme,
  id: 'coasys-next-glow',
  overrides: {
    ...glowTheme.overrides,
    tileRadius: '50%',
    components: {
      ...glowComponents,
      tree: { ...glowComponents.tree, selected: { fill: 'surfaceRaised', text: 'text' } },
    },
  },
};

/** Josh's theme, offered beside Glow as in the old app, under this bundle's own id. */
export const coasysNextTheme = { ...coasysTheme, id: 'coasys-next-theme' };
