/**
 * What the space's assistant may do on the person's screen, and how each is done.
 *
 * A short list on purpose. Each entry is a `shell` contract action a rail button or a template's
 * press already reaches — something the person could have pressed themselves — so the assistant
 * gains no reach a template lacks; it can take somebody to the place it is talking about. Nothing
 * here writes: a change to the space goes through the assistant's own tools, under the space's rules.
 */
import type { PointTarget, UiToolsetOptions } from '@we/agent-tools';

import type { EditorStore } from '../stores/EditorStore';
import { SPACE_SETTINGS_SECTIONS } from '../stores/shell/views';
import type { ShellStore } from '../stores/ShellStore';
import type { SpaceStore } from '../stores/SpaceStore';

/**
 * The parts of the host's screen the assistant may point at by name (`point_at`). Each is a node a
 * rail names with its `key`, which the renderer stamps on the page; the spotlight finds it by that
 * (`AssistantSpotlight.tsx`). A layout's own nodes need no entry: they are pointed at by id.
 */
export const ASSISTANT_POINT_TARGETS: PointTarget[] = [
  {
    name: 'space_settings_button',
    description:
      'The button in the rail that opens the space’s settings: its name and picture, people and what they may do, its look, features and workflows.',
  },
  { name: 'assistant_button', description: 'The button in the rail that opens and closes this conversation.' },
];

export interface ScreenActionDeps {
  shellStore: Pick<ShellStore, 'openSpaceSettings'>;
  editorStore: Pick<EditorStore, 'enterTemplateEditing' | 'enterThemeEditing'>;
  spaceStore: Pick<SpaceStore, 'moduleLaunchers' | 'launchModule'>;
}

export function assistantScreenActions(deps: ScreenActionDeps): UiToolsetOptions {
  return {
    actions: [
      {
        name: 'open_space_settings',
        description:
          'Opens the space’s settings: its name and picture, who is in it and what they may do, its look, its features, its words for things, and its workflows.',
        arg: { name: 'section', description: 'the part to open at', options: [...SPACE_SETTINGS_SECTIONS] },
      },
      {
        name: 'edit_layout',
        description: 'Opens the editor on the space’s layout, for changing it by hand.',
      },
      {
        name: 'edit_look',
        description: 'Opens the theme editor on the space’s look, for changing colours and type by hand.',
      },
      {
        name: 'open_panel',
        description:
          'Opens one of the space’s panels — a call, transcription, notes — as its button in the rail would. Pass its id; the ids are the ones the space has.',
        arg: { name: 'panel', description: 'the panel’s id' },
      },
    ],
    invoke(action, arg) {
      switch (action) {
        case 'open_space_settings':
          deps.shellStore.openSpaceSettings(arg);
          return Promise.resolve(`The settings are open${arg ? ` at ${arg}` : ''}.`);
        case 'edit_layout':
          return Promise.resolve(
            deps.editorStore.enterTemplateEditing('edit')
              ? 'The layout editor is open.'
              : 'The layout cannot be edited here; the person was offered a copy to edit instead.',
          );
        case 'edit_look':
          deps.editorStore.enterThemeEditing();
          return Promise.resolve('The theme editor is open.');
        case 'open_panel': {
          const launcher = deps.spaceStore.moduleLaunchers().find((l) => l.id === arg);
          if (!launcher) {
            const ids = deps.spaceStore
              .moduleLaunchers()
              .map((l) => l.id)
              .join(', ');
            return Promise.reject(
              new Error(`There is no panel "${arg ?? ''}" here. The panels are: ${ids || 'none'}.`),
            );
          }
          if (!launcher.active || launcher.concealed) deps.spaceStore.launchModule(launcher.id);
          return Promise.resolve(`The ${launcher.label} panel is open.`);
        }
        default:
          return Promise.reject(new Error(`Unknown action: ${action}`));
      }
    },
  };
}
