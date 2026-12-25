/**
 * A workflow being written, held by the template that edits it: one local holding the draft, what it
 * was when opened, and why the last change was refused — and four functions over it.
 *
 * Every change a person can make to the draft is a **command**, one plain object per change, applied
 * by {@link workflowDraftApply}. An applied command answers the next edit with `refused` empty; a
 * refused one answers the draft exactly as it was, with `refused` saying why in words for the person
 * who tried. So a form submitting a change closes when `refused` is empty after it, and stays open,
 * holding what was typed, when it is not.
 *
 * The edits themselves are `workflowDraft.ts`'s: these wrap them in the one-options-object shape a
 * catalog function has, and read their input as data a template wrote, so malformed input answers
 * with the empty value of its kind rather than throwing.
 *
 * Nothing here writes anywhere. Saving is the host's: `workflowDefinition` answers what to save.
 */
import type { Requirement, WorkflowCapabilities, WorkflowDefinition } from '@we/backend-shared';
import { validateWorkflowDefinition } from '@we/backend-shared';

import { evidenceSubjectOf } from '../evidenceSubjects';
import { flowShape } from '../kernels/workflowLanes';
import * as edits from '../workflowDraft';
import {
  definitionOf,
  type DraftEdit,
  draftOf,
  isRefusal,
  presetDraft,
  stateLabelOf,
  type WorkflowDraft,
  workflowLabelOf,
  workflowNameOf,
  type WorkflowPreset,
} from '../workflowDraft';
import { approvalsRule, editorView, kindOf, lanesOf, type StepView, type WorkflowEditorView } from '../workflowViews';

/** What a template holds while a workflow is being written. */
export interface WorkflowEdit {
  draft: WorkflowDraft;
  /** The definition as it was opened, or null for a workflow not saved yet. */
  saved: WorkflowDefinition | null;
  /** Why the last command was not applied, in words; empty when it was. */
  refused: string;
}

/** One change to the draft. `op` says which; the rest are what that change reads. */
export type WorkflowCommand =
  | { op: 'setLabel'; label: string }
  | { op: 'setHint'; hint: string }
  | { op: 'setEntities'; entities: string[] }
  | { op: 'setRule'; rule: string }
  | { op: 'addStep'; lane: number; label: string; after?: string }
  | { op: 'removeStep'; name: string }
  | { op: 'moveStep'; name: string; by: number }
  | { op: 'renameStep'; name: string; label: string }
  | { op: 'setStepHint'; name: string; hint: string }
  | { op: 'updateStep'; name: string; label?: string; hint?: string; approvals?: number; kind?: string }
  | { op: 'addBranch'; from: string; label: string; rejoins?: string }
  | { op: 'setBranchEnd'; lane: number; rejoins?: string }
  | { op: 'addException'; from: string; to: string }
  | { op: 'removeException'; from: string; to: string }
  | { op: 'addEvidence'; name: string; entity: string; via?: string; min?: number }
  | { op: 'removeEvidence'; name: string; index: number };

