/**
 * Workflows in memory — the contract as a plain state machine, the way a backend with one authority
 * would hold it.
 *
 * Each record going through a workflow has a state, the asks waiting on it, and the moves it has made.
 * An ask is recorded against the move it asks for; when enough people who count have asked, and the
 * state's evidence holds, the record moves and every ask out of the state it left is closed — a
 * question about a situation that no longer exists. Nothing is derived from votes after the fact, so a
 * move that happened stays happened, and two moves agreed at once cannot both be: the first to be
 * agreed is the move ({@link WorkflowCapabilities.contention} `first`).
 *
 * A final state that calls an operation (`onComplete`) completes the run as part of the move: the
 * person whose ask made the move is judged for `<workflow>.complete`, then the operation runs as them,
 * through the same write path as any operation of theirs, reading only the record and what its
 * relations reach. The move is recorded only once the operation's writes have landed, and a refusal or
 * a failure leaves the move waiting with the ask recorded — so the move and its writes land together or
 * not at all. Asks, votes and withdrawals on one record's run take turns, so two asks agreeing the same
 * move at once complete it once: the second finds the record moved. The operation's invocation id is
 * derived from the workflow, the record and the move as well, so a completion repeated anyway is
 * refused by the ids it would make rather than made twice.
 *
 * What it does not do: eligibility and evidence are judged against the records as they are at the
 * moment of the ask, and evidence is a list of ids rather than a seal over their content. Both are
 * what a central backend would do too.
 */
import type {
  AgentQuery,
  CompletionHeld,
  ConsensusRule,
  DatasetHandle,
  EvidenceRequirement,
  Move,
  MoveResult,
  OpenedRun,
  SlotRef,
  WorkflowCapabilities,
  WorkflowDefinition,
  WorkflowItem,
  WorkflowPort,
  WorkflowSummary,
  WorkflowView,
} from '@we/backend-shared';
import {
  allowedMoves,
  completionOf,
  consensusHolds,
  consensusOf,
  evidenceFor,
  isPolicyRefusal,
  isSlotRef,
  resolveWho,
  type Tally,
  unwiredSlotOf,
  validateWorkflowDefinition,
  whosOf,
} from '@we/backend-shared';
import {
  checkFlowAction,
  completionProblems,
  getEntityForDataset,
  getOperation,
  isOperationError,
  runOperation,
} from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';

interface Vote {
  did: string;
  at: number;
}

interface Ask {
  /** Whoever's last vote accepts the move — who asked for it — and the tick they did, the first asker first. */
  approvers: Vote[];
  /** Whoever's last vote rejects it. */
  rejecters: Vote[];
  /** Whoever's last vote abstains. */
  abstainers: Vote[];
  askedAt: number;
  note?: string;
}

interface Item {
  /** The run's address: the record, for a record's own run; the id `open` gave it, for an opened one. */
  record: string;
  /** For a run opened apart from records: what it is about and what it was asked with. */
  opened?: OpenedRun;
  state: string;
  since: number;
  /** Waiting moves out of `state`, by the state they ask for. */
  asks: Map<string, Ask>;
  history: Move[];
}

interface WorkflowStore {
  workflows: Map<string, WorkflowDefinition>;
  /** By workflow, then by the run's address. */
  items: Map<string, Map<string, Item>>;
  listeners: Set<() => void>;
  /** The last vote on each record's run, by workflow and record: the next one waits for it. */
  turns: Map<string, Promise<unknown>>;
}

type Row = Record<string, unknown> & { id?: string };
type Finder = { findAll(dataset: unknown, query?: Record<string, unknown>): Promise<Row[]> };

export const IN_MEMORY_WORKFLOW_CAPABILITIES: WorkflowCapabilities = {
  requirements: ['approvals', 'evidence', 'consensus', 'completion', 'runs'],
  enforcement: 'server',
  sealedEvidence: false,
  contention: 'first',
};

/** The port, and a way for a seeded space to hold other members' votes. */
export interface InMemoryWorkflowPort extends WorkflowPort {
  /** Does one thing on the port as `did`: who is acting is read as the call is made. */
  as<T>(did: string, act: (port: WorkflowPort) => T): T;
}

