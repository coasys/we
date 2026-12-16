/**
 * Rules over a record's state, and moves made under them.
 *
 * A **workflow** is a definition: the states a record can be in, the moves allowed between them, and
 * what each state requires before a record may enter it — a number of people agreeing, or something
 * being present. A record **moves** when somebody asks for a move and what the state requires is met.
 *
 * ## The domain here, the mechanism in the adapter
 *
 * The contract speaks about records, rules and moves, and nothing about how a backend enforces them.
 * A backend with a server checks a rule inside a transaction. A peer-to-peer backend has each replica
 * derive a record's state from the signed votes it holds, which means runs, proposals, an entry state
 * and a state not yet derived here. All of that stays inside its adapter. A surface sees the same
 * answers either way: a move happened, it is waiting for agreement, it was refused and why, or the
 * record is stuck.
 *
 * Where backends genuinely differ — which kinds of requirement they can enforce, whether a move's
 * evidence is sealed, what happens when two moves are agreed at once — the backend says so in
 * {@link WorkflowCapabilities}, and a surface reads that rather than guessing.
 *
 * ## Facts here, readings above
 *
 * The port reports what a backend knows: where a record stands, which moves are waiting and who asked,
 * which moves happened and who made them. What a surface shows — "one more approval", "you already
 * agreed", which columns a card may enter — is a reading of those facts, and lives in the helpers at the
 * bottom of this file, which any caller can replace without the contract changing.
 *
 * ## Who may ask
 *
 * Putting a record into a workflow and asking for a move are judged by the space's policy, as flow
 * actions (`review.start`, `review.done.propose`, `review.done.vote`): a backend asks the host's check
 * (`checkFlowAction` in `@we/entities`) before it writes anything for either. A start the policy
 * refuses rejects with the refusal; an ask ends as a refused move carrying it. Who *counts* toward a
 * move is the workflow's own say ({@link ApprovalsRequirement.from}).
 *
 * ## What a workflow does not do
 *
 * It does not stop a write. A record's other properties stay as writable as ever. How strongly a rule
 * holds against a member who wants around it is the backend's to say — see
 * {@link WorkflowCapabilities.enforcement}.
 */
import { type ConsensusRule, isPlainCount, ruleProblems, type Who, whosOf } from './consensus';
import type { DatasetHandle } from './dataSource';
import type { OperationValue } from './manifest';
import type { Refusal } from './policy';

// ─── Definitions ───────────────────────────────────────────────────────────────

/**
 * Who counts toward a state's approvals: the agents named by records of one entity.
 *
 * Who counts is ordinary data rather than a special kind of thing — "the people reviewing this task"
 * is whichever involvement records say so — so a community names them in its own vocabulary and a
 * workflow refers to them by query.
 */
export interface AgentQuery {
  /** The entity whose records name the eligible. */
  entity: string;
  /** The property on each record holding the eligible agent's id. */
  agentField: string;
  /** Conditions every counting record must meet — equality only. */
  where?: Record<string, string | number | boolean>;
  /**
   * The property on each record that must name the record being moved, when the query is about *this*
   * record rather than about the space — "reviewing this task", not "a reviewer somewhere".
   */
  recordField?: string;
  /**
   * Records that take a counting record back: one of them naming it in its field `field` means it no
   * longer counts — a `RoleGrant` that a `RoleRevocation` names in `grant`. Append-only records are
   * taken back this way rather than edited, so "who holds the role" is "every grant nothing revokes".
   */
  revokedBy?: { entity: string; field: string };
}

/** The records a space's roles are held by, less the ones taken back: who holds `role` now. */
export function roleHolders(role: string): AgentQuery {
  return {
    entity: 'RoleGrant',
    agentField: 'agent',
    where: { role },
    revokedBy: { entity: 'RoleRevocation', field: 'grant' },
  };
}

/**
 * How evidence is tied to the record being moved.
 *
 * - `{ relation }` — the record holds it through one of its own relations, named as its entity names
 *   it: `responses` for what was made in response to it (a comment, a document answering a task),
 *   `children` for a collection's parts.
 * - `{ field }` — each piece names the record in a property of its own, the way an involvement names
 *   the task it is about.
 *
 * Absent, evidence counts matching records anywhere in the dataset.
 */
