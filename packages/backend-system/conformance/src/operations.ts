/**
 * Declared operations, run on every backend: the same definitions, the same invocations, the same
 * records afterwards.
 *
 * The cases are written here; what each one produces is recorded once, on the in-memory backend
 * (`pnpm --filter @we/backend-conformance record:operations`), into
 * `vectors/operations/operations.json`, and every backend's suite runs each vector and compares with
 * what was recorded. So the JSON file is the contract, in a form another implementation can run
 * without reading TypeScript: the entity schemas the cases write, the policy their writes are judged
 * by, and per case a manifest's operations, the records the dataset starts with, an invocation, and
 * then either the result or the error's class and code, and the records the dataset ends with.
 *
 * The file's invoker is a part whoever runs it plays: every case runs as the backend's own agent,
 * with that agent's id put wherever the file names the invoker and read back as the file's name for
 * it. So a created record's author, which a backend stamps from the agent writing, is observed as the
 * invoker on every backend, as the format says it is.
 *
 * Ids are compared exactly: a created record's id is derived from the invocation, so every backend
 * must arrive at the same one. Records are listed by id in code-point order, and a relation's members
 * are compared in order only where the schema says the relation is ordered.
 */
import { readFileSync } from 'node:fs';

import {
  actionOf,
  type ActionRequest,
  type ConsensusRule,
  type DatasetHandle,
  type EntitySchema,
  evaluate,
  type OperationDefinition,
  type Policy,
  PolicyRefusal,
  type PropertySchema,
  type RelationSchema,
} from '@we/backend-shared';
import {
  callsOf,
  type EntityWriteCheck,
  getEntityForDataset,
  type Inverse,
  isOperationError,
  PROTECTED_ENTITIES,
  registerEntityWriteCheck,
  registerOperations,
  revertInverse,
  runOperation,
  unregisterOperations,
} from '@we/entities';
import { CORE_MANIFEST, CORE_OPERATIONS } from '@we/entities/manifest';
import { beforeEach, describe, expect, it } from 'vitest';

import { runCase } from '../runners/operations.mjs';
import { expectCaseMatches } from './expectCase';
import type { ConformanceHarness, ConformanceSubject } from './index';
import { coreCalls } from './suites/effects';
import { operationsHeader, type VectorSetHeader } from './vectorSets';

/** The namespace the cases' operations are registered under. */
export const VECTOR_NAMESPACE = 'conformance';

/** Who every case invokes as. A literal, so a result that names the invoker reads the same everywhere. */
export const VECTOR_INVOKER = 'did:example:invoker';

/**
 * The policy the format's cases run under: the narrowest one that gives a refusal and an author
 * something to decide. Anyone may write anything, an item is deleted only by its author, and a label
 * only made by a curator, which the invoker is not. Frozen, since nothing here may change it.
 */
export const VECTOR_POLICY: VectorPolicy = {
  rules: {
    format: 1,
    frozen: true,
    permissions: [
      { action: '*', by: ['anyone'] },
      { action: 'Item.delete', by: ['author'] },
      { action: 'Label.create', by: [{ role: 'curator' }] },
    ],
  },
  invoker: { member: true, roles: [] },
};

/** The policy WE's own operations run under: the same rules, over WE's entities. */
export const CORE_VECTOR_POLICY: VectorPolicy = {
  rules: {
    format: 1,
    frozen: true,
    permissions: [
      { action: '*', by: ['anyone'] },
      { action: 'CollectionBlock.delete', by: ['author'] },
      { action: 'TagBlock.create', by: [{ role: 'curator' }] },
    ],
  },
  invoker: { member: true, roles: [] },
};

/**
 * The entities the format's cases run over: a few neutral ones, so a host passes them without
 * adopting WE's domain. An item is anything that holds others (`contents`, ordered; `cites`, a
 * set); a card is a second record type to collide with; a label is one only a curator makes; a
 * status is keyed by its slug. The access-control entities are the format's, with WE's fields.
 */
export const FORMAT_ENTITIES: Record<string, VectorEntity> = {
  Card: { properties: { status: { type: 'string' }, title: { type: 'string', required: true } }, relations: {} },
  Item: {
    properties: { kind: { type: 'string' }, slug: { type: 'string' }, title: { type: 'string' } },
    relations: {
      contents: { target: 'Item', cardinality: 'many', ordered: true },
      cites: { target: 'Item', cardinality: 'many' },
    },
  },
  Label: { properties: { name: { type: 'string', required: true } }, relations: {} },
  Policy: { properties: { document: { type: 'json', required: true } }, relations: {} },
  Role: {
    properties: {
      description: { type: 'string', default: '' },
      name: { type: 'string', required: true, default: '' },
      slug: { type: 'string', default: '' },
    },
    relations: {},
  },
  RoleGrant: {
    properties: {
      agent: { type: 'string', required: true, default: '' },
      role: { type: 'string', required: true, default: '' },
    },
    relations: {},
    appendOnly: true,
  },
  RoleRevocation: {
    properties: { grant: { type: 'string', required: true, default: '' } },
    relations: {},
    appendOnly: true,
  },
  Status: { properties: { name: { type: 'string', required: true }, slug: { type: 'string' } }, relations: {} },
  Wiring: {
    properties: {
      bundle: { type: 'string', required: true, default: '' },
      slots: { type: 'json', required: true },
    },
    relations: {},
    appendOnly: true,
  },
};

/** A record the dataset starts with. */
export interface SeedRecord {
  entity: string;
  id: string;
  fields: Record<string, unknown>;
  /** Relations to set once every seed record exists, by name, as ids in order. */
  relations?: Record<string, string[]>;
}

/**
 * What is read back after the operation: these fields and relations of every record of the entity.
 * `fields` may name `author`, the record metadata a backend stamps from the agent writing.
 */
export interface Observation {
  entity: string;
  fields: string[];
  relations: string[];
}

export interface OperationCase {
  id: string;
  note: string;
  /**
   * Why the case no longer holds — the operation it ran changed incompatibly. A retired case keeps its
   * id, so nothing reuses it, and its vector carries only `id`, `note` and this.
   */
  retired?: string;
  operations: Record<string, OperationDefinition>;
  dataset: SeedRecord[];
  /** The bare name; it runs as `conformance.<name>`. */
  operation: string;
  args: Record<string, unknown>;
  /**
   * Run as a workflow's completion: the record that completed and its entity, the call's args (read
   * from `this` and `receipt`, in place of `args`) and the receipt. The steps then reach only the
   * closed list.
   */
  completion?: VectorCompletion;
  /**
   * Somebody other than the invoker the dataset was seeded by, for a case about what may be done to
   * another person's records. Such a case ends before anything is written: the runner's agent is the
   * only writer there is. One whose `invokerDids` names the file's invoker may write, since the
   * runner's agent is then another of the invoker's keys.
   */
  invoker?: string;
  /**
   * Every DID that is the invoker, as a host binds them (`invokerDids`): the invoker's own key first,
   * the person last. The file's invoker may be one of them, which is how a case says a record the
   * runner's agent seeded was written on another of the invoker's devices. Absent: `[invoker]`.
   */
  invokerDids?: string[];
  invocationId: string;
  invokedAt: string;
  /**
   * Records another writer commits while the operation runs: after its first `expect` find has read,
   * and before the operation ends. What an `expect` exists to notice.
   */
  concurrent?: SeedRecord[];
  /**
   * The dataset's identity domain, for a case about a dataset that names itself by a record (a
   * space); `{ arriving: true }` for one naming itself by a record the agent does not hold yet.
   * Absent: none.
   */
  domain?: string | { arriving: true };
  /** The manifest version the caller wrote against, for a case about calling the wrong one. Absent: none given. */
  version?: string;
  /** Entities the host refuses this caller when a step chooses them at call time. Absent: none. */
  deniedChosen?: string[];
  /**
   * Run asking for what undoes it (`inverse: true`), so the outcome carries the recorded inverse and
   * whether the run deleted something it cannot put back.
   */
  inverse?: true;
  /**
   * Replay this inverse instead of running an operation (`revertInverse`), with `invocationId` as the
   * replay's: the outcome says whether it applied and, when it did, what undoes it and the ids of the
   * records it made again.
   */
  revert?: Inverse;
  observe: Observation[];
}

/** A run as a workflow's completion, as a vector states it. */
export interface VectorCompletion {
  /** The record the run is on, and its entity; both absent for a run about no record. */
  record?: string;
  entity?: string;
  args?: Record<string, unknown>;
  receipt?: Record<string, unknown>;
  /** What an opened run was asked with: every id they name is on the closed list. */
  params?: Record<string, unknown>;
  /** The rule the move met. An operation needing agreement runs only when it asks at least as much. */
  agreed?: ConsensusRule;
}

/** A property as a vector states it: only what changes what an operation reads or writes. */
export type VectorProperty = Pick<PropertySchema, 'type' | 'required' | 'default'>;

/** A relation as a vector states it. `ordered` is what decides how its members are compared. */
export type VectorRelation = Pick<RelationSchema, 'target' | 'cardinality' | 'ordered' | 'reverseOf'>;

/** An entity schema as a vector states it, in the format's data model. */
export interface VectorEntity {
  properties: Record<string, VectorProperty>;
  relations: Record<string, VectorRelation>;
  abstract?: boolean;
  blockable?: boolean;
  appendOnly?: boolean;
}

/**
 * The write check the vectors run under: the dataset's policy, and what is true of the invoker.
 *
 * In WE's policy format, the one the host evaluates: a write is allowed when a permission governing
 * its action reaches the writer. A permission naming an action exactly is the only kind that governs
 * it; otherwise the wildcards do (`*` is every action but the access-control entities'). `anyone` is
 * every writer, `author` the author of the record acted on (for a create, the writer), `{ role }`
 * whoever holds that role.
 */
export interface VectorPolicy {
  rules: Policy;
  invoker: { member: boolean; roles: string[] };
}

/** One recorded case: the case as data, and what running it produced. */
export interface OperationVector {
  id: string;
  note: string;
  /** The case's operation, and any operation of the suite's it calls. Its entities are the file's. */
  manifest: { version: string; operations: Record<string, OperationDefinition> };
  /**
   * WE's own operations the case's operations call, at any depth, by qualified name (`core.thread`)
   * — registered under their own namespaces by whoever runs the vector, as a call names them.
   */
  calls: Record<string, OperationDefinition>;
  dataset: SeedRecord[];
  operation: string;
  args: Record<string, unknown>;
  completion?: VectorCompletion;
  invoker: string;
  invokerDids?: string[];
  invocationId: string;
  invokedAt: string;
  concurrent?: SeedRecord[];
  domain?: string | { arriving: true };
  version?: string;
  deniedChosen?: string[];
  inverse?: true;
  revert?: Inverse;
  observe: Observation[];
  outcome:
    | { result: unknown; inverse?: Inverse; destroyed?: boolean }
    | { applied: true; inverse: Inverse; ids: Record<string, string> }
    | { applied: false }
    | { error: { class: string; code: string } };
  records: Record<string, ObservedRecord[]>;
}

/** A case retired from the file: its id kept, so nothing reuses it, and why. */
export interface RetiredVector {
  id: string;
  note: string;
  retired: string;
}

/** Whether a recorded case is a retired one, run by nobody. */
export const isRetired = (vector: OperationVector | RetiredVector): vector is RetiredVector => 'retired' in vector;

/** A vector before it has been run. */
export type VectorInput = Omit<OperationVector, 'outcome' | 'records'>;

/** The whole file: what every case shares, and the cases. */
export interface OperationVectorFile extends VectorSetHeader {
  /** Every entity a case names, and every entity those relate to, by name. */
  entities: Record<string, VectorEntity>;
  /** The access-control entities: no operation may write one. */
  protectedEntities: string[];
  policy: VectorPolicy;
  cases: (OperationVector | RetiredVector)[];
}

/** What a vector runs against, from its file. */
export type VectorContext = Pick<OperationVectorFile, 'entities' | 'policy'>;

export type ObservedRecord = Record<string, unknown> & { id: string };

const ITEMS: Observation = {
  entity: 'Item',
  fields: ['kind', 'title', 'slug'],
  relations: ['contents'],
};

const link = (of: string, target: string) => ({
  link: { entity: 'Item', id: { $: of }, relation: 'contents', target: { $: target } },
});

