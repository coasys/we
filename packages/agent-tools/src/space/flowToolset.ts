/**
 * flow_list, flow_read, flow_save — the space's flows: the states a kind of record moves through,
 * and what a move into each needs ("two people agree", "a document attached").
 *
 * A space tool, like `theme_create`: a flow is not a record the record toolsets can edit, and saving
 * one is the host's work, through the same port the flows page saves through. The definition is
 * checked here first, with the backend's own rules, so a mistake comes back to the model as a
 * sentence it can act on rather than as a failed write.
 */
import { validateWorkflowDefinition, type WorkflowCapabilities, type WorkflowDefinition } from '@we/backend-shared';

import type { SessionToolset } from '../core/conversation';

export const FLOW_LIST = 'flow_list';
export const FLOW_READ = 'flow_read';
export const FLOW_SAVE = 'flow_save';

/** A flow as the list gives it. */
export interface FlowSummary {
  name: string;
  /** It can be changed here. False for one something else writes, such as the task states. */
  editable: boolean;
  /** How many records are going through it. */
  records: number;
  /** Its states, in order, once its definition has been read. */
  states?: string[];
}

export interface FlowToolsetOptions {
  /** The space's flows. */
  list(): Promise<FlowSummary[]>;
  /** One flow's definition, or `null` when there is none of that name. */
  read(name: string): Promise<WorkflowDefinition | null>;
  /** Save a flow, new or changed. Rejects with the reason when the backend refuses it. */
  save(definition: WorkflowDefinition, isNew: boolean): Promise<void>;
  /** What entering each state takes, in the words a person reads, by state. Absent: the answer names the states alone. */
  needs?(definition: WorkflowDefinition): { state: string; needs: string[] }[];
  /** What this backend can enforce, which the definition is checked against. Absent: not checked. */
  capabilities?: WorkflowCapabilities;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The definition the model wrote, in the port's shape, or what is missing from it. */
function definitionOf(args: Record<string, unknown>): WorkflowDefinition | string {
  const name = typeof args.name === 'string' ? args.name.trim() : '';
  if (!name) return 'Give the flow a `name`: letters and digits, e.g. "TaskReview".';
  if (!Array.isArray(args.states) || !args.states.every(isObject))
    return '`states` is a list of { name, hint?, requires? }, in order: a new record starts in the first.';
  if (!Array.isArray(args.transitions) || !args.transitions.every(isObject))
    return '`transitions` is a list of { from, to, name? }: the only moves anybody may ask for.';
  return {
    name,
    entities: Array.isArray(args.entities) ? args.entities.filter((e): e is string => typeof e === 'string') : [],
    states: args.states.map((s) => ({
      name: text(s.name),
      ...(typeof s.hint === 'string' && s.hint ? { hint: s.hint } : {}),
      ...(Array.isArray(s.requires) && s.requires.length
        ? { requires: s.requires as NonNullable<WorkflowDefinition['states'][number]['requires']> }
        : {}),
    })),
    transitions: args.transitions.map((t) => ({
      from: text(t.from),
      to: text(t.to),
      ...(typeof t.name === 'string' && t.name ? { name: t.name } : {}),
    })),
    ...(typeof args.hint === 'string' && args.hint ? { hint: args.hint } : {}),
  };
}

const REQUIREMENT = {
  type: 'object',
  description:
    'What a move into this state needs. { kind: "approvals", count } — that many different people ask for it. ' +
    '{ kind: "evidence", entity, min?, via? } — records of that kind exist, e.g. a comment in response ' +
    '(via: { relation: "responses" }). ' +
    'An approvals requirement may give a `rule` in place of `count`: { atLeast: n }, { majority: true } (more for ' +
    'than against), { noVeto: true } (nobody against), { ratio: 0.75, of } or { every: true, of } (a share of, or ' +
    'all of, the people `of` names: { role: "member-slug" } or { part: "reviewer" }, people involved in the record ' +
    'that way), and { allOf: [rules] } or { anyOf: [rules] } to combine them. Consent is ' +
    '{ kind: "approvals", rule: { allOf: [{ atLeast: 3 }, { noVeto: true }] } }: three for it and nobody against. ' +
    'noVeto alone passes on the first ask, before anybody could object, so always combine it with atLeast.',
  properties: {
    kind: { type: 'string', enum: ['approvals', 'evidence'] },
    count: { type: 'number' },
    rule: { type: 'object', description: 'In place of `count`: how the votes for and against must fall.' },
    entity: { type: 'string' },
    min: { type: 'number' },
    via: { type: 'object' },
  },
  required: ['kind'],
};

export function createFlowToolset(options: FlowToolsetOptions): SessionToolset {
  return {
    tools: [
      {
        name: FLOW_LIST,
        description: 'The space’s flows: the states a kind of record moves through, and what a move needs.',
        parameters: { type: 'object', properties: {} },
        writes: false,
      },
      {
        name: FLOW_READ,
        description: `One flow as it is defined, to read before changing it with ${FLOW_SAVE}.`,
        parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
        writes: false,
      },
      {
        name: FLOW_SAVE,
        description:
          'Make a flow, or change one: the states a kind of record moves through, in order, the moves between ' +
          'them, and what a move into a state needs — for "moving a task to Done needs two people to agree", a ' +
          'state Done that requires { kind: "approvals", count: 2 }. Give the whole flow; a change replaces it. ' +
          'A board grouped by the flow’s state then shows its states as columns.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Letters and digits, e.g. "TaskReview".' },
            hint: { type: 'string', description: 'One sentence on what the flow is for.' },
            entities: {
              type: 'array',
              items: { type: 'string' },
              description: 'The kinds of record it moves, e.g. ["TaskBlock"]. Empty: any.',
            },
            states: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: 'Letters, digits, "-" and "_", e.g. "Done".' },
                  hint: { type: 'string' },
                  requires: { type: 'array', items: REQUIREMENT },
                },
                required: ['name'],
              },
            },
            transitions: {
              type: 'array',
              items: {
                type: 'object',
                properties: { from: { type: 'string' }, to: { type: 'string' }, name: { type: 'string' } },
                required: ['from', 'to'],
              },
            },
          },
          required: ['name', 'states', 'transitions'],
        },
        writes: true,
        confirm: (args) =>
          `Set how records move${typeof args.name === 'string' && args.name ? ` in the flow ${args.name}` : ''}, for everyone in this space?`,
      },
    ],
    async call(name, args) {
      if (name === FLOW_LIST) {
        const flows = await options.list();
        return {
          text: flows.length ? JSON.stringify(flows) : `This space has no flows yet. Make one with ${FLOW_SAVE}.`,
        };
      }
      if (name === FLOW_READ) {
        const wanted = typeof args.name === 'string' ? args.name : '';
        const definition = wanted ? await options.read(wanted) : null;
        return { text: definition ? JSON.stringify(definition) : `Error: There is no flow called "${wanted}".` };
      }
      if (name === FLOW_SAVE) {
        const definition = definitionOf(args);
        if (typeof definition === 'string') return { text: `Error: ${definition}` };
        const problems = validateWorkflowDefinition(definition, options.capabilities);
        if (problems.length) return { text: `Error: ${problems.join(' ')}` };
        const existing = (await options.list()).find((flow) => flow.name === definition.name);
        if (existing && !existing.editable)
          return { text: `Error: The flow ${definition.name} is kept by the app and cannot be changed here.` };
        const isNew = !existing;
        try {
          await options.save(definition, isNew);
        } catch (error) {
          return { text: `Error: The flow was not saved: ${error instanceof Error ? error.message : String(error)}` };
        }
        // Said back in words, so a rule read another way than it was meant shows before anybody votes under it.
        const needs = (options.needs?.(definition) ?? []).filter((state) => state.needs.length);
        return {
          text: [
            `${isNew ? 'Made' : 'Changed'} the flow ${definition.name}: ${definition.states.map((s) => s.name).join(' → ')}.`,
            ...needs.map((state) => `Entering ${state.state} takes ${state.needs.join(', and ')}.`),
          ].join(' '),
        };
      }
      return { text: `Error: Unknown tool: ${name}` };
    },
  };
}