export type Via = { relation: string } | { field: string };

/**
 * Who counts, named by a slot of the app the workflow came with — `reviewer` — rather than by the
 * space's own words. An app cannot know what a community calls its positions, so it declares the slots
 * its workflows need and each space wires them to its own roles and kinds of involvement (a `Wiring`
 * record). The host fills a wired slot in before installing the workflow, with the query its wiring
 * says; a slot still in a definition an engine holds is one the space has not wired.
 *
 * **An unwired slot matches nobody**: an ask for a move into a state that counts it is refused
 * (`unwired`), since nobody's agreement could ever move the record there.
 */
export interface SlotRef {
  /** The slot's name, as the app declares it: lowercase letters, digits and `-`. */
  slot: string;
}

/**
 * What the votes on a move into the state must come to. Either a count — `count` distinct people who
 * count (`from`) must ask for it — or a {@link ConsensusRule} (`rule`), never both. A count is the rule
 * `{ atLeast: count, of: from }`, which every engine enforces; a rule of another form is the
 * `consensus` level ({@link WorkflowCapabilities.requirements}).
 */
export interface ApprovalsRequirement {
  kind: 'approvals';
  /** At least 1. Absent when `rule` says what is needed. */
  count?: number;
  /** Who counts: records naming them, or a slot of the app the workflow came with. Absent, anybody does. */
  from?: AgentQuery | SlotRef;
  /** A test over the votes, in place of `count` and `from`. */
  rule?: ConsensusRule;
}

/** The people holding a part in the record moved: involvements of one kind on it. */
export function partHolders(kind: string): AgentQuery {
  return { entity: 'Involvement', agentField: 'agent', where: { kind }, recordField: 'node' };
}

/**
 * Who a rule's `Who` names, as an engine counts it: the query naming them, a slot, or `null` for
 * anybody. A role is its grants less the revoked ones; a part, the involvements of its kind on the
 * record moved.
 */
export function resolveWho(who: Who | undefined): AgentQuery | SlotRef | null {
  if (who === undefined || who === 'members') return null;
  if ('role' in who) return roleHolders(who.role);
  if ('part' in who) return partHolders(who.part);
  return who;
}

/** Whether who counts is named by a slot rather than by records. */
export function isSlotRef(from: AgentQuery | SlotRef | undefined): from is SlotRef {
  return typeof (from as SlotRef | undefined)?.slot === 'string';
}

/** A slot's name: lowercase letters, digits and `-`, starting with a letter. */
export const SLOT_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * Records matching a query must exist — "a document attached", "a comment from a reviewer" — or, with
 * `max: 0`, must not. The records that satisfied it when a move was asked for are that move's evidence.
 */
export interface EvidenceRequirement {
  kind: 'evidence';
  /** The entity whose records count. */
  entity: string;
  /** Conditions every counting record must meet — equality only. */
  where?: Record<string, string | number | boolean>;
  /** At least this many must match. Default 1. */
  min?: number;
  /** At most this many may match. */
  max?: number;
  via?: Via;
}

/** One thing a state requires before a record may enter it. */
export type Requirement = ApprovalsRequirement | EvidenceRequirement;

/**
 * The levels of requirement there are — what {@link WorkflowCapabilities.requirements} lists: the kinds
 * of requirement; `consensus`, for an approvals rule beyond a count and for votes against a move;
 * `completion`, for a final state that calls an operation when a record enters it; and `runs`, for runs
 * opened apart from any record's own ({@link WorkflowPort.open}) — what an operation needing agreement
 * is ({@link WorkflowDefinition.operation}).
 */
export type RequirementKind = Requirement['kind'] | 'consensus' | 'completion' | 'runs';

/**
 * What a record entering a final state does: a declared operation, called with `args`. Each arg is a
 * value in the operation format — a literal, or an expression (`{ $: 'this.title' }`) over two names:
 * `this`, the record that completed as it stands (its fields, its relations as ids, `id`, `author`),
 * and `receipt`, the move that completed it ({@link CompletionReceipt}).
 *
 * The operation runs as whoever's ask completed the move, under the space's policy like any of their
 * writes, and reads only within the closed list: the record, what its relations reach, and what the run
 * makes. Its writes and the move are one: an operation that fails leaves the move waiting.
 */
