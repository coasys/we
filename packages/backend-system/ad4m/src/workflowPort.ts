/**
 * The workflow port, over AD4M's flow engine.
 *
 * AD4M derives a record's state in a flow on every replica, from the signed proposals and votes it
 * holds. The contract speaks about workflows, records and moves; the engine about flows, runs,
 * proposals and an entry state. This file translates between the two: a neutral definition into a `SHACLFlow` and
 * back, a move into the proposals it takes, and what the engine holds back into records
 * ({@link ./flowRuns}).
 *
 * ## What the SDK leaves to its caller
 *
 * **Installing is additive.** `addFlow` writes a definition's links and removes none. Re-installing
 * a changed rule would leave the old `consensusRule` beside the new one, and the engine refuses to
 * move a run at all while one state holds two different rules (a peer shadowing a rule must not be
 * able to downgrade it). So {@link install} diffs: it reads what the dataset holds of the definition,
 * removes what the new one does not say, and adds what it does. Only predicates a definition writes
 * are ever removed — a flow's URI is also the source of links that are not its definition, such as
 * its receipt index. There is no `removeFlow` either; {@link remove} is the same diff towards nothing.
 *
 * **Starting is not idempotent.** `FlowInstance.start` mints a run every time it is called, so a
 * record's run is looked for first, and the earliest is the record's (`runFor`).
 *
 * **A run begins in the lowest state.** A record that predates the flow must not restart in the
 * first column, so every flow WE installs carries a hidden entry state, and a record's first move
 * enters it from there into where it already stands ({@link ENTRY_STATE}).
 *
 * **Votes are not on the model.** `FlowTransitionProposal` carries the proposer and nothing about who
 * agreed. A vote is an `acceptedBy` link naming its voter, and counts only when that voter signed it
 * — the engine's own rule, which stops one agent writing votes for others. Read here the same way.
 *
 * **A run's state is not on the graph.** The executor derives it and keeps what each agent last
 * derived in its own tables, with which proposals settled a move. Neither is a link a query can see:
 * the state is read through `FlowInstance`, the settled proposals through `flowFired`, and a change
 * to either arrives as a `flow-state-changed` event — after a local vote, ~300 ms after a peer's
 * arrives, or when the executor first derives a run that synced in. Watching is that event plus the
 * links of what has not settled yet (a run begun, a proposal, a vote), then a re-read.
 *
 * **Refusals are sentences.** The engine names why it refused a move only in its message, so the
 * three it gives — not reachable, guard unmet, contested — are read out of it here and nowhere else.
 *
 * ## What it does not do
 *
 * The definition itself is ordinary links, which any member can rewrite; the engine reads whatever
 * the dataset holds. That is an engine property, recorded against the engine (coasys/ad4m#1080), and
 * nothing here can close it — which is why {@link AD4M_WORKFLOW_CAPABILITIES} says `peers`.
 */
import {
  FlowInstance,
  type FlowProposeResult as Ad4mFlowProposeResult,
  type FlowRefusal,
  FlowTransitionProposal,
  Link,
  LinkQuery,
  Literal,
  type ModelQuery,
  type PerspectiveProxy,
  SHACLFlow,
} from '@coasys/ad4m';
import type {
  AgentQuery,
  ApprovalsRequirement,
  DatasetHandle,
  EvidenceRequirement,
  Move,
  MoveResult,
  Requirement,
  WorkflowCapabilities,
  WorkflowDefinition,
  WorkflowItem,
  WorkflowPort,
  WorkflowState,
  WorkflowSummary,
} from '@we/backend-shared';
import {
  allowedMoves,
  approvalsFor,
  evidenceFor,
  isPolicyRefusal,
  isSlotRef,
  trace,
  tracing,
  unwiredSlotOf,
  validateWorkflowDefinition,
} from '@we/backend-shared';
import { checkFlowAction } from '@we/entities';

import { type EngineProposal, ENTRY_STATE, itemOf, openMoves, type Run, runFor, stateOf, stepsOf } from './flowRuns';
import { RDF_TYPE } from './iris';
import { recordMissingMethod } from './missingMethods';
import { coreEntities, predicateOfRelation, relationOfPredicate } from './relationPredicates';
import { rpcStatus } from './rpcStatus';
import { predicateQuestion, watchQuestions } from './schemaWatch';

/** The entities a workflow's records may be: those it names, or any WE declares. */
const recordEntities = (entities: readonly string[]) => (entities.length ? entities : coreEntities());

const proxy = (dataset: DatasetHandle) => dataset as PerspectiveProxy;

/** Where a flow's URIs live: `${namespace}${name}Flow`, which the SDK reads a name back out of. */
export const FLOW_NAMESPACE = 'we://flow/';

/**
 * No `consensus` (see {@link REJECTED_BY}), and no `completion`: the engine moves a run on whichever
 * replica derives it, as votes arrive, so no one ask is the one that completes a move, and nothing can
 * hold the move back until a completion's writes have landed. A definition whose final state calls an
 * operation is refused on install.
 *
 * No `runs` either: the flow engine keeps one run per expression per flow, so it has nowhere to keep a
 * second run on the same record, nor the params an invocation was asked with. An operation needing
 * agreement is refused when its workflow is installed, and `open` rejects.
 */
export const AD4M_WORKFLOW_CAPABILITIES: WorkflowCapabilities = {
  requirements: ['approvals', 'evidence'],
  enforcement: 'peers',
  sealedEvidence: true,
  contention: 'stall',
};

/** The register of flows by name: `ad4m://self has_flow <name>`, and `<name> flow_uri <flow>`. */
const HAS_FLOW = 'ad4m://has_flow';
const FLOW_URI = 'ad4m://flow_uri';
const HAS_STATE = 'ad4m://hasState';
const HAS_TRANSITION = 'ad4m://hasTransition';
const ACCEPTED_BY = 'ad4m://acceptedBy';
/**
 * A vote against a move, and an abstention: WE's own links from a proposal to the voter, signed by the
 * voter, beside the engine's `acceptedBy`. The engine counts accepts alone, so a vote against takes the
 * voter's accept back (`rejectFlowProposal`) and records itself here; a later ask takes these back. A
 * definition this backend installs counts distinct accepts only, so neither moves a record nor stops a
 * move beyond taking the accept back — they are read back so every member sees who said no.
 */
