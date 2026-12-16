/**
 * A space's task states as a workflow — the state of a task decided by agreement rather than by
 * whoever dragged it last.
 *
 * ## When a space has one
 *
 * Only when it asks for one. A task state can ask for approvals — "nothing is Done until two of us
 * say so" — or name whose approval counts ("…and one of them is reviewing it"). A space where no
 * state asks for anything has no workflow, and a drop writes `TaskBlock.status` exactly as it always
 * has. The first state that asks turns the space's states into a workflow; that is the whole switch,
 * so there is no second setting that could disagree with the first.
 *
 * ## The shape of the workflow
 *
 * Every state can be reached from every other, because that is what a board allows — a card goes
 * back to Doing as easily as forward to Done. A workflow where every state leads somewhere has no dead
 * end, which matters twice over: a backend treats a state with no way out as the end of a run and
 * asks more of a move into it, and a choice between two moves never forecloses the other.
 *
 * A task the workflow has not seen yet — one that existed before the space asked for agreement, or was
 * moved before it did — enters the workflow where its `status` already says it is, rather than restarting
 * in the first column: every move passes the task's current state as `from`. How a backend honours
 * that is its own business. A task made straight into a column that asks for agreement starts in the
 * first column that does not, and asks.
 *
 * What that costs is written down rather than hidden: a client that passed a false `from` could enter
 * a task straight into Done, where that state asks for nothing more than any other entry. That is no
 * more than such a client could already do by writing `status`, and how far any rule holds against a
 * member running other software is the backend's to say (`WorkflowCapabilities.enforcement`).
 *
 * ## Which state a surface shows
 *
 * The workflow's, where it can say; `status` otherwise. `status` goes on being written — by whoever's
 * action moved the run — so every surface that reads it (a card's badge, the inspector, a model
 * reading the space) keeps working without knowing workflows exist. The board reads the run, because the
 * board is where a move is asked for and where "not yet" has to be visible.
 */
import type {
  DatasetHandle,
  EvidenceRequirement,
  MoveResult,
  Refusal,
  Requirement,
  WorkflowDefinition,
  WorkflowPort,
  WorkflowState,
  WorkflowView,
} from '@we/backend-shared';
import { allowedMoves, itemFor, trace, tracing } from '@we/backend-shared';

import { approvalCount, evidenceOf } from './kernels/vocabularyOrder';
import { toDefinition } from './kernels/workflowLanes';
import { selfDids } from './personProfile';
import { involvementRole } from './workflowViews';

/** The workflow's name in the dataset. One per space: the space's own task states. */
export const TASK_WORKFLOW = 'TaskStates';

/** What the workflow needs to know about one task state. */
export interface TaskStateRule {
  slug: string;
  approvals?: number;
  /** The slug of the InvolvementType whose holders' approval counts; empty for anybody's. */
  approverKind?: string;
  /** What must be there before a task enters it — see `TaskState.evidence`. */
  evidence?: EvidenceRequirement[];
}

/** How a task may move between the space's states, in their order — see `Space.taskWorkflowRule`. */
export type TaskWorkflowRule = '' | 'next' | 'next-and-back';

/**
 * `TaskState.evidence` as stored — a list of `{ entity, where?, via?, min? }` — read into evidence
 * requirements. Anything unreadable is no evidence requirement at all rather than an error: a state a
 * peer wrote badly still has to load. The reading is the vocabulary kernel's (`evidenceOf`).
 */
export function readTaskStateEvidence(stored: unknown): EvidenceRequirement[] {
  return evidenceOf(stored).map((row) => ({
    kind: 'evidence',
    entity: row.entity,
    ...(row.where ? { where: row.where } : {}),
    ...(row.via ? { via: { relation: row.via } } : {}),
    ...(row.min !== 1 ? { min: row.min } : {}),
  }));
}

/** Evidence requirements as `TaskState.evidence` stores them. `null` for none, so a state without any stores nothing. */
export function storeTaskStateEvidence(
  evidence: readonly {
    entity: string;
    where?: Record<string, string | number | boolean>;
    via?: string;
    min?: number;
  }[],
): StoredEvidence[] | null {
  const kept = evidence
    .filter((g) => g.entity)
    .map((g) => ({
      entity: g.entity,
      ...(g.where && Object.keys(g.where).length ? { where: g.where } : {}),
      ...(g.via ? { via: g.via } : {}),
      ...(g.min && g.min > 1 ? { min: g.min } : {}),
    }));
  return kept.length ? kept : null;
}