export interface CompletionCall {
  /** The operation, `<namespace>.<name>`. */
  call: string;
  /** Its params, by name. Absent: none. */
  args?: Record<string, OperationValue>;
}

/** The move a completion is for, as its args read it (`receipt`). */
export interface CompletionReceipt {
  workflow: string;
  /** The record's id. Absent for an opened run about no record. */
  record?: string;
  /** The state it left and the final state it entered. */
  from: string;
  to: string;
  /** Who completed it: the person whose ask made the move. */
  by: string;
  /** Whose asks made the move. */
  approvers: string[];
  /** The ids of the records that met the state's evidence requirements. */
  evidence: string[];
  /** When it completed, as RFC 3339 text. */
  at: string;
  /** What the first asker said about the move, or absent. */
  note?: string;
  /** For a run opened apart from a record ({@link WorkflowPort.open}): its address. */
  run?: string;
  /** For an opened run: what its opener asked with, kept with the run until now. */
  params?: Record<string, unknown>;
}

export interface WorkflowState {
  /** Unique within the workflow; letters, digits, `-` and `_`, not starting with `_`. */
  name: string;
  /**
   * Everything entering this state requires; all of it must hold. At most one `approvals`. Absent or
   * empty, one ask from anybody moves a record in.
   */
  requires?: Requirement[];
  /** One sentence on what being in this state means, for a model reasoning about the record. */
  hint?: string;
  /**
   * For a final state only: the operation a record entering it calls, with its writes landing as the
   * move does. The `completion` level.
   */
  onComplete?: CompletionCall;
}

export interface WorkflowTransition {
  from: string;
  to: string;
  /** What the move is called where a person is offered it. Derived when absent. */
  name?: string;
}

export interface WorkflowDefinition {
  /** The workflow's identifier within a dataset; letters and digits. */
  name: string;
  /** The entities a record moved through this workflow may be. Empty means any record. */
  entities: string[];
  /**
   * In order. A record the workflow has not seen starts in the first, unless whoever moves it says
   * where it already stands — see {@link MoveOptions.from}.
   */
  states: WorkflowState[];
  /**
   * The only moves anybody may ask for. A state with no move out of it is final. A set: the order
   * means nothing, and a backend may answer with them in any order.
   */
  transitions: WorkflowTransition[];
  /** One sentence on what the workflow is about. */
  hint?: string;
  /**
   * The declared operation this workflow is short for, `<namespace>.<name>`: an operation needing
   * agreement runs as a one-step workflow whose final state calls it. Its runs are opened, one per
   * invocation ({@link WorkflowPort.open}), never a record's own, so a move addressed to a record that
   * is not one of its runs is refused `not-allowed`. The `runs` level.
   */
  operation?: string;
}

/** A workflow as a list shows it. */
export interface WorkflowSummary {
  name: string;
  /**
   * The definition can be read back exactly as {@link WorkflowDefinition} says it. False for a
   * workflow written by something that uses more than this contract can hold — saving it from here
   * would drop the rest.
   */
  editable: boolean;
  /** How many records are going through it. */
  records: number;
}

// ─── Records going through a workflow ──────────────────────────────────────────

/** A move somebody has asked for that has not happened. */
export interface Proposal {
  to: string;
  /** Everyone whose last vote on it accepts it — who asked for it — the first asker first. Counted or not. */
  approvers: string[];
  /** Everyone whose last vote on it rejects it, the first first. Absent: nobody. */
  rejecters?: string[];
  /** Everyone whose last vote on it abstains. Absent: nobody. */
  abstainers?: string[];
  /** Milliseconds since the epoch, when first asked. */
  askedAt?: number;
  /** What the first asker said about it. */
  note?: string;
}

/**
 * A run opened apart from any record's own ({@link WorkflowPort.open}): one invocation of an operation
 * needing agreement, waiting for it. Several may be open on one record at once, and each completes once.
 */
export interface OpenedRun {
  /** The record the run is about, when it is about one — the record an operation is invoked on. */
  record?: string;
  /** What its opener asked with, kept with the run until it completes: the invocation's args. */
  params?: Record<string, unknown>;
  /** Who opened it. */
  by: string;
}

