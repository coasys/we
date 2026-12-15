/**
 * Every action the viewer could take on a record, each open or closed with the reason — what
 * `canAt()` answers a template, and what `can()` and `why()` read one action of.
 *
 * **The same judgement as the writes.** Nothing here decides anything the write path does not: a
 * record write is judged as `checkEntityWrite` and the write check judge it (append-only first, then
 * the space's policy through {@link refusalFrom}, then the fields only an administrator changes and the
 * states that ask for agreement, through `taskStatusRefusal`), and a workflow action as the engines
 * judge an ask (the entry as `<workflow>.start` for a record not in the workflow yet, then the ask as
 * `propose` or `vote`, then whether the move is one the workflow has, then its evidence). So an
 * action listed open is one whose write is accepted if nothing changes in between, and one listed
 * closed is refused with the reason given — `tests/canAtAgrees.test.ts` holds the two together on
 * the in-memory backend.
 *
 * **From what has already been read.** Everything comes from the record as the template's query
 * holds it, the policy as `spaceSettings.policy` holds it, and where the record stands in each
 * workflow as `workflows.runs` holds it, so asking about every card on a board is a loop over data
 * already on screen, never a read per card. What cannot be judged from that — evidence or who
 * counts toward a move, when the template passed no rows of the kind they count — is said
 * (`unchecked`, `counts.yes: null`) rather than guessed.
 *
 * Pure over what it is given, so a second host can implement it from the catalog's description and
 * the vectors.
 */
import {
  actionOf,
  type AgentQuery,
  allowedBy,
  allowedMoves,
  approvalsFor,
  completionOf,
  consensusHolds,
  consensusOf,
  type ConsensusRule,
  describeRefusal,
  evidenceFor,
  type EvidenceRequirement,
  flowActionOf,
  type FlowVerb,
  isFlowAction,
  isPlainCount,
  isSlotRef,
  POLICY_EDIT,
  type Proposal,
  type Refusal,
  resolveWho,
  unwiredSlotOf,
  type VoteValue,
  type Who,
  whosOf,
  WIRING_EDIT,
  type WorkflowDefinition,
  type WorkflowItem,
  type WorkflowState,
  type WriteKind,
} from '@we/backend-shared';

import { taskStatusRefusal, type TaskStatusWorkflow } from './kernels/taskStatusWrite';
import {
  AGREEMENT_FIELDS,
  judgeable,
  PENDING_WHY,
  policyOfView,
  refusalFrom,
  requestFrom,
  type SpacePolicyView,
  viewerFacts,
} from './spacePolicy';
import { ADMIN_ROLE } from './spaceRoles';

type Row = Record<string, unknown>;

/**
 * What kind of action an entry is: a record write, or a workflow action. `reject` is a vote against a
 * waiting move, which the policy judges as the vote it is (`<workflow>.<to>.vote`).
 */
export type CanKind = WriteKind | FlowVerb | 'reject' | 'install' | 'uninstall' | 'other';

/** One argument the caller adds to an open action's {@link CanSend.args} when it sends it. */
export interface CanParam {
  name: string;
  /** As an operation's params are typed: `string`, `object`, … */
  type: string;
  optional?: boolean;
  /**
   * For an edit's fields: which fields it may change. Empty: any. Otherwise an edit is accepted when the
   * fields it changes keep to at least one rule — only those named in `only`, none of those in `not`.
   */
  rules?: { only?: string[]; not?: string[] }[];
  /**
   * For an edit's fields: changes this edit is refused, each with the reason — a field only an
   * administrator changes (no `value`: any change to it), or a value the field may not be set to
   * directly (`needs-agreement`: the state is entered by asking for the move).
   */
  refused?: { field: string; value?: string; why: string; message: string }[];
}

/** The write an open action is: the action a template invokes, the arguments it is called with first, and what the caller adds. */
export interface CanSend {
  /** `record.update`, `record.delete`, `workflows.start`, `workflows.move`, … */
  invoke: string;
  args: unknown[];
  params: CanParam[];
}

