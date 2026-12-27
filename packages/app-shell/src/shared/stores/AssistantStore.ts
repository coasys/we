/**
 * AssistantStore — the app's assistant: whether its panel is open, its conversations, and which of
 * them has something the person has not seen.
 *
 * The assistant is the agent that builds a space while somebody talks to it (see `runAssistant` in
 * `@we/agent-tools`). WE runs it: the client that sends a request runs the reply, calling the node's
 * selected model one turn at a time and carrying out what it asks for through the app's own write
 * paths, so the space's rules judge every write as they would the person's.
 *
 * ## Places and their conversations
 *
 * One panel for the whole app, holding conversations by *place*: the person's own (`PERSONAL`), and
 * each space. A place holds as many conversations as the person starts. A space's are kept in the
 * space as records (`assistantConversation.ts`), so they are there on every device and its members
 * can read how the space came to be; the person's own are kept in their own dataset, and go with them
 * from space to space. The panel shows the place it is in: the space on screen, unless the person
 * turned to their own; another space's place is reached by going there.
 *
 * A reply acts on the space on screen when it was asked for — a space's conversation on its space,
 * the person's own on whichever space they are in, or on none — and keeps to it if the person moves
 * on while it runs: what it reads of the space is that space's, and what only the screen can do
 * answers that the space is no longer on it.
 *
 * Every conversation is offered as an {@link AgentConversationsPort} — the shape the AI chat already
 * reads — so a surface can draw it the way it draws a conversation the node keeps.
 *
 * ## What has not been seen
 *
 * A reply that ends while its conversation is not the one on screen leaves it *unread*; one waiting
 * on the person (a question, options to pick from) leaves it *waiting*, which a surface marks more
 * strongly. Both are kept by conversation and summed by place (`notices`), for the panel's tabs and the
 * sidebar's faces. What has been read is this device's: kept in its storage, not in the space.
 *
 * ## The panel is the app's
 *
 * Never template content: a template the assistant is editing could otherwise remove the thing
 * editing it. While a space is new and nothing has been built, the panel covers the whole of the
 * space (`assistantCentred`), the first thing anybody sees; with the template's first change it moves
 * into a panel at the right edge, the same screen beside what it built. It is opened from the top of
 * the sidebar, anywhere.
 *
 * ## What it may do is the space's rules
 *
 * Asked of the policy before each reply (`policyStore.may`): a change the person may not make is not
 * offered as a tool at all, rather than offered and refused.
 *
 * ## Showing, choosing, undoing
 *
 * A reply can light up part of the screen (`pointing`, drawn by the spotlight), put options in front
 * of the person and wait for their pick (`pendingChoice`), and be taken back (`undoReply`). What each
 * reply changed is kept here, in memory, with the values it replaced (`undo.ts`), for the session.
 *
 * ## Talking to it
 *
 * The mic beside the field listens until it is pressed again (`listening`). What is said gathers in
 * `heard`, and after a quiet spell it is sent as the person's request, marked as spoken so the
 * assistant reads it for what was meant rather than what the transcript says. It goes on listening,
 * so a conversation can be had without touching the keyboard.
 */
import {
  type AgentAction,
  type AgentConversationResult,
  type AssistantPermissions,
  type AssistantRunOptions,
  type Choice,
  type FlowSummary,
  type ModelDefinition,
  type PageLook,
  type Pointed,
  type PointTarget,
  type RecordChange,
  type RecordHost,
  runAssistant,
  type ShareToolsetOptions,
  type ThemeCreateOptions,
  type ThemeOption,
  type UiToolsetOptions,
} from '@we/agent-tools';
import type {
  AgentConversationMessage,
  AgentConversationRef,
  AgentConversationsPort,
  AgentReplyStatus,
  AgentStep,
  ConversationTurn,
  EntityManifestEntry,
  Policy,
  WorkflowDefinition,
} from '@we/backend-shared';
import { type DatasetProxy, getEntity } from '@we/entities';
import type { DockEdge } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import type { NameSources } from '@we/schema-shared';

import {
  appendRequest,
  conversationMessages,
  type ConversationSummary,
  createConversation,
  deleteConversation,
  labelConversation,
  labelOf,
  listConversations,
  startReply,
  updateReply,
} from '../assistant/assistantConversation';
import type { AssistantTrace, ReplyRecorder, TracedSpace } from '../assistant/assistantTrace';
import type { PageReading } from '../assistant/pageReading';
import type { LayoutEditing } from '../assistant/screenActions';
import { describeUndo, type ReplyChange, undoChanges } from '../assistant/undo';
import type { Operations } from '../invokeOperation';
import type { Library } from '../library/library';
import { libraryWords } from '../library/libraryPages';
import type { PlatformStorage, PlatformTimers } from '../platform/port';

/**
 * The opening question on a new space. Asking what the space is for draws out its purpose — a book
 * club that argues about what to read — which is more to build from than asking what to make, which
 * draws out a screen. "This space" rather than its name: the name is already in the top corner, and
 * repeated in the question it reads as a label.
 */
const FIRST_QUESTION = "What's this space for?";
/** What the question is once something has been built. */
const LATER_QUESTION = 'What would you like to do here?';
/** What the person's own conversation opens on: it is about whatever they bring to it. */
const PERSONAL_QUESTION = 'What can I help with?';

/** How many earlier messages a reply is given: enough to follow a build, not a whole history. */
const HISTORY = 24;

/** The place of the person's own conversations, beside every space's. */
export const PERSONAL = 'personal';

/** Something in a conversation the person has not seen: a reply, or a question waiting on them. */
export type AssistantNotice = 'unread' | 'waiting';

/** A place the panel offers: the person's own, or a space. */
export interface AssistantPlace {
  /** `PERSONAL`, or the space's dataset id. */
  id: string;
  name: string;
  /** The space's picture, where it has one. */
  avatar?: string;
  /** The place the panel is showing. */
  here: boolean;
  notice?: AssistantNotice;
  /** A reply is being written in one of its conversations. */
  busy: boolean;
}

/** A conversation as the panel lists it. */
export interface AssistantChat {
  ref: AgentConversationRef;
  /** What it is about: the person's first words, or empty while they have said nothing. */
  label: string;
  createdAt: number;
  notice?: AssistantNotice;
  busy: boolean;
}

export interface AssistantConfirm {
  question: string;
}

/** Part of the screen the assistant is lighting up, and the words beside it. */
export interface Pointing {
  what: Pointed;
  label: string;
}

/** Options the running reply has put in front of the person, waiting on their pick. */
export interface AssistantChoice {
  question: string;
  choices: Choice[];
}

/** Whether a reply can be taken back: it changed something, and has not been yet. */
export type UndoState = 'available' | 'undone';

/** How long a page is given to draw a change and read its records before it is looked at. */
const LOOK_SETTLE_MS = 1200;
/** How long a reply's `point_at` waits for the spotlight to say whether it found the part. */
const POINT_WAIT_MS = 2500;

/**
 * How long a quiet spell is, after which what was said is sent. Longer than a breath between
 * sentences, short enough that the person is not left wondering whether they were heard.
 */
const QUIET_MS = 2500;

/** Whether the mic is listening. */
export type ListenState = 'off' | 'starting' | 'on';