/**
 * One run of a workflow: a record going through it, or a run opened apart from records
 * ({@link opened}).
 */
export interface WorkflowItem {
  /**
   * The run's address, which `move`, `vote`, `withdraw` and `history` take: the record, for a record's
   * own run; the id `open` answered, for an opened run.
   */
  record: string;
  /** Present for a run opened apart from records: what it is about and what it was asked with. */
  opened?: OpenedRun;
  /**
   * Where it stands. `null` when this backend cannot say yet — a peer-to-peer backend that has not
   * derived it here, or a record the workflow has not placed — and a reader falls back to what the
   * record itself says.
   */
  state: string | null;
  /** Milliseconds since the epoch, when the record entered the workflow. */
  since?: number;
  /**
   * Milliseconds since the epoch, when anything last happened to it here: it entered the workflow, a
   * move was asked for, or a move was made. At least {@link since}; absent where the backend can say
   * neither. A list of what is going on reads it to put the liveliest first.
   */
  lastActivity?: number;
  /** Moves asked for out of where it stands. */
  waiting: Proposal[];
  /** Two moves out of where it stands are both agreed and the backend will not choose: somebody has to withdraw. */
  stalled: boolean;
}

/** Every record going through one workflow. */
export interface WorkflowView {
  workflow: string;
  items: WorkflowItem[];
}

/** A move that happened. */
export interface Move {
  from: string;
  to: string;
  /** The agents whose asks made it. */
  approvers: string[];
  /** Milliseconds since the epoch, when first asked. */
  at?: number;
  /** Ids of the records that met the state's evidence requirements when it was asked for. */
  evidence: string[];
  note?: string;
}

/**
 * Why a move that was agreed did not happen: entering a final state calls an operation
 * ({@link CompletionCall}), and either the policy did not let the person whose ask agreed it complete
 * the run (`policy`, the `<workflow>.complete` action), or the operation failed (`operation`). The ask
 * is recorded; the move waits for an ask that can complete it.
 */
export type CompletionHeld =
  | { by: 'policy'; refusal: Refusal }
  | {
      by: 'operation';
      /** The operation's error: its class (`static`, `precondition`), its code and its message. */
      error: { class: string; code: string; message: string; refusal?: Refusal };
    };

/** What one move call came to. */
export type MoveResult =
  /**
   * The record moved — or was already where it was asked to go, in which case `moves` is empty. A move
   * into a final state that calls an operation carries what the operation returned (`completed`).
   */
  | { outcome: 'moved'; state: string; moves: Move[]; completed?: { call: string; result: unknown } }
  /**
   * Recorded and short of what the state requires. `approved` is false when the caller had already
   * asked. `held` when what the state requires holds but completing it did not.
   */
  | {
      outcome: 'waiting';
      state: string | null;
      to: string;
      approved: boolean;
      approvers: string[];
      held?: CompletionHeld;
    }
  /**
   * Nothing written. `not-allowed`: no move from where the record stands to there. `unmet`: the
   * state's evidence requirements do not hold yet.
   */
  | { outcome: 'refused'; reason: 'not-allowed' | 'unmet'; state: string | null }
  /** Nothing written: a vote against a move, or an abstention, on a move nobody has asked for. */
  | { outcome: 'refused'; reason: 'not-asked'; state: string | null }
  /**
   * Nothing written: who counts toward entering the state is a slot of the app the workflow came with
   * that this space has not wired to one of its roles or kinds of involvement ({@link SlotRef}), so
   * nobody's ask could count.
   */
  | { outcome: 'refused'; reason: 'unwired'; slot: string; state: string | null }
  /**
   * Nothing written: the space's policy does not let the caller ask for this move, or put the record
   * into the workflow. `reason` is the policy's own (`not-permitted`, `condition`, `unreadable`, …),
   * and `refusal` the whole of it.
   */
  | { outcome: 'refused'; reason: Refusal['reason']; refusal: Refusal; state: string | null }
  /** The record is stuck — see {@link WorkflowItem.stalled}. More asks cannot help. */
  | { outcome: 'stalled'; state: string | null }
  /** Asked, and the backend has not answered in time. Not a failure: what happened arrives through {@link WorkflowPort.watch}. */
  | { outcome: 'pending' };

