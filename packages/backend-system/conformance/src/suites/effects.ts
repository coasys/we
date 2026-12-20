/**
 * The effect summary as vectors: an operation's definition, what it may write (`execution.md`, "The
 * effect summary"), and what invoking it needs under one host's permission table ("Permission and
 * confirmation").
 *
 * The summary is the spec's, the same on every implementation. The permission is a host's: it maps
 * entities to that host's groups. Each file carries one table, so a second host can check its reading
 * of the rule against the reference: the format's file an example table over its neutral entities,
 * and WE's core file WE's own, which a test in the app shell holds WE's table to.
 * Under it, holding an operation needs the widest group an entity the summary names reaches (an
 * entity not in the table is in the default group); a category the summary names is an entity chosen
 * at call time, judged then, and is listed under `chosen` rather than widening the group.
 *
 * The suite's own small cases, one for each rule, are the format's; every core operation has a case
 * of its own in WE's file.
 */
import type { OperationDefinition } from '@we/backend-shared';
import { callsOf, effectSummary, type OperationEffects } from '@we/entities';
import { CORE_OPERATIONS } from '@we/entities/manifest';

import { permissionOf as readPermission } from '../../runners/operations.mjs';
import { operationsHeader } from '../vectorSets';

/**
 * The table the format's cases are read through: an example host's, over the cases' neutral entities,
 * so a host checks its reading of the rule without adopting WE's groups.
 */
export const FORMAT_EFFECT_GROUPS = {
  default: 'content',
  width: ['content', 'reactions', 'settings', 'library'],
  entities: { Document: 'library', Reaction: 'reactions', ReactionType: 'reactions', Status: 'settings' } as Record<
    string,
    string
  >,
};

/** WE's permission table: entity to group, and the groups narrowest first. */
export const EFFECT_GROUPS = {
  default: 'content',
  width: ['content', 'signals', 'space-settings', 'agent', 'library'],
  entities: {
    AgentSettings: 'agent',
    Conversation: 'agent',
    DirectMessage: 'agent',
    InvolvementType: 'space-settings',
    MutedAgent: 'space-settings',
    ReadMarker: 'agent',
    RelationshipType: 'space-settings',
    Shape: 'space-settings',
    Signal: 'signals',
    SignalType: 'signals',
    Space: 'space-settings',
    SpaceLandmark: 'space-settings',
    SpacePreference: 'agent',
    SpaceTemplatePreference: 'agent',
    TaskState: 'space-settings',
    Template: 'library',
    Theme: 'library',
    TypeStyle: 'space-settings',
  } as Record<string, string>,
};

export interface EffectCase {
  id: string;
  note: string;
  operation: OperationDefinition;
  /** Operations the case's operation calls, by qualified name. */
  calls?: Record<string, OperationDefinition>;
}

export interface EffectPermission {
  group: string;
  chosen: string[];
  destructive: boolean;
  writes: boolean;
}

const op = (steps: unknown[], extra: Record<string, unknown> = {}) =>
  ({ description: 'A case.', steps, ...extra }) as unknown as OperationDefinition;
const id = { $: 'id' };
const kind = { $: 'kind' };

