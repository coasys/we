/**
 * What the editor needs from whatever application is hosting it, as types and nothing else.
 *
 * This is the seam that makes the editor embeddable. Everything here was previously reached by
 * calling `useAiStore()` / `useTemplateStore()` / … directly — Solid context lookups into WE's shell,
 * which meant the editor could only ever run inside WE. Declared as a port instead, the editor
 * depends on a *shape*, and an application supplies it from whatever it already has: WE forwards its
 * stores, a third-party app forwards its own state, a test forwards plain signals.
 *
 * The surface is large because the editor genuinely drives a lot — it is an authoring tool, not a
 * widget. It is also honest: this is precisely the list an adopting application must satisfy, and
 * nothing is hidden behind an ambient import.
 *
 * Accessors are functions rather than values throughout, so the host chooses its own reactivity. WE
 * passes Solid accessors; nothing here names Solid's types. That is also why these live apart from
 * `host.ts`, which binds them to a Solid context: the editing session (`@we/editor/session`) is
 * written against these types and must not load Solid to read them.
 */
import type { LibraryHost } from '@we/agent-tools';
import type { AgentPort, EntityManifestEntry, LanguageModelPort } from '@we/backend-shared';
import type { DisplayPreferences, SchemaNode, TemplateSchema, ValidationContext, ViewDraws } from '@we/schema-shared';

/** A theme as the editor sees it. Structural, so a host is not required to use WE's own type. */
export interface EditorTheme {
  id: string;
  name: string;
  icon?: string;
  origin?: string;
  /** Serialised on the wire — the editor parses, so a host stores whatever it already stores. */
  css?: string | null;
  overrides?: string | null;
  slug?: string;
  version?: number;
  description?: string;
  [key: string]: unknown;
}

/** A theme being edited: the draft, and whether it differs from what was last saved. */
export type EditorEditingTheme = EditorTheme & { isDirty: boolean };

/**
 * Templates: the working copy, the catalogue, and persistence.
 *
 * Member names mirror WE's `templateStore` exactly, so the adapter that satisfies this port is a
 * structural pass-through rather than a translation layer. That is deliberate at this stage — the
 * point of the port is to break the dependency, and a rename on top of that would make the same
 * change twice as hard to review. Names can narrow when state migrates into the editor.
 */
export interface TemplatePort {
  /**
   * The template being edited — the session's target. Usually the one on screen; it can also be a
   * template drawn with it, such as a section inside its shell, edited where it is seen. Everything
   * the editor reads and writes as "the template" is this one.
   */
  currentTemplate: TemplateSchema & { id?: string; version?: number; slug?: string };
  switcherGroups: () => { label: string; items: { id: string; name: string; icon?: string }[] }[];
  updateTemplate: (next: TemplateSchema) => void;
  switchTemplate: (id: string) => void;
  persistCurrentTemplate: () => Promise<unknown>;
  publishToSpace: (datasetId: string, spaceName: string) => Promise<boolean>;
  operationLoading: () => string | null;
  installFromMarketplace: (templateId: string) => Promise<void>;
  deleteMarketplaceTemplate: (templateId: string) => Promise<void>;
  publishToMarketplace: (options: PublishOptions) => Promise<unknown>;
  /** The saved versions of a view template, newest first. Nothing for a template that is not a view. */
  versionsOf: (template: TemplateSchema) => Promise<TemplateVersionEntry[]>;
}

/** One saved version of a view: what it held, who saved it, and when. */
export interface TemplateVersionEntry {
  id: string;
  version: number;
  schema: TemplateSchema;
  /** The DID of whoever saved it. */
  author: string;
  /** Milliseconds since the epoch. */
  at: number;
}

/**
 * Themes: the catalogue, the active selection, and how a theme is worn.
 *
 * A theme being edited is not here: it is the editing session's (`EditorSession.editingTheme` and
 * the members beside it), which shows its draft through {@link ThemeLibraryPort.preview}.
 */