const REJECTED_BY = 'we://flow/rejected_by';
const ABSTAINED_BY = 'we://flow/abstained_by';
/** The engine's name for the record a run is about, substituted where a rule or guard is read. */
const BASE = '$flow.base';
/**
 * The class a rule counts for a slot of an app the space has not wired (`SlotRef`): one no record is
 * ever of, so the engine counts nobody, and the slot reads back by its name. The adapter refuses an ask
 * into such a state before the engine is reached.
 */
const UNWIRED_SLOT_CLASS = 'we://unwired-slot/';

/**
 * Every predicate `SHACLFlow.toLinks` writes, from the engine's own lists — the only links
 * {@link install} will remove.
 *
 * Taken from those lists rather than derived from one definition's links, because a predicate the
 * *old* definition wrote and the new one does not (a hint since cleared) is exactly the kind that must go.
 */
const DEFINITION_PREDICATES: ReadonlySet<string> = new Set([
  ...SHACLFlow.FLOW_LEVEL_PREDICATES,
  ...SHACLFlow.STATE_AND_TRANSITION_PREDICATES,
]);

/**
 * The predicates whose change means a workflow definition changed: WE's register of flows, and every
 * predicate a definition is written with ({@link DEFINITION_PREDICATES}), so an edit that moves only a
 * value inside a definition — a rule, an action, a state's value — is heard too. `rdf:type` is left
 * out: it names every typed link in the space, and each definition write carries other predicates.
 */
export const WATCHED_DEFINITION_PREDICATES: readonly string[] = [HAS_FLOW, FLOW_URI, ...DEFINITION_PREDICATES].filter(
  (predicate) => predicate !== RDF_TYPE,
);

/**
 * The links whose change means something about a run changed before anything settles: a run begun, a
 * proposal made, a vote. A move and a re-derived state are not links; they arrive as
 * `flow-state-changed`. One subscription each, written as the plainest SPARQL there is — the executor
 * decides which diffs re-run a subscription from the predicates named in its text.
 */
const WATCHED_PREDICATES = ['ad4m://flow/base', 'ad4m://flow/to_state', ACCEPTED_BY, REJECTED_BY, ABSTAINED_BY];

/** How long a watch with nobody listening lingers, for a watcher that is about to come straight back. */
const WATCH_GRACE_MS = 1500;
/** How long a burst of changes is gathered before the dataset is re-read once for all of it. */
const REREAD_DEBOUNCE_MS = 60;
/** How long a definition read back from the dataset is trusted before it is read again. */
const DEFINITION_TTL_MS = 10_000;

// ─── Definition ────────────────────────────────────────────────────────────────

/** Conditions in a fixed order, because the engine compares rules and guards by their text. */
const sortedWhere = (where: Record<string, string | number | boolean>) =>
  Object.fromEntries(
    Object.keys(where)
      .sort()
      .map((key) => [key, where[key]]),
  );

/**
 * A state's rule, in the engine's shape — or nothing, where the engine's own default (one vote,
 * from anybody) already says it.
 *
 * Built key by key in a fixed order, `where` sorted, because the engine compares rules by their
 * text: two installs of one definition must write the same bytes or the second looks like a rival
 * rule rather than the same one.
 */
function ruleFor(state: WorkflowState): Record<string, unknown> | undefined {
  const { count, from } = approvalsFor(state);
  if (count === 1 && !from) return undefined;
  const rule: Record<string, unknown> = { n: count };
  if (isSlotRef(from)) {
    rule.fromRole = { className: `${UNWIRED_SLOT_CLASS}${from.slot}`, where: {}, didProperty: '' };
  } else if (from) {
    /*
      `from.revokedBy` is not written: the engine's role query has no way to say "unless another record
      names this one", so a revoked role grant still counts toward a move on this backend, and a
      definition read back has no `revokedBy`. The engine's only un-grant is its own tombstone on a
      flow-produced grant, which WE's revocations are not.
    */
    const where: Record<string, string | number | boolean> = { ...(from.where ?? {}) };
    if (from.recordField) where[from.recordField] = BASE;
    rule.fromRole = { className: from.entity, where: sortedWhere(where), didProperty: from.agentField };
  }
  return rule;
}

/**
 * An evidence requirement as the engine's guard. Keys in a fixed order, for {@link ruleFor}'s reason.
 */
function guardQuery(evidence: EvidenceRequirement, entities: readonly string[]): ModelQuery {
  const where: Record<string, string | number | boolean> = { ...(evidence.where ?? {}) };
  if (evidence.via && 'field' in evidence.via) where[evidence.via.field] = BASE;
  const query: ModelQuery = { className: evidence.entity };
  if (Object.keys(where).length) query.where = sortedWhere(where);
  const min = evidence.min ?? 1;
  if (min !== 1 || evidence.max !== undefined)
    query.count = { min, ...(evidence.max !== undefined ? { max: evidence.max } : {}) };
  if (evidence.via && 'relation' in evidence.via)
    query.linkedTo = {
      via: predicateOfRelation(evidence.via.relation, undefined, recordEntities(entities)),
      to: 'base',
    };
  return query;
}

export function toShaclFlow(definition: WorkflowDefinition): SHACLFlow {
  const flow = new SHACLFlow(definition.name, FLOW_NAMESPACE);
  flow.inputTypes = [...definition.entities];
  if (definition.hint) flow.interpretationHint = definition.hint;
  // The entry comes first: the engine starts every run in the lowest value.
  flow.addState({ name: ENTRY_STATE, value: 0 });
  definition.states.forEach((state, index) => {
    const rule = ruleFor(state);
    const guards = evidenceFor(state).map((evidence) => guardQuery(evidence, definition.entities));
    flow.addState({
      name: state.name,
      value: index + 1,
      ...(state.hint ? { interpretationHint: state.hint } : {}),
      ...(rule ? { consensusRule: rule as never } : {}),
      ...(guards.length ? { requires: guards } : {}),
    });
  });
  // From the entry into every state, on one ask from anybody: the move that places a record where it
  // already stands. A state's own rules still apply to entering it, from here as from anywhere.
  for (const state of definition.states) {
    flow.addTransition({ actionName: state.name, fromState: ENTRY_STATE, toState: state.name, actions: [] });
  }
  for (const transition of definition.transitions) {
    flow.addTransition({
      actionName: transition.name ?? transition.to,
      fromState: transition.from,
      toState: transition.to,
      actions: [],
    });
  }
  return flow;
}