/** One action, open or closed. */
export interface CanEntry {
  /** The action as the policy names it: `TaskBlock.edit`, `review.done.vote`. */
  name: string;
  kind: CanKind;
  /** For a workflow action: the step a move enters, or the workflow a start puts the record into, as the space names them. */
  label?: string;
  relation?: string;
  workflow?: string;
  to?: string;
  /** Open only: what to send. */
  send?: CanSend;
  /**
   * For an ask: whether the viewer's ask counts toward the move (`yes`; null where who counts is not
   * known from what was given), how many counted asks it has (`agreed`; null likewise) and how many it
   * needs.
   */
  counts?: {
    yes: boolean | null;
    agreed: number | null;
    need: number;
    /**
     * For a step whose rule is more than a count (a ratio, a majority, no veto, …): whether the rule
     * holds over the votes so far, or null where who it counts was not given. `need` is then the
     * rule's first count, or 1.
     */
    met?: boolean | null;
  };
  /** For an ask: the viewer has asked for this move already. Asking again is accepted and changes nothing. */
  mine?: boolean;
  /** What could not be judged from what was given, and is judged when the write is made: `evidence`. */
  unchecked?: string[];
  /** Closed or pending: the reason, as the refusing spec names it, and its sentence. */
  why?: string;
  message?: string;
  /** Closed as `unwired`: the app's slot the step counts, which no role in the space fills yet. */
  slot?: string;
  /**
   * For an action on a run opened apart from the record — an invocation of an operation needing
   * agreement, about this record — the run's address, which `send` names in place of the record.
   */
  run?: string;
}

/** The answer for one record, or for the space when no record is named. */
export interface CanAnswer {
  /** The record asked about, or null. */
  at: string | null;
  /** The read status: `loading` while the rules or the record's workflows have not been read. */
  status: { state: 'loading' | 'ready'; why?: string };
  /** Where the record stands in each workflow it is going through. */
  states: { workflow: string; state: string | null; label: string }[];
  /** The actions the viewer may take. */
  actions: CanEntry[];
  /** The actions the viewer may not take, each with why. */
  closed: CanEntry[];
  /** The actions that cannot be judged yet: the rules have not arrived. Not a refusal. */
  pending: CanEntry[];
}

/** What a kind of record is, as far as judging writes to it goes. */
export interface CanRecordType {
  relations: readonly string[];
  /** The kind's class, which decides whether a write to it is governance. Absent: WE's own type of that name. */
  classIri?: string;
  /** Once written, kept as written: never edited or deleted, its relations never changed. */
  appendOnly?: boolean;
}

/** A workflow the record is going through, or could be put into. */
export interface CanWorkflow {
  definition: WorkflowDefinition;
  /** The workflow's name as a person reads it. */
  label?: string;
  /** A step's name as a person reads it. */
  stateLabel?: (state: string) => string;
  /** A record is put into it by a start. False for one a record enters by its first move. */
  startable: boolean;
  /** Where the record stands in it: null when it is not going through it, undefined when that has not been read. */
  item: WorkflowItem | null | undefined;
  /** For one entered by a first move: the step a record not in it yet enters at. Absent: the first. */
  entersAt?: string;
  /**
   * The runs opened apart from records that are about this one: invocations of the operation the
   * workflow is short for ({@link WorkflowDefinition.operation}), each waiting for agreement.
   */
  runs?: readonly WorkflowItem[];
}

/** The agreement the space's states ask for, for a record's state field — see `taskStatusWrite`. */
export interface CanAgreement {
  field: string;
  workflow: TaskStatusWorkflow;
  /** The state the workflow is known to have the record in. */
  agreed?: string;
}