const SUITE_CASES: EffectCase[] = [
  {
    id: 'effects.one-create',
    note: 'one create: not bulk, not destructive, in the default group',
    operation: op([{ create: { entity: 'Item', fields: { kind: 'note' } } }]),
  },
  {
    id: 'effects.reads-only',
    note: 'a find and a check write nothing, so the operation is not a write',
    operation: op([{ find: { as: 'f', entity: 'Status' } }, { check: { condition: true, error: 'no' } }], {
      errors: { no: 'No.' },
    }),
  },
  {
    id: 'effects.loop-is-bulk',
    note: 'a create and a link inside a forEach make the operation bulk',
    operation: op([
      {
        forEach: {
          in: { $: 'items' },
          as: 'item',
          steps: [
            { create: { as: 'made', entity: 'Item', fields: { kind: 'note' } } },
            { link: { entity: 'Item', id, relation: 'contents', target: { $: 'made.id' } } },
          ],
        },
      },
    ]),
  },
  {
    id: 'effects.parent',
    note: 'a create under a parent adds to the parent’s relation, under * when the parent names no entity',
    operation: op([
      { create: { entity: 'Reaction', fields: { value: 1 }, parent: { id, relation: 'reactions' } } },
      {
        create: {
          entity: 'Text',
          fields: { text: 'x' },
          parent: { id, relation: 'contents', entity: 'Item' },
        },
      },
    ]),
  },
  {
    id: 'effects.widest-group',
    note: 'a write of a status beside an item needs settings, the wider of the two groups',
    operation: op([
      { create: { entity: 'Item', fields: { kind: 'post' } } },
      { update: { entity: 'Status', id, fields: { name: 'Done' } } },
    ]),
  },
  {
    id: 'effects.library',
    note: 'an edit of a document is the library’s, the widest group',
    operation: op([{ update: { entity: 'Document', id, fields: { name: 'x' } } }]),
  },
  {
    id: 'effects.delete-is-destructive',
    note: 'a delete makes the operation destructive',
    operation: op([{ delete: { entity: 'Item', id } }]),
  },
  {
    id: 'effects.delete-own',
    note: 'a delete of only the invoker’s own record is deleteOwn, and not destructive',
    operation: op([{ delete: { entity: 'Reaction', id, own: true } }]),
  },
  {
    id: 'effects.unlink',
    note: 'an unlink removes from a relation, and is destructive',
    operation: op([{ unlink: { entity: 'Item', id, relation: 'contents', target: { $: 'card' } } }]),
  },
  {
    id: 'effects.unlink-move',
    note: 'an unlink that moves the record to another holder is a move, and is not destructive',
    operation: op([
      { unlink: { entity: 'Item', id, relation: 'contents', target: { $: 'card' }, moveTo: { $: 'card' } } },
    ]),
  },
  {
    id: 'effects.set-relation',
    note: 'a setRelation adds and removes, and is destructive',
    operation: op([{ setRelation: { entity: 'Item', id, relation: 'contents', targets: [] } }]),
  },
  {
    id: 'effects.set-relation-keep',
    note: 'a setRelation that keeps what it leaves out only adds, and is not destructive',
    operation: op([{ setRelation: { entity: 'Item', id, relation: 'contents', targets: [], keep: true } }]),
  },
  {
    id: 'effects.relation-by-expression',
    note: 'a relation chosen by expression is recorded as *',
    operation: op([{ link: { entity: 'Item', id, relation: { $: 'relation' }, target: { $: 'card' } } }]),
  },
  {
    id: 'effects.one-of-names',
    note: 'an entity chosen among names records under each name, and the group is the widest of them',
    operation: op([{ update: { entity: kind, oneOf: ['Item', 'ReactionType'], id, fields: { $: 'fields' } } }]),
  },
  {
    id: 'effects.per-call-any',
    note: 'an entity chosen from any record type is chosen at call time: listed as the category, judged per call, adding nothing to the group',
    operation: op([{ delete: { entity: kind, oneOf: [{ category: 'any' }], id } }]),
  },
  {
    id: 'effects.per-call-blockable',
    note: 'a create of any block type records under the category, chosen at call time, beside a named write that sets the group',
    operation: op([
      { create: { as: 'post', entity: 'Item', fields: { kind: 'post' } } },
      {
        create: {
          entity: kind,
          oneOf: [{ category: 'blockable' }],
          fields: { $: 'fields' },
          parent: { id: { $: 'post.id' }, relation: 'contents', entity: 'Item' },
        },
      },
    ]),
  },
  {
    id: 'effects.when-ignored',
    note: 'a step a when may skip is still counted: the summary says what the operation could write',
    operation: op([{ delete: { entity: 'Status', id }, when: false }]),
  },
  {
    id: 'effects.call',
    note: 'what a called operation writes is the caller’s, and a call from a loop makes it bulk',
    operation: op([
      { forEach: { in: { $: 'items' }, as: 'item', steps: [{ call: { operation: 'conformance.react' } }] } },
    ]),
    calls: {
      'conformance.react': op([
        { create: { entity: 'Reaction', fields: { value: 1 }, parent: { id, relation: 'reactions' } } },
      ]),
    },
  },
  {
    id: 'effects.delete-restorable',
    note: 'a delete keeping what makes the record again is deleteRestorable, and not destructive',
    operation: op([{ delete: { entity: 'Reaction', id, inverse: { fields: ['value'] } } }]),
  },
  {
    id: 'effects.delete-duplicate',
    note: 'a delete of a checked duplicate is deleteDuplicate, and not destructive',
    operation: op([
      {
        delete: {
          entity: 'Item',
          id,
          duplicateOf: { $: 'card' },
          same: ['kind'],
          under: { anchor: 'Item', via: 'contents', anchorId: { $: 'card' } },
        },
      },
    ]),
  },
  {
    id: 'effects.detach',
    note: 'a delete of a record checked to hold nothing is detach, and not destructive',
    operation: op([{ delete: { entity: 'Item', id, unanswered: ['contents'] } }]),
  },
];

