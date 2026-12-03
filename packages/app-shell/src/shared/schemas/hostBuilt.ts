/**
 * WE's chrome as the host builds it in code, for the schema CLI to read.
 *
 * Most of WE's chrome is written as schema in `@we/template-shell`, and `pnpm validate:schemas`
 * reads it there. Some is not: the frame a docked panel is drawn in — its grip, title bar, snap menu
 * and the buttons that fold, stow and maximise it — is built per dock by `dockFrame`, a module's
 * panel is wrapped in its gate and its interface's composition by `moduleDockNode`, and the slot
 * registry composes the boot screen, the modals and the docks into what `TemplateProvider` draws.
 * Those name store members as any schema does, and a measurement that left them out under-counted
 * WE's own chrome.
 *
 * So they are exported here as nodes: everything the core slots hold once registered, each dock's
 * contents, and one panel in its frame as a module's panels are built — one frame, since every dock's
 * is built by the same code and counting each would count that code once per dock. Nothing imports
 * this file; it exists to be read, after everything else, by `--host-built`. What the slots hold that
 * `@we/template-shell` already exports is the same object, which the CLI counts once, where it is
 * written.
 *
 * Measured, not validated: a frame reads its dock's keys from the host's dock stores, which no schema
 * context knows.
 */
import type { SchemaNode } from '@we/schema-shared';

import { dockCloseButton, dockRegistry } from '../registries/dockRegistry';
import { moduleDockNode } from '../registries/moduleRegistry';
import { panelContent } from '../registries/panelContents';
import { ENABLED_SECTIONS, noSectionsNode, notHereNode } from '../registries/sectionRoutes';
import { registerCoreSlots, slotRegistry } from '../registries/slotRegistry';

if (!slotRegistry.get('core:bootScreen')) registerCoreSlots();

const docks = dockRegistry.ordered();

/** Every node the core slots hold but the docks' frames: the boot screen, the rail, the host's modals and prompts. */
export const coreSlots: SchemaNode = {
  type: 'Column',
  children: [
    ...slotRegistry.nodes({ except: new Set(docks.map((dock) => `dock:${dock.id}`)) }),
    ...slotRegistry.promptNodes(),
  ],
};

/**
 * Each registered dock's close button, as its frame draws it. The one part of a frame that differs
 * per dock: a store member it invokes is named nowhere else, and a member no schema names is taken
 * for host wiring and left out of the bag the frame is drawn with.
 */
export const dockCloseButtons: SchemaNode = {
  type: 'Column',
  children: docks.filter((dock) => dock.close || dock.closeAction).map((dock) => dockCloseButton(dock)),
};

/** What each dock holds: space settings, and the editor's panels with the design controls. */
export const dockContents: SchemaNode = { type: 'Column', children: docks.map((dock) => dock.node) };

/**
 * A module's panel in its chrome, as `moduleRegistry` builds every one: a closing the host owns, a
 * size, a float and a shape, so every control a frame can carry is drawn.
 */
export const modulePanel: SchemaNode = moduleDockNode(
  {
    id: 'module:panel',
    moduleId: 'module',
    name: 'panel',
    title: 'A module’s panel',
    node: { type: 'we-text', children: ['The module’s own composition'] },
    edge: 'edge',
    size: 'size',
    float: 'float',
    min: 'min',
    aspect: 'aspect',
    closeAction: { $invoke: 'layoutStore.closeModulePanel', args: ['module:panel'] },
  },
  'panel',
);

/**
 * What that panel's frame draws inside it, which the frame does not hold: a frame registers its
 * content with the panel host, which draws it once wherever the panel is. Without it the gate that
 * hands the panel to the interface's own composition went unmeasured.
 */
export const modulePanelContent: SchemaNode = panelContent('module:panel') ?? { type: 'Column' };

/**
 * What the host writes into a template's space routes: the gate on each section's route and the
 * pages drawn when an address names no section the space has. See `registries/sectionRoutes.ts`.
 */
export const sectionRoutes: SchemaNode = {
  type: '$if',
  props: { condition: { $: `count(${ENABLED_SECTIONS})` }, then: notHereNode, else: noSectionsNode },
};
