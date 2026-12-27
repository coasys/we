/**
 * The editing session: chat sessions and messages per template, panel visibility, preview/visual
 * mode, one undo/redo over template and theme edits, the fork/fresh picker, and the theme being
 * edited. A built-in template is forked, never edited (`enterTemplateEditing`), so every session is
 * over a template that saves in place.
 *
 * Written against the reactivity port and the {@link EditorSessionHost}, and nothing of Solid's, so
 * any host can run it: WE composes one per composition from its stores, a test over plain signals.
 *
 * The AI half of a session is deliberately elsewhere: the model runs on the node, reached through
 * `LanguageModelPort.converse`; prompt assembly, the tool definitions, patch application and the
 * request loop live in `@we/agent-tools` — this session orchestrates them against its own signals,
 * and never learns which model or provider answered.
 *
 * Every write to the template goes through the edit target (`EditorSessionHost.target`), which hands
 * it to the host's live document for what is edited — so an edit redraws the nodes it touched.
 */
import { countedPatches, createLibraryToolset, prepareTemplateRequest, runEditSession } from '@we/agent-tools';
import type { ConversationTurn, LanguageModelStatus } from '@we/backend-shared';
import { AgentUnavailableError } from '@we/backend-shared';
import { createHistories, type KeyedEntry } from '@we/history';
import type { ReactivityPort } from '@we/reactivity';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import {
  describeDraws,
  sameTemplateContent,
  setLocalWarningSink,
  slotViewStarter,
  TEMPLATE_SCHEMA_VERSION,
  type ViewDraws,
} from '@we/schema-shared';

import type { ChatMessage, ChatSummary, EditorSession, EditorSessionHost, TemplateVersionEntry } from '../hostTypes';
import { deepClone } from '../utils';
import { agentTurns, framedRequest } from './agentTurns';
import { isEditorChord, pressEditorChord } from './editorChord';
import { createThemeDraft } from './themeDraft';

type Accessor<T> = () => T;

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
  if (import.meta.env?.DEV) console.log(...args);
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