const OPERATIONS: Record<string, OperationDefinition> = {
  makeBoard: {
    description: 'A board and a column under it for each column given.',
    params: { title: { type: 'string', required: true }, columns: { type: 'list', required: true } },
    steps: [
      { create: { as: 'board', entity: 'Item', fields: { kind: 'board', title: { $: 'title' } } } },
      {
        forEach: {
          in: { $: 'columns' },
          as: 'col',
          steps: [
            {
              create: {
                as: 'column',
                entity: 'Item',
                fields: { kind: 'column', title: { $: 'col.title' } },
              },
            },
            link('board.id', 'column.id'),
          ],
        },
      },
    ],
    returns: { $: 'board.id' },
  },
  ensureTag: {
    description: 'The tag with this slug, made when there is none.',
    params: { slug: { type: 'string', required: true } },
    steps: [
      { find: { as: 'found', entity: 'Item', where: { kind: 'tag', slug: { $: 'slug' } } } },
      {
        create: { as: 'made', entity: 'Item', fields: { kind: 'tag', slug: { $: 'slug' } } },
        when: { $: 'count(found) == 0' },
      },
    ],
    returns: { $: 'count(found) ? first(found).id : made.id' },
  },
  guarded: {
    description: 'Makes a note, checks, and makes another — so a failed check must take the first back.',
    params: { n: { type: 'number', required: true } },
    errors: { tooBig: 'The number is too big.' },
    steps: [
      { create: { entity: 'Item', fields: { kind: 'note', title: 'before' } } },
      { check: { condition: { $: 'n < 10' }, error: 'tooBig' } },
      { create: { entity: 'Item', fields: { kind: 'note', title: 'after' } } },
    ],
  },
  writeTwice: {
    description: 'Makes a note and retitles it in the same operation.',
    steps: [
      { create: { as: 'note', entity: 'Item', fields: { kind: 'note', title: 'first' } } },
      { update: { entity: 'Item', id: { $: 'note.id' }, fields: { title: 'second' } } },
    ],
    returns: { $: 'note.id' },
  },
  touchTags: {
    description: 'Marks every tag as seen, one at a time, and answers with the tags it found.',
    steps: [
      { find: { as: 'tags', entity: 'Item', where: { kind: 'tag' }, order: { slug: 'asc' } } },
      {
        forEach: {
          in: { $: 'tags' },
          as: 'tag',
          steps: [{ update: { entity: 'Item', id: { $: 'tag.id' }, fields: { title: 'seen' } } }],
        },
      },
    ],
    returns: { $: 'tags.map(t, t.id)' },
  },
  adopt: {
    description: 'Puts a record under another, strictly: refused when it is there already.',
    params: { parent: { type: 'string', required: true }, child: { type: 'string', required: true } },
    steps: [
      {
        link: {
          entity: 'Item',
          id: { $: 'parent' },
          relation: 'contents',
          target: { $: 'child' },
          strict: true,
        },
      },
    ],
  },
  expecting: {
    description: 'Reads the notes, expecting them to stay as read, and makes a tag.',
    steps: [
      { find: { as: 'notes', entity: 'Item', where: { kind: 'note' }, expect: true } },
      { create: { entity: 'Item', fields: { kind: 'tag', slug: 'seen' } } },
    ],
    returns: { $: 'count(notes)' },
  },
  walkTwoDeep: {
    description: 'The titles of what is under a record, two levels down.',
    params: { root: { type: 'string', required: true } },
    steps: [
      {
        find: {
          as: 'found',
          entity: 'Item',
          scope: { anchor: 'Item', via: 'contents', anchorId: { $: 'root' }, levels: [10, 10] },
          order: { title: 'asc' },
        },
      },
    ],
    returns: { $: 'found.map(r, r.title)' },
  },
  walkAll: {
    description: 'The titles of everything under a record, however deep.',
    params: { root: { type: 'string', required: true } },
    steps: [
      {
        find: {
          as: 'found',
          entity: 'Item',
          scope: { anchor: 'Item', via: 'contents', anchorId: { $: 'root' }, transitive: true },
          order: { title: 'asc' },
        },
      },
    ],
    returns: { $: 'found.map(r, r.title)' },
  },
  otherTags: {
    description: 'The tags whose slug is not garden, a tag with no slug among them.',
    steps: [
      {
        find: {
          as: 'found',
          entity: 'Item',
          where: { kind: 'tag', NOT: { slug: 'garden' } },
          order: { title: 'asc' },
        },
      },
    ],
    returns: { $: 'found.map(r, r.title)' },
  },
  noteThenTag: {
    description: 'Makes a note and then a label, which the policy lets only a curator make.',
    steps: [
      { create: { entity: 'Item', fields: { kind: 'note', title: 'before' } } },
      { create: { entity: 'Label', fields: { name: 'garden' } } },
    ],
  },
  orderKept: {
    description: 'Puts the items named first, keeping the rest after them in the order they held.',
    params: { parent: { type: 'string', required: true }, ids: { type: 'list', required: true } },
    steps: [
      {
        setRelation: {
          entity: 'Item',
          id: { $: 'parent' },
          relation: 'contents',
          targets: { $: 'ids' },
          keep: true,
        },
      },
    ],
  },
  takeBack: {
    description: 'Deletes a record, only if the invoker made it.',
    params: { id: { type: 'string', required: true } },
    steps: [{ delete: { entity: 'Item', id: { $: 'id' }, own: true } }],
  },
  makeAndDrop: {
    description: 'Makes a note and deletes it, which only its author may.',
    steps: [
      { create: { as: 'note', entity: 'Item', fields: { kind: 'note', title: 'brief' } } },
      { delete: { entity: 'Item', id: { $: 'note.id' } } },
    ],
  },
  note: {
    description: 'A note with this title.',
    params: { title: { type: 'string', required: true } },
    steps: [{ create: { as: 'made', entity: 'Item', fields: { kind: 'note', title: { $: 'title' } } } }],
    returns: { $: 'made.id' },
  },
  noteThroughCall: {
    description: 'A note made by calling the operation that makes one.',
    params: { title: { type: 'string', required: true } },
    steps: [{ call: { as: 'made', operation: 'conformance.note', args: { title: { $: 'title' } } } }],
    returns: { $: 'made' },
  },
  maybeNote: {
    description: 'A note when asked for one, and whether it was made.',
    params: { make: { type: 'boolean', required: true } },
    steps: [
      {
        create: { as: 'made', entity: 'Item', fields: { kind: 'note', title: 'maybe' } },
        when: { $: 'make' },
      },
    ],
    returns: { $: "made.id ?? 'absent'" },
  },
  writeChosen: {
    description: 'Makes a note, then a record of the entity it is given, from a list naming a protected one.',
    params: { entity: { type: 'string', required: true } },
    steps: [
      { create: { entity: 'Item', fields: { kind: 'note', title: 'before' } } },
      { create: { entity: { $: 'entity' }, oneOf: ['Item', 'Policy'], fields: {} } },
    ],
  },
  /*
    Records keyed by identity: their ids derive from the entity and the slug, never the invocation.
  */
  nameState: {
    description: 'A status, keyed by its slug.',
    params: { slug: { type: 'string', required: true } },
    steps: [
      {
        create: {
          as: 'made',
          entity: 'Status',
          identity: ['slug'],
          fields: { name: { $: 'slug' }, slug: { $: 'slug' } },
        },
      },
    ],
    returns: { $: 'made.id' },
  },
  nameStateTwice: {
    description: 'The same status named twice in one operation, and a note before it.',
    params: { slug: { type: 'string', required: true } },
    steps: [
      { create: { entity: 'Item', fields: { kind: 'note', title: 'before' } } },
      { create: { entity: 'Status', identity: ['slug'], fields: { name: 'One', slug: { $: 'slug' } } } },
      { create: { entity: 'Status', identity: ['slug'], fields: { name: 'Two', slug: { $: 'slug' } } } },
    ],
  },
  nameStateBesideNote: {
    description: 'A status keyed by its slug and a note keyed by the invocation, answering both ids.',
    params: { slug: { type: 'string', required: true } },
    steps: [
      {
        create: {
          as: 'state',
          entity: 'Status',
          identity: ['slug'],
          fields: { name: { $: 'slug' }, slug: { $: 'slug' } },
        },
      },
      { create: { as: 'note', entity: 'Item', fields: { kind: 'note', title: { $: 'slug' } } } },
    ],
    returns: { $: '[state.id, note.id]' },
  },
  retitle: {
    description: 'Retitles one note.',
    params: { id: { type: 'string', required: true } },
    steps: [{ update: { entity: 'Item', id: { $: 'id' }, fields: { title: 'retitled' } } }],
  },
  theTag: {
    description: 'The one tag there is, or a failure.',
    steps: [{ find: { as: 'tag', entity: 'Item', where: { kind: 'tag' }, one: true } }],
    returns: { $: 'tag.id' },
  },
  placeAndMove: {
    description: 'Places a record in a holder’s order, then moves it there from the holder it was in.',
    params: {
      from: { type: 'string' },
      to: { type: 'string', required: true },
      target: { type: 'string', required: true },
      order: { type: 'list', required: true },
    },
    steps: [
      { setRelation: { entity: 'Item', id: { $: 'to' }, relation: 'contents', targets: { $: 'order' }, keep: true } },
      {
        unlink: {
          entity: 'Item',
          id: { $: 'from' },
          relation: 'contents',
          target: { $: 'target' },
          moveTo: { $: 'to' },
        },
      },
    ],
  },
  moveInto: {
    description: 'Moves a record from one holder to another, or puts it in one when it is in none.',
    params: {
      from: { type: 'string' },
      to: { type: 'string' },
      target: { type: 'string', required: true },
    },
    steps: [
      {
        unlink: {
          entity: 'Item',
          id: { $: 'from' },
          relation: 'contents',
          target: { $: 'target' },
          moveTo: { $: 'to' },
        },
      },
    ],
  },
  unlinkStrictly: {
    description: 'Takes a record out of a holder, asserting it was in it.',
    params: { holder: { type: 'string', required: true }, target: { type: 'string', required: true } },
    steps: [
      {
        unlink: {
          entity: 'Item',
          id: { $: 'holder' },
          relation: 'contents',
          target: { $: 'target' },
          strict: true,
        },
      },
    ],
  },
  readsNobody: {
    description: 'Titles a note from a name nothing binds.',
    steps: [{ create: { entity: 'Item', fields: { kind: 'note', title: { $: 'nobody' } } } }],
  },
  makesNowhere: {
    description: 'Creates a record of an entity the dataset has no type for.',
    steps: [{ create: { entity: 'Nowhere', fields: { title: 'x' } } }],
  },
  makesChosen: {
    description: 'Creates a record of the entity the caller names, among items only.',
    params: { kind: { type: 'string', required: true } },
    steps: [{ create: { entity: { $: 'kind' }, oneOf: ['Item'], fields: { $: '{ kind: "note" }' } } }],
  },
  makesAny: {
    description: 'Creates a record of whatever entity the caller names, with the fields given.',
    params: { kind: { type: 'string', required: true }, fields: { type: 'object', required: true } },
    steps: [{ create: { entity: { $: 'kind' }, oneOf: [{ category: 'any' }], fields: { $: 'fields' } } }],
  },
  notesFor: {
    description: 'A note per item given.',
    params: { items: { type: 'json', required: true } },
    steps: [
      {
        forEach: {
          in: { $: 'items' },
          as: 'item',
          steps: [{ create: { entity: 'Item', fields: { kind: 'note', title: { $: 'item.title' } } } }],
        },
      },
    ],
  },
  firstTags: {
    description: 'The first tags, as many as asked for.',
    params: { n: { type: 'number', required: true } },
    steps: [{ find: { as: 'tags', entity: 'Item', where: { kind: 'tag' }, limit: { $: 'n' } } }],
    returns: { $: 'count(tags)' },
  },
  callsNowhere: {
    description: 'Calls an operation nobody registered.',
    steps: [{ call: { operation: 'conformance.nowhere' } }],
  },
  deep0: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep1' } }],
  },
  deep1: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep2' } }],
  },
  deep2: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep3' } }],
  },
  deep3: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep4' } }],
  },
  deep4: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep5' } }],
  },
  deep5: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep6' } }],
  },
  deep6: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep7' } }],
  },
  deep7: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep8' } }],
  },
  deep8: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep9' } }],
  },
  deep9: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep10' } }],
  },
  deep10: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep11' } }],
  },
  deep11: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep12' } }],
  },
  deep12: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep13' } }],
  },
  deep13: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep14' } }],
  },
  deep14: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep15' } }],
  },
  deep15: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep16' } }],
  },
  deep16: {
    description: 'One call of a chain seventeen deep.',
    steps: [{ call: { operation: 'conformance.deep17' } }],
  },
  deep17: {
    description: 'The bottom of a chain of calls seventeen deep.',
    steps: [{ create: { entity: 'Item', fields: { kind: 'note', title: 'bottom' } } }],
  },
  linkFour: {
    description: 'Links four records under a holder, in the order given, through an ordered and an unordered relation.',
    params: {
      holder: { type: 'string', required: true },
      first: { type: 'string', required: true },
      second: { type: 'string', required: true },
      third: { type: 'string', required: true },
      fourth: { type: 'string', required: true },
    },
    steps: [
      ...(['first', 'second', 'third', 'fourth'] as const).map((target) => ({
        link: { entity: 'Item', id: { $: 'holder' }, relation: 'contents', target: { $: target } },
      })),
      ...(['first', 'second', 'third', 'fourth'] as const).map((target) => ({
        link: { entity: 'Item', id: { $: 'holder' }, relation: 'cites', target: { $: target } },
      })),
    ],
  },
  retitleTwice: {
    description: 'Retitles an item and gives it a slug, then retitles it again.',
    params: { id: { type: 'string', required: true } },
    steps: [
      { update: { entity: 'Item', id: { $: 'id' }, fields: { title: 'first', slug: 'moved' } } },
      { update: { entity: 'Item', id: { $: 'id' }, fields: { title: 'second' } } },
    ],
  },
  clearTitle: {
    description: 'Clears an item’s title.',
    params: { id: { type: 'string', required: true } },
    steps: [{ update: { entity: 'Item', id: { $: 'id' }, unset: ['title'] } }],
  },
  makeCard: {
    description: 'Makes a card an undo may delete again, and retitles it.',
    params: { title: { type: 'string', required: true } },
    steps: [
      { create: { as: 'card', entity: 'Card', fields: { title: { $: 'title' } }, inverse: true } },
      { update: { entity: 'Card', id: { $: 'card' }, fields: { status: 'new' } } },
    ],
    returns: { $: 'card.id' },
  },
  makeItemUndoably: {
    description: 'Makes an item, asking that an undo may delete it again — which the rule refuses.',
    steps: [{ create: { entity: 'Item', fields: { title: 'kept' }, inverse: true } }],
  },
  dropCard: {
    description: 'Deletes a card, keeping what an undo needs to make it again, unless one of that title is back.',
    params: { id: { type: 'string', required: true }, title: { type: 'string' } },
    steps: [
      {
        delete: {
          entity: 'Card',
          id: { $: 'id' },
          inverse: { fields: ['title', 'status'], unless: { title: { $: 'title' } } },
        },
      },
    ],
  },
  dropCardForGood: {
    description: 'Deletes a card with nothing kept.',
    params: { id: { type: 'string', required: true } },
    steps: [{ delete: { entity: 'Card', id: { $: 'id' } } }],
  },
  regroup: {
    description: 'Puts one item in a holder’s contents, takes another out, and sets what it cites.',
    params: {
      holder: { type: 'string', required: true },
      add: { type: 'string', required: true },
      drop: { type: 'string', required: true },
      cites: { type: 'list', required: true },
    },
    steps: [
      { link: { entity: 'Item', id: { $: 'holder' }, relation: 'contents', target: { $: 'add' } } },
      { unlink: { entity: 'Item', id: { $: 'holder' }, relation: 'contents', target: { $: 'drop' } } },
      { setRelation: { entity: 'Item', id: { $: 'holder' }, relation: 'cites', targets: { $: 'cites' } } },
    ],
  },
  healDuplicate: {
    description: 'Deletes an item as a duplicate of another under the same holder, alike in kind and slug.',
    params: {
      holder: { type: 'string', required: true },
      drop: { type: 'string', required: true },
      keep: { type: 'string', required: true },
    },
    steps: [
      {
        delete: {
          entity: 'Item',
          id: { $: 'drop' },
          duplicateOf: { $: 'keep' },
          same: ['kind', 'slug'],
          under: { anchor: 'Item', via: 'contents', anchorId: { $: 'holder' } },
        },
      },
    ],
  },
  dropUnanswered: {
    description: 'Deletes an item while it holds nothing in either of its relations.',
    params: { id: { type: 'string', required: true } },
    steps: [{ delete: { entity: 'Item', id: { $: 'id' }, unanswered: ['contents', 'cites'] } }],
  },
  stampAs: {
    description: 'Titles an item with who completed it: run as a workflow’s completion.',
    params: { item: { type: 'string', required: true }, by: { type: 'string', required: true } },
    steps: [{ update: { entity: 'Item', id: { $: 'item' }, fields: { title: { $: 'by' } } } }],
    returns: { $: 'by' },
  },
  stampContents: {
    description: 'Titles every item an item holds: what a completion reaches through its relations.',
    params: { item: { type: 'string', required: true } },
    steps: [
      { find: { as: 'held', entity: 'Item', scope: { anchor: 'Item', via: 'contents', anchorId: { $: 'item' } } } },
      {
        forEach: {
          in: { $: 'held' },
          as: 'h',
          steps: [{ update: { entity: 'Item', id: { $: 'h.id' }, fields: { title: 'reached' } } }],
        },
      },
    ],
  },
  renameOnceAgreed: {
    description: 'Titles an item once two agree to it: run only as the completion of its agreement.',
    params: { item: { type: 'string', required: true }, title: { type: 'string', required: true } },
    steps: [{ update: { entity: 'Item', id: { $: 'item' }, fields: { title: { $: 'title' } } } }],
    returns: { $: 'title' },
    agreement: { count: 2, on: { param: 'item', entity: 'Item' } },
  },
  stampById: {
    description: 'Titles one item found by its id.',
    params: { other: { type: 'string', required: true } },
    steps: [
      { find: { as: 'found', entity: 'Item', where: { id: { $: 'other' } }, one: true } },
      { update: { entity: 'Item', id: { $: 'found.id' }, fields: { title: 'reached' } } },
    ],
  },
  moveAcross: {
    description: 'Moves an item from one holder’s contents to another’s.',
    params: {
      from: { type: 'string', required: true },
      to: { type: 'string', required: true },
      item: { type: 'string', required: true },
    },
    steps: [
      {
        unlink: {
          entity: 'Item',
          id: { $: 'from' },
          relation: 'contents',
          target: { $: 'item' },
          moveTo: { $: 'to' },
        },
      },
    ],
  },
};

const AT = '2026-11-24T00:00:00.000Z';
const board = (id: string, invocationId: string, columns: unknown[], note: string): OperationCase => ({
  id,
  note,
  operations: OPERATIONS,
  dataset: [],
  operation: 'makeBoard',
  args: { title: 'Plan', columns },
  invocationId,
  invokedAt: AT,
  observe: [ITEMS],
});
const TODO = { key: 'todo', title: 'To do' };
const DONE = { key: 'done', title: 'Done' };
const TAG = { entity: 'Item', id: 'urn:example:tag-garden', fields: { kind: 'tag', slug: 'garden' } };
/** The ids create-and-link's invocation derives for its board (path `0`) and its done column (`1`, `k=done`, `0`). */
const BOARD = 'urn:uuid:30198dab-4163-8c59-abb3-e132517aa975';
const DONE_COLUMN = 'urn:uuid:b5aaccfb-347d-82b8-844c-ed58404febc5';
/** root holds a and b; a holds a1; a1 holds a1x — three levels under root. */
const TREE: SeedRecord[] = [
  { entity: 'Item', id: 'urn:example:a1x', fields: { kind: 'folder', title: 'a1x' } },
  {
    entity: 'Item',
    id: 'urn:example:a1',
    fields: { kind: 'folder', title: 'a1' },
    relations: { contents: ['urn:example:a1x'] },
  },
  {
    entity: 'Item',
    id: 'urn:example:a',
    fields: { kind: 'folder', title: 'a' },
    relations: { contents: ['urn:example:a1'] },
  },
  { entity: 'Item', id: 'urn:example:b', fields: { kind: 'folder', title: 'b' } },
  {
    entity: 'Item',
    id: 'urn:example:root',
    fields: { kind: 'folder', title: 'root' },
    relations: { contents: ['urn:example:a', 'urn:example:b'] },
  },
];

