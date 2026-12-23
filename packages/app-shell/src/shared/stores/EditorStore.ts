/**
 * EditorStore — what a template may reach of the editing session, and what the host's docks read.
 *
 * The session itself is `@we/editor`'s (`createEditorSession`, composed by `composeStores` over
 * {@link editorSessionHost}): chat, panels, history, the picker and the theme being edited. This is a
 * stub over it, and only what something outside the editor names:
 *
 * - the members a template names — opening a session, forking or starting a template from the host's
 *   picker, and that picker's state, which the host's naming dialog (a template) draws;
 * - where each editor panel opens, which the host's dock system reads by key, and the four actions
 *   the docks' close buttons call (`registries/editorDocks.ts`).
 *
 * Everything else the host reads of the session — the content mode, whether a template is being
 * edited — it reads off `editorSession` in the registry, which no template bag is built from.
 */
import type { EditorSession } from '@we/editor/session';
import type { DockEdge, DockSize } from '@we/module-shared';
import type { Accessor } from '@we/reactivity';
import type { ViewDraws } from '@we/schema-shared';

export interface EditorStore {
  // --- What a template names ---
  /** Opens an editing session on the app — the one named, made the agent's app first, or the one they are in. */
  editApp: (id?: string) => Promise<void>;
  /** The same, then asks for a name for a copy of it: how WE's own app, which is built in, is made one's own. */
  forkApp: (id?: string) => Promise<void>;
  /** Whether a session opened: asking to edit a built-in offers its fork instead. */
  enterTemplateEditing: (action?: 'edit' | 'fork' | 'fresh') => boolean;
  /** Opens the theme editor on `themeId`, or on the theme being edited, else the theme on screen. */
  enterThemeEditing: (themeId?: string) => void;
  startFork: () => void;
  startFresh: () => void;
  /**
   * Name a new view for a view slot — a row of `spaceSettings.viewSlots` — which is then made drawing what
   * the slot hands over, shown in the slot for this reader, and edited there. With a name, made in the
   * space with that name without asking.
   */
  startView: (slot: { id: string; label: string; accepts: ViewDraws }, name?: string) => void;
  /** Edit a view where it is drawn, copying a built-in one into the space first — see the session's `editView`. */
  editView: (id: string) => Promise<boolean>;
  /** The thing edited is built in. Never true in a session, which opens only on a saved template. */
  isReadOnly: Accessor<boolean>;
  pickerOpen: Accessor<boolean>;
  pickerAction: Accessor<'fork' | 'fresh' | 'view'>;
  pickerDefaultName: Accessor<string>;
  pickerDefaultIcon: Accessor<string>;
  pickerShowDestination: Accessor<boolean>;
  confirmPicker: (name: string, icon: string, destination: 'personal' | 'space') => Promise<void>;
  cancelPicker: () => void;

  // --- What the host's docks read ---
  /**
   * Where each panel should open, or `null` while it is closed — the keys the host's dock system
   * reads to place them. See `registries/editorDocks.ts`.
   */
  aiDockEdge: Accessor<DockEdge>;
  codeDockEdge: Accessor<DockEdge>;
  themeDockEdge: Accessor<DockEdge>;
  visualDockEdge: Accessor<DockEdge>;
  /** The opening size and overlay bid every editor panel shares. */
  editorDockSize: Accessor<DockSize>;
  editorDockFloat: Accessor<boolean>;
  /** The docks' close buttons, by the keys `editorDocks.ts` names. */
  close: () => void;
  closeCodePanel: () => void;
  closeThemePanel: () => void;
  toggleVisualPanel: () => void;
}

/** The stub over one composition's editing session. */
export function createEditorStore(session: EditorSession): EditorStore {
  return {
    editApp: session.editApp,
    forkApp: session.forkApp,
    enterTemplateEditing: session.enterTemplateEditing,
    enterThemeEditing: session.enterThemeEditing,
    startFork: session.startFork,
    startFresh: session.startFresh,
    startView: session.startView,
    editView: session.editView,
    isReadOnly: session.isReadOnly,
    pickerOpen: session.pickerOpen,
    pickerAction: session.pickerAction,
    pickerDefaultName: session.pickerDefaultName,
    pickerDefaultIcon: session.pickerDefaultIcon,
    pickerShowDestination: session.pickerShowDestination,
    confirmPicker: session.confirmPicker,
    cancelPicker: session.cancelPicker,

    aiDockEdge: session.aiDockEdge,
    codeDockEdge: session.codeDockEdge,
    themeDockEdge: session.themeDockEdge,
    visualDockEdge: session.visualDockEdge,
    editorDockSize: session.editorDockSize,
    editorDockFloat: session.editorDockFloat,
    close: session.close,
    closeCodePanel: session.closeCodePanel,
    closeThemePanel: session.closeThemePanel,
    toggleVisualPanel: session.toggleVisualPanel,
  };
}