/** The record a rule's `where` ties to the run, and the rest of the conditions. */
function splitBase(where: Record<string, unknown> | undefined) {
  let field: string | undefined;
  const rest: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(where ?? {})) {
    if (value === BASE) field = key;
    else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') rest[key] = value;
  }
  return { field, rest };
}

/**
 * A `SHACLFlow` as the contract's workflow — {@link toShaclFlow} backwards. What the contract cannot
 * hold is dropped; whether anything was is what {@link isEditable} answers.
 */
export function fromShaclFlow(flow: SHACLFlow): WorkflowDefinition {
  const entities = flow.inputTypes.filter((t) => t !== 'any');
  const states: WorkflowState[] = [...flow.states]
    .filter((s) => s.name !== ENTRY_STATE)
    .sort((a, b) => a.value - b.value)
    .map((state) => {
      const requires: Requirement[] = [];
      const rule = state.consensusRule ?? flow.consensusRule;
      if (rule && (rule.n > 1 || rule.fromRole)) {
        const approvals: ApprovalsRequirement = { kind: 'approvals', count: rule.n };
        if (rule.fromRole?.className.startsWith(UNWIRED_SLOT_CLASS)) {
          approvals.from = { slot: rule.fromRole.className.slice(UNWIRED_SLOT_CLASS.length) };
        } else if (rule.fromRole) {
          const { field, rest } = splitBase(rule.fromRole.where);
          const from: AgentQuery = { entity: rule.fromRole.className, agentField: rule.fromRole.didProperty ?? '' };
          if (Object.keys(rest).length) from.where = rest;
          if (field) from.recordField = field;
          approvals.from = from;
        }
        requires.push(approvals);
      }
      for (const query of state.requires ?? []) {
        const { field, rest } = splitBase(query.where);
        const evidence: EvidenceRequirement = { kind: 'evidence', entity: query.className };
        if (Object.keys(rest).length) evidence.where = rest;
        if (query.count?.min !== undefined && query.count.min !== 1) evidence.min = query.count.min;
        if (query.count?.max !== undefined) evidence.max = query.count.max;
        const relation =
          typeof query.linkedTo === 'object'
            ? relationOfPredicate(query.linkedTo.via, recordEntities(entities))
            : undefined;
        if (relation) evidence.via = { relation };
        else if (field) evidence.via = { field };
        requires.push(evidence);
      }
      return {
        name: state.name,
        ...(requires.length ? { requires } : {}),
        ...(state.interpretationHint ? { hint: state.interpretationHint } : {}),
      };
    });
  const transitions = flow.transitions
    .filter((t) => t.fromState !== ENTRY_STATE)
    .map((t) => ({
      from: t.fromState,
      to: t.toState,
      ...(t.actionName && t.actionName !== t.toState ? { name: t.actionName } : {}),
    }));
  return {
    name: flow.name,
    entities,
    states,
    transitions,
    ...(flow.interpretationHint ? { hint: flow.interpretationHint } : {}),
  };
}

/**
 * Whether a stored flow says exactly what the contract can hold: read back and written again, it
 * comes out link for link the same. A flow another app wrote — with actions, outputs, a semantic
 * check, a namespace of its own, a guard tied in a way the contract has no word for — does not, and
 * saving it from WE would quietly drop the rest.
 */
export function isEditable(flow: SHACLFlow): boolean {
  let again: SHACLFlow;
  try {
    again = toShaclFlow(fromShaclFlow(flow));
  } catch {
    return false;
  }
  const keys = (f: SHACLFlow) => new Set(f.toLinks().map(keyOf));
  const a = keys(flow);
  const b = keys(again);
  return a.size === b.size && [...a].every((key) => b.has(key));
}

/** What `addFlow` writes beside the definition: the dataset's register of flows by name. */
function registrationLinks(name: string, flowUri: string): Link[] {
  const literal = Literal.from(name).toUrl();
  return [
    new Link({ source: 'ad4m://self', predicate: HAS_FLOW, target: literal }),
    new Link({ source: literal, predicate: FLOW_URI, target: flowUri }),
  ];
}

/**
 * A link's identity for comparison. Literal targets are compared decoded: a literal can come back
 * from the store in a different percent-encoding than it went in, and treating that as a difference
 * would rewrite the whole definition on every install.
 */
function keyOf(link: { source: string; predicate?: string; target: string }): string {
  let target = link.target;
  if (target.startsWith('literal:')) {
    try {
      target = decodeURIComponent(target);
    } catch {
      // Not percent-encoded after all; compare as stored.
    }
  }
  return `${link.source}\u0000${link.predicate ?? ''}\u0000${target}`;
}

/**
 * What the dataset holds of one flow's definition and its entry in the register: the flow's own
 * links, those of every state and transition it names (or `also` names), and every URI its name maps
 * to.
 */
async function heldDefinition(perspective: PerspectiveProxy, name: string, flowUri: string, also: Link[] = []) {
  const own = await perspective.get(new LinkQuery({ source: flowUri }));
  const children = new Set<string>();
  for (const link of [...own.map((l) => l.data), ...also]) {
    if (link.predicate === HAS_STATE || link.predicate === HAS_TRANSITION) children.add(link.target);
  }
  const childLinks = (
    await Promise.all([...children].map((child) => perspective.get(new LinkQuery({ source: child }))))
  ).flat();
  const [entry, mapping] = registrationLinks(name, flowUri);
  const [entries, mappings] = await Promise.all([
    perspective.get(new LinkQuery({ source: entry.source, predicate: entry.predicate })),
    perspective.get(new LinkQuery({ source: mapping.source, predicate: mapping.predicate })),
  ]);
  return [
    ...[...own, ...childLinks].filter((l) => DEFINITION_PREDICATES.has(l.data.predicate ?? '')),
    // The register lists every flow in the dataset; only this name's entry is ours to judge.
    ...entries.filter((l) => keyOf(l.data) === keyOf(entry)),
    // Every URI this name maps to: one pointing anywhere else is stale and goes.
    ...mappings,
  ];
}