const CASES: OperationCase[] = [
  board(
    'create-and-link',
    '00000000-0000-4000-8000-000000000001',
    [TODO, DONE],
    'creates a board and its columns, and links each column under it',
  ),
  board(
    'forEach-keys',
    '00000000-0000-4000-8000-000000000001',
    [DONE, TODO],
    'the same invocation with the columns reordered: every record gets the id it got in create-and-link',
  ),
  {
    id: 'upsert-existing',
    note: 'a find that matches skips the guarded create, and the operation returns what it found',
    operations: OPERATIONS,
    dataset: [TAG],
    operation: 'ensureTag',
    args: { slug: 'garden' },
    invocationId: '00000000-0000-4000-8000-000000000002',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'upsert-missing',
    note: 'a find that matches nothing lets the guarded create run, and the operation returns what it made',
    operations: OPERATIONS,
    dataset: [TAG],
    operation: 'ensureTag',
    args: { slug: 'weeds' },
    invocationId: '00000000-0000-4000-8000-000000000003',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'found-carries-id',
    note: 'a found record carries its id: a step reads it by name, and a forEach over found records keys by it',
    operations: OPERATIONS,
    dataset: [TAG, { entity: 'Item', id: 'urn:example:tag-weeds', fields: { kind: 'tag', slug: 'weeds' } }],
    operation: 'touchTags',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000024',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'rollback-on-check',
    note: 'a failed check fails the operation with its named error, and the record made before it does not land',
    operations: OPERATIONS,
    dataset: [],
    operation: 'guarded',
    args: { n: 12 },
    invocationId: '00000000-0000-4000-8000-000000000004',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'second-write',
    note: 'a write to a record created earlier in the same operation lands on it',
    operations: OPERATIONS,
    dataset: [],
    operation: 'writeTwice',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000005',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'strict-link',
    note: 'a strict link to a record already linked fails as alreadyLinked and changes nothing',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:child', fields: { kind: 'card' } },
      {
        entity: 'Item',
        id: 'urn:example:parent',
        fields: { kind: 'board' },
        relations: { contents: ['urn:example:child'] },
      },
    ],
    operation: 'adopt',
    args: { parent: 'urn:example:parent', child: 'urn:example:child' },
    invocationId: '00000000-0000-4000-8000-000000000006',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'set-relation-keep',
    note: 'a setRelation that keeps puts the named members first and every other member after them, in the order they held',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:k1', fields: { kind: 'card', title: 'k1' } },
      { entity: 'Item', id: 'urn:example:k2', fields: { kind: 'card', title: 'k2' } },
      { entity: 'Item', id: 'urn:example:k3', fields: { kind: 'card', title: 'k3' } },
      {
        entity: 'Item',
        id: 'urn:example:holder',
        fields: { kind: 'board', title: 'holder' },
        relations: { contents: ['urn:example:k1', 'urn:example:k2', 'urn:example:k3'] },
      },
    ],
    operation: 'orderKept',
    args: { parent: 'urn:example:holder', ids: ['urn:example:k3'] },
    invocationId: '00000000-0000-4000-8000-000000000090',
    invokedAt: AT,
    observe: [ITEMS],
  },
  /*
    The runner's rules the cases above leave open: a read that must not move under the operation, a
    walk down a relation, a NOT over a field a record lacks, the write check refusing, an id made
    inside a call, a guarded create that does not run, a replay, and a write no operation may make.
  */
  {
    id: 'expect-holds',
    note: 'an expect find that reads the same at the end lets the operation land',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:note', fields: { kind: 'note', title: 'mine' } }],
    operation: 'expecting',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000030',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'expect-changed',
    note: 'a note committed by another writer after the expect find read fails the operation as expectChanged, and its tag does not land',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:note', fields: { kind: 'note', title: 'mine' } }],
    operation: 'expecting',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000031',
    invokedAt: AT,
    concurrent: [{ entity: 'Item', id: 'urn:example:their-note', fields: { kind: 'note', title: 'theirs' } }],
    observe: [ITEMS],
  },
  {
    id: 'find-scope-levels',
    note: 'a find walking two levels down a relation reaches the children and grandchildren, and stops there',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'walkTwoDeep',
    args: { root: 'urn:example:root' },
    invocationId: '00000000-0000-4000-8000-000000000032',
    invokedAt: AT,
    observe: [],
  },
  {
    id: 'find-scope-transitive',
    note: 'a transitive find reaches everything under the record, however deep',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'walkAll',
    args: { root: 'urn:example:root' },
    invocationId: '00000000-0000-4000-8000-000000000033',
    invokedAt: AT,
    observe: [],
  },
  {
    id: 'not-absent',
    note: 'NOT over a comparison matches a record with no value for the field, as well as one with another value',
    operations: OPERATIONS,
    dataset: [
      { ...TAG, fields: { ...TAG.fields, title: 'Garden' } },
      {
        entity: 'Item',
        id: 'urn:example:tag-weeds',
        fields: { kind: 'tag', slug: 'weeds', title: 'Weeds' },
      },
      { entity: 'Item', id: 'urn:example:tag-bare', fields: { kind: 'tag', title: 'Bare' } },
    ],
    operation: 'otherTags',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000034',
    invokedAt: AT,
    observe: [],
  },
  {
    id: 'refused-write',
    note: 'a write the policy refuses fails the operation as refused, and the note made before it does not land',
    operations: OPERATIONS,
    dataset: [],
    operation: 'noteThenTag',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000035',
    invokedAt: AT,
    observe: [ITEMS, { entity: 'Label', fields: ['name'], relations: [] }],
  },
  {
    id: 'author-deletes-own',
    note: 'a record the operation made is its invoker’s, so a policy letting only the author delete lets the operation delete it',
    operations: OPERATIONS,
    dataset: [],
    operation: 'makeAndDrop',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000036',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'call-derived-id',
    note: 'a record made inside a call takes its id from the call’s path, and its author is the invoker',
    operations: OPERATIONS,
    dataset: [],
    operation: 'noteThroughCall',
    args: { title: 'called' },
    invocationId: '00000000-0000-4000-8000-000000000037',
    invokedAt: AT,
    observe: [{ entity: 'Item', fields: ['kind', 'title', 'author'], relations: [] }],
  },
  {
    id: 'when-false-create',
    note: 'a create whose when is false writes nothing, and the name it would have bound reads as no value',
    operations: OPERATIONS,
    dataset: [],
    operation: 'maybeNote',
    args: { make: false },
    invocationId: '00000000-0000-4000-8000-000000000038',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'forEach-replay',
    note: 'create-and-link replayed onto a dataset holding its done column: the replay names the same id for that key, is refused as recordExists, and adds nothing',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: DONE_COLUMN, fields: { kind: 'column', title: 'Done' } }],
    operation: 'makeBoard',
    args: { title: 'Plan', columns: [TODO, DONE] },
    invocationId: '00000000-0000-4000-8000-000000000001',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'create-onto-held-id',
    note: 'a create whose derived id a record of another entity already holds is refused as recordExists',
    operations: OPERATIONS,
    dataset: [{ entity: 'Card', id: BOARD, fields: { title: 'Squatter', status: 'todo' } }],
    operation: 'note',
    args: { title: 'late' },
    invocationId: '00000000-0000-4000-8000-000000000001',
    invokedAt: AT,
    observe: [ITEMS, { entity: 'Card', fields: ['title'], relations: [] }],
  },
  {
    id: 'protected-entity',
    note: 'a write to an access-control entity, chosen at run time, fails as static protectedEntity, and the note made before it does not land',
    operations: OPERATIONS,
    dataset: [],
    operation: 'writeChosen',
    args: { entity: 'Policy' },
    invocationId: '00000000-0000-4000-8000-000000000039',
    invokedAt: AT,
    observe: [ITEMS, { entity: 'Policy', fields: [], relations: [] }],
  },
  {
    id: 'relation-order',
    // Written in the reverse of code-point order, four of them: a backend that loses the written
    // order shows it, rather than happening to answer in it.
    note: 'an ordered relation reads back in the order written, an unordered one compares as a set, and records list by id in code-point order',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:holder', fields: { kind: 'board' } },
      { entity: 'Item', id: 'urn:example:alpha', fields: { kind: 'card' } },
      { entity: 'Item', id: 'urn:example:Zed', fields: { kind: 'card' } },
      { entity: 'Item', id: 'urn:example:Yew', fields: { kind: 'card' } },
      { entity: 'Item', id: 'urn:example:Xi', fields: { kind: 'card' } },
    ],
    operation: 'linkFour',
    args: {
      holder: 'urn:example:holder',
      first: 'urn:example:alpha',
      second: 'urn:example:Zed',
      third: 'urn:example:Yew',
      fourth: 'urn:example:Xi',
    },
    invocationId: '00000000-0000-4000-8000-000000000040',
    invokedAt: AT,
    observe: [{ entity: 'Item', fields: ['kind'], relations: ['contents', 'cites'] }],
  },
  /*
    Identity: the id a keyed create derives is the entity's and the slug's, the same from any
    invocation; a second create of it is refused; and it is never an id an invocation derives.
  */
  {
    id: 'identity-id',
    note: 'a create keyed by identity derives its id from the entity and the slug, not the invocation',
    operations: OPERATIONS,
    dataset: [],
    operation: 'nameState',
    args: { slug: 'blocked' },
    invocationId: '00000000-0000-4000-8000-000000000041',
    invokedAt: AT,
    observe: [{ entity: 'Status', fields: ['name', 'slug'], relations: [] }],
  },
  {
    id: 'identity-id-other-invocation',
    note: 'another invocation naming the same identity derives the same id as identity-id',
    operations: OPERATIONS,
    dataset: [],
    operation: 'nameState',
    args: { slug: 'blocked' },
    invocationId: '00000000-0000-4000-8000-000000000042',
    invokedAt: AT,
    observe: [{ entity: 'Status', fields: ['name', 'slug'], relations: [] }],
  },
  {
    id: 'identity-id-in-space',
    note: 'in a dataset with an identity domain (a space), the same identity derives another id, within that domain',
    operations: OPERATIONS,
    dataset: [],
    operation: 'nameState',
    args: { slug: 'blocked' },
    invocationId: '00000000-0000-4000-8000-000000000041',
    invokedAt: AT,
    domain: 'urn:example:space-a',
    observe: [{ entity: 'Status', fields: ['name', 'slug'], relations: [] }],
  },
  {
    id: 'identity-space-not-ready',
    note: 'in a dataset naming itself by a record not held yet, an identity create is refused as spaceNotReady, never derived without the domain',
    operations: OPERATIONS,
    dataset: [],
    operation: 'nameState',
    args: { slug: 'blocked' },
    invocationId: '00000000-0000-4000-8000-000000000091',
    invokedAt: AT,
    domain: { arriving: true },
    observe: [{ entity: 'Status', fields: ['name', 'slug'], relations: [] }],
  },
  {
    id: 'identity-twice',
    note: 'a second create of the same identity is refused as recordExists, and nothing the operation made lands',
    operations: OPERATIONS,
    dataset: [],
    operation: 'nameStateTwice',
    args: { slug: 'blocked' },
    invocationId: '00000000-0000-4000-8000-000000000043',
    invokedAt: AT,
    observe: [ITEMS, { entity: 'Status', fields: ['name', 'slug'], relations: [] }],
  },
  {
    id: 'identity-not-invocation',
    note: 'a record keyed by identity and one keyed by the invocation get different ids, the first the one identity-id derives',
    operations: OPERATIONS,
    dataset: [],
    operation: 'nameStateBesideNote',
    args: { slug: 'blocked' },
    invocationId: '00000000-0000-4000-8000-000000000044',
    invokedAt: AT,
    observe: [ITEMS, { entity: 'Status', fields: ['slug'], relations: [] }],
  },
  {
    id: 'move-keeps-place',
    note: 'an unlink with moveTo takes the record out of one holder and leaves it where an earlier step placed it in the other',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:x', fields: { kind: 'note', title: 'x' } },
      { entity: 'Item', id: 'urn:example:p', fields: { kind: 'note', title: 'p' } },
      { entity: 'Item', id: 'urn:example:q', fields: { kind: 'note', title: 'q' } },
      {
        entity: 'Item',
        id: 'urn:example:left',
        fields: { kind: 'column', title: 'left' },
        relations: { contents: ['urn:example:x'] },
      },
      {
        entity: 'Item',
        id: 'urn:example:right',
        fields: { kind: 'column', title: 'right' },
        relations: { contents: ['urn:example:p', 'urn:example:q'] },
      },
    ],
    operation: 'placeAndMove',
    args: {
      from: 'urn:example:left',
      to: 'urn:example:right',
      target: 'urn:example:x',
      order: ['urn:example:p', 'urn:example:x'],
    },
    invocationId: '00000000-0000-4000-8000-000000000064',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'move-links-at-end',
    note: 'an unlink with moveTo into a holder that does not hold the record yet puts it at the end',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:x', fields: { kind: 'note', title: 'x' } },
      { entity: 'Item', id: 'urn:example:p', fields: { kind: 'note', title: 'p' } },
      { entity: 'Item', id: 'urn:example:q', fields: { kind: 'note', title: 'q' } },
      {
        entity: 'Item',
        id: 'urn:example:left',
        fields: { kind: 'column', title: 'left' },
        relations: { contents: ['urn:example:x'] },
      },
      {
        entity: 'Item',
        id: 'urn:example:right',
        fields: { kind: 'column', title: 'right' },
        relations: { contents: ['urn:example:p', 'urn:example:q'] },
      },
    ],
    operation: 'moveInto',
    args: { from: 'urn:example:left', to: 'urn:example:right', target: 'urn:example:x' },
    invocationId: '00000000-0000-4000-8000-000000000065',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'move-from-nowhere',
    note: 'an unlink with moveTo and no id only puts the record in the holder',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:x', fields: { kind: 'note', title: 'x' } },
      { entity: 'Item', id: 'urn:example:p', fields: { kind: 'note', title: 'p' } },
      { entity: 'Item', id: 'urn:example:q', fields: { kind: 'note', title: 'q' } },
      {
        entity: 'Item',
        id: 'urn:example:left',
        fields: { kind: 'column', title: 'left' },
        relations: { contents: [] },
      },
      {
        entity: 'Item',
        id: 'urn:example:right',
        fields: { kind: 'column', title: 'right' },
        relations: { contents: ['urn:example:p'] },
      },
    ],
    operation: 'moveInto',
    args: { to: 'urn:example:right', target: 'urn:example:x' },
    invocationId: '00000000-0000-4000-8000-000000000066',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'move-to-absent',
    note: 'an unlink whose moveTo gives no value fails as malformed rather than putting the record nowhere',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:x', fields: { kind: 'note', title: 'x' } },
      {
        entity: 'Item',
        id: 'urn:example:left',
        fields: { kind: 'column', title: 'left' },
        relations: { contents: ['urn:example:x'] },
      },
    ],
    operation: 'moveInto',
    args: { from: 'urn:example:left', target: 'urn:example:x' },
    invocationId: '00000000-0000-4000-8000-000000000067',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'delete-own-mine',
    note: 'a delete of the invoker’s own record deletes it',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:mine', fields: { kind: 'note', title: 'mine' } }],
    operation: 'takeBack',
    args: { id: 'urn:example:mine' },
    invocationId: '00000000-0000-4000-8000-000000000045',
    invokedAt: AT,
    observe: [{ entity: 'Item', fields: ['kind', 'title', 'author'], relations: [] }],
  },
  {
    id: 'delete-own-not-mine',
    note: 'a delete of one’s own record, invoked by somebody who did not make it, fails as notOwn and deletes nothing',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:theirs', fields: { kind: 'note', title: 'theirs' } }],
    operation: 'takeBack',
    args: { id: 'urn:example:theirs' },
    invoker: 'did:example:visitor',
    invocationId: '00000000-0000-4000-8000-000000000046',
    invokedAt: AT,
    observe: [{ entity: 'Item', fields: ['kind', 'title', 'author'], relations: [] }],
  },
  {
    id: 'set-relation-keep-adds',
    note: 'a setRelation that keeps adds a member it names that the relation did not hold, and removes none',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:k1', fields: { kind: 'card', title: 'k1' } },
      { entity: 'Item', id: 'urn:example:k2', fields: { kind: 'card', title: 'k2' } },
      { entity: 'Item', id: 'urn:example:k3', fields: { kind: 'card', title: 'k3' } },
      {
        entity: 'Item',
        id: 'urn:example:holder',
        fields: { kind: 'board', title: 'holder' },
        relations: { contents: ['urn:example:k1', 'urn:example:k2'] },
      },
    ],
    operation: 'orderKept',
    args: { parent: 'urn:example:holder', ids: ['urn:example:k3', 'urn:example:k1'] },
    invocationId: '00000000-0000-4000-8000-000000000047',
    invokedAt: AT,
    observe: [ITEMS],
  },

  {
    id: 'update-missing',
    note: 'an update naming a record that is not there fails as notFound',
    operations: OPERATIONS,
    dataset: [],
    operation: 'retitle',
    args: { id: 'urn:example:gone' },
    invocationId: '00000000-0000-4000-8000-000000000048',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'find-one-ambiguous',
    note: 'a find with one that matches two records fails as ambiguous',
    operations: OPERATIONS,
    dataset: [TAG, { entity: 'Item', id: 'urn:example:tag-weeds', fields: { kind: 'tag', slug: 'weeds' } }],
    operation: 'theTag',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000049',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'strict-unlink',
    note: 'a strict unlink of a record that is not a member fails as notLinked and changes nothing',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:parent', fields: { kind: 'board', title: 'parent' } },
      { entity: 'Item', id: 'urn:example:stranger', fields: { kind: 'note', title: 'stranger' } },
    ],
    operation: 'unlinkStrictly',
    args: { holder: 'urn:example:parent', target: 'urn:example:stranger' },
    invocationId: '00000000-0000-4000-8000-000000000050',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'bad-args',
    note: 'args missing a required param fail as badArgs before anything runs',
    operations: OPERATIONS,
    dataset: [],
    operation: 'retitle',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000051',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'unbound-name',
    note: 'an expression reading a name nothing binds fails as unboundName',
    operations: OPERATIONS,
    dataset: [],
    operation: 'readsNobody',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000052',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'unknown-entity',
    note: 'a create of an entity the dataset has no type for fails as unknownEntity',
    operations: OPERATIONS,
    dataset: [],
    operation: 'makesNowhere',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000053',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'outside-one-of',
    note: 'a chosen entity its oneOf does not admit fails as outsideOneOf, and nothing lands',
    operations: OPERATIONS,
    dataset: [],
    operation: 'makesChosen',
    args: { kind: 'Status' },
    invocationId: '00000000-0000-4000-8000-000000000054',
    invokedAt: AT,
    observe: [ITEMS, { entity: 'Status', fields: ['name', 'slug'], relations: [] }],
  },
  {
    id: 'not-granted',
    note: 'a chosen entity the host refuses this caller fails as notGranted, and nothing lands',
    operations: OPERATIONS,
    dataset: [],
    operation: 'makesAny',
    args: { kind: 'Status', fields: { name: 'Blocked', slug: 'blocked' } },
    invocationId: '00000000-0000-4000-8000-000000000055',
    invokedAt: AT,
    deniedChosen: ['Status'],
    observe: [ITEMS, { entity: 'Status', fields: ['name', 'slug'], relations: [] }],
  },
  {
    id: 'forEach-no-key',
    note: 'a forEach item with no id, no key and no key expression fails as forEachKey, and nothing lands',
    operations: OPERATIONS,
    dataset: [],
    operation: 'notesFor',
    args: { items: [{ title: 'one' }] },
    invocationId: '00000000-0000-4000-8000-000000000056',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'not-a-list',
    note: 'a forEach over something that is not a list fails as notAList',
    operations: OPERATIONS,
    dataset: [],
    operation: 'notesFor',
    args: { items: 'one' },
    invocationId: '00000000-0000-4000-8000-000000000057',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'call-depth',
    note: 'calls nested seventeen deep fail as callDepth, and the record at the bottom does not land',
    operations: OPERATIONS,
    dataset: [],
    operation: 'deep0',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000058',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'malformed-limit',
    note: 'a limit that is not a whole number fails as malformed',
    operations: OPERATIONS,
    dataset: [TAG],
    operation: 'firstTags',
    args: { n: 1.5 },
    invocationId: '00000000-0000-4000-8000-000000000059',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'unknown-operation',
    note: 'a call to an operation nobody registered fails as unknownOperation',
    operations: OPERATIONS,
    dataset: [],
    operation: 'callsNowhere',
    args: {},
    invocationId: '00000000-0000-4000-8000-000000000060',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'version-mismatch',
    note: 'an invocation for a version of the namespace other than the registered one fails as versionMismatch',
    operations: OPERATIONS,
    dataset: [TAG],
    operation: 'retitle',
    args: { id: 'urn:example:tag-garden' },
    invocationId: '00000000-0000-4000-8000-000000000061',
    invokedAt: AT,
    version: '2',
    observe: [ITEMS],
  },
  /*
    What undoes a run. Each case asks for its inverse, so the outcome carries the writes an undo makes,
    each with what it expects to find, last first.
  */
  {
    id: 'inverse-update',
    note: 'an update records the fields as written and what each held before; a second edit keeps the first one’s before',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:a', fields: { title: 'start' } }],
    operation: 'retitleTwice',
    args: { id: 'urn:example:a' },
    invocationId: '00000000-0000-4000-8000-0000000000c1',
    invokedAt: AT,
    inverse: true,
    observe: [ITEMS],
  },
  {
    id: 'inverse-clear',
    note: 'a field cleared is recorded as null written, and its value before as itself',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:a', fields: { title: 'start' } }],
    operation: 'clearTitle',
    args: { id: 'urn:example:a' },
    invocationId: '00000000-0000-4000-8000-0000000000c2',
    invokedAt: AT,
    inverse: true,
    observe: [ITEMS],
  },
  {
    id: 'inverse-create-leaf',
    note: 'a create marked inverse records a remove expecting the record as the run left it, its later edit folded in',
    operations: OPERATIONS,
    dataset: [],
    operation: 'makeCard',
    args: { title: 'Fresh' },
    invocationId: '00000000-0000-4000-8000-0000000000c3',
    invokedAt: AT,
    inverse: true,
    observe: [{ entity: 'Card', fields: ['title', 'status'], relations: [] }],
  },
  {
    id: 'inverse-create-plain',
    note: 'a create not marked inverse makes the run one nothing undoes: the inverse is null, and nothing was destroyed',
    operations: OPERATIONS,
    dataset: [],
    operation: 'note',
    args: { title: 'hello' },
    invocationId: '00000000-0000-4000-8000-0000000000c4',
    invokedAt: AT,
    inverse: true,
    observe: [ITEMS],
  },
  {
    id: 'inverse-not-leaf',
    note: 'inverse on a create of an entity something points at fails as notLeaf, and nothing lands',
    operations: OPERATIONS,
    dataset: [],
    operation: 'makeItemUndoably',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000c5',
    invokedAt: AT,
    inverse: true,
    observe: [ITEMS],
  },
  {
    id: 'inverse-delete-leaf',
    note: 'a delete marked inverse records a make of the fields it names, and its unless evaluated',
    operations: OPERATIONS,
    dataset: [{ entity: 'Card', id: 'urn:example:card', fields: { title: 'Old', status: 'open' } }],
    operation: 'dropCard',
    args: { id: 'urn:example:card', title: 'Old' },
    invocationId: '00000000-0000-4000-8000-0000000000c6',
    invokedAt: AT,
    inverse: true,
    observe: [{ entity: 'Card', fields: ['title', 'status'], relations: [] }],
  },
  {
    id: 'inverse-delete-budget',
    note: 'a delete whose kept fields weigh over 16 KB records no inverse; the record is gone, and the run says so',
    operations: OPERATIONS,
    dataset: [{ entity: 'Card', id: 'urn:example:card', fields: { title: 'x'.repeat(17000), status: 'open' } }],
    operation: 'dropCard',
    args: { id: 'urn:example:card' },
    invocationId: '00000000-0000-4000-8000-0000000000c7',
    invokedAt: AT,
    inverse: true,
    observe: [{ entity: 'Card', fields: ['title', 'status'], relations: [] }],
  },
  {
    id: 'inverse-delete-plain',
    note: 'a delete not marked inverse records no inverse, and says it destroyed a record',
    operations: OPERATIONS,
    dataset: [{ entity: 'Card', id: 'urn:example:card', fields: { title: 'Old' } }],
    operation: 'dropCardForGood',
    args: { id: 'urn:example:card' },
    invocationId: '00000000-0000-4000-8000-0000000000c8',
    invokedAt: AT,
    inverse: true,
    observe: [{ entity: 'Card', fields: ['title', 'status'], relations: [] }],
  },
  {
    id: 'inverse-relations',
    note: 'a link records an unlink, an unlink a link, and a whole relation set its members before',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:a', fields: {} },
      { entity: 'Item', id: 'urn:example:b', fields: {} },
      { entity: 'Item', id: 'urn:example:c', fields: {} },
      {
        entity: 'Item',
        id: 'urn:example:holder',
        fields: {},
        relations: { contents: ['urn:example:b'], cites: ['urn:example:c'] },
      },
    ],
    operation: 'regroup',
    args: { holder: 'urn:example:holder', add: 'urn:example:a', drop: 'urn:example:b', cites: ['urn:example:a'] },
    invocationId: '00000000-0000-4000-8000-0000000000c9',
    invokedAt: AT,
    inverse: true,
    observe: [ITEMS],
  },
  {
    id: 'inverse-move',
    note: 'a move records the target taken back out of where it went, and put back where it was',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:item', fields: {} },
      { entity: 'Item', id: 'urn:example:from', fields: {}, relations: { contents: ['urn:example:item'] } },
      { entity: 'Item', id: 'urn:example:to', fields: {} },
    ],
    operation: 'moveAcross',
    args: { from: 'urn:example:from', to: 'urn:example:to', item: 'urn:example:item' },
    invocationId: '00000000-0000-4000-8000-0000000000ca',
    invokedAt: AT,
    inverse: true,
    observe: [ITEMS],
  },
  {
    id: 'duplicate-healed',
    note: 'a delete of a true duplicate — same entity, same parent, alike in the named fields — removes it',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:one', fields: { kind: 'tag', slug: 'garden' } },
      { entity: 'Item', id: 'urn:example:two', fields: { kind: 'tag', slug: 'garden' } },
      {
        entity: 'Item',
        id: 'urn:example:holder',
        fields: {},
        relations: { contents: ['urn:example:one', 'urn:example:two'] },
      },
    ],
    operation: 'healDuplicate',
    args: { holder: 'urn:example:holder', drop: 'urn:example:two', keep: 'urn:example:one' },
    invocationId: '00000000-0000-4000-8000-0000000000cc',
    invokedAt: AT,
    inverse: true,
    observe: [ITEMS],
  },
  {
    id: 'duplicate-differs',
    note: 'a delete of a record that differs from the one it names in a named field fails as notDuplicate; nothing lands',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:one', fields: { kind: 'tag', slug: 'garden' } },
      { entity: 'Item', id: 'urn:example:two', fields: { kind: 'tag', slug: 'weeds' } },
      {
        entity: 'Item',
        id: 'urn:example:holder',
        fields: {},
        relations: { contents: ['urn:example:one', 'urn:example:two'] },
      },
    ],
    operation: 'healDuplicate',
    args: { holder: 'urn:example:holder', drop: 'urn:example:two', keep: 'urn:example:one' },
    invocationId: '00000000-0000-4000-8000-0000000000cd',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'duplicate-elsewhere',
    note: 'a delete of a record not under the same parent as the one it names fails as notDuplicate',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:one', fields: { kind: 'tag', slug: 'garden' } },
      { entity: 'Item', id: 'urn:example:two', fields: { kind: 'tag', slug: 'garden' } },
      { entity: 'Item', id: 'urn:example:holder', fields: {}, relations: { contents: ['urn:example:one'] } },
    ],
    operation: 'healDuplicate',
    args: { holder: 'urn:example:holder', drop: 'urn:example:two', keep: 'urn:example:one' },
    invocationId: '00000000-0000-4000-8000-0000000000ce',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'unanswered-deleted',
    note: 'a delete of a record holding nothing in the relations it names removes it',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:a', fields: { title: 'quiet' } }],
    operation: 'dropUnanswered',
    args: { id: 'urn:example:a' },
    invocationId: '00000000-0000-4000-8000-0000000000cf',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'unanswered-answered',
    note: 'a delete of a record holding something in a relation it names fails as answered; nothing lands',
    operations: OPERATIONS,
    dataset: [
      { entity: 'Item', id: 'urn:example:b', fields: {} },
      { entity: 'Item', id: 'urn:example:a', fields: { title: 'argued' }, relations: { cites: ['urn:example:b'] } },
    ],
    operation: 'dropUnanswered',
    args: { id: 'urn:example:a' },
    invocationId: '00000000-0000-4000-8000-0000000000d0',
    invokedAt: AT,
    observe: [ITEMS],
  },
  /*
    Replaying an inverse: every guard checked before anything is written, and nothing written when one
    does not hold.
  */
  {
    id: 'revert-update',
    note: 'a set whose record still holds what the run wrote puts back what it held before',
    operations: {},
    dataset: [{ entity: 'Item', id: 'urn:example:a', fields: { title: 'second' } }],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d1',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            {
              set: {
                entity: 'Item',
                id: 'urn:example:a',
                expect: { title: 'second' },
                fields: { title: 'start', slug: null },
              },
            },
          ],
        },
      ],
    },
    observe: [ITEMS],
  },
  {
    id: 'revert-peer-change',
    note: 'a set whose record a peer has changed since fails its guard, and the set beside it is not written either',
    operations: {},
    dataset: [
      { entity: 'Item', id: 'urn:example:a', fields: { title: 'second' } },
      { entity: 'Item', id: 'urn:example:b', fields: { title: 'peer' } },
    ],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d2',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            {
              set: {
                entity: 'Item',
                id: 'urn:example:a',
                expect: { title: 'second' },
                fields: { title: 'start', slug: null },
              },
            },
            { set: { entity: 'Item', id: 'urn:example:b', expect: { title: 'moved' }, fields: { title: 'back' } } },
          ],
        },
      ],
    },
    observe: [ITEMS],
  },
  {
    id: 'revert-groups',
    note: 'groups replay last first, each against what the later one left',
    operations: {},
    dataset: [{ entity: 'Item', id: 'urn:example:a', fields: { title: 'third' } }],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d3',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            {
              set: {
                entity: 'Item',
                id: 'urn:example:a',
                expect: { title: 'second' },
                fields: { title: 'start', slug: null },
              },
            },
          ],
        },
        {
          writes: [
            { set: { entity: 'Item', id: 'urn:example:a', expect: { title: 'third' }, fields: { title: 'second' } } },
          ],
        },
      ],
    },
    observe: [ITEMS],
  },
  {
    id: 'revert-remove',
    note: 'a remove of a record still as the run made it deletes it, and its redo makes it again under its parent',
    operations: {},
    dataset: [{ entity: 'Card', id: 'urn:example:card', fields: { title: 'Fresh' } }],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d4',
    invokedAt: AT,
    revert: {
      groups: [{ writes: [{ remove: { entity: 'Card', id: 'urn:example:card', expect: { title: 'Fresh' } } }] }],
    },
    observe: [{ entity: 'Card', fields: ['title', 'status'], relations: [] }],
  },
  {
    id: 'revert-remove-holding',
    note: 'a remove of a record that has come to hold something since is not applied',
    operations: {},
    dataset: [
      { entity: 'Item', id: 'urn:example:b', fields: {} },
      { entity: 'Item', id: 'urn:example:a', fields: { title: 'made' }, relations: { contents: ['urn:example:b'] } },
    ],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d5',
    invokedAt: AT,
    revert: { groups: [{ writes: [{ remove: { entity: 'Item', id: 'urn:example:a', expect: { title: 'made' } } }] }] },
    observe: [ITEMS],
  },
  {
    id: 'revert-remove-pointed-at',
    note: 'a remove of a record something has come to point at since is not applied',
    operations: {},
    dataset: [
      { entity: 'Item', id: 'urn:example:a', fields: { title: 'made' } },
      { entity: 'Item', id: 'urn:example:b', fields: {}, relations: { cites: ['urn:example:a'] } },
    ],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d6',
    invokedAt: AT,
    revert: { groups: [{ writes: [{ remove: { entity: 'Item', id: 'urn:example:a', expect: { title: 'made' } } }] }] },
    observe: [ITEMS],
  },
  {
    id: 'revert-make',
    note: 'a make writes the record again under a new id, and answers the id it had and the one it has',
    operations: {},
    dataset: [],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d7',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            {
              make: {
                entity: 'Card',
                id: 'urn:example:gone',
                fields: { title: 'Old', status: 'open' },
                unless: { title: 'Old' },
              },
            },
          ],
        },
      ],
    },
    observe: [{ entity: 'Card', fields: ['title', 'status'], relations: [] }],
  },
  {
    id: 'revert-make-back',
    note: 'a make whose unless matches a record is not applied: the record is back already',
    operations: {},
    dataset: [{ entity: 'Card', id: 'urn:example:again', fields: { title: 'Old' } }],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d8',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            {
              make: {
                entity: 'Card',
                id: 'urn:example:gone',
                fields: { title: 'Old', status: 'open' },
                unless: { title: 'Old' },
              },
            },
          ],
        },
      ],
    },
    observe: [{ entity: 'Card', fields: ['title', 'status'], relations: [] }],
  },
  {
    id: 'revert-move',
    note: 'the inverse of a move takes the target out of where it went and puts it back where it was',
    operations: {},
    dataset: [
      { entity: 'Item', id: 'urn:example:item', fields: {} },
      { entity: 'Item', id: 'urn:example:from', fields: {} },
      { entity: 'Item', id: 'urn:example:to', fields: {}, relations: { contents: ['urn:example:item'] } },
    ],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000d9',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            { unlink: { entity: 'Item', id: 'urn:example:to', relation: 'contents', target: 'urn:example:item' } },
            { link: { entity: 'Item', id: 'urn:example:from', relation: 'contents', target: 'urn:example:item' } },
          ],
        },
      ],
    },
    observe: [ITEMS],
  },
  {
    id: 'revert-relate-changed',
    note: 'a relation set whose members have changed since is not applied, and the link before it is not written',
    operations: {},
    dataset: [
      { entity: 'Item', id: 'urn:example:a', fields: {} },
      { entity: 'Item', id: 'urn:example:c', fields: {} },
      { entity: 'Item', id: 'urn:example:holder', fields: {}, relations: { cites: ['urn:example:c'] } },
    ],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000da',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            { link: { entity: 'Item', id: 'urn:example:holder', relation: 'contents', target: 'urn:example:a' } },
            {
              relate: {
                entity: 'Item',
                id: 'urn:example:holder',
                relation: 'cites',
                expect: ['urn:example:a'],
                targets: [],
              },
            },
          ],
        },
      ],
    },
    observe: [ITEMS],
  },
  {
    id: 'completion-args',
    note: 'run as a workflow’s completion, the args are read from the record (this) and the move (receipt), and the run writes as the completer',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:task', fields: { kind: 'task', title: 'Ship it' } }],
    operation: 'stampAs',
    args: {},
    completion: {
      record: 'urn:example:task',
      entity: 'Item',
      args: { item: { $: 'this.id' }, by: { $: 'receipt.by' } },
      receipt: {
        workflow: 'review',
        record: 'urn:example:task',
        from: 'open',
        to: 'done',
        by: VECTOR_INVOKER,
        approvers: [VECTOR_INVOKER],
        evidence: [],
        at: AT,
      },
    },
    invocationId: '00000000-0000-4000-8000-0000000000e0',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-reads-relations',
    note: 'a completion reaches the records its record’s relations hold, through a find scoped under it',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'stampContents',
    args: {},
    completion: { record: 'urn:example:root', entity: 'Item', args: { item: { $: 'this.id' } } },
    invocationId: '00000000-0000-4000-8000-0000000000e1',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-closed-read',
    note: 'a completion finding a record by an id its closed list does not hold fails as closedRead, before it reads, and nothing lands',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'stampById',
    args: {},
    completion: { record: 'urn:example:b', entity: 'Item', args: { other: 'urn:example:a' } },
    invocationId: '00000000-0000-4000-8000-0000000000e2',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-by-id-in-list',
    note: 'a completion finding a record its record holds, by id, reaches it',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'stampById',
    args: {},
    completion: { record: 'urn:example:root', entity: 'Item', args: { other: { $: 'this.contents[1]' } } },
    invocationId: '00000000-0000-4000-8000-0000000000e3',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-closed-write',
    note: 'a completion writing a record off its closed list fails as closedRead, and nothing lands',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'stampAs',
    args: {},
    completion: { record: 'urn:example:b', entity: 'Item', args: { item: 'urn:example:a', by: 'nobody' } },
    invocationId: '00000000-0000-4000-8000-0000000000e4',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'needs-agreement',
    note: 'an operation needing agreement, run straight rather than as the completion of its agreement, fails as needsAgreement, and nothing lands',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:task', fields: { kind: 'task', title: 'Ship it' } }],
    operation: 'renameOnceAgreed',
    args: { item: 'urn:example:task', title: 'Renamed' },
    invocationId: '00000000-0000-4000-8000-0000000000e5',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-agreed',
    note: 'run as the completion of its agreement, an operation needing agreement runs with the args its run kept (receipt.params)',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:task', fields: { kind: 'task', title: 'Ship it' } }],
    operation: 'renameOnceAgreed',
    args: {},
    completion: {
      record: 'urn:example:task',
      entity: 'Item',
      args: { item: { $: 'receipt.params.item' }, title: { $: 'receipt.params.title' } },
      params: { item: 'urn:example:task', title: 'Renamed' },
      agreed: { atLeast: 2 },
      receipt: {
        workflow: 'vectorsRenameOnceAgreed',
        record: 'urn:example:task',
        run: 'run:1',
        params: { item: 'urn:example:task', title: 'Renamed' },
        from: 'proposed',
        to: 'agreed',
        by: VECTOR_INVOKER,
        approvers: ['did:example:other', VECTOR_INVOKER],
        evidence: [],
        at: AT,
      },
    },
    invocationId: '00000000-0000-4000-8000-0000000000e6',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-agreed-by-fewer',
    note: 'run as the completion of a move that took less agreement than it needs, an operation needing agreement fails as needsAgreement, and nothing lands',
    operations: OPERATIONS,
    dataset: [{ entity: 'Item', id: 'urn:example:task', fields: { kind: 'task', title: 'Ship it' } }],
    operation: 'renameOnceAgreed',
    args: {},
    completion: {
      record: 'urn:example:task',
      entity: 'Item',
      args: { item: { $: 'this.id' }, title: 'Renamed' },
      agreed: { atLeast: 1 },
    },
    invocationId: '00000000-0000-4000-8000-0000000000e9',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-params-reach',
    note: 'a completion about no record reaches a record its run’s params name by id',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'stampById',
    args: {},
    completion: {
      args: { other: { $: 'receipt.params.other' } },
      params: { other: 'urn:example:a' },
      receipt: { workflow: 'vectorsStampById', run: 'run:2', params: { other: 'urn:example:a' } },
    },
    invocationId: '00000000-0000-4000-8000-0000000000e7',
    invokedAt: AT,
    observe: [ITEMS],
  },
  {
    id: 'completion-params-only',
    note: 'a completion about no record reaches nothing its params do not name: a find by another id fails as closedRead',
    operations: OPERATIONS,
    dataset: TREE,
    operation: 'stampById',
    args: {},
    completion: {
      args: { other: 'urn:example:b' },
      params: { other: 'urn:example:a' },
      receipt: { workflow: 'vectorsStampById', run: 'run:3', params: { other: 'urn:example:a' } },
    },
    invocationId: '00000000-0000-4000-8000-0000000000e8',
    invokedAt: AT,
    observe: [ITEMS],
  },
];

