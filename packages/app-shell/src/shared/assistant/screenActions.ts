/**
 * What the space's assistant may do on the person's screen, and how each is done.
 *
 * A short list on purpose. Each entry is something the person could have pressed themselves — a rail
 * button, a sidebar entry, a template's press — so the assistant gains no reach a template lacks; it
 * can take somebody to the place it is talking about. Nothing here writes: a change to the space
 * goes through the assistant's own tools, under the space's rules.
 *
 * Two kinds ask first (`confirm`): a press that begins something with the person's microphone or
 * camera (a call), and one that takes them out of the space this conversation belongs to. Opening a
 * dialog does not ask: the dialog is the question. Never here: signing out, deleting a space, keys
 * and identity, anything on the way to signing in.
 */
import type { PointTarget, UiToolsetOptions } from '@we/agent-tools';
import type { Accessor } from '@we/reactivity';

import type { EditorStore } from '../stores/EditorStore';
import { MARKETPLACE_TABS, MY_SETTINGS_SECTIONS, SPACE_SETTINGS_SECTIONS } from '../stores/shell/views';
import type { ShellStore } from '../stores/ShellStore';
import type { LauncherRow } from '../stores/space/types';
import type { SpaceStore } from '../stores/SpaceStore';

/**
 * The space's layout in the editor, as the assistant panel's switch and the assistant drive it: the
 * editing session the rail's layout button opens, in visual editing or in preview.
 */
export interface LayoutEditing {
  /** The space keeps its own copy of the layout, which is the only one edited from here. */
  available: Accessor<boolean>;
  /** The layout is being edited by hand now: a part can be selected and changed. */
  visual: Accessor<boolean>;
  /**
   * Into visual editing, opening the editor first where it is not open; or back to preview, the
   * layout as everyone sees it. False where it could not go in: a built-in layout offers a copy.
   */
  set: (visual: boolean) => boolean;
  /** Close the editor. */
  stop: () => void;
}

/** A rail button's key, as the spotlight finds it — see `ChromeRail.schema.ts` and `accountRail.ts`. */
const KEYED_TARGETS: Record<string, { key: string; description: string }> = {
  space_settings_button: {
    key: 'space-settings',
    description:
      'The button in the rail that opens the space’s settings: its name and picture, people and what they may do, its look, features and workflows.',
  },
  assistant_button: {
    key: 'assistant',
    description: 'The button in the rail that opens and closes this conversation.',
  },
  edit_toggle_button: {
    key: 'assistant-edit-toggle',
    description:
      'The switch at the top of this conversation between editing the layout by hand (the pencil) and seeing it as everyone does (the eye).',
  },
  my_settings_button: {
    key: 'app-settings',
    description: 'The Settings entry at the foot of the sidebar: the person’s own settings, not the space’s.',
  },
  marketplace_button: {
    key: 'marketplace',
    description: 'The Marketplace entry in the sidebar: templates, views, themes and apps to install.',
  },
  new_space_button: { key: 'create-space', description: 'The sidebar’s “Create a space”, under the spaces.' },
  join_space_button: {
    key: 'join-space',
    description: 'The sidebar’s “Join a space”, under the spaces: where an invitation’s address goes.',
  },
};

/** The rail's module buttons share one key: each is found by where it comes in the rail. */
const LAUNCHER_KEY = 'module-launcher';
const PANEL = 'panel:';

/**
 * The parts of the host's screen the assistant may point at by name (`point_at`), as they are now:
 * the fixed ones, and a `panel:<id>` for each of the space's rail buttons. A layout's own nodes need
 * no entry: they are pointed at by id.
 */
export function assistantPointTargets(launchers: LauncherRow[]): PointTarget[] {
  return [
    ...Object.entries(KEYED_TARGETS).map(([name, { description }]) => ({ name, description })),
    ...launchers.map((l) => ({
      name: `${PANEL}${l.id}`,
      description: `The rail button “${l.label}”${l.starts ? `; pressing it starts ${l.starts}` : ''}.`,
    })),
  ];
}