/** The draft as the editor draws it. */
export interface WorkflowDraftView extends WorkflowEditorView {
  label: string;
  /** Not saved yet at all. */
  isNew: boolean;
  /** Differs from what was saved: worth asking about before it is thrown away. */
  dirty: boolean;
  /** What a backend would refuse, as sentences. Saving is refused while there are any. */
  problems: string[];
  /** Why the last change was not made; empty when it was. */
  refused: string;
  /**
   * Every move the draft makes, from its lanes, its rule and its exceptions — what saving it writes
   * — each with the two steps' names as a person reads them, for drawing it as a diagram.
   */
  moves: { id: string; from: string; to: string; fromLabel: string; toLabel: string; name: string }[];
  /**
   * The states every step of the main path can reach and come back from (Blocked, Deferred), as the
   * space panel says them once rather than drawing a line from every step (`flowShape`).
   */
  side: { name: string; label: string }[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const number = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const RULES = new Set(['next', 'next-and-back', 'any']);
const PRESETS = new Set<WorkflowPreset>(['blank', 'review', 'proposal']);

/** A draft as a template holds it, or null when the value is not one. */
function draftFrom(value: unknown): WorkflowDraft | null {
  if (!isObject(value) || typeof value.name !== 'string' || !Array.isArray(value.entities)) return null;
  const model = value.model;
  if (!isObject(model) || !RULES.has(model.rule as string) || !Array.isArray(model.lanes) || !model.lanes.length)
    return null;
  if (!Array.isArray(model.exceptions) || !isObject(value.states)) return null;
  if (!model.lanes.every((lane) => isObject(lane) && Array.isArray(lane.states))) return null;
  return value as unknown as WorkflowDraft;
}

/** An edit as a template holds it, or null when the value is not one. */
function editFrom(value: unknown): WorkflowEdit | null {
  if (!isObject(value)) return null;
  const draft = draftFrom(value.draft);
  if (!draft) return null;
  const saved = isObject(value.saved) ? (value.saved as unknown as WorkflowDefinition) : null;
  return { draft, saved, refused: text(value.refused) };
}

/**
 * The edit a workflow starts from: a saved `definition`, or a `preset` named from what a person typed
 * (`label`) for the kinds of record it is for (`entities`, tasks when absent). Null for a definition
 * that does not read back as lanes, which cannot be edited as lanes, and for anything else.
 */
export function workflowDraftOpen(options: {
  definition?: unknown;
  preset?: unknown;
  label?: unknown;
  entities?: unknown;
}): WorkflowEdit | null {
  if (!isObject(options)) return null;
  if (options.definition !== undefined) {
    const definition = storedDefinition(options.definition);
    if (!definition) return null;
    const draft = draftOf(definition);
    return draft ? { draft, saved: definition, refused: '' } : null;
  }
  const preset = options.preset as WorkflowPreset;
  if (!PRESETS.has(preset)) return null;
  const entities = Array.isArray(options.entities)
    ? options.entities.filter((e): e is string => typeof e === 'string' && !!e)
    : ['TaskBlock'];
  const name = workflowNameOf(text(options.label)) || 'NewWorkflow';
  return { draft: presetDraft(preset, name, entities), saved: null, refused: '' };
}

/** A stored definition, as a template hands one over: null for anything that is not one. */
function storedDefinition(value: unknown): WorkflowDefinition | null {
  return isObject(value) &&
    typeof value.name === 'string' &&
    Array.isArray(value.states) &&
    Array.isArray(value.transitions) &&
    Array.isArray(value.entities)
    ? (value as unknown as WorkflowDefinition)
    : null;
}

/**
 * A saved workflow laid out as lanes, for drawing: the main line, branches saying where each leaves and
 * rejoins or ends, each step with what entering it takes, and the moves nothing else covers. `steps`
 * are the workflow's steps as the host says them (`workflows.details[name].steps`), whose words the
 * lanes' steps carry; a step it lacks is drawn by its name. `fits` is false for a workflow that does not
 * read back as lanes — drawn as one line, every other move an exception — which is not edited as
 * lanes. Lanes and steps carry an `id` by place, as `workflowDraftView`'s do. Null when `definition`
 * is not one.
 */
export function workflowLanes(options: { definition?: unknown; steps?: unknown }) {
  const definition = storedDefinition(options?.definition);
  if (!definition) return null;
  const steps = Array.isArray(options.steps)
    ? options.steps.filter((step): step is StepView => isObject(step) && typeof step.name === 'string')
    : [];
  const view = lanesOf(definition, steps);
  return {
    ...view,
    lanes: view.lanes.map((lane) => ({
      ...lane,
      id: `lane:${lane.index}`,
      steps: lane.steps.map((step, at) => ({ ...step, id: `step:${lane.index}:${at}` })),
    })),
  };
}

const requirementsOf = (draft: WorkflowDraft, name: string): Requirement[] => [...(draft.states[name]?.requires ?? [])];

/** What one command does to a draft: the next draft, or why it cannot be made. */
function applied(edit: WorkflowEdit, command: Record<string, unknown>): DraftEdit | null {
  const d = edit.draft;
  const name = text(command.name);
  switch (command.op) {
    case 'setLabel': {
      if (edit.saved) return { refused: 'A saved workflow keeps its name.' };
      const next = workflowNameOf(text(command.label));
      return next ? { ...d, name: next } : { refused: 'A workflow needs a name.' };
    }
    case 'setHint': {
      const { hint: _old, ...rest } = d;
      const hint = text(command.hint).trim();
      return hint ? { ...rest, hint } : rest;
    }
    case 'setEntities':
      return {
        ...d,
        entities: Array.isArray(command.entities)
          ? [...new Set(command.entities.filter((e): e is string => typeof e === 'string' && !!e))]
          : [],
      };
    case 'setRule':
      return RULES.has(command.rule as string)
        ? edits.setRule(d, command.rule as 'next' | 'next-and-back' | 'any')
        : { refused: 'Steps move on to the next, on or back one, or anywhere.' };
    case 'addStep':
      return edits.addStep(d, number(command.lane) ?? -1, text(command.label), optionalText(command.after));
    case 'removeStep':
      return edits.removeStep(d, name);
    case 'moveStep':
      return edits.moveStep(d, name, (number(command.by) ?? 1) < 0 ? -1 : 1);
    case 'renameStep':
      return edits.renameStep(d, name, text(command.label));
    case 'setStepHint':
      return edits.setStepHint(d, name, text(command.hint));
    case 'updateStep': {
      let next: DraftEdit = d;
      if (typeof command.hint === 'string') next = edits.setStepHint(next, name, command.hint);
      const approvals = number(command.approvals);
      const kind = typeof command.kind === 'string' ? command.kind : undefined;
      if (!isRefusal(next) && (approvals !== undefined || kind !== undefined)) {
        const current = next.states[name]?.requires ?? [];
        const before = current.find((r) => r.kind === 'approvals');
        const count = approvals ?? (before?.kind === 'approvals' ? (before.count ?? 1) : 1);
        const rule = approvalsRule(count, kind ?? (before?.kind === 'approvals' ? kindOf(before.from) : ''));
        const rest = current.filter((r) => r.kind !== 'approvals');
        next = edits.setRequirements(next, name, rule ? [rule, ...rest] : rest);
      }
      // Renamed last: everything above names the step as it was.
      if (!isRefusal(next) && typeof command.label === 'string') next = edits.renameStep(next, name, command.label);
      return next;
    }
    case 'addBranch':
      return edits.addBranch(d, text(command.from), text(command.label), optionalText(command.rejoins));
    case 'setBranchEnd':
      return edits.setBranchEnd(d, number(command.lane) ?? -1, optionalText(command.rejoins));
    case 'addException':
      return edits.addException(d, text(command.from), text(command.to));
    case 'removeException':
      return edits.removeException(d, text(command.from), text(command.to));
    case 'addEvidence': {
      const entity = text(command.entity);
      if (!entity) return { refused: 'Say what kind of record has to be there.' };
      const min = number(command.min) ?? 1;
      const via = text(command.via);
      const requirement: Requirement = {
        kind: 'evidence',
        ...evidenceSubjectOf(entity),
        ...(min !== 1 ? { min } : {}),
        ...(via ? { via: { relation: via } } : {}),
      };
      return edits.setRequirements(d, name, [...requirementsOf(d, name), requirement]);
    }
    case 'removeEvidence': {
      const index = number(command.index) ?? -1;
      let seen = -1;
      const kept = requirementsOf(d, name).filter((r) => r.kind !== 'evidence' || ++seen !== index);
      return edits.setRequirements(d, name, kept);
    }
    default:
      return null;
  }
}

/**
 * The edit with one command applied: the next draft with `refused` empty, or the draft as it was with
 * `refused` saying why. A command the editor does not know leaves the edit as it was; null when
 * `edit` is not an edit.
 */
export function workflowDraftApply(options: { edit?: unknown; command?: unknown }): WorkflowEdit | null {
  const edit = editFrom(options?.edit);
  if (!edit) return null;
  if (!isObject(options.command)) return edit;
  const next = applied(edit, options.command);
  if (!next) return edit;
  if (isRefusal(next)) return { ...edit, refused: next.refused };
  return { ...edit, draft: next, refused: '' };
}

/** The definition the draft says: what saving writes. Null when `edit` is not an edit. */
export function workflowDefinition(options: { edit?: unknown }): WorkflowDefinition | null {
  const edit = editFrom(options?.edit);
  return edit ? definitionOf(edit.draft) : null;
}

/**
 * The draft as the editor draws it: its lanes and steps (each with an `id` by its place, so a list
 * drawn with `$each` keeps every row while one changes, renamed included), whether it differs from what was saved, and what a
 * backend would refuse — a name another workflow in `workflows` already has, and anything the
 * backend's `capabilities` cannot hold. `labels` are the space's involvement kinds, whose names an
 * approval rule's kind reads as. Null when `edit` is not an edit.
 */
/**
 * A definition as text that two of the same meaning share: keys in order, and the moves in order of
 * where they go from and to, since which order they are listed in says nothing. A flow opened and not
 * touched is not changed because the lanes list its moves in another order than it was saved in.
 */
function canonical(definition: WorkflowDefinition): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : isObject(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, sorted(value[key])]),
          )
        : value;
  const moves = [...definition.transitions].sort((a, b) => `${a.from}>${a.to}`.localeCompare(`${b.from}>${b.to}`));
  return JSON.stringify(sorted({ ...definition, transitions: moves }));
}