export interface ThemePort {
  allThemes: () => EditorTheme[];
  builtInThemes: () => EditorTheme[];
  installedThemes: () => EditorTheme[];
  spaceThemes: () => EditorTheme[];
  currentTheme: () => EditorTheme;
  currentThemeId: () => string;
  setCurrentTheme: (themeId: string) => void;
  themeScope: () => 'global' | 'scoped';
  /** The agent's persisted choice, which a preview temporarily masks. */
  themeScopePreference: () => 'global' | 'scoped';
  /** Preview a scope for this editing session only; null returns to the preference. */
  previewThemeScope: (scope: 'global' | 'scoped' | null) => void;
  /** The colour scheme the person wears. */
  themeMode: () => 'light' | 'dark' | 'system';
  setThemeMode: (mode: 'light' | 'dark' | 'system') => unknown;
  /** The person's display needs (`DisplayPreferences` in @we/themes), applied over any theme. */
  displayPreferences: () => DisplayPreferences;
  setDisplayPreference: <K extends keyof DisplayPreferences>(key: K, value: DisplayPreferences[K] | null) => unknown;
  publishToSpace: (datasetId: string, spaceName: string) => Promise<boolean>;
  publishToMarketplace: (options: PublishOptions) => Promise<unknown>;
}

/** A message in the editor's chat. */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt?: string;
  status?: 'sending' | 'streaming' | 'sent' | 'error';
}

/** A saved chat, to name and address. */
export interface ChatSummary {
  id: string;
  name: string;
}

/**
 * The editing session — which mode the surface is in, the panel geometry, the working schema and its
 * history, the theme being edited, and the chat.
 *
 * Made by `createEditorSession` (`@we/editor/session`) over an {@link EditorSessionHost}; the
 * components read it as `host.session`. Named a session rather than after the AI because that is what
 * it is: panel modes, selection, undo/redo and the working schema are the editing session, and AI chat
 * is one feature that reads them.
 */
export interface EditorSession {
  // Mode
  isEditingTemplate: () => boolean;
  isEditingTheme: () => boolean;
  editAction: () => 'edit' | 'fork' | 'fresh' | null;
  /** Whether a session opened: asking to edit a built-in offers its fork instead. */
  enterTemplateEditing: (action?: 'edit' | 'fork' | 'fresh') => boolean;
  /** Opens a session on the app — the one named, made the agent's app first, or the one they are in. Starts in preview, as a template's does. */
  editApp: (id?: string) => Promise<void>;
  /** The same, then asks for a name for a copy of it: how an app that is built in is made one's own. */
  forkApp: (id?: string) => Promise<void>;
  exitTemplateEditing: () => void;
  /**
   * Open the theme editor on `themeId` (started afresh), or on what is being edited, else the theme on
   * screen — as the full-screen studio where the host prefers it ({@link EditorSessionHost.themeStudio}),
   * else as the side panel.
   */
  enterThemeEditing: (themeId?: string) => void;
  exitThemeEditing: () => void;
  toggleThemeEditing: () => void;
  /** Whether theme editing opens as the full-screen studio here rather than as the side panel. */
  themeStudioPreferred: () => boolean;
  /** Whether the studio is up: open, over a theme being edited. */
  themeStudioOpen: () => boolean;
  /** Open the studio on `themeId`, or on what is being edited, else the theme on screen — whatever the host prefers. */
  openThemeStudio: (themeId?: string) => void;

  // The working schema, and the history over it
  contentMode: () => 'preview' | 'visual';
  setContentMode: (mode: 'preview' | 'visual') => void;
  schemaJson: () => string;
  onSchemaEdit: (json: string) => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  /** What the undo button says: why a theme's own edits are not undone, where others edit it too. */
  undoHint: () => string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  pushSnapshot: () => void;
  /**
   * Keep the edit just made: save the working copy to its record. Call this rather than
   * `templates.persistCurrentTemplate`, so whether an edit can be saved stays the host's question.
   */
  commitEdit: () => Promise<void>;
  /** The template being edited is a view, whose saves are logged. */
  isEditingView: () => boolean;
  /** The saved versions of the view being edited, newest first. */
  viewVersions: () => Promise<TemplateVersionEntry[]>;
  /** Put a saved version back as the working copy, in one undoable step, and save it as a new version. */
  restoreVersion: (version: TemplateVersionEntry) => Promise<void>;