/** Listening, as the host does it: the microphone, and speech to text. */
export type AssistantListen = (handlers: {
  onText: (text: string) => void;
  onLevel: (level: number, speaking: boolean) => void;
  onError: (error: unknown) => void;
}) => Promise<{ stop(): Promise<void> }>;

export interface AssistantStore {
  /** Whether the panel is open. */
  assistantOpen: Accessor<boolean>;
  /**
   * The panel stands in the middle of the screen rather than at an edge: the space is new, nothing
   * has been built, and the conversation is the whole of what there is to see.
   */
  assistantCentred: Accessor<boolean>;
  /**
   * What the assistant asks before anything has been said: what the space is for, while it is new,
   * and what to change once it has a layout. A conversation is titled with the one it opened on, and
   * shows it as its first line.
   */
  openingQuestion: Accessor<string>;
  /** The address of the page on screen, which the panel's top names ("on the Repairs page"). Empty where there is none. */
  pagePath?: Accessor<string>;
  /** The space's own kinds of record, in words ("Repair"), for the openers' suggestions. */
  spaceKinds?: Accessor<string[]>;
  /** Where in the library the person is, while it is open: its address there, or null. */
  libraryAt?: Accessor<string | null>;
  /** The edge the panel docks at, or null while it is closed or centred — the key its dock reads. */
  assistantEdge: Accessor<DockEdge | null>;
  openAssistant: () => void;
  /**
   * Open the assistant on a new conversation with `draft` in its composer, for the person to read and
   * send. Never sent from here: a template may offer the words, only the person asks.
   */
  openAssistantWith: (draft: string) => void;
  /** Words {@link openAssistantWith} offered that the composer has not taken yet; empty for none. */
  draftOffered: Accessor<string>;
  /** Take {@link draftOffered} into a composer: answers it and clears it, so it is taken once. */
  takeDraft: () => string;
  closeAssistant: () => void;
  toggleAssistant: () => void;
  /** Whether the node has a model the assistant can talk through. */
  assistantAvailable: Accessor<boolean>;
  /**
   * The conversations of the place on screen, in the shape the AI chat reads: `create` starts one
   * there, `list` is {@link chats}. Wiring: the panel's, no template's.
   */
  conversations: AgentConversationsPort;
  /** The place the panel is showing: `PERSONAL` or the space on screen. */
  place: Accessor<string>;
  /** The places to offer: the person's own, the space on screen, and any other with news or a reply running. */
  places: Accessor<AssistantPlace[]>;
  /** Show a place. Another space's is shown by going to that space. */
  choosePlace: (id: string) => void;
  /** The place's conversations, newest first. */
  chats: Accessor<AssistantChat[]>;
  /** The conversation on screen, or null for a new one, made when the person first asks. */
  chatInView: Accessor<AgentConversationRef | null>;
  /** Show a conversation of the place; null starts a new one. */
  chooseChat: (id: string | null) => void;
  /** What has not been seen, by place. A template reads it as `shell.assistantNotices`. */
  assistantNotices: Accessor<Record<string, AssistantNotice>>;
  /** The strongest notice anywhere, for the way into the panel: `shell.assistantNotice`. */
  assistantNotice: Accessor<AssistantNotice | null>;
  /** A question a reply in the conversation on screen is waiting on, or null. */
  pendingConfirm: Accessor<AssistantConfirm | null>;
  /** Answer {@link pendingConfirm}. */
  answerConfirm: (yes: boolean) => void;
  /** The ways to what a reply made, offered under it, by the reply's message id. */
  actionsOf: (messageId: string) => AgentAction[];
  /** Follow one of them. */
  runAction: (action: AgentAction) => void;
  /** What the assistant is pointing at, or null. Drawn by the spotlight, over everything. */
  pointing: Accessor<Pointing | null>;
  /** The spotlight's report: whether what is pointed at is on screen. */
  pointingFound: (found: boolean) => void;
  /** Put the spotlight out. */
  dismissPointing: () => void;
  /**
   * Lend the reading of the page as it is drawn, which only what draws it can do. Returns the
   * disposer. Without one the assistant is not offered `look_at_page`.
   */
  providePageReader: (read: (phone: boolean) => PageReading | null | Promise<PageReading | null>) => () => void;
  /** Options the running reply is waiting on the person to pick from, or null. */
  pendingChoice: Accessor<AssistantChoice | null>;
  /** Show an option while the person considers it — a theme on the whole screen — or stop (null). */
  previewChoice: (index: number | null) => void;
  /** Answer {@link pendingChoice}: the option picked, or null for none of them. */
  pickChoice: (index: number | null) => void;
  /** Whether a reply, by its message id, can be undone or has been. Undefined: nothing to undo. */
  undoState: (messageId: string) => UndoState | undefined;
  /** Put back what a reply changed. Answers what was put back, in a sentence. */
  undoReply: (messageId: string) => Promise<string>;
  /** Whether the host can listen at all: a microphone, and a node that turns speech into text. */
  canListen: () => boolean;
  /** Whether the mic is listening. */
  listening: Accessor<ListenState>;
  /** How loud the microphone is, 0 to 1, while listening — for a meter. */
  listenLevel: Accessor<number>;
  /** What has been said and not yet sent. */
  heard: Accessor<string>;
  /** Why the mic could not listen, or stopped, in words for the person. */
  listenError: Accessor<string | null>;
  startListening: () => Promise<void>;
  /** Stop listening, and send what was heard. */
  stopListening: () => Promise<void>;
  /**
   * What each reply this client ran did, in full, to copy out — a developer feature
   * (`assistantTrace.ts`). Absent in a build without developer features.
   */
  trace?: AssistantTraceCopy;
  /** The space's layout in the editor: the panel's switch between editing by hand and preview. Absent: no switch. */
  layoutEditing?: LayoutEditing;
}

/** The trace as a surface offers it: whether to, and copying a reply or a conversation out. */
export interface AssistantTraceCopy {
  /** Whether the copy buttons show: the developer tools are on. */
  shown: Accessor<boolean>;
  /** Whether a reply, by its message id, was kept — only replies this client ran are. */
  has(message: string): boolean;
  /** Copy one reply's trace. Answers whether it got to the clipboard. */
  copyReply(message: string): Promise<boolean>;
  /** Copy every kept reply of a conversation, with the model's instructions. */
  copyConversation(conversation: string): Promise<boolean>;
}

/** What the assistant needs of the space on screen. */
export interface AssistantSpaceContext {
  /** The space's dataset, by its local id and handle. */
  dataset: () => { id: string; handle: DatasetProxy } | null;
  /** The person's own dataset, where a template made "for me" goes. */
  library: () => DatasetProxy | null;
  /** The space's name, as its members call it. */
  name: () => string;
  /** The space's models beside WE's: the ones it holds and the ones defined in it, as they are now. */
  models: () => EntityManifestEntry[];
  /** The kinds of record the features on in the space bring, beside its own. */
  featureModels?: () => EntityManifestEntry[];
  /** What the names of the space's kinds, flows and operations mean: name to IRI. Absent: WE's only. */
  names?: () => Partial<NameSources>;
  /** The record id of the space's own template, where it has one. */
  templateRecordId: () => string | undefined;
  /** The record id of the space's own theme, where it has one. */
  themeRecordId: () => string | undefined;
  /** The space has just been made and nothing in it has been built. */
  isNew: () => boolean;
  /**
   * Write the space's template record, by its id, and put what was saved on screen once it is. The
   * watch on the space's templates may be late or never fire for a write from this window, so the
   * person would not see what the assistant built. Answers what `write` answered. Absent: the record
   * is written and nothing else.
   */
  writeTemplate?: <T>(recordId: string, write: () => Promise<T>) => Promise<T>;
}

