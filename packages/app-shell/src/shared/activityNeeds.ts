/**
 * What in a space is waiting on somebody: a move in a workflow their agreement would count toward and
 * that they have not answered, and something another member put them on.
 *
 * `activityMatches.ts`'s rule, one step along: nothing here is a record. Each is worked out from what
 * the space already holds — where its workflows' runs stand, and its involvements — so it goes when
 * what it was waiting for has happened. What counts is here, as data in and data out; when to look is
 * `stores/ActivityStore.ts`'s.
 */
import {
  type AgentQuery,
  approvalsFor,
  isSlotRef,
  type Proposal,
  type WorkflowDefinition,
  type WorkflowItem,
} from '@we/backend-shared';

import { isoOf } from './interpretation/callExport';
import { stateLabelOf, workflowLabelOf } from './workflowDraft';
import { subjectTitleOf } from './workflowSubjects';

export type NeedKind = 'step' | 'assigned';

/** One step of a workflow, as a line of them shows it: done, where the record stands, asked for, or ahead. */
export interface NeedStep {
  label: string;
  /** `done`, `current` (where it stands), `asked` (the move waiting on the person), or `ahead`. */
  stage: 'done' | 'current' | 'asked' | 'ahead';
}

/** Something said in answer to the record, for the preview to show under it. */
export interface NeedReply {
  id: string;
  author: string;
  at: string;
  text: string;
}

/** One thing waiting on the person, in one space. */
export interface NeedMatch {
  /** `step:<workflow>:<record>:<to>`, or `assigned:<involvement id>`. */
  id: string;
  kind: NeedKind;
  /** Who it is waiting on them for: the first to ask for the move, or whoever put them on it. */
  author: string;
  /** When it began waiting, as ISO-8601 UTC. */
  at: string;
  /** What it is about: the record's name. */
  about: string;
  /** What the record says about itself, for the preview: its details or description. */
  text: string;
  /** How far a move has come: "Needs 7 before it moves on · 6 so far". For an assignment, the word it came with. */
  note: string;
  /** For a step: how many agreements the move takes, and how many it has. */
  needed?: number;
  soFar?: number;
  /** The record to open for it. */
  opens: string;
  /** The record's entity, where it is known. */
  entity?: string;
  /** For a `CollectionBlock`, its kind. */
  opensKind?: string;
  /** For an assignment: the involvement, its kind's slug and its name ("Assigned"). */
  involvement?: string;
  part?: string;
  partName?: string;
  /** For a step: the workflow, the run's address (what a move or a vote is addressed to), the move asked for, and their names. */
  workflow?: string;
  run?: string;
  workflowLabel?: string;
  to?: string;
  /** The state asked for, as a person reads it. */
  toLabel?: string;
  /** Where the record stands, as a person reads it. */
  stateLabel?: string;
  /** What agreeing is called where a person is offered it: the transition's name, else "Agree". */
  agree?: string;
  /** The workflow's states in order, each marked. */
  steps?: NeedStep[];
  /** What has been said in answer to the record, oldest first. */
  replies?: NeedReply[];
}

/** A field as text; '' for anything else. */
const said = (value: unknown): string => (typeof value === 'string' ? value : '');

/** What a record says about itself in a sentence or two: the first of the fields that usually hold it. */
export function detailsOf(row: Record<string, unknown> | undefined): string {
  if (!row) return '';
  for (const key of ['details', 'description', 'summary', 'body', 'textContent']) {
    const value = said(row[key])
      .replace(/<[^>]*>/g, '')
      .trim();
    if (value && value !== subjectTitleOf(row)) return value;
  }
  return '';
}

/** Whether `dids` have answered a move: asked for it, voted against it, or stood aside. */
export function answered(move: Proposal, dids: ReadonlySet<string>): boolean {
  return [...move.approvers, ...(move.rejecters ?? []), ...(move.abstainers ?? [])].some((did) => dids.has(did));
}

/**
 * Who counts toward a move, as a question a reader can ask of a space: `null` for anybody, `false` for
 * nobody (a slot the space never wired), or the query naming them.
 */
export function whoCounts(definition: WorkflowDefinition, to: string): AgentQuery | null | false {
  const state = definition.states.find((s) => s.name === to);
  // A state that asks for no agreement takes no answer from anybody: a move into it waits on evidence.
  if (!state?.requires?.some((r) => r.kind === 'approvals')) return false;
  const { from } = approvalsFor(state);
  if (!from) return null;
  return isSlotRef(from) ? false : from;
}

/** The workflow's states as a line, marked against where the record stands and the move asked for. */
export function stepsOf(definition: WorkflowDefinition, state: string | null, to: string): NeedStep[] {
  const at = definition.states.findIndex((s) => s.name === state);
  return definition.states.map((s, i) => ({
    label: stateLabelOf(s.name),
    stage: s.name === to ? 'asked' : s.name === state ? 'current' : at >= 0 && i < at ? 'done' : 'ahead',
  }));
}

