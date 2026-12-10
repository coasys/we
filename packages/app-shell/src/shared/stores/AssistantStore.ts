/**
 * AssistantStore — the space's assistant: whether its panel is open, and its conversation.
 *
 * The assistant is one agent per space that builds the space while somebody talks to it (see
 * `runAssistant` in `@we/agent-tools`). WE runs it: the client that sends a request runs the reply,
 * calling the node's selected model one turn at a time and carrying out what it asks for through the
 * app's own write paths, so the space's rules judge every write as they would the person's.
 *
 * ## The conversation is the space's
 *
 * Kept in the space as records (`assistantConversation.ts`), one conversation per space, so it is
 * there on every device and its members can read how the space came to be. It is offered as an
 * {@link AgentConversationsPort} — the shape the AI chat already reads — so a surface can draw it the
 * way it draws a conversation the node keeps.
 *
 * ## The panel is the app's
 *
 * Never template content: a template the assistant is editing could otherwise remove the thing
 * editing it. While a space is new and nothing has been built, the panel covers the whole of the
 * space (`assistantCentred`), the first thing anybody sees; with the template's first change it moves
 * into a panel at the right edge, the same screen beside what it built, and is reachable from the
 * rail from then on.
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

import {
  appendRequest,
  clearConversation,
  conversationMessages,
  ensureConversation,
  findConversation,
  startReply,
  updateReply,
} from '../assistant/assistantConversation';
import type { AssistantTrace, ReplyRecorder, TracedSpace } from '../assistant/assistantTrace';
import type { LayoutEditing } from '../assistant/screenActions';
import { describeUndo, type ReplyChange, undoChanges } from '../assistant/undo';
import type { Operations } from '../invokeOperation';
import type { Library } from '../library/library';
import type { PlatformTimers } from '../platform/port';

/**
 * The opening question on a new space. Asking what the space is for draws out its purpose — a book
 * club that argues about what to read — which is more to build from than asking what to make, which
 * draws out a screen. "This space" rather than its name: the name is already in the top corner, and
 * repeated in the question it reads as a label.
 */
const FIRST_QUESTION = "What's this space for?";
/** What the question is once something has been built. */
const LATER_QUESTION = 'What would you like to change?';

/** How many earlier messages a reply is given: enough to follow a build, not a whole history. */
const HISTORY = 24;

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
  /** The edge the panel docks at, or null while it is closed or centred — the key its dock reads. */
  assistantEdge: Accessor<DockEdge | null>;
  openAssistant: () => void;
  closeAssistant: () => void;
  toggleAssistant: () => void;
  /** Whether the node has a model the assistant can talk through. */
  assistantAvailable: Accessor<boolean>;
  /** The space's conversation, in the shape the AI chat reads. Wiring: the panel's, no template's. */
  conversations: AgentConversationsPort;
  /** A question the running reply is waiting on, or null. */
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
  /** The platform's timers: how long a spotlight waits to be found, and the pause after speech. */
  timers: Pick<PlatformTimers, 'setTimeout' | 'clearTimeout'>;
  space: AssistantSpaceContext;
  /** The person, by id: who the assistant acts as. */
  me: () => string | undefined;
  /** The node's model, by its `converse`. Absent where the backend has none that converses. */
  converse: () => AssistantRunOptions['converse'] | undefined;
  operations: Pick<Operations, 'invoke'>;
  /** Define a new kind of record in the space — the wizard's own save. */
  defineModel: (definition: ModelDefinition) => Promise<string>;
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