export interface CanFacts {
  view: SpacePolicyView | null | undefined;
  personOf?: (did: string) => string;
  /** Every DID that is the viewer, this device's first: an ask from it is `propose` or `vote` by whether somebody else asked. */
  dids?: readonly string[];
  /** The record, as a query returned it (its `author` the key it was signed with), or null for the space. */
  record: Row | null;
  /** The record's kind. Without it no record write is listed. */
  entity?: string;
  /** What a kind of record is: its relations, whether it is append-only. Undefined for a kind not known. */
  typeOf?: (entity: string) => CanRecordType | undefined;
  /** The workflows the record could be in. Undefined: not read yet. */
  workflows?: readonly CanWorkflow[];
  agreement?: CanAgreement;
  /** Rows of the kinds a move's evidence or approvals count, by kind, as the template's queries hold them. */
  related?: Readonly<Record<string, readonly Row[]>>;
  /** Only these actions, by name, judged whether or not they would be listed. */
  only?: readonly string[];
}

const ENTITY_ACTION = /^([A-Za-z][A-Za-z0-9_]*)\.(?:(create|edit|delete)|([A-Za-z][A-Za-z0-9_]*)\.(add|remove))$/;

/** Words for a reason no policy names: a workflow's own refusals, and pending. */
const FLOW_WORDS: Record<string, string> = {
  'not-allowed': 'It cannot move there from where it is.',
  unmet: 'Not yet — what that step asks for is not there.',
  unwired: 'Not yet — nobody in this space fills the slot that step counts.',
};

const idOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : ((value as { id?: unknown } | null)?.id as string | undefined);
const idsOf = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.map(idOf).filter((id): id is string => Boolean(id)) : undefined;
const matches = (row: Row, where: Record<string, string | number | boolean> | undefined) =>
  !where || Object.entries(where).every(([key, value]) => row[key] === value);

const closedBy = (entry: CanEntry, refusal: Refusal): CanEntry => ({
  ...entry,
  why: refusal.reason,
  message: describeRefusal(refusal),
});
const closedFor = (entry: CanEntry, why: string): CanEntry => ({ ...entry, why, message: FLOW_WORDS[why] ?? why });

/**
 * Every action the viewer could take on `facts.record` — or, with `only`, the actions named — judged
 * as their writes are.
 */
export function canAtFrom(facts: CanFacts): CanAnswer {
  const { view, record } = facts;
  const id = record && typeof record.id === 'string' ? record.id : null;
  const answer: CanAnswer = { at: id, status: { state: 'ready' }, states: [], actions: [], closed: [], pending: [] };
  const loaded = judgeable(view);
  if (!loaded) answer.status = { state: 'loading', why: PENDING_WHY.message };

  const put = (entry: { open?: CanEntry; closed?: CanEntry; pending?: CanEntry }) => {
    if (entry.open) answer.actions.push(entry.open);
    if (entry.closed) answer.closed.push(entry.closed);
    if (entry.pending) answer.pending.push(entry.pending);
  };

  for (const workflow of facts.workflows ?? []) {
    if (workflow.item)
      answer.states.push({
        workflow: workflow.definition.name,
        state: workflow.item.state,
        label: workflow.item.state ? labelOf(workflow, workflow.item.state) : '',
      });
  }

  if (facts.only) {
    for (const name of facts.only) put(judgeNamed(facts, name));
    return answer;
  }

  if (facts.entity && id) {
    const kinds: { kind: WriteKind; relation?: string }[] = [{ kind: 'edit' }, { kind: 'delete' }];
    for (const relation of facts.typeOf?.(facts.entity)?.relations ?? [])
      kinds.push({ kind: 'add', relation }, { kind: 'remove', relation });
    for (const { kind, relation } of kinds) put(judgeWrite(facts, facts.entity, kind, relation));
  }

  if (id && facts.workflows === undefined) {
    answer.status = { state: 'loading', why: "This space's workflows have not arrived yet." };
  }
  for (const workflow of facts.workflows ?? []) {
    if (!id) break;
    if (workflow.item === undefined) {
      answer.status = { state: 'loading', why: "This space's workflows have not arrived yet." };
      continue;
    }
    for (const entry of flowCandidates(facts, workflow)) put(entry);
  }
  return answer;
}