/** A space record for the settings cases, named, with whatever settings the case starts from. */
const SPACE = (fields: Record<string, unknown>) => ({
  entity: 'Space',
  id: 'urn:example:space',
  fields: { name: 'Garden', ...fields },
});
/** A picture as a space stores one: a data address, which is what the record reads back as. */
const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const SPACE_SETTINGS = { entity: 'Space', fields: ['name', 'defaultTemplateId', 'defaultThemeId'], relations: [] };
const SPACE_PICTURES = { entity: 'Space', fields: ['name', 'avatar', 'coverImage'], relations: [] };
const SPACE_HUE = { entity: 'Space', fields: ['name', 'hue'], relations: [] };

/** WE's own operations over WE's manifest: conformance for a host adopting WE's domain, not the format. */
const CORE_CASES: OperationCase[] = [
  {
    id: 'core-upsert-signal',
    note: 'core.upsertSignal with no reaction yet makes one under the record, and answers with its id',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'CollectionBlock', id: 'urn:example:post', fields: { kind: 'post' } }],
    operation: 'upsertSignal',
    args: { node: 'urn:example:post', signalType: 'urn:example:like', value: 0 },
    invocationId: '00000000-0000-4000-8000-000000000007',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['signals'] },
      { entity: 'Signal', fields: ['signalTypeId', 'value'], relations: [] },
    ],
  },
  /*
    The two that find a reaction the invoker already gave: by its type and its author, under the
    record. On AD4M that read is the one that timed out while giving a first reaction (which finds
    nothing) answered at once, so these are the cases that catch it.
  */
  {
    id: 'core-upsert-signal-changes',
    note: 'core.upsertSignal on a reaction the invoker gave already changes its value in place, keeping its id',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post' },
        relations: { signals: ['urn:example:liked'] },
      },
      { entity: 'Signal', id: 'urn:example:liked', fields: { signalTypeId: 'urn:example:like', value: 1 } },
    ],
    operation: 'upsertSignal',
    args: { node: 'urn:example:post', signalType: 'urn:example:like', value: 3 },
    invocationId: '00000000-0000-4000-8000-000000000062',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['signals'] },
      { entity: 'Signal', fields: ['signalTypeId', 'value'], relations: [] },
    ],
  },
  {
    id: 'core-withdraw-signal',
    note: 'core.withdrawSignal removes the invoker’s reaction of that type on the record, and leaves one of another type',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post' },
        relations: { signals: ['urn:example:liked', 'urn:example:starred'] },
      },
      { entity: 'Signal', id: 'urn:example:liked', fields: { signalTypeId: 'urn:example:like', value: 1 } },
      { entity: 'Signal', id: 'urn:example:starred', fields: { signalTypeId: 'urn:example:star', value: 4 } },
    ],
    operation: 'withdrawSignal',
    args: { node: 'urn:example:post', signalType: 'urn:example:like' },
    invocationId: '00000000-0000-4000-8000-000000000063',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['signals'] },
      { entity: 'Signal', fields: ['signalTypeId', 'value'], relations: [] },
    ],
  },
  {
    id: 'core-respond-replaces',
    note: 'core.respond removes the answer the invoker gave before, on this record only, and makes the new one',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'InvolvementType', id: 'urn:example:going', fields: { name: 'Going', slug: 'going', reflexive: true } },
      { entity: 'InvolvementType', id: 'urn:example:maybe', fields: { name: 'Maybe', slug: 'maybe', reflexive: true } },
      {
        entity: 'Involvement',
        id: 'urn:example:said-maybe',
        fields: { agent: VECTOR_INVOKER, kind: 'maybe', node: 'urn:example:event' },
      },
      {
        entity: 'Involvement',
        id: 'urn:example:other-event',
        fields: { agent: VECTOR_INVOKER, kind: 'maybe', node: 'urn:example:elsewhere' },
      },
    ],
    operation: 'respond',
    args: { node: 'urn:example:event', kind: 'going' },
    invocationId: '00000000-0000-4000-8000-000000000008',
    invokedAt: AT,
    observe: [{ entity: 'Involvement', fields: ['agent', 'kind'], relations: ['node'] }],
  },
  {
    id: 'core-set-involvement-to-one',
    note: 'core.setInvolvement finds the pair on this record by its to-one, leaves the same pair on another record, and writes the new one’s node as one id',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'InvolvementType', id: 'urn:example:assignee', fields: { name: 'Assignee', slug: 'assignee' } },
      {
        entity: 'Involvement',
        id: 'urn:example:on-other-task',
        fields: { agent: 'did:example:ana', kind: 'assignee', node: 'urn:example:other-task' },
      },
    ],
    operation: 'setInvolvement',
    args: { node: 'urn:example:task', agent: 'did:example:ana', kind: 'assignee', on: true },
    invocationId: '00000000-0000-4000-8000-000000000013',
    invokedAt: AT,
    observe: [{ entity: 'Involvement', fields: ['agent', 'kind'], relations: ['node'] }],
  },
  /*
    Coming off a record oneself is taking back what one gave: an own delete, which leaves anybody
    else's involvement of the same kind where it is.
  */
  {
    id: 'core-set-own-involvement-off',
    note: 'core.setOwnInvolvement off removes the invoker’s own involvement of the kind, and leaves another person’s on the same record',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'InvolvementType', id: 'urn:example:assignee', fields: { name: 'Assignee', slug: 'assignee' } },
      {
        entity: 'Involvement',
        id: 'urn:example:mine',
        fields: { agent: VECTOR_INVOKER, kind: 'assignee', node: 'urn:example:task' },
      },
      {
        entity: 'Involvement',
        id: 'urn:example:anas',
        fields: { agent: 'did:example:ana', kind: 'assignee', node: 'urn:example:task' },
      },
    ],
    operation: 'setOwnInvolvement',
    args: { node: 'urn:example:task', kind: 'assignee', on: false },
    invocationId: '00000000-0000-4000-8000-000000000099',
    invokedAt: AT,
    observe: [{ entity: 'Involvement', fields: ['agent', 'kind'], relations: ['node'] }],
  },
  {
    id: 'core-set-own-involvement-on',
    note: 'core.setOwnInvolvement on puts the invoker on the record, and nobody else',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'InvolvementType', id: 'urn:example:assignee', fields: { name: 'Assignee', slug: 'assignee' } },
    ],
    operation: 'setOwnInvolvement',
    args: { node: 'urn:example:task', kind: 'assignee', on: true },
    invocationId: '00000000-0000-4000-8000-00000000009a',
    invokedAt: AT,
    observe: [{ entity: 'Involvement', fields: ['agent', 'kind'], relations: ['node'] }],
  },
  {
    id: 'core-set-involvement-own-off',
    note: 'core.setInvolvement taking the invoker off removes their own involvement through the own branch',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'InvolvementType', id: 'urn:example:assignee', fields: { name: 'Assignee', slug: 'assignee' } },
      {
        entity: 'Involvement',
        id: 'urn:example:mine',
        fields: { agent: VECTOR_INVOKER, kind: 'assignee', node: 'urn:example:task' },
      },
    ],
    operation: 'setInvolvement',
    args: { node: 'urn:example:task', agent: VECTOR_INVOKER, kind: 'assignee', on: false },
    invocationId: '00000000-0000-4000-8000-00000000009b',
    invokedAt: AT,
    observe: [{ entity: 'Involvement', fields: ['agent', 'kind'], relations: ['node'] }],
  },
  {
    id: 'core-set-involvement-other-off',
    note: 'core.setInvolvement taking somebody else off removes their involvement through the plain branch',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'InvolvementType', id: 'urn:example:assignee', fields: { name: 'Assignee', slug: 'assignee' } },
      {
        entity: 'Involvement',
        id: 'urn:example:anas',
        fields: { agent: 'did:example:ana', kind: 'assignee', node: 'urn:example:task' },
      },
    ],
    operation: 'setInvolvement',
    args: { node: 'urn:example:task', agent: 'did:example:ana', kind: 'assignee', on: false },
    invocationId: '00000000-0000-4000-8000-00000000009c',
    invokedAt: AT,
    observe: [{ entity: 'Involvement', fields: ['agent', 'kind'], relations: ['node'] }],
  },
  /*
    A record made with its relations: the records filled in inline for them made inside the
    operation, each entry where it stands among the existing ones, a to-one written as an edit, and
    the new record placed on a canvas in the same write.
  */
  {
    id: 'core-create-record-relations',
    note: 'core.createRecord makes the inline entry of a to-many between the existing ones, in the order given, inside its home',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'CollectionBlock', id: 'urn:example:home', fields: { kind: 'folder' } },
      { entity: 'TaskBlock', id: 'urn:example:a', fields: { title: 'A', status: 'todo' } },
      { entity: 'TaskBlock', id: 'urn:example:c', fields: { title: 'C', status: 'todo' } },
    ],
    operation: 'createRecord',
    args: {
      entity: 'CollectionBlock',
      fields: { kind: 'list', title: 'Reading' },
      home: 'urn:example:home',
      relations: [
        {
          name: 'arranges',
          many: true,
          entries: [
            { id: 'urn:example:a' },
            { key: 'new-1', entity: 'TaskBlock', fields: { title: 'B', status: 'todo' } },
            { id: 'urn:example:c' },
          ],
        },
      ],
    },
    invocationId: '00000000-0000-4000-8000-00000000009d',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'title'], relations: ['arranges', 'children'] },
      { entity: 'TaskBlock', fields: ['title'], relations: [] },
    ],
  },
  {
    id: 'core-create-record-placed',
    note: 'core.createRecord writes an inline to-one as an edit of the new record, and places it on the canvas at the point given',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'CollectionBlock', id: 'urn:example:canvas', fields: { kind: 'canvas' } }],
    operation: 'createRecord',
    args: {
      entity: 'EventBlock',
      fields: { title: 'Dawn walk', startDate: '2026-10-10' },
      home: 'urn:example:canvas',
      relations: [
        {
          name: 'location',
          many: false,
          entries: [{ key: 'new-1', entity: 'LocationBlock', fields: { name: 'Ham Wall' } }],
        },
      ],
      canvas: 'urn:example:canvas',
      at: { x: 120, y: 80 },
    },
    invocationId: '00000000-0000-4000-8000-00000000009e',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] },
      { entity: 'EventBlock', fields: ['title'], relations: ['location'] },
      { entity: 'LocationBlock', fields: ['name'], relations: [] },
      { entity: 'Placement', fields: ['nodeType', 'x', 'y'], relations: ['node'] },
    ],
  },
  {
    id: 'core-connect-records-inline',
    retired:
      'core.connectRecords takes the ends’ titles for its key, and no `key` (core manifest 4): core-connect-records-titled',
    note: 'core.connectRecords makes a record filled in inline for one of the connection’s relations, and points the connection at it',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskBlock', id: 'urn:example:a', fields: { title: 'A', status: 'todo' } },
      { entity: 'TaskBlock', id: 'urn:example:b', fields: { title: 'B', status: 'todo' } },
    ],
    operation: 'connectRecords',
    args: {
      source: 'urn:example:a',
      sourceType: 'TaskBlock',
      target: 'urn:example:b',
      targetType: 'TaskBlock',
      key: 'a-b',
      fields: { label: 'needs' },
      relations: [
        {
          name: 'generatedBy',
          many: false,
          entries: [{ key: 'new-1', entity: 'ModelRun', fields: { kind: 'connect', model: 'a model' } }],
        },
      ],
    },
    invocationId: '00000000-0000-4000-8000-00000000009f',
    invokedAt: AT,
    observe: [
      { entity: 'Relationship', fields: ['label', 'connection'], relations: ['source', 'target', 'generatedBy'] },
      { entity: 'ModelRun', fields: ['kind', 'model'], relations: [] },
    ],
  },
  {
    id: 'core-create-post-reply',
    note: 'core.createPost as a reply: in its subject’s responses and thread, a child of nothing, its block under it',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'CollectionBlock', id: 'urn:example:post', fields: { kind: 'post' } }],
    operation: 'createPost',
    args: {
      root: { kind: 'reply', mode: 'document', textContent: 'agreed' },
      blocks: [{ key: '0', entity: 'TextBlock', fields: { text: 'agreed' } }],
      respondsTo: 'urn:example:post',
      thread: 'urn:example:post',
      threadEntity: 'CollectionBlock',
    },
    invocationId: '00000000-0000-4000-8000-000000000009',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'textContent'], relations: ['children', 'responses', 'thread'] },
      { entity: 'TextBlock', fields: ['text'], relations: [] },
    ],
  },
  {
    id: 'core-create-post-in-container',
    note: 'core.createPost in a collection: its child, after what is there, with its blocks under it in document order and a collection block’s own blocks under that',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:channel',
        fields: { kind: 'channel', mode: 'feed' },
        relations: { children: ['urn:example:earlier'] },
      },
      { entity: 'CollectionBlock', id: 'urn:example:earlier', fields: { kind: 'post' } },
    ],
    operation: 'createPost',
    args: {
      root: { kind: 'post', mode: 'document', textContent: 'first second' },
      blocks: [
        { key: '0', entity: 'TextBlock', fields: { text: 'first' } },
        { key: '1', entity: 'CollectionBlock', fields: { kind: 'group' } },
        {
          key: '1.0',
          entity: 'TextBlock',
          fields: { text: 'second' },
          parent: 'urn:uuid:98c3d4e2-26eb-8f0f-abb7-b6e1512d1b4e',
        },
      ],
      container: 'urn:example:channel',
    },
    invocationId: '00000000-0000-4000-8000-0000000000a8',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'textContent'], relations: ['children'] },
      { entity: 'TextBlock', fields: ['text'], relations: [] },
    ],
  },
  /*
    An edit of a post: what changed, what was added, the order, what the author took out — and
    whether somebody else saved the root's document since it was loaded: changed, unchanged, and not
    asked.
  */
  {
    id: 'core-update-post',
    note: 'core.updatePost edits a block’s changed field, makes the new block in its collection, orders the post’s blocks, and deletes the one its author took out',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document', textContent: 'one two' },
        relations: { children: ['urn:example:one', 'urn:example:two'] },
      },
      { entity: 'TextBlock', id: 'urn:example:one', fields: { text: 'one' } },
      { entity: 'TextBlock', id: 'urn:example:two', fields: { text: 'two' } },
    ],
    operation: 'updatePost',
    args: {
      post: 'urn:example:post',
      root: { editorState: '[]', textContent: 'new one, edited' },
      upserts: [
        { id: 'urn:example:one', entity: 'TextBlock', fields: { text: 'one, edited' } },
        { key: '0', entity: 'TextBlock', fields: { text: 'new' } },
      ],
      orders: [
        {
          id: 'urn:example:post',
          children: ['urn:uuid:25b303d6-958f-876e-8287-42e2ba2bcab3', 'urn:example:one'],
        },
      ],
      removes: [{ entity: 'TextBlock', id: 'urn:example:two' }],
    },
    invocationId: '00000000-0000-4000-8000-0000000000a9',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'textContent'], relations: ['children'] },
      { entity: 'TextBlock', fields: ['text'], relations: [] },
    ],
  },
  {
    id: 'core-update-post-changed-meanwhile',
    note: 'core.updatePost on a root whose document somebody else saved since the author loaded it still saves, and answers that it changed meanwhile',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document', editorState: '["theirs"]' },
      },
    ],
    operation: 'updatePost',
    args: {
      post: 'urn:example:post',
      root: { editorState: '["theirs","mine"]', textContent: 'theirs and mine' },
      upserts: [],
      loaded: { editorState: '["as loaded"]' },
    },
    invocationId: '00000000-0000-4000-8000-0000000000aa',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'textContent'], relations: [] }],
  },
  {
    id: 'core-update-post-unchanged-meanwhile',
    note: 'core.updatePost on a root whose document is the one the author loaded answers that it did not change meanwhile',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document', editorState: '["as loaded"]' },
      },
    ],
    operation: 'updatePost',
    args: {
      post: 'urn:example:post',
      root: { editorState: '["as loaded","mine"]', textContent: 'mine' },
      upserts: [],
      loaded: { editorState: '["as loaded"]' },
    },
    invocationId: '00000000-0000-4000-8000-0000000000b1',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'textContent'], relations: [] }],
  },
  {
    id: 'core-update-post-not-asked',
    note: 'core.updatePost not told what the author loaded answers that it did not change meanwhile',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'CollectionBlock', id: 'urn:example:post', fields: { kind: 'post', mode: 'document' } }],
    operation: 'updatePost',
    args: { post: 'urn:example:post', root: { editorState: '[]', textContent: 'mine' }, upserts: [] },
    invocationId: '00000000-0000-4000-8000-0000000000ab',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'textContent'], relations: [] }],
  },
  {
    id: 'core-update-post-not-mine-to-remove',
    note: 'core.updatePost refuses to take out a block somebody else wrote, as notOwn, and saves nothing',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document', textContent: 'theirs' },
        relations: { children: ['urn:example:theirs'] },
      },
      { entity: 'TextBlock', id: 'urn:example:theirs', fields: { text: 'theirs' } },
    ],
    operation: 'updatePost',
    args: {
      post: 'urn:example:post',
      root: { editorState: '[]', textContent: '' },
      upserts: [],
      removes: [{ entity: 'TextBlock', id: 'urn:example:theirs' }],
    },
    invoker: 'did:example:visitor',
    invocationId: '00000000-0000-4000-8000-0000000000ac',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'textContent'], relations: ['children'] },
      { entity: 'TextBlock', fields: ['text'], relations: [] },
    ],
  },
  /*
    Taking back one's own post, and the three ways somebody else can have built on one. A refused
    case is invoked by somebody other than whoever seeded the dataset, so everything in it is another
    person's — and it is the check, not the own delete, that has to say no.
  */
  {
    id: 'core-delete-post',
    note: 'core.deletePost deletes the invoker’s post and its blocks, with their own reaction on it, and leaves another post',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document' },
        relations: { children: ['urn:example:line', 'urn:example:group'], signals: ['urn:example:liked'] },
      },
      { entity: 'TextBlock', id: 'urn:example:line', fields: { text: 'line' } },
      { entity: 'CollectionBlock', id: 'urn:example:group', fields: { kind: 'group' } },
      { entity: 'Signal', id: 'urn:example:liked', fields: { signalTypeId: 'urn:example:like', value: 1 } },
      { entity: 'CollectionBlock', id: 'urn:example:other-post', fields: { kind: 'post' } },
    ],
    operation: 'deletePost',
    args: {
      post: 'urn:example:post',
      parts: [
        { entity: 'TextBlock', id: 'urn:example:line' },
        { entity: 'CollectionBlock', id: 'urn:example:group' },
      ],
    },
    invocationId: '00000000-0000-4000-8000-0000000000ad',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] },
      { entity: 'TextBlock', fields: ['text'], relations: [] },
    ],
  },
  {
    id: 'core-delete-post-replied',
    note: 'core.deletePost refuses a post somebody else has replied to, as othersBuiltOnIt, and deletes nothing',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document' },
        relations: { responses: ['urn:example:reply'] },
      },
      { entity: 'CollectionBlock', id: 'urn:example:reply', fields: { kind: 'reply', mode: 'document' } },
    ],
    operation: 'deletePost',
    args: { post: 'urn:example:post', parts: [] },
    invoker: 'did:example:visitor',
    invocationId: '00000000-0000-4000-8000-0000000000ae',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind'], relations: ['responses'] }],
  },
  {
    id: 'core-delete-post-involved',
    note: 'core.deletePost refuses a post with somebody else on one of its blocks, as othersBuiltOnIt, and deletes nothing',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document' },
        relations: { children: ['urn:example:task'] },
      },
      { entity: 'TaskBlock', id: 'urn:example:task', fields: { title: 'Fix the gate', status: 'todo' } },
      { entity: 'InvolvementType', id: 'urn:example:assignee', fields: { name: 'Assignee', slug: 'assignee' } },
      {
        entity: 'Involvement',
        id: 'urn:example:on-it',
        fields: { agent: 'did:example:ana', kind: 'assignee', node: 'urn:example:task' },
      },
    ],
    operation: 'deletePost',
    args: { post: 'urn:example:post', parts: [{ entity: 'TaskBlock', id: 'urn:example:task' }] },
    invoker: 'did:example:visitor',
    invocationId: '00000000-0000-4000-8000-0000000000af',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] },
      { entity: 'TaskBlock', fields: ['title'], relations: [] },
    ],
  },
  {
    id: 'core-delete-post-reacted',
    note: 'core.deletePost refuses a post with somebody else’s reaction on one of its blocks, as othersBuiltOnIt, and deletes nothing',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document' },
        relations: { children: ['urn:example:line'] },
      },
      {
        entity: 'TextBlock',
        id: 'urn:example:line',
        fields: { text: 'line' },
        relations: { signals: ['urn:example:liked'] },
      },
      { entity: 'Signal', id: 'urn:example:liked', fields: { signalTypeId: 'urn:example:like', value: 1 } },
    ],
    operation: 'deletePost',
    args: { post: 'urn:example:post', parts: [{ entity: 'TextBlock', id: 'urn:example:line' }] },
    invoker: 'did:example:visitor',
    invocationId: '00000000-0000-4000-8000-0000000000b0',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] },
      { entity: 'TextBlock', fields: ['text'], relations: ['signals'] },
    ],
  },
  /*
    A board and a canvas: a drop that moves a card and takes its column's state, a column removed
    without losing its cards, and a card's placement written once with a duplicate cleared.
  */
  {
    id: 'core-move-card',
    note: 'core.moveCard leaves one column, joins the other where it was dropped, and takes a bound column’s state',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskBlock', id: 'urn:example:a', fields: { title: 'A', status: 'todo' } },
      { entity: 'TaskBlock', id: 'urn:example:b', fields: { title: 'B', status: 'done' } },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:todo',
        fields: { kind: 'column', slug: 'todo' },
        relations: { arranges: ['urn:example:a'] },
      },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:done',
        fields: { kind: 'column', slug: 'done' },
        relations: { arranges: ['urn:example:b'] },
      },
    ],
    operation: 'moveCard',
    args: {
      from: 'urn:example:todo',
      to: 'urn:example:done',
      card: 'urn:example:a',
      ids: ['urn:example:a', 'urn:example:b'],
    },
    invocationId: '00000000-0000-4000-8000-000000000010',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'slug'], relations: ['arranges'] },
      { entity: 'TaskBlock', fields: ['title', 'status'], relations: [] },
    ],
  },
  /*
    A task's state written where there is no board to arrange it on: once, and only when it moves.
  */
  {
    id: 'core-set-task-state',
    note: 'core.setTaskState writes the state a move through the workflow left a task in',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'TaskBlock', id: 'urn:example:a', fields: { title: 'A', status: 'todo' } }],
    operation: 'setTaskState',
    args: { task: 'urn:example:a', state: 'review' },
    invocationId: '00000000-0000-4000-8000-0000000000a0',
    invokedAt: AT,
    observe: [{ entity: 'TaskBlock', fields: ['title', 'status'], relations: [] }],
  },
  /*
    What moving work into a state asks for is changed only by whoever administers the space, whatever
    the space's policy lets members edit: a member could otherwise lower a state's approvals, move
    their own task, and put them back. A rename asks no such thing.
  */
  {
    id: 'core-update-task-state-not-admin',
    note: 'core.updateTaskState changing a state’s approvals fails as notAdmin for an invoker who holds no admin grant, and changes nothing',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: 'did:example:ana' } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', approvals: 1 },
    invocationId: '00000000-0000-4000-8000-0000000000a1',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'approvals'], relations: [] }],
  },
  {
    id: 'core-update-task-state-revoked-admin',
    note: 'core.updateTaskState changing what a state asks to be there fails as notAdmin for an invoker whose admin grant was revoked',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: VECTOR_INVOKER } },
      { entity: 'RoleRevocation', id: 'urn:example:revocation', fields: { grant: 'urn:example:grant' } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', approverKind: '' },
    invocationId: '00000000-0000-4000-8000-0000000000a2',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'approverKind'], relations: [] }],
  },
  {
    id: 'core-update-task-state-rename',
    note: 'core.updateTaskState renaming a state needs no admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', name: 'In review', color: 'orange' },
    invocationId: '00000000-0000-4000-8000-0000000000a3',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'slug', 'color'], relations: [] }],
  },
  {
    id: 'core-update-task-state-admin',
    note: 'core.updateTaskState changing a state’s approvals succeeds for an invoker holding a standing admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: VECTOR_INVOKER } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', approvals: 2 },
    invocationId: '00000000-0000-4000-8000-0000000000a4',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'approvals'], relations: [] }],
  },
  {
    id: 'core-add-task-state-evidence-not-admin',
    note: 'core.addTaskStateEvidence fails as notAdmin for an invoker who holds no admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:done', fields: { name: 'Done', slug: 'done', semantic: 'done' } },
    ],
    operation: 'addTaskStateEvidence',
    args: { slug: 'done', requirement: { entity: 'CollectionBlock', via: 'responses' } },
    invocationId: '00000000-0000-4000-8000-0000000000a5',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'evidence'], relations: [] }],
  },
  {
    id: 'core-remove-board-column',
    note: 'core.removeBoardColumn hands the column’s cards to the board and deletes the column, never a card',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskBlock', id: 'urn:example:a', fields: { title: 'A', status: 'todo' } },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:lane',
        fields: { kind: 'column', title: 'Thursday' },
        relations: { arranges: ['urn:example:a'] },
      },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:board',
        fields: { kind: 'board', title: 'Week' },
        relations: { children: ['urn:example:lane'] },
      },
    ],
    operation: 'removeBoardColumn',
    args: { board: 'urn:example:board', column: 'urn:example:lane' },
    invocationId: '00000000-0000-4000-8000-000000000011',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'title'], relations: ['children', 'arranges'] },
      { entity: 'TaskBlock', fields: ['title'], relations: [] },
    ],
  },
  /*
    The space's own board is its board landmark. A space that has one answers it, so a second press —
    or a second member a moment later — opens the board that is there rather than making another.
  */
  {
    id: 'core-make-space-board',
    note: 'core.makeSpaceBoard makes a board gathering from the space collection, with a column per state, and names it the space’s board landmark',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'Space', id: 'urn:example:space', fields: { name: 'Ours' } },
      { entity: 'CollectionBlock', id: 'urn:example:root', fields: { kind: 'space', title: 'Ours' } },
    ],
    operation: 'makeSpaceBoard',
    args: { space: 'urn:example:space', root: 'urn:example:root', states: ['todo', 'done'] },
    invocationId: '00000000-0000-4000-8000-0000000000a6',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'title', 'slug'], relations: ['children', 'gathers'] },
      { entity: 'SpaceLandmark', fields: ['name'], relations: ['node'] },
    ],
  },
  {
    id: 'core-make-space-board-landmark',
    note: 'core.makeSpaceBoard with a landmark makes a board named by that landmark, beside the space’s own board',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'Space', id: 'urn:example:space', fields: { name: 'Ours' } },
      { entity: 'CollectionBlock', id: 'urn:example:root', fields: { kind: 'space', title: 'Ours' } },
      { entity: 'CollectionBlock', id: 'urn:example:board', fields: { kind: 'board', title: 'Everything' } },
      { entity: 'SpaceLandmark', id: 'urn:example:landmark', fields: { name: 'board', node: 'urn:example:board' } },
    ],
    operation: 'makeSpaceBoard',
    args: {
      space: 'urn:example:space',
      root: 'urn:example:root',
      title: 'Delivery',
      states: ['identified', 'done'],
      landmark: 'flow:Delivery',
    },
    invocationId: '00000000-0000-4000-8000-000000000103',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'title', 'slug'], relations: ['children', 'gathers'] },
      { entity: 'SpaceLandmark', fields: ['name'], relations: ['node'] },
    ],
  },
  {
    id: 'core-make-space-board-existing',
    note: 'core.makeSpaceBoard answers the board the space’s board landmark names, and makes nothing, when there is one',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'Space', id: 'urn:example:space', fields: { name: 'Ours' } },
      { entity: 'CollectionBlock', id: 'urn:example:board', fields: { kind: 'board', title: 'Everything' } },
      { entity: 'SpaceLandmark', id: 'urn:example:landmark', fields: { name: 'board', node: 'urn:example:board' } },
    ],
    operation: 'makeSpaceBoard',
    args: { space: 'urn:example:space', states: ['todo', 'done'] },
    invocationId: '00000000-0000-4000-8000-0000000000a7',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind', 'title'], relations: ['children'] },
      { entity: 'SpaceLandmark', fields: ['name'], relations: ['node'] },
    ],
  },
  {
    id: 'core-place-card',
    retired:
      'core.placeCard finds the placement a canvas draws itself and takes no `placement` or `duplicates` (core manifest 4): core-place-card-drawn',
    note: 'core.placeCard edits the placement a canvas draws, removes the duplicate it outranks, and answers with what it held',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'Placement', id: 'urn:example:drawn', fields: { nodeType: 'TaskBlock', x: 10, y: 20 } },
      { entity: 'Placement', id: 'urn:example:stray', fields: { nodeType: 'TaskBlock', x: 90, y: 90 } },
    ],
    operation: 'placeCard',
    args: {
      canvas: 'urn:example:canvas',
      node: 'urn:example:card',
      fields: { x: 300, y: 400 },
      placement: 'urn:example:drawn',
      duplicates: ['urn:example:stray'],
    },
    invocationId: '00000000-0000-4000-8000-000000000012',
    invokedAt: AT,
    observe: [{ entity: 'Placement', fields: ['nodeType', 'x', 'y'], relations: [] }],
  },
  /*
    The slug rule every vocabulary create follows: derived from the name, and refused when the space
    already holds it — a retired record included, since it still names the work sitting in it.
  */
  {
    id: 'core-create-task-state-taken',
    note: 'core.createTaskState refuses a name whose slug a retired state still holds, and writes nothing',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:blocked', fields: { name: 'Blocked', slug: 'blocked', retired: true } },
    ],
    operation: 'createTaskState',
    args: { space: 'urn:example:space', name: ' BLOCKED ' },
    invocationId: '00000000-0000-4000-8000-000000000020',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'slug', 'retired'], relations: [] }],
  },
  {
    id: 'core-mark-read-heals',
    note: 'core.markRead moves the oldest marker for a record to the invocation’s time and removes a doubled one',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'ReadMarker',
        id: 'urn:example:marker',
        fields: { nodeId: 'urn:example:channel', spaceUuid: 'space', lastReadAt: '2026-01-01T00:00:00.000Z' },
      },
      {
        entity: 'ReadMarker',
        id: 'urn:example:doubled',
        fields: { nodeId: 'urn:example:channel', spaceUuid: 'space', lastReadAt: '2026-01-02T00:00:00.000Z' },
      },
    ],
    operation: 'markRead',
    args: { node: 'urn:example:channel', space: 'space' },
    invocationId: '00000000-0000-4000-8000-000000000021',
    invokedAt: AT,
    observe: [{ entity: 'ReadMarker', fields: ['nodeId', 'spaceUuid', 'lastReadAt'], relations: [] }],
  },
  /*
    The generic record writes, on whatever record type they are handed: several deleted as one act,
    and a record moved between holders through a relation the call names.
  */
  {
    id: 'core-delete-records-any',
    note: 'core.deleteRecords deletes records of two types named at run time, and leaves the rest',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskBlock', id: 'urn:example:gone-task', fields: { title: 'Gone', status: 'todo' } },
      { entity: 'TaskBlock', id: 'urn:example:kept-task', fields: { title: 'Kept', status: 'todo' } },
      { entity: 'TextBlock', id: 'urn:example:gone-line', fields: { text: 'gone' } },
    ],
    operation: 'deleteRecords',
    args: {
      records: [
        { entity: 'TaskBlock', id: 'urn:example:gone-task' },
        { entity: 'TextBlock', id: 'urn:example:gone-line' },
      ],
    },
    invocationId: '00000000-0000-4000-8000-000000000022',
    invokedAt: AT,
    observe: [
      { entity: 'TaskBlock', fields: ['title'], relations: [] },
      { entity: 'TextBlock', fields: ['text'], relations: [] },
    ],
  },
  {
    id: 'core-move-under',
    note: 'core.moveUnder takes a record off one holder’s list and onto another’s, the relation named at run time',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskBlock', id: 'urn:example:card', fields: { title: 'Card', status: 'todo' } },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:from',
        fields: { kind: 'folder' },
        relations: { children: ['urn:example:card'] },
      },
      { entity: 'CollectionBlock', id: 'urn:example:to', fields: { kind: 'folder' } },
    ],
    operation: 'moveUnder',
    args: {
      holder: 'CollectionBlock',
      relation: 'children',
      record: 'urn:example:card',
      from: 'urn:example:from',
      to: 'urn:example:to',
    },
    invocationId: '00000000-0000-4000-8000-000000000023',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] }],
  },
  /*
    The space's own settings: a default template and theme each members open the space with, set and
    cleared (empty leaves the choice to each member's own default), and its two pictures — one set,
    one taken away, and a field that is not a picture refused before anything is written.
  */
  {
    id: 'core-set-space-default-template',
    note: 'core.setSpaceDefaultTemplate writes the template members open the space with',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ defaultTemplateId: 'feed' })],
    operation: 'setSpaceDefaultTemplate',
    args: { space: 'urn:example:space', template: 'workshop' },
    invocationId: '00000000-0000-4000-8000-000000000092',
    invokedAt: AT,
    observe: [SPACE_SETTINGS],
  },
  {
    id: 'core-clear-space-default-template',
    note: 'core.setSpaceDefaultTemplate with an empty template clears the choice, so the field reads as absent',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ defaultTemplateId: 'feed' })],
    operation: 'setSpaceDefaultTemplate',
    args: { space: 'urn:example:space', template: '' },
    invocationId: '00000000-0000-4000-8000-000000000093',
    invokedAt: AT,
    observe: [SPACE_SETTINGS],
  },
  {
    id: 'core-set-space-default-theme',
    note: 'core.setSpaceDefaultTheme writes the theme members open the space with, and leaves the template',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ defaultTemplateId: 'feed' })],
    operation: 'setSpaceDefaultTheme',
    args: { space: 'urn:example:space', theme: 'retro' },
    invocationId: '00000000-0000-4000-8000-000000000094',
    invokedAt: AT,
    observe: [SPACE_SETTINGS],
  },
  {
    id: 'core-clear-space-default-theme',
    note: 'core.setSpaceDefaultTheme with an empty theme clears the choice',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ defaultThemeId: 'retro' })],
    operation: 'setSpaceDefaultTheme',
    args: { space: 'urn:example:space', theme: '' },
    invocationId: '00000000-0000-4000-8000-000000000095',
    invokedAt: AT,
    observe: [SPACE_SETTINGS],
  },
  {
    id: 'core-set-space-image',
    note: 'core.setSpaceImage puts a picture in the avatar, and leaves the cover as it was',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ coverImage: PICTURE })],
    operation: 'setSpaceImage',
    args: { space: 'urn:example:space', field: 'avatar', image: PICTURE },
    invocationId: '00000000-0000-4000-8000-000000000096',
    invokedAt: AT,
    observe: [SPACE_PICTURES],
  },
  {
    id: 'core-clear-space-image',
    note: 'core.setSpaceImage with no image takes the cover away, and leaves the avatar',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ avatar: PICTURE, coverImage: PICTURE })],
    operation: 'setSpaceImage',
    args: { space: 'urn:example:space', field: 'coverImage' },
    invocationId: '00000000-0000-4000-8000-000000000097',
    invokedAt: AT,
    observe: [SPACE_PICTURES],
  },
  {
    id: 'core-space-image-not-an-image-field',
    note: 'core.setSpaceImage naming a field that is not a picture fails as notAnImageField and writes nothing',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'setSpaceImage',
    args: { space: 'urn:example:space', field: 'name', image: PICTURE },
    invocationId: '00000000-0000-4000-8000-000000000098',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'avatar'], relations: [] }],
  },
  {
    id: 'core-set-space-hue',
    note: 'core.setSpaceHue writes the hue the space’s generated tile and cover are drawn in',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'setSpaceHue',
    args: { space: 'urn:example:space', hue: 200 },
    invocationId: '00000000-0000-4000-8000-000000000100',
    invokedAt: AT,
    observe: [SPACE_HUE],
  },
  {
    id: 'core-clear-space-hue',
    note: 'core.setSpaceHue with no hue takes it away, so the space is drawn in the hue its id gives',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ hue: 200 })],
    operation: 'setSpaceHue',
    args: { space: 'urn:example:space' },
    invocationId: '00000000-0000-4000-8000-000000000101',
    invokedAt: AT,
    observe: [SPACE_HUE],
  },
  {
    id: 'core-space-hue-not-a-hue',
    note: 'core.setSpaceHue given a number that is not a whole degree from 0 to 359 fails as notAHue and writes nothing',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ hue: 200 })],
    operation: 'setSpaceHue',
    args: { space: 'urn:example:space', hue: 360 },
    invocationId: '00000000-0000-4000-8000-000000000102',
    invokedAt: AT,
    observe: [SPACE_HUE],
  },
  /*
    Naming a state: the space's own board gains a column bound to it in the same act, and a space
    with no board landmark gains nothing.
  */
  {
    id: 'core-create-task-state-column',
    note: 'core.createTaskState names the state and gives the board the space’s board landmark names a column bound to it',
    operations: CORE_OPERATIONS,
    dataset: [
      { ...SPACE({}), relations: { taskStates: ['urn:example:doing', 'urn:example:todo'] } },
      { entity: 'TaskState', id: 'urn:example:todo', fields: { name: 'To do', slug: 'todo', semantic: 'open' } },
      { entity: 'TaskState', id: 'urn:example:doing', fields: { name: 'Doing', slug: 'doing', semantic: 'active' } },
      {
        entity: 'TaskState',
        id: 'urn:example:old',
        fields: { name: 'Old', slug: 'old', semantic: 'open', retired: true },
      },
      { entity: 'CollectionBlock', id: 'urn:example:board', fields: { kind: 'board', title: 'Everything' } },
      { entity: 'SpaceLandmark', id: 'urn:example:landmark', fields: { name: 'board', node: 'urn:example:board' } },
    ],
    operation: 'createTaskState',
    args: { space: 'urn:example:space', name: 'Blocked', semantic: 'blocked' },
    invocationId: '00000000-0000-4000-8000-0000000000b2',
    invokedAt: AT,
    observe: [
      { entity: 'TaskState', fields: ['name', 'slug', 'semantic'], relations: [] },
      { entity: 'CollectionBlock', fields: ['kind', 'title', 'slug'], relations: ['children'] },
    ],
  },
  {
    id: 'core-create-task-state-no-board',
    note: 'core.createTaskState in a space with no board landmark names the state and makes no column',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'createTaskState',
    args: { space: 'urn:example:space', name: 'Blocked' },
    invocationId: '00000000-0000-4000-8000-0000000000b3',
    invokedAt: AT,
    observe: [
      { entity: 'TaskState', fields: ['name', 'slug', 'semantic'], relations: [] },
      { entity: 'CollectionBlock', fields: ['kind', 'slug'], relations: [] },
    ],
  },
  {
    id: 'core-set-signal-type-retired',
    note: 'core.setSignalTypeRetired withdraws a reaction by its slug and leaves what people gave',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'SignalType', id: 'urn:example:like', fields: { name: 'Like', slug: 'like', mode: 'toggle' } },
      { entity: 'Signal', id: 'urn:example:given', fields: { signalTypeId: 'urn:example:like', value: 1 } },
    ],
    operation: 'setSignalTypeRetired',
    args: { slug: 'like', retired: true },
    invocationId: '00000000-0000-4000-8000-0000000000b4',
    invokedAt: AT,
    observe: [
      { entity: 'SignalType', fields: ['slug', 'retired'], relations: [] },
      { entity: 'Signal', fields: ['signalTypeId', 'value'], relations: [] },
    ],
  },
  /*
    What a new conversation starts out interpreted for. A model in or out of the list is the
    community's to change under its policy; whether conversations are interpreted at all sends members'
    words to a model, and only whoever administers the space may change it — as for the space's own
    collection, which is everybody's conversation outside calls. A call's own is its participants'.
  */
  {
    id: 'core-set-space-interpretation',
    note: 'core.setSpaceInterpretation turns one model on in what the space looks for, from the fallback when it holds no list, and answers with what it holds',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ autoInterpret: true })],
    operation: 'setSpaceInterpretation',
    args: { space: 'urn:example:space', entity: 'DecisionBlock', on: true, fallback: ['TaskBlock', 'EventBlock'] },
    invocationId: '00000000-0000-4000-8000-0000000000b5',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'autoInterpret', 'extractionTargets'], relations: [] }],
  },
  {
    id: 'core-set-space-interpretation-not-admin',
    retired:
      'Whoever made the space administers it while nobody holds `admin`, and the runner’s agent made the seeded space, so this invoker is allowed: core-set-space-interpretation-not-admin-member',
    note: 'core.setSpaceInterpretation switching interpretation off fails as notAdmin for an invoker who holds no admin grant, and changes nothing',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ autoInterpret: true })],
    operation: 'setSpaceInterpretation',
    args: { space: 'urn:example:space', autoInterpret: false },
    invocationId: '00000000-0000-4000-8000-0000000000b6',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'autoInterpret'], relations: [] }],
  },
  {
    id: 'core-set-space-interpretation-admin',
    note: 'core.setSpaceInterpretation switching interpretation off succeeds for an invoker holding a standing admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({ autoInterpret: true, extractionTargets: ['TaskBlock', 'EventBlock'] }),
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: VECTOR_INVOKER } },
    ],
    operation: 'setSpaceInterpretation',
    args: { space: 'urn:example:space', autoInterpret: false, entity: 'EventBlock', on: false },
    invocationId: '00000000-0000-4000-8000-0000000000b7',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'autoInterpret', 'extractionTargets'], relations: [] }],
  },
  {
    id: 'core-set-collection-interpretation-root-not-admin',
    retired:
      'Whoever made the space administers it while nobody holds `admin`, and the runner’s agent made the seeded space, so this invoker is allowed: core-set-collection-interpretation-root-not-admin-member',
    note: 'core.setCollectionInterpretation on the space’s own collection fails as notAdmin for an invoker who holds no admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({ root: 'urn:example:root' }),
      { entity: 'CollectionBlock', id: 'urn:example:root', fields: { kind: 'channel', autoExtract: true } },
    ],
    operation: 'setCollectionInterpretation',
    args: { collection: 'urn:example:root', autoExtract: false },
    invocationId: '00000000-0000-4000-8000-0000000000b8',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'autoExtract'], relations: [] }],
  },
  {
    id: 'core-set-collection-interpretation-call',
    note: 'core.setCollectionInterpretation on a call needs no admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({ root: 'urn:example:root' }),
      { entity: 'CollectionBlock', id: 'urn:example:root', fields: { kind: 'channel', autoExtract: true } },
      { entity: 'CollectionBlock', id: 'urn:example:call', fields: { kind: 'call', autoExtract: true } },
    ],
    operation: 'setCollectionInterpretation',
    args: { collection: 'urn:example:call', autoExtract: false },
    invocationId: '00000000-0000-4000-8000-0000000000b9',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'autoExtract'], relations: [] }],
  },
  {
    id: 'core-set-collection-interpretation-group',
    note: 'core.setCollectionInterpretation given several models adds the ones not yet listed, in order, in one write',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({ root: 'urn:example:root' }),
      { entity: 'CollectionBlock', id: 'urn:example:root', fields: { kind: 'channel', autoExtract: true } },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:call',
        fields: { kind: 'call', autoExtract: true, extractionTargets: ['TaskBlock'] },
      },
    ],
    operation: 'setCollectionInterpretation',
    args: { collection: 'urn:example:call', entities: ['EventBlock', 'TaskBlock', 'NoteBlock'], on: true },
    invocationId: '00000000-0000-4000-8000-0000000000fd',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'extractionTargets'], relations: [] }],
  },
  {
    id: 'core-set-collection-interpretation-group-off',
    note: 'core.setCollectionInterpretation given several models with on false takes each out of the list and keeps the rest',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({ root: 'urn:example:root' }),
      { entity: 'CollectionBlock', id: 'urn:example:root', fields: { kind: 'channel', autoExtract: true } },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:call',
        fields: { kind: 'call', autoExtract: true, extractionTargets: ['TaskBlock', 'EventBlock', 'NoteBlock'] },
      },
    ],
    operation: 'setCollectionInterpretation',
    args: { collection: 'urn:example:call', entities: ['EventBlock', 'TaskBlock'], on: false },
    invocationId: '00000000-0000-4000-8000-0000000000fe',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'extractionTargets'], relations: [] }],
  },
  {
    id: 'core-set-thread-mode',
    note: 'core.setThreadMode writes how deep the space’s conversations may go',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ threadMode: 'fractal' })],
    operation: 'setThreadMode',
    args: { space: 'urn:example:space', mode: 'flat' },
    invocationId: '00000000-0000-4000-8000-0000000000ba',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'threadMode'], relations: [] }],
  },
  {
    id: 'core-set-thread-mode-not-a-mode',
    note: 'core.setThreadMode given anything but flat or fractal fails as notAMode and writes nothing',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ threadMode: 'fractal' })],
    operation: 'setThreadMode',
    args: { space: 'urn:example:space', mode: 'deep' },
    invocationId: '00000000-0000-4000-8000-0000000000bb',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'threadMode'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule-not-admin',
    retired:
      'Whoever made the space administers it while nobody holds `admin`, and the runner’s agent made the seeded space, so this invoker is allowed: core-set-task-workflow-rule-not-admin-member',
    note: 'core.setTaskWorkflowRule fails as notAdmin for an invoker who holds no admin grant, and changes nothing',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next' },
    invocationId: '00000000-0000-4000-8000-0000000000bc',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule',
    note: 'core.setTaskWorkflowRule writes the rule moves between states follow, for an invoker holding a standing admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({}),
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: VECTOR_INVOKER } },
    ],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next-and-back' },
    invocationId: '00000000-0000-4000-8000-0000000000bd',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  {
    id: 'core-create-space',
    note: 'core.createSpace makes the space’s record, its place and its own collection, interpreted as the space starts new conversations, and names it the root',
    operations: CORE_OPERATIONS,
    dataset: [],
    operation: 'createSpace',
    args: {
      fields: { uuid: 'garden', name: 'Garden', discovery: 'hidden', autoInterpret: false },
      location: { latitude: 51.5, longitude: -0.1, name: 'The allotment' },
    },
    invocationId: '00000000-0000-4000-8000-0000000000be',
    invokedAt: AT,
    observe: [
      { entity: 'Space', fields: ['uuid', 'name', 'discovery', 'autoInterpret'], relations: ['root', 'location'] },
      { entity: 'LocationBlock', fields: ['name', 'latitude', 'longitude'], relations: [] },
      { entity: 'CollectionBlock', fields: ['kind', 'mode', 'autoExtract', 'extractionTargets'], relations: [] },
    ],
  },
  {
    id: 'core-revise-record',
    note: 'core.reviseRecord writes the fields given and makes the record a link holds, as one act',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'reviseRecord',
    args: {
      entity: 'Space',
      id: 'urn:example:space',
      fields: { name: 'Orchard' },
      relations: [
        {
          name: 'location',
          many: false,
          entries: [
            { key: 'new-1', entity: 'LocationBlock', fields: { name: 'The orchard', latitude: 51, longitude: -1 } },
          ],
        },
      ],
    },
    invocationId: '00000000-0000-4000-8000-0000000000ff',
    invokedAt: AT,
    observe: [
      { entity: 'Space', fields: ['name'], relations: ['location'] },
      { entity: 'LocationBlock', fields: ['name', 'latitude', 'longitude'], relations: [] },
    ],
  },
  {
    id: 'core-inverse-unset-sentinel',
    note: 'a placement field holding the old stored sentinel is recorded as itself, raw, so its undo writes back what the row held',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'Placement', id: 'urn:example:placement', fields: { x: 10, y: 20, color: 'we:unset' } }],
    operation: 'editRecord',
    args: { entity: 'Placement', id: 'urn:example:placement', fields: { color: '#ff0000', x: 30 } },
    invocationId: '00000000-0000-4000-8000-0000000000cb',
    invokedAt: AT,
    inverse: true,
    observe: [{ entity: 'Placement', fields: ['x', 'y', 'color'], relations: [] }],
  },
  {
    id: 'core-revert-unset-sentinel',
    note: 'a set putting back the old stored sentinel compares and writes it raw, so the row reads as it did',
    operations: {},
    dataset: [{ entity: 'Placement', id: 'urn:example:placement', fields: { x: 30, y: 20, color: '#ff0000' } }],
    operation: 'revert',
    args: {},
    invocationId: '00000000-0000-4000-8000-0000000000db',
    invokedAt: AT,
    revert: {
      groups: [
        {
          writes: [
            {
              set: {
                entity: 'Placement',
                id: 'urn:example:placement',
                expect: { color: '#ff0000', x: 30 },
                fields: { color: 'we:unset', x: 10 },
              },
            },
          ],
        },
      ],
    },
    observe: [{ entity: 'Placement', fields: ['x', 'y', 'color'], relations: [] }],
  },
  {
    id: 'core-place-card-drawn',
    note: 'core.placeCard finds the placement the canvas draws for the card, deletes the other beside it as a checked duplicate, edits the one drawn, and answers with what it held',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'Placement',
        id: 'urn:example:one',
        fields: { nodeType: 'TaskBlock', x: 10, y: 20, node: 'urn:example:card' },
      },
      {
        entity: 'Placement',
        id: 'urn:example:two',
        fields: { nodeType: 'TaskBlock', x: 10, y: 20, node: 'urn:example:card' },
      },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:canvas',
        fields: { kind: 'canvas' },
        relations: { children: ['urn:example:one', 'urn:example:two'] },
      },
    ],
    operation: 'placeCard',
    args: { canvas: 'urn:example:canvas', node: 'urn:example:card', fields: { x: 300 } },
    invocationId: '00000000-0000-4000-8000-0000000000dc',
    invokedAt: AT,
    inverse: true,
    observe: [{ entity: 'Placement', fields: ['nodeType', 'x', 'y'], relations: ['node'] }],
  },
  {
    id: 'core-place-card-new',
    note: 'core.placeCard makes a placement under the canvas for a card with none, which an undo may delete again',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'CollectionBlock', id: 'urn:example:canvas', fields: { kind: 'canvas' } }],
    operation: 'placeCard',
    args: { canvas: 'urn:example:canvas', node: 'urn:example:card', nodeType: 'TaskBlock', fields: { x: 1, y: 2 } },
    invocationId: '00000000-0000-4000-8000-0000000000dd',
    invokedAt: AT,
    inverse: true,
    observe: [
      { entity: 'Placement', fields: ['nodeType', 'x', 'y'], relations: ['node'] },
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] },
    ],
  },
  {
    id: 'core-clear-placements',
    note: 'core.clearPlacements takes a card off a canvas, keeping how it looked so an undo puts it back unless it is back already',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'Placement',
        id: 'urn:example:one',
        fields: { nodeType: 'TaskBlock', x: 4, y: 5, node: 'urn:example:card' },
      },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:canvas',
        fields: { kind: 'canvas' },
        relations: { children: ['urn:example:one'] },
      },
    ],
    operation: 'clearPlacements',
    args: { canvas: 'urn:example:canvas', nodes: ['urn:example:card'] },
    invocationId: '00000000-0000-4000-8000-0000000000de',
    invokedAt: AT,
    inverse: true,
    observe: [{ entity: 'Placement', fields: ['x', 'y'], relations: [] }],
  },
  {
    id: 'core-connect-records-titled',
    note: 'core.connectRecords keys the connection from the titles it is given and its label, and makes a record filled in inline for one of its relations',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskBlock', id: 'urn:example:a', fields: { title: 'A', status: 'todo' } },
      { entity: 'TaskBlock', id: 'urn:example:b', fields: { title: 'B', status: 'todo' } },
    ],
    operation: 'connectRecords',
    args: {
      source: 'urn:example:a',
      sourceType: 'TaskBlock',
      target: 'urn:example:b',
      targetType: 'TaskBlock',
      sourceTitle: ' A ',
      targetTitle: 'B',
      fields: { label: 'needs' },
      relations: [
        {
          name: 'generatedBy',
          many: false,
          entries: [{ key: 'new-1', entity: 'ModelRun', fields: { kind: 'connect', model: 'a model' } }],
        },
      ],
    },
    invocationId: '00000000-0000-4000-8000-0000000000df',
    invokedAt: AT,
    observe: [
      { entity: 'Relationship', fields: ['connection', 'label'], relations: ['source', 'target', 'generatedBy'] },
      { entity: 'ModelRun', fields: ['kind', 'model'], relations: [] },
    ],
  },
  /*
    Who the invoker is, across their devices (`invokerDids`). A grant names a person, so it is matched
    against the person alone, the last of the list: not a grant under one of their other keys, a
    revoked device's or one acting for them. Authorship is matched against the whole list, so a post
    or a reply the runner's agent seeded — written, for these cases, on another of the invoker's
    devices — is the invoker's own.
  */
  {
    id: 'core-update-task-state-admin-grant-under-person',
    note: 'core.updateTaskState changing a state’s approvals succeeds for an invoker whose person holds the admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: 'did:example:person' } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', approvals: 2 },
    invokerDids: [VECTOR_INVOKER, 'did:example:person'],
    invocationId: '00000000-0000-4000-8000-0000000000e0',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'approvals'], relations: [] }],
  },
  {
    id: 'core-update-task-state-admin-grant-under-other-person',
    note: 'core.updateTaskState changing a state’s approvals fails as notAdmin when somebody else’s person holds the only admin grant',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: 'did:example:ana' } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', approvals: 2 },
    invokerDids: [VECTOR_INVOKER, 'did:example:person'],
    invocationId: '00000000-0000-4000-8000-0000000000e1',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'approvals'], relations: [] }],
  },
  {
    id: 'core-update-task-state-admin-grant-under-revoked-device',
    note: 'core.updateTaskState fails as notAdmin when the only admin grant is under another of the invoker’s keys, a revoked device’s, and not their person',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: 'did:example:old-laptop' } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', approvals: 2 },
    invokerDids: [VECTOR_INVOKER, 'did:example:old-laptop', 'did:example:person'],
    invocationId: '00000000-0000-4000-8000-0000000000e2',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'approvals'], relations: [] }],
  },
  {
    id: 'core-update-task-state-admin-grant-under-own-bot',
    note: 'core.updateTaskState fails as notAdmin when the only admin grant is under a key acting for the invoker’s person, and not the person',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TaskState', id: 'urn:example:review', fields: { name: 'Review', slug: 'review', semantic: 'active' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: 'did:example:my-bot' } },
    ],
    operation: 'updateTaskState',
    args: { slug: 'review', approvals: 2 },
    invokerDids: [VECTOR_INVOKER, 'did:example:my-bot', 'did:example:person'],
    invocationId: '00000000-0000-4000-8000-0000000000e3',
    invokedAt: AT,
    observe: [{ entity: 'TaskState', fields: ['name', 'approvals'], relations: [] }],
  },
  {
    id: 'core-delete-post-own-from-other-device',
    note: 'core.deletePost deletes a post the invoker wrote on another of their devices, with its blocks',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document' },
        relations: { children: ['urn:example:line'] },
      },
      { entity: 'TextBlock', id: 'urn:example:line', fields: { text: 'line' } },
    ],
    operation: 'deletePost',
    args: { post: 'urn:example:post', parts: [{ entity: 'TextBlock', id: 'urn:example:line' }] },
    invoker: 'did:example:laptop',
    invokerDids: ['did:example:laptop', VECTOR_INVOKER, 'did:example:person'],
    invocationId: '00000000-0000-4000-8000-0000000000e4',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] },
      { entity: 'TextBlock', fields: ['text'], relations: [] },
    ],
  },
  {
    id: 'core-delete-post-own-reply-from-other-device',
    note: 'core.deletePost deletes a post whose only reply the invoker wrote on another of their devices, rather than refusing it as othersBuiltOnIt, and leaves the reply',
    operations: CORE_OPERATIONS,
    dataset: [
      {
        entity: 'CollectionBlock',
        id: 'urn:example:post',
        fields: { kind: 'post', mode: 'document' },
        relations: { responses: ['urn:example:reply'] },
      },
      { entity: 'CollectionBlock', id: 'urn:example:reply', fields: { kind: 'reply', mode: 'document' } },
    ],
    operation: 'deletePost',
    args: { post: 'urn:example:post', parts: [] },
    invoker: 'did:example:laptop',
    invokerDids: ['did:example:laptop', VECTOR_INVOKER, 'did:example:person'],
    invocationId: '00000000-0000-4000-8000-0000000000e5',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind'], relations: ['responses'] }],
  },
  /*
    Who administers the space, as the operations read it: whoever holds `admin`, or whoever made the
    space while nobody does. The seeded space is the runner's agent's, so "a member" is an invoker
    speaking from another key.
  */
  {
    id: 'core-set-space-interpretation-not-admin-member',
    note: 'core.setSpaceInterpretation switching interpretation off fails as notAdmin for a member who neither holds admin nor made the space, and changes nothing',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({ autoInterpret: true })],
    operation: 'setSpaceInterpretation',
    args: { space: 'urn:example:space', autoInterpret: false },
    invoker: 'did:example:member',
    invokerDids: ['did:example:member'],
    invocationId: '00000000-0000-4000-8000-0000000000f0',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'autoInterpret'], relations: [] }],
  },
  {
    id: 'core-set-collection-interpretation-root-not-admin-member',
    note: 'core.setCollectionInterpretation on the space’s own collection fails as notAdmin for a member who neither holds admin nor made the space',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({ root: 'urn:example:root' }),
      { entity: 'CollectionBlock', id: 'urn:example:root', fields: { kind: 'channel', autoExtract: true } },
    ],
    operation: 'setCollectionInterpretation',
    args: { collection: 'urn:example:root', autoExtract: false },
    invoker: 'did:example:member',
    invokerDids: ['did:example:member'],
    invocationId: '00000000-0000-4000-8000-0000000000f1',
    invokedAt: AT,
    observe: [{ entity: 'CollectionBlock', fields: ['kind', 'autoExtract'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule-not-admin-member',
    note: 'core.setTaskWorkflowRule fails as notAdmin for a member who neither holds admin nor made the space, and changes nothing',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next' },
    invoker: 'did:example:member',
    invokerDids: ['did:example:member'],
    invocationId: '00000000-0000-4000-8000-0000000000f2',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule-creator-no-admins',
    note: 'core.setTaskWorkflowRule succeeds for whoever made the space while nobody holds admin — a personal space’s owner among them',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next' },
    invocationId: '00000000-0000-4000-8000-0000000000f3',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule-creator-from-other-device',
    note: 'core.setTaskWorkflowRule succeeds for whoever made the space, speaking from another of their devices, while nobody holds admin',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next' },
    invoker: 'did:example:laptop',
    invokerDids: ['did:example:laptop', VECTOR_INVOKER, 'did:example:person'],
    invocationId: '00000000-0000-4000-8000-0000000000f4',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule-creator-once-another-admins',
    note: 'core.setTaskWorkflowRule fails as notAdmin for whoever made the space once somebody else holds admin',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({}),
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: 'did:example:ana' } },
    ],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next' },
    invocationId: '00000000-0000-4000-8000-0000000000f5',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule-revoked-admin',
    note: 'core.setTaskWorkflowRule fails as notAdmin for an invoker whose admin grant was revoked while somebody else still holds admin',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({}),
      { entity: 'RoleGrant', id: 'urn:example:revoked', fields: { role: 'admin', agent: VECTOR_INVOKER } },
      { entity: 'RoleRevocation', id: 'urn:example:revocation', fields: { grant: 'urn:example:revoked' } },
      { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: 'did:example:ana' } },
    ],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next' },
    invocationId: '00000000-0000-4000-8000-0000000000f6',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  {
    id: 'core-set-task-workflow-rule-creator-every-grant-revoked',
    note: 'core.setTaskWorkflowRule succeeds for whoever made the space once every admin grant has been revoked, since nobody holds admin',
    operations: CORE_OPERATIONS,
    dataset: [
      SPACE({}),
      { entity: 'RoleGrant', id: 'urn:example:revoked', fields: { role: 'admin', agent: 'did:example:ana' } },
      { entity: 'RoleRevocation', id: 'urn:example:revocation', fields: { grant: 'urn:example:revoked' } },
    ],
    operation: 'setTaskWorkflowRule',
    args: { space: 'urn:example:space', rule: 'next' },
    invocationId: '00000000-0000-4000-8000-0000000000f7',
    invokedAt: AT,
    observe: [{ entity: 'Space', fields: ['name', 'taskWorkflowRule'], relations: [] }],
  },
  /*
    A kind's colour in the space's key: given, changed, and taken away — keeping what else the style
    says of how the kind is laid out, and nothing where it says nothing else.
  */
  {
    id: 'core-color-space-type-new',
    note: 'core.colorSpaceType colours a kind the key does not have yet: one style, under the space',
    operations: CORE_OPERATIONS,
    dataset: [SPACE({})],
    operation: 'colorSpaceType',
    args: { space: 'urn:example:space', nodeType: 'TaskBlock', color: '#336699' },
    invocationId: '00000000-0000-4000-8000-0000000000f8',
    invokedAt: AT,
    observe: [
      { entity: 'Space', fields: ['name'], relations: ['typeStyles'] },
      { entity: 'TypeStyle', fields: ['nodeType', 'color', 'display'], relations: [] },
    ],
  },
  {
    id: 'core-color-space-type-clear-keeps-layout',
    note: 'core.colorSpaceType with an empty colour takes the colour away and keeps how the kind is laid out',
    operations: CORE_OPERATIONS,
    dataset: [
      { ...SPACE({}), relations: { typeStyles: ['urn:example:style'] } },
      {
        entity: 'TypeStyle',
        id: 'urn:example:style',
        fields: { nodeType: 'TaskBlock', color: '#336699', display: '{"as":"card"}' },
      },
    ],
    operation: 'colorSpaceType',
    args: { space: 'urn:example:space', nodeType: 'TaskBlock', color: '' },
    invocationId: '00000000-0000-4000-8000-0000000000f9',
    invokedAt: AT,
    observe: [
      { entity: 'Space', fields: ['name'], relations: ['typeStyles'] },
      { entity: 'TypeStyle', fields: ['nodeType', 'color', 'display'], relations: [] },
    ],
  },
  {
    id: 'core-color-space-type-clear-only-colour',
    note: 'core.colorSpaceType with an empty colour removes a style that said nothing but the colour',
    operations: CORE_OPERATIONS,
    dataset: [
      { ...SPACE({}), relations: { typeStyles: ['urn:example:style'] } },
      { entity: 'TypeStyle', id: 'urn:example:style', fields: { nodeType: 'TaskBlock', color: '#336699' } },
    ],
    operation: 'colorSpaceType',
    args: { space: 'urn:example:space', nodeType: 'TaskBlock' },
    invocationId: '00000000-0000-4000-8000-0000000000fa',
    invokedAt: AT,
    observe: [
      { entity: 'Space', fields: ['name'], relations: ['typeStyles'] },
      { entity: 'TypeStyle', fields: ['nodeType', 'color', 'display'], relations: [] },
    ],
  },
  /*
    A kind's colour on one canvas: an empty colour makes nothing where the canvas has no style for
    the kind, and takes the colour away where it has one, as the value the canvas reads as none.
  */
  {
    id: 'core-color-canvas-type-clear-makes-nothing',
    note: 'core.colorCanvasType with an empty colour makes no style where the canvas has none',
    operations: CORE_OPERATIONS,
    dataset: [{ entity: 'CollectionBlock', id: 'urn:example:canvas', fields: { kind: 'canvas' } }],
    operation: 'colorCanvasType',
    args: { canvas: 'urn:example:canvas', nodeType: 'TaskBlock', color: '' },
    invocationId: '00000000-0000-4000-8000-0000000000fb',
    invokedAt: AT,
    observe: [
      { entity: 'CollectionBlock', fields: ['kind'], relations: ['children'] },
      { entity: 'TypeStyle', fields: ['nodeType', 'color'], relations: [] },
    ],
  },
  {
    id: 'core-color-canvas-type-clear',
    note: 'core.colorCanvasType with an empty colour takes a canvas’s colour for the kind away',
    operations: CORE_OPERATIONS,
    dataset: [
      { entity: 'TypeStyle', id: 'urn:example:style', fields: { nodeType: 'TaskBlock', color: '#336699' } },
      {
        entity: 'CollectionBlock',
        id: 'urn:example:canvas',
        fields: { kind: 'canvas' },
        relations: { children: ['urn:example:style'] },
      },
    ],
    operation: 'colorCanvasType',
    args: { canvas: 'urn:example:canvas', nodeType: 'TaskBlock', color: '' },
    invocationId: '00000000-0000-4000-8000-0000000000fc',
    invokedAt: AT,
    observe: [{ entity: 'TypeStyle', fields: ['nodeType', 'color'], relations: [] }],
  },
];