/** What an opened run is about and asked with — see {@link WorkflowPort.open}. */
export interface OpenOptions {
  /** The state the opener asks it into, as the first ask. */
  to: string;
  /** The record the run is about, if any: whose involvements a part counts, and what a completion's `this` is. */
  record?: string;
  /** Kept with the run, and handed to its completion as `receipt.params`. */
  params?: Record<string, unknown>;
  note?: string;
}

/**
 * What opening a run came to: its address, and what the opener's ask came to. A refused ask opens
 * nothing (`run` null); any other outcome leaves the run open, or completed.
 */
export interface OpenResult {
  run: string | null;
  result: MoveResult;
}

export interface MoveOptions {
  /**
   * Where the caller believes the record already stands. Used only when the workflow has no place for
   * it yet: a record that existed before the workflow did enters at `from` rather than restarting in
   * the first state. Ignored when it names no state of the workflow.
   */
  from?: string;
  /** What the caller says about the move. */
  note?: string;
}

// ─── What a backend can do ─────────────────────────────────────────────────────

export interface WorkflowCapabilities {
  /** The kinds of requirement this backend enforces. A definition using another is refused on install. */
  requirements: RequirementKind[];
  /**
   * How a rule holds. `server`: one authority applies it and nobody gets round it. `peers`: every
   * member's software applies it to what it holds — a member running other software can write past it,
   * and nobody else's screen shows the result.
   */
  enforcement: 'server' | 'peers';
  /** A move's evidence is sealed: a later edit to it does not change what the move was agreed on. */
  sealedEvidence: boolean;
  /**
   * Two moves out of one state both agreed. `stall`: the backend picks neither and the record is
   * stuck until somebody withdraws. `first`: the earlier one wins.
   */
  contention: 'stall' | 'first';
}

// ─── The port ──────────────────────────────────────────────────────────────────

export interface WorkflowPort {
  readonly capabilities: WorkflowCapabilities;

  /**
   * Make the dataset's copy of a workflow say what this definition says. Idempotent, and diff-first:
   * installing an unchanged definition writes nothing. Rejects a definition
   * {@link validateWorkflowDefinition} finds fault with.
   *
   * Replaces rather than merges. A rule left over from an earlier version beside the new one is not
   * a stricter rule, it is two rules.
   */
  install(dataset: DatasetHandle, definition: WorkflowDefinition): Promise<void>;
  /** Every workflow in the dataset. */
  list(dataset: DatasetHandle): Promise<WorkflowSummary[]>;
  /**
   * Announce a change to which workflows the dataset holds, or to what one defines — a workflow
   * installed, replaced or removed by another member or device, or by this agent. The live half of
   * {@link WorkflowPort.list} and {@link WorkflowPort.read}: a reader that listed once at open calls
   * this and lists again on each announcement. Records moving through a workflow are
   * {@link WorkflowPort.watch}'s, not this.
   *
   * `onChange` is not called for what the dataset held when the watch began, and may be called
   * several times for one change, so a reader coalesces. Resolves with the stop function once
   * watching has begun. Absent on a backend whose datasets have one writer.
   */
  watchDefinitions?(dataset: DatasetHandle, onChange: () => void): Promise<() => void>;
  /** One workflow's definition, or `null` when there is none by that name. */
  read(dataset: DatasetHandle, workflow: string): Promise<WorkflowDefinition | null>;
  /**
   * Take a workflow out of the dataset. Rejects while any record is going through it: those records
   * would be left where they stand with nothing to move them, and a workflow made later under the same
   * name could pick them up again.
   */
  remove(dataset: DatasetHandle, workflow: string): Promise<void>;