/** One action, named: what `can()` and `why()` ask. */
function judgeNamed(facts: CanFacts, name: string): { open?: CanEntry; closed?: CanEntry; pending?: CanEntry } {
  if (isFlowAction(name)) {
    const parts = name.split('.');
    const verb = parts[parts.length - 1] as FlowVerb;
    const to = parts.length === 3 ? parts[1] : undefined;
    const workflow = facts.workflows?.find((w) => w.definition.name === parts[0]);
    return judgeFlow(facts, parts[0], verb, to, workflow?.item ? workflow : undefined);
  }
  const write = ENTITY_ACTION.exec(name);
  if (write) {
    const [, entity, plain, relation, relationKind] = write;
    return judgeWrite(facts, entity, (plain ?? relationKind) as WriteKind, relation, name);
  }
  const kind: CanKind = name.endsWith('.install') ? 'install' : name.endsWith('.uninstall') ? 'uninstall' : 'other';
  const entry: CanEntry = { name, kind };
  if (!judgeable(facts.view)) return { pending: { ...entry, ...PENDING_WHY } };
  const refusal = refusalFrom(facts.view, name, facts.record, facts.personOf);
  return refusal ? { closed: closedBy(entry, refusal) } : { open: entry };
}

/** A record write, judged as the backend's write path judges it. */
function judgeWrite(
  facts: CanFacts,
  entity: string,
  kind: WriteKind,
  relation?: string,
  named?: string,
): { open?: CanEntry; closed?: CanEntry; pending?: CanEntry } {
  const type = facts.typeOf?.(entity);
  const name = named ?? actionOf(entity, kind, relation, type?.classIri);
  const entry: CanEntry = { name, kind, ...(relation ? { relation } : {}) };
  // A fact about the record's kind, held before anybody's rules are read. `Wiring.edit` asked by name is
  // the governance action, which writes a new version and leaves the one in force as it was.
  if (kind !== 'create' && type?.appendOnly && named !== WIRING_EDIT)
    return { closed: closedBy(entry, { reason: 'append-only', action: name }) };
  const view = facts.view;
  if (!judgeable(view)) return { pending: { ...entry, ...PENDING_WHY } };
  const refusal = refusalFrom(view, name, facts.record, facts.personOf, type?.classIri);
  if (refusal) return { closed: closedBy(entry, refusal) };
  // The rules and the wiring change by a new version, through the host's own action, not by a record
  // write a template sends.
  if (name === POLICY_EDIT || name === WIRING_EDIT) return { open: entry };
  const id = typeof facts.record?.id === 'string' ? facts.record.id : undefined;
  return { open: { ...entry, send: sendOf(facts, view, entity, kind, name, id, relation) } };
}

/** What an open record write sends, with what the caller fills in. */
function sendOf(
  facts: CanFacts,
  view: SpacePolicyView,
  entity: string,
  kind: WriteKind,
  name: string,
  id: string | undefined,
  relation?: string,
): CanSend {
  if (kind === 'create')
    return { invoke: 'record.create', args: [entity], params: [{ name: 'fields', type: 'object' }] };
  if (kind === 'delete') return { invoke: 'record.delete', args: [entity, id], params: [] };
  if (kind === 'add' || kind === 'remove')
    return {
      invoke: 'record.update',
      args: [entity, id],
      params: [{ name: 'fields', type: 'object', rules: [{ only: [relation ?? ''] }] }],
    };
  return { invoke: 'record.update', args: [entity, id], params: [editFields(facts, view, entity, name)] };
}

