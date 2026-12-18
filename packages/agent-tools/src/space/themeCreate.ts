/**
 * theme_create — a new theme for the space, made by the host.
 *
 * A space tool rather than part of the theme record toolset because making a theme is the app's
 * work: a theme started from a built-in one takes that theme's settings as they are drawn, which
 * only the screen showing it knows. The record toolset edits a theme once it exists
 * (`theme_read`, `theme_update`).
 */
import type { SessionToolset } from '../core/conversation';
import { THEME_READ, THEME_UPDATE } from '../records/theme/themeToolset';

export const THEME_CREATE = 'theme_create';

export interface ThemeCreateOptions {
  /**
   * Make a theme in the space, started from `from` (a theme's id) or from the space's own theme, and
   * make it the space's theme. Answers its record id.
   */
  createTheme(input: { name: string; icon?: string; from?: string }): Promise<string>;
}

export function createThemeCreateToolset(options: ThemeCreateOptions): SessionToolset {
  return {
    tools: [
      {
        name: THEME_CREATE,
        description:
          'Make a new theme for this space and make it the space’s look, starting from the theme on screen or ' +
          `from \`from\`: a theme’s id here, or an example’s theme as find_building_blocks lists it ` +
          `("field-notes/theme:paper"). Answers the new theme’s id: then read it with ${THEME_READ} and change ` +
          `its colours, type and shape with ${THEME_UPDATE}. Make one when the person wants a look of the space’s ` +
          'own; change the space’s existing theme when it already has one.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'What the theme is called, as the person will see it.' },
            icon: { type: 'string', description: 'A Phosphor icon name, e.g. "leaf".' },
            from: {
              type: 'string',
              description:
                'The id of a theme to start from. Absent: the theme on screen, dark where that is dark. Name one for a light look.',
            },
          },
          required: ['name'],
        },
        writes: true,
        confirm: (args) =>
          `Give this space a new look of its own${typeof args.name === 'string' && args.name ? `, ${args.name}` : ''}, for everyone in it?`,
      },
    ],
    async call(_name, args) {
      const name = typeof args.name === 'string' ? args.name.trim() : '';
      if (!name) return { text: 'Error: Give the theme a `name`.' };
      const id = await options.createTheme({
        name,
        ...(typeof args.icon === 'string' && args.icon ? { icon: args.icon } : {}),
        ...(typeof args.from === 'string' && args.from ? { from: args.from } : {}),
      });
      if (!id) return { text: 'Error: The theme could not be made.' };
      return {
        text: `Made the theme ${id} and made it this space’s look. Read it with ${THEME_READ} to change it.`,
        wrote: [{ entity: 'Theme', id, change: 'created' }],
      };
    },
  };
}