export function createAssistantStore(deps: AssistantStoreDeps): AssistantStore {
  const { reactivity, space, timers } = deps;
  const { signal, untrack } = reactivity;

  /*
    What the person chose for each space this session: opened or closed. Where they have chosen
    nothing, a new space opens on its assistant — "What's this space for?" is the first thing
    there is — and any other space starts with it closed. Derived rather than set
    by an effect, so a close is respected the moment it is made and a space switch needs no step.
  */
  const [chosen, setChosen] = signal<Record<string, boolean>>({});
  const here = () => space.dataset()?.id ?? '';
  const open = () => {
    const choice = chosen()[here()];
    return choice ?? (!!space.dataset() && space.isNew());
  };
  const choose = (value: boolean) => setChosen({ ...untrack(chosen), [untrack(here)]: value });
  const setOpen = choose;
  const [pendingConfirm, setPendingConfirm] = signal<AssistantConfirm | null>(null);
  let answer: ((yes: boolean) => void) | undefined;
  const actions = new Map<string, AgentAction[]>();

  const centred = () => open() && space.isNew();
  const openingQuestion = () => (space.isNew() ? FIRST_QUESTION : LATER_QUESTION);

  const [pointing, setPointing] = signal<Pointing | null>(null);
  let pointed: ((found: boolean) => void) | undefined;
  const [pendingChoice, setPendingChoice] = signal<AssistantChoice | null>(null);
  let picked: ((index: number | null) => void) | undefined;

  /** What each reply changed, by its message id, for the session: newest last. */
  const journal = new Map<string, { changes: ReplyChange[]; models: string[] }>();
  const [undoStates, setUndoStates] = signal<Record<string, UndoState>>({});
  const markUndo = (message: string, state: UndoState) => setUndoStates({ ...untrack(undoStates), [message]: state });

  const running = new Map<string, Running>();
  const followers = new Map<string, Set<() => void>>();
  const notify = (conversation: string) => followers.get(conversation)?.forEach((f) => f());

  const datasetOf = (ref: AgentConversationRef): DatasetProxy => {
    const ds = untrack(space.dataset);
    if (ref.dataset) return ref.dataset;
    if (!ds) throw new Error('There is no space open.');
    return ds.handle;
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

  function offerChoices(question: string, choices: Choice[]): Promise<number | null> {
    picked?.(null);
    return new Promise((resolve) => {
      picked = (index) => {
        picked = undefined;
        deps.previewTheme?.(null);
        setPendingChoice(null);
        resolve(index);
      };
      setPendingChoice({ question, choices });
      setOpen(true);
    });
  }

  async function undoReply(message: string): Promise<string> {
    const kept = journal.get(message);
    const ds = untrack(space.dataset);
    const me = untrack(deps.me);
    if (!kept || untrack(undoStates)[message] !== 'available') return 'That reply has nothing to undo.';
    if (!ds || !me) return 'Error: There is no space open to undo it in.';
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

  /** The latest reply before `current` that changed something and has not been undone. */
  function undoLast(current: string): Promise<string> {
    const states = untrack(undoStates);
    const last = [...journal.keys()].reverse().find((id) => id !== current && states[id] === 'available');
    return last ? undoReply(last) : Promise.resolve('No earlier reply changed anything that can be undone.');
  }

  function confirm(question: string): Promise<boolean> {
    answer?.(false);
    return new Promise((resolve) => {
      answer = (yes) => {
        answer = undefined;
        setPendingConfirm(null);
        resolve(yes);
      };
      setPendingConfirm({ question });
      setOpen(true);
    });
  }

  async function reply(ref: AgentConversationRef, request: string, spoken = false): Promise<void> {
    const ds = untrack(space.dataset);
    const converse = untrack(deps.converse);
    const me = untrack(deps.me);
    if (!ds || !converse || !me) throw new Error('The assistant needs a space, a model and somebody signed in.');
    /*
      Asking is choosing it open. Opened by a new space rather than by the person, it was open only
      while the space was new, so the first change it made closed it instead of moving it aside.
    */
    if (untrack(chosen)[ds.id] === undefined && untrack(open)) setChosen({ ...untrack(chosen), [ds.id]: true });
    const dataset = ds.handle;

    const earlier = (await conversationMessages(dataset, ref.id)).filter((m) => m.text).slice(-HISTORY);
    await appendRequest(dataset, ref.id, request, spoken);
    const started = await startReply(dataset, ref.id, '');
    const live: Running = {
      conversation: ref.id,
      message: started.message,
      text: '',
      steps: [],
      controller: new AbortController(),
    };
    running.set(ref.id, live);
    notify(ref.id);

    const turns: ConversationTurn[] = [
      ...earlier.map((m): ConversationTurn => ({ role: m.role, text: m.text })),
      // Marked as the prompt says spoken lines are, so a mis-heard word is read for what was meant.
      { role: 'user', text: spoken ? `(spoken) ${request}` : request },
    ];
    const may = await permissions(ds.id, dataset);
    const where = (): TracedSpace => ({
      id: ds.id,
      name: untrack(space.name),
      isNew: untrack(space.isNew),
      templateRecordId: untrack(space.templateRecordId),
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
    const createTheme: ThemeCreateOptions['createTheme'] | undefined = deps.createTheme
      ? async (input) => {
          const prior = untrack(() => deps.spaceTheme?.current());
          const id = await deps.createTheme!(input);
          if (id && deps.spaceTheme) looks.push({ spaceTheme: prior });
          return id;
        }
      : undefined;
    // The rules and flows as they were, kept when a reply changes them, for its Undo.
    const flows = deps.flows;
    const policy = deps.policy;
    const share = untrack(() => deps.share?.());
    const flowHost = flows && {
      list: () => Promise.resolve(untrack(() => flows.list())),
      read: (name: string) => Promise.resolve(untrack(() => flows.read(name))),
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
    const templateRecordId = untrack(space.templateRecordId);
    /*
      Steps are written as each one settles, not as each starts: a step's start is worth drawing on
      this screen and not worth a write that every other member replicates.
    */
    let saving = Promise.resolve();
    const save = (state: Parameters<typeof updateReply>[2]) => {
      saving = saving
        .then(() => updateReply(dataset, started, state))
        .catch((err: unknown) => {
          console.warn('AssistantStore: could not save the reply’s progress', err);
        });
    };

    let result: AgentConversationResult;
    try {
      result = await runAssistant({
        converse: recorder ? recorder.converse(converse) : converse,
        space: {
          name: untrack(space.name),
          templateRecordId,
          themeRecordId: untrack(space.themeRecordId),
          isNew: untrack(space.isNew),
          may,
        },
        turns,
        data: {
          dataset,
          // Asked at each call: a kind `define_model` adds is one the next call can use.
          models: () => untrack(space.models),
          defineModel: deps.defineModel,
          run: started.run,
          invoker: me,
          invoke: (name, args, options) => deps.operations.invoke(name, args, options),
        },
        records: recordHost(dataset),
        ...(createTheme ? { themes: { createTheme } } : {}),
        ...(flowHost ? { flows: flowHost } : {}),
        ...(policyHost ? { policy: policyHost } : {}),
        ...(share ? { share } : {}),
        ...(deps.ui ? { ui: deps.ui } : {}),
        ...(deps.library ? { library: deps.library } : {}),
        point: {
          targets: untrack(() => deps.pointTargets?.() ?? []),
          ...(templateRecordId ? { template: { recordId: templateRecordId, records: recordHost(dataset) } } : {}),
          point,
        },
        choices: {
          choose: offerChoices,
          themes: untrack(() => deps.themes?.() ?? []),
          ...(createTheme ? { applyTheme: (theme) => createTheme({ name: theme.name, from: theme.id }) } : {}),
        },
        undo: { undoLast: () => undoLast(started.message) },
        author: me,
        may,
        confirm,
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
    answer?.(false);
    picked?.(null);
    recorder?.finish(result, where());
    if (result.actions.length) actions.set(started.message, result.actions);
    const changes: ReplyChange[] = [...looks, ...result.wrote];
    const models = result.toolCalls
      .filter((call) => call.ok && call.name === 'define_model' && typeof call.args.name === 'string')
      .map((call) => call.args.name as string);
    if (changes.length || models.length) {
      journal.set(started.message, { changes, models });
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
    notify(ref.id);
  }

  function sendNow(ref: AgentConversationRef, text: string, spoken: boolean): void {
    if (running.has(ref.id)) throw new Error('The assistant is still answering.');
    // The reply runs on its own; `follow` reports it.
    void reply(ref, text, spoken).catch((err: unknown) => {
      console.error('AssistantStore: the reply failed', err);
      running.delete(ref.id);
      notify(ref.id);
    });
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
    const ds = untrack(space.dataset);
    if (!ds) return;
    const id = await ensureConversation(ds.handle, openingQuestion());
    if (running.has(id)) {
      quiet = timers.setTimeout(() => void sendHeard(), QUIET_MS);
      return;
    }
    setHeard('');
    sendNow({ dataset: ds.handle, id }, text, true);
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
      const ds = untrack(space.dataset);
      if (!ds) throw new Error('There is no space open.');
      const id = await ensureConversation(ds.handle, input.title || openingQuestion());
      return { dataset: ds.handle, id };
    },
    async list() {
      const ds = untrack(space.dataset);
      if (!ds) return [];
      const id = await findConversation(ds.handle);
      return id
        ? [{ ref: { dataset: ds.handle, id }, title: 'Assistant', scope: { datasetId: ds.id }, createdAt: 0 }]
        : [];
    },
    async delete(ref) {
      await conversations.cancel(ref);
      await clearConversation(datasetOf(ref), ref.id);
      actions.clear();
      journal.clear();
      setUndoStates({});
      notify(ref.id);
    },
    async send(ref, text) {
      sendNow(ref, text, false);
      await Promise.resolve();
    },
    cancel(ref) {
      const live = running.get(ref.id);
      if (!live) return Promise.resolve(false);
      answer?.(false);
      picked?.(null);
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

  return {
    assistantOpen: open,
    assistantCentred: centred,
    openingQuestion,
    assistantEdge: () => (open() && !centred() ? 'right' : null),
    openAssistant: () => choose(true),
    // Closing the panel puts the mic down too: nobody should be heard by something they cannot see.
    closeAssistant: () => {
      choose(false);
      if (untrack(listening) !== 'off') void stopListening();
    },
    toggleAssistant: () => {
      const opening = !untrack(open);
      choose(opening);
      if (!opening && untrack(listening) !== 'off') void stopListening();
    },
    assistantAvailable: () => !!deps.converse(),
    conversations,
    pendingConfirm,
    answerConfirm: (yes) => answer?.(yes),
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
    pendingChoice,
    previewChoice: (index) => {
      const theme = index === null ? undefined : untrack(pendingChoice)?.choices[index]?.theme;
      deps.previewTheme?.(theme ?? null);
    },
    pickChoice: (index) => picked?.(index),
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