/** One evidence requirement as `TaskState.evidence` holds it. */
interface StoredEvidence {
  entity: string;
  where?: Record<string, string | number | boolean>;
  via?: string;
  min?: number;
}

/** A state's approvals, normalised: a whole number from 1 to the most a state may ask for (`approvalCount`). */
export function approvalsOf(state: TaskStateRule | undefined): number {
  return approvalCount(state?.approvals);
}

/**
 * Whether a drop into this state may not simply move the card: it waits for agreement, or it is
 * refused until what the state asks for is there. Either way nothing is drawn ahead of the answer.
 */
export function needsAgreement(state: TaskStateRule | undefined): boolean {
  return approvalsOf(state) > 1 || Boolean(state?.approverKind) || Boolean(state?.evidence?.length);
}

/**
 * The space's task states as a workflow, or `null` when nothing asks for one: no state asks for agreement
 * or for something to be there, and the rule lets a card go anywhere.
 *
 * Compiled as one lane through `toDefinition`, the same compiler a workflow written in the editor goes
 * through, with one difference: the last state is not an end. In a workflow written as lanes it is, and
 * nothing leaves it — right for a proposal, where Adopted is where it stops, and wrong for a board,
 * where a done task gets reopened. So under "next and back" the last state goes back one like every
 * other. Under "next" it still leads nowhere, because that rule has no way back from anything.
 *
 * Deterministic in the order and content of what it is given, because two members installing the
 * same states must install the same definition — see the workflow port's note on rival rules.
 */
export function compileTaskWorkflow(
  states: readonly TaskStateRule[],
  rule: TaskWorkflowRule = '',
): WorkflowDefinition | null {
  const slugs = [...new Set(states.map((s) => s.slug).filter(Boolean))];
  if (!slugs.length || (!rule && !states.some(needsAgreement))) return null;
  const bySlug = new Map(states.map((s) => [s.slug, s]));
  const settings = Object.fromEntries(
    slugs.map((slug): [string, Omit<WorkflowState, 'name'>] => {
      const state = bySlug.get(slug);
      const count = approvalsOf(state);
      const requires: Requirement[] = [
        ...(count > 1 || state?.approverKind
          ? [
              {
                kind: 'approvals' as const,
                count,
                ...(state?.approverKind ? { from: involvementRole(state.approverKind) } : {}),
              },
            ]
          : []),
        ...(state?.evidence ?? []),
      ];
      return [slug, requires.length ? { requires } : {}];
    }),
  );
  return toDefinition(
    { name: TASK_WORKFLOW, entities: ['TaskBlock'], hint: "Where a task stands in this community's work." },
    {
      rule: rule || 'any',
      lanes: [{ states: slugs }],
      exceptions:
        rule === 'next-and-back' && slugs.length > 1
          ? [{ from: slugs[slugs.length - 1], to: slugs[slugs.length - 2] }]
          : [],
    },
    settings,
  );
}

// ─── Reading a view ─────────────────────────────────────────────────────────────

/** A space's workflow as the board reads it: where each task stands, and the rules each state asks for. */
export interface TaskWorkflowView {
  view: WorkflowView;
  rules: Record<string, { approvals: number; approverKind: string }>;
}

/** The state the workflow has a task in, or `undefined` where the board should read `status`. */
export function workflowStateOf(view: TaskWorkflowView | null | undefined, taskId: string): string | undefined {
  // Not in the workflow, or the backend cannot say yet: the workflow knows nothing `status` does not.
  return itemFor(view?.view, taskId)?.state ?? undefined;
}

/** What a card shows about the move it is waiting on. */
export interface TaskMoveCard {
  /** The state asked for. */
  to: string;
  /** Everyone who asked, the first asker first. */
  approvers: string[];
  /** Of those, how many count toward the state's approvals. */
  counted: number;
  /** How many the state asks for. */
  needs: number;
  /** The viewer has asked for it. */
  mine: boolean;
  /** The viewer's approval would count, and they have not given it. */
  canApprove: boolean;
  /** The kind whose holders' approval counts, or empty for anybody's. */
  approverKind: string;
  /**
   * Nobody has asked for it: a conversation suggested the move and left the choice to a person. The
   * card says "Suggested" and offers to accept or dismiss it, rather than to approve it.
   */
  suggested: boolean;
  /** Why it was suggested, or empty. */
  note: string;
}