export function workflowDraftView(options: {
  edit?: unknown;
  workflows?: unknown;
  capabilities?: unknown;
  labels?: unknown;
}): WorkflowDraftView | null {
  const edit = editFrom(options?.edit);
  if (!edit) return null;
  const kinds = new Map<string, string>();
  if (Array.isArray(options.labels)) {
    for (const row of options.labels) {
      if (isObject(row) && typeof row.slug === 'string' && typeof row.name === 'string') kinds.set(row.slug, row.name);
    }
  }
  const capabilities = isObject(options.capabilities)
    ? (options.capabilities as unknown as WorkflowCapabilities)
    : undefined;
  const definition = definitionOf(edit.draft);
  const view = editorView(
    definition,
    { state: stateLabelOf, kind: (slug) => kinds.get(slug) ?? stateLabelOf(slug) },
    edit.draft.model,
  );
  const taken =
    !edit.saved &&
    Array.isArray(options.workflows) &&
    options.workflows.some((w) => isObject(w) && w.name === edit.draft.name);
  /*
    Ids by place, not by name: a step's name is what renaming it changes, and a list keeps a row by its
    id only while the row before it keeps its id too. By place, renaming a step changes that row's
    words and nothing else is drawn again.
  */
  return {
    ...view,
    lanes: view.lanes.map((lane) => ({
      ...lane,
      id: `lane:${lane.index}`,
      steps: lane.steps.map((step, at) => ({ ...step, id: `step:${lane.index}:${at}` })),
    })),
    steps: view.steps.map((step, at) => ({ ...step, id: `step:${at}` })),
    label: workflowLabelOf(edit.draft.name),
    isNew: !edit.saved,
    dirty: !edit.saved || canonical(edit.saved) !== canonical(definition),
    problems: [
      ...(taken ? [`There is already a workflow called "${workflowLabelOf(edit.draft.name)}".`] : []),
      ...validateWorkflowDefinition(definition, capabilities),
    ],
    refused: edit.refused,
    moves: definition.transitions.map((t) => ({
      id: `${t.from}>${t.to}`,
      from: t.from,
      to: t.to,
      fromLabel: stateLabelOf(t.from),
      toLabel: stateLabelOf(t.to),
      // What the move is called, where it is named ("Commit", "Hand over"); empty where it is not.
      name: t.name ?? '',
    })),
    side: flowShape(definition).side.map((name) => ({ name, label: stateLabelOf(name) })),
  };
}
