/**
 * Workflows over the scope — the rules of the reference port (`@we/backend-inmemory`'s
 * `workflows.ts`, same moves, asks, evidence and approvals), with every workflow and every record
 * going through one kept as instance data in the dataset itself:
 *
 * - `WeWorkflow(NAME, DEFINITION json)` — one per installed workflow;
 * - `WeWorkflowItem(WORKFLOW, RECORD, ITEM json)` — where a record stands, the asks waiting on it
 *   and the moves it made.
 *
 * Read with `ASK`, written with `EMIT CREATE/UPDATE/DELETE`, watched with `ASK … LIVE` — so a peer's
 * ask reaches every member's screen through the scope. The rules are applied by each member's
 * software (`enforcement: 'peers'`): the signals have no server that could refuse a move. The
 * spec's FLOW (PROPOSE/ACCEPT, enforced by the scope) is the stronger form; MAPPING.md lists it.
 */
import {
  handleOf,
  isRefusal,
  matchList,
  property,
  refusalKind,
  refusalMessage,
  shape,
  t,
  type Tree,
} from '@ad4m-spec/core';
import type {
  AgentQuery,
  DatasetHandle,
  EvidenceRequirement,
  Move,
  MoveResult,
  WorkflowCapabilities,
  WorkflowDefinition,
  WorkflowItem,
  WorkflowPort,
  WorkflowSummary,
  WorkflowView,
} from '@we/backend-shared';
import { allowedMoves, approvalsFor, evidenceFor, validateWorkflowDefinition } from '@we/backend-shared';
import { getEntityForDataset } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';

import { installMissingDefs } from './schemaPort';
import { createOp, deleteOp, emitOps, fieldStmt, type ScopeDataset, updateOp } from './scopeData';

interface Ask {
  approvers: { did: string; at: number }[];
  askedAt: number;
  note?: string;
}

interface Item {
  record: string;
  state: string;
  since: number;
  asks: Map<string, Ask>;
  history: Move[];
}

interface WorkflowStore {
  workflows: Map<string, WorkflowDefinition>;
  items: Map<string, Map<string, Item>>;
  /** Instance ids and the JSON they held when read — what a save compares against. */
  defIds: Map<string, { id: string; json: string }>;
  itemIds: Map<string, { id: string; json: string }>;
}

type Row = Record<string, unknown> & { id?: string };
type Finder = { findAll(dataset: unknown, query?: Record<string, unknown>): Promise<Row[]> };

export const SCOPE_WORKFLOW_CAPABILITIES: WorkflowCapabilities = {
  requirements: ['approvals', 'evidence'],
  enforcement: 'peers',
  sealedEvidence: false,
  contention: 'first',
};

const WORKFLOW_DEF = shape('WeWorkflow', {
  classIri: 'we://we_workflow',
  properties: [property('name', 'string'), property('definition', 'string')],
});
const ITEM_DEF = shape('WeWorkflowItem', {
  classIri: 'we://we_workflow_item',
  properties: [property('workflow', 'string'), property('record', 'string'), property('item', 'string')],
});
const WORKFLOW_PATTERN = '/WEWORKFLOW(<n:NAME>|<d:DEFINITION>|.)*';
const ITEM_PATTERN = '/WEWORKFLOWITEM(<w:WORKFLOW>|<r:RECORD>|<i:ITEM>|.)*';

const itemKey = (workflow: string, record: string) => `${workflow}\u0000${record}`;

const capValue = (match: Tree, cap: string): unknown => {
  const node = match.children?.find((c) => c.symbol === cap);
  const stmts = node?.children ?? [];
  // Newest statement wins, as a single-valued field reads.
  let best: Tree | undefined;
  for (const s of stmts) if (!best || (s.provenance?.time ?? '') >= (best.provenance?.time ?? '')) best = s;
  return best?.value;
};

const itemJson = (item: Item) =>
  JSON.stringify({ state: item.state, since: item.since, asks: [...item.asks.entries()], history: item.history });

async function ask(dataset: ScopeDataset, pattern: string): Promise<Tree[]> {
  const answer = await dataset.scope.send(t('ASK', undefined, t('PATTERN', pattern)));
  if (isRefusal(answer)) throw new Error(`workflows: ${refusalKind(answer)} ${refusalMessage(answer) ?? ''}`);
  return matchList(answer);
}