/**
 * A task's waiting move, read for a card.
 *
 * Whether an approval counts is judged here against who holds the kind *now*, while the backend
 * judges each vote as of when it was cast — so for a moment after somebody is taken off a task the
 * count on the card can differ from the backend's. Where the card sits is always the backend's
 * answer; this only says how close a move is.
 *
 * `me` is `identity.ownDids` (this device first) or one DID. An approval given from any of the viewer's
 * computers is theirs (`mine`); whether one more would count is asked of this device, since this
 * device is what would sign it and the backend judges the signer.
 */
export function taskMoveCard(
  view: TaskWorkflowView | null | undefined,
  taskId: string,
  holders: (kind: string) => readonly string[],
  me: string | readonly string[] | null | undefined,
): TaskMoveCard | undefined {
  if (!view) return undefined;
  const self = selfDids(me);
  // A suggested move the viewer dismissed is answered for them, so it gives way to the next one.
  const move = itemFor(view.view, taskId)?.waiting.find(
    (w) => w.approvers.length || !(w.rejecters ?? []).some((did) => self.has(did)),
  );
  if (!move) return undefined;
  const signer = [...self][0];
  const rule = view.rules[move.to] ?? { approvals: 1, approverKind: '' };
  const eligible = rule.approverKind ? new Set(holders(rule.approverKind)) : null;
  const counts = (did: string) => !eligible || eligible.has(did);
  const mine = move.approvers.some((did) => self.has(did));
  return {
    to: move.to,
    approvers: move.approvers,
    counted: move.approvers.filter(counts).length,
    needs: rule.approvals,
    mine,
    canApprove: Boolean(signer && !mine && counts(signer)),
    approverKind: rule.approverKind,
    suggested: move.approvers.length === 0,
    note: move.note ?? '',
  };
}

// ─── Acting ─────────────────────────────────────────────────────────────────────

/**
 * What asking for a move came to. `null` when the space has no workflow and the caller should write
 * `status`.
 *
 * - `moved` — it happened. `already-there` — the task was already where it was asked to go: done as
 *   far as anyone can make it, and `status` should say so. It happens when what a board shows is
 *   behind the backend.
 * - `waiting` — recorded, short of agreement. `already-approved` — the caller had asked already.
 * - `not-allowed`, `unmet` — refused: no move from where it stands to there, or what the state asks
 *   to be present is not.
 * - `not-permitted`, `condition`, `unreadable`, … — refused by the space's policy: the caller may not
 *   ask for this move, or put the record into the workflow. The policy's own reason; the refusal was
 *   said where it was judged.
 * - `stalled` — stuck between two agreed moves; somebody has to withdraw.
 * - `slow` — the backend had not answered in time. Not a failure: it usually carries on, and the board
 *   catches up when it does.
 */
export type TaskMoveOutcome = MoveOutcome | null;

/** What asking for a move through any workflow came to — see {@link TaskMoveOutcome}. */
export type MoveOutcome =
  | 'moved'
  | 'already-there'
  | 'waiting'
  | 'held'
  | 'already-approved'
  | 'not-allowed'
  | 'unmet'
  | 'unwired'
  | 'not-asked'
  | 'stalled'
  | 'slow'
  | Refusal['reason'];

/**
 * A move asked for: where to, and where the record stands.
 *
 * - `from`: where the record stands, for a workflow that has not seen it yet. Absent: where the
 *   workflow has it, else what the record's state field holds.
 * - `note`: a word with the ask, where the backend keeps one.
 */
export interface RecordMove {
  to: string;
  from?: string;
  note?: string;
}