/** The flow's name, on its own node: how the engine knows a flow by name without the register. */
const FLOW_NAME = 'ad4m://flowName';

/** Two link targets as `keyOf` compares them: literals decoded. */
const sameTarget = (a: string, b: string) => keyOf({ source: '', target: a }) === keyOf({ source: '', target: b });

/**
 * A flow of this name the dataset holds at another URI, written some other way (by hand, or by an
 * app with another namespace): the URI, or undefined.
 *
 * Installing beside it would leave two definitions of one name. WE follows the name register and
 * would read the new one, but the engine finds flows by type, so it keeps both, refuses the bare
 * name as ambiguous, and leaves the other's runs on the other. So such a flow is refused rather than
 * replaced: adopting it would rewrite a live flow and move its runs, which is a migration. A register
 * entry pointing at a URI that holds no flow is only stale, and is replaced as before.
 */
async function heldElsewhere(
  perspective: PerspectiveProxy,
  name: string,
  flowUri: string,
): Promise<string | undefined> {
  const [, mapping] = registrationLinks(name, flowUri);
  const [mappings, named] = await Promise.all([
    perspective.get(new LinkQuery({ source: mapping.source, predicate: mapping.predicate })),
    perspective.get(new LinkQuery({ predicate: FLOW_NAME })),
  ]);
  const candidates = new Set([
    ...mappings.map((l) => l.data.target),
    ...named.filter((l) => sameTarget(l.data.target, Literal.from(name).toUrl())).map((l) => l.data.source),
  ]);
  candidates.delete(flowUri);
  for (const uri of candidates) {
    const types = await perspective.get(new LinkQuery({ source: uri, predicate: RDF_TYPE }));
    if (types.some((l) => l.data.target === 'ad4m://Flow')) return uri;
  }
  return undefined;
}

// ─── Reading runs ─────────────────────────────────────────────────────────────

/** A DID as a link target: raw, or as the string literal the SDK's setters write. */
function didOf(target: string): string {
  if (!target.startsWith('literal:')) return target;
  try {
    const value: unknown = Literal.fromUrl(target).get();
    return typeof value === 'string' ? value : target;
  } catch {
    return target;
  }
}

const millisOf = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return undefined;
};

const runOf = (instance: FlowInstance): Run => {
  const startedAt = instance.startedAtMillis ?? millisOf((instance.record as { createdAt?: unknown }).createdAt);
  return {
    id: instance.uri,
    subject: instance.subject,
    state: instance.currentStateName ?? '',
    ...(startedAt !== undefined ? { startedAt } : {}),
  };
};

/**
 * Every run of a flow, or of one record in it. `FlowInstance` and `FlowTransitionProposal` are the
 * executor's classes: it stores each before its first instance, and a query of one it has not stored
 * yet answers with no instances. WE never registers them.
 */
async function readRuns(perspective: PerspectiveProxy, flowName: string, subject?: string): Promise<Run[]> {
  const instances = await FlowInstance.findAll(perspective, subject ? { flowName, subject } : { flowName });
  return instances.map(runOf);
}

/** The most runs one `flowFired` call may ask about; the executor answers 400 above it. */
export const FLOW_FIRED_BATCH = 200;

/**
 * The ids of every proposal that settled a move on any of these runs, as this agent's executor
 * recorded them: one `flowFired` call per {@link FLOW_FIRED_BATCH} runs, rather than one per run.
 */
export async function readFired(
  perspective: Pick<PerspectiveProxy, 'flowFired'>,
  runs: readonly string[],
): Promise<Set<string>> {
  const batches: string[][] = [];
  for (let at = 0; at < runs.length; at += FLOW_FIRED_BATCH) batches.push(runs.slice(at, at + FLOW_FIRED_BATCH));
  const answers = await Promise.all(batches.map((batch) => perspective.flowFired(batch)));
  return new Set(answers.flat().flatMap((entry) => entry.fired));
}

/**
 * Every proposal on these runs, with its voters, whether it settled a move, and its evidence.
 * Exported for its tests; the port is the way in.
 */
export async function readProposals(perspective: PerspectiveProxy, runs: readonly Run[]): Promise<EngineProposal[]> {
  if (!runs.length) return [];
  const runIds = new Set(runs.map((run) => run.id));
  const rows = await FlowTransitionProposal.findAll(perspective);
  const mine = rows.filter((row) => runIds.has(row.flowInstance));
  if (!mine.length) return [];

  // One read for every vote at once, and one for what settled on every run with proposals — the
  // executor keeps settled proposals per agent, so there is no link to read instead.
  const runsWithProposals = [...new Set(mine.map((row) => row.flowInstance))];
  const [votes, fired, against, abstained] = await Promise.all([
    perspective.get(new LinkQuery({ predicate: ACCEPTED_BY })),
    readFired(perspective, runsWithProposals),
    perspective.get(new LinkQuery({ predicate: REJECTED_BY })),
    perspective.get(new LinkQuery({ predicate: ABSTAINED_BY })),
  ]);
  // Votes against and abstentions, each counting only when its voter signed it, as an accept does.
  const signedBy = (links: typeof votes) => {
    const out = new Map<string, string[]>();
    for (const link of links) {
      const voter = didOf(link.data.target);
      if (link.author !== voter || (link.proof as { valid?: boolean } | undefined)?.valid === false) continue;
      const list = out.get(link.data.source) ?? [];
      if (!list.includes(voter)) list.push(voter);
      out.set(link.data.source, list);
    }
    return out;
  };
  const rejectersOf = signedBy(against);
  const abstainersOf = signedBy(abstained);
  const votersOf = new Map<string, string[]>();
  for (const vote of votes) {
    const voter = didOf(vote.data.target);
    // A vote counts only when its voter signed it — see the module docblock.
    if (vote.author !== voter) continue;
    if ((vote.proof as { valid?: boolean } | undefined)?.valid === false) continue;
    const list = votersOf.get(vote.data.source) ?? [];
    if (!list.includes(voter)) list.push(voter);
    votersOf.set(vote.data.source, list);
  }

  return mine.map((row) => {
    const proposedAt = millisOf((row as { createdAt?: unknown }).createdAt);
    return {
      id: row.id,
      run: row.flowInstance,
      from: row.fromState,
      to: row.toState,
      proposer: row.proposer,
      voters: [row.proposer, ...(votersOf.get(row.id) ?? []).filter((did) => did !== row.proposer)],
      ...(rejectersOf.get(row.id) ? { rejecters: rejectersOf.get(row.id) } : {}),
      ...(abstainersOf.get(row.id) ? { abstainers: abstainersOf.get(row.id) } : {}),
      ...(row.rationale ? { rationale: row.rationale } : {}),
      ...(proposedAt !== undefined ? { proposedAt } : {}),
      settled: fired.has(row.id),
      evidence: [...(row.evidence ?? [])],
    };
  });
}