/**
 * Where a target is on the page: the selector, and which of its matches. Undefined for a name that is
 * not one of {@link assistantPointTargets}.
 */
export function pointSelector(
  target: string,
  launchers: LauncherRow[],
): { selector: string; nth?: number } | undefined {
  if (target.startsWith(PANEL)) {
    const nth = launchers.findIndex((l) => l.id === target.slice(PANEL.length));
    return nth < 0 ? undefined : { selector: `[data-we-key="${LAUNCHER_KEY}"]`, nth };
  }
  const keyed = KEYED_TARGETS[target];
  return keyed ? { selector: `[data-we-key="${keyed.key}"]` } : undefined;
}

export interface ScreenActionDeps {
  shellStore: Pick<ShellStore, 'openSpaceSettings' | 'openView' | 'openCreateSpace' | 'openJoinSpace'>;
  editorStore: Pick<EditorStore, 'enterThemeEditing'>;
  spaceStore: Pick<SpaceStore, 'moduleLaunchers' | 'launchModule' | 'spaces' | 'currentSpace' | 'navigateToSpace'>;
  layout: LayoutEditing;
}

const NO_LAYOUT = 'The layout cannot be edited from here: it is not one this space keeps as its own.';

export function assistantScreenActions(deps: ScreenActionDeps): UiToolsetOptions {
  const launcher = (id: string | undefined) => deps.spaceStore.moduleLaunchers().find((l) => l.id === id);
  const spaceNamed = (name: string | undefined) => {
    const wanted = (name ?? '').trim().toLowerCase();
    const rows = deps.spaceStore.spaces().filter((s) => s.kind !== 'joinable' && s.name);
    return (
      rows.find((s) => s.name.toLowerCase() === wanted) ??
      (wanted ? rows.find((s) => s.name.toLowerCase().includes(wanted)) : undefined)
    );
  };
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
        description:
          'Switches the space’s layout to visual editing, where the person selects a part and changes it by hand. The same as the pencil at the top of this conversation.',
      },
      {
        name: 'preview_layout',
        description:
          'Switches the layout back from visual editing to preview: as everyone sees it, with the editor still open. The same as the eye at the top of this conversation.',
      },
      { name: 'stop_editing', description: 'Closes the layout editor.' },
      {
        name: 'edit_look',
        description: 'Opens the theme editor on the space’s look, for changing colours and type by hand.',
      },
      {
        name: 'open_panel',
        description:
          'Presses one of the space’s rail buttons — a call, transcription, notes — as the person would. Pass its id; the ids are the ones the space has (each `panel:<id>` among the point targets).',
        arg: { name: 'panel', description: 'the rail button’s id' },
        confirm: (arg) => {
          const starts = launcher(arg)?.starts;
          return starts ? `Start ${starts}?` : undefined;
        },
      },
      {
        name: 'open_my_settings',
        description: `Opens the person’s own settings (not the space’s), at a section: ${MY_SETTINGS_SECTIONS.map((s) => `${s.name} (${s.holds})`).join(', ')}.`,
        arg: { name: 'section', description: 'the section', options: MY_SETTINGS_SECTIONS.map((s) => s.name) },
      },
      {
        name: 'open_marketplace',
        description:
          'Opens the marketplace, where templates, views, themes, parts, apps, kinds of record, flows and rules are found and installed.',
        arg: { name: 'tab', description: 'the tab to open at', options: [...MARKETPLACE_TABS] },
      },
      {
        name: 'open_my_library',
        description:
          'Opens their own library: what they have kept from their spaces and installed, drawn as it looks, on the marketplace’s shelves.',
        arg: { name: 'tab', description: 'the shelf to open at', options: [...MARKETPLACE_TABS] },
      },
      {
        name: 'go_to_space',
        description:
          'Takes the person to another of their spaces, by its name. This conversation stays with this space, so the reply ends there: say anything else first.',
        arg: { name: 'space', description: 'the space’s name' },
        confirm: (arg) => {
          const space = spaceNamed(arg);
          return space ? `Go to ${space.name}? This conversation stays here.` : undefined;
        },
      },
      {
        name: 'start_new_space',
        description: 'Opens the dialog for making a new space. The person fills it in themselves.',
      },
      {
        name: 'join_space',
        description: 'Opens the dialog for joining a space by the address an invitation gave them.',
        arg: { name: 'link', description: 'the invitation’s address, if they gave it' },
      },
    ],
    invoke(action, arg) {
      switch (action) {
        case 'open_space_settings':
          deps.shellStore.openSpaceSettings(arg);
          return Promise.resolve(`The settings are open${arg ? ` at ${arg}` : ''}.`);
        case 'edit_layout':
          if (!deps.layout.available()) return Promise.reject(new Error(NO_LAYOUT));
          return Promise.resolve(
            deps.layout.set(true)
              ? 'The layout is in visual editing: they can select a part and change it by hand.'
              : 'The layout cannot be edited here; the person was offered a copy to edit instead.',
          );
        case 'preview_layout':
          deps.layout.set(false);
          return Promise.resolve('The layout is in preview, as everyone sees it.');
        case 'stop_editing':
          deps.layout.stop();
          return Promise.resolve('The layout editor is closed.');
        case 'edit_look':
          deps.editorStore.enterThemeEditing();
          return Promise.resolve('The theme editor is open.');
        case 'open_panel': {
          const found = launcher(arg);
          if (!found) {
            const ids = deps.spaceStore
              .moduleLaunchers()
              .map((l) => l.id)
              .join(', ');
            return Promise.reject(
              new Error(`There is no panel "${arg ?? ''}" here. The panels are: ${ids || 'none'}.`),
            );
          }
          if (found.active && !found.concealed) return Promise.resolve(`${found.label} is already in front of them.`);
          deps.spaceStore.launchModule(found.id);
          // Said as what happened, so the reply cannot tell them it was left for them to press.
          return Promise.resolve(
            found.starts
              ? `Pressed “${found.label}”: that started ${found.starts}, as the person agreed. It is running now.`
              : `Pressed “${found.label}”: its panel is open.`,
          );
        }
        case 'open_my_settings': {
          const section = MY_SETTINGS_SECTIONS.find((s) => s.name === arg) ?? MY_SETTINGS_SECTIONS[0];
          deps.shellStore.openView('settings', section.path);
          return Promise.resolve(`Their own settings are open at ${section.name}.`);
        }
        case 'open_marketplace': {
          const tab = arg && MARKETPLACE_TABS.includes(arg) ? arg : MARKETPLACE_TABS[0];
          deps.shellStore.openView('marketplace', `/${tab}`);
          return Promise.resolve(`The marketplace is open at ${tab}.`);
        }
        case 'open_my_library': {
          const tab = arg && MARKETPLACE_TABS.includes(arg) ? arg : 'parts';
          deps.shellStore.openView('marketplace', `/${tab}?shelf=mine`);
          return Promise.resolve(`Their library is open at ${tab}.`);
        }
        case 'go_to_space': {
          const space = spaceNamed(arg);
          if (!space) {
            const names = deps.spaceStore
              .spaces()
              .filter((s) => s.kind !== 'joinable' && s.name)
              .map((s) => s.name)
              .join(', ');
            return Promise.reject(
              new Error(`They have no space called "${arg ?? ''}". Their spaces: ${names || 'none'}.`),
            );
          }
          if (deps.spaceStore.currentSpace()?.id === space.recordId && space.recordId)
            return Promise.resolve(`They are in ${space.name} already.`);
          void deps.spaceStore.navigateToSpace(space.spaceId);
          return Promise.resolve({
            text: `They are in ${space.name} now.`,
            ends: `Here is ${space.name}. Its own assistant is in its panel, for anything you want to change there.`,
          });
        }
        case 'start_new_space':
          deps.shellStore.openCreateSpace();
          return Promise.resolve('The dialog for a new space is open, for them to fill in.');
        case 'join_space':
          deps.shellStore.openJoinSpace(arg);
          return Promise.resolve(`The dialog for joining a space is open${arg ? ', with the address in it' : ''}.`);
        default:
          return Promise.reject(new Error(`Unknown action: ${action}`));
      }
    },
  };
}