  // The template being worked on
  templateName: () => string;
  templateIcon: () => string;
  /** Built in, so not editable in place. No session opens on one (it is forked first); controls disable on it anyway. */
  isReadOnly: () => boolean;
  startFork: () => void;
  startFresh: () => void;
  /**
   * Name a new view for a view slot: made drawing what the slot hands over, shown in it and edited
   * there. With a name, it is made in the space with that name, without asking.
   */
  startView: (slot: { id: string; label: string; accepts: ViewDraws }, name?: string) => void;
  /**
   * Edit a view where it is drawn: a session opened on it, as one made for a slot is. A built-in
   * view, a module's or an installed app's is copied into the space first, and the copy edited. False
   * when there is nothing to edit — no such view, or a copy the person may not make.
   */
  editView: (id: string) => Promise<boolean>;
  pickerOpen: () => boolean;
  pickerAction: () => 'fork' | 'fresh' | 'view';
  pickerDefaultName: () => string;
  pickerDefaultIcon: () => string;
  pickerShowDestination: () => boolean;
  confirmPicker: (name: string, icon: string, destination: 'personal' | 'space') => Promise<void>;
  cancelPicker: () => void;

  // Panel geometry
  isOpen: () => boolean;
  toggle: () => void;
  open: () => void;
  close: () => void;
  codePanelOpen: () => boolean;
  toggleCodePanel: () => void;
  openCodePanel: () => void;
  closeCodePanel: () => void;
  themePanelOpen: () => boolean;
  toggleThemePanel: () => void;
  openThemePanel: () => void;
  closeThemePanel: () => void;
  visualPanelOpen: () => boolean;
  toggleVisualPanel: () => void;
  /**
   * Where each panel should open, or null while it is closed — what a host's dock system reads to
   * place them. All four answer `'right'`, an opening bid: where a panel goes after that is the
   * person's and the host's.
   */
  aiDockEdge: () => 'right' | null;
  codeDockEdge: () => 'right' | null;
  themeDockEdge: () => 'right' | null;
  visualDockEdge: () => 'right' | null;
  /** The opening size and overlay bid every editor panel shares. */
  editorDockSize: () => 'md';
  editorDockFloat: () => boolean;

  // The theme being edited
  /** The draft, or null while no theme is being edited. Its non-nullness is what mounts the theme editor. */
  editingTheme: () => EditorEditingTheme | null;
  /** Start editing `themeId`, or the theme on screen, afresh: a new draft and a new theme history. */
  startEditing: (themeId?: string) => void;
  /**
   * The role the panel should reveal, kebab-case, or empty.
   *
   * `startEditing` opens the editor; this says what you came for. The inspector's role readout is
   * the caller that needs it — its whole gesture is "this colour is wrong, take me to it", and
   * landing at the top of a panel of forty roles is a worse answer than not offering the jump.
   * Notifies on every set, a repeat of the same role included.
   */
  focusedRole: () => string;
  focusRole: (role: string) => void;
  /**
   * Change the base preset. Takes the new preset's polarity and lightness range so its natural
   * light/dark mode shows through, then fills the rest from how the preset is drawn.
   */
  changeBasePreset: (preset: string | undefined) => void;
  updateEditingOverrides: (overrides: Record<string, unknown>) => void;
  updateEditingCss: (css: string) => void;
  updateEditingMeta: (fields: { name?: string; icon?: string }) => void;
  /** Write the draft over the theme being edited and keep editing. Resolves to what was saved. */
  saveEditingTheme: () => Promise<EditorTheme | null>;
  /** End the theme session, putting back what was worn before it. */
  cancelEditing: () => void;