/** The suite's own operations a definition calls, by bare name, and their callees in turn. */
function suiteCallees(name: string, into: Record<string, OperationDefinition>): void {
  if (name in into || !OPERATIONS[name]) return;
  into[name] = OPERATIONS[name];
  for (const called of callsOf(OPERATIONS[name]))
    if (called.startsWith(`${VECTOR_NAMESPACE}.`)) suiteCallees(called.slice(VECTOR_NAMESPACE.length + 1), into);
}

/**
 * Each case carries only the operation it runs, and the suite's operations that one calls, so its
 * vector reads on its own.
 */
function trimmed(c: OperationCase): OperationCase {
  // A retired case runs nothing, and names no entity the file needs.
  if (c.retired) return { ...c, operations: {}, dataset: [], observe: [] };
  // A replay runs no operation of the suite's.
  if (c.revert) return { ...c, operations: {} };
  if (c.operations !== OPERATIONS) return { ...c, operations: { [c.operation]: c.operations[c.operation] } };
  const operations: Record<string, OperationDefinition> = {};
  suiteCallees(c.operation, operations);
  return { ...c, operations };
}

/** The format's cases, over the neutral entities: what an operations-only host must pass. */
export const OPERATION_CASES: OperationCase[] = CASES.map(trimmed);

/** WE's own operations' cases, over WE's manifest: what a host adopting WE's domain must pass too. */
export const CORE_OPERATION_CASES: OperationCase[] = CORE_CASES.map(trimmed);