/** The first of some times, in milliseconds, that a backend actually gave, as ISO-8601; '' for none. */
function whenOf(...times: (number | undefined)[]): string {
  const at = times.find((time) => typeof time === 'number' && time > 0);
  return at === undefined ? '' : new Date(at).toISOString();
}

/** One workflow's runs, read for the moves waiting on the person. */
export interface StepRuns {
  definition: WorkflowDefinition;
  items: readonly WorkflowItem[];
}

/**
 * The moves waiting on whoever goes by `ownDids`: asked for by somebody, not yet answered by them, and
 * into a state whose agreement their answer counts toward (`counts`, asked of the space by the caller).
 */
export function waitingSteps(
  runs: readonly StepRuns[],
  ownDids: readonly string[],
  counts: (who: AgentQuery | null, record: string) => boolean,
): { workflow: WorkflowDefinition; item: WorkflowItem; move: Proposal }[] {
  const me = new Set(ownDids);
  if (!me.size) return [];
  return runs.flatMap(({ definition, items }) =>
    items.flatMap((item) =>
      item.stalled
        ? []
        : item.waiting.flatMap((move) => {
            const who = whoCounts(definition, move.to);
            if (who === false || answered(move, me) || !counts(who, item.opened?.record ?? item.record)) return [];
            return [{ workflow: definition, item, move }];
          }),
    ),
  );
}

/** A waiting move, as a row: what it is about, how far it has come, and the line of steps. */
export function stepNeed(
  { workflow, item, move }: { workflow: WorkflowDefinition; item: WorkflowItem; move: Proposal },
  record: Record<string, unknown> | undefined,
  replies: NeedReply[],
): NeedMatch {
  const subject = item.opened?.record ?? item.record;
  const { count } = approvalsFor(workflow.states.find((s) => s.name === move.to));
  const transition = workflow.transitions.find((t) => t.from === item.state && t.to === move.to);
  const entity = said(record?.__subjectClass) || (workflow.entities.length === 1 ? workflow.entities[0] : undefined);
  return {
    id: `step:${workflow.name}:${item.record}:${move.to}`,
    kind: 'step',
    author: move.approvers[0] ?? '',
    // When it was asked for, where the backend says; else the last that happened to the run.
    at: whenOf(move.askedAt, item.lastActivity, item.since),
    about: (record && subjectTitleOf(record)) || workflowLabelOf(workflow.name),
    text: detailsOf(record),
    note: `Needs ${count} before it moves on · ${move.approvers.length} so far`,
    needed: count,
    soFar: move.approvers.length,
    opens: subject,
    ...(entity ? { entity } : {}),
    ...(said(record?.kind) ? { opensKind: said(record?.kind) } : {}),
    workflow: workflow.name,
    run: item.record,
    workflowLabel: workflowLabelOf(workflow.name),
    to: move.to,
    toLabel: stateLabelOf(move.to),
    stateLabel: item.state ? stateLabelOf(item.state) : '',
    agree: transition?.name || 'Agree',
    steps: stepsOf(workflow, item.state, move.to),
    replies,
  };
}

/**
 * The parts somebody else gave the person: involvements naming them, written by another member, of a
 * kind that is not an answer of their own (`reflexive`, which only they write). `node` is the record,
 * as a read that includes it answers.
 */
export function assignedNeeds(
  involvements: readonly Record<string, unknown>[],
  kinds: readonly Record<string, unknown>[],
  ownDids: readonly string[],
): NeedMatch[] {
  const me = new Set(ownDids);
  const reflexive = new Set(kinds.filter((k) => k.reflexive === true).map((k) => said(k.slug)));
  const names = new Map(kinds.map((k) => [said(k.slug), said(k.name)]));
  return involvements.flatMap((row) => {
    const author = said(row.author);
    const kind = said(row.kind);
    if (!me.has(said(row.agent)) || !author || me.has(author) || !kind || reflexive.has(kind)) return [];
    const node = row.node && typeof row.node === 'object' ? (row.node as Record<string, unknown>) : undefined;
    const opens = node ? said(node.id) : said(row.node);
    if (!opens) return [];
    const entity = said(node?.__subjectClass);
    return [
      {
        id: `assigned:${String(row.id)}`,
        kind: 'assigned' as const,
        author,
        at: isoOf(row.createdAt),
        about: node ? subjectTitleOf(node) : '',
        text: detailsOf(node),
        note: said(row.note),
        opens,
        ...(entity ? { entity } : {}),
        ...(said(node?.kind) ? { opensKind: said(node?.kind) } : {}),
        involvement: String(row.id),
        part: kind,
        partName: names.get(kind) || stateLabelOf(kind),
      },
    ];
  });
}