  // AI chat. Read by `@we/editor/ai` only — listed here because the session is one object today, and
  // this is the slice that moves behind its own port when the assistant grows past template editing.
  messages: () => ChatMessage[];
  isStreaming: () => boolean;
  streamingContent: () => string;
  /** The node has a language model to talk to. The composer says so when it has not. */
  assistantAvailable: () => boolean;
  /** Which model answers, and whether it can — for the header's status line. Null until checked. */
  assistantStatus: () => EditorAssistantStatus | null;
  refreshAssistant: () => Promise<void>;
  sendMessage: (text: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  /** This template's saved chats, newest first. */
  sessions: () => ChatSummary[];
  activeSessionId: () => string | null;
  newChat: () => Promise<void>;
  switchSession: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
}

/** The chat's model, as the header shows it. Structural — the backend contract's own shape passes. */
export interface EditorAssistantStatus {
  state: 'ready' | 'loading' | 'error' | 'unchecked' | 'none';
  name: string;
  model: string;
  detail: string;
}

/** Who the user is, and which dataset the editor is working against. */
export interface EditorIdentityPort {
  /** `did` is this device's key; `dids` every DID that is me, this device first. */
  me: () => { did?: string; dids?: string[] } | undefined;
  currentDataset: () => unknown;
  /**
   * The person's spaces in their order, as the host lists them: a template or theme is published into
   * one of the spaces they hold, so a row to join (`kind` `joinable`) is not offered.
   */
  spaces: () => { id: string; name: string; avatar?: string; kind: string }[];
  marketplaceJoined: () => boolean;
  spaceDefaultTemplateId: () => string;
  spaceDefaultThemeId: () => string;
  /** Profiles the host has cached, and a way to ask it to fetch one it hasn't. */
  agents: () => EditorAgentProfile[];
  fetchAgent: (did: string) => void | Promise<void>;
}

/** An author profile as the editor renders it. Structural — the host's own shape passes. */
export interface EditorAgentProfile {
  did: string;
  firstName?: string;
  lastName?: string;
  handle?: string;
  avatar?: string;
}

/** Publishing metadata, shared by templates and themes. */
export interface PublishOptions {
  name: string;
  description: string;
  icon?: string;
  slug?: string;
  themeId?: string;
  [key: string]: unknown;
}

/**
 * Images the editor can browse and upload — the background picker.
 *
 * A port rather than a direct model import: browsing "images already in this space" and "store this
 * file, give me a URL" are host concerns, and reaching for `ImageBlock` directly would have made the
 * editor backend-coupled for a picker.
 */
export interface EditorImage {
  id: string;
  src: string;
  altText?: string;
}

export interface EditorImagePort {
  list: (limit?: number) => Promise<EditorImage[]>;
  upload: (file: File) => Promise<string>;
}

/**
 * What the editor is told about the regions of a page somebody else provides — a module's part, a
 * module's own panel, a section — so it can name the owner and offer the routes to taking one over.
 *
 * A port because ownership is the host's knowledge: which modules exist, which are on here, what a
 * part is called and what it needs. The editor decides what to offer; the host says what is true.
 */
export interface OwnedPart {
  /** `<moduleId>.<name>` — what a `$part` names. */
  id: string;
  label: string;
  description?: string;
  moduleId: string;
  moduleName: string;
  /** Names the part needs from where it is placed, with what each is. */
  inputs: { name: string; description: string }[];
  /** Why it cannot draw here, as a sentence — empty when it can. */
  missing: string;
  /** Where turning its module back on lives, when the person looking can. */
  fix?: { label: string; go: () => void };
}

export interface OwnedPanel {
  /** `<moduleId>:<name>`. */
  dockId: string;
  moduleId: string;
  moduleName: string;
  /** The module's own name for the panel — the dock's `dock` in a `meta.panels` entry. */
  dock: string;
  title: string;
  /** Built from the module's own parts, so arranging it keeps the pieces the module's. */
  composed: boolean;
  /**
   * What those parts are called, in the order the panel places them — the pieces arranging keeps the
   * module's. Everything else in the panel is layout, and arranging makes that the template's.
   */
  placed: string[];
}

export interface OwnedView {
  id: string;
  name: string;
  /** Where it comes from, as a phrase: "built into WE", "from Polls", "this space's own". */
  source: string;
  /** Why a copy cannot be made in its place here, as a sentence — empty when it can. */
  forkBlocked: string;
}

export interface OwnersPort {
  part: (id: string) => OwnedPart | null;
  /** Every part a template can place here — the parts palette. */
  parts: () => OwnedPart[];
  /**
   * A placed part as nodes the template owns: `one` opens a level and keeps the pieces below it as
   * references; `all` forks the whole thing. Null for a part nobody publishes.
   *
   * Every level opened carries `forkedFrom` (`part:<id>`) and `forkedPart` — the placement it replaced
   * and a fingerprint of it as opened — which is what lets the editor give it back.
   */
  openPart: (placement: SchemaNode, depth: 'one' | 'all') => SchemaNode | null;
  /**
   * A placed part opened only as far as one node inside it: each placement on `chain` (outermost
   * first, starting with `placement`) opened a level, every part beside the path left a reference.
   * Ids are kept, so `target` is found in the result; `parts` names what was opened, outermost first.
   */
  openPath?: (
    placement: SchemaNode,
    chain: string[],
    target: string,
  ) => { node: SchemaNode; target: SchemaNode; parts: string[] } | null;
  panel: (dockId: string) => OwnedPanel | null;
  /** The module's own composition of a panel — what arranging it copies into the template. */
  panelNode: (dockId: string) => SchemaNode | null;
  view: (id: string) => OwnedView | null;
  /**
   * Copy a section into the space and put the copy in its place for everyone there; a slot's page is
   * copied as a new view beside it. Resolves to the copy's id, or null when it could not be made.
   */
  forkView?: (id: string) => Promise<string | null>;
  /** Open a template on its own, to edit it — how a section of a space is edited. */
  openTemplate?: (id: string) => void;
  /**
   * When the template on screen is a section, edited on its own: what it is called, and — when it was
   * opened from a shell — that shell's name and the way back to it. Null when a shell is on screen.
   */
  sectionOnItsOwn?: () => { section: string; shell?: { name: string; back: () => void } } | null;
}

/**
 * What the session edits beyond the template on screen: a section its shell draws, edited where it is
 * seen. The host decides which sections may be; the editor decides when to go in and come out.
 */
export interface EditTargetsPort {
  /** The view being edited in place, or null while it is the template on screen. */
  view: () => { id: string; name: string } | null;
  /** Whether a section the shell draws can be edited where it is — one the agent may change. */
  canEditView: (id: string) => boolean;
  /** Edit that section in place. False when it cannot be. */
  enterView: (id: string) => boolean;
  /** The app being edited — the chrome around every space — or null while it is not. */
  app?: () => { name: string } | null;
  /** Edit the app the agent is in, where it is drawn. False when this host has no app to edit. */
  enterApp?: () => boolean;
  /** Back to the template on screen. */
  leave: () => void;
}

export interface EditorHost {
  /**
   * Where the theme studio's back button goes, and what it is called there — the host's own
   * appearance settings. Without it the studio has no back button, only its close.
   */
  appearance?: { label: string; open: () => void };
  /** What the session edits beyond the template on screen. Without it, only that template is edited. */
  targets?: EditTargetsPort;
  /** What the host knows about regions somebody else provides. Without it the editor names none. */
  owners?: OwnersPort;
  template: TemplatePort;
  theme: ThemePort;
  session: EditorSession;
  identity: EditorIdentityPort;
  images?: EditorImagePort;
  /** Registry the code and inspector panels resolve component metadata through. */
  registry?: Record<string, unknown>;
  /** Named schema fragments a host makes placeable, for the inspector's value pickers. */
  fragments?: () => Record<string, SchemaNode>;
}

// ─── The session's host ─────────────────────────────────────────────────────────────────────────

/**
 * The template on screen, or a section the shell on screen draws — edited through its working copy,
 * which the shell draws in its place while it is the target.
 */
export type EditTarget =
  | { kind: 'screen' }
  | { kind: 'view'; id: string; name: string; draft: TemplateSchema }
  /** The app around every space — its working copy is what the chrome is drawn from while edited. */
  | { kind: 'app'; draft: TemplateSchema };

/**
 * What the editing session edits — kept apart from what is on screen.
 *
 * A section is drawn by the shell on screen and is a template of its own, and so is the app around
 * both. Editing either in place, where it is seen, needs the session to name its target and every
 * editing path — the inspector, the overlay, the cards, the code panel, the AI's patches, undo,
 * saving — to go through that name rather than through the template on screen.
 */
export interface EditTargetPort {
  /** What is being edited. */
  target: () => EditTarget;
  /** Edit a section where its shell draws it, from the template the shell draws it from. */
  enterView: (id: string, saved: TemplateSchema) => void;
  /** Edit the app the agent is in, where it is drawn: around everything. */
  enterApp: (saved: TemplateSchema) => void;
  /** Back to the template on screen. A section's working copy is dropped; its edits are saved already. */
  leave: () => void;
  /** Its working copy — a store, so the renderer and the editor read it finely. */
  template: () => TemplateSchema;
  /** Replace its working copy, keeping the store's identity. */
  update: (next: TemplateSchema) => void;
  /** Save its working copy to its own record. */
  persist: () => Promise<void>;
  /** It ships with the app, so editing it means forking it. */
  isBuiltIn: () => boolean;
  /**
   * Which history it has. A space's template and an agent's can share an id, so the origin is part
   * of the key: two templates' undo must never be one stack.
   */
  key: () => string;
}

/**
 * The themes, as an editing session needs them: the library a theme is opened from, a way to show
 * the draft where the theme is worn, and a way to keep it.
 */
export interface ThemeLibraryPort {
  allThemes: () => EditorTheme[];
  currentTheme: () => EditorTheme;
  /** Which theme is on screen. Another one put there ends the theme session. */
  currentThemeId: () => string;
  /** Put a theme on screen — a draft just kept as a new theme, which is the one edited from then on. */
  setCurrentTheme: (themeId: string) => void;
  /**
   * Wear this draft wherever the theme being edited is worn, in place of the saved one; null puts
   * the saved one back, and is called once, when the theme session ends.
   */
  preview: (theme: EditorTheme | null) => void;
  /**
   * Keep the draft: over its own record when it has one that may be written, else as a new theme of
   * the person's own. Resolves to what was saved — with a new id, for a new theme, which the session
   * then puts on screen — or null when nothing could be.
   */
  save: (theme: EditorTheme) => Promise<EditorTheme | null>;
  /** The theme is the person's own, so nobody else edits it under them. */
  owned: (themeId: string) => boolean;
  /**
   * The theme as its controls should open on it: every setting it leaves unset read from how it is
   * drawn, so a slider starts where the theme already looks. Only the host can say how a theme is
   * drawn.
   */
  opened: (theme: EditorTheme) => EditorTheme;
  /**
   * The theme moved onto another base preset — or off one, with none: the preset's polarity,
   * lightness range and CSS, its surfaces reconciled, and what it leaves unset read from how the
   * result is drawn.
   */
  rebased: (theme: EditorTheme, preset: string | undefined) => EditorTheme;
}

/** Where a session's chats are kept: one chat per conversation about a template. */
export interface EditorChatsPort {
  /** Where they are kept, or nothing while there is nowhere yet. A different answer reloads them. */
  home: () => unknown;
  /** The chats about a template, newest first, and the newest one's messages. */
  about: (templateId: string) => Promise<{ chats: ChatSummary[]; latest: ChatMessage[] }>;
  messages: (chatId: string) => Promise<ChatMessage[]>;
  start: (templateId: string, name: string) => Promise<ChatSummary>;
  /** Keep a message; a reply is marked as the model's, with the model the status line last named. */
  append: (chatId: string, message: { role: 'user' | 'assistant'; content: string; model: string }) => Promise<void>;
  clear: (chatId: string) => Promise<void>;
  delete: (chatId: string) => Promise<void>;
}

/**
 * What an editing session needs from its host. WE implements it from its stores; another host
 * embedding the editor implements it from its own state.
 */
export interface EditorSessionHost {
  /** What the session edits: the template on screen, or another drawn with it. */
  target: EditTargetPort;
  /**
   * The templates. `currentTemplate` here is the one on screen — putting another there ends the
   * session — while the session edits {@link EditTargetPort.template}.
   */
  template: TemplatePort & {
    allTemplates: () => TemplateSchema[];
    appTemplate: () => TemplateSchema;
    appTemplateId: () => string;
    setAppTemplate: (id: string) => Promise<boolean>;
    isBuiltInTemplateId: (templateId: string) => boolean;
    /** The stored record of a template, or nothing for one that has none. */
    getTemplateRecord: (templateId: string) => unknown;
    saveTemplateAs: (
      schema: TemplateSchema,
      destination?: 'root' | 'space',
      options?: { activate?: boolean },
    ) => Promise<boolean>;
    /** Where a template's record is kept, for an agent on the backend to write it. */
    storedAt: (template: TemplateSchema) => { dataset: unknown; recordId: string } | undefined;
    /**
     * Whether the person may change this template where it is kept — a space's template is its
     * author's and its admins' under the space's rules. Asked before the assistant is given the
     * request, so it can say so rather than fail on saving. Absent: assumed yes.
     */
    mayEdit?: (template: TemplateSchema) => Promise<boolean>;
    /** Run something that writes a template's record from outside, and read the record back. */
    writtenElsewhere: <T>(
      template: TemplateSchema,
      run: () => Promise<T>,
    ) => Promise<{ result: T; stored: TemplateSchema | undefined }>;
    /**
     * Call `replaced` whenever a version of the template being edited, saved somewhere else, has
     * just been put in its place. `editing` answers whether a template is the one this session
     * edits. Returns its own removal.
     */
    onReplacedUnderSession: (probe: {
      editing: (template: TemplateSchema) => boolean;
      replaced: (template: TemplateSchema) => void;
    }) => () => void;
  };
  theme: ThemeLibraryPort;
  /**
   * Whether theme editing opens as the full-screen studio rather than as the side panel. Absent: the
   * side panel, always.
   */
  themeStudio?: () => boolean;
  /** The model the chat talks to, and an agent the backend runs, each absent where there is none. */
  assistant: {
    languageModel: () => LanguageModelPort | undefined;
    agents: () => AgentPort | undefined;
  };
  chats: EditorChatsPort;
  /** What the validator knows a template may name here: the models and operations it may use. */
  validation: () => ValidationContext;
  /** The models the space on screen adds, which a request to the model is told about. */
  models: () => EntityManifestEntry[];
  /** The space on screen, if any: a fork can be put there. */
  currentSpace: () => unknown;
  /**
   * The person's library and the marketplace, for keeping a part of the template and using one kept
   * (`keep_part`, `use_part`, `find_building_blocks`). Absent: the chat is not offered them.
   */
  library?: () => Omit<LibraryHost, 'tree' | 'recordTypes'> | undefined;
  /**
   * Copy a built-in page into the space: a section takes its place for every member, a slot's page
   * stays and its copy is a new view. Resolves to the copy's id; null when it cannot be copied, the
   * host having said why. Absent: only stored views are edited.
   */
  forkView?: (id: string) => Promise<string | null>;
  /**
   * Show a view in a view slot, for this reader — what a view made for a slot is drawn in as soon as
   * it exists, so it is edited where it will be seen. Absent where the host has no slots.
   */
  showInSlot?: (slot: string, viewId: string) => void;
  /** The window's keys — undo, redo and the chord that opens the editor — and the clock and ids. */
  platform: {
    listen: (type: 'keydown', listener: (event: KeyboardEvent) => void, options?: { capture?: boolean }) => () => void;
    now: () => number;
    randomId: () => string;
  };
  toasts: {
    info: (message: string) => unknown;
    success: (message: string) => unknown;
    warning: (message: string) => unknown;
    error: (message: string) => unknown;
  };
  /** Model reads wait for it: nobody can have opened the chat before the first screen is up. */
  firstScreen: { open: () => boolean };
}