/** What an edit may change: the field rules of the permissions allowing it, and the changes refused whatever the rules say. */
function editFields(facts: CanFacts, view: SpacePolicyView, entity: string, name: string): CanParam {
  const held = view.enforced !== false;
  const allowing = allowedBy(
    policyOfView(view),
    requestFrom(view, name, facts.record, facts.personOf, facts.typeOf?.(entity)?.classIri),
    viewerFacts(view),
  );
  const rules =
    !held || allowing.some((permission) => !permission.when?.change)
      ? []
      : allowing.map(({ when }) => ({
          ...(when?.change?.only ? { only: [...when.change.only] } : {}),
          ...(when?.change?.not ? { not: [...when.change.not] } : {}),
        }));
  // Said only of a field the rules let the edit change: one they do not is refused by them first.
  const changeable = (field: string) =>
    !rules.length || rules.some(({ only, not }) => (!only || only.includes(field)) && !not?.includes(field));
  const refused: NonNullable<CanParam['refused']> = [];
  // What moving work into a state asks for is changed only by whoever administers the space.
  if (held && !view.roles.includes(ADMIN_ROLE)) {
    for (const field of (AGREEMENT_FIELDS[entity] ?? []).filter(changeable)) {
      const refusal: Refusal = { reason: 'not-permitted', action: name };
      refused.push({ field, why: refusal.reason, message: describeRefusal(refusal) });
    }
  }
  const agreement = facts.agreement && changeable(facts.agreement.field) ? facts.agreement : undefined;
  if (agreement?.workflow.status === 'unknown') {
    // Which states ask for agreement has not been read: any change of state is refused until it has.
    const refusal: Refusal = { reason: 'unreadable', action: name };
    refused.push({ field: agreement.field, why: refusal.reason, message: describeRefusal(refusal) });
  } else if (agreement?.workflow.status === 'enabled') {
    for (const { slug } of agreement.workflow.states) {
      const refusal = taskStatusRefusal({
        action: name,
        kind: 'edit',
        data: { [agreement.field]: slug },
        before: facts.record,
        stateField: agreement.field,
        workflow: agreement.workflow,
        agreed: agreement.agreed,
      });
      if (refusal)
        refused.push({ field: agreement.field, value: slug, why: refusal.reason, message: describeRefusal(refusal) });
    }
  }
  return { name: 'fields', type: 'object', rules, ...(refused.length ? { refused } : {}) };
}

const labelOf = (workflow: CanWorkflow, state: string) => workflow.stateLabel?.(state) ?? state;

/** A record's kind is one a workflow takes: one it names, or any for one naming none. */
const takes = (definition: WorkflowDefinition, entity: string | undefined) =>
  !definition.entities.length || (entity !== undefined && definition.entities.includes(entity));

/** The workflow actions a record has in one workflow. */
function flowCandidates(facts: CanFacts, workflow: CanWorkflow) {
  const { definition } = workflow;
  // A workflow an operation is short for: a record has no run of its own, only the invocations on it.
  if (definition.operation)
    return (workflow.runs ?? []).flatMap((run) =>
      runCandidates(facts, { ...workflow, item: run }, run.record).map((judged) => withRun(judged, run.record)),
    );
  return runCandidates(facts, workflow);
}

/** Each entry of a judgement on an opened run, marked with its address. */
const withRun = (judged: { open?: CanEntry; closed?: CanEntry; pending?: CanEntry }, run: string) => ({
  ...(judged.open ? { open: { ...judged.open, run } } : {}),
  ...(judged.closed ? { closed: { ...judged.closed, run } } : {}),
  ...(judged.pending ? { pending: { ...judged.pending, run } } : {}),
});

/**
 * The workflow actions on one run: the record's own, or — with `address` — a run opened apart from it,
 * which what is sent names in place of the record.
 */
function runCandidates(facts: CanFacts, workflow: CanWorkflow, address?: string) {
  const { definition, item } = workflow;
  const name = definition.name;
  if (!item) {
    if (!takes(definition, facts.entity)) return [];
    if (workflow.startable) return [judgeFlow(facts, name, 'start', undefined, workflow)];
    // Entered by its first move: every move out of where the record would enter.
    const at = workflow.entersAt ?? definition.states[0]?.name ?? null;
    const firsts = [...new Set(allowedMoves(definition, at))].map((to) => ({
      to,
      judged: judgeFlow(facts, name, 'propose', to, workflow),
    }));
    return [...firsts.map(({ judged }) => judged), ...completions(facts, workflow, firsts)];
  }
  const moves = [...new Set(allowedMoves(definition, item.state))].filter((to) => to !== item.state);
  const asks = moves.map((to) => ({
    to,
    judged: judgeFlow(facts, name, askVerb(facts, item, to), to, workflow, address),
  }));
  return [
    ...asks.map(({ judged }) => judged),
    ...completions(facts, workflow, asks),
    // A move somebody has asked for can be voted against, as a vote.
    ...moves
      .filter((to) => item.waiting.some((w) => w.to === to && w.approvers.length))
      .map((to) => judgeReject(facts, workflow, to, address)),
  ];
}