export function createEditorSession(host: EditorSessionHost, reactivity: ReactivityPort): EditorSession {
  const { toasts, firstScreen, platform, chats } = host;
  /** What the session edits — the template on screen, or another drawn with it. */
  const edit = host.target;
  const templates = host.template;

  // Numbered per session, so two editors in one process each count their own chat from one.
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
  /** A signal whose write is skipped when it holds that value already, which the port does not promise. */
  const flag = <T>(initial: T): [Accessor<T>, (next: T) => void] => {
    const [read, write] = reactivity.signal<T>(initial);
    return [read, (next) => void (Object.is(untrack(read), next) || write(next))];
  };
  /** A write computed from what a signal holds, read untracked so a caller in an effect does not follow it. */
  const change =
    <T>([read, write]: [Accessor<T>, (next: T) => void]) =>
    (next: (now: T) => T) =>
      write(next(untrack(read)));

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
  // The full-screen studio: the theme editor's other form, where the host prefers it to the panel.
  const [themeStudioFlag, setThemeStudioFlag] = flag(false);
  // Open by default when entering visual mode.
  const [visualPanelOpen, setVisualPanelOpen] = flag(true);
  /*
    Undo / redo: a stack per key, kept for the session. The template being edited is one key, kept
    across switches so coming back to a template finds its undo; the theme being edited is another,
    but only a theme this person owns — a whole-snapshot swap of a theme others edit too could put
    back their change as well as one's own. One press undoes whichever key's act was latest.
  */
  const histories = createHistories(reactivity.signal);
  // --- Picker ---
  const [pickerOpen, setPickerOpen] = flag(false);
  const [pickerAction, setPickerAction] = flag<'fork' | 'fresh' | 'view'>('fork');
  /** The slot a view being named is for, while the picker names one. */
  let pickerSlot: { id: string; label: string; accepts: ViewDraws } | null = null;
  const [pickerDefaultName, setPickerDefaultName] = flag('');
  const [pickerDefaultIcon, setPickerDefaultIcon] = flag('cube');
  // --- Template editing ---
  const [isEditingTemplate, setIsEditingTemplate] = flag(false);
  const [editAction, setEditAction] = flag<'edit' | 'fork' | 'fresh' | null>(null);

  /*
    The theme being edited. A run of its edits makes an entry under the theme's own key when it is
    saved; a theme's key is kept when another draft opens, as a template's is when another is edited.
  */
  const theme = createThemeDraft(reactivity, host.theme, {
    entry: (snapshot) => {
      const key = untrack(themeKey);
      if (key)
        histories.push(
          key,
          swapEntry('theme', snapshot, () => untrack(theme.editingTheme), theme.applySnapshot),
        );
    },
    clear: () => {},
  });

  /*
    Asked of the node rather than read off the agent. This used to be "the agent pasted an Anthropic
    key", which made the editor the one AI surface that ignored the models its node runs — and
    handed a secret to the browser to send from there.
  */
  const languageModel = () => host.assistant.languageModel();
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
    // would sit beside the first page.
    if (!firstScreen.open()) return;
    if (isOpen() || !assistantStatus()) void untrack(refreshAssistant);
  });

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

  // --- Undo / redo, over the template's key and the owned theme's, in the order the acts were made ---
  const templateKey = () => `template:${edit.key() ?? ''}`;
  /** The theme being edited's key, where this person owns it; none for a theme others edit too. */
  const themeKey = (): string | undefined => {
    const editing = theme.editingTheme();
    return editing && host.theme.owned(editing.id) ? `theme:${editing.id}` : undefined;
  };
  const keys = () => [templateKey(), themeKey()].filter((key): key is string => !!key);
  const canUndo: Accessor<boolean> = () => keys().some((key) => histories.state(key).canUndo);
  const canRedo: Accessor<boolean> = () => keys().some((key) => histories.state(key).canRedo);
  const undoHint: Accessor<string> = () =>
    theme.editingTheme() && !themeKey()
      ? 'Undo — this theme’s own edits are not undone here: others edit it too'
      : 'Undo';

  /**
   * An entry swapping a whole snapshot in: what is there now goes into the entry as it goes back to
   * what the entry held, so the same swap is the undo and the redo.
   */
  function swapEntry<T>(
    kind: 'template' | 'theme',
    snapshot: T,
    now: () => T | null | undefined,
    apply: (snapshot: T) => Promise<void> | void,
  ): KeyedEntry {
    let held = snapshot;
    const swap = async () => {
      const current = now();
      if (current == null) return false;
      const going = held;
      held = deepClone(current);
      await apply(going);
      return true;
    };
    return {
      label: kind === 'template' ? 'edit' : 'theme edit',
      undo: swap,
      redo: swap,
      size: JSON.stringify(snapshot).length,
    };
  }

  /** Put a template snapshot on screen, and keep it. */
  async function applyTemplate(snapshot: TemplateSchema): Promise<void> {
    edit.update(snapshot);
    try {
      await edit.persist();
    } catch {
      /* key may already exist */
    }
  }

  function pushSnapshot() {
    histories.push(
      untrack(templateKey),
      swapEntry('template', deepClone(untrack(edit.template)), () => untrack(edit.template), applyTemplate),
    );
  }

  /** See `commitEdit` on the interface. A built-in has nothing to save into, and no session opens on one. */
  async function commitEdit() {
    if (isReadOnly()) return;
    await edit.persist();
  }

  const isEditingView = () => edit.template().meta?.role === 'view';

  async function viewVersions(): Promise<TemplateVersionEntry[]> {
    return isEditingView() ? templates.versionsOf(untrack(edit.template)) : [];
  }

  /** The undo step is taken before the swap, so it puts back what was there; the save logs a version. */
  async function restoreVersion(version: TemplateVersionEntry): Promise<void> {
    if (isReadOnly() || !isEditingView()) return;
    pushSnapshot();
    // It stays the same record: the version brings back what it held, not whose it is.
    const { id, _fromSpace } = untrack(edit.template);
    edit.update({ ...deepClone(version.schema), id, _fromSpace });
    await commitEdit();
  }

  /** One press: whichever of the keys holds the latest act in that direction. */
  async function step(direction: 'undo' | 'redo'): Promise<void> {
    const key = histories.latest(untrack(keys), direction);
    if (key) await histories[direction](key);
  }

  const undo = () => step('undo');
  const redo = () => step('redo');

  // An app is the agent's own, whatever space is open, so forking one never asks where to put it.
  const pickerShowDestination = () => !!host.currentSpace() && edit.target().kind !== 'app';

  // ----------------------------------------------------------------
  // Session management — load, create, switch, delete
  // ----------------------------------------------------------------

  /** One chat's messages, or none where it has gone or cannot be read. */
  async function messagesFor(chatId: string): Promise<ChatMessage[]> {
    if (!chats.home()) return [];
    try {
      return await chats.messages(chatId);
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
    if (templates.isBuiltInTemplateId(templateId) || !templates.getTemplateRecord(templateId)) {
      showNoChat();
      return;
    }

    if (!chats.home()) return;

    try {
      const { chats: found, latest } = await chats.about(templateId);
      batch(() => {
        setSessions(found);
        setActiveSessionId(found[0]?.id ?? null);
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
    if (!templateId || templates.isBuiltInTemplateId(templateId)) {
      // For a built-in, the conversation is only in memory; a new one just clears it.
      setMessages([createMessage('assistant', 'Chat cleared. Start a new conversation!')]);
      return;
    }

    if (!templates.getTemplateRecord(templateId) || !chats.home()) return;

    try {
      const chat = await chats.start(templateId, `Chat ${sessions().length + 1}`);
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
    if (!chats.home() || !sessions().some((s) => s.id === sessionId)) return;

    try {
      await chats.delete(sessionId);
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
   * line last named.
   */
  async function persistMessage(role: 'user' | 'assistant', content: string) {
    const chatId = activeSessionId();
    if (!chatId || !chats.home()) return;

    try {
      await chats.append(chatId, { role, content, model: assistantStatus()?.model ?? '' });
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
    if (id && id !== templates.appTemplateId()) await templates.setAppTemplate(id);
    edit.enterApp(templates.appTemplate());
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
  // Derived from the draft — the single source of truth for whether a theme is being edited.
  const isEditingTheme: Accessor<boolean> = () => !!theme.editingTheme();

  /**
   * Open the theme editor, and make sure there is something for it to edit.
   *
   * The panel docks only when its flag *and* a draft are both live — see `dockedWhen`. That
   * invariant used to be held by convention at four call sites, each remembering to start a draft
   * first, and anything that hid the panel without ending the session left the two disagreeing. From
   * there the editor was unreachable: the flag was already true, so setting it again changed
   * nothing, and no amount of clicking or refreshing produced a panel.
   *
   * Starting a draft here makes the function do what its name says, and makes the invariant the
   * state machine's problem rather than every caller's. Named theme, it starts that one afresh — the
   * way a list of themes opens one — and otherwise keeps a draft already open.
   */
  function enterThemeEditing(themeId?: string) {
    if (themeStudioPreferred()) {
      openThemeStudio(themeId);
      return;
    }
    // Only a name is a theme: a button wired without `args` may hand an action its click.
    if (typeof themeId === 'string' && themeId) theme.startEditing(themeId);
    else if (!untrack(theme.editingTheme)) theme.startEditing();
    batch(() => {
      setThemePanelOpen(true);
      setIsOpen(false);
      setCodePanelOpen(false);
      setContentModeSignal('preview');
    });
  }

  function exitThemeEditing() {
    // Close panel first so the panel's cleanup fires and saves any pending debounced changes before
    // the draft is cleared (which would make the save bail early). Not batched with it for that
    // reason: the write's effects have run by the time it returns. The studio the same.
    setThemePanelOpen(false);
    setThemeStudioFlag(false);
    theme.cancelEditing();
  }

  /** Whether the host wants theme editing full screen. Asked each time: the app in use can change. */
  const themeStudioPreferred: Accessor<boolean> = () => !!host.themeStudio?.();

  /**
   * The studio, over the same draft the panel edits: a theme named is started afresh, as the panel
   * starts one, and otherwise a draft already open is kept. The panel is put away, since the two are
   * one editor in two forms and the studio covers the screen.
   */
  function openThemeStudio(themeId?: string) {
    if (typeof themeId === 'string' && themeId) theme.startEditing(themeId);
    else if (!untrack(theme.editingTheme)) theme.startEditing();
    batch(() => {
      setThemePanelOpen(false);
      setThemeStudioFlag(true);
      setIsOpen(false);
      setCodePanelOpen(false);
      setContentModeSignal('preview');
    });
  }

  /** Up only over a draft, as the panel docks only over one — see `dockedWhen`. */
  const themeStudioOpen = memo(() => isEditingTheme() && themeStudioFlag());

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
    if (untrack(themeDockEdge) || untrack(themeStudioOpen)) {
      exitThemeEditing();
    } else {
      enterThemeEditing();
    }
  }

  /**
   * Switching to a different theme ends the editing session on the old one.
   *
   * Untracks the guard so entering edit mode does not re-trigger this. The identity check matters:
   * a draft kept as a new theme is put on screen *after* it becomes the draft, so a bare "the id
   * changed" would tear down the session the user is still in the moment they saved.
   *
   * Session logic, not a view concern — and the picker that sets the theme is a schema, which has no
   * effects.
   */
  effect(() => {
    const newId = host.theme.currentThemeId();
    untrack(() => {
      if (isEditingTheme() && newId !== theme.editingTheme()?.id) exitThemeEditing();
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
      const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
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

    Size, position, whether a panel displaces content and whether it covers the screen are all the
    host's, remembered per device beside every other panel's — which is what stopped the editor being
    a second, slightly different panel system at the same edge.
  */
  const dockedWhen = (open: Accessor<boolean>, session: Accessor<boolean>): Accessor<'right' | null> =>
    memo(() => (session() && open() ? 'right' : null));

  const aiDockEdge = dockedWhen(isOpen, isEditingTemplate);
  const codeDockEdge = dockedWhen(codePanelOpen, isEditingTemplate);
  const themeDockEdge = dockedWhen(themePanelOpen, isEditingTheme);
  // Properties is the one with a third condition: there is nothing to inspect outside visual mode.
  const visualDockEdge = memo<'right' | null>(() =>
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

  /**
   * Name a new view for a view slot. Once named it is made drawing what the slot hands over (see
   * `slotViewStarter`), shown in the slot for this reader, and edited there — where it will be seen,
   * as a view in the list of tabs is.
   */
  function startView(slot: { id: string; label: string; accepts: ViewDraws }, name?: string) {
    pickerSlot = slot;
    // Named already, where it was asked for (a sheet with a name field): made in the space at once.
    if (name?.trim()) {
      setPickerAction('view');
      void confirmPicker(name.trim(), 'squares-four', 'space');
      return;
    }
    batch(() => {
      setPickerDefaultName(`${slot.label} view`);
      setPickerDefaultIcon('squares-four');
      setPickerAction('view');
      setPickerOpen(true);
    });
  }

  /**
   * Go into a view where it is drawn, and open the session on it — the way back to a view made for a
   * slot, as a template's own row offers its edit. The host shows the view in its slot first; this
   * edits whatever draws it. A view that is not a stored copy (a built-in page, a module's) is copied
   * into the space first, so the copy is what is edited.
   */
  async function editView(id: string): Promise<boolean> {
    const stored = (viewId: string) => templates.allTemplates().find((t) => t.id === viewId && t.meta?.role === 'view');
    let target = id;
    let saved = stored(id);
    if (!saved || templates.isBuiltInTemplateId(id) || saved.source) {
      const copyId = await host.forkView?.(id);
      saved = copyId ? stored(copyId) : undefined;
      if (!copyId || !saved) return false;
      target = copyId;
    }
    edit.enterView(target, saved);
    if (!isEditingTemplate()) enterTemplateEditing('edit');
    return true;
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
      const saved = await templates.saveTemplateAs(forked, 'root', { activate: false });
      setPickerOpen(false);
      if (!saved) {
        changeMessages((prev) => [...prev, createMessage('assistant', `Failed to save the app "${name}".`)]);
        return;
      }
      await templates.setAppTemplate(templateId);
      const copy = templates.allTemplates().find((t) => t.id === templateId && !t._fromSpace);
      if (copy) edit.enterApp(copy);
      // The fork was asked for from outside a session; the copy is the thing to edit now.
      if (!isEditingTemplate()) enterTemplateEditing('fork');
      changeMessages((prev) => [
        ...prev,
        createMessage('assistant', `Forked the app as "${name}". It is the app you are in now.`),
      ]);
      return;
    }

    /*
      A view for a slot: made, shown in its slot for this reader, and gone into where it is drawn. Not
      made the template on screen — it is a part of the page, and making it the page would draw it alone.
    */
    if (action === 'view' && pickerSlot) {
      const slot = pickerSlot;
      const view = { ...slotViewStarter({ name, icon, accepts: slot.accepts }), id: templateId };
      const where = destination === 'space' ? 'space' : 'root';
      const saved = await templates.saveTemplateAs(view, where, { activate: false });
      setPickerOpen(false);
      pickerSlot = null;
      if (!saved) {
        changeMessages((prev) => [...prev, createMessage('assistant', `Failed to save the view "${name}".`)]);
        return;
      }
      const made = templates
        .allTemplates()
        .find((t) => t.id === templateId && t.meta?.role === 'view' && !!t._fromSpace === (where === 'space'));
      host.showInSlot?.(slot.id, templateId);
      if (made) edit.enterView(templateId, made);
      if (!isEditingTemplate()) enterTemplateEditing('fresh');
      changeMessages((prev) => [
        ...prev,
        createMessage(
          'assistant',
          `Made the view "${name}" for ${slot.label}, showing it there for you. Ask for what it should draw — it is handed ${describeDraws(slot.accepts)} as \`subject\`.`,
        ),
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
    const success = await templates.saveTemplateAs(schema, saveDestination);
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
    enterTemplateEditing(action === 'fresh' ? 'fresh' : 'fork');
  }

  function cancelPicker() {
    setPickerOpen(false);
    pickerSlot = null;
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
    if (templateId && !templates.isBuiltInTemplateId(templateId) && !activeSessionId()) {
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
      // A space's template is its author's and its admins' to change: say so before any work starts.
      if (!isReadOnly() && (await templates.mayEdit?.(edit.template())) === false) {
        changeMessages((prev) => [
          ...prev,
          createMessage(
            'assistant',
            'Only the person who made this template and the space’s admins can change it. ' +
              'Make a copy of your own to try changes on.',
          ),
        ]);
        return;
      }
      if (!(await sendViaAgent(text))) await sendViaNode(text);
    } catch (err) {
      console.error('[editor session] sendMessage caught error:', err);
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
    const agents = host.assistant.agents();
    const template = edit.template();
    /*
      Not a view: the editor's own loop edits one. A backend carries a released copy of the template
      tools, which can be older than this editor, and one older than view slots refuses every change
      to a view that says what it draws in today's form (a list of subjects) — a heading's text
      included. The editor validates with its own build, which reads the form it writes.
    */
    if (template.meta?.role === 'view') return false;
    const stored = agents && !isReadOnly() ? templates.storedAt(template) : undefined;
    if (!agents || !stored) return false;

    const streamMsg = createMessage('assistant', '', 'streaming');
    changeMessages((prev) => [...prev, streamMsg]);
    setStreamingContent('<span class="shimmer">*Working on it…*</span>');
    try {
      const before = deepClone<TemplateSchema>(template);
      const { result, stored: after } = await templates.writtenElsewhere(template, () =>
        agents.run({
          dataset: stored.dataset,
          turns: agentTurns(messages(), framedRequest(template, text)),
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
      models: host.models(),
    });
    const modelTree = prepared.tree;
    devLog('[editSession] template', prepared.bounded.whole ? 'whole' : 'bounded', prepared.bounded);

    /*
      The person's library beside the template: a part of this template kept, or one kept put in.
      The part tools only — what is kept of a space (a kind, a flow, its rules) is the space
      assistant's, which knows the space. Keeping reads the tree as the patches so far left it.
    */
    let latest: SchemaNode = modelTree.schema;
    const library = host.library?.();
    const libraryTools =
      library &&
      createLibraryToolset({
        ...library,
        tree: () => Promise.resolve(latest),
        recordTypes: () => host.models().map((m) => m.name),
        installRecordType: undefined,
        keep: undefined,
        readKept: undefined,
        addRecordTypes: undefined,
      });
    const libraryNames = new Set(libraryTools?.tools.map((t) => t.name) ?? []);

    const result = await runEditSession({
      converse,
      system: prepared.system,
      turns: [...historyTurns(), ...prepared.opening],
      tools: [
        ...prepared.tools,
        ...(libraryTools?.tools.map(({ name, description, parameters }) => ({ name, description, parameters })) ?? []),
      ],
      resolveTool: async (call, current) => {
        latest = current;
        if (libraryTools && libraryNames.has(call.name))
          return (await libraryTools.call(call.name, call.arguments)).text;
        return prepared.resolveTool(call, current);
      },
      patchTool: prepared.patchTool,
      schema: modelTree.schema,
      mint: modelTree.mint,
      uses: modelTree.uses,
      validationContext: host.validation(),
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
          in with, and one it made gets a new one. See `nodeAliases.ts` in `@we/agent-tools`.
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
        without an id is given one by the host's update, and one pasted with an id already in use is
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
    if (chatId && chats.home()) {
      try {
        await chats.clear(chatId);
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
  /** Changes when `id` or where the chats are kept does; forgets what it saw when either is absent. */
  const keyedOn = () => {
    let seen: [string, unknown] | undefined;
    return (id: string | undefined, home: unknown): boolean => {
      if (!id || !home) {
        seen = undefined;
        return false;
      }
      if (seen && seen[0] === id && seen[1] === home) return false;
      seen = [id, home];
      return true;
    };
  };

  // Switching the template on screen ends the session; what is edited within one is chosen there.
  const screenTemplateChanged = keyedOn();
  effect(() => {
    if (!screenTemplateChanged(templates.currentTemplate.id, chats.home())) return;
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
    if (!editedTemplateChanged(templateId, chats.home())) return;
    untrack(() => void loadSessionsForTemplate(templateId!));
  });

  /*
    The template being edited can change under the session: somebody saved it elsewhere, and the
    host put their version on screen. Every template snapshot in the history predates that, so an
    undo would quietly put back what was there before them — and autosave it over their work. The
    template history starts again from the version that arrived; theme entries are about something
    else and stay.
  */
  onCleanup(
    templates.onReplacedUnderSession({
      editing: (template) =>
        isEditingTemplate() &&
        edit.target().kind === 'screen' &&
        edit.template().id === template.id &&
        !!edit.template()._fromSpace === !!template._fromSpace,
      replaced: () => histories.clear(untrack(templateKey)),
    }),
  );

  return {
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

    // Content mode (preview / visual)
    contentMode,
    setContentMode,
    schemaJson,
    onSchemaEdit,

    // Undo / Redo
    canUndo,
    undoHint,
    canRedo,
    undo,
    redo,
    pushSnapshot,
    commitEdit,
    isEditingView,
    viewVersions,
    restoreVersion,

    // Template actions
    startFork,
    startFresh,
    startView,
    editView,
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
    themeStudioPreferred,
    themeStudioOpen,
    openThemeStudio,
    editingTheme: theme.editingTheme,
    startEditing: theme.startEditing,
    focusedRole: theme.focusedRole,
    focusRole: theme.focusRole,
    changeBasePreset: theme.changeBasePreset,
    updateEditingOverrides: theme.updateEditingOverrides,
    updateEditingCss: theme.updateEditingCss,
    updateEditingMeta: theme.updateEditingMeta,
    saveEditingTheme: theme.saveEditingTheme,
    cancelEditing: theme.cancelEditing,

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

    // Where the panels open
    aiDockEdge,
    codeDockEdge,
    themeDockEdge,
    visualDockEdge,
    // An opening bid, shared by all four: a panel at the right edge, taking room. Everything after
    // the first open is the person's and the host's.
    editorDockSize: () => 'md',
    editorDockFloat: () => false,

    // Chat actions
    sendMessage,
    clearHistory,
  };
}
