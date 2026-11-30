/**
 * EditorStore — the editor's state: chat sessions and messages per template,
 * panel visibility and widths, preview/visual mode, unified template+theme undo/redo, and the
 * fork/fresh picker. A built-in template is forked, never edited (`enterTemplateEditing`), so
 * every session is over a template that saves in place.
 *
 * The AI half of a session is deliberately elsewhere: the model runs on the node, reached through
 * `LanguageModelPort.converse`; prompt assembly, the tool definitions, patch application and the
 * request loop live in `@we/agent-tools` — this store orchestrates them against its own
 * signals, and never learns which model or provider answered.
 *
 * Every write to the template goes through the edit target (`editTarget.ts`), which hands it to the
 * template store's live document for what is edited — so an edit redraws the nodes it touched.
 */
import { countedPatches, prepareTemplateRequest, runEditSession } from '@we/agent-tools';
import type { ConversationTurn, LanguageModelStatus } from '@we/backend-shared';
import { AgentUnavailableError } from '@we/backend-shared';
import { operationCatalog } from '@we/entities';
import type { DockEdge, DockSize } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { contextData, setLocalWarningSink, TEMPLATE_SCHEMA_VERSION } from '@we/schema-shared';
import { buildValidationContext, withEntities, withOperations } from '@we/schema-shared';

import { agentTurns } from '../agentTurns';
import { distinctSignal } from '../distinctSignal';
import {
  appendMessage,
  chatMessages,
  chatsAbout,
  type ChatSummary,
  clearChat,
  deleteChat,
  startChat,
} from '../editorChats';
import { isEditorChord, pressEditorChord } from '../editorChord';
import type { FirstScreen } from '../firstScreen';
import type { PlatformPort } from '../platform/port';
import { registerHostDockStore, unregisterHostDockStore } from '../registries/dockRegistry';
import { EDITOR_STORE_ID } from '../registries/editorDocks';
import { sameTemplateContent } from '../templateSync';
import type { Toasts } from '../toasts';
import { deepClone } from '../utils';
import type { DatasetStore } from './DatasetStore';
import type { EditTargetPort } from './editTarget';
import type { SessionStore } from './SessionStore';
import type { ShapeStore } from './ShapeStore';
import type { TemplateStore } from './TemplateStore';
import type { EditingTheme, ThemeStore } from './ThemeStore';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt?: string;
  status?: 'sending' | 'streaming' | 'sent' | 'error';
}

type HistoryEntry = { type: 'template'; snapshot: TemplateSchema } | { type: 'theme'; snapshot: EditingTheme };

// Base validation context built once from the static generated context data.
// The models a space adds are merged in reactively inside the editor store.
const baseValidationCtx = buildValidationContext(contextData);

export interface EditorStore {
  // --- Chat state ---
  messages: Accessor<ChatMessage[]>;
  isOpen: Accessor<boolean>;
  isStreaming: Accessor<boolean>;
  streamingContent: Accessor<string>;
  /**
   * The node has a language model this editor can hold a conversation with. What the composer
   * gates on — and says so, rather than hiding — when it is false.
   */
  assistantAvailable: Accessor<boolean>;
  /**
   * Which model answers the chat and whether it can right now — checked when the panel opens and
   * after a failed send, without spending tokens. Null until the first check.
   */
  assistantStatus: Accessor<LanguageModelStatus | null>;
  /** Check again — after changing models in settings, or to see whether a failure has cleared. */
  refreshAssistant: () => Promise<void>;

  // --- Template context ---
  templateName: Accessor<string>;
  templateIcon: Accessor<string>;
  /** The thing edited is built in. Never true in a session, which opens only on a saved template; controls disable on it anyway. */
  isReadOnly: Accessor<boolean>;

  // --- Picker state ---
  pickerOpen: Accessor<boolean>;
  pickerAction: Accessor<'fork' | 'fresh'>;
  pickerDefaultName: Accessor<string>;
  pickerDefaultIcon: Accessor<string>;
  pickerShowDestination: Accessor<boolean>;

  // --- Session management ---
  /** This template's saved chats, to name and address — newest first. See `shared/editorChats.ts`. */
  sessions: Accessor<ChatSummary[]>;
  activeSessionId: Accessor<string | null>;
  newChat: () => Promise<void>;
  switchSession: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;

  // --- Content mode (preview / visual) ---
  contentMode: Accessor<'preview' | 'visual'>;
  setContentMode: (mode: 'preview' | 'visual') => void;
  schemaJson: Accessor<string>;
  onSchemaEdit: (json: string) => void;

  // --- Undo / Redo ---
  canUndo: Accessor<boolean>;
  canRedo: Accessor<boolean>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  pushSnapshot: () => void;
  /** Keep the edit just made: save the working copy to its record. */
  commitEdit: () => Promise<void>;

  // --- Template actions ---
  startFork: () => void;
  startFresh: () => void;
  confirmPicker: (name: string, icon: string, destination: 'personal' | 'space') => Promise<void>;
  cancelPicker: () => void;

  // --- Template editing mode ---
  isEditingTemplate: Accessor<boolean>;
  editAction: Accessor<'edit' | 'fork' | 'fresh' | null>;
  /** Whether a session opened: asking to edit a built-in offers its fork instead. */
  enterTemplateEditing: (action?: 'edit' | 'fork' | 'fresh') => boolean;
  /** Opens an editing session on the app — the one named, made the agent's app first, or the one they are in. Starts in preview, as a template's does. */
  editApp: (id?: string) => Promise<void>;
  /** The same, then asks for a name for a copy of it: how WE's own app, which is built in, is made one's own. */
  forkApp: (id?: string) => Promise<void>;
  exitTemplateEditing: () => void;

  // --- Panel control (AI chat) ---
  toggle: () => void;
  open: () => void;
  close: () => void;

  // --- Code panel ---
  codePanelOpen: Accessor<boolean>;
  toggleCodePanel: () => void;
  openCodePanel: () => void;
  closeCodePanel: () => void;

  // --- Theme panel ---
  themePanelOpen: Accessor<boolean>;
  toggleThemePanel: () => void;
  openThemePanel: () => void;
  closeThemePanel: () => void;

  // --- Visual properties panel ---
  visualPanelOpen: Accessor<boolean>;
  toggleVisualPanel: () => void;

  // --- Theme editing mode (independent of template editing) ---
  isEditingTheme: Accessor<boolean>;
  enterThemeEditing: () => void;
  exitThemeEditing: () => void;
  toggleThemeEditing: () => void;