export interface AssistantStoreDeps {
  reactivity: ReactivityPort;
  /**
   * Whether the assistant is offered here: the app in use's `meta.offersAssistant`, else the seed's
   * `host.ui.assistant`. Absent: it is. Where it is not, the panel never opens: not over a new space,
   * and not when asked. Read live, since the person can change app without reloading.
   */
  offered?: () => boolean;
  /**
   * Whether a shell page (Library, Settings, Messages…) is over the space. A new space's assistant is
   * drawn over the space, centred, which a page covers; beside a page it docks at its edge instead.
   */
  overlayUp?: () => boolean;
  /** The platform's timers: how long a spotlight waits to be found, and the pause after speech. */
  timers: Pick<PlatformTimers, 'setTimeout' | 'clearTimeout'>;
  space: AssistantSpaceContext;
  /** The person's spaces, by dataset id, for naming another space's place. */
  spaces?: () => { id: string; name: string; avatar?: string }[];
  /** Go to a space, by its dataset id: how another space's place is shown. */
  goToSpace?: (id: string) => void;
  /** This device's storage: which conversation each place last showed, and what is unread. */
  storage?: PlatformStorage;
  /** The time, for when a conversation was made. Absent: 0, which only orders it; a new one is put first anyway. */
  now?: () => number;
  /** The person, by id: who the assistant acts as. */
  me: () => string | undefined;
  /** The node's model, by its `converse`. Absent where the backend has none that converses. */
  converse: () => AssistantRunOptions['converse'] | undefined;
  operations: Pick<Operations, 'invoke'>;
  /** Define a new kind of record in the space — the wizard's own save. */
  defineModel: (definition: ModelDefinition) => Promise<string>;
  /** Add fields and links to a kind the space defined — `extend_model`. */
  extendModel?: (definition: ModelDefinition) => Promise<string>;
  /** The people in the space on screen, by id and name, for a field that holds a person. */
  people?: () => { id: string; name: string }[];
  /** What the space's rules let the person do, asked before each reply. */
  may: (datasetId: string, action: string, record?: Record<string, unknown> | null) => Promise<boolean>;
  /** Open a record reference — `navigation.openRecordRef`. */
  openRecordRef: (ref: string) => void;
  /** Make a theme in the space and make it the space's look — `theme_create`. */
  createTheme?: ThemeCreateOptions['createTheme'];
  /** What the assistant may do on the person's screen — `ui_invoke`. */
  ui?: UiToolsetOptions;
  /** The host's parts the assistant may point at by name, as they are at each reply — `point_at`. Absent: only layout nodes. */
  pointTargets?: () => PointTarget[];
  /** Where in the space the page on screen is, and going to another — what `look_at_page` is told. */
  page?: { path: () => string; go: (path: string) => void };
  /** Where in the library the person is, while it is open over the space: its address there, or null. */
  libraryAt?: () => string | null;
  /** This computer is in host mode, where the assistant has no place: its panel is not drawn, open or not. */
  hosting?: () => boolean;
  /** The themes an option card may be — `offer_choices`. */
  themes?: () => ThemeOption[];
  /** Wear a theme while the person considers it, or go back to what was worn (null). */
  previewTheme?: (themeId: string | null) => void;
  /** The space's look: the theme it names, and setting it — `''` for none, each member's own. */
  spaceTheme?: { current: () => string | undefined; set: (themeId: string) => Promise<void> };
  /** Listening to the person. Absent: no mic is offered. */
  listen?: AssistantListen;
  /**
   * Whether the person administers the space on screen. Asked beside the policy for kinds of record
   * and flows, which not every backend's policy judges yet, and for the rules themselves.
   */
  administers?: () => boolean;
  /** The space's flows — `flow_*`. Absent: not offered. */
  flows?: AssistantFlows;
  /** The space's rules — `policy_*`. Absent: not offered. */
  policy?: AssistantPolicy;
  /**
   * Sharing the space as an app — `share_space`. Read once per reply, since whether there is a
   * marketplace to share in can change. Absent, or answering nothing: not offered.
   */
  share?: () => ShareToolsetOptions | undefined;
  /** The space's layout in the editor, for the panel's switch. */
  layoutEditing?: LayoutEditing;
  /** The person's library and the marketplace — `find_building_blocks`, `use_part`, `keep_*`. Absent: not offered. */
  library?: Library;
  /** Keep each reply in full, for a developer to read (`assistantTrace.ts`). Absent: nothing is kept. */
  trace?: {
    keep: AssistantTrace;
    /** Which model answers, as settings name it. */
    modelName: () => Promise<string | undefined>;
    /** What is on screen: the template, whose it is, and the app around it, in a line. */
    showing?: () => string;
    /** Whether the copy buttons show. */
    shown: () => boolean;
    copyText: (text: string) => Promise<boolean>;
  };
}

/** The space's flows, as the assistant's host reaches them. */
export interface AssistantFlows {
  list(): FlowSummary[];
  read(name: string): WorkflowDefinition | null;
  save(definition: WorkflowDefinition, isNew: boolean): Promise<unknown>;
  /** What entering each state takes, in words. */
  needs(definition: WorkflowDefinition): { state: string; needs: string[] }[];
  remove(name: string): Promise<void>;
}

/** The space's rules, as the assistant's host reaches them. */
export interface AssistantPolicy {
  current(): { policy: Policy; sentences: string[]; roles: { slug: string; name: string }[] };
  set(policy: Policy): Promise<void>;
}