/**
 * An ask the viewer may make into a final state that calls an operation completes the run when it
 * agrees the move: completing is judged on its own, and a refusal leaves the move waiting.
 */
function completions(
  facts: CanFacts,
  workflow: CanWorkflow,
  asks: { to: string; judged: { open?: CanEntry } }[],
): { open?: CanEntry; closed?: CanEntry; pending?: CanEntry }[] {
  const states = workflow.definition.states;
  return asks
    .filter(
      ({ to, judged }) => judged.open && completionOf(states.find((s) => s.name === to)) && couldAgree(judged.open),
    )
    .map(({ to, judged }) => judgeComplete(facts, workflow, to, judged.open!));
}

/**
 * Whether sending an ask could agree its move. The viewer's ask again, on a move it is already counted
 * toward and that is still short, changes nothing, so it completes nothing either.
 */
function couldAgree(ask: CanEntry): boolean {
  if (!ask.mine || !ask.counts) return true;
  const { met, agreed, need } = ask.counts;
  if (met !== undefined) return met !== false;
  return agreed === null || agreed >= need;
}

/**
 * Completing a run, for a move into a final state that calls an operation: the viewer's ask, once it
 * agrees the move, is judged `<workflow>.complete` before the operation runs, and refused, the move
 * waits. Open, it is sent as the ask it rides on. What the operation itself writes is judged when it
 * runs, as the viewer, and is not listed here.
 */
function judgeComplete(
  facts: CanFacts,
  workflow: CanWorkflow,
  to: string,
  ask: CanEntry,
): { open?: CanEntry; closed?: CanEntry; pending?: CanEntry } {
  const name = workflow.definition.name;
  const entry: CanEntry = {
    name: flowActionOf(name, 'complete'),
    kind: 'complete',
    workflow: name,
    to,
    label: labelOf(workflow, to),
  };
  const refusal = refusalFrom(facts.view!, entry.name, facts.record, facts.personOf);
  if (refusal) return { closed: closedBy(entry, refusal) };
  return { open: { ...entry, ...(ask.send ? { send: ask.send } : {}) } };
}

/** A vote against a waiting move: judged by the policy as a vote on it, and sent as one. */
function judgeReject(
  facts: CanFacts,
  workflow: CanWorkflow,
  to: string,
  address?: string,
): { open?: CanEntry; closed?: CanEntry; pending?: CanEntry } {
  const name = workflow.definition.name;
  const entry: CanEntry = {
    name: flowActionOf(name, 'vote', to),
    kind: 'reject',
    workflow: name,
    to,
    label: labelOf(workflow, to),
  };
  const view = facts.view;
  if (!view?.loaded) return { pending: { ...entry, ...PENDING_WHY } };
  const refusal = refusalFrom(view, entry.name, facts.record, facts.personOf);
  if (refusal) return { closed: closedBy(entry, refusal) };
  const id = typeof facts.record?.id === 'string' ? facts.record.id : undefined;
  const dids = new Set(facts.dids ?? (view.me ? [view.me] : []));
  const ask = workflow.item?.waiting.find((w) => w.to === to);
  return {
    open: {
      ...entry,
      send: { invoke: 'workflows.reject', args: [name, address ?? id, to], params: [] },
      ...(ask?.rejecters?.some((did) => dids.has(did)) ? { mine: true } : {}),
    },
  };
}

/** An ask is a vote when somebody else — another key than this device's — has asked for the move, as the engines name it. */
function askVerb(facts: CanFacts, item: WorkflowItem, to: string): FlowVerb {
  const self = facts.dids?.[0] ?? facts.view?.me ?? null;
  const ask = item.waiting.find((w) => w.to === to);
  return ask?.approvers.some((did) => did !== self) ? 'vote' : 'propose';
}

