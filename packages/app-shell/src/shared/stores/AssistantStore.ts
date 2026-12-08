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
 */
import {
  type AgentAction,
  type AgentConversationResult,
  type AssistantPermissions,
  type AssistantRunOptions,
  type ModelDefinition,
  type RecordHost,
  runAssistant,
  type ThemeCreateOptions,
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
import type { Operations } from '../invokeOperation';

/** How many earlier messages a reply is given: enough to follow a build, not a whole history. */
const HISTORY = 24;

export interface AssistantConfirm {
  question: string;
}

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
  const { reactivity, space } = deps;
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
          templateRecordId: untrack(space.templateRecordId),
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
        ...(deps.createTheme ? { themes: { createTheme: deps.createTheme } } : {}),
        ...(deps.ui ? { ui: deps.ui } : {}),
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
    if (result.actions.length) actions.set(started.message, result.actions);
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
  };
}