type Row = Record<string, unknown> & { id: string };
type EntityModel = {
  findOne(dataset: unknown, query: Record<string, unknown>): Promise<Row | null>;
  update(dataset: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
  create(dataset: unknown, data: Record<string, unknown>): Promise<Row>;
};
const entity = (name: string) => getEntity(name) as unknown as EntityModel;

/** How the loop's ending reads on the stored run. */
const STATUS_OF: Record<AgentConversationResult['outcome'], AgentReplyStatus> = {
  done: 'done',
  truncated: 'done',
  exhausted: 'done',
  cancelled: 'cancelled',
  error: 'failed',
};

/** A reply running in this client: what has been said and done so far, ahead of the stored run. */
interface Running {
  conversation: string;
  message: string;
  text: string;
  steps: AgentStep[];
  controller: AbortController;
}

/** Where this device keeps which conversation each place last showed, and what it has not read. */
const LAST_CHAT_KEY = 'we.assistant.lastChat';
const UNREAD_KEY = 'we.assistant.unread';

/** What a reply that reached for the screen is told once the person has gone to another space. */
const AWAY =
  'They have gone to another space, so the one this reply is about is no longer on their screen and nothing was done. Say what you would have done, so they can ask again there.';

/** Nothing a space's rules allow, for a reply outside any space. */
const NO_SPACE: AssistantPermissions = { template: false, theme: false, models: false, flows: false, policy: false };

function readJson<T>(storage: PlatformStorage | undefined, key: string, fallback: T): T {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * The host's object with every function refusing once `away` holds: what a reply was given for the
 * space on screen, kept from doing anything to whichever space is on screen after the person moves on.
 */
function whileHere<T extends object>(host: T, away: () => boolean): T {
  return Object.fromEntries(
    Object.entries(host).map(([name, value]) => [
      name,
      typeof value === 'function'
        ? (...args: unknown[]) => {
            if (away()) throw new Error(AWAY);
            return (value as (...a: unknown[]) => unknown).apply(host, args);
          }
        : value,
    ]),
  ) as T;
}

/**
 * Whether the assistant is offered: the app in use says first (`meta.offersAssistant`), then the
 * deployment (`host.ui.assistant`), and silence from both offers it.
 */
export function assistantOffered(
  app: { offersAssistant?: boolean } | undefined,
  deployment: boolean | undefined,
): boolean {
  return app?.offersAssistant ?? deployment !== false;
}

export function createAssistantStore(deps: AssistantStoreDeps): AssistantStore {
  const { reactivity, space, timers } = deps;
  const { signal, untrack, effect } = reactivity;
  const here = () => space.dataset()?.id ?? '';
  const keep = (key: string, value: unknown) => {
    try {
      deps.storage?.setItem(key, JSON.stringify(value));
    } catch {
      // A full or refused storage loses only what was read where: the dots, the conversation shown.
    }
  };

  /*
    Open for the whole app, as the person chose. A new space opens on it besides — "What's this space
    for?" is the first thing there is — unless it was closed there. Derived rather than set by an
    effect, so a close is respected the moment it is made and a space switch needs no step.
  */
  const [chosenOpen, setChosenOpen] = signal(false);
  const [closedOn, setClosedOn] = signal<Record<string, true>>({});
  const offered = () => deps.offered?.() !== false;
  const open = () => offered() && (chosenOpen() || (!!space.dataset() && space.isNew() && !closedOn()[here()]));
  const setOpen = (value: boolean) => {
    setChosenOpen(value);
    const at = untrack(here);
    if (!at) return;
    const closed = { ...untrack(closedOn) };
    if (value) delete closed[at];
    else closed[at] = true;
    setClosedOn(closed);
  };
  const centred = () => open() && space.isNew() && !deps.overlayUp?.();

  // ── Places ─────────────────────────────────────────────────────────────────

  /** The person turned to their own conversations. Over a new space, the space's comes first. */
  const [personal, setPersonal] = signal(false);
  const place = () => (!here() || (personal() && !centred()) ? PERSONAL : here());
  const datasetOfPlace = (at: string): DatasetProxy | null =>
    at === PERSONAL ? space.library() : space.dataset()?.id === at ? space.dataset()!.handle : null;
  /*
    Said with the space's name where it has one: "What's Larch House for?", "What would you like to do
    in Larch House?". "Do" rather than "change", because asking and finding are half of what it is for.
  */
  const openingQuestion = () => {
    if (place() === PERSONAL) return PERSONAL_QUESTION;
    const name = space.name();
    if (space.isNew()) return name ? `What's ${name} for?` : FIRST_QUESTION;
    return name ? `What would you like to do in ${name}?` : LATER_QUESTION;
  };

  /** Which place each conversation this client has seen is of. */
  const placeOf = new Map<string, string>();
  /** Each place's conversations as last read, newest first: a place shown again is shown at once. */
  const [listed, setListed] = signal<Record<string, ConversationSummary[]>>({});
  const [listVersion, setListVersion] = signal(0);
  const relist = () => setListVersion(untrack(listVersion) + 1);
  const setListedFor = (at: string, chats: ConversationSummary[]) => {
    for (const chat of chats) placeOf.set(chat.id, at);
    setListed({ ...untrack(listed), [at]: chats });
  };
  /*
    Made here and not yet in a listing: a listing that began before a conversation was made answers
    without it, and would otherwise take it off the screen it was made for.
  */
  const made = new Map<string, ConversationSummary>();
  const fromListing = (at: string, chats: ConversationSummary[]) => {
    const ids = new Set(chats.map((chat) => chat.id));
    const missing = [...made.values()].filter((chat) => placeOf.get(chat.id) === at && !ids.has(chat.id));
    for (const id of ids) made.delete(id);
    setListedFor(at, [...missing, ...chats]);
  };
  effect(() => {
    const at = place();
    const dataset = datasetOfPlace(at);
    listVersion();
    if (!dataset) return;
    void listConversations(dataset)
      .then((chats) => fromListing(at, chats))
      .catch((err: unknown) => console.warn('AssistantStore: listing the conversations failed', err));
  });

  /** The conversation each place last showed; `''` is a new one, chosen. This device's. */
  const [lastChat, setLastChat] = signal<Record<string, string>>(readJson(deps.storage, LAST_CHAT_KEY, {}));
  const remember = (at: string, id: string) => {
    const next = { ...untrack(lastChat), [at]: id };
    setLastChat(next);
    keep(LAST_CHAT_KEY, next);
  };

  /** A reply running in each conversation, by its place. */
  const [busy, setBusy] = signal<Record<string, string>>({});
  const setBusyFor = (chat: string, at: string | null) => {
    const next = { ...untrack(busy) };
    if (at) next[chat] = at;
    else delete next[chat];
    setBusy(next);
  };

  /** The conversation on screen: the one the place last showed, else its newest, else a new one. */
  const chatInViewId = (): string | null => {
    const at = place();
    const last = lastChat()[at];
    if (last === '') return null;
    const chats = listed()[at] ?? [];
    if (last && (chats.some((c) => c.id === last) || busy()[last])) return last;
    return chats[0]?.id ?? null;
  };
  const chatInView = (): AgentConversationRef | null => {
    const id = chatInViewId();
    const dataset = datasetOfPlace(place());
    return id && dataset ? { dataset, id } : null;
  };

  // ── What has not been seen ─────────────────────────────────────────────────

  /** Conversations a reply ended in while they were not on screen, with their place. This device's. */
  const [unread, setUnread] = signal<Record<string, string>>(readJson(deps.storage, UNREAD_KEY, {}));
  const setUnreadFor = (chat: string, at: string | null) => {
    const next = { ...untrack(unread) };
    if (at) next[chat] = at;
    else delete next[chat];
    setUnread(next);
    keep(UNREAD_KEY, next);
  };
  const viewing = (chat: string) => open() && chatInViewId() === chat;
  // Seeing a conversation is reading it.
  effect(() => {
    const id = chatInViewId();
    if (open() && id && unread()[id]) untrack(() => setUnreadFor(id, null));
  });

  /** What a reply waits on the person for, by conversation: a yes or no, or a pick. */
  const [asks, setAsks] = signal<
    Record<string, { place: string; confirm?: AssistantConfirm; choice?: AssistantChoice }>
  >({});
  const setAsk = (
    chat: string,
    at: string,
    ask: { confirm?: AssistantConfirm | null; choice?: AssistantChoice | null },
  ) => {
    const next = { ...untrack(asks) };
    const merged = { ...next[chat], place: at };
    if (ask.confirm !== undefined) merged.confirm = ask.confirm ?? undefined;
    if (ask.choice !== undefined) merged.choice = ask.choice ?? undefined;
    if (merged.confirm || merged.choice) next[chat] = merged;
    else delete next[chat];
    setAsks(next);
  };
  const answers = new Map<string, (yes: boolean) => void>();
  const picks = new Map<string, (index: number | null) => void>();

  const chatNotice = (chat: string): AssistantNotice | undefined =>
    viewing(chat) ? undefined : asks()[chat] ? 'waiting' : unread()[chat] ? 'unread' : undefined;
  const notices = () => {
    const by: Record<string, AssistantNotice> = {};
    for (const [chat, at] of Object.entries(unread())) if (!viewing(chat)) by[at] ??= 'unread';
    for (const [chat, ask] of Object.entries(asks())) if (!viewing(chat)) by[ask.place] = 'waiting';
    return by;
  };
  const notice = (): AssistantNotice | null => {
    const all = Object.values(notices());
    return all.includes('waiting') ? 'waiting' : all.length ? 'unread' : null;
  };

  const places = (): AssistantPlace[] => {
    const at = here();
    const shown = place();
    const by = notices();
    const running = new Set(Object.values(busy()));
    const rows = deps.spaces?.() ?? [];
    const row = (id: string) => rows.find((r) => r.id === id);
    const of = (id: string, name: string, avatar?: string): AssistantPlace => ({
      id,
      name,
      ...(avatar ? { avatar } : {}),
      here: shown === id,
      ...(by[id] ? { notice: by[id] } : {}),
      busy: running.has(id),
    });
    const list = [of(PERSONAL, 'Personal')];
    if (at) list.push(of(at, space.name() || row(at)?.name || 'This space', row(at)?.avatar));
    for (const id of new Set([...Object.keys(by), ...running])) {
      const other = id !== PERSONAL && id !== at ? row(id) : undefined;
      if (other) list.push(of(id, other.name, other.avatar));
    }
    return list;
  };

  function choosePlace(id: string): void {
    if (id === PERSONAL) {
      setPersonal(true);
      return;
    }
    setPersonal(false);
    if (id === untrack(here)) return;
    // The conversation with news in it, if there is one: what the person is going there for.
    const waiting = Object.entries(untrack(asks)).find(([, ask]) => ask.place === id)?.[0];
    const fresh = Object.entries(untrack(unread)).find(([, at]) => at === id)?.[0];
    if (waiting ?? fresh) remember(id, (waiting ?? fresh)!);
    deps.goToSpace?.(id);
  }

  const chats = (): AssistantChat[] => {
    const at = place();
    const dataset = datasetOfPlace(at);
    if (!dataset) return [];
    return (listed()[at] ?? []).map((chat) => ({
      ref: { dataset, id: chat.id },
      label: chat.label,
      createdAt: chat.createdAt,
      ...(chatNotice(chat.id) ? { notice: chatNotice(chat.id) } : {}),
      busy: !!busy()[chat.id],
    }));
  };

  // ── Replies ────────────────────────────────────────────────────────────────

  const actions = new Map<string, AgentAction[]>();
  const [pointing, setPointing] = signal<Pointing | null>(null);
  let pointed: ((found: boolean) => void) | undefined;

  /** What each reply changed, by its message id, for the session: newest last. */
  const journal = new Map<
    string,
    { changes: ReplyChange[]; models: string[]; space: string | undefined; conversation: string }
  >();
  const [undoStates, setUndoStates] = signal<Record<string, UndoState>>({});
  const markUndo = (message: string, state: UndoState) => setUndoStates({ ...untrack(undoStates), [message]: state });

  const running = new Map<string, Running>();
  const followers = new Map<string, Set<() => void>>();
  const notify = (conversation: string) => followers.get(conversation)?.forEach((f) => f());

  /** Where the conversation is kept: its own dataset, or the place on screen's. */
  const datasetOf = (ref: AgentConversationRef): DatasetProxy => {
    if (ref.dataset) return ref.dataset;
    const dataset = untrack(() => datasetOfPlace(place()));
    if (!dataset) throw new Error('There is nowhere to keep a conversation yet.');
    return dataset;
  };

  /** Messages as stored, with this client's running reply laid over its stored row. */
  async function read(ref: AgentConversationRef): Promise<AgentConversationMessage[]> {
    const messages = await conversationMessages(datasetOf(ref), ref.id);
    const live = running.get(ref.id);
    if (!live) return messages;
    return messages.map((m) =>
      m.id === live.message ? { ...m, text: live.text, steps: [...live.steps], status: 'running' } : m,
    );
  }

  async function permissions(datasetId: string, dataset: DatasetProxy): Promise<AssistantPermissions> {
    const templateId = untrack(space.templateRecordId);
    const themeId = untrack(space.themeRecordId);
    const [template, theme] = await Promise.all([
      templateId ? entity('Template').findOne(dataset, { where: { id: templateId } }) : null,
      themeId ? entity('Theme').findOne(dataset, { where: { id: themeId } }) : null,
    ]);
    const [mayTemplate, mayTheme, mayModels, mayRules] = await Promise.all([
      template ? deps.may(datasetId, 'Template.edit', template) : Promise.resolve(false),
      theme ? deps.may(datasetId, 'Theme.edit', theme) : deps.may(datasetId, 'Theme.create'),
      deps.may(datasetId, 'Shape.create'),
      deps.may(datasetId, 'Policy.edit'),
    ]);
    /*
      Kinds of record and flows are asked of whether the person administers the space too: on some
      backends they are written where the policy does not judge them, and administering is what the
      app's own pages ask.
    */
    const administers = untrack(() => deps.administers?.() ?? false);
    return {
      template: mayTemplate,
      theme: mayTheme,
      models: mayModels && administers,
      flows: administers && !!deps.flows,
      policy: mayRules && administers && !!deps.policy,
    };
  }

  /** Template and Theme records for the record toolsets: the space's, and the person's library. */
  const recordHost = (dataset: DatasetProxy): RecordHost => ({
    async read(name, id) {
      const row = await entity(name).findOne(dataset, { where: { id } });
      return row ? { id, className: name, properties: row } : undefined;
    },
    async write(name, id, properties) {
      const write = async () => void (await entity(name).update(dataset, id, properties));
      await (name === 'Template' && space.writeTemplate ? space.writeTemplate(id, write) : write());
    },
    async create(name, place, properties) {
      const target = place === 'library' ? untrack(space.library) : dataset;
      if (!target) throw new Error('There is nowhere to put it.');
      return (await entity(name).create(target, properties)).id;
    },
  });

  /** Light it up, and answer once the spotlight says whether it is on screen. */
  function point(what: Pointed, label: string): Promise<string> {
    pointed?.(false);
    return new Promise((resolve) => {
      const timer = timers.setTimeout(() => settle(true), POINT_WAIT_MS);
      const settle = (found: boolean) => {
        timers.clearTimeout(timer);
        pointed = undefined;
        resolve(
          found
            ? 'It is lit up on their screen.'
            : 'Error: That is not on their screen right now, so nothing was lit up. Say where it is instead, or open it with ui_invoke.',
        );
      };
      pointed = settle;
      setPointing({ what, label });
    });
  }

  let pageReader: ((phone: boolean) => PageReading | null | Promise<PageReading | null>) | undefined;

  /** The page in words, once what was just changed has had time to draw and read its records. */
  async function look(path?: string, phone = false): Promise<PageLook> {
    const page = deps.page;
    if (path && page && path !== untrack(page.path)) page.go(path);
    await new Promise<void>((resolve) => {
      timers.setTimeout(() => resolve(), LOOK_SETTLE_MS);
    });
    const reading = await pageReader?.(phone);
    if (!reading) throw new Error('No page of the space is on their screen to look at.');
    return { path: page ? untrack(page.path) : '/', ...reading };
  }

  /** Options in front of the person, in the conversation that offers them. */
  function offerChoices(chat: string, at: string, question: string, choices: Choice[]): Promise<number | null> {
    picks.get(chat)?.(null);
    return new Promise((resolve) => {
      picks.set(chat, (index) => {
        picks.delete(chat);
        deps.previewTheme?.(null);
        setAsk(chat, at, { choice: null });
        resolve(index);
      });
      setAsk(chat, at, { choice: { question, choices } });
      if (untrack(chatInViewId) === chat) setOpen(true);
    });
  }

  /** A yes or no from the person, in the conversation that asks. */
  function confirm(chat: string, at: string, question: string): Promise<boolean> {
    answers.get(chat)?.(false);
    return new Promise((resolve) => {
      answers.set(chat, (yes) => {
        answers.delete(chat);
        setAsk(chat, at, { confirm: null });
        resolve(yes);
      });
      setAsk(chat, at, { confirm: { question } });
      if (untrack(chatInViewId) === chat) setOpen(true);
    });
  }

  async function undoReply(message: string): Promise<string> {
    const kept = journal.get(message);
    const ds = untrack(space.dataset);
    const me = untrack(deps.me);
    if (!kept || untrack(undoStates)[message] !== 'available') return 'That reply has nothing to undo.';
    if (!ds || !me) return 'Error: There is no space open to undo it in.';
    if (kept.space && kept.space !== ds.id) return 'That reply changed another space: go there to undo it.';
    // Undo writes the template back as the reply wrote it: through the same door, so it shows.
    const template = kept.changes.find(
      (change): change is RecordChange => 'entity' in change && change.entity === 'Template',
    );
    const undo = () =>
      undoChanges(kept.changes, {
        space: ds.handle,
        library: untrack(space.library),
        invoker: me,
        operations: deps.operations,
        ...(deps.spaceTheme ? { setSpaceTheme: (id) => deps.spaceTheme!.set(id ?? '') } : {}),
        ...(deps.policy ? { setPolicy: (policy) => deps.policy!.set(policy) } : {}),
        ...(deps.flows
          ? {
              flows: {
                save: (definition) => deps.flows!.save(definition, false),
                remove: (name) => deps.flows!.remove(name),
              },
            }
          : {}),
      });
    const result = template && space.writeTemplate ? await space.writeTemplate(template.id, undo) : await undo();
    if (kept.models.length)
      result.kept.push(
        `The new kind${kept.models.length === 1 ? '' : 's'} of record (${kept.models.join(', ')}) stay${kept.models.length === 1 ? 's' : ''}: a kind of record cannot be taken out of a space.`,
      );
    markUndo(message, 'undone');
    return describeUndo(result);
  }

  /** The latest reply in the conversation before `current` that changed something and has not been undone. */
  function undoLast(conversation: string, current: string): Promise<string> {
    const states = untrack(undoStates);
    const last = [...journal.entries()]
      .reverse()
      .find(([id, kept]) => id !== current && kept.conversation === conversation && states[id] === 'available')?.[0];
    return last ? undoReply(last) : Promise.resolve('No earlier reply changed anything that can be undone.');
  }

  async function reply(ref: AgentConversationRef, request: string, spoken = false): Promise<void> {
    const home = datasetOf(ref);
    const at = placeOf.get(ref.id) ?? untrack(place);
    // What it acts on: the space on screen, which a space's conversation must be in.
    const ds = untrack(space.dataset);
    const converse = untrack(deps.converse);
    const me = untrack(deps.me);
    if (!converse || !me) throw new Error('The assistant needs a model and somebody signed in.');
    if (at !== PERSONAL && at !== ds?.id)
      throw new Error('This conversation is another space’s: go there to carry it on.');
    const personalChat = at === PERSONAL;
    /*
      Asking is choosing it open. Opened by a new space rather than by the person, it was open only
      while the space was new, so the first change it made closed it instead of moving it aside.
    */
    if (untrack(open)) setChosenOpen(true);
    /*
      The person may go elsewhere while the reply runs. It keeps to the space it was asked in: what it
      reads of the space is that space's, and what only the screen can do refuses once it has gone.
    */
    const away = () => !!ds && untrack(here) !== ds.id;
    let models = untrack(space.models);
    const modelsNow = () => (away() ? models : (models = untrack(space.models)));

    const earlier = (await conversationMessages(home, ref.id)).filter((m) => m.text).slice(-HISTORY);
    if (!earlier.some((m) => m.role === 'user')) {
      // Named by its first request, on its tab at once rather than at the next listing.
      const label = labelOf(request);
      const chats = untrack(listed)[at];
      if (chats)
        setListedFor(
          at,
          chats.map((chat) => (chat.id === ref.id && !chat.label ? { ...chat, label } : chat)),
        );
      const kept = made.get(ref.id);
      if (kept && !kept.label) made.set(ref.id, { ...kept, label });
      void labelConversation(home, ref.id, request).catch((err: unknown) =>
        console.warn('AssistantStore: naming the conversation failed', err),
      );
    }
    await appendRequest(home, ref.id, request, spoken);
    const started = await startReply(home, ref.id, '');
    const live: Running = {
      conversation: ref.id,
      message: started.message,
      text: '',
      steps: [],
      controller: new AbortController(),
    };
    running.set(ref.id, live);
    setBusyFor(ref.id, at);
    notify(ref.id);

    const turns: ConversationTurn[] = [
      ...earlier.map((m): ConversationTurn => ({ role: m.role, text: m.text })),
      // Marked as the prompt says spoken lines are, so a mis-heard word is read for what was meant.
      { role: 'user', text: spoken ? `(spoken) ${request}` : request },
    ];
    const may = ds ? await permissions(ds.id, ds.handle) : NO_SPACE;
    const where = (): TracedSpace => ({
      id: ds?.id ?? '',
      name: ds ? untrack(space.name) : '',
      isNew: !!ds && untrack(space.isNew),
      templateRecordId: ds ? untrack(space.templateRecordId) : undefined,
      ...(deps.trace?.showing ? { showing: untrack(deps.trace.showing) } : {}),
    });
    const recorder: ReplyRecorder | undefined = deps.trace?.keep.start({
      message: started.message,
      conversation: ref.id,
      request,
      spoken,
      before: where(),
      may,
      turns,
    });
    if (recorder && deps.trace)
      void deps.trace
        .modelName()
        .then((name) => name && recorder.model(name))
        .catch(() => undefined);
    // The space's look as it was, kept when a reply gives the space one of its own.
    const looks: ReplyChange[] = [];
    const createTheme: ThemeCreateOptions['createTheme'] | undefined =
      ds && deps.createTheme
        ? async (input) => {
            if (away()) throw new Error(AWAY);
            const prior = untrack(() => deps.spaceTheme?.current());
            const id = await deps.createTheme!(input);
            if (id && deps.spaceTheme) looks.push({ spaceTheme: prior });
            return id;
          }
        : undefined;
    // The rules and flows as they were, kept when a reply changes them, for its Undo.
    const flows = ds ? deps.flows : undefined;
    const policy = ds ? deps.policy : undefined;
    const share = ds ? untrack(() => deps.share?.()) : undefined;
    const flowHost = flows && {
      list: () => Promise.resolve(untrack(() => flows.list())),
      read: (name: string) => Promise.resolve(untrack(() => flows.read(name))),
      needs: (definition: WorkflowDefinition) => untrack(() => flows.needs(definition)),
      save: async (definition: WorkflowDefinition, isNew: boolean) => {
        const before = isNew ? null : untrack(() => flows.read(definition.name));
        await flows.save(definition, isNew);
        // A changed flow whose old definition was never read is not one Undo could put back: it
        // would take the flow away instead.
        if (isNew || before) looks.push({ flow: definition.name, before });
      },
    };
    const policyHost = policy && {
      read: () => Promise.resolve(untrack(() => policy.current())),
      update: async (next: Policy) => {
        const before = untrack(() => policy.current().policy);
        await policy.set(next);
        looks.push({ policy: before });
      },
    };
    const templateRecordId = ds ? untrack(space.templateRecordId) : undefined;
    // The library open over the space as the question was asked: the reply is told where in it they are.
    const libraryNow = untrack(() => deps.libraryAt?.() ?? null);
    /*
      Steps are written as each one settles, not as each starts: a step's start is worth drawing on
      this screen and not worth a write that every other member replicates.
    */
    let saving = Promise.resolve();
    const save = (state: Parameters<typeof updateReply>[2]) => {
      saving = saving
        .then(() => updateReply(home, started, state))
        .catch((err: unknown) => {
          console.warn('AssistantStore: could not save the reply’s progress', err);
        });
    };
    // The actions as they are now (`actions` is read as it is copied), each refused once the space has gone.
    const screen = deps.ui;
    const ui = screen && {
      ...screen,
      invoke: (action: string, arg: string | undefined) => {
        if (away()) throw new Error(AWAY);
        return screen.invoke(action, arg);
      },
    };

    let result: AgentConversationResult;
    try {
      result = await runAssistant({
        converse: recorder ? recorder.converse(converse) : converse,
        ...(ds
          ? {
              space: {
                name: untrack(space.name),
                templateRecordId,
                themeRecordId: untrack(space.themeRecordId),
                isNew: untrack(space.isNew),
                may,
              },
              data: {
                dataset: ds.handle,
                // Asked at each call: a kind `define_model` adds is one the next call can use.
                models: modelsNow,
                ...whileHere({ defineModel: deps.defineModel, extendModel: deps.extendModel }, away),
                ...(deps.people ? { people: () => untrack(deps.people!) } : {}),
                ...(space.featureModels ? { featureModels: () => untrack(space.featureModels!) } : {}),
                // The run that marks what the reply makes is kept with the conversation: only in the space.
                ...(personalChat ? {} : { run: started.run }),
                invoker: me,
                invoke: (name, args, options) => deps.operations.invoke(name, args, options),
              },
              records: recordHost(ds.handle),
              ...(space.names ? { names: () => untrack(space.names!) } : {}),
            }
          : {}),
        where: {
          personal: personalChat,
          ...(libraryNow ? { library: libraryWords(libraryNow) } : {}),
        },
        turns,
        ...(createTheme ? { themes: { createTheme } } : {}),
        ...(flowHost ? { flows: whileHere(flowHost, away) } : {}),
        ...(policyHost ? { policy: whileHere(policyHost, away) } : {}),
        ...(share ? { share: whileHere(share, away) } : {}),
        ...(ui ? { ui } : {}),
        ...(ds && deps.library ? { library: whileHere(deps.library, away) } : {}),
        ...(pageReader
          ? {
              look: {
                look: (path?: string, phone?: boolean) =>
                  away() ? Promise.reject(new Error(AWAY)) : look(path, phone),
              },
            }
          : {}),
        point: {
          targets: untrack(() => deps.pointTargets?.() ?? []),
          ...(ds && templateRecordId
            ? { template: { recordId: templateRecordId, records: recordHost(ds.handle) } }
            : {}),
          point: (what, label) => (away() ? Promise.resolve(`Error: ${AWAY}`) : point(what, label)),
        },
        choices: {
          choose: (question, choices) => offerChoices(ref.id, at, question, choices),
          themes: ds ? untrack(() => deps.themes?.() ?? []) : [],
          ...(createTheme ? { applyTheme: (theme) => createTheme({ name: theme.name, from: theme.id }) } : {}),
        },
        undo: { undoLast: () => undoLast(ref.id, started.message) },
        author: me,
        may,
        confirm: (question) => confirm(ref.id, at, question),
        signal: live.controller.signal,
        onStep: (index, step) => {
          recorder?.step(index, step);
          // Where among its words the step was taken: kept from when it began, as it is updated.
          live.steps[index] = { ...step, at: live.steps[index]?.at ?? live.text.length };
          notify(ref.id);
          if (step.outcome !== 'running') save({ steps: [...live.steps] });
        },
        onText: (text) => {
          live.text = text;
          notify(ref.id);
        },
      });
    } catch (err) {
      result = {
        outcome: 'error',
        error: err instanceof Error ? err.message : String(err),
        text: live.text,
        actions: [],
        wrote: [],
        modelCalls: 0,
        toolCalls: [],
      };
    }
    answers.get(ref.id)?.(false);
    picks.get(ref.id)?.(null);
    recorder?.finish(result, where());
    if (result.actions.length) actions.set(started.message, result.actions);
    const changes: ReplyChange[] = [...looks, ...result.wrote];
    const defined = result.toolCalls
      .filter((call) => call.ok && call.name === 'define_model' && typeof call.args.name === 'string')
      .map((call) => call.args.name as string);
    if (changes.length || defined.length) {
      journal.set(started.message, { changes, models: defined, space: ds?.id, conversation: ref.id });
      markUndo(started.message, 'available');
    }
    save({
      text: result.text,
      steps: [...live.steps],
      outcome: STATUS_OF[result.outcome],
      error: result.error ?? '',
      recordCount: result.wrote.filter((w) => w.change === 'created').length,
    });
    await saving;
    running.delete(ref.id);
    setBusyFor(ref.id, null);
    // Ended while somebody was looking elsewhere: news, for its tab and its place.
    if (!untrack(() => viewing(ref.id))) setUnreadFor(ref.id, at);
    notify(ref.id);
  }

  function sendNow(ref: AgentConversationRef, text: string, spoken: boolean): void {
    if (running.has(ref.id)) throw new Error('The assistant is still answering.');
    // The reply runs on its own; `follow` reports it.
    void reply(ref, text, spoken).catch((err: unknown) => {
      console.error('AssistantStore: the reply failed', err);
      running.delete(ref.id);
      setBusyFor(ref.id, null);
      notify(ref.id);
    });
  }

  /** The conversation on screen, made when there is none yet. */
  async function chatToSend(): Promise<AgentConversationRef> {
    return untrack(chatInView) ?? conversations.create({ title: untrack(openingQuestion) });
  }

  // ── Listening ──────────────────────────────────────────────────────────────

  const [listening, setListening] = signal<ListenState>('off');
  const [listenLevel, setListenLevel] = signal(0);
  const [heard, setHeard] = signal('');
  const [listenError, setListenError] = signal<string | null>(null);
  let listener: { stop(): Promise<void> } | null = null;
  let quiet: unknown;

  /** Send what was heard, once nothing is being answered; otherwise try again after another spell. */
  async function sendHeard(): Promise<void> {
    timers.clearTimeout(quiet);
    const text = untrack(heard).trim();
    if (!text) return;
    const ref = await chatToSend();
    if (running.has(ref.id)) {
      quiet = timers.setTimeout(() => void sendHeard(), QUIET_MS);
      return;
    }
    setHeard('');
    sendNow(ref, text, true);
  }

  async function startListening(): Promise<void> {
    if (!deps.listen || untrack(listening) !== 'off') return;
    setListening('starting');
    setListenError(null);
    setOpen(true);
    try {
      listener = await deps.listen({
        onText: (text) => {
          const said = text.trim();
          if (!said) return;
          setHeard([untrack(heard), said].filter(Boolean).join(' '));
          timers.clearTimeout(quiet);
          quiet = timers.setTimeout(() => void sendHeard(), QUIET_MS);
        },
        onLevel: (level) => setListenLevel(Math.min(1, level * 8)),
        onError: (error) => console.warn('AssistantStore: a sentence could not be heard', error),
      });
      setListening('on');
    } catch (error) {
      listener = null;
      setListening('off');
      setListenError(error instanceof Error ? error.message : String(error));
    }
  }

  async function stopListening(): Promise<void> {
    const was = listener;
    listener = null;
    setListening('off');
    setListenLevel(0);
    // What was half-said when the mic went off is still on its way: the stop waits for it.
    await was?.stop().catch((error: unknown) => console.warn('AssistantStore: stopping the mic failed', error));
    await sendHeard();
  }

  const conversations: AgentConversationsPort = {
    async create(input) {
      const at = untrack(place);
      const dataset = untrack(() => datasetOfPlace(at));
      if (!dataset) throw new Error('There is nowhere to keep a conversation yet.');
      const id = await createConversation(dataset, input.title || untrack(openingQuestion));
      const chat = { id, label: '', createdAt: deps.now?.() ?? 0 };
      placeOf.set(id, at);
      made.set(id, chat);
      setListedFor(at, [chat, ...(untrack(listed)[at] ?? [])]);
      remember(at, id);
      return { dataset, id };
    },
    list() {
      return Promise.resolve(
        untrack(chats).map((chat) => ({
          ref: chat.ref,
          title: chat.label,
          scope: untrack(place) === PERSONAL ? {} : { datasetId: untrack(place) },
          createdAt: chat.createdAt,
        })),
      );
    },
    async delete(ref) {
      await conversations.cancel(ref);
      const at = placeOf.get(ref.id) ?? untrack(place);
      await deleteConversation(datasetOf(ref), ref.id);
      made.delete(ref.id);
      setListedFor(
        at,
        (untrack(listed)[at] ?? []).filter((chat) => chat.id !== ref.id),
      );
      if (untrack(lastChat)[at] === ref.id) remember(at, '');
      setUnreadFor(ref.id, null);
      notify(ref.id);
      relist();
    },
    async send(ref, text) {
      sendNow(ref, text, false);
      await Promise.resolve();
    },
    cancel(ref) {
      const live = running.get(ref.id);
      if (!live) return Promise.resolve(false);
      answers.get(ref.id)?.(false);
      picks.get(ref.id)?.(null);
      live.controller.abort();
      return Promise.resolve(true);
    },
    follow(ref, onChange) {
      let stopped = false;
      let reading = 0;
      const push = () => {
        const mine = ++reading;
        void read(ref)
          .then((messages) => {
            if (!stopped && mine === reading) onChange(messages);
          })
          .catch((err: unknown) => console.warn('AssistantStore: reading the conversation failed', err));
      };
      let set = followers.get(ref.id);
      if (!set) followers.set(ref.id, (set = new Set()));
      set.add(push);
      push();
      return () => {
        stopped = true;
        set.delete(push);
      };
    },
  };

  const inView = () => chatInViewId() ?? '';
  const [draftOffered, setDraftOffered] = signal('');

  return {
    assistantOpen: open,
    assistantCentred: centred,
    openingQuestion,
    pagePath: () => deps.page?.path() ?? '',
    libraryAt: () => deps.libraryAt?.() ?? null,
    spaceKinds: () =>
      space
        .models()
        .map((model) => model.name.replace(/Block$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'))
        .filter(Boolean),
    assistantEdge: () => (open() && !centred() && !deps.hosting?.() ? 'right' : null),
    openAssistant: () => setOpen(true),
    openAssistantWith: (draft) => {
      // A new conversation: the words are a question of their own, not a reply in whatever was open.
      remember(untrack(place), '');
      setDraftOffered(String(draft ?? '').trim());
      setOpen(true);
    },
    draftOffered,
    takeDraft: () => {
      const draft = untrack(draftOffered);
      setDraftOffered('');
      return draft;
    },
    // Closing the panel puts the mic down too: nobody should be heard by something they cannot see.
    closeAssistant: () => {
      setOpen(false);
      if (untrack(listening) !== 'off') void stopListening();
    },
    toggleAssistant: () => {
      const opening = !untrack(open);
      setOpen(opening);
      if (!opening && untrack(listening) !== 'off') void stopListening();
    },
    assistantAvailable: () => !!deps.converse(),
    conversations,
    place,
    places,
    choosePlace,
    chats,
    chatInView,
    chooseChat: (id) => remember(untrack(place), id ?? ''),
    assistantNotices: notices,
    assistantNotice: notice,
    pendingConfirm: () => asks()[inView()]?.confirm ?? null,
    answerConfirm: (yes) => answers.get(untrack(inView))?.(yes),
    actionsOf: (messageId) => actions.get(messageId) ?? [],
    runAction: (action) => {
      if (action.kind === 'open') deps.openRecordRef(action.ref);
    },
    pointing,
    pointingFound: (found) => {
      pointed?.(found);
      if (!found) setPointing(null);
    },
    dismissPointing: () => {
      pointed?.(true);
      setPointing(null);
    },
    providePageReader: (read) => {
      pageReader = read;
      return () => {
        if (pageReader === read) pageReader = undefined;
      };
    },
    pendingChoice: () => asks()[inView()]?.choice ?? null,
    previewChoice: (index) => {
      const offer = untrack(() => asks()[inView()]?.choice);
      const theme = index === null ? undefined : offer?.choices[index]?.theme;
      deps.previewTheme?.(theme ?? null);
    },
    pickChoice: (index) => picks.get(untrack(inView))?.(index),
    undoState: (messageId) => undoStates()[messageId],
    undoReply,
    canListen: () => !!deps.listen,
    listening,
    listenLevel,
    heard,
    listenError,
    startListening,
    stopListening,
    ...(deps.trace ? { trace: traceCopy(deps.trace) } : {}),
    ...(deps.layoutEditing ? { layoutEditing: deps.layoutEditing } : {}),
  };
}

function traceCopy(trace: NonNullable<AssistantStoreDeps['trace']>): AssistantTraceCopy {
  const copy = (text: string | null) => (text ? trace.copyText(text) : Promise.resolve(false));
  return {
    shown: trace.shown,
    has: (message) => trace.keep.has(message),
    copyReply: (message) => copy(trace.keep.reply(message)),
    copyConversation: (conversation) => copy(trace.keep.conversation(conversation)),
  };
}