/**
 * A workflow action, judged as an engine judges it: the entry for a record not in the workflow, then
 * the ask, by the policy; then whether the workflow has the move from where the record stands; then the
 * step's evidence. `workflow` absent: only the policy judges, as for an action named with nothing read.
 */
function judgeFlow(
  facts: CanFacts,
  name: string,
  verb: FlowVerb,
  to: string | undefined,
  workflow: CanWorkflow | undefined,
  address?: string,
): { open?: CanEntry; closed?: CanEntry; pending?: CanEntry } {
  const action = flowActionOf(name, verb, to);
  const record = typeof facts.record?.id === 'string' ? facts.record.id : undefined;
  // What a write names: the run's address for an opened run, else the record. Evidence and parts are the record's.
  const id = address ?? record;
  const entry: CanEntry = {
    name: action,
    kind: verb,
    workflow: name,
    ...(to ? { to } : {}),
    ...(workflow ? { label: to ? labelOf(workflow, to) : (workflow.label ?? name) } : {}),
  };
  const view = facts.view;
  if (!view?.loaded) return { pending: { ...entry, ...PENDING_WHY } };
  const item = workflow?.item ?? null;
  const fresh = Boolean(workflow) && !item;
  const definition = workflow?.definition;
  const standing = item ? item.state : (workflow?.entersAt ?? definition?.states[0]?.name ?? null);
  // A start of a record already going through the workflow writes nothing, and is never judged; nor is
  // an ask for where the record already stands.
  if (verb === 'start' && workflow && item) return { open: { ...entry, send: startSend(name, id) } };
  if (workflow && item && to && standing === to) return { open: { ...entry, send: moveSend(name, id, to) } };
  if (fresh || verb === 'start') {
    const refusal = refusalFrom(view, flowActionOf(name, 'start'), facts.record, facts.personOf);
    if (refusal) return { closed: closedBy(entry, refusal) };
    if (verb === 'start') return { open: { ...entry, send: startSend(name, id) } };
  }
  const refusal = refusalFrom(view, action, facts.record, facts.personOf);
  if (refusal) return { closed: closedBy(entry, refusal) };
  if (!definition || !to || verb === 'complete') return { open: entry };
  if (!allowedMoves(definition, standing).includes(to)) return { closed: closedFor(entry, 'not-allowed') };
  const target = definition.states.find((s) => s.name === to);
  // A step counting an app's slot that the space has not wired: nobody can agree to it, as engines refuse it.
  const slot = unwiredSlotOf(target);
  if (slot) return { closed: { ...closedFor(entry, 'unwired'), slot } };
  const evidence = evidenceHolds(facts, evidenceFor(target), record);
  if (evidence === false) return { closed: closedFor(entry, 'unmet') };
  const ask = item?.waiting.find((w) => w.to === to);
  const dids = new Set(facts.dids ?? (view.me ? [view.me] : []));
  const open: CanEntry = {
    ...entry,
    send: moveSend(name, id, to),
    counts: countsOf(facts, target, ask, record, dids),
    ...(ask?.approvers.some((did) => dids.has(did)) ? { mine: true } : {}),
    ...(evidence === null ? { unchecked: ['evidence'] } : {}),
  };
  return { open };
}

const moveSend = (workflow: string, id: string | undefined, to: string): CanSend => ({
  invoke: 'workflows.move',
  args: [workflow, id, to],
  params: [{ name: 'note', type: 'string', optional: true }],
});

const startSend = (workflow: string, id: string | undefined): CanSend => ({
  invoke: 'workflows.start',
  args: [workflow, id],
  params: [],
});

