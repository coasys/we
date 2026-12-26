/**
 * The shell's own panels, as docks.
 *
 * One so far: a space's settings. It is here rather than in `slotRegistry`'s body for the reason
 * `editorDocks.ts` is — a dock is a contract of four store keys and a node, and reading that beside
 * fifteen `slotRegistry.register` calls hides which of them takes room from the app.
 *
 * ## Registered rather than contributed
 *
 * A feature module declares `docks` through `defineModule` and the host wires them up. The shell is
 * not a module — it is the thing modules plug into — so its dock is registered directly, and its
 * keys resolve against `hostDockStores.shell` rather than a module store. Exactly the arrangement
 * the editor's four panels already use; see {@link registerEditorDocks}.
 *
 * ## Why space settings is the shell's and not a module's
 *
 * Because it is the way *back*. It holds the controls that turn modules on, choose the template and
 * pick the theme, so a deployment where it could be uninstalled is one where a space can be
 * configured into a state with no way out of it. Same argument the chrome rail's own docblock makes
 * about the gear being outside the launcher list.
 */
import type { SchemaNode } from '@we/schema-shared';

import { dockFrame, dockRegistry } from './dockRegistry';
import { slotRegistry } from './slotRegistry';

/** The id the shell's docks read their keys from. See `hostDockStores`. */
export const SHELL_DOCK_STORE_ID = 'shell';

/** Unique across every dock, module-contributed ones included. */
export const SPACE_SETTINGS_DOCK_ID = 'shell:space-settings';
/** WE's own settings, as a panel. See `AppSettingsPanel.tsx`. */
export const APP_SETTINGS_DOCK_ID = 'shell:app-settings';

/**
 * Where the assistant comes along its edge: before every other dock, so it holds the edge and every
 * other panel opens inboard of it. A dock's `order` is its place along an edge counted from the
 * outside (`edgeGroups`), and a module's panel that names none is at 0.
 *
 * The assistant is the one panel about the whole screen rather than a part of it. Placed by order
 * like the rest, a panel opened after it — the editor's inspector, a module's — went outside it, and
 * stood between the assistant and the layout it was changing.
 */
export const ASSISTANT_DOCK_ORDER = -100;

/** The id the assistant's dock reads its keys from: the assistant store. See `hostDockStores`. */
export const ASSISTANT_DOCK_STORE_ID = 'assistant';
export const ASSISTANT_DOCK_ID = 'shell:assistant';

/**
 * Register the shell's panels as docks.
 *
 * Called from `registerCoreSlots`. The order puts this after the editor's panels and before the
 * chrome rail, which is where it belongs on the right edge: the rail is chrome the panels slide,
 * and a dock's `order` decides only how two panels on one edge break a tie.
 *
 * No `size` key, so the host's `md` applies — 440px, the width every other docked panel opens at.
 * No `float` key either, so it opens displacing: settings are read *alongside* the space they
 * configure, which is the case docking exists for and the whole point of not being an overlay.
 */
export function registerShellDocks(): void {
  /*
    The app's own panel where the app in use brings one (`Bundle.spacePanel`), drawn with its bag;
    WE's otherwise. A component, because it switches bags — see `SpacePanel.tsx`.
  */
  const spacePanel: SchemaNode = { type: 'SpacePanel' };
  dockRegistry.register({
    id: SPACE_SETTINGS_DOCK_ID,
    moduleId: SHELL_DOCK_STORE_ID,
    edge: 'spaceSettingsEdge',
    // What its header and tab say. Without it `dockTitle` falls back to the store id: "Shell".
    title: 'Space settings',
    /*
      Written out under the `shell` contract, where chrome's bag holds it, rather than as a key on
      the shell store: a contract member is not reachable under its store, so the frame's close
      drawn as `shellStore.closeSpaceSettings` took the click and did nothing.
    */
    closeAction: { $invoke: 'shell.closeSpaceSettings' },
    node: spacePanel,
    order: 24,
    // Inboard of the assistant and WE's settings, beside the space it is about, and outside every
    // template's panel: see `DockRequest.holdsEdge`.
    holdsEdge: 2,
    /*
      Unframed, as the assistant is: the hub brings its own top — the space, where in its settings,
      a way to widen it and a close — rather than a titlebar saying "Space settings" over it.
    */
    frame: 'none',
    // Widened, it is the app's settings page for the space: beside the rail, which stays.
    fullScreen: 'app',
    // On a phone, a sheet up from the bottom over everything: the hub's tiles want the whole width.
    phone: 'sheet',
  });
  slotRegistry.register({
    anchor: 'dock-right',
    order: 24,
    id: `dock:${SPACE_SETTINGS_DOCK_ID}`,
    node: dockFrame(dockRegistry.get(SPACE_SETTINGS_DOCK_ID)!, spacePanel),
  });

  /*
    WE's settings, as space settings are: a panel beside the space rather than a page over it, in the
    same format (its own top, widened to the app's page beside the rail). Only where no app of its
    own is in use; an app keeps the Settings page it places (`provideSettingsPanel`).
  */
  const appSettingsNode: SchemaNode = { type: 'AppSettingsPanel' };
  dockRegistry.register({
    id: APP_SETTINGS_DOCK_ID,
    moduleId: SHELL_DOCK_STORE_ID,
    edge: 'appSettingsEdge',
    title: 'Settings',
    closeAction: { $invoke: 'shell.closeAppSettings' },
    node: appSettingsNode,
    // Outside space settings, which stays beside the space it is about; inboard of the assistant.
    order: 25,
    holdsEdge: 1,
    frame: 'none',
    fullScreen: 'app',
    phone: 'sheet',
    // About the whole app, as the assistant is: it opens beside Home, Messages or Activity too.
    besideOverlays: true,
  });
  slotRegistry.register({
    anchor: 'dock-right',
    order: 25,
    id: `dock:${APP_SETTINGS_DOCK_ID}`,
    node: dockFrame(dockRegistry.get(APP_SETTINGS_DOCK_ID)!, appSettingsNode),
  });

  /*
    The assistant, at the right edge outside every other panel (`ASSISTANT_DOCK_ORDER`). The app's
    rather than the template's for the reason settings are: a template the assistant is changing
    could otherwise remove the thing changing it. While a space is new the store answers no edge,
    and the same body is drawn over the whole of the space instead (`core:assistantCentred`).

    Unframed: it brings its own top (where it is, which conversation, a close) rather than a
    titlebar saying "Assistant" over it. The sidebar's Assistant entry puts it away and brings it back.
  */
  const assistantNode: SchemaNode = { type: 'AssistantPanel' };
  dockRegistry.register({
    id: ASSISTANT_DOCK_ID,
    moduleId: ASSISTANT_DOCK_STORE_ID,
    name: 'assistant',
    edge: 'assistantEdge',
    // Under the `shell` contract, as settings' close is: the store itself is not in chrome's bag.
    closeAction: { $invoke: 'shell.closeAssistant' },
    node: assistantNode,
    order: ASSISTANT_DOCK_ORDER,
    // Against the edge, outside every other panel, and on screen beside a shell page too.
    holdsEdge: 0,
    besideOverlays: true,
    title: 'Assistant',
    frame: 'none',
    // Full screen up to the app's rail, as settings: the way to everywhere else stays beside it.
    fullScreen: 'app',
  });
  slotRegistry.register({
    anchor: 'dock-right',
    order: ASSISTANT_DOCK_ORDER,
    id: `dock:${ASSISTANT_DOCK_ID}`,
    node: dockFrame(dockRegistry.get(ASSISTANT_DOCK_ID)!, assistantNode),
  });
}