  /**
   * Put a record into a workflow, at `at` or the first state. Resolves with where it stands — which,
   * for a record already in the workflow, is wherever that is. Rejects with a `PolicyRefusal` when the
   * policy does not let the caller put the record in (`<workflow>.start`).
   */
  start(dataset: DatasetHandle, workflow: string, record: string, opts?: { at?: string }): Promise<WorkflowItem>;
  /**
   * Ask for a record to move — the same call whether the caller is first to ask or agreeing with
   * somebody who did. A record not yet in the workflow enters it first (see {@link MoveOptions.from}).
   * The policy judges the ask as `<workflow>.<to>.propose` when nobody else has asked for that move,
   * else `<workflow>.<to>.vote`, and the entry as `<workflow>.start`, before anything is written.
   */
  move(dataset: DatasetHandle, workflow: string, record: string, to: string, opts?: MoveOptions): Promise<MoveResult>;
  /**
   * Open a run apart from any record's own, in the workflow's first state, and ask it into `opts.to` as
   * the opener — one call, judged as a start (`<workflow>.start`) and a first ask (`propose`). Each call
   * opens a new run with an address of its own, so one record can have many at once, and each moves and
   * completes once. `params` stay with the run until it completes. An ask refused for any reason opens
   * nothing. Later asks, votes against, withdrawals and history address the run by its id as `record`.
   * The `runs` level: a backend without it rejects.
   */
  open(dataset: DatasetHandle, workflow: string, opts: OpenOptions): Promise<OpenResult>;
  /**
   * Vote against a waiting move (`reject`), or abstain on it: the caller's last vote on the move,
   * replacing an ask they made for it. Refused `not-asked` when nobody has asked for the move. Judged
   * by the policy as `<workflow>.<to>.vote`, as agreeing is. A vote against never moves a record, so
   * the outcome is `waiting` or a refusal. The `consensus` level.
   */
  vote(
    dataset: DatasetHandle,
    workflow: string,
    record: string,
    to: string,
    value: 'reject' | 'abstain',
  ): Promise<MoveResult>;
  /**
   * Take back every vote the caller made on a record's waiting moves — asks, votes against,
   * abstentions. Never touches anybody else's, nor a move that has happened. Resolves with how many
   * were withdrawn.
   */
  withdraw(dataset: DatasetHandle, workflow: string, record: string): Promise<number>;

  /**
   * Every record going through a workflow — once now, and again whenever that changes, including when
   * a peer's ask arrives. Resolves with a stop function once watching has begun.
   */
  watch(dataset: DatasetHandle, workflow: string, onChange: (view: WorkflowView) => void): Promise<() => void>;
  /** The moves a record has made in a workflow, oldest first. */
  history(dataset: DatasetHandle, workflow: string, record: string): Promise<Move[]>;
}

// ─── Checking a definition ─────────────────────────────────────────────────────

const STATE_NAME = /^[A-Za-z0-9-][A-Za-z0-9_-]*$/;
/** `<namespace>.<name>`, as an operation is called. */
const OPERATION_NAME = /^[a-z][a-z0-9-]*\.[A-Za-z_][A-Za-z0-9_]*$/;
const WORKFLOW_NAME = /^[A-Za-z0-9]+$/;

/**
 * What is wrong with a definition, as sentences — empty when nothing is. Checked against what a backend
 * can enforce when given its capabilities.
 *
 * The editor and both adapters call this, so a definition the editor accepts is one every backend
 * installs, and a mistake is described once.
 */