/** The agents a query counts for this record, from the rows given — or null when none were given. */
function eligible(facts: CanFacts, query: AgentQuery, id: string | undefined): Set<string> | null {
  const rows = facts.related?.[query.entity];
  if (!rows) return null;
  // Records something takes back no longer count; without the rows that would say so, nobody can tell.
  let revoked = new Set<string>();
  if (query.revokedBy) {
    const { entity, field } = query.revokedBy;
    const takers = facts.related?.[entity];
    if (!takers) return null;
    revoked = new Set(takers.map((row) => idOf(row[field])).filter((v): v is string => Boolean(v)));
  }
  const out = new Set<string>();
  for (const row of rows) {
    if (typeof row.id === 'string' && revoked.has(row.id)) continue;
    if (query.recordField && idOf(row[query.recordField]) !== id) continue;
    if (!matches(row, query.where)) continue;
    const did = row[query.agentField];
    if (typeof did === 'string' && did) out.add(did);
  }
  return out;
}

function countsOf(
  facts: CanFacts,
  target: WorkflowState | undefined,
  ask: Proposal | undefined,
  id: string | undefined,
  dids: ReadonlySet<string>,
): NonNullable<CanEntry['counts']> {
  const rule = consensusOf(target);
  if (!isPlainCount(rule)) return ruleCounts(facts, rule, ask, id, dids, approvalsFor(target).count);
  const approvals = approvalsFor(target);
  const approvers = ask?.approvers ?? [];
  if (!approvals.from) return { yes: true, agreed: new Set(approvers).size, need: approvals.count };
  if (isSlotRef(approvals.from)) return { yes: false, agreed: 0, need: approvals.count };
  const counted = eligible(facts, approvals.from, id);
  if (!counted) return { yes: null, agreed: null, need: approvals.count };
  return {
    yes: [...dids].some((did) => counted.has(did)),
    agreed: new Set(approvers.filter((did) => counted.has(did))).size,
    need: approvals.count,
  };
}

/** A step with a rule beyond a count: whether it holds over the votes so far, as an engine judges it. */
function ruleCounts(
  facts: CanFacts,
  rule: ConsensusRule,
  ask: Proposal | undefined,
  id: string | undefined,
  dids: ReadonlySet<string>,
  need: number,
): NonNullable<CanEntry['counts']> {
  const named = new Map<string, Set<string> | null | undefined>();
  for (const who of whosOf(rule)) {
    const query = resolveWho(who);
    named.set(
      JSON.stringify(who),
      query === null ? null : isSlotRef(query) ? new Set<string>() : (eligible(facts, query, id) ?? undefined),
    );
  }
  const holdersOf = (who: Who | undefined) => (who === undefined ? null : named.get(JSON.stringify(who)));
  const tally = new Map<string, VoteValue>([
    ...(ask?.abstainers ?? []).map((did) => [did, 'abstain'] as const),
    ...(ask?.rejecters ?? []).map((did) => [did, 'reject'] as const),
    ...(ask?.approvers ?? []).map((did) => [did, 'accept'] as const),
  ]);
  const sets = [...named.values()];
  const known = sets.every((set) => set !== undefined);
  const counts = (did: string) => !sets.length || sets.some((set) => set === null || set?.has(did));
  return {
    yes: known ? [...dids].some(counts) : null,
    agreed: known ? new Set((ask?.approvers ?? []).filter(counts)).size : null,
    need,
    met: consensusHolds(rule, tally, holdersOf),
  };
}

/**
 * Whether the evidence a step asks for is there, as an engine counts it: true, false, or null when it
 * cannot be told from the rows given.
 */
function evidenceHolds(facts: CanFacts, requirements: EvidenceRequirement[], id: string | undefined): boolean | null {
  let known = true;
  for (const requirement of requirements) {
    const rows = facts.related?.[requirement.entity];
    if (!rows) {
      known = false;
      continue;
    }
    let found = rows.filter((row) => matches(row, requirement.where));
    const via = requirement.via;
    if (via && 'field' in via) found = found.filter((row) => idOf(row[via.field]) === id);
    else if (via && 'relation' in via) {
      const ids = idsOf(facts.record?.[via.relation]);
      if (!ids) {
        known = false;
        continue;
      }
      found = found.filter((row) => ids.includes(String(row.id)));
    }
    const min = requirement.min ?? 1;
    if (found.length < min || (requirement.max !== undefined && found.length > requirement.max)) return false;
  }
  return known ? true : null;
}