/** Code-point order, the one every language can reproduce; `localeCompare` is the reader's alphabet. */
export function compareCodePoints(a: string, b: string): number {
  const x = Array.from(a, (char) => char.codePointAt(0)!);
  const y = Array.from(b, (char) => char.codePointAt(0)!);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

const sortedKeys = <T>(record: Record<string, T>): Record<string, T> =>
  Object.fromEntries(
    Object.keys(record)
      .sort(compareCodePoints)
      .map((key) => [key, record[key]]),
  );

type StepBody = {
  entity?: unknown;
  oneOf?: unknown[];
  scope?: { anchor?: unknown };
  parent?: { entity?: unknown };
  steps?: unknown[];
  expect?: unknown;
};

/** Each verb's body in a list of steps, at any depth of `forEach`. */
function* bodiesOf(steps: unknown[] | undefined): Generator<[string, StepBody]> {
  for (const step of steps ?? []) {
    for (const [verb, body] of Object.entries(step as Record<string, unknown>)) {
      if (verb === 'when' || !body || typeof body !== 'object') continue;
      yield [verb, body];
      yield* bodiesOf((body as StepBody).steps);
    }
  }
}

/**
 * The entity schemas the cases need, as the file carries them: every entity a case seeds, observes or
 * names in a step (its own operations' and the ones they call), every entity a relation of those
 * targets, and the access-control entities — each with only what changes what an operation does.
 */
/** Entities a case names so that the dataset has no type for them: never in the file's entities. */
const UNDECLARED_ENTITIES = new Set(['Nowhere']);

export function vectorEntities(
  cases: readonly OperationCase[] = OPERATION_CASES,
  schemas: Record<string, EntitySchema | VectorEntity> = FORMAT_ENTITIES,
): Record<string, VectorEntity> {
  const named = new Set<string>(PROTECTED_ENTITIES);
  for (const c of cases) {
    for (const record of [...c.dataset, ...(c.concurrent ?? []), ...c.observe]) named.add(record.entity);
    for (const op of [...Object.values(c.operations), ...Object.values(coreCalls(c.operations))])
      for (const [, body] of bodiesOf(op.steps)) {
        for (const name of [body.entity, ...(body.oneOf ?? []), body.scope?.anchor, body.parent?.entity])
          if (typeof name === 'string') named.add(name);
      }
  }
  const out: Record<string, VectorEntity> = {};
  const add = (name: string) => {
    if (name in out) return;
    if (UNDECLARED_ENTITIES.has(name)) return;
    const schema = schemas[name];
    if (!schema) throw new Error(`A case names "${name}", which the suite's entities do not declare`);
    out[name] = neutralEntity(schema);
    for (const relation of Object.values(schema.relations)) if (relation.target) add(relation.target);
  };
  for (const name of named) add(name);
  return sortedKeys(out);
}

function neutralEntity(schema: EntitySchema): VectorEntity {
  const properties = Object.fromEntries(
    Object.entries(schema.properties).map(([name, { type, required, default: fallback }]) => [
      name,
      { type, ...(required ? { required } : {}), ...(fallback !== undefined ? { default: fallback } : {}) },
    ]),
  );
  const relations = Object.fromEntries(
    Object.entries(schema.relations).map(([name, { target, cardinality, ordered, reverseOf }]) => [
      name,
      { target, cardinality, ...(ordered ? { ordered } : {}), ...(reverseOf ? { reverseOf } : {}) },
    ]),
  );
  return {
    properties: sortedKeys(properties),
    relations: sortedKeys(relations),
    ...(schema.abstract ? { abstract: true } : {}),
    ...(schema.blockable ? { blockable: true } : {}),
    ...(schema.appendOnly ? { appendOnly: true } : {}),
  };
}

/** The access-control entities, as the file lists them. */
export const VECTOR_PROTECTED_ENTITIES = [...PROTECTED_ENTITIES].sort(compareCodePoints);

export const OPERATION_CONFORMANCE_CASES = [...OPERATION_CASES, ...CORE_OPERATION_CASES].map(
  (c) => `operations.${c.id}` as const,
);
export type OperationConformanceCase = `operations.${string}`;

interface Model {
  addRelation(dataset: DatasetHandle, id: string, relation: string, targetId: string): Promise<void>;
  create(dataset: DatasetHandle, data: Record<string, unknown>, options?: { id?: string }): Promise<{ id: string }>;
  findAll(dataset: DatasetHandle, query?: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  setRelation(dataset: DatasetHandle, id: string, relation: string, ids: readonly string[]): Promise<void>;
}

/** The dataset's model of `entity`, or a thrown error when it has no such type. */
export const model = (entity: string, dataset: DatasetHandle) => {
  const found = getEntityForDataset(entity, dataset);
  if (!found) throw new Error(`The dataset has no type for "${entity}"`);
  return found as unknown as Model;
};

/** Absent and empty read alike on every backend: the contract never stores ''. */
const present = (value: unknown) => value !== undefined && value !== null && value !== '';

const idsIn = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((entry) => (typeof entry === 'string' ? entry : String((entry as { id?: unknown }).id)))
    : [];

/** `value` with every string equal to `from` replaced by `to`, at any depth. */
/** `value` with every string equal to `from`, at any depth, replaced by `to`: how the file's invoker becomes the runner's key and back. */
export function swap<T>(value: T, from: string, to: string): T {
  if (from === to) return value;
  if (value === from) return to as T;
  if (Array.isArray(value)) return value.map((entry: unknown) => swap(entry, from, to)) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, swap(entry, from, to)])) as T;
  return value;
}