export function validateWorkflowDefinition(
  definition: WorkflowDefinition,
  capabilities?: WorkflowCapabilities,
): string[] {
  const problems: string[] = [];
  if (!WORKFLOW_NAME.test(definition.name))
    problems.push(`"${definition.name}" is not a workflow name: letters and digits only.`);
  if (definition.operation !== undefined) {
    if (typeof definition.operation !== 'string' || !OPERATION_NAME.test(definition.operation))
      problems.push(
        `"${definition.name}" is short for "${String(definition.operation)}", which is not an operation's name.`,
      );
    else if (!definition.states.some((state) => state.onComplete?.call === definition.operation))
      problems.push(`"${definition.name}" is short for ${definition.operation}, and no final state calls it.`);
    if (capabilities && !capabilities.requirements.includes('runs'))
      problems.push(
        `"${definition.name}" opens a run for each invocation of an operation needing agreement, which this backend cannot do.`,
      );
  }
  if (!definition.states.length) problems.push('A workflow needs at least one state.');
  const names = new Set<string>();
  for (const state of definition.states) {
    if (!STATE_NAME.test(state.name)) {
      problems.push(`"${state.name}" is not a state name: letters, digits, "-" and "_", not starting with "_".`);
    }
    if (names.has(state.name)) problems.push(`Two states are called "${state.name}".`);
    names.add(state.name);
    const requires = state.requires ?? [];
    if (requires.filter((r) => r.kind === 'approvals').length > 1) {
      problems.push(`"${state.name}" asks for approvals twice; one rule says how many and from whom.`);
    }
    if (state.onComplete !== undefined) {
      const { call, args } = state.onComplete as Partial<CompletionCall>;
      if (typeof call !== 'string' || !OPERATION_NAME.test(call))
        problems.push(`"${state.name}" calls "${String(call)}" on completion, which is not an operation's name.`);
      if (args !== undefined && (typeof args !== 'object' || args === null || Array.isArray(args)))
        problems.push(`"${state.name}" passes its completion something other than params by name.`);
      if (!isFinalState(definition, state.name))
        problems.push(
          `"${state.name}" calls an operation on completion, and a move leaves it: only a final state completes.`,
        );
      if (capabilities && !capabilities.requirements.includes('completion'))
        problems.push(`"${state.name}" calls an operation on completion, which this backend cannot do.`);
    }
    for (const requirement of requires) {
      if (capabilities && !capabilities.requirements.includes(requirement.kind)) {
        problems.push(`"${state.name}" requires ${requirement.kind}, which this backend cannot enforce.`);
      }
      if (requirement.kind === 'approvals' && requirement.rule !== undefined) {
        if (requirement.count !== undefined || requirement.from !== undefined)
          problems.push(`"${state.name}" says both a count and a rule; a rule says who counts and how many.`);
        const ruleIssues = ruleProblems(requirement.rule, state.name);
        problems.push(...ruleIssues);
        if (
          !ruleIssues.length &&
          capabilities &&
          !isPlainCount(requirement.rule) &&
          !capabilities.requirements.includes('consensus')
        )
          problems.push(`"${state.name}" asks for a consensus rule this backend cannot enforce: only a count.`);
        for (const who of ruleIssues.length ? [] : whosOf(requirement.rule)) {
          if (typeof who === 'object' && 'slot' in who && !SLOT_NAME.test(who.slot))
            problems.push(
              `"${state.name}" counts the slot "${who.slot}", which is not a slot name: lowercase letters, digits and "-".`,
            );
        }
      } else if (
        requirement.kind === 'approvals' &&
        !(Number.isInteger(requirement.count) && (requirement.count ?? 0) >= 1)
      ) {
        problems.push(
          `"${state.name}" asks for ${requirement.count} approvals; it must be a whole number, at least 1.`,
        );
      }
      if (
        requirement.kind === 'approvals' &&
        requirement.from &&
        !isSlotRef(requirement.from) &&
        requirement.from.revokedBy &&
        !(requirement.from.revokedBy.entity && requirement.from.revokedBy.field)
      ) {
        problems.push(`"${state.name}" counts records taken back by nothing: name the kind of record and its field.`);
      }
      if (requirement.kind === 'approvals' && isSlotRef(requirement.from) && !SLOT_NAME.test(requirement.from.slot)) {
        problems.push(
          `"${state.name}" counts the slot "${requirement.from.slot}", which is not a slot name: lowercase letters, digits and "-".`,
        );
      }
      if (requirement.kind === 'evidence') {
        const min = requirement.min ?? 1;
        if (!(Number.isInteger(min) && min >= 0))
          problems.push(`"${state.name}" asks for evidence with a minimum of ${min}.`);
        if (requirement.max !== undefined && requirement.max < min) {
          problems.push(`"${state.name}" asks for evidence whose maximum is below its minimum.`);
        }
        if (!requirement.entity) problems.push(`"${state.name}" asks for evidence that names no kind of record.`);
        const via = requirement.via;
        if (via && !('relation' in via ? via.relation : via.field)) {
          problems.push(`"${state.name}" asks for evidence tied to the record by nothing.`);
        }
      }
    }
  }
  const moves = new Set<string>();
  for (const transition of definition.transitions) {
    for (const end of [transition.from, transition.to]) {
      if (!names.has(end)) problems.push(`A move names "${end}", which is not a state of this workflow.`);
    }
    if (transition.from === transition.to) problems.push(`A move from "${transition.from}" to itself goes nowhere.`);
    const key = `${transition.from}\u0000${transition.to}`;
    if (moves.has(key)) problems.push(`The move from "${transition.from}" to "${transition.to}" is listed twice.`);
    moves.add(key);
  }
  return problems;
}