/** A move's result in the board's words. */
export function readMoveResult(result: MoveResult): MoveOutcome {
  switch (result.outcome) {
    case 'moved':
      return result.moves.length ? 'moved' : 'already-there';
    case 'waiting':
      // Agreed, and completing it did not land: the ask is recorded and the move still waits.
      if (result.held) return 'held';
      return result.approved ? 'waiting' : 'already-approved';
    case 'refused':
      return result.reason;
    case 'stalled':
      return 'stalled';
    case 'pending':
      return 'slow';
  }
}

/**
 * The state a task made into a state that asks for agreement starts in instead: the first that asks
 * for nothing, else the first that is not the one asked for. A task cannot be born where it would have
 * had to ask to go, so it starts there and asks.
 */
export function entryStateFor(states: readonly TaskStateRule[], to: string): string {
  return (states.find((s) => !needsAgreement(s)) ?? states.find((s) => s.slug !== to) ?? states[0])?.slug ?? to;
}

export interface TaskWorkflowDeps {
  /** The space's dataset, when one is on screen. */
  dataset: () => DatasetHandle | undefined;
  port: () => WorkflowPort | undefined;
  /** The space's states, in its order. */
  states: () => readonly TaskStateRule[];
  /** How a task may move between them — see `Space.taskWorkflowRule`. */
  rule?: () => TaskWorkflowRule;
  /** The forward-only clock a traced move is timed on — the platform's. */
  elapsed: () => number;
}

export interface TaskWorkflowActions {
  /** Whether the space's states run as a workflow at all. */
  enabled: () => boolean;
  /**
   * Ask for a task to move from the state it is in to another. A task the workflow has not seen enters it
   * at `from` — see the module docblock.
   */
  move: (taskId: string, from: string, to: string) => Promise<TaskMoveOutcome>;
  /** Take back the viewer's ask on whatever move a task is waiting on. */
  withdraw: (taskId: string) => Promise<number>;
  /** The state a task made into a column that asks for agreement starts in instead. */
  entryFor: (to: string) => string;
  /** Whether the space's rule lets a task move from one state to another, as far as anybody can tell before asking. */
  allows: (from: string, to: string) => boolean;
}

export function createTaskWorkflowActions(deps: TaskWorkflowDeps): TaskWorkflowActions {
  const definition = () => compileTaskWorkflow(deps.states(), deps.rule?.() ?? '');
  const enabled = () => Boolean(deps.port() && definition());

  const entryFor = (to: string): string => entryStateFor(deps.states(), to);

  function allows(from: string, to: string): boolean {
    const workflow = definition();
    return !workflow || from === to || allowedMoves(workflow, from).includes(to);
  }

  /**
   * The whole of a move, timed under the `workflows` trace scope — set beside the adapter's per-call
   * timings, the difference is what WE spends around the backend rather than in it.
   */
  async function move(taskId: string, from: string, to: string): Promise<TaskMoveOutcome> {
    if (!tracing()) return moveOnce(taskId, from, to);
    const started = deps.elapsed();
    const outcome = await moveOnce(taskId, from, to).catch((error: unknown) => {
      trace('workflows', 'move:error', { taskId, to, ms: Math.round(deps.elapsed() - started) });
      throw error;
    });
    trace('workflows', 'move', { taskId, to, outcome, ms: Math.round(deps.elapsed() - started) });
    return outcome;
  }

  async function moveOnce(taskId: string, from: string, to: string): Promise<TaskMoveOutcome> {
    const port = deps.port();
    const dataset = deps.dataset();
    if (!port || !dataset || !enabled()) return null;
    const known = new Set(deps.states().map((s) => s.slug));
    if (!known.has(to)) throw new Error(`"${to}" is not one of this space's states`);
    /*
      A move the rule does not allow is refused here, before anything is sent: the rule is the
      space's, every member holds it, and the answer would be the same after a round trip — which a
      board would spend drawing the card in a column it is about to leave again.
    */
    if (known.has(from) && !allows(from, to)) return 'not-allowed';
    const result = await port.move(dataset, TASK_WORKFLOW, taskId, to, { from: known.has(from) ? from : entryFor(to) });
    return readMoveResult(result);
  }

  async function withdraw(taskId: string): Promise<number> {
    const port = deps.port();
    const dataset = deps.dataset();
    if (!port || !dataset) return 0;
    return port.withdraw(dataset, TASK_WORKFLOW, taskId);
  }

  return { enabled, move, withdraw, entryFor, allows };
}