/** Write `records` with the ids given, then their relations once all exist: a case's starting dataset. */
export async function seed(dataset: DatasetHandle, records: readonly SeedRecord[]): Promise<void> {
  for (const record of records) await model(record.entity, dataset).create(dataset, record.fields, { id: record.id });
  for (const record of records)
    for (const [relation, ids] of Object.entries(record.relations ?? {}))
      await model(record.entity, dataset).setRelation(dataset, record.id, relation, ids);
}

/**
 * Read back what a case observes, in the file's terms: records by id in code-point order, each
 * relation's members as read when the schema says it is ordered and in code-point order when it is a
 * set, so a backend that keeps a set in another order still matches.
 */
async function observe(
  dataset: DatasetHandle,
  observations: readonly Observation[],
  entities: Record<string, VectorEntity>,
): Promise<Record<string, ObservedRecord[]>> {
  const records: Record<string, ObservedRecord[]> = {};
  for (const { entity, fields, relations } of observations) {
    const toOne = (relation: string) => entities[entity]?.relations[relation]?.cardinality === 'one';
    // A row carries its relations as target ids without an include, and an include would ask the
    // backend to hydrate records the relation may not hold (`WeNode.mentions` holds agents' DIDs). A
    // to-one is read as it stands on the row, the one id, so a backend holding it any other way
    // differs from the file.
    const rows = await model(entity, dataset).findAll(dataset, {});
    records[entity] = rows
      .map((row) => {
        const out: ObservedRecord = { id: row.id as string };
        for (const field of fields) if (present(row[field])) out[field] = row[field];
        for (const relation of relations) {
          if (toOne(relation)) {
            if (present(row[relation])) out[relation] = row[relation];
            continue;
          }
          const ids = idsIn(row[relation]);
          if (!ids.length) continue;
          out[relation] = entities[entity]?.relations[relation]?.ordered ? ids : [...ids].sort(compareCodePoints);
        }
        return out;
      })
      .sort((a, b) => compareCodePoints(a.id, b.id));
  }
  return records;
}