// ─── Readings ──────────────────────────────────────────────────────────────────

/** The states a record standing at `state` may be asked into. A record with no known state may enter the first. */
export function allowedMoves(definition: WorkflowDefinition, state: string | null): string[] {
  if (state === null) return definition.states[0] ? [definition.states[0].name] : [];
  return definition.transitions.filter((t) => t.from === state).map((t) => t.to);
}

/** A state no move leaves. */
export function isFinalState(definition: WorkflowDefinition, state: string): boolean {
  return !definition.transitions.some((t) => t.from === state);
}

/**
 * The rule entering a state takes, every form of the requirement read as one: a count is
 * `{ atLeast: count, of: from }`, and a state asking for nothing is one ask from anybody.
 */
export function consensusOf(state: WorkflowState | undefined): ConsensusRule {
  const approvals = state?.requires?.find((r): r is ApprovalsRequirement => r.kind === 'approvals');
  if (approvals?.rule) return approvals.rule;
  const count = Math.max(1, Math.floor(approvals?.count ?? 1));
  return approvals?.from ? { atLeast: count, of: approvals.from } : { atLeast: count };
}

/**
 * How many approvals entering a state takes, and from whom — the requirement as a count. A rule of
 * another form reads as its first count where it has one, else 1, with the first `Who` it counts: a
 * summary for a reader, never what an engine judges ({@link consensusOf}).
 */
export function approvalsFor(state: WorkflowState | undefined): { count: number; from?: AgentQuery | SlotRef } {
  const rule = consensusOf(state);
  const counted = (r: ConsensusRule): number | undefined =>
    'atLeast' in r
      ? r.atLeast
      : 'allOf' in r
        ? r.allOf.map(counted).find((n) => n !== undefined)
        : 'anyOf' in r
          ? r.anyOf.map(counted).find((n) => n !== undefined)
          : undefined;
  const from = resolveWho(whosOf(rule)[0]);
  return { count: Math.max(1, Math.floor(counted(rule) ?? 1)), ...(from ? { from } : {}) };
}

/** Whether entering a state takes a rule beyond a count — a rule an engine without `consensus` refuses. */
export function needsConsensus(state: WorkflowState | undefined): boolean {
  return !isPlainCount(consensusOf(state));
}

/**
 * The first slot entering a state counts and this space has not wired, or `undefined`: a move into it
 * is refused `unwired`, after whether the move exists and before its evidence, by every engine and by
 * `canAt`. Any unwired slot in a rule refuses it, even one an `anyOf` could do without: a rule is
 * judged whole, and a space that has not said who fills a slot has not said what the rule means.
 */
export function unwiredSlotOf(state: WorkflowState | undefined): string | undefined {
  for (const who of whosOf(consensusOf(state))) if (typeof who === 'object' && 'slot' in who) return who.slot;
  return undefined;
}

/** The operation entering a state calls, for a final state that calls one. */
export function completionOf(state: WorkflowState | undefined): CompletionCall | undefined {
  return state?.onComplete;
}

/** The evidence entering a state takes. */
export function evidenceFor(state: WorkflowState | undefined): EvidenceRequirement[] {
  return (state?.requires ?? []).filter((r): r is EvidenceRequirement => r.kind === 'evidence');
}

/** Whether entering a state takes more than one ask from anybody — agreement, or something present. */
export function asksForMore(state: WorkflowState | undefined): boolean {
  const rule = consensusOf(state);
  const plain = isPlainCount(rule) && rule.atLeast <= 1 && (rule.of === undefined || rule.of === 'members');
  return !plain || evidenceFor(state).length > 0;
}

/** A record's item in a view, or `undefined` when it is not going through the workflow. */
export function itemFor(view: WorkflowView | null | undefined, record: string): WorkflowItem | undefined {
  return view?.items.find((item) => item.record === record);
}