const installed = new WeakSet<object>();
async function ensureShapes(dataset: ScopeDataset): Promise<void> {
  if (installed.has(dataset)) return;
  await installMissingDefs(dataset, [
    { entity: 'WeWorkflow', def: WORKFLOW_DEF },
    { entity: 'WeWorkflowItem', def: ITEM_DEF },
  ]);
  installed.add(dataset);
}

/** Every workflow and item the dataset holds. */
async function load(dataset: ScopeDataset): Promise<WorkflowStore> {
  await ensureShapes(dataset);
  const store: WorkflowStore = { workflows: new Map(), items: new Map(), defIds: new Map(), itemIds: new Map() };
  const [defs, items] = await Promise.all([ask(dataset, WORKFLOW_PATTERN), ask(dataset, ITEM_PATTERN)]);
  for (const m of defs) {
    const id = m.children?.find((c) => c.symbol === 'INSTANCE')?.value;
    const name = capValue(m, 'n');
    const json = capValue(m, 'd');
    if (typeof id !== 'string' || typeof name !== 'string' || typeof json !== 'string') continue;
    try {
      store.workflows.set(name, JSON.parse(json) as WorkflowDefinition);
      store.defIds.set(name, { id, json });
    } catch {
      /* an unreadable definition is no workflow */
    }
  }
  for (const m of items) {
    const id = m.children?.find((c) => c.symbol === 'INSTANCE')?.value;
    const workflow = capValue(m, 'w');
    const record = capValue(m, 'r');
    const json = capValue(m, 'i');
    if (
      typeof id !== 'string' ||
      typeof workflow !== 'string' ||
      typeof record !== 'string' ||
      typeof json !== 'string'
    ) {
      continue;
    }
    try {
      const raw = JSON.parse(json) as { state: string; since: number; asks: [string, Ask][]; history: Move[] };
      let byRecord = store.items.get(workflow);
      if (!byRecord) store.items.set(workflow, (byRecord = new Map<string, Item>()));
      byRecord.set(record, {
        record,
        state: raw.state,
        since: raw.since,
        asks: new Map(raw.asks),
        history: raw.history,
      });
      store.itemIds.set(itemKey(workflow, record), { id, json });
    } catch {
      /* an unreadable item is not in the workflow */
    }
  }
  return store;
}

/** Write what changed since `load`: new or changed definitions and items, removed definitions. */
async function save(dataset: ScopeDataset, store: WorkflowStore): Promise<boolean> {
  const ops: Tree[] = [];
  for (const [name, def] of store.workflows) {
    const json = JSON.stringify(def);
    const held = store.defIds.get(name);
    if (!held) {
      const id = `urn:uuid:${crypto.randomUUID()}`;
      ops.push(createOp('WeWorkflow', id, [fieldStmt('NAME', name), fieldStmt('DEFINITION', json)]));
      store.defIds.set(name, { id, json });
    } else if (held.json !== json) {
      ops.push(updateOp(held.id, { set: [fieldStmt('DEFINITION', json)] }));
      held.json = json;
    }
  }
  for (const [name, held] of [...store.defIds]) {
    if (store.workflows.has(name)) continue;
    ops.push(deleteOp(held.id));
    store.defIds.delete(name);
  }
  for (const [workflow, byRecord] of store.items) {
    for (const [record, item] of byRecord) {
      const key = itemKey(workflow, record);
      const json = itemJson(item);
      const held = store.itemIds.get(key);
      if (!held) {
        const id = `urn:uuid:${crypto.randomUUID()}`;
        ops.push(
          createOp('WeWorkflowItem', id, [
            fieldStmt('WORKFLOW', workflow),
            fieldStmt('RECORD', record),
            fieldStmt('ITEM', json),
          ]),
        );
        store.itemIds.set(key, { id, json });
      } else if (held.json !== json) {
        ops.push(updateOp(held.id, { set: [fieldStmt('ITEM', json)] }));
        held.json = json;
      }
    }
  }
  if (ops.length) await emitOps(dataset, ops);
  return ops.length > 0;
}