/** The write check a host would register for the file's policy, with `person` the agent writing. */
function policyCheck(policy: VectorPolicy, person: string): EntityWriteCheck {
  return async (write) => {
    const request: ActionRequest = { action: actionOf(write.entity, write.kind, write.relation) };
    if (write.kind === 'create') {
      request.author = person;
      request.after = write.data ?? {};
    } else {
      // Always the backend's answer: what the transaction has staged, or else what is committed.
      const record = (await write.record?.()) ?? null;
      request.author = typeof record?.author === 'string' ? record.author : null;
      request.before = record;
      if (write.kind === 'edit') {
        request.after = record ? { ...record, ...write.data } : null;
        request.changed = Object.keys(write.data ?? {});
      }
    }
    const refusal = evaluate(policy.rules, request, { person, ...policy.invoker });
    if (refusal) throw new PolicyRefusal(refusal);
  };
}

/**
 * Commit a vector's `concurrent` records the moment its first `expect` find has read: another
 * writer landing between the read and the operation's end. Done by wrapping the find's entity's
 * read, since that read is the only moment the contract lets a caller see. Returns the undo.
 */
function interleave(dataset: DatasetHandle, vector: VectorInput, records: readonly SeedRecord[]): () => void {
  if (!records.length) return () => {};
  const finds = Object.values(vector.manifest.operations).flatMap((op) =>
    [...bodiesOf(op.steps)].filter(([verb, body]) => verb === 'find' && body.expect === true),
  );
  const entity = finds[0]?.[1].entity;
  if (typeof entity !== 'string') throw new Error(`${vector.id} has concurrent records but no expect find`);
  const Model = model(entity, dataset) as unknown as Record<string, unknown>;
  const own = Object.getOwnPropertyDescriptor(Model, 'findAll');
  const read = Model.findAll as (...args: unknown[]) => Promise<unknown>;
  let landed = false;
  Model.findAll = async function (this: unknown, ...args: unknown[]) {
    const rows = await read.apply(this, args);
    if (!landed) {
      landed = true;
      await seed(dataset, records);
    }
    return rows;
  };
  return () => {
    if (own) Object.defineProperty(Model, 'findAll', own);
    else delete Model.findAll;
  };
}

/**
 * Run one vector on a fresh subject and say what it produced, in the file's terms.
 *
 * `registerCalls` registers the vector's `calls` under their own namespaces, as an implementation
 * with none of WE's operations of its own does; a WE backend already has them.
 */
export async function runVector(
  subject: ConformanceSubject,
  context: VectorContext,
  vector: VectorInput,
  opts: { registerCalls?: boolean } = {},
): Promise<Pick<OperationVector, 'outcome' | 'records'>> {
  const agent = subject.agent;
  // The file's invoker wrote the seeds and is the runner's agent; a case may be invoked by another.
  const inbound = <T>(value: T) => swap(value, VECTOR_INVOKER, agent);
  const invoker = vector.invoker === VECTOR_INVOKER ? agent : vector.invoker;
  await seed(subject.dataset, inbound(vector.dataset));

  if (opts.registerCalls) {
    const byNamespace: Record<string, Record<string, OperationDefinition>> = {};
    for (const [name, definition] of Object.entries(vector.calls)) {
      const dot = name.indexOf('.');
      (byNamespace[name.slice(0, dot)] ??= {})[name.slice(dot + 1)] = definition;
    }
    for (const [namespace, operations] of Object.entries(byNamespace))
      registerOperations(namespace, operations, { entities: context.entities });
  }
  registerOperations(VECTOR_NAMESPACE, vector.manifest.operations, {
    entities: context.entities,
    version: vector.manifest.version,
  });
  const undo = interleave(subject.dataset, vector, inbound(vector.concurrent ?? []));
  const releaseWriteCheck = registerEntityWriteCheck(policyCheck(context.policy, agent));
  let outcome: OperationVector['outcome'];
  try {
    if (vector.revert) {
      const replay = await revertInverse(inbound(vector.revert), {
        dataset: subject.dataset,
        invoker,
        invocationId: vector.invocationId,
      });
      // Why a replay did not apply is said in each implementation's own words, so only that it did not is compared.
      outcome = swap(
        replay.applied ? { applied: true, inverse: replay.inverse, ids: replay.ids } : { applied: false },
        agent,
        VECTOR_INVOKER,
      );
      return {
        outcome,
        records: swap(await observe(subject.dataset, vector.observe, context.entities), agent, VECTOR_INVOKER),
      };
    }
    const result = await runOperation(`${VECTOR_NAMESPACE}.${vector.operation}`, inbound(vector.args), {
      dataset: subject.dataset,
      invoker,
      ...(vector.invokerDids ? { invokerDids: inbound(vector.invokerDids) } : {}),
      invocationId: vector.invocationId,
      invokedAt: vector.invokedAt,
      // The case's, never the host's: a dataset in a vector has the identity domain the file gives it.
      domain: vector.domain ?? null,
      ...(vector.version ? { version: vector.version } : {}),
      ...(vector.deniedChosen ? { admitChosen: (entity: string) => !vector.deniedChosen!.includes(entity) } : {}),
      ...(vector.inverse ? { inverse: true as const } : {}),
      ...(vector.completion ? { completion: inbound(vector.completion) } : {}),
    });
    if (vector.inverse) {
      const run = result as { result: unknown; inverse: Inverse; destroyed: boolean };
      outcome = swap(
        { result: run.result === undefined ? null : run.result, inverse: run.inverse, destroyed: run.destroyed },
        agent,
        VECTOR_INVOKER,
      );
    } else outcome = { result: result === undefined ? null : swap(result, agent, VECTOR_INVOKER) };
  } catch (error) {
    if (!isOperationError(error)) throw error;
    outcome = { error: { class: error.class, code: error.code } };
  } finally {
    releaseWriteCheck();
    undo();
    unregisterOperations(VECTOR_NAMESPACE);
  }
  const records = await observe(subject.dataset, vector.observe, context.entities);
  return { outcome, records: swap(records, agent, VECTOR_INVOKER) };
}

/** A case as its vector states it, before it is run. */
export function vectorInput(c: OperationCase): VectorInput {
  return {
    id: c.id,
    note: c.note,
    manifest: { version: '1', operations: c.operations },
    calls: coreCalls(c.operations),
    dataset: c.dataset,
    operation: c.operation,
    args: c.args,
    ...(c.completion ? { completion: c.completion } : {}),
    invoker: c.invoker ?? VECTOR_INVOKER,
    ...(c.invokerDids ? { invokerDids: c.invokerDids } : {}),
    invocationId: c.invocationId,
    invokedAt: c.invokedAt,
    ...(c.concurrent ? { concurrent: c.concurrent } : {}),
    ...(c.domain ? { domain: c.domain } : {}),
    ...(c.version ? { version: c.version } : {}),
    ...(c.deniedChosen ? { deniedChosen: c.deniedChosen } : {}),
    ...(c.inverse ? { inverse: c.inverse } : {}),
    ...(c.revert ? { revert: c.revert } : {}),
    observe: c.observe,
  };
}

/** A case as its vector records it: everything another implementation needs to run it. */
export function vectorOf(c: OperationCase, produced: Pick<OperationVector, 'outcome' | 'records'>): OperationVector {
  return { ...vectorInput(c), ...produced };
}

/**
 * One file of operation vectors: its cases, the schemas their entities are drawn from, and the policy
 * they run under.
 *
 * Two files, because the halves differ in what every case shares: the format's cases run over a few
 * neutral entities under a policy naming them, and WE's own operations over WE's manifest under one
 * naming WE's. An operations-only host loads the first and never the second.
 */
export interface OperationVectorSuite {
  /** `format` for the format's own rules; `we-core` for WE's core operations. */
  profile: 'format' | 'we-core';
  file: URL;
  cases: readonly OperationCase[];
  schemas: Record<string, EntitySchema | VectorEntity>;
  policy: VectorPolicy;
}

export const FORMAT_VECTOR_SUITE: OperationVectorSuite = {
  profile: 'format',
  file: new URL('../vectors/operations/operations.json', import.meta.url),
  cases: OPERATION_CASES,
  schemas: FORMAT_ENTITIES,
  policy: VECTOR_POLICY,
};

export const CORE_VECTOR_SUITE: OperationVectorSuite = {
  profile: 'we-core',
  file: new URL('../vectors/operations/we-core/operations.json', import.meta.url),
  cases: CORE_OPERATION_CASES,
  schemas: CORE_MANIFEST.entities,
  policy: CORE_VECTOR_POLICY,
};

export const OPERATION_VECTOR_SUITES = [FORMAT_VECTOR_SUITE, CORE_VECTOR_SUITE] as const;

/** A file's shared sections, as the cases written here need them. */
export function vectorContext(suite: OperationVectorSuite = FORMAT_VECTOR_SUITE): Omit<OperationVectorFile, 'cases'> {
  return {
    ...operationsHeader(
      suite.profile === 'format' ? './operations.schema.json' : '../operations.schema.json',
      suite.profile === 'format'
        ? 'The operations format’s rules as cases, over a few neutral entities and operations written for the suite. For each case, on a fresh dataset holding entities: seed dataset, register the manifest and calls, invoke operation under policy (as a workflow’s completion when the case has completion: its args read from this and receipt, its reads and writes held to the closed list), observe, and compare { outcome, records } with the case’s.'
        : 'WE’s core operations as cases, over WE’s entities, under the same rules as the format’s file: seed, register, invoke, observe, and compare { outcome, records } with the case’s.',
    ),
    entities: vectorEntities(suite.cases, suite.schemas),
    protectedEntities: VECTOR_PROTECTED_ENTITIES,
    policy: suite.policy,
  };
}

export const OPERATION_VECTORS_FILE = FORMAT_VECTOR_SUITE.file;

/** `value` with every key sorted, so two equal values stringify alike whatever order they were built in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => compareCodePoints(a, b)))
      : entry,
  );
}

/**
 * `value` with every list, at any depth, put in one fixed order: what a case compares when only the
 * order something reads back in is a known gap. Entries are kept, duplicates included, so a missing
 * or repeated member still shows.
 */
export function inAnyOrder<T>(value: T): T {
  if (Array.isArray(value))
    return value
      .map((entry: unknown) => inAnyOrder(entry))
      .sort((a, b) => compareCodePoints(canonical(a), canonical(b))) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, inAnyOrder(entry)])) as T;
  return value;
}

/** The recorded vectors of one file, as committed: the format's unless another is named. */
export function readOperationVectors(suite: OperationVectorSuite = FORMAT_VECTOR_SUITE): OperationVectorFile {
  return JSON.parse(readFileSync(suite.file, 'utf8')) as OperationVectorFile;
}

/** Entity names this file has declared on a backend, so a later subject declares them again on its own. */
const declaredForVectors = new Set<string>();

/**
 * Give the subject's dataset every entity the file names that the backend does not already have,
 * the way a module's entities are installed. A WE backend already has the access-control entities
 * and WE's own; the format's neutral ones it lacks, and gets here.
 */
export async function installVectorEntities(subject: ConformanceSubject, entities: Record<string, VectorEntity>) {
  const missing = Object.fromEntries(
    Object.entries(entities).filter(
      ([name]) => declaredForVectors.has(name) || !getEntityForDataset(name, subject.dataset),
    ),
  );
  if (!Object.keys(missing).length) return;
  for (const name of Object.keys(missing)) declaredForVectors.add(name);
  const payloads = subject.ports.schemas.declareInDataset(
    subject.dataset,
    { version: '1', entities: missing },
    { moduleId: VECTOR_NAMESPACE },
  );
  await subject.ports.schemas.installModules(subject.dataset, Object.values(payloads));
}

export function describeOperations(name: string, harness: ConformanceHarness, timeout: number): void {
  for (const suite of OPERATION_VECTOR_SUITES) describeSuite(name, suite, harness, timeout);

  describe(`backend conformance: ${name} — declared operations`, () => {
    it('lists as known only operation cases it has', () => {
      // A misspelt name would otherwise leave its case running plain, and its reason unread.
      const listed = [...Object.keys(harness.knownGaps ?? {}), ...Object.keys(harness.knownIntermittent ?? {})];
      const known = new Set<string>(OPERATION_CONFORMANCE_CASES);
      expect(listed.filter((id) => id.startsWith('operations.') && !known.has(id))).toEqual([]);
      expect(Object.keys(harness.knownOrderGaps ?? {}).filter((id) => !known.has(id))).toEqual([]);
    });
  });
}

function describeSuite(name: string, suite: OperationVectorSuite, harness: ConformanceHarness, timeout: number) {
  describe(`backend conformance: ${name} — declared operations (${suite.profile})`, () => {
    let subject: ConformanceSubject;
    const file = readOperationVectors(suite);

    beforeEach(async () => {
      subject = await harness.setup();
      await installVectorEntities(subject, file.entities);
      return () => harness.teardown?.(subject);
    }, timeout);

    const recorded = new Map(file.cases.map((vector) => [vector.id, vector]));
    const live = new Map(
      file.cases.filter((vector): vector is OperationVector => !isRetired(vector)).map((vector) => [vector.id, vector]),
    );

    it('has a recorded vector for every case, and no vector without one', () => {
      expect([...recorded.keys()].sort()).toEqual(suite.cases.map((c) => c.id).sort());
    });

    it('carries the entities, the protected entities and the policy the cases run under', () => {
      const { cases: _cases, ...shared } = file;
      expect(shared).toEqual(vectorContext(suite));
    });

    for (const c of suite.cases) {
      if (c.retired) continue;
      const id: OperationConformanceCase = `operations.${c.id}`;
      const body = async () => {
        const vector = live.get(c.id);
        expect(vector, `no vector recorded for ${c.id}`).toBeDefined();
        // The case as written must still be the case as recorded, or the vector is stale.
        expect(vectorOf(c, { outcome: vector!.outcome, records: vector!.records })).toEqual(vector);
        // Run as any implementation runs it: the runner hands the case to run(file, case), and compares by the file's rule.
        const run = (f: unknown, v: unknown) => runVector(subject, f as OperationVectorFile, v as OperationVector);
        expectCaseMatches(await runCase(file, vector!, { run }), file.compare);
      };
      const gap = harness.knownGaps?.[id];
      const intermittent = harness.knownIntermittent?.[id];
      const orderGap = harness.knownOrderGaps?.[id];
      if (orderGap) {
        // Everything but the order must still hold; the order alone runs inverted.
        it(
          `${c.note}, compared in any order`,
          async () => {
            const vector = live.get(c.id);
            expect(vector, `no vector recorded for ${c.id}`).toBeDefined();
            expect(vectorOf(c, { outcome: vector!.outcome, records: vector!.records })).toEqual(vector);
            const produced = await runVector(subject, file, vector!);
            expect(inAnyOrder(produced)).toEqual(inAnyOrder({ outcome: vector!.outcome, records: vector!.records }));
          },
          timeout,
        );
        // An order that comes out right in some runs cannot run inverted: it would flake the other way.
        if (intermittent) it.skip(`${c.note}, in order [order wrong in some runs: ${orderGap}]`, body, timeout);
        else it.fails(`${c.note}, in order [known gap: ${orderGap}]`, body, timeout);
      } else if (gap) it.fails(`${c.note} [known gap: ${gap}]`, body, timeout);
      // As in the main suite: retried, and each retry runs the hooks again on a fresh subject.
      else if (intermittent) it(`${c.note} [intermittent: ${intermittent}]`, { timeout, retry: 4 }, body);
      else it(c.note, body, timeout);
    }
  });
}