  // --- Panel widths (persisted) ---
  /**
   * Where each panel should open, or `null` while it is closed — the keys the host's dock system
   * reads to place them. See `registries/editorDocks.ts`.
   *
   * All four answer `'right'`, which is an *opening bid* and nothing more: the user drags a panel
   * wherever they want it and the shell remembers, per device. The widths that used to live here went
   * with the rails that set them — a panel's size is dragged from any edge or corner now, and stored
   * beside its position rather than in four separate localStorage keys.
   */
  aiDockEdge: Accessor<DockEdge>;
  codeDockEdge: Accessor<DockEdge>;
  themeDockEdge: Accessor<DockEdge>;
  visualDockEdge: Accessor<DockEdge>;
  /** The opening size and overlay bid every editor panel shares. */
  editorDockSize: Accessor<DockSize>;
  editorDockFloat: Accessor<boolean>;

  // --- Chat actions ---
  sendMessage: (text: string) => Promise<void>;
  clearHistory: () => Promise<void>;
}

/**
 * A development-only console line, with the guard written once.
 *
 * The AI patch loop is the one path in the app where watching the intermediate values is the only
 * way to understand a failure — what the model asked for, what the merge produced, which validation
 * rejected it — so the lines are worth keeping. Every one of them carried its own
 * `if (import.meta.env.DEV)`, which is eight chances to forget the guard and ship the noise, and
 * eight things a reader has to check.
 *
 * `console.log` rather than `info`: this genuinely is debugging output, and the lint rule that
 * refuses it in library source is right to. The disable is here, once, where the guard is.
 */
function devLog(...args: unknown[]): void {
  // eslint-disable-next-line no-console
  if (import.meta.env.DEV) console.log(...args);
}

/** Minimal starter template for "Start Fresh" */
const starterTemplate: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'page' },
  children: [
    {
      type: 'Column',
      props: { p: '600', gap: '300', bg: 'accent-soft' },
      children: [{ type: 'we-text', props: { fontSize: '700', fontWeight: 'bold' }, children: ['Welcome'] }],
    },
    {
      type: 'Column',
      props: { p: '600', styles: { flex: '1' } },
      children: [
        {
          type: 'we-text',
          props: { fontSize: '400', color: 'text-faint' },
          children: ['Chat with AI to build your interface.'],
        },
      ],
    },
  ],
};

export interface EditorStoreDeps {
  reactivity: ReactivityPort;
  /** The window's keys: undo and redo while editing, and the chord that opens the editor. */
  platform: Pick<PlatformPort, 'listen' | 'now' | 'randomId'>;
  toasts: Toasts;
  /** Model reads wait for it: nobody can have opened the chat before the first screen is up. */
  firstScreen: Pick<FirstScreen, 'open'>;
  sessionStore: Pick<SessionStore, 'backendPorts'>;
  datasetStore: Pick<DatasetStore, 'currentDataset' | 'currentDatasetEntities' | 'rootDataset'>;
  shapeStore: Pick<ShapeStore, 'spaceShapes'>;
  templateStore: Pick<
    TemplateStore,
    | 'allTemplates'
    | 'appTemplate'
    | 'appTemplateId'
    | 'currentTemplate'
    | 'getTemplateRecord'
    | 'isBuiltInTemplateId'
    | 'provideEditingProbe'
    | 'saveTemplateAs'
    | 'setAppTemplate'
    | 'storedAt'
    | 'writtenElsewhere'
  >;
  themeStore: Pick<
    ThemeStore,
    'applySnapshot' | 'cancelEditing' | 'currentThemeId' | 'editingTheme' | 'registerHistoryCallbacks' | 'startEditing'
  >;
  /** What the session edits. Composed beside this store rather than inside it, because the editor's host adapter reads it too. */
  editTarget: EditTargetPort;
}