export function createScopeWorkflowPort(selfId: () => string | undefined): WorkflowPort {
  // Milliseconds, never twice the same: two writes in one millisecond still have an order.
  let last = 0;
  const now = () => (last = Math.max(last + 1, Date.now()));

  /** Local watchers, told after this port's own writes (the scope's LIVE answers tell everyone). */
  const watchers = new Map<object, Set<() => void>>();
  const notify = (dataset: DatasetHandle) => {
    for (const w of [...(watchers.get(dataset as object) ?? [])]) w();
  };

  const me = (): string => {
    const did = selfId();
    if (!did) throw new Error('workflows: no agent is signed in');
    return did;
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

  /** Everyone the query counts, for this record. `null` when anybody counts. */
  async function eligible(dataset: DatasetHandle, query: AgentQuery | undefined, record: string) {
    if (!query) return null;
    const Entity = finder(query.entity, dataset);
    if (!Entity) return new Set<string>();
    const dids = new Set<string>();
    for (const row of await Entity.findAll(dataset)) {
      if (query.recordField && idOf(row[query.recordField]) !== record) continue;
      if (!matches(row, query.where)) continue;
      const did = row[query.agentField];
      if (typeof did === 'string' && did) dids.add(did);
    }
    return dids;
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
    record: string,
  ): Promise<string[]> {
    const Entity = finder(evidence.entity, dataset);
    if (!Entity) return [];
    let rows: Row[];
    if (evidence.via && 'relation' in evidence.via) {
      // Read as the drill-down it is: the record's own relation, by name, never by how it is stored.
      const anchor = await entityOf(dataset, definition, record);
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
    record: string,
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
    state: item.state,
    since: item.since,
    lastActivity: Math.max(
      item.since,
      ...item.history.map((move) => move.at ?? 0),
      ...[...item.asks.values()].flatMap((ask) => [ask.askedAt, ...ask.approvers.map((a) => a.at)]),
    ),
    waiting: [...item.asks.entries()]
      .sort(([, a], [, b]) => a.askedAt - b.askedAt)
      .map(([to, ask]) => ({
        to,
        approvers: ask.approvers.map((v) => v.did),
        askedAt: ask.askedAt,
        ...(ask.note ? { note: ask.note } : {}),
      })),
    stalled: false,
  });

  /** The record's item, entering it into the workflow first — at `at` when that is one of its states. */
  function enter(store: WorkflowStore, definition: WorkflowDefinition, record: string, at?: string): Item {
    const items = itemsOf(store, definition.name);
    const existing = items.get(record);
    if (existing) return existing;
    const start = at && definition.states.some((s) => s.name === at) ? at : definition.states[0]?.name;
    if (!start) throw new Error(`workflows: workflow "${definition.name}" has no states`);
    const item: Item = { record, state: start, since: now(), asks: new Map(), history: [] };
    items.set(record, item);
    return item;
  }

  /** Save what changed and tell this port's watchers. */
  async function persist(dataset: DatasetHandle, store: WorkflowStore): Promise<void> {
    if (await save(dataset as ScopeDataset, store)) notify(dataset);
  }

  return {
    capabilities: SCOPE_WORKFLOW_CAPABILITIES,

    async install(dataset, definition) {
      const problems = validateWorkflowDefinition(definition, SCOPE_WORKFLOW_CAPABILITIES);
      if (problems.length) throw new Error(`workflows: ${problems.join(' ')}`);
      const store = await load(dataset as ScopeDataset);
      store.workflows.set(definition.name, structuredClone(definition));
      await persist(dataset, store);
    },

    async list(dataset) {
      const store = await load(dataset as ScopeDataset);
      return [...store.workflows.keys()].map((name): WorkflowSummary => ({
        name,
        editable: true,
        records: store.items.get(name)?.size ?? 0,
      }));
    },

    async read(dataset, name) {
      const workflow = (await load(dataset as ScopeDataset)).workflows.get(name);
      return workflow ? structuredClone(workflow) : null;
    },

    async remove(dataset, name) {
      const store = await load(dataset as ScopeDataset);
      const records = store.items.get(name)?.size ?? 0;
      if (records) throw new Error(`workflows: "${name}" still has ${records} record(s) going through it`);
      store.workflows.delete(name);
      store.items.delete(name);
      await persist(dataset, store);
    },

    async start(dataset, workflow, record, opts) {
      const store = await load(dataset as ScopeDataset);
      const before = itemsOf(store, workflow).has(record);
      const item = enter(store, workflowOf(store, workflow), record, opts?.at);
      if (!before) await persist(dataset, store);
      return view(item);
    },

    async move(dataset, workflow, record, to, opts): Promise<MoveResult> {
      const store = await load(dataset as ScopeDataset);
      const did = me();
      const definition = workflowOf(store, workflow);
      const fresh = !itemsOf(store, workflow).has(record);
      const item = enter(store, definition, record, opts?.from);
      if (item.state === to) {
        if (fresh) await persist(dataset, store);
        return { outcome: 'moved', state: to, moves: [] };
      }
      if (!allowedMoves(definition, item.state).includes(to)) {
        if (fresh) await persist(dataset, store);
        return { outcome: 'refused', reason: 'not-allowed', state: item.state };
      }
      const target = definition.states.find((s) => s.name === to);
      const evidence = await evidenceHolds(dataset, definition, evidenceFor(target), record);
      if (!evidence.ok) {
        if (fresh) await persist(dataset, store);
        return { outcome: 'refused', reason: 'unmet', state: item.state };
      }

      let ask = item.asks.get(to);
      if (!ask) {
        ask = { approvers: [], askedAt: now(), ...(opts?.note ? { note: opts.note } : {}) };
        item.asks.set(to, ask);
      }
      const approved = !ask.approvers.some((v) => v.did === did);
      if (approved) ask.approvers.push({ did, at: now() });

      const { count, from } = approvalsFor(target);
      const counted = await eligible(dataset, from, record);
      const agreed = ask.approvers.map((v) => v.did).filter((v) => !counted || counted.has(v));
      if (agreed.length < count) {
        await persist(dataset, store);
        return { outcome: 'waiting', state: item.state, to, approved, approvers: ask.approvers.map((v) => v.did) };
      }
      const move: Move = {
        from: item.state,
        to,
        approvers: agreed.slice(0, count),
        at: ask.askedAt,
        evidence: evidence.evidence,
        ...(ask.note ? { note: ask.note } : {}),
      };
      item.history.push(move);
      item.state = to;
      item.asks.clear();
      await persist(dataset, store);
      return { outcome: 'moved', state: to, moves: [move] };
    },

    async withdraw(dataset, workflow, record) {
      const store = await load(dataset as ScopeDataset);
      const did = me();
      const item = itemsOf(store, workflow).get(record);
      if (!item) return 0;
      let withdrawn = 0;
      for (const [to, ask] of item.asks) {
        const kept = ask.approvers.filter((v) => v.did !== did);
        withdrawn += ask.approvers.length - kept.length;
        if (kept.length) ask.approvers = kept;
        else item.asks.delete(to);
      }
      if (withdrawn) await persist(dataset, store);
      return withdrawn;
    },

    async watch(dataset, workflow, onChange) {
      const ds = dataset as ScopeDataset;
      await ensureShapes(ds);
      let stopped = false;
      let seq = 0;
      const push = () => {
        const mine = ++seq;
        void load(ds).then(
          (store) => {
            // Only the newest read is shown: a slow earlier one must not overwrite it.
            if (stopped || mine !== seq) return;
            onChange({ workflow, items: [...itemsOf(store, workflow).values()].map(view) } satisfies WorkflowView);
          },
          () => undefined,
        );
      };
      let set = watchers.get(dataset as object);
      if (!set) watchers.set(dataset as object, (set = new Set()));
      set.add(push);
      // Peers' writes arrive as LIVE answers on the two shapes.
      const handles: string[] = [];
      const unsubs: (() => void)[] = [];
      for (const pattern of [WORKFLOW_PATTERN, ITEM_PATTERN]) {
        const answer = await ds.scope.send(t('ASK', undefined, t('PATTERN', pattern), t('LIVE')));
        const handle = isRefusal(answer) ? undefined : handleOf(answer);
        if (handle === undefined) continue;
        handles.push(handle);
        unsubs.push(ds.scope.on(handle, push));
      }
      push();
      return () => {
        stopped = true;
        set.delete(push);
        for (const u of unsubs) u();
        for (const h of handles) void ds.scope.send(t('CANCEL', undefined, t('HANDLE', h)));
      };
    },

    async history(dataset, workflow, record) {
      const item = itemsOf(await load(dataset as ScopeDataset), workflow).get(record);
      return item ? structuredClone(item.history) : [];
    },
  };
}