// ─── Moves ────────────────────────────────────────────────────────────────────

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The SDK throws strings in places; the contract rejects with errors. */
const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * The refusal the executor sent, or `undefined` when the error is not one. A refusal is a rejection
 * with status 409 whose `data` is a `FlowRefusal`; a real failure has status 500 and no `data`. Read
 * from the error's shape, never with `instanceof RpcError` (see {@link rpcStatus}).
 */
const refusalOf = (error: unknown): FlowRefusal | undefined => {
  if (rpcStatus(error) !== 409) return undefined;
  const data = (error as { data?: unknown }).data;
  return typeof (data as { kind?: unknown } | null | undefined)?.kind === 'string' ? (data as FlowRefusal) : undefined;
};

/** The call outlived the caller's patience; the executor may well still be doing it. */
const timedOut = (error: unknown) => /timed out|timeout/i.test(messageOf(error));

/** An engine state as the contract says it. */
const shown = (state: string | undefined): string | null => (state && state !== ENTRY_STATE ? state : null);

/**
 * What a refused or timed-out move amounts to, read from the engine's typed refusal — or `undefined`
 * for an error that is not one of these, which the caller rethrows. Only the refusals that plainly
 * match a {@link MoveResult} are read; any other kind is rethrown. `state` is where the record was last
 * known to stand, for a refusal that does not say.
 */
export function moveRefusal(error: unknown, to: string, state: string | null): MoveResult | undefined {
  const refusal = refusalOf(error);
  switch (refusal?.kind) {
    // Refused because the record is already there: what the caller saw was behind.
    case 'not-reachable':
      return refusal.from === to
        ? { outcome: 'moved', state: to, moves: [] }
        : { outcome: 'refused', reason: 'not-allowed', state: shown(refusal.from) };
    case 'guard-unmet':
      return { outcome: 'refused', reason: 'unmet', state };
    case 'contested':
      return { outcome: 'stalled', state };
  }
  if (timedOut(error)) return { outcome: 'pending' };
  return undefined;
}

/**
 * Time one step under the `workflows` trace scope — `localStorage.setItem('we:trace', 'workflows')`.
 *
 * Kept rather than added for one investigation: a move that takes twenty seconds is several calls
 * (find the run, propose, re-read), and only the timing of each says whether the time is spent in
 * the executor or around it. Free when tracing is off — one check, and the call runs untouched.
 */
async function timed<T>(event: string, detail: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  if (!tracing()) return run();
  const started = performance.now();
  try {
    const result = await run();
    trace('workflows', event, { ...detail, ms: Math.round(performance.now() - started) });
    return result;
  } catch (error) {
    trace('workflows', `${event}:error`, {
      ...detail,
      ms: Math.round(performance.now() - started),
      error: asError(error).message,
    });
    throw error;
  }
}

// ─── Watching ─────────────────────────────────────────────────────────────────

interface Watch {
  listeners: Set<() => void>;
  started: Promise<Array<{ dispose(): void }>>;
  idle?: ReturnType<typeof setTimeout>;
}

// ─── The port ─────────────────────────────────────────────────────────────────

