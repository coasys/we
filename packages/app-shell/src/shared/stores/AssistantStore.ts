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
 * editing it. While a space is new and nothing has been built, the panel stands in the middle of the
 * screen (`assistantCentred`), the first thing anybody sees; it moves to an edge as a dock as soon as
 * the space has a layout of its own to look at, and is reachable from the rail from then on.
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
 */
import {
  type AgentAction,
  type AgentConversationResult,
  type AssistantPermissions,
  type AssistantRunOptions,
  type Choice,
  type ModelDefinition,
  type Pointed,
  type PointTarget,
  type RecordHost,
  runAssistant,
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
import { describeUndo, type ReplyChange, undoChanges } from '../assistant/undo';
import type { Operations } from '../invokeOperation';
import type { PlatformTimers } from '../platform/port';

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

export interface AssistantStore {
  /** Whether the panel is open. */
  assistantOpen: Accessor<boolean>;
  /**
   * The panel stands in the middle of the screen rather than at an edge: the space is new, nothing
   * has been built, and the conversation is the whole of what there is to see.
   */
  assistantCentred: Accessor<boolean>;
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
}

/** What the assistant needs of the space on screen. */
export interface AssistantSpaceContext {
  /** The space's dataset, by its local id and handle. */
  dataset: () => { id: string; handle: DatasetProxy } | null;
  /** The person's own dataset, where a template made "for me" goes. */
  library: () => DatasetProxy | null;
  /** The space's name, as its members call it. */
  name: () => string;
  /** The space's models beside WE's. */
  models: () => EntityManifestEntry[];
  /** The record id of the space's own template, where it has one. */
  templateRecordId: () => string | undefined;
  /** The record id of the space's own theme, where it has one. */
  themeRecordId: () => string | undefined;
  /** The space has just been made and nothing in it has been built. */
  isNew: () => boolean;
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
  /** The host's parts the assistant may point at by name — `point_at`. Absent: only layout nodes. */
  pointTargets?: PointTarget[];
  /** The themes an option card may be — `offer_choices`. */
  themes?: () => ThemeOption[];
  /** Wear a theme while the person considers it, or go back to what was worn (null). */
  previewTheme?: (themeId: string | null) => void;
  /** The space's look: the theme it names, and setting it — `''` for none, each member's own. */
  spaceTheme?: { current: () => string | undefined; set: (themeId: string) => Promise<void> };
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
    nothing, a new space opens on its assistant — "What would you like to use this space for?" is
    the first thing there is — and any other space starts with it closed. Derived rather than set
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
    const [mayTemplate, mayTheme, mayModels] = await Promise.all([
      template ? deps.may(datasetId, 'Template.edit', template) : Promise.resolve(false),
      theme ? deps.may(datasetId, 'Theme.edit', theme) : deps.may(datasetId, 'Theme.create'),
      deps.may(datasetId, 'Shape.create'),
    ]);
    return { template: mayTemplate, theme: mayTheme, models: mayModels };
  }

  /** Template and Theme records for the record toolsets: the space's, and the person's library. */
  const recordHost = (dataset: DatasetProxy): RecordHost => ({
    async read(name, id) {
      const row = await entity(name).findOne(dataset, { where: { id } });
      return row ? { id, className: name, properties: row } : undefined;
    },
    async write(name, id, properties) {
      await entity(name).update(dataset, id, properties);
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
    const result = await undoChanges(kept.changes, {
      space: ds.handle,
      library: untrack(space.library),
      invoker: me,
      operations: deps.operations,
      ...(deps.spaceTheme ? { setSpaceTheme: (id) => deps.spaceTheme!.set(id ?? '') } : {}),
    });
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

  async function reply(ref: AgentConversationRef, request: string): Promise<void> {
    const ds = untrack(space.dataset);
    const converse = untrack(deps.converse);
    const me = untrack(deps.me);
    if (!ds || !converse || !me) throw new Error('The assistant needs a space, a model and somebody signed in.');
    const dataset = ds.handle;

    const earlier = (await conversationMessages(dataset, ref.id)).filter((m) => m.text).slice(-HISTORY);
    await appendRequest(dataset, ref.id, request);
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
      { role: 'user', text: request },
    ];
    const may = await permissions(ds.id, dataset);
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
        converse,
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
          models: untrack(space.models),
          defineModel: deps.defineModel,
          run: started.run,
          invoker: me,
          invoke: (name, args, options) => deps.operations.invoke(name, args, options),
        },
        records: recordHost(dataset),
        ...(createTheme ? { themes: { createTheme } } : {}),
        ...(deps.ui ? { ui: deps.ui } : {}),
        point: {
          targets: deps.pointTargets ?? [],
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
          live.steps[index] = step;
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

  const conversations: AgentConversationsPort = {
    async create(input) {
      const ds = untrack(space.dataset);
      if (!ds) throw new Error('There is no space open.');
      const id = await ensureConversation(ds.handle, input.title || 'Assistant');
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
      if (running.has(ref.id)) throw new Error('The assistant is still answering.');
      // The reply runs on its own; `follow` reports it.
      void reply(ref, text).catch((err: unknown) => {
        console.error('AssistantStore: the reply failed', err);
        running.delete(ref.id);
        notify(ref.id);
      });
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
    assistantEdge: () => (open() && !centred() ? 'right' : null),
    openAssistant: () => choose(true),
    closeAssistant: () => choose(false),
    toggleAssistant: () => choose(!untrack(open)),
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
  };
}
