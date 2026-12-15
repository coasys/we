/**
 * `@we/editor/session` — the editing session, on any reactivity.
 *
 * The editor's components are Solid; the session they drive is not. It is written against the
 * reactivity port (`@we/reactivity`) and the types in `hostTypes.ts`, so a host composes one from its
 * own state wherever it composes its stores, and tests run it on plain signals. Nothing this entry
 * reaches may load Solid: `pnpm check:neutral-stores` walks every file it imports and says which chain
 * reached Solid if one does.
 */
export { agentTurns, type PanelMessage } from './agentTurns';
export { createEditorSession } from './createEditorSession';
export { isEditorChord, pressEditorChord } from './editorChord';
export type {
  ChatMessage,
  ChatSummary,
  EditorChatsPort,
  EditorEditingTheme,
  EditorSession,
  EditorSessionHost,
  EditorTheme,
  EditTarget,
  EditTargetPort,
  TemplatePort,
  TemplateVersionEntry,
  ThemeLibraryPort,
} from '../hostTypes';