/** Code-point order: the one every language reproduces. */
const byCodePoint = (a: string, b: string) => {
  const x = Array.from(a, (char) => char.codePointAt(0)!);
  const y = Array.from(b, (char) => char.codePointAt(0)!);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
};

/**
 * WE's own operations that `operations` call, at any depth, by qualified name in code-point order: what
 * a vector carries so that a runner resolves every call from the file.
 */
export function coreCalls(operations: Record<string, OperationDefinition>): Record<string, OperationDefinition> {
  const found: Record<string, OperationDefinition> = {};
  const visit = (current: OperationDefinition) => {
    for (const name of callsOf(current)) {
      const callee = name.startsWith('core.') ? CORE_OPERATIONS[name.slice('core.'.length)] : undefined;
      if (!callee || name in found) continue;
      found[name] = callee;
      visit(callee);
    }
  };
  for (const op of Object.values(operations)) visit(op);
  return Object.fromEntries(
    Object.keys(found)
      .sort(byCodePoint)
      .map((key) => [key, found[key]]),
  );
}

const CORE_CASES: EffectCase[] = Object.keys(CORE_OPERATIONS)
  .sort()
  .map((name) => {
    const calls = coreCalls({ [name]: CORE_OPERATIONS[name] });
    return {
      id: `effects.core-${name}`,
      note: `WE’s core.${name}`,
      operation: CORE_OPERATIONS[name],
      ...(Object.keys(calls).length ? { calls } : {}),
    };
  });

/** The format's cases, over neutral entities. */
export const EFFECT_CASES: EffectCase[] = SUITE_CASES;

/** WE's core operations, one case each, read through WE's table. */
export const CORE_EFFECT_CASES: EffectCase[] = CORE_CASES;

/** A case's summary, its callees resolved from the case's `calls` alone, as any runner resolves them. */
export function summaryOf(c: Pick<EffectCase, 'operation' | 'calls'>): OperationEffects {
  return effectSummary(c.operation, { operations: (name) => c.calls?.[name] });
}

/**
 * What invoking it needs, read from the summary through the file's table by the spec's rule: the
 * runner's own reading, so WE records the vectors by the rule every runner applies.
 */
export const permissionOf: (summary: OperationEffects, groups?: typeof EFFECT_GROUPS) => EffectPermission = (
  summary,
  groups = EFFECT_GROUPS,
) => readPermission(summary, groups);

/**
 * A file of effect vectors: the table, and per case its definition, callees, summary and permission.
 * `effects.json` holds the format's cases under the example table; `we-core/effects.json` WE's core
 * operations under WE's.
 */
export function recordEffects(profile: 'format' | 'we-core' = 'format') {
  const groups = profile === 'format' ? FORMAT_EFFECT_GROUPS : EFFECT_GROUPS;
  return {
    ...operationsHeader(
      profile === 'format' ? './effects.schema.json' : '../effects.schema.json',
      profile === 'format'
        ? 'Operation definitions and what they may write: summarise each case’s operation, resolving every call from the case’s calls, compare with summary, and read permission from the summary through groups.'
        : 'WE’s core operations and what they may write, one case each, read through WE’s permission table: summarise each, resolving every call from the case’s calls, compare with summary, and read permission through groups.',
    ),
    groups,
    cases: (profile === 'format' ? EFFECT_CASES : CORE_EFFECT_CASES).map((c) => {
      const summary = summaryOf(c);
      return {
        id: c.id,
        note: c.note,
        operation: c.operation,
        ...(c.calls ? { calls: c.calls } : {}),
        summary,
        permission: permissionOf(summary, groups),
      };
    }),
  };
}