export function createAd4mWorkflowPort(selfId: () => string | undefined = () => undefined): WorkflowPort {
  /** One set of subscriptions per perspective, shared by every watcher of it. */
  const watches = new Map<PerspectiveProxy, Watch>();
  /** Definitions read back, per perspective and name, until they are written or grow old. */
  const definitions = new WeakMap<PerspectiveProxy, Map<string, { at: number; flow: Promise<SHACLFlow | null> }>>();

  /** Tell every watcher of a perspective to re-read — after a write of our own, which a cache may lag. */
  const poke = (perspective: PerspectiveProxy) => {
    for (const listener of [...(watches.get(perspective)?.listeners ?? [])]) listener();
  };

  const forget = (perspective: PerspectiveProxy, name: string) => definitions.get(perspective)?.delete(name);

  /** Another member changed what the space holds: no flow read before it is still the one it holds. */
  const forgetAll = (perspective: PerspectiveProxy) => definitions.delete(perspective);

  /** A flow as the dataset holds it, read at most once every {@link DEFINITION_TTL_MS}. */
  function stored(perspective: PerspectiveProxy, name: string): Promise<SHACLFlow | null> {
    let byName = definitions.get(perspective);
    if (!byName) {
      byName = new Map();
      definitions.set(perspective, byName);
    }
    const cached = byName.get(name);
    if (cached && Date.now() - cached.at < DEFINITION_TTL_MS) return cached.flow;
    const flow = perspective.getFlow(name).catch((error: unknown) => {
      byName.delete(name);
      throw error;
    });
    byName.set(name, { at: Date.now(), flow });
    return flow;
  }

  async function installed(perspective: PerspectiveProxy, name: string): Promise<SHACLFlow> {
    const flow = await stored(perspective, name);
    if (!flow) throw new Error(`workflows: workflow "${name}" is not installed`);
    return flow;
  }

  /** What entering a state takes, for reading whether two waiting moves have stalled. */
  const needsIn = (flow: SHACLFlow) => (to: string) => {
    const state = flow.states.find((s) => s.name === to);
    const rule = state?.consensusRule ?? flow.consensusRule;
    return { count: Math.max(1, rule?.n ?? 1), restricted: Boolean(rule?.fromRole) };
  };

  /** The state a record placed into a flow starts in: where the caller says, or the first real one. */
  const placeAt = (flow: SHACLFlow, wanted: string | undefined) => {
    const states = flow.states.filter((s) => s.name !== ENTRY_STATE).sort((a, b) => a.value - b.value);
    return wanted && states.some((s) => s.name === wanted) ? wanted : states[0]?.name;
  };

  /** The record's run, or `undefined` when it has none. */
  async function findRun(perspective: PerspectiveProxy, flowName: string, subject: string): Promise<Run | undefined> {
    return runFor(await timed('run:find', { subject }, () => readRuns(perspective, flowName, subject)), subject);
  }

  /** Start a run for a record that has none. */
  async function startRun(perspective: PerspectiveProxy, flowName: string, subject: string): Promise<Run> {
    const started = await timed('run:start', { subject }, () => FlowInstance.start(perspective, flowName, subject));
    poke(perspective);
    return runOf(started);
  }

  /** The record types a flow takes, where a check looks for the record going through it. */
  const entitiesOf = (flow: SHACLFlow) => flow.inputTypes.filter((t) => t !== 'any');

  /**
   * Place a run that stands at the entry — or has not been derived here, which may or may not be past
   * it. Asking for the entry move is harmless either way: a run already past it refuses the move and
   * names where it stands. Resolves with where the run stands after.
   */
  async function place(perspective: PerspectiveProxy, flow: SHACLFlow, run: Run, at: string | undefined) {
    const known = stateOf(run);
    if (known !== null || !flow.states.some((s) => s.name === ENTRY_STATE)) return known ?? shown(run.state);
    const into = placeAt(flow, at);
    if (!into) return null;
    try {
      const result = await timed('place', { run: run.id, into }, () => perspective.proposeFlowTransition(run.id, into));
      return shown(result.derivedState);
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal?.kind !== 'not-reachable') throw error;
      return shown(refusal.from);
    }
  }

  /** The caller's own votes against and abstentions on these proposals, as links. */
  async function ownOtherVotes(perspective: PerspectiveProxy, proposals: readonly string[], me: string) {
    if (!proposals.length) return [];
    const ids = new Set(proposals);
    const links = (
      await Promise.all([REJECTED_BY, ABSTAINED_BY].map((predicate) => perspective.get(new LinkQuery({ predicate }))))
    ).flat();
    return links.filter((link) => ids.has(link.data.source) && didOf(link.data.target) === me && link.author === me);
  }

  /** Who has asked for a run's waiting move, for a move that is still short. */
  async function approversOn(perspective: PerspectiveProxy, run: Run, state: string | null, to: string) {
    const proposals = await readProposals(perspective, [run]);
    const open = openMoves(proposals, { ...run, state: state ?? run.state });
    return open.find((move) => move.to === to)?.approvers ?? [];
  }

  async function toMoveResult(
    perspective: PerspectiveProxy,
    run: Run,
    to: string,
    result: Ad4mFlowProposeResult,
  ): Promise<MoveResult> {
    const state = shown(result.derivedState);
    if (result.contested) return { outcome: 'stalled', state };
    if (result.outcomes.length) {
      const outcomes = result.outcomes.filter((outcome) => outcome.fromState !== ENTRY_STATE);
      // What the engine answers does not say what a move was made on; its proposal does.
      const steps = outcomes.length ? stepsOf(await readProposals(perspective, [run]), run) : [];
      const moves: Move[] = outcomes.map((outcome) => ({
        from: outcome.fromState,
        to: outcome.toState,
        approvers: [...outcome.voters],
        evidence:
          steps.filter((step) => step.from === outcome.fromState && step.to === outcome.toState).at(-1)?.evidence ?? [],
      }));
      return { outcome: 'moved', state: state ?? to, moves };
    }
    return {
      outcome: 'waiting',
      state,
      to,
      approved: result.recordedVote,
      approvers: await approversOn(perspective, run, state, to),
    };
  }

  async function subscribe(perspective: PerspectiveProxy, onChange: () => void): Promise<() => void> {
    let watch = watches.get(perspective);
    if (!watch) {
      const listeners = new Set<() => void>();
      const notify = (cause: string) => {
        trace('workflows', 'changed', { cause });
        for (const listener of [...listeners]) listener();
      };
      // Everything opened so far, so a failure can let go of what did open.
      const opened: { dispose(): void }[] = [];
      const releaseOpened = () => {
        for (const sub of opened.splice(0)) {
          try {
            sub.dispose();
          } catch (error) {
            console.warn('workflows: could not release a watch that failed to open', error);
          }
        }
      };
      let started: Promise<{ dispose(): void }[]>;
      try {
        // Every flow on the perspective at once, and only this agent's: the executor delivers a
        // state change to the sockets of the agent whose pass derived it.
        const listener = { dispose: perspective.onFlowStateChanged(() => notify('flow-state-changed')) };
        opened.push(listener);
        started = Promise.all([
          ...WATCHED_PREDICATES.map((predicate) => {
            const live = perspective.liveSparql(`SELECT ?s ?o WHERE { ?s <${predicate}> ?o }`);
            opened.push(live);
            // The first snapshot is the rows as they are now, not a change; a failed open is no change either.
            live.subscribe((snapshot) => {
              if (snapshot.status === 'ready' && !snapshot.initial) notify(predicate);
            });
            return live.first.then(() => live);
          }),
          Promise.resolve(listener),
        ]);
      } catch (error) {
        releaseOpened();
        throw error;
      }
      const created: Watch = { listeners, started };
      watches.set(perspective, created);
      // A watch that never started holds nothing: what did open is let go, and the next caller asks again.
      started.catch(() => {
        releaseOpened();
        if (watches.get(perspective) === created) watches.delete(perspective);
      });
      watch = created;
    }
    const shared = watch;
    clearTimeout(shared.idle);
    shared.idle = undefined;
    shared.listeners.add(onChange);
    try {
      await shared.started;
    } catch (error) {
      shared.listeners.delete(onChange);
      throw error;
    }
    return () => {
      if (!shared.listeners.delete(onChange) || shared.listeners.size) return;
      clearTimeout(shared.idle);
      // Disposed after a grace period rather than at once: the executor shares one subscription
      // between identical queries, and a dispose racing a fresh subscribe would end that one too.
      shared.idle = setTimeout(() => {
        if (shared.listeners.size) return;
        if (watches.get(perspective) === shared) watches.delete(perspective);
        void shared.started.then(
          (subs) => subs.forEach((sub) => sub.dispose()),
          () => {},
        );
      }, WATCH_GRACE_MS);
    };
  }

  /** Every record going through a workflow, as the contract reads them. */
  async function readItems(perspective: PerspectiveProxy, flowName: string): Promise<WorkflowItem[]> {
    const [flow, runs] = await Promise.all([stored(perspective, flowName), readRuns(perspective, flowName)]);
    // Not installed (yet): a member can watch before whoever administers the space has written it.
    if (!flow) return [];
    const proposals = await readProposals(perspective, runs);
    const needs = needsIn(flow);
    const subjects = [...new Set(runs.map((run) => run.subject))];
    return subjects.map((subject) => itemOf(runFor(runs, subject)!, proposals, needs));
  }

  return {
    capabilities: AD4M_WORKFLOW_CAPABILITIES,

    async install(dataset, definition) {
      const problems = validateWorkflowDefinition(definition, AD4M_WORKFLOW_CAPABILITIES);
      if (problems.length) throw new Error(`workflows: ${problems.join(' ')}`);
      const perspective = proxy(dataset);
      const flow = toShaclFlow(definition);
      const other = await heldElsewhere(perspective, flow.name, flow.flowUri);
      if (other)
        throw new Error(
          `workflows: this space already has a workflow named "${flow.name}", written another way (${other}). Remove it before installing this one, or the space will hold two.`,
        );
      const desired = [...flow.toLinks(), ...registrationLinks(flow.name, flow.flowUri)];
      const desiredKeys = new Set(desired.map(keyOf));
      const held = await heldDefinition(perspective, flow.name, flow.flowUri, desired);
      const heldKeys = new Set(held.map((l) => keyOf(l.data)));

      const stale = held.filter((l) => !desiredKeys.has(keyOf(l.data)));
      const missing = desired.filter((l) => !heldKeys.has(keyOf(l)));
      trace('workflows', 'install', { workflow: definition.name, removing: stale.length, adding: missing.length });
      forget(perspective, definition.name);
      if (!stale.length && !missing.length) return;
      // Removed first: for as long as an old rule and its replacement sit side by side, the engine
      // refuses to move anything into that state.
      if (stale.length) await perspective.removeLinks(stale);
      if (missing.length) await perspective.addLinks(missing);
    },

    async list(dataset) {
      const perspective = proxy(dataset);
      const names = await perspective.sdnaFlows();
      const summaries = await Promise.all(
        [...new Set(names)].map(async (name): Promise<WorkflowSummary | null> => {
          const flow = await stored(perspective, name);
          if (!flow) return null;
          const runs = await readRuns(perspective, name);
          return { name, editable: isEditable(flow), records: new Set(runs.map((r) => r.subject)).size };
        }),
      );
      return summaries.filter((s): s is WorkflowSummary => s !== null);
    },

    async read(dataset, name) {
      const flow = await stored(proxy(dataset), name);
      return flow ? fromShaclFlow(flow) : null;
    },

    async remove(dataset, name) {
      const perspective = proxy(dataset);
      const flow = await stored(perspective, name);
      if (!flow) return;
      const records = new Set((await readRuns(perspective, name)).map((r) => r.subject)).size;
      if (records) throw new Error(`workflows: "${name}" still has ${records} record(s) going through it`);
      const held = await heldDefinition(perspective, name, flow.flowUri);
      forget(perspective, name);
      if (held.length) await perspective.removeLinks(held);
      poke(perspective);
    },

    async start(dataset, flowName, record, opts) {
      const perspective = proxy(dataset);
      try {
        const flow = await installed(perspective, flowName);
        const found = await findRun(perspective, flowName, record);
        if (!found) {
          const entities = entitiesOf(flow);
          await checkFlowAction({ dataset, workflow: flowName, verb: 'start', id: record, entities });
        }
        const run = found ?? (await startRun(perspective, flowName, record));
        const state = await place(perspective, flow, run, opts?.at);
        poke(perspective);
        return {
          record,
          state,
          ...(run.startedAt !== undefined ? { since: run.startedAt } : {}),
          waiting: [],
          stalled: false,
        };
      } catch (error) {
        recordMissingMethod(error);
        throw asError(error);
      }
    },

    async move(dataset, flowName, record, to, opts) {
      const perspective = proxy(dataset);
      let state: string | null = null;
      try {
        const flow = await installed(perspective, flowName);
        const found = await findRun(perspective, flowName, record);
        /*
          Judged before anything is written: the entry, for a record with no run, and the ask, unless
          the record already stands where it is asked to go. An ask is a vote when somebody else has
          asked for this move already, and a proposal when nobody has — which takes a read of the
          run's waiting moves.
        */
        try {
          const asked = { dataset, workflow: flowName, id: record, entities: entitiesOf(flow) };
          if (!found) await checkFlowAction({ ...asked, verb: 'start' });
          const standing = found ? stateOf(found) : (placeAt(flow, opts?.from) ?? null);
          if (standing !== to) {
            const me = selfId();
            const others = found ? (await approversOn(perspective, found, standing, to)).some((a) => a !== me) : false;
            await checkFlowAction({ ...asked, verb: others ? 'vote' : 'propose', to });
          }
        } catch (error) {
          if (!isPolicyRefusal(error)) throw error;
          const { refusal } = error;
          return { outcome: 'refused', reason: refusal.reason, refusal, state: found ? stateOf(found) : null };
        }
        const run = found ?? (await startRun(perspective, flowName, record));
        state = await place(perspective, flow, run, opts?.from);
        if (state === to) {
          poke(perspective);
          return { outcome: 'moved', state: to, moves: [] };
        }
        // A move the workflow has, into a state counting a slot this space has not wired: nobody's ask
        // could count, so none is written. A move it does not have is the engine's to refuse.
        const definition = fromShaclFlow(flow);
        const slot = unwiredSlotOf(definition.states.find((s) => s.name === to));
        if (slot !== undefined && allowedMoves(definition, state).includes(to)) {
          poke(perspective);
          return { outcome: 'refused', reason: 'unwired', slot, state };
        }
        // An ask is the caller's last vote: a vote against the move, or an abstention, gives way to it.
        const me = selfId();
        if (me) {
          const open = openMoves(await readProposals(perspective, [run]), { ...run, state: state ?? run.state });
          const earlier = await ownOtherVotes(perspective, open.find((m) => m.to === to)?.proposals ?? [], me);
          if (earlier.length) await perspective.removeLinks(earlier);
        }
        const result = await timed('propose', { run: run.id, to }, () =>
          perspective.proposeFlowTransition(run.id, to, opts?.note),
        );
        poke(perspective);
        return await toMoveResult(perspective, run, to, result);
      } catch (error) {
        const refusal = moveRefusal(error, to, state);
        if (refusal) return refusal;
        recordMissingMethod(error);
        throw asError(error);
      }
    },

    async vote(dataset, flowName, record, to, value) {
      const perspective = proxy(dataset);
      const me = selfId();
      if (!me) throw new Error('workflows: no agent is signed in');
      try {
        const flow = await installed(perspective, flowName);
        const run = await findRun(perspective, flowName, record);
        const state = run ? stateOf(run) : null;
        try {
          await checkFlowAction({
            dataset,
            workflow: flowName,
            verb: 'vote',
            to,
            id: record,
            entities: entitiesOf(flow),
          });
        } catch (error) {
          if (!isPolicyRefusal(error)) throw error;
          const { refusal } = error;
          return { outcome: 'refused', reason: refusal.reason, refusal, state };
        }
        if (!run) return { outcome: 'refused', reason: 'not-asked', state };
        const proposals = await readProposals(perspective, [run]);
        const open = openMoves(proposals, run).find((move) => move.to === to);
        if (!open) return { outcome: 'refused', reason: 'not-asked', state };
        // The caller's accept goes, as a withdrawal takes it; then the vote is recorded on the first proposal.
        for (const id of open.proposals) {
          if (!proposals.find((p) => p.id === id)?.voters.includes(me)) continue;
          await timed('withdraw', { proposal: id }, () => perspective.rejectFlowProposal(id));
        }
        const earlier = await ownOtherVotes(perspective, open.proposals, me);
        if (earlier.length) await perspective.removeLinks(earlier);
        await perspective.addLinks([
          new Link({
            source: open.proposals[0],
            predicate: value === 'reject' ? REJECTED_BY : ABSTAINED_BY,
            target: Literal.from(me).toUrl(),
          }),
        ]);
        poke(perspective);
        return {
          outcome: 'waiting',
          state,
          to,
          approved: false,
          approvers: open.approvers.filter((did) => did !== me),
        };
      } catch (error) {
        recordMissingMethod(error);
        throw asError(error);
      }
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Rejects as the port promises, never throws.
    async open() {
      throw new Error('workflows: this backend cannot open a run apart from a record (the "runs" level)');
    },

    async withdraw(dataset, flowName, record) {
      const perspective = proxy(dataset);
      const me = selfId();
      if (!me) throw new Error('workflows: no agent is signed in');
      const run = runFor(await readRuns(perspective, flowName, record), record);
      if (!run) return 0;
      let withdrawn = 0;
      try {
        // Every proposal of the waiting moves the caller asked on — twins included — and none they
        // did not sign, nor any move that has happened.
        const proposals = await readProposals(perspective, [run]);
        for (const open of openMoves(proposals, run)) {
          // Twin proposals for one move are one ask.
          let asked = false;
          for (const id of open.proposals) {
            if (!proposals.find((p) => p.id === id)?.voters.includes(me)) continue;
            // The engine answers with how many links went; the caller had one vote on the proposal.
            const links = await timed('withdraw', { proposal: id }, () => perspective.rejectFlowProposal(id));
            if (links) asked = true;
          }
          if (asked) withdrawn += 1;
          // Votes against and abstentions are the caller's too.
          const other = await ownOtherVotes(perspective, open.proposals, me);
          if (other.length) {
            await perspective.removeLinks(other);
            withdrawn += other.length;
          }
        }
      } finally {
        if (withdrawn) poke(perspective);
      }
      return withdrawn;
    },

    async watch(dataset, flowName, onChange) {
      const perspective = proxy(dataset);
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let reading = false;
      let again = false;

      // Coalesced: a peer's proposal arrives as several diffs, and a vote re-derives a cache a
      // moment later — one re-read covers the lot. A change arriving mid-read queues exactly one more.
      const reread = async () => {
        if (reading) {
          again = true;
          return;
        }
        reading = true;
        try {
          const items = await timed('read', { workflow: flowName }, () => readItems(perspective, flowName));
          if (!stopped) onChange({ workflow: flowName, items });
        } catch (error) {
          if (!recordMissingMethod(error)) console.warn('workflows: could not read the records of', flowName, error);
        } finally {
          reading = false;
          if (again && !stopped) {
            again = false;
            schedule();
          }
        }
      };
      const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(() => void reread(), REREAD_DEBOUNCE_MS);
      };

      const unsubscribe = await subscribe(perspective, schedule);
      void reread();
      return () => {
        stopped = true;
        clearTimeout(timer);
        unsubscribe();
      };
    },

    // The register of flows, and what each flow's states and transitions say: a workflow another
    // member installed arrives as exactly these links.
    watchDefinitions: (dataset, onChange) =>
      watchQuestions(proxy(dataset), WATCHED_DEFINITION_PREDICATES.map(predicateQuestion), () => {
        // Before the watcher reads, or it is answered from what it read ten seconds ago.
        forgetAll(proxy(dataset));
        onChange();
      }),

    async history(dataset, flowName, record) {
      const perspective = proxy(dataset);
      const run = runFor(await readRuns(perspective, flowName, record), record);
      if (!run) return [];
      return stepsOf(await readProposals(perspective, [run]), run);
    },
  };
}