export function createEditorStore(deps: EditorStoreDeps): EditorStore {
  const { reactivity, toasts, firstScreen, platform } = deps;

  // Numbered per store, so two editors in one process each count their own chat from one.
  let msgIdCounter = 0;
  function createMessage(role: ChatMessage['role'], content: string, status?: ChatMessage['status']): ChatMessage {
    return {
      id: `msg-${++msgIdCounter}`,
      role,
      content,
      createdAt: new Date(platform.now()).toISOString(),
      status,
    };
  }
  const { memo, effect, untrack, batch, onCleanup } = reactivity;
  /** A signal whose write is skipped when it holds that value already. */
  const flag = <T>(initial: T) => distinctSignal(reactivity, initial);
  /** A write computed from what a signal holds, read untracked so a caller in an effect does not follow it. */
  const change =
    <T>([read, write]: [Accessor<T>, (next: T) => void]) =>
    (next: (now: T) => T) =>
      write(next(untrack(read)));

  const session = deps.sessionStore;
  const datasetStore = deps.datasetStore;
  const templateStore = deps.templateStore;
  /** What the session edits — the template on screen, or another drawn with it. See `editTarget.ts`. */
  const edit = deps.editTarget;
  const themeStore = deps.themeStore;

  const shapeStore = deps.shapeStore;

  /*
    The models a template edited here may query: WE's own and the modules', plus what the space on
    screen adds — the models other apps synced into it, and the ones its community defined.

    It used to *replace* the WE names with the dataset's, on the belief that the dataset's list was
    its full manifest. It is not: `currentDatasetEntities` is the foreign models only, since WE's own
    are filtered out as native. So in any space holding one synced or community-defined model, every
    `$query` on a `TaskBlock` read as an unknown model — and in a space with none, a query on the
    community's own `Sighting` did, which is the case a validator is most needed for.
  */
  const getValidationCtx = memo(() => {
    const foreign = datasetStore.currentDatasetEntities().map((m) => m.name);
    const shapes = shapeStore.spaceShapes().map((s) => s.name);
    // And the operations registered since the context was generated — an installed app's own.
    return withOperations(withEntities(baseValidationCtx, [...foreign, ...shapes]), operationCatalog());
  });

  /*
    Every signal is declared here, ahead of any effect: an effect may first run as soon as it is
    made, and one that reached a signal declared further down would find it not yet there.
  */
  // --- Chat state ---
  const messagesSignal = reactivity.signal<ChatMessage[]>([]);
  const [messages, setMessages] = messagesSignal;
  const changeMessages = change(messagesSignal);
  const [isOpen, setIsOpen] = flag(false);
  const [isStreaming, setIsStreaming] = flag(false);
  const [streamingContent, setStreamingContent] = flag('');
  const [nodeHasModel, setNodeHasModel] = flag(false);
  const [assistantStatus, setAssistantStatus] = reactivity.signal<LanguageModelStatus | null>(null);
  // --- Session management ---
  const sessionsSignal = reactivity.signal<ChatSummary[]>([]);
  const [sessions, setSessions] = sessionsSignal;
  const changeSessions = change(sessionsSignal);
  const [activeSessionId, setActiveSessionId] = flag<string | null>(null);
  // --- Content mode and panels ---
  const [contentMode, setContentModeSignal] = flag<'preview' | 'visual'>('preview');
  const [codePanelOpen, setCodePanelOpen] = flag(false);
  const [themePanelOpen, setThemePanelOpen] = flag(false);
  // Open by default when entering visual mode.
  const [visualPanelOpen, setVisualPanelOpen] = flag(true);
  // --- Undo / redo ---
  const undoSignal = reactivity.signal<HistoryEntry[]>([]);
  const redoSignal = reactivity.signal<HistoryEntry[]>([]);
  const [undoStack, setUndoStack] = undoSignal;
  const [redoStack, setRedoStack] = redoSignal;
  const changeUndo = change(undoSignal);
  const changeRedo = change(redoSignal);
  // --- Picker ---
  const [pickerOpen, setPickerOpen] = flag(false);
  const [pickerAction, setPickerAction] = flag<'fork' | 'fresh'>('fork');
  const [pickerDefaultName, setPickerDefaultName] = flag('');
  const [pickerDefaultIcon, setPickerDefaultIcon] = flag('cube');
  // --- Template editing ---
  const [isEditingTemplate, setIsEditingTemplate] = flag(false);
  const [editAction, setEditAction] = flag<'edit' | 'fork' | 'fresh' | null>(null);

  /*
    Asked of the node rather than read off the agent. This used to be "the agent pasted an Anthropic
    key", which made the editor the one AI surface that ignored the models its node runs — and
    handed a secret to the browser to send from there.
  */
  const languageModel = () => session.backendPorts()?.languageModel;
  const assistantAvailable = () => nodeHasModel() && !!languageModel()?.converse;

  /*
    Asked again rather than once at boot: models are added and swapped in settings while the app
    runs, and a chat panel that only learned about the node on startup went on saying "no model"
    after one was added.
  */
  async function refreshAssistant(): Promise<void> {
    const port = languageModel();
    if (!port?.converse) {
      batch(() => {
        setNodeHasModel(false);
        setAssistantStatus(null);
      });
      return;
    }
    const [available, status] = await Promise.all([
      port.available().catch(() => false),
      port.status?.().catch(() => null) ?? Promise.resolve(null),
    ]);
    batch(() => {
      setNodeHasModel(available);
      setAssistantStatus(status);
    });
  }

  effect(() => {
    // When the port arrives — so the answer is ready before anyone opens the chat — and each time
    // the panel opens, since that is when a stale answer would be read.
    languageModel();
    // Not before the first screen is up: nobody can have opened the chat yet, and the model reads
    // would sit beside the first page. See `shared/firstScreen.ts`.
    if (!firstScreen.open()) return;
    if (isOpen() || !assistantStatus()) void untrack(refreshAssistant);
  });

  /*
    --- Session management ---

    The chats are `CollectionBlock`s of kind `chat` in the root dataset, their messages `TextBlock`s
    — see `shared/editorChats.ts`. Held here as summaries, to name and address; messages are always
    asked for, because a relation on a held record is a snapshot of when it was read.
  */

  /*
    Ids shown, not stripped: they are permanent, so they are part of what a template IS, and the
    code panel is where somebody reads the template exactly. Stripping them made every save from the
    panel renumber the whole tree.
  */
  const schemaJson = () => JSON.stringify(edit.template(), null, 2);

  // --- Template context (computed) ---
  const templateName = () => edit.template().meta?.name || edit.template().id || 'Template';
  const templateIcon = () => edit.template().meta?.icon || 'cube';
  const isReadOnly = () => edit.isBuiltIn();

  // --- Unified Undo / Redo (covers template and theme edits in chronological order) ---
  const MAX_UNDO = 50;
  const stackCache = new Map<string, { undo: HistoryEntry[]; redo: HistoryEntry[] }>();
  let prevTemplateId: string | undefined;
  const canUndo: Accessor<boolean> = () => undoStack().length > 0;
  const canRedo: Accessor<boolean> = () => redoStack().length > 0;

  function pushSnapshot() {
    const current = deepClone(untrack(edit.template));
    batch(() => {
      changeUndo((prev) => {
        const next = [...prev, { type: 'template' as const, snapshot: current }];
        return next.length > MAX_UNDO ? next.slice(next.length - MAX_UNDO) : next;
      });
      setRedoStack([]);
    });
  }

  /** See `commitEdit` on the interface. A built-in has nothing to save into, and no session opens on one. */
  async function commitEdit() {
    if (isReadOnly()) return;
    await edit.persist();
  }

  /**
   * Take the newest entry off one stack, put what is there now on the other, and go back to the
   * entry. Undo and redo are this with the stacks swapped.
   */
  async function stepHistory(
    from: Accessor<HistoryEntry[]>,
    changeFrom: (next: (now: HistoryEntry[]) => HistoryEntry[]) => void,
    changeTo: (next: (now: HistoryEntry[]) => HistoryEntry[]) => void,
  ) {
    const stack = untrack(from);
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];

    if (entry.type === 'template') {
      const now = deepClone(untrack(edit.template));
      batch(() => {
        changeFrom((prev) => prev.slice(0, -1));
        changeTo((prev) => [...prev, { type: 'template' as const, snapshot: now }]);
      });
      edit.update(entry.snapshot);
      try {
        await edit.persist();
      } catch {
        /* key may already exist */
      }
    } else {
      const current = untrack(themeStore.editingTheme);
      batch(() => {
        changeFrom((prev) => prev.slice(0, -1));
        if (current) changeTo((prev) => [...prev, { type: 'theme' as const, snapshot: { ...current } }]);
      });
      await themeStore.applySnapshot(entry.snapshot);
    }
  }

  const undo = () => stepHistory(undoStack, changeUndo, changeRedo);
  const redo = () => stepHistory(redoStack, changeRedo, changeUndo);

  // Theme history joins the one stack. The theme store is built before this one and cannot reach
  // it, so the callbacks are lent here, once the stacks exist.
  themeStore.registerHistoryCallbacks({
    onEntry: (snapshot: EditingTheme) => {
      batch(() => {
        changeUndo((prev) => {
          const next = [...prev, { type: 'theme' as const, snapshot }];
          return next.length > MAX_UNDO ? next.slice(-MAX_UNDO) : next;
        });
        setRedoStack([]);
      });
    },
    onClear: () => {
      batch(() => {
        changeUndo((prev) => prev.filter((e) => e.type !== 'theme'));
        changeRedo((prev) => prev.filter((e) => e.type !== 'theme'));
      });
    },
  });

  // An app is the agent's own, whatever space is open, so forking one never asks where to put it.
  const pickerShowDestination = () => !!datasetStore.currentDataset() && edit.target().kind !== 'app';

  // ----------------------------------------------------------------
  // Session management — load, create, switch, delete
  // ----------------------------------------------------------------

  /** One chat's messages, or none where it has gone or cannot be read. */
  async function messagesFor(chatId: string): Promise<ChatMessage[]> {
    const dataset = datasetStore.rootDataset()?.handle;
    if (!dataset) return [];
    try {
      return await chatMessages(dataset, chatId);
    } catch (err) {
      console.error('Failed to read messages for chat', chatId, err);
      return [];
    }
  }

  function showNoChat() {
    batch(() => {
      setSessions([]);
      setActiveSessionId(null);
      setMessages([]);
    });
  }

  /** Load the chats about a template and open the most recent one */
  async function loadSessionsForTemplate(templateId: string) {
    // A built-in template is never edited in place, so a conversation about one is not kept: it is
    // forked first, and the fork's chats are kept from then on.
    if (templateStore.isBuiltInTemplateId(templateId) || !templateStore.getTemplateRecord(templateId)) {
      showNoChat();
      return;
    }

    const dataset = datasetStore.rootDataset()?.handle;
    if (!dataset) return;

    try {
      const { chats, latest } = await chatsAbout(dataset, templateId);
      batch(() => {
        setSessions(chats);
        setActiveSessionId(chats[0]?.id ?? null);
        setMessages(latest);
      });
    } catch (err) {
      console.error('Failed to load chats for template', templateId, err);
      showNoChat();
    }
  }

  /** Start a new chat about the current template */
  async function newChat() {
    const templateId = edit.template().id;
    if (!templateId || templateStore.isBuiltInTemplateId(templateId)) {
      // For a built-in, the conversation is only in memory; a new one just clears it.
      setMessages([createMessage('assistant', 'Chat cleared. Start a new conversation!')]);
      return;
    }

    const dataset = datasetStore.rootDataset()?.handle;
    if (!templateStore.getTemplateRecord(templateId) || !dataset) return;

    try {
      const chat = await startChat(dataset, templateId, `Chat ${sessions().length + 1}`);
      batch(() => {
        setActiveSessionId(chat.id);
        setMessages([]);
        changeSessions((prev) => [chat, ...prev]);
      });
    } catch (err) {
      console.error('Failed to create new chat session', err);
      // The button leaves the old conversation on screen when this fails, so without a word it
      // reads as "New chat does nothing".
      toasts.error('Could not start a new chat');
    }
  }

  /** Switch to an existing chat */
  async function switchSession(sessionId: string) {
    if (sessionId === activeSessionId()) return;
    if (!sessions().some((s) => s.id === sessionId)) return;

    setActiveSessionId(sessionId);
    setMessages(await messagesFor(sessionId));
  }

  /** Delete a chat and everything in it */
  async function deleteSession(sessionId: string) {
    const dataset = datasetStore.rootDataset()?.handle;
    if (!dataset || !sessions().some((s) => s.id === sessionId)) return;

    try {
      await deleteChat(dataset, sessionId);
      changeSessions((prev) => prev.filter((s) => s.id !== sessionId));

      if (activeSessionId() === sessionId) {
        const next = sessions()[0];
        setActiveSessionId(next?.id ?? null);
        setMessages(next ? await messagesFor(next.id) : []);
      }
    } catch (err) {
      console.error('Failed to delete session', err);
      // A delete that fails silently leaves the row there, which reads as a stuck button — and
      // invites a second press at a delete that may have half-run.
      toasts.error('Could not delete that chat');
    }
  }

  /**
   * Keep a message in the active chat. A reply is marked as the model's, with the model the status
   * line last named — see `appendMessage`.
   */
  async function persistMessage(role: 'user' | 'assistant', content: string) {
    const chatId = activeSessionId();
    const dataset = datasetStore.rootDataset()?.handle;
    if (!chatId || !dataset) return;

    try {
      await appendMessage(dataset, chatId, { role, content, model: assistantStatus()?.model ?? '' });
    } catch (err) {
      console.error('Failed to persist message', err);
    }
  }

  // ----------------------------------------------------------------
  // Template editing mode
  // ----------------------------------------------------------------

  /*
    A built-in template is never edited in place: changing one means a copy of your own, so asking to
    edit one offers the fork instead. Here rather than at each way in, because the ways in include
    the editor chord and anything a template can `$invoke`, none of which can be relied on to check
    first — and a session opened over a template that cannot be saved would hold edits nobody could
    keep.
  */
  function enterTemplateEditing(action: 'edit' | 'fork' | 'fresh' = 'edit'): boolean {
    if (action === 'edit' && edit.isBuiltIn()) {
      startFork();
      return false;
    }
    batch(() => {
      setEditAction(action);
      setIsEditingTemplate(true);
      setIsOpen(true);
      setCodePanelOpen(false);
      setContentModeSignal('preview');
      setThemePanelOpen(false);
    });
    return true;
  }

  /*
    The app is a template, but not the one on screen: it is the chrome around every space, and which
    one is drawn is the agent's choice rather than the page's. So it is gone into from wherever the
    choice is offered — the template picker's App section — straight to editing where it is drawn,
    with no page node to select first.
  */
  async function editApp(id?: string) {
    await pointAtApp(id);
    // A built-in app is forked, never edited: the picker opens and the copy is what gets edited.
    if (edit.isBuiltIn()) {
      startFork();
      return;
    }
    // In preview, as a template's session starts: visual editing is a step the person takes, and
    // starting in it would make the chrome inert under whatever opened this.
    if (!isEditingTemplate()) enterTemplateEditing('edit');
  }

  async function forkApp(id?: string) {
    await pointAtApp(id);
    startFork();
  }

  /** Make the app the thing edited — the target a fork copies — without opening a session on it. */
  async function pointAtApp(id?: string) {
    if (id && id !== templateStore.appTemplateId()) await templateStore.setAppTemplate(id);
    edit.enterApp(templateStore.appTemplate());
  }

  function exitTemplateEditing() {
    // A section edited in place goes back to being drawn from its saved template.
    batch(() => {
      edit.leave();
      setIsEditingTemplate(false);
      setEditAction(null);
      setIsOpen(false);
      setCodePanelOpen(false);
      setContentModeSignal('preview');
    });
    // Theme editing is independent — not closed here
  }

  // ----------------------------------------------------------------
  // Theme editing mode (independent of template editing)
  // ----------------------------------------------------------------
  // Derived from ThemeStore — single source of truth for whether a theme is being edited.
  const isEditingTheme: Accessor<boolean> = () => !!themeStore.editingTheme();

  /**
   * Open the theme editor, and make sure there is something for it to edit.
   *
   * The panel docks only when its flag *and* an editing session are both live — see `dockedWhen`.
   * That invariant used to be held by convention at four call sites, each remembering to call
   * `themeStore.startEditing()` first, and anything that hid the panel without ending the session
   * left the two disagreeing. From there the editor was unreachable: the flag was already true, so
   * setting it again changed nothing, and no amount of clicking or refreshing produced a panel.
   * Opening a *different* panel was the only way out, because that re-ran the layout with the pair
   * in agreement again.
   *
   * Starting a session here makes the function do what its name says, and makes the invariant the
   * state machine's problem rather than every caller's. Calling it with a session already open is a
   * no-op, so the existing call sites keep working unchanged.
   */
  function enterThemeEditing() {
    if (!untrack(themeStore.editingTheme)) themeStore.startEditing();
    batch(() => {
      setThemePanelOpen(true);
      setIsOpen(false);
      setCodePanelOpen(false);
      setContentModeSignal('preview');
    });
  }

  function exitThemeEditing() {
    // Close panel first so ThemePanel.onCleanup fires and saves any pending debounced changes
    // before cancelEditing clears editingTheme (which would make saveEditingTheme bail early). Not
    // batched with it for that reason: the write's effects have run by the time it returns.
    setThemePanelOpen(false);
    themeStore.cancelEditing();
  }

  // Template-authoring warnings ($setLocal on an undeclared field, …) surface as
  // toasts only while an editing surface is open. Installing this for every viewer
  // toasted warnings from *stored* templates at people merely opening a space —
  // an authoring diagnostic aimed at whoever can act on it, so it follows the
  // editing session. The console keeps a copy either way (see schema-shared's
  // propResolvers/local.ts).
  effect(() => {
    const authoring = isEditingTemplate() || isEditingTheme() || isOpen();
    setLocalWarningSink(authoring ? (message) => toasts.warning(message) : null);
  });
  onCleanup(() => setLocalWarningSink(null));

  /**
   * Toggle on what is *visible*, not on whether a session happens to be open.
   *
   * Keyed on `isEditingTheme` this inverted the moment the two fell out of step: with a session
   * running and the panel hidden — which is what `enterTemplateEditing` and switching to visual mode
   * both leave behind — the first press "closed" something already closed, and the second reopened a
   * panel that could not dock. Reading the dock edge asks the question the user is actually asking,
   * which is whether they can see the thing.
   */
  function toggleThemeEditing() {
    if (untrack(themeDockEdge)) {
      exitThemeEditing();
    } else {
      enterThemeEditing();
    }
  }

  /**
   * Switching to a different theme ends the editing session on the old one.
   *
   * Untracks the guard so entering edit mode does not re-trigger this. The identity check matters:
   * `saveEditingTheme` persists the theme and *then* makes it current, so a bare "the id changed"
   * would tear down the session the user is still in the moment they saved.
   *
   * Lives here rather than in the chrome that used to own it because it is session logic, not a
   * view concern — and the picker that replaced that chrome is a schema, which has no effects.
   */
  effect(() => {
    const newId = themeStore.currentThemeId();
    untrack(() => {
      if (isEditingTheme() && newId !== themeStore.editingTheme()?.id) exitThemeEditing();
    });
  });

  /**
   * Undo/redo from the keyboard, for as long as an editing session is open.
   *
   * Bound to the document rather than to a surface: the thing being edited is the template filling
   * the window, so there is no element that usefully owns the shortcut. Fields are exempt — inside
   * an input, Ctrl-Z means the text, and stealing it would make the name box in a fork dialog
   * silently un-undoable.
   */
  effect(() => {
    if (!isEditingTemplate() && !isEditingTheme()) return;

    const handler = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key !== 'z' && event.key !== 'Z') return;
      const target = event.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return;
      event.preventDefault();
      if (event.shiftKey) void redo();
      else void undo();
    };

    onCleanup(platform.listen('keydown', handler));
  });

  // ----------------------------------------------------------------
  // Panel control
  // ----------------------------------------------------------------
  function toggle() {
    setIsOpen(!untrack(isOpen));
  }
  function open() {
    setIsOpen(true);
  }
  function close() {
    setIsOpen(false);
  }

  // Code panel
  function toggleCodePanel() {
    setCodePanelOpen(!untrack(codePanelOpen));
  }
  function openCodePanel() {
    setCodePanelOpen(true);
  }
  function closeCodePanel() {
    setCodePanelOpen(false);
  }

  function setContentMode(mode: 'preview' | 'visual') {
    batch(() => {
      if (mode === 'visual') {
        setIsOpen(false);
        setCodePanelOpen(false);
        setThemePanelOpen(false);
      }
      setContentModeSignal(mode);
    });
  }

  // Theme panel
  function toggleThemePanel() {
    setThemePanelOpen(!untrack(themePanelOpen));
  }
  function openThemePanel() {
    setThemePanelOpen(true);
  }
  function closeThemePanel() {
    setThemePanelOpen(false);
  }

  // Visual properties panel
  function toggleVisualPanel() {
    setVisualPanelOpen(!untrack(visualPanelOpen));
  }

  /*
    What the host's dock system reads: an edge while the panel is open, and null while it is not.

    Four panels, one shape. Each is gated on the session it belongs to as well as its own flag —
    a code panel left open has nothing to show once template editing ends, and a dock whose edge went
    on answering would keep an empty frame on screen.

    The widths that used to sit here are gone with the rails that set them. Size, position, whether a
    panel displaces content and whether it covers the screen are all the shell's now, remembered per
    device beside every other panel's — which is what stopped the editor being a second, slightly
    different panel system at the same edge.
  */
  const dockedWhen = (open: Accessor<boolean>, session: Accessor<boolean>): Accessor<DockEdge> =>
    memo(() => (session() && open() ? 'right' : null));

  const aiDockEdge = dockedWhen(isOpen, isEditingTemplate);
  const codeDockEdge = dockedWhen(codePanelOpen, isEditingTemplate);
  const themeDockEdge = dockedWhen(themePanelOpen, isEditingTheme);
  // Properties is the one with a third condition: there is nothing to inspect outside visual mode.
  const visualDockEdge = memo<DockEdge>(() =>
    isEditingTemplate() && contentMode() === 'visual' && visualPanelOpen() ? 'right' : null,
  );

  // ----------------------------------------------------------------
  // Template actions — Fork / Start Fresh / Picker
  // ----------------------------------------------------------------
  function startFork() {
    const template = untrack(edit.template);
    const name = template.meta?.name || template.id || '';
    batch(() => {
      setPickerDefaultName(`${name} (copy)`);
      setPickerDefaultIcon(template.meta?.icon || 'cube');
      setPickerAction('fork');
      setPickerOpen(true);
    });
  }

  function startFresh() {
    batch(() => {
      setPickerDefaultName('');
      setPickerDefaultIcon('cube');
      setPickerAction('fresh');
      setPickerOpen(true);
    });
  }

  async function confirmPicker(name: string, icon: string, destination: 'personal' | 'space') {
    // Don't close picker yet — let it show loading state
    const action = pickerAction();
    const templateId = `${name.toLowerCase().replace(/\s+/g, '-')}-${platform.randomId().slice(0, 8)}`;

    /*
      Forking the app: a copy of the agent's own, chosen as their app at once and edited where it is
      drawn. Saved without becoming the template on screen — an app is the chrome around the page, and
      making it the page would draw the sidebar as content.
    */
    if (action !== 'fresh' && edit.target().kind === 'app') {
      const base = edit.template();
      const forked = {
        ...deepClone(base),
        id: templateId,
        meta: { ...base.meta, name, icon, role: 'app' as const },
      } as TemplateSchema;
      const saved = await templateStore.saveTemplateAs(forked, 'root', { activate: false });
      setPickerOpen(false);
      if (!saved) {
        changeMessages((prev) => [...prev, createMessage('assistant', `Failed to save the app "${name}".`)]);
        return;
      }
      await templateStore.setAppTemplate(templateId);
      const copy = templateStore.allTemplates().find((t) => t.id === templateId && !t._fromSpace);
      if (copy) edit.enterApp(copy);
      // The fork was asked for from outside a session; the copy is the thing to edit now.
      if (!isEditingTemplate()) enterTemplateEditing('fork');
      changeMessages((prev) => [
        ...prev,
        createMessage('assistant', `Forked the app as "${name}". It is the app you are in now.`),
      ]);
      return;
    }

    let schema: TemplateSchema;
    if (action === 'fresh') {
      schema = {
        ...deepClone(starterTemplate),
        schemaVersion: TEMPLATE_SCHEMA_VERSION,
        id: templateId,
        meta: { name, icon, description: '' },
      };
    } else {
      const base = edit.template();
      schema = {
        ...deepClone(base),
        id: templateId,
        meta: { ...base.meta, name, icon },
      };
    }

    const saveDestination = destination === 'space' ? 'space' : 'root';
    const success = await templateStore.saveTemplateAs(schema, saveDestination);
    setPickerOpen(false);
    if (!success) {
      changeMessages((prev) => [...prev, createMessage('assistant', `Failed to save template "${name}".`)]);
      return;
    }

    if (action === 'fresh') {
      changeMessages((prev) => [
        ...prev,
        createMessage('assistant', `Created new template "${name}". Start chatting to build your interface!`),
      ]);
    } else {
      changeMessages((prev) => [...prev, createMessage('assistant', `Forked as "${name}".`)]);
    }

    // Enter template editing on the newly created template
    enterTemplateEditing(action);
  }

  function cancelPicker() {
    setPickerOpen(false);
    // A fork asked for from outside a session pointed the editor at the app it would copy; with no
    // fork, nothing is being edited, so the chrome goes back to being drawn from the saved app — and
    // nothing is drawn as though it were being edited, whatever asked for the fork.
    if (!isEditingTemplate()) {
      edit.leave();
      setContentModeSignal('preview');
    }
  }

  // ----------------------------------------------------------------
  // Chat — send message
  // ----------------------------------------------------------------
  async function sendMessage(text: string) {
    // Lazy session creation for custom templates: if no active session, create one
    const templateId = edit.template().id;
    if (templateId && !templateStore.isBuiltInTemplateId(templateId) && !activeSessionId()) {
      await newChat();
    }

    // Add user message to chat
    const userMsg = createMessage('user', text, 'sending');
    changeMessages((prev) => [...prev, userMsg]);

    // Kept in the chat (a saved template only; a built-in's chat is in memory)
    if (activeSessionId()) void persistMessage('user', text);

    setIsStreaming(true);
    setStreamingContent('<span class="shimmer">*Thinking...*</span>');

    try {
      if (!(await sendViaAgent(text))) await sendViaNode(text);
    } catch (err) {
      console.error('[EditorStore] sendMessage caught error:', err);
      // A failure is often the model's — a revoked key, a removed default — so the status line
      // should stop claiming it is fine.
      void refreshAssistant();
      const errorText = err instanceof Error ? err.message : 'Unknown error';
      changeMessages((prev) => [...prev, createMessage('assistant', `Error: ${errorText}`)]);
    } finally {
      // Mark user message as sent
      changeMessages((prev) => prev.map((m) => (m.id === userMsg.id ? { ...m, status: 'sent' as const } : m)));
      /*
        Resolve any placeholder still marked `streaming`.

        `sendViaNode` creates one before the first token and clears it only on the paths that
        finish — so a 401, a 429 or a timeout appended an error message *beside* an empty bubble
        that shimmered for the life of the panel. Every escape from that function passes through
        here, which is why the cleanup belongs here and not beside each throw.
      */
      changeMessages((prev) =>
        prev.map((m) =>
          m.status === 'streaming'
            ? { ...m, status: undefined, content: m.content || 'The assistant stopped before replying.' }
            : m,
        ),
      );
      setIsStreaming(false);
      setStreamingContent('');
    }
  }

  // ----------------------------------------------------------------
  // The edit, by an agent on the backend
  // ----------------------------------------------------------------

  /**
   * Hand the request to an agent the backend runs, with the template tools it carries, and show
   * what it did.
   * Answers false when this request is not one to hand over — no such backend, or a template the
   * agent could not save in place — and the editor's own loop then does the work.
   *
   * Only a template that has a record: the agent writes the stored record, as the editor's own save
   * does. Every template a session opens on has one, since a built-in is forked first.
   */
  async function sendViaAgent(text: string): Promise<boolean> {
    const agents = session.backendPorts()?.agents;
    const template = edit.template();
    const stored = agents && !isReadOnly() ? templateStore.storedAt(template) : undefined;
    if (!agents || !stored) return false;

    const streamMsg = createMessage('assistant', '', 'streaming');
    changeMessages((prev) => [...prev, streamMsg]);
    setStreamingContent('<span class="shimmer">*Working on it…*</span>');
    try {
      const before = deepClone<TemplateSchema>(template);
      const { result, stored: after } = await templateStore.writtenElsewhere(template, () =>
        agents.run({
          dataset: stored.dataset,
          turns: agentTurns(messages(), text),
          about: { entity: 'Template', id: stored.recordId },
          mayEdit: true,
        }),
      );

      // The agent saved the record; the editor shows what it saved, and one undo puts it back.
      const changed = !!after && !sameTemplateContent(after, before);
      if (after && changed) {
        pushSnapshot();
        edit.update(after);
      }
      setStreamingContent('');
      updateAssistantMessage(
        streamMsg.id,
        [result.text || 'Done.', changed ? '<span class="success">✓ Template updated</span>' : '']
          .filter(Boolean)
          .join('\n\n'),
      );
      return true;
    } catch (error) {
      if (!(error instanceof AgentUnavailableError)) throw error;
      // Not this node's to do — the editor's own loop takes the request instead.
      devLog('[editor] backend agent unavailable:', error.message);
      changeMessages((prev) => prev.filter((m) => m.id !== streamMsg.id));
      return false;
    }
  }

  // ----------------------------------------------------------------
  // The conversation, on the node's language model
  // ----------------------------------------------------------------

  async function sendViaNode(text: string) {
    const port = languageModel();
    if (!port?.converse || !nodeHasModel()) {
      throw new Error('This node has no language model to talk to. Add one in Settings → AI.');
    }
    const converse = port.converse.bind(port);

    // Create a placeholder assistant message — shows streaming content as tokens arrive
    const streamMsg = createMessage('assistant', '', 'streaming');
    changeMessages((prev) => [...prev, streamMsg]);

    /*
      The template prepared once for this request — the tree the model is shown and its ids are
      resolved against, the reference chosen for it, and the template bounded to its budget. See
      `prepareTemplateRequest`.
    */
    const prepared = await prepareTemplateRequest({
      template: deepClone(edit.template()),
      request: text,
      models: datasetStore.currentDatasetEntities(),
    });
    const modelTree = prepared.tree;
    devLog('[editSession] template', prepared.bounded.whole ? 'whole' : 'bounded', prepared.bounded);

    const result = await runEditSession({
      converse,
      system: prepared.system,
      turns: [...historyTurns(), ...prepared.opening],
      tools: prepared.tools,
      resolveTool: prepared.resolveTool,
      patchTool: prepared.patchTool,
      schema: modelTree.schema,
      mint: modelTree.mint,
      uses: modelTree.uses,
      validationContext: getValidationCtx(),
      onDisplay: setStreamingContent,
      debug: devLog,
      accept: async (merged) => {
        pushSnapshot();
        /*
          Expanded before it is stored: compaction is a fact about the wire, not about the
          template. A stored `$defs` would be a second shape for everything downstream to
          understand — the code panel, a published template, the next turn's compaction — in
          exchange for nothing, since the saving is in what is sent.

          And given back its permanent ids: every node the model left alone keeps the id it came
          in with, and one it made gets a new one. See `nodeAliases.ts`.
        */
        const authored = modelTree.restore(merged) as TemplateSchema;
        edit.update({
          ...authored,
          id: edit.template().id,
        });
        await edit.persist();
        return prepared.accepted;
      },
      acceptedLine: (patches) => `<span class="success">✓ Template updated (${countedPatches(patches)})</span>`,
    });

    /*
      What the session actually did, once, at the end.

      A tick in the panel is drawn per accepted turn, so a count of them is a claim about how many
      turns were accepted — and when those two disagreed there was no way to tell a display fault
      from an extra write without reading every patch line and counting. `accepted` is the number
      of times the template was written; this makes that answerable at a glance.
    */
    devLog('[editSession] session', result.outcome, result.stats);

    setStreamingContent('');
    if (result.outcome === 'truncated') {
      updateAssistantMessage(
        streamMsg.id,
        `${result.transcript}\n\n---\n\n**This reply was cut off before it finished, so no changes were applied.** Ask again, or in smaller steps.`.trim(),
      );
    } else if (result.outcome === 'exhausted') {
      updateAssistantMessage(
        streamMsg.id,
        result.transcript + '\n\n<span class="danger">✗ Could not apply changes after multiple attempts.</span>',
      );
    } else {
      updateAssistantMessage(streamMsg.id, result.transcript || 'No response from AI');
    }
  }

  /**
   * The conversation before this request, as turns. The request itself, and the template it is
   * about, are the turns `prepareTemplateRequest` opens with, which go after these.
   */
  function historyTurns(): ConversationTurn[] {
    const history: ConversationTurn[] = [];
    for (const msg of messages()) {
      if (msg.role === 'system') continue;
      // The request being sent is already in the list, marked `sending`, and goes last with the
      // template attached. Reading it here too sent every request to the model twice.
      if (msg.status === 'sending') continue;
      history.push({ role: msg.role === 'user' ? 'user' : 'assistant', text: msg.content });
    }
    return history;
  }

  /** Update or create the assistant message, then keep it in the chat */
  function updateAssistantMessage(streamMsgId: string | undefined, content: string) {
    if (streamMsgId) {
      changeMessages((prev) => prev.map((m) => (m.id === streamMsgId ? { ...m, content, status: undefined } : m)));
    } else {
      changeMessages((prev) => [...prev, createMessage('assistant', content)]);
    }

    // Kept in the chat, not awaited (a saved template only)
    if (activeSessionId()) void persistMessage('assistant', content);
  }

  // ----------------------------------------------------------------
  // Schema JSON editing (Code mode)
  // ----------------------------------------------------------------
  function onSchemaEdit(json: string) {
    try {
      const parsed: unknown = JSON.parse(json);
      pushSnapshot();
      /*
        Ids kept as typed: a node keeps its identity through an edit here like any other. One typed
        without an id is given one by `updateTemplate`, and one pasted with an id already in use is
        given a new one there too, with a warning. The root's id is the template's, and the panel
        does not get to change which template this is.
      */
      const schema = { ...(parsed as TemplateSchema), id: edit.template().id } as TemplateSchema;
      edit.update(schema);
      void commitEdit();
      changeMessages((prev) => [...prev, createMessage('assistant', 'Schema updated from JSON editor.')]);
    } catch {
      changeMessages((prev) => [...prev, createMessage('assistant', 'Invalid JSON — changes not applied.')]);
    }
  }

  // ----------------------------------------------------------------
  // Clear chat
  // ----------------------------------------------------------------
  async function clearHistory() {
    const chatId = activeSessionId();
    const dataset = datasetStore.rootDataset()?.handle;
    if (chatId && dataset) {
      try {
        await clearChat(dataset, chatId);
      } catch (err) {
        console.error('Failed to clear persisted messages', err);
      }
    }
    setMessages([]);
  }

  // ----------------------------------------------------------------
  // Load sessions when template changes
  // ----------------------------------------------------------------
  /*
    The host's own way into the editor: Ctrl+Alt+Shift+E (⌘ on a Mac), beside safe mode's …+S.

    An app template decides what the chrome shows, including whether there is any button that opens
    the editor. One with none could only be changed back from safe mode; this chord makes it one key
    instead. Listened for on the window in capture, ahead of anything a template's nodes do, so no
    template can swallow it. It toggles: a second press leaves editing.
  */
  const onEditorChord = (event: KeyboardEvent) => {
    if (!isEditorChord(event)) return;
    event.preventDefault();
    event.stopPropagation();
    pressEditorChord({
      editing: isEditingTemplate,
      exit: exitTemplateEditing,
      enter: () => enterTemplateEditing('edit'),
      toVisual: () => setContentMode('visual'),
    });
  };
  onCleanup(platform.listen('keydown', onEditorChord, { capture: true }));

  /*
    The three effects below are keyed on which template, and each compares with what it last saw:
    reading a template's id may wake on any edit to it (a renderer that redraws a tree whole lends a
    document whose every read does), and an edit must neither end the session, reload the chats, nor
    trim the history.
  */
  /** Changes when `id` or the root dataset does; forgets what it saw when either is absent. */
  const keyedOn = () => {
    let seen: [string, unknown] | undefined;
    return (id: string | undefined, root: unknown): boolean => {
      if (!id || !root) {
        seen = undefined;
        return false;
      }
      if (seen && seen[0] === id && seen[1] === root) return false;
      seen = [id, root];
      return true;
    };
  };

  // Switching the template on screen ends the session; what is edited within one is chosen there.
  const screenTemplateChanged = keyedOn();
  effect(() => {
    if (!screenTemplateChanged(templateStore.currentTemplate.id, datasetStore.rootDataset())) return;
    untrack(() =>
      batch(() => {
        edit.leave();
        setContentModeSignal('preview');
        setIsEditingTemplate(false);
        setEditAction(null);
      }),
    );
  });

  // Chats are about what is being edited, which is not always the template on screen.
  const editedTemplateChanged = keyedOn();
  effect(() => {
    const templateId = edit.template().id;
    if (!editedTemplateChanged(templateId, datasetStore.rootDataset())) return;
    untrack(() => void loadSessionsForTemplate(templateId!));
  });

  // Save/restore undo/redo stacks per edited template — keyed with its origin, see `EditTargetPort.key`.
  // Only template entries are persisted — theme entries become stale after a switch.
  effect(() => {
    const newId = edit.key();
    untrack(() => {
      if (newId === prevTemplateId) return;
      if (prevTemplateId) {
        const undo = undoStack().filter((e) => e.type === 'template');
        const redo = redoStack().filter((e) => e.type === 'template');
        if (undo.length || redo.length) {
          stackCache.set(prevTemplateId, { undo, redo });
        } else {
          stackCache.delete(prevTemplateId);
        }
      }
      const cached = newId ? stackCache.get(newId) : undefined;
      batch(() => {
        setUndoStack(cached?.undo ?? []);
        setRedoStack(cached?.redo ?? []);
      });
      prevTemplateId = newId;
    });
  });

  /*
    The template being edited can change under the session: somebody saved it elsewhere, and the
    template store put their version on screen (see "Live template sync" there). Every template
    snapshot in the history predates that, so an undo would quietly put back what was there before
    them — and autosave it over their work. The template history starts again from the version that
    arrived; theme entries are about something else and stay.
  */
  templateStore.provideEditingProbe({
    isEditing: (template) =>
      isEditingTemplate() &&
      edit.target().kind === 'screen' &&
      edit.template().id === template.id &&
      !!edit.template()._fromSpace === !!template._fromSpace,
    replaced: () => {
      batch(() => {
        changeUndo((prev) => prev.filter((entry) => entry.type !== 'template'));
        changeRedo((prev) => prev.filter((entry) => entry.type !== 'template'));
      });
    },
  });

  // ----------------------------------------------------------------
  // Store object
  // ----------------------------------------------------------------
  const store: EditorStore = {
    // Chat state
    messages,
    isOpen,
    isStreaming,
    streamingContent,
    assistantAvailable,
    assistantStatus,
    refreshAssistant,

    // Template context
    templateName,
    templateIcon,
    isReadOnly,

    // Picker state
    pickerOpen,
    pickerAction,
    pickerDefaultName,
    pickerDefaultIcon,
    pickerShowDestination,

    // Session management
    sessions,
    activeSessionId,
    newChat,
    switchSession,
    deleteSession,

    // Content mode (preview / visual / code)
    contentMode,
    setContentMode,
    schemaJson,
    onSchemaEdit,

    // Undo / Redo
    canUndo,
    canRedo,
    undo,
    redo,
    pushSnapshot,
    commitEdit,

    // Template actions
    startFork,
    startFresh,
    confirmPicker,
    cancelPicker,

    // Template editing
    isEditingTemplate,
    editAction,
    enterTemplateEditing,
    editApp,
    forkApp,
    exitTemplateEditing,

    // Theme editing
    isEditingTheme,
    enterThemeEditing,
    exitThemeEditing,
    toggleThemeEditing,

    // Panel control (AI chat)
    toggle,
    open,
    close,

    // Code panel
    codePanelOpen,
    toggleCodePanel,
    openCodePanel,
    closeCodePanel,

    // Theme panel
    themePanelOpen,
    toggleThemePanel,
    openThemePanel,
    closeThemePanel,

    // Visual properties panel
    visualPanelOpen,
    toggleVisualPanel,

    // Panel widths
    aiDockEdge,
    codeDockEdge,
    themeDockEdge,
    visualDockEdge,
    // An opening bid, shared by all four: a panel at the right edge, taking room. Everything after
    // the first open is the user's and the shell's.
    editorDockSize: () => 'md',
    editorDockFloat: () => false,

    // Chat actions
    sendMessage,
    clearHistory,
  };

  /*
    Publish this store where the dock system can read it.

    The editor's four panels are docks, and a dock reads its `edge` / `size` / `float` keys off the
    store named by its entry — normally a module's. The editor is not a module, so the shell registers
    it here under the id those entries name. See `hostDockStores`.
  */
  registerHostDockStore(EDITOR_STORE_ID, store as unknown as Record<string, unknown>);
  onCleanup(() => unregisterHostDockStore(EDITOR_STORE_ID));

  return store;
}