export function createInMemoryWorkflowPort(
  selfId: () => string | undefined,
  /** Milliseconds since the epoch; absent, a tick — see `InMemoryBackendPortsOptions.clock`. */
  clock?: () => number,
): InMemoryWorkflowPort {
  let acting: string | undefined;
  const stores = new WeakMap<object, WorkflowStore>();
  // A tick rather than the clock unless one is given: two writes in the same millisecond must still
  // have an order, so a given clock is moved on by one where it has not moved.
  let tick = 0;
  const now = clock ? () => (tick = Math.max(clock(), tick + 1)) : () => ++tick;

  const storeFor = (dataset: DatasetHandle): WorkflowStore => {
    const key = dataset as object;
    let store = stores.get(key);
    if (!store) {
      store = { workflows: new Map(), items: new Map(), listeners: new Set(), turns: new Map() };
      stores.set(key, store);
    }
    return store;
  };

  const me = (): string => {
    const did = acting ?? selfId();
    if (!did) throw new Error('workflows: no agent is signed in');
    return did;
  };

  const notify = (store: WorkflowStore) => {
    for (const listener of [...store.listeners]) listener();
  };

  const workflowOf = (store: WorkflowStore, name: string): WorkflowDefinition => {
    const workflow = store.workflows.get(name);
    if (!workflow) throw new Error(`workflows: workflow "${name}" is not installed`);
    return workflow;
  };

  const itemsOf = (store: WorkflowStore, workflow: string): Map<string, Item> => {
    let items = store.items.get(workflow);
    if (!items) {
      items = new Map();
      store.items.set(workflow, items);
    }
    return items;
  };

  // A to-one relation reads as its id, or as the row when it was included.
  const idOf = (value: unknown): string | undefined =>
    typeof value === 'string' ? value : ((value as { id?: string } | null)?.id ?? undefined);

  const matches = (row: Row, where: Record<string, string | number | boolean> | undefined) =>
    !where || Object.entries(where).every(([key, value]) => row[key] === value);

  const finder = (entity: string, dataset: DatasetHandle) => getEntityForDataset(entity, dataset) as Finder | undefined;

  /** Every concrete entity WE declares — where a workflow over any record looks for one. */
  const entityNames = () =>
    Object.entries(CORE_MANIFEST.entities)
      .filter(([, schema]) => !schema.abstract)
      .map(([name]) => name);

  /**
   * Everyone the query counts, for this record. `null` when anybody counts; nobody for an unwired slot,
   * nor for a part in a record when the run is about none.
   */
  async function eligible(dataset: DatasetHandle, query: AgentQuery | SlotRef | undefined, record: string | undefined) {
    if (!query) return null;
    if (isSlotRef(query)) return new Set<string>();
    if (query.recordField && record === undefined) return new Set<string>();
    const Entity = finder(query.entity, dataset);
    if (!Entity) return new Set<string>();
    // Records something takes back no longer count: a grant a revocation names.
    const revoked = new Set<string>();
    if (query.revokedBy) {
      const { entity, field } = query.revokedBy;
      for (const row of (await finder(entity, dataset)?.findAll(dataset)) ?? []) {
        const id = idOf(row[field]);
        if (id) revoked.add(id);
      }
    }
    const dids = new Set<string>();
    for (const row of await Entity.findAll(dataset)) {
      if (typeof row.id === 'string' && revoked.has(row.id)) continue;
      if (query.recordField && idOf(row[query.recordField]) !== record) continue;
      if (!matches(row, query.where)) continue;
      const did = row[query.agentField];
      if (typeof did === 'string' && did) dids.add(did);
    }
    return dids;
  }

  /**
   * Whether a rule holds over the votes on a move, and whose accepts it counted: everyone counted by
   * any `Who` the rule names, or every accepter where it counts anybody. Who each `Who` names is read
   * once, now.
   */
  async function judge(dataset: DatasetHandle, rule: ConsensusRule, ask: Ask, record: string | undefined) {
    const named = new Map<string, Set<string> | null>();
    for (const who of whosOf(rule)) {
      const key = JSON.stringify(who);
      if (!named.has(key)) named.set(key, await eligible(dataset, resolveWho(who) ?? undefined, record));
    }
    const tally: Tally = new Map([
      ...ask.abstainers.map((v) => [v.did, 'abstain'] as const),
      ...ask.rejecters.map((v) => [v.did, 'reject'] as const),
      ...ask.approvers.map((v) => [v.did, 'accept'] as const),
    ]);
    const holds = consensusHolds(rule, tally, (who) => (who === undefined ? null : named.get(JSON.stringify(who))));
    const sets = [...named.values()];
    const counted = ask.approvers
      .map((v) => v.did)
      .filter((did) => !sets.length || sets.some((set) => !set || set.has(did)));
    return { holds: holds === true, counted };
  }

  /** The entity a record is one of, among those the workflow names — or any entity, for a workflow over any record. */
  async function entityOf(dataset: DatasetHandle, definition: WorkflowDefinition, record: string) {
    const candidates = definition.entities.length ? definition.entities : entityNames();
    for (const name of candidates) {
      const rows = await finder(name, dataset)?.findAll(dataset, { where: { id: record } });
      if (rows?.length) return name;
    }
    return undefined;
  }

  /** The records meeting one evidence requirement for this record. */
  async function evidenceMatches(
    dataset: DatasetHandle,
    definition: WorkflowDefinition,
    evidence: EvidenceRequirement,
    record: string | undefined,
  ): Promise<string[]> {
    const Entity = finder(evidence.entity, dataset);
    if (!Entity) return [];
    // Evidence tied to the record, for a run about none: nothing is tied to it.
    if (evidence.via && record === undefined) return [];
    let rows: Row[];
    if (evidence.via && 'relation' in evidence.via) {
      // Read as the drill-down it is: the record's own relation, by name, never by how it is stored.
      const anchor = await entityOf(dataset, definition, record!);
      if (!anchor) return [];
      rows = await Entity.findAll(dataset, { scope: { anchor, via: evidence.via.relation, anchorId: record } });
    } else {
      rows = await Entity.findAll(dataset);
    }
    const field = evidence.via && 'field' in evidence.via ? evidence.via.field : undefined;
    return rows
      .filter((row) => matches(row, evidence.where) && (!field || idOf(row[field]) === record))
      .map((row) => String(row.id ?? ''))
      .filter(Boolean);
  }

  /** Whether all the evidence a state asks for holds for this record, and the records that make it hold. */
  async function evidenceHolds(
    dataset: DatasetHandle,
    definition: WorkflowDefinition,
    requirements: EvidenceRequirement[],
    record: string | undefined,
  ) {
    const evidence: string[] = [];
    for (const requirement of requirements) {
      const ids = await evidenceMatches(dataset, definition, requirement, record);
      const min = requirement.min ?? 1;
      if (ids.length < min || (requirement.max !== undefined && ids.length > requirement.max))
        return { ok: false, evidence };
      evidence.push(...ids);
    }
    return { ok: true, evidence };
  }

  const view = (item: Item): WorkflowItem => ({
    record: item.record,
    ...(item.opened ? { opened: structuredClone(item.opened) } : {}),
    state: item.state,
    since: item.since,
    lastActivity: Math.max(
      item.since,
      ...item.history.map((move) => move.at ?? 0),
      ...[...item.asks.values()].flatMap((ask) => [
        ask.askedAt,
        ...[...ask.approvers, ...ask.rejecters, ...ask.abstainers].map((a) => a.at),
      ]),
    ),
    waiting: [...item.asks.entries()]
      .sort(([, a], [, b]) => a.askedAt - b.askedAt)
      .map(([to, ask]) => ({
        to,
        approvers: ask.approvers.map((v) => v.did),
        ...(ask.rejecters.length ? { rejecters: ask.rejecters.map((v) => v.did) } : {}),
        ...(ask.abstainers.length ? { abstainers: ask.abstainers.map((v) => v.did) } : {}),
        askedAt: ask.askedAt,
        ...(ask.note ? { note: ask.note } : {}),
      })),
    stalled: false,
  });

  /** Where a record the workflow has not seen enters it: at `at` when that is one of its states, else the first. */
  const entryOf = (definition: WorkflowDefinition, at?: string): string | undefined =>
    at && definition.states.some((s) => s.name === at) ? at : definition.states[0]?.name;

  /** The record's item, entering it into the workflow first — at `at` when that is one of its states. */
  function enter(store: WorkflowStore, definition: WorkflowDefinition, record: string, at?: string): Item {
    const items = itemsOf(store, definition.name);
    const existing = items.get(record);
    if (existing) return existing;
    const start = entryOf(definition, at);
    if (!start) throw new Error(`workflows: workflow "${definition.name}" has no states`);
    const item: Item = { record, state: start, since: now(), asks: new Map(), history: [] };
    items.set(record, item);
    return item;
  }

  /**
   * `work`, once every earlier ask, vote or withdrawal on the same record's run has finished. A move
   * reads the votes, may run a completion and then writes the move; two of them interleaved would
   * both find the move agreed, and the one whose operation lost to the other's would answer as held
   * though the record was about to move. One at a time, the second finds the move made.
   */
  function inTurn<T>(store: WorkflowStore, workflow: string, record: string, work: () => Promise<T>): Promise<T> {
    const key = `${workflow}\u0000${record}`;
    const run = (store.turns.get(key) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    store.turns.set(key, tail);
    void tail.then(() => {
      if (store.turns.get(key) === tail) store.turns.delete(key);
    });
    return run;
  }

  /**
   * An ask into `to` on a run that is in the workflow, once the policy has judged it: whether the move
   * exists, the slot is wired and the evidence holds, then the vote, then — when the rule holds — the
   * completion and the move. `fresh` says the run was entered by this call, so a refusal still tells
   * the watchers it is there.
   */
  async function askOn(
    store: WorkflowStore,
    dataset: DatasetHandle,
    definition: WorkflowDefinition,
    item: Item,
    did: string,
    to: string,
    note: string | undefined,
    fresh: boolean,
  ): Promise<MoveResult> {
    const workflow = definition.name;
    // What the run is about: the record, or what an opened run names (possibly nothing).
    const subject = item.opened ? item.opened.record : item.record;
    if (!allowedMoves(definition, item.state).includes(to)) {
      if (fresh) notify(store);
      return { outcome: 'refused', reason: 'not-allowed', state: item.state };
    }
    const target = definition.states.find((s) => s.name === to);
    const slot = unwiredSlotOf(target);
    if (slot !== undefined) {
      if (fresh) notify(store);
      return { outcome: 'refused', reason: 'unwired', slot, state: item.state };
    }
    const evidence = await evidenceHolds(dataset, definition, evidenceFor(target), subject);
    if (!evidence.ok) {
      if (fresh) notify(store);
      return { outcome: 'refused', reason: 'unmet', state: item.state };
    }

    let ask = item.asks.get(to);
    if (!ask) {
      ask = {
        approvers: [],
        rejecters: [],
        abstainers: [],
        askedAt: now(),
        ...(note ? { note } : {}),
      };
      item.asks.set(to, ask);
    }
    // The caller's last vote is this one: an earlier vote against, or an abstention, gives way to it.
    ask.rejecters = ask.rejecters.filter((v) => v.did !== did);
    ask.abstainers = ask.abstainers.filter((v) => v.did !== did);
    const approved = !ask.approvers.some((v) => v.did === did);
    if (approved) ask.approvers.push({ did, at: now() });

    const rule = consensusOf(target);
    const { holds, counted } = await judge(dataset, rule, ask, subject);
    const waiting = (held?: CompletionHeld): MoveResult => {
      notify(store);
      return {
        outcome: 'waiting',
        state: item.state,
        to,
        approved,
        approvers: ask.approvers.map((v) => v.did),
        ...(held ? { held } : {}),
      };
    };
    if (!holds) return waiting();
    const move: Move = {
      from: item.state,
      to,
      // The people whose asks made it: as many as a count takes, else every counted accept.
      approvers: 'atLeast' in rule ? counted.slice(0, rule.atLeast) : counted,
      at: ask.askedAt,
      evidence: evidence.evidence,
      ...(ask.note ? { note: ask.note } : {}),
    };
    let completed: { call: string; result: unknown } | undefined;
    const completion = completionOf(target);
    if (completion) {
      // Completing the run is the asker's own act, judged before the operation writes anything.
      try {
        await checkFlowAction({
          dataset,
          workflow,
          verb: 'complete',
          to,
          id: subject ?? item.record,
          entities: definition.entities,
        });
      } catch (error) {
        if (!isPolicyRefusal(error)) throw error;
        return waiting({ by: 'policy', refusal: error.refusal });
      }
      const entity = subject === undefined ? undefined : await entityOf(dataset, definition, subject);
      if (subject !== undefined && !entity) throw new Error(`workflows: no record ${subject} to complete`);
      const at = new Date().toISOString();
      const receipt = {
        workflow,
        ...(subject === undefined ? {} : { record: subject }),
        from: move.from,
        to,
        by: did,
        approvers: move.approvers,
        evidence: move.evidence,
        at,
        ...(move.note ? { note: move.note } : {}),
        ...(item.opened ? { run: item.record, params: item.opened.params ?? {} } : {}),
      };
      try {
        const result = await runOperation(completion.call, undefined, {
          dataset,
          invoker: did,
          invokedAt: at,
          invocationId: `${workflow}/${item.record}/${item.history.length}`,
          completion: {
            ...(subject !== undefined && entity ? { record: subject, entity } : {}),
            args: completion.args ?? {},
            receipt,
            agreed: rule,
            ...(item.opened?.params ? { params: item.opened.params } : {}),
          },
        });
        completed = { call: completion.call, result };
      } catch (error) {
        if (!isOperationError(error)) throw error;
        return waiting({
          by: 'operation',
          error: {
            class: error.class,
            code: error.code,
            message: error.message,
            ...(error.refusal ? { refusal: error.refusal } : {}),
          },
        });
      }
    }
    item.history.push(move);
    item.state = to;
    item.asks.clear();
    notify(store);
    return { outcome: 'moved', state: to, moves: [move], ...(completed ? { completed } : {}) };
  }

  const port: WorkflowPort = {
    capabilities: IN_MEMORY_WORKFLOW_CAPABILITIES,

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so anything thrown on the way (a handle that is not an object, an unknown workflow, no agent, a listener) reaches the caller as a rejection, as the port promises.
    async install(dataset, definition) {
      const problems = validateWorkflowDefinition(definition, IN_MEMORY_WORKFLOW_CAPABILITIES);
      for (const state of definition.states) {
        const completion = completionOf(state);
        if (completion && typeof completion.call === 'string')
          problems.push(
            ...completionProblems(completion, getOperation, consensusOf(state)).map((p) => `"${state.name}": ${p}`),
          );
      }
      if (problems.length) throw new Error(`workflows: ${problems.join(' ')}`);
      const store = storeFor(dataset);
      store.workflows.set(definition.name, structuredClone(definition));
      notify(store);
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so anything thrown on the way (a handle that is not an object, an unknown workflow, no agent, a listener) reaches the caller as a rejection, as the port promises.
    async list(dataset) {
      const store = storeFor(dataset);
      return [...store.workflows.keys()].map((name): WorkflowSummary => ({
        name,
        editable: true,
        records: store.items.get(name)?.size ?? 0,
      }));
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so anything thrown on the way (a handle that is not an object, an unknown workflow, no agent, a listener) reaches the caller as a rejection, as the port promises.
    async read(dataset, name) {
      const workflow = storeFor(dataset).workflows.get(name);
      return workflow ? structuredClone(workflow) : null;
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so anything thrown on the way (a handle that is not an object, an unknown workflow, no agent, a listener) reaches the caller as a rejection, as the port promises.
    async remove(dataset, name) {
      const store = storeFor(dataset);
      const records = store.items.get(name)?.size ?? 0;
      if (records) throw new Error(`workflows: "${name}" still has ${records} record(s) going through it`);
      store.workflows.delete(name);
      store.items.delete(name);
      notify(store);
    },

    async start(dataset, workflow, record, opts) {
      const store = storeFor(dataset);
      const definition = workflowOf(store, workflow);
      const before = itemsOf(store, workflow).has(record);
      if (!before)
        await checkFlowAction({ dataset, workflow, verb: 'start', id: record, entities: definition.entities });
      const item = enter(store, definition, record, opts?.at);
      if (!before) notify(store);
      return view(item);
    },

    async move(dataset, workflow, record, to, opts): Promise<MoveResult> {
      const store = storeFor(dataset);
      const did = me();
      return inTurn(store, workflow, record, async (): Promise<MoveResult> => {
        const definition = workflowOf(store, workflow);
        const existing = itemsOf(store, workflow).get(record);
        const fresh = !existing;
        // A workflow an operation is short for has opened runs only: a record has none of its own there.
        if (definition.operation && !existing?.opened)
          return { outcome: 'refused', reason: 'not-allowed', state: existing?.state ?? null };
        /*
          Judged before anything is written: the entry, for a record the workflow has not seen, and the
          ask, unless the record already stands where it is asked to go. An ask is a vote when somebody
          else has asked for this move already, and a proposal when nobody has. An opened run is judged
          on the record it is about.
        */
        try {
          const subject = existing?.opened ? (existing.opened.record ?? record) : record;
          const asked = { dataset, workflow, id: subject, entities: definition.entities };
          if (fresh) await checkFlowAction({ ...asked, verb: 'start' });
          const standing = existing?.state ?? entryOf(definition, opts?.from);
          const others = existing?.asks.get(to)?.approvers.some((v) => v.did !== did) ?? false;
          if (standing !== to) await checkFlowAction({ ...asked, verb: others ? 'vote' : 'propose', to });
        } catch (error) {
          if (!isPolicyRefusal(error)) throw error;
          const { refusal } = error;
          return { outcome: 'refused', reason: refusal.reason, refusal, state: existing?.state ?? null };
        }
        const item = enter(store, definition, record, opts?.from);
        if (item.state === to) {
          if (fresh) notify(store);
          return { outcome: 'moved', state: to, moves: [] };
        }
        return askOn(store, dataset, definition, item, did, to, opts?.note, fresh);
      });
    },

    async open(dataset, workflow, opts) {
      const store = storeFor(dataset);
      const did = me();
      const definition = workflowOf(store, workflow);
      const start = definition.states[0]?.name;
      if (!start) throw new Error(`workflows: workflow "${workflow}" has no states`);
      const run = `run:${crypto.randomUUID()}`;
      // Judged before anything is kept: opening is a start, and the opener's ask is the first.
      try {
        const asked = { dataset, workflow, id: opts.record ?? run, entities: definition.entities };
        await checkFlowAction({ ...asked, verb: 'start' });
        if (opts.to !== start) await checkFlowAction({ ...asked, verb: 'propose', to: opts.to });
      } catch (error) {
        if (!isPolicyRefusal(error)) throw error;
        const { refusal } = error;
        return { run: null, result: { outcome: 'refused', reason: refusal.reason, refusal, state: null } };
      }
      const item: Item = {
        record: run,
        opened: {
          ...(opts.record !== undefined ? { record: opts.record } : {}),
          ...(opts.params !== undefined ? { params: structuredClone(opts.params) } : {}),
          by: did,
        },
        state: start,
        since: now(),
        asks: new Map(),
        history: [],
      };
      return inTurn(store, workflow, run, async () => {
        const items = itemsOf(store, workflow);
        items.set(run, item);
        if (opts.to === start) {
          notify(store);
          return { run, result: { outcome: 'moved', state: start, moves: [] } };
        }
        const result = await askOn(store, dataset, definition, item, did, opts.to, opts.note, false);
        // A refused ask opens nothing.
        if (result.outcome === 'refused') {
          items.delete(run);
          return { run: null, result: { ...result, state: null } };
        }
        return { run, result };
      });
    },

    async vote(dataset, workflow, record, to, value): Promise<MoveResult> {
      const store = storeFor(dataset);
      const did = me();
      return inTurn(store, workflow, record, async (): Promise<MoveResult> => {
        const definition = workflowOf(store, workflow);
        const item = itemsOf(store, workflow).get(record);
        // Judged before anything is written, as agreeing is: a vote, whatever it says.
        try {
          await checkFlowAction({ dataset, workflow, verb: 'vote', to, id: record, entities: definition.entities });
        } catch (error) {
          if (!isPolicyRefusal(error)) throw error;
          const { refusal } = error;
          return { outcome: 'refused', reason: refusal.reason, refusal, state: item?.state ?? null };
        }
        const ask = item?.asks.get(to);
        if (!item || !ask) return { outcome: 'refused', reason: 'not-asked', state: item?.state ?? null };
        ask.approvers = ask.approvers.filter((v) => v.did !== did);
        ask.rejecters = ask.rejecters.filter((v) => v.did !== did);
        ask.abstainers = ask.abstainers.filter((v) => v.did !== did);
        (value === 'reject' ? ask.rejecters : ask.abstainers).push({ did, at: now() });
        // A move nobody asks for any more is not waiting; the votes on it go with it.
        if (!ask.approvers.length) item.asks.delete(to);
        notify(store);
        return {
          outcome: 'waiting',
          state: item.state,
          to,
          approved: false,
          approvers: ask.approvers.map((v) => v.did),
        };
      });
    },

    // Async so anything thrown on the way (a handle that is not an object, no agent) reaches the caller as a rejection.
    async withdraw(dataset, workflow, record) {
      const store = storeFor(dataset);
      const did = me();
      // eslint-disable-next-line @typescript-eslint/require-await -- In turn with the run's moves, which are.
      return inTurn(store, workflow, record, async () => {
        const item = itemsOf(store, workflow).get(record);
        if (!item) return 0;
        let withdrawn = 0;
        for (const [to, ask] of item.asks) {
          const before = ask.approvers.length + ask.rejecters.length + ask.abstainers.length;
          ask.approvers = ask.approvers.filter((v) => v.did !== did);
          ask.rejecters = ask.rejecters.filter((v) => v.did !== did);
          ask.abstainers = ask.abstainers.filter((v) => v.did !== did);
          withdrawn += before - (ask.approvers.length + ask.rejecters.length + ask.abstainers.length);
          if (!ask.approvers.length) item.asks.delete(to);
        }
        if (withdrawn) notify(store);
        return withdrawn;
      });
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so anything thrown on the way (a handle that is not an object, an unknown workflow, no agent, a listener) reaches the caller as a rejection, as the port promises.
    async watch(dataset, workflow, onChange) {
      const store = storeFor(dataset);
      let stopped = false;
      const push = () => {
        const current: WorkflowView = { workflow, items: [...itemsOf(store, workflow).values()].map(view) };
        // Asynchronously, as a backend that notifies over a socket would: a caller must not depend
        // on hearing about its own write before the call that made it returns.
        queueMicrotask(() => {
          if (!stopped) onChange(current);
        });
      };
      store.listeners.add(push);
      push();
      return () => {
        stopped = true;
        store.listeners.delete(push);
      };
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so anything thrown on the way (a handle that is not an object, an unknown workflow, no agent, a listener) reaches the caller as a rejection, as the port promises.
    async history(dataset, workflow, record) {
      const item = itemsOf(storeFor(dataset), workflow).get(record);
      return item ? structuredClone(item.history) : [];
    },
  };

  return {
    ...port,
    as(did, act) {
      acting = did;
      try {
        return act(port);
      } finally {
        acting = undefined;
      }
    },
  };
}
