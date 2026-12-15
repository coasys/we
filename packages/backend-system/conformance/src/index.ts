/**
 * The backend contract as behaviour: one suite, run against every implementation.
 *
 * `backendPorts.ts` says the boot suite "doubles as the conformance test", and for a while the only
 * backend it ever ran against was the in-memory one. That proves the reference is consistent with
 * itself and nothing more: the production adapter shipped the same binding surface with nothing
 * comparing the two, so a disagreement between them surfaced as a bug somebody found by clicking.
 *
 * So the cases live here, written against the contract alone, and each backend supplies a
 * {@link ConformanceHarness} — how to stand up a fresh dataset, and how long its writes take to come
 * back. The in-memory backend runs the suite in its ordinary tests. A backend that needs a running
 * process runs it from a separate config, against a real one.
 *
 * A case a backend is known to fail is listed in its harness's `knownGaps` with the reason, and runs
 * inverted: it passes while the gap is open and fails the day the gap closes, which is the reminder
 * to delete the entry. A gap is never a skip — a skipped case says nothing when the behaviour moves.
 *
 * A gap that is only about the order something reads back in goes in `knownOrderGaps` (declared
 * operations only): the case runs once with its lists compared as sets, which must pass, and once
 * whole, inverted. One that is wrong only some of the time is listed in `knownIntermittent` as
 * well: it still runs compared as sets, which must pass, and its run in order is skipped with the
 * reason, since inverted it would flake the other way.
 *
 * A case a backend fails only some of the time cannot run inverted — it would flake the other way —
 * so it goes in `knownIntermittent` instead, and is retried on a fresh subject. That still catches a
 * backend that gets it wrong every time; what it cannot do is say when the gap closes, so the reason
 * should name where the fix is being tracked.
 */
import {
  type BackendPorts,
  CONTAINMENT_PREDICATE,
  type DatasetHandle,
  type EntityManifest,
  isPolicyRefusal,
  itemFor,
  PolicyRefusal,
  type RendererDataBindings,
  roleHolders,
  unionByFanOut,
  type WorkflowDefinition,
  type WorkflowView,
} from '@we/backend-shared';
import {
  type EntityWrite,
  type FlowAction,
  getEntity,
  getEntityForDataset,
  getRegisteredEntityNames,
  registerEntityWriteCheck,
  registerFlowActionCheck,
} from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { type LivePage as Page, type LiveQuery, RECORD_TYPE_KEY, type Snapshot } from '@we/query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type CompletionCase, describeCompletionVectors } from './completionVectors';
import { type ConsensusCase, describeConsensusVectors } from './consensusVectors';
import { describeEmptyValues, EMPTY_VALUE_CASES, type EmptyValueCase } from './emptyValues';
import { describeJsonValues, JSON_VALUE_CASES, type JsonValueCase } from './jsonValues';
import {
  CORE_OPERATION_CASES,
  CORE_VECTOR_SUITE,
  describeOperations,
  FORMAT_VECTOR_SUITE,
  isRetired,
  OPERATION_CASES,
  OPERATION_CONFORMANCE_CASES,
  OPERATION_VECTOR_SUITES,
  type OperationCase,
  type OperationConformanceCase,
  type OperationVector,
  type OperationVectorFile,
  type OperationVectorSuite,
  readOperationVectors,
  runVector,
} from './operations';
import {
  describeQueryVectors,
  expectRows,
  QUERY_LEVELS,
  QUERY_VECTORS_FILE,
  type QueryLevel,
  type QueryVector,
  type QueryVectorAnswer,
  type QueryVectorEnv,
  type QueryVectorFile,
  queryVectorManifest,
  queryVectorTitle,
  readQueryVectors,
  runQueryVector,
  seedQueryDataset,
} from './queryVectors';
import { describeSameBatch, SAME_BATCH_CASES, type SameBatchCase } from './sameBatch';
import { describeStagedChecks, STAGED_CHECK_CASES, type StagedCheckCase } from './stagedChecks';
import { describeTemplateQueries, TEMPLATE_QUERY_CASES, type TemplateQueryCase } from './templateQueries';
import { describeWriteCases, WRITE_CASES, type WriteCase } from './writes';

export { expectCaseMatches } from './expectCase';
export { runCase } from '../runners/operations.mjs';
export {
  CORE_OPERATION_CASES,
  CORE_VECTOR_SUITE,
  EMPTY_VALUE_CASES,
  FORMAT_VECTOR_SUITE,
  type EmptyValueCase,
  JSON_VALUE_CASES,
  type JsonValueCase,
  OPERATION_CASES,
  OPERATION_CONFORMANCE_CASES,
  type OperationCase,
  type OperationConformanceCase,
  type OperationVector,
  type OperationVectorFile,
  OPERATION_VECTOR_SUITES,
  type OperationVectorSuite,
  expectRows,
  QUERY_LEVELS,
  QUERY_VECTORS_FILE,
  type QueryLevel,
  type QueryVector,
  type QueryVectorAnswer,
  type QueryVectorEnv,
  type QueryVectorFile,
  queryVectorManifest,
  queryVectorTitle,
  isRetired,
  readOperationVectors,
  readQueryVectors,
  runQueryVector,
  runVector,
  SAME_BATCH_CASES,
  seedQueryDataset,
  type SameBatchCase,
  STAGED_CHECK_CASES,
  type StagedCheckCase,
  TEMPLATE_QUERY_CASES,
  type TemplateQueryCase,
  WRITE_CASES,
  type WriteCase,
};

/** One fresh backend, ready for a case to write into. */
export interface ConformanceSubject {
  ports: BackendPorts;
  /**
   * A dataset with no records in it, holding every record type the host has: a space's, and the
   * per-agent ones only an agent's own dataset holds, which the operations cases also write.
   */
  dataset: DatasetHandle;
  /** The id the ports' context answers `selfId()` with. */
  agent: string;
  /**
   * Run `work` as another agent: the ports' context answers `selfId()` with `agent` until it settles.
   * Absent where a backend speaks for one agent only; the cases needing several voters are then skipped.
   */
  as?: <T>(agent: string, work: () => Promise<T>) => Promise<T>;
}

export interface ConformanceHarness {
  /** A fresh subject for each case, so no case can see another's records. */
  setup(): Promise<ConformanceSubject>;
  teardown?(subject: ConformanceSubject): Promise<void>;
  /**
   * How long this backend takes, in milliseconds. `settle` is how long a case waits for a write to
   * come back through a live query before calling it lost; `quiet` is how long it watches for a push
   * that should not happen. Both are near zero for a backend that notifies synchronously, and real
   * time for one that notifies over a socket.
   */
  timing?: { settle?: number; quiet?: number };
  /** Cases this backend is known to fail, each with what is wrong. See the module comment. */
  knownGaps?: Partial<Record<ConformanceCase, string>>;
  /** Cases this backend fails some of the time, each with what is wrong. See the module comment. */
  knownIntermittent?: Partial<Record<ConformanceCase, string>>;
  /**
   * Operation cases whose only known gap is the ORDER something reads back in, each with what is
   * wrong. Such a case runs twice: once with every list compared as a set of entries, which must
   * pass, and once whole, inverted. Listing it in `knownGaps` instead would invert the whole case,
   * and any other way the backend got it wrong would be hidden behind the order. Listed in
   * `knownIntermittent` too, the order is wrong only in some runs, and the run in order is skipped.
   */
  knownOrderGaps?: Partial<Record<OperationConformanceCase, string>>;
  /**
   * The levels of the query semantics this backend implements (`core`, `traversal`, `aggregates`,
   * `live`, `provenance`). A query vector of a level not listed is skipped and says why, rather than
   * run and failed: a backend that does not walk relations has no walk to get wrong. Omitted, every
   * level — so a backend claims less by saying so, never by leaving it out.
   */
  queryLevels?: readonly QueryLevel[];
}

/**
 * A community's model as a space stores one: predicates and flag resolved, a parent it extends, and
 * every kind of thing a manifest says beyond structure — a default, closed options, a control, a
 * card's display, which fields its form asks for, a relation to core vocabulary and an ordered
 * containment of its own. A store that keeps any of it in a form of its own has to read all of it back.
 */
/**
 * A space's own model as a person's description of it lowers to one: plain fields, closed options,
 * a date, extending WeNode. `{id}` is replaced per case, so a run never meets a class an earlier one
 * registered under the same name.
 */
const spaceModelManifest = (id: string) => {
  const p = (field: string) => `we://shape/conformance-${id}/${field}`;
  return {
    version: '1',
    entities: {
      [`Book${id}`]: {
        extends: 'WeNode',
        properties: {
          title: { type: 'string', predicate: p('title'), required: true },
          writer: { type: 'string', predicate: p('writer') },
          status: { type: 'string', predicate: p('status'), options: ['Read', 'Next', 'Suggested'] },
          meetingDate: { type: 'datetime', predicate: p('meeting_date') },
        },
        relations: {},
        flag: { predicate: 'we://flag', value: p('book') },
      },
    },
  } as unknown as EntityManifest;
};

const SIGHTING_MANIFEST = {
  version: '1',
  entities: {
    Sighting: {
      extends: 'WeNode',
      flag: { predicate: 'we://flag', value: 'we://module/shape/conformance-sighting/sighting' },
      description: 'A bird somebody saw',
      interpretationHint: 'Somebody saying they saw a bird',
      extractable: true,
      authoring: { fields: ['species', 'count', 'notes'] },
      display: { title: 'species', summary: 'notes', media: 'photo', fields: ['count', 'seenAt'] },
      properties: {
        species: {
          type: 'string',
          predicate: 'we://module/shape/conformance-sighting/species',
          required: true,
          identity: true,
          interpretationHint: 'Which bird',
          default: '',
        },
        count: { type: 'number', predicate: 'we://module/shape/conformance-sighting/count', default: 1 },
        notes: {
          type: 'string',
          predicate: 'we://module/shape/conformance-sighting/notes',
          control: 'textarea',
          default: '',
        },
        seenAt: { type: 'datetime', predicate: 'we://module/shape/conformance-sighting/seen_at', control: 'datetime' },
        certainty: {
          type: 'string',
          predicate: 'we://module/shape/conformance-sighting/certainty',
          options: ['sure', 'probably', 'not sure'],
          default: 'sure',
        },
        photo: {
          type: 'string',
          predicate: 'we://module/shape/conformance-sighting/photo',
          format: 'file',
          readAs: 'dataUri',
          default: null,
        },
      },
      relations: {
        place: {
          target: 'LocationBlock',
          cardinality: 'one',
          predicate: 'we://module/shape/conformance-sighting/place',
        },
        parts: { target: '', cardinality: 'many', containment: true, ordered: true },
      },
    },
  },
} as const;

export const CONFORMANCE_CASES = [
  'bindings.surface',
  'bindings.identities',
  'records.round-trip',
  'records.empty-clears',
  'records.not-excludes-absent',
  'records.clear-stays-cleared',
  'records.required-not-cleared',
  'schema.module-entity',
  'schema.hints-round-trip',
  'schema.shapes-round-trip',
  'schema.space-model-records',
  'schema.containment-predicate',
  'relations.create-under-parent',
  'relations.read-under-parent',
  'relations.delete-takes-links-to-it',
  'relations.ordered-read',
  'relations.create-links-one',
  'relations.to-one-is-an-id',
  'relations.to-one-takes-a-record',
  'relations.to-one-refuses-a-list',
  'relations.edit-points-one',
  'relations.update-as-save',
  'relations.create-links-many',
  'relations.replace-whole',
  'relations.member-type',
  'relations.member-counts',
  'writes.checked-first',
  'writes.append-only',
  'queries.several-entities',
  'live.first-and-initial',
  'live.pushes-writes',
  'live.dispose-stops',
  'live.included-child-edit',
  'live.identical-queries-independent',
  'ephemeral.no-echo',
  'references.referrers',
  'workflows.definition-round-trip',
  'workflows.move-and-watch',
  'workflows.enter-where-it-stands',
  'workflows.waiting-and-withdraw',
  'workflows.evidence',
  'workflows.remove-refused-with-records',
  'workflows.asks-judged',
  'workflows.unwired',
  'workflows.revoked-holder',
  'workflows.vote-against',
] as const;

/**
 * Every case a harness can name in `knownGaps` — the per-case ones above, empty values, json
 * values, grouped and named writes, relation writes in the batch that created the record, write
 * checks that see the transaction's own writes, the template queries, the operations vectors and the
 * query vectors. A vector case is named by its id, which the type cannot list; the operations suite
 * refuses an `operations.*` name that is not one of its cases.
 */
export type ConformanceCase =
  | (typeof CONFORMANCE_CASES)[number]
  | EmptyValueCase
  | JsonValueCase
  | WriteCase
  | SameBatchCase
  | StagedCheckCase
  | TemplateQueryCase
  | OperationConformanceCase
  | QueryVectorCase
  | ConsensusCase
  | CompletionCase;

/** A case of the query vectors, by its id in `vectors/query/query.json`. */
export type QueryVectorCase = `query.${string}`;

interface Row {
  id: string;
  [field: string]: unknown;
}

interface Instance extends Row {
  addChildren(child: unknown): Promise<void>;
  addSignals(signal: unknown): Promise<void>;
  delete(): Promise<void>;
}

type RowsQuery = LiveQuery<Page<Row>>;

/** The write half: a registered entity class, as the shell's record actions resolve one. */
interface Model {
  findAll(dataset: DatasetHandle, query?: Record<string, unknown>): Promise<Row[]>;
  create(
    dataset: DatasetHandle,
    data?: Record<string, unknown>,
    options?: { parent?: { id: string; relation: string; entity?: string } },
  ): Promise<Instance>;
  update(dataset: DatasetHandle, id: string, data: Record<string, unknown>): Promise<unknown>;
  setRelation(dataset: DatasetHandle, id: string, relation: string, ids: readonly string[]): Promise<void>;
  addRelation(dataset: DatasetHandle, id: string, relation: string, targetId: string): Promise<void>;
  delete(dataset: DatasetHandle, id: string): Promise<void>;
}

/** The read half: what `$getEntity` hands a template. */
interface Reader {
  findAll(dataset: DatasetHandle, query?: Record<string, unknown>): Promise<Row[]>;
  query(dataset: DatasetHandle, query?: Record<string, unknown>): RowsQuery;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A definition with its moves in one order, since the contract gives them none. */
function movesAsSet(definition: WorkflowDefinition | null): WorkflowDefinition | null {
  if (!definition) return definition;
  const key = (t: WorkflowDefinition['transitions'][number]) => `${t.from}\u0000${t.to}\u0000${t.name ?? ''}`;
  return { ...definition, transitions: [...definition.transitions].sort((a, b) => key(a).localeCompare(key(b))) };
}

/**
 * Retry an assertion until it holds or `timeout` runs out, then throw its last failure. An assertion
 * that reads asynchronously is awaited, so its failure is retried like any other rather than escaping
 * as an unhandled rejection while the case passes.
 */
async function eventually(assertion: () => void | Promise<void>, timeout: number): Promise<void> {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      await assertion();
      return;
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await sleep(25);
    }
  }
}

export function describeBackendConformance(name: string, harness: ConformanceHarness): void {
  const settle = harness.timing?.settle ?? 1_000;
  const quiet = harness.timing?.quiet ?? 50;
  // A case waits up to `settle` for each of its pushes, and the slowest makes three in a row.
  const timeout = Math.max(5_000, settle * 4 + quiet);

  describe(`backend conformance: ${name}`, () => {
    let subject: ConformanceSubject;
    let bindings: RendererDataBindings;
    const fetched: string[] = [];
    const live: RowsQuery[] = [];

    beforeEach(async () => {
      subject = await harness.setup();
      fetched.length = 0;
      bindings = subject.ports.dataBindings({
        currentDataset: () => subject.dataset,
        currentDatasetEntities: () => [],
        profiles: () => [{ did: subject.agent, handle: 'me' } as { did?: string }],
        fetchProfile: (id) => void fetched.push(id),
        ephemeral: subject.ports.ephemeral,
      });
    }, timeout);

    afterEach(async () => {
      // A subscription a failed case left open would go on answering into the next one.
      for (const query of live.splice(0)) query.dispose();
      await harness.teardown?.(subject);
    }, timeout);

    // Each half the way the app takes it. A template reads through `$getEntity`, which a backend may
    // narrow to a read-only handle; the shell's record actions write through the registered class.
    const reader = (entityName: string) => bindings.$getEntity!(entityName) as unknown as Reader;
    const model = (entityName: string) => getEntity(entityName) as unknown as Model;

    /** Open a live query and follow it: `pushes` holds the rows of each snapshot, the first one first. */
    const follow = async (handle: RowsQuery) => {
      const pushes: Row[][] = [];
      const snapshots: Snapshot<Page<Row>>[] = [];
      live.push(handle);
      await handle.first;
      // Called at once with the current snapshot, so the opening one is never missed.
      handle.subscribe((snapshot) => {
        snapshots.push(snapshot);
        if (snapshot.data) pushes.push(snapshot.data.results);
      });
      const dispose = () => {
        const at = live.indexOf(handle);
        if (at >= 0) live.splice(at, 1);
        handle.dispose();
      };
      return { handle, pushes, snapshots, dispose };
    };

    const watch = (entityName: string, query: Record<string, unknown>) =>
      follow(reader(entityName).query(subject.dataset, query));

    const test = (id: ConformanceCase, title: string, body: () => void | Promise<void>) => {
      const gap = harness.knownGaps?.[id];
      const intermittent = harness.knownIntermittent?.[id];
      if (gap) it.fails(`${title} [known gap: ${gap}]`, body, timeout);
      // Each retry runs the hooks again, so every attempt gets a fresh subject.
      else if (intermittent) it(`${title} [intermittent: ${intermittent}]`, { timeout, retry: 4 }, body);
      else it(title, body, timeout);
    };

    describe('the binding surface', () => {
      test('bindings.surface', 'exposes every data-plane binding a template can depend on', () => {
        // The renderer's data contract: a key missing here means "runs on this backend" quietly
        // means "boots on this backend". Not `model`: nothing reads it — record actions resolve the
        // registered class themselves — so a backend is free to leave it out.
        for (const key of [
          '$currentDataset',
          '$getEntity',
          '$getEntityForDataset',
          '$queryAdapter',
          '$identities',
          '$ephemeral',
        ] as const) {
          expect(bindings[key], `missing binding: ${key}`).toBeDefined();
        }
      });

      test('bindings.identities', '$identities reads the host profile cache and forwards fetches', () => {
        expect(bindings.$identities!.get(subject.agent)).toMatchObject({ handle: 'me' });
        expect(bindings.$identities!.get('did:test:unknown')).toBeUndefined();
        bindings.$identities!.fetch('did:test:other');
        expect(fetched).toEqual(['did:test:other']);
      });
    });

    describe('records', () => {
      test('records.round-trip', 'create → query → update → delete round-trips', async () => {
        const created = await model('Space').create(subject.dataset, { name: 'Test space', description: 'd' });
        expect(created.id).toBeTruthy();

        const Space = reader('Space');
        expect(await Space.findAll(subject.dataset, { where: { name: 'Test space' } })).toHaveLength(1);

        await model('Space').update(subject.dataset, created.id, { name: 'Renamed' });
        expect(await Space.findAll(subject.dataset, { where: { name: 'Renamed' } })).toHaveLength(1);
        expect(await Space.findAll(subject.dataset, { where: { name: 'Test space' } })).toHaveLength(0);

        await created.delete();
        expect(await Space.findAll(subject.dataset, {})).toHaveLength(0);
      });

      test('records.empty-clears', "'' clears a property, through update and through save", async () => {
        // Four call sites in the app clear a field by writing ''. The backends once disagreed about
        // it, in the direction that makes tests lie: one wrote the empty string, the other skipped
        // the write, so every clear passed in tests and did nothing in production. An optional
        // field, as those are: a required one cannot be cleared and still be the record it was.
        const Task = model('TaskBlock');
        const first = await Task.create(subject.dataset, { title: 'First', description: 'Something' });
        await Task.update(subject.dataset, first.id, { description: '' });

        const second = await Task.create(subject.dataset, { title: 'Second', description: 'Something' });
        const [instance] = await reader('TaskBlock').findAll(subject.dataset, { where: { id: second.id } });
        (instance as unknown as { description: string }).description = '';
        await (instance as unknown as { save(): Promise<void> }).save();

        // Empty, however a backend spells it, and no longer findable by what it said.
        const rows = await reader('TaskBlock').findAll(subject.dataset, {});
        expect(rows.map((r) => r.title).sort()).toEqual(['First', 'Second']);
        for (const row of rows) expect(row.description ?? '', `${row.title as string}'s description`).toBe('');
        expect(
          await reader('TaskBlock').findAll(subject.dataset, { where: { description: 'Something' } }),
        ).toHaveLength(0);
      });
      test(
        'records.not-excludes-absent',
        "an inequality skips a value never written, given as '' or null at creation, or since cleared",
        async () => {
          // `{ field: { not: x } }` over a record with no value for the field excludes it, as SQL's
          // `!=` excludes NULL. `''` and `null` mean no value, and it is the same on every backend:
          // one never written, one given as `''` or `null` at creation (which is not written), and
          // one cleared later (which removes the property) are all absent, and no query matches
          // them. Over a field with no declared default, as `Space.url` is — a declared default is
          // written for a record that has none, so it is a value.
          const Space = model('Space');
          await Space.create(subject.dataset, { name: 'Addressed', description: 'd', url: 'somewhere' });
          await Space.create(subject.dataset, { name: 'Never', description: 'd' });
          await Space.create(subject.dataset, { name: 'Empty', description: 'd', url: '' });
          await Space.create(subject.dataset, { name: 'Null', description: 'd', url: null });
          const cleared = await Space.create(subject.dataset, { name: 'Cleared', description: 'd', url: 'ann' });
          await Space.update(subject.dataset, cleared.id, { url: '' });

          const names = async (entity: string, where: Record<string, unknown>) =>
            (await reader(entity).findAll(subject.dataset, { where })).map((r) => r.name ?? r.title).sort();
          expect(await names('Space', { url: { not: 'elsewhere' } })).toEqual(['Addressed']);
          expect(await names('Space', { url: { not: ['elsewhere', 'nowhere'] } })).toEqual(['Addressed']);
          expect(await names('Space', { url: '' })).toEqual([]);
        },
      );

      test(
        'records.clear-stays-cleared',
        'a cleared property is not written back by a save of another field',
        async () => {
          // A cleared property reads back as its declared default. A save that took that default for a
          // change would write it back, and the property would be present again: a save writes what
          // the caller changed since the record was read, and nothing else.
          const Task = model('TaskBlock');
          const task = await Task.create(subject.dataset, { title: 'Clear me', priority: 'high' });
          await Task.update(subject.dataset, task.id, { priority: '' });

          const [instance] = await reader('TaskBlock').findAll(subject.dataset, { where: { id: task.id } });
          (instance as unknown as { title: string }).title = 'Renamed';
          await (instance as unknown as { save(): Promise<void> }).save();

          expect(await reader('TaskBlock').findAll(subject.dataset, { where: { title: 'Renamed' } })).toHaveLength(1);
          expect(await reader('TaskBlock').findAll(subject.dataset, { where: { priority: 'medium' } })).toHaveLength(0);

          // Changed back on the same instance after that save, it is a change again.
          (instance as unknown as { title: string }).title = 'Clear me';
          await (instance as unknown as { save(): Promise<void> }).save();
          expect(await reader('TaskBlock').findAll(subject.dataset, { where: { title: 'Clear me' } })).toHaveLength(1);
        },
      );

      test(
        'records.required-not-cleared',
        'a required property cannot be cleared, through update or save',
        async () => {
          // The same rule as the one that makes '' and null clear an optional property: a required one
          // is refused, with nothing written, since the record would no longer be what it was declared.
          const Task = model('TaskBlock');
          const task = await Task.create(subject.dataset, { title: 'Keep me' });
          // In-memory: 'Property "title" is required and cannot be cleared'. AD4M: "title (missingRequired)".
          const refused = /title\W+.*required/i;

          await expect(Task.update(subject.dataset, task.id, { title: '' })).rejects.toThrow(refused);
          await expect(Task.update(subject.dataset, task.id, { title: null })).rejects.toThrow(refused);

          const [instance] = await reader('TaskBlock').findAll(subject.dataset, { where: { id: task.id } });
          for (const empty of ['', null]) {
            (instance as unknown as { title: string | null }).title = empty;
            await expect((instance as unknown as { save(): Promise<void> }).save()).rejects.toThrow(refused);
          }

          expect(await reader('TaskBlock').findAll(subject.dataset, { where: { title: 'Keep me' } })).toHaveLength(1);
        },
      );
    });

    describe('schema', () => {
      // A module's entities are declared as data and compiled by whichever backend is running, the
      // way the shell does it: `declare`, then `installModules` with what came back.
      const NOTE = 'ConformanceNote';
      const manifest = {
        version: '1',
        entities: {
          [NOTE]: {
            interpretationHint: 'A note somebody wrote',
            properties: { body: { type: 'string' } },
            relations: {},
          },
        },
      } as unknown as Parameters<BackendPorts['schemas']['declare']>[0];

      const install = async () => {
        const compiled = subject.ports.schemas.declare(manifest, { moduleId: 'conformance' });
        await subject.ports.schemas.installModules(subject.dataset, Object.values(compiled));
      };

      test('schema.module-entity', 'a module-declared entity can be written and queried once installed', async () => {
        await install();
        await model(NOTE).create(subject.dataset, { body: 'remember the milk' });
        await model(NOTE).create(subject.dataset, { body: 'and the bread' });
        const rows = await reader(NOTE).findAll(subject.dataset, { where: { body: 'remember the milk' } });
        expect(rows.map((r) => r.body)).toEqual(['remember the milk']);
      });

      test('schema.hints-round-trip', 'interpretation hints read as declared, customise, and reset', async () => {
        await install();
        const hints = () => subject.ports.schemas.interpretationHints(subject.dataset, NOTE);
        expect(await hints()).toMatchObject({ classHint: 'A note somebody wrote', customized: false });

        await subject.ports.schemas.setInterpretationHints(subject.dataset, NOTE, { classHint: 'A reminder' });
        expect(await hints()).toMatchObject({ classHint: 'A reminder', customized: true });

        await subject.ports.schemas.resetInterpretationHints(subject.dataset, NOTE);
        expect(await hints()).toMatchObject({ classHint: 'A note somebody wrote', customized: false });
      });

      test(
        'schema.shapes-round-trip',
        'keeps a space’s own model and reads it back as the manifest it was saved as',
        async () => {
          const store = subject.ports.schemas.shapes;
          if (!store) return;
          const shape = {
            name: 'Sighting',
            description: 'A bird somebody saw',
            icon: 'bird',
            shapeId: 'we://shapes/conformance-sighting',
            version: 1,
            forkedFrom: '',
            manifest: SIGHTING_MANIFEST as unknown as EntityManifest,
          };
          const id = await store.save(subject.dataset, shape);
          const read = async () => (await store.list(subject.dataset)).find((s) => s.shapeId === shape.shapeId);
          await eventually(async () => {
            expect(await read()).toMatchObject({
              id,
              name: 'Sighting',
              description: 'A bird somebody saw',
              icon: 'bird',
              version: 1,
              editable: true,
            });
            expect((await read())?.manifest).toEqual(SIGHTING_MANIFEST);
          }, settle);

          await store.save(subject.dataset, { ...shape, version: 2, description: 'A bird' }, id);
          await eventually(async () => {
            expect(await read()).toMatchObject({ id, version: 2, description: 'A bird' });
          }, settle);

          await store.remove(subject.dataset, id);
          await eventually(async () => expect(await read()).toBeUndefined(), settle);
        },
      );

      /*
        A space's own model is the space's: registered for it alone, so another space can define a
        model of the same name differently. Everything that writes a record of one finds its class
        through the dataset — the template's record actions, a module, the assistant, undo — and a
        backend that registered it globally as well would let a write that skips the dataset pass
        here and fail on every backend that does not. A record's fields arrive as a form sends them,
        the ones left blank as empty strings.
      */
      test(
        'schema.space-model-records',
        'keeps a space’s own model to that space, and writes and moves its records there',
        async () => {
          const id = Math.random().toString(36).slice(2, 8);
          const name = `Book${id}`;
          const classes = subject.ports.schemas.declareInDataset(subject.dataset, spaceModelManifest(id), {
            moduleId: `shape/conformance-${id}`,
          });
          await subject.ports.schemas.installModules(subject.dataset, Object.values(classes));

          expect(getRegisteredEntityNames()).not.toContain(name);
          expect(getEntityForDataset(name, subject.dataset)).toBeDefined();

          const Book = getEntity(name, subject.dataset) as unknown as Model;
          const read = bindings.$getEntityForDataset!(name, subject.dataset) as unknown as Reader;
          const suggested = await follow(read.query(subject.dataset, { where: { status: 'Suggested' } }));
          const next = await follow(read.query(subject.dataset, { where: { status: 'Next' } }));

          const book = await Book.create(subject.dataset, {
            title: 'Dune',
            writer: '',
            status: 'Suggested',
            meetingDate: '',
          });
          await eventually(() => {
            expect(suggested.pushes.at(-1)?.map((r) => r.id)).toEqual([book.id]);
            expect(suggested.pushes.at(-1)?.[0]).toMatchObject({ title: 'Dune', status: 'Suggested' });
          }, settle);

          await Book.update(subject.dataset, book.id, { status: 'Next' });
          await eventually(() => {
            expect(suggested.pushes.at(-1)).toEqual([]);
            expect(next.pushes.at(-1)?.map((r) => r.id)).toEqual([book.id]);
          }, settle);
        },
      );
    });

    describe('containment', () => {
      /*
        Containment is the one relation every backend names the same way, so a space has one graph
        shape whatever holds it, and anything walking up from a record finds its context. A backend
        may store it under its own containment predicate, but it reports and accepts the shared
        name; one that minted a name of its own would still pass every relation case above — reads by
        name do not care what the link is called — and would quietly hand a space a different shape.
      */
      test(
        'schema.containment-predicate',
        'stores containment under the one containment predicate, for the core schema and a module alike',
        () => {
          const declared = {
            version: '1',
            entities: {
              ConformanceFolder: {
                properties: {},
                relations: { items: { target: '', cardinality: 'many', containment: true } },
              },
            },
          } as unknown as Parameters<BackendPorts['schemas']['entries']>[0];
          const moduleEntries = subject.ports.schemas.entries(declared, { moduleId: 'conformance' });
          const items = moduleEntries
            .find((e) => e.name === 'ConformanceFolder')
            ?.properties.find((p) => p.name === 'items');
          expect(items?.predicate).toBe(CONTAINMENT_PREDICATE);

          const coreEntries = subject.ports.schemas.entries(CORE_MANIFEST, { moduleId: 'conformance' });
          const children = coreEntries
            .find((e) => e.name === 'CollectionBlock')
            ?.properties.find((p) => p.name === 'children');
          expect(children?.predicate).toBe(CONTAINMENT_PREDICATE);
        },
      );

      test(
        'relations.create-under-parent',
        'creates a record inside its container, named by id and the relation it joins',
        async () => {
          // How a transcript line, a space's canvas and a post in a space are all made: inside their
          // container in one write, so there is no moment in which they are loose in the space.
          const Collection = model('CollectionBlock');
          const container = await Collection.create(subject.dataset, { kind: 'space' });
          const made = await Collection.create(
            subject.dataset,
            { kind: 'canvas' },
            { parent: { id: container.id, relation: 'children' } },
          );

          const [row] = await reader('CollectionBlock').findAll(subject.dataset, {
            where: { id: container.id },
            include: { children: true },
          });
          expect(((row?.children ?? []) as Row[]).map((child) => child.id)).toEqual([made.id]);
        },
      );

      test(
        'relations.read-under-parent',
        'reads only what one container holds, newest first and bounded, given its id and the relation',
        async () => {
          /*
            How one call's lines are paged: by the call's id and its `children` relation, ordered
            and capped, so a page costs the same however long the space's history is. A backend that
            ignored the parent answered with every line in the space — right-looking, and wrong.
          */
          const Collection = model('CollectionBlock');
          const call = await Collection.create(subject.dataset, { kind: 'call' });
          const other = await Collection.create(subject.dataset, { kind: 'call' });
          const parent = (id: string) => ({ parent: { id, relation: 'children' } });
          const first = await Collection.create(subject.dataset, { kind: 'line-1' }, parent(call.id));
          await sleep(5);
          const second = await Collection.create(subject.dataset, { kind: 'line-2' }, parent(call.id));
          await Collection.create(subject.dataset, { kind: 'elsewhere' }, parent(other.id));

          const page = await Collection.findAll(subject.dataset, {
            ...parent(call.id),
            order: { createdAt: 'DESC' },
            limit: 1,
          });
          expect(page.map((row) => row.id)).toEqual([second.id]);
          const all = await Collection.findAll(subject.dataset, parent(call.id));
          expect(all.map((row) => row.id).sort()).toEqual([first.id, second.id].sort());
        },
      );

      test(
        'relations.delete-takes-links-to-it',
        'a deleted record leaves no link to it behind, in its container or in a thread',
        async () => {
          /*
            A post's replies live in its channel and in its thread. Deleting one has to take the
            links to it as well as the record, or the channel goes on naming a child that is gone
            and a thread goes on counting a reply nobody can read.
          */
          const Collection = model('CollectionBlock');
          const channel = await Collection.create(subject.dataset, { kind: 'channel', mode: 'feed' });
          const post = await Collection.create(subject.dataset, { kind: 'post' });
          const reply = await Collection.create(
            subject.dataset,
            { kind: 'reply' },
            { parent: { id: channel.id, relation: 'children' } },
          );
          await Collection.addRelation(subject.dataset, post.id, 'thread', reply.id);
          const kept = await Collection.create(
            subject.dataset,
            { kind: 'reply' },
            { parent: { id: channel.id, relation: 'children' } },
          );

          await reply.delete();

          const [holder] = await Collection.findAll(subject.dataset, { where: { id: channel.id } });
          expect(holder?.children).toEqual([kept.id]);
          const [subjectRow] = await Collection.findAll(subject.dataset, { where: { id: post.id } });
          expect(subjectRow?.thread ?? []).toEqual([]);
        },
      );
    });

    describe('references', () => {
      test(
        'references.referrers',
        'answers who holds a value through one relation, newest first, across kinds of record',
        async () => {
          /*
            How "messages that mention me" is asked: from the agent's end, through the mention relation,
            whatever kind of message holds it — a post or one line of a transcript. A query cannot ask it,
            because the relation's target is a DID rather than a record.
          */
          const references = subject.ports.references;
          expect(references, 'the backend answers references').toBeDefined();
          const did = 'did:key:mentioned';
          const post = await model('CollectionBlock').create(subject.dataset, { kind: 'post' });
          await model('CollectionBlock').addRelation(subject.dataset, post.id, 'mentions', did);
          await sleep(5);
          const line = await model('TextBlock').create(subject.dataset, { text: '@Ann can you?' });
          await model('TextBlock').addRelation(subject.dataset, line.id, 'mentions', did);
          await model('TextBlock').addRelation(subject.dataset, line.id, 'mentions', 'did:key:somebody-else');

          const found = await references!.referrers(subject.dataset, { relation: 'mentions' }, did);
          expect(found.map((row) => row.id)).toEqual([line.id, post.id]);
          expect(
            (await references!.referrers(subject.dataset, { relation: 'mentions' }, did, { limit: 1 })).map(
              (r) => r.id,
            ),
          ).toEqual([line.id]);
        },
      );
    });

    describe('relations', () => {
      // `ordered` and `polymorphic` are declared once, in the manifest, and implemented once per
      // backend. Every way two implementations can disagree about them is quiet: a collection that
      // reads back in another order, or members that arrive without saying what they are, look like
      // data problems rather than backend ones.

      test('relations.ordered-read', 'reads an ordered collection in the order it was arranged', async () => {
        // Composed in the reverse of the order the blocks were made: creation order is an accident of
        // typing, and the arrangement is the data.
        const Collection = model('CollectionBlock');
        const post = await Collection.create(subject.dataset, { kind: 'post' });
        const blocks: Instance[] = [];
        for (let i = 0; i < 3; i++) blocks.push(await Collection.create(subject.dataset, { kind: 'text' }));
        const arranged = [...blocks].reverse();
        for (const block of arranged) await post.addChildren(block);

        const [row] = await reader('CollectionBlock').findAll(subject.dataset, {
          where: { id: post.id },
          include: { children: true },
        });
        expect((row.children as Row[]).map((c) => c.id)).toEqual(arranged.map((b) => b.id));
      });

      test(
        'relations.replace-whole',
        'replaces an ordered relation whole, keeping the order it was handed',
        async () => {
          // The write a drag makes. Fixtures only ever append, so a backend with `add` and no `set`
          // looks complete until a board is rearranged.
          const Collection = model('CollectionBlock');
          const column = await Collection.create(subject.dataset, { kind: 'column' });
          const [a, b, c] = [
            await Collection.create(subject.dataset, { kind: 'text' }),
            await Collection.create(subject.dataset, { kind: 'text' }),
            await Collection.create(subject.dataset, { kind: 'text' }),
          ];

          await Collection.setRelation(subject.dataset, column.id, 'children', [a.id, b.id, c.id]);
          // Rearranged, and one card taken out: the list is the membership as well as the order.
          await Collection.setRelation(subject.dataset, column.id, 'children', [c.id, a.id]);

          const [row] = await reader('CollectionBlock').findAll(subject.dataset, {
            where: { id: column.id },
            include: { children: true },
          });
          expect((row.children as Row[]).map((r) => r.id)).toEqual([c.id, a.id]);
        },
      );

      /*
        Every write asks the host's check first, and a refused one writes nothing.

        What a space's rules are enforced through: the host registers one check, and each backend asks
        it from its own write path. A write path that skipped it would be a way round every rule, so
        each kind of write is refused here and the record read back unchanged.
      */
      test(
        'writes.checked-first',
        'asks the write check before each kind of write, and writes nothing it refuses',
        async () => {
          const Collection = model('CollectionBlock');
          const asked: EntityWrite[] = [];
          let refuse: (write: EntityWrite) => boolean = () => false;
          const releaseWriteCheck = registerEntityWriteCheck((write) => {
            if (write.entity !== 'CollectionBlock') return;
            asked.push(write);
            if (refuse(write)) throw new Error(`refused ${write.kind}`);
          });
          try {
            const post = await Collection.create(subject.dataset, { kind: 'post' });
            const child = await Collection.create(subject.dataset, { kind: 'text' });
            expect(asked.map((w) => w.kind)).toEqual(['create', 'create']);
            expect(asked[0].data).toMatchObject({ kind: 'post' });

            refuse = (w) => w.kind === 'create';
            await expect(Collection.create(subject.dataset, { kind: 'refused' })).rejects.toThrow('refused create');
            refuse = (w) => w.kind === 'edit';
            await expect(Collection.update(subject.dataset, post.id, { kind: 'edited' })).rejects.toThrow(
              'refused edit',
            );
            refuse = (w) => w.kind === 'add';
            await expect(post.addChildren(child.id)).rejects.toThrow('refused add');
            refuse = (w) => w.kind === 'delete';
            await expect(Collection.delete(subject.dataset, post.id)).rejects.toThrow('refused delete');

            const edit = asked.find((w) => w.kind === 'edit')!;
            expect(edit).toMatchObject({ id: post.id, data: { kind: 'edited' } });
            expect(await edit.record?.()).toMatchObject({ kind: 'post' });

            const rows = await reader('CollectionBlock').findAll(subject.dataset, { include: { children: true } });
            expect(rows.map((r) => r.kind).sort()).toEqual(['post', 'text']);
            expect(rows.find((r) => r.id === post.id)?.children).toEqual([]);
          } finally {
            releaseWriteCheck();
          }
        },
      );

      /*
        A record of an append-only type is kept as it was written.

        A role's grant and its revocation are both append-only: a write that could change or remove
        either would rewrite who held the role when, which is what earlier versions of a space's rules
        are judged by. Each backend asks `checkEntityWrite` from its own write path, so the refusal
        holds on every one; the records are read back unchanged.
      */
      test(
        'writes.append-only',
        'refuses an edit or a delete of a record whose type is append-only, and keeps it as it was',
        async () => {
          const Grant = model('RoleGrant');
          const Revocation = model('RoleRevocation');
          const grant = await Grant.create(subject.dataset, { role: 'moderator', agent: 'did:example:ana' });
          const revocation = await Revocation.create(subject.dataset, { grant: grant.id });

          const refusal = (promise: Promise<unknown>) =>
            promise.then(
              () => null,
              (error: unknown) => (isPolicyRefusal(error) ? error.refusal.reason : String(error)),
            );
          expect(await refusal(Grant.update(subject.dataset, grant.id, { role: 'admin' }))).toBe('append-only');
          expect(await refusal(Grant.delete(subject.dataset, grant.id))).toBe('append-only');
          expect(await refusal(Revocation.update(subject.dataset, revocation.id, { grant: 'urn:x' }))).toBe(
            'append-only',
          );
          expect(await refusal(Revocation.delete(subject.dataset, revocation.id))).toBe('append-only');

          const [grantRow] = await reader('RoleGrant').findAll(subject.dataset, { where: { id: grant.id } });
          expect(grantRow).toMatchObject({ role: 'moderator', agent: 'did:example:ana' });
          const [revocationRow] = await reader('RoleRevocation').findAll(subject.dataset, {
            where: { id: revocation.id },
          });
          expect(revocationRow).toMatchObject({ grant: grant.id });
        },
      );

      /*
        A create that names a relation links it.

        What `record.create('Loan', { status, item })` relies on, and the only way a template can make
        a record that points at another. The in-memory backend used to drop relation keys on create
        while AD4M's `save()` sets them, so a template worked in the app and was broken in the preview
        — and nothing compared the two.
      */
      test('relations.create-links-one', 'links a to-one relation named in a create', async () => {
        const place = await model('LocationBlock').create(subject.dataset, { name: 'Ham Wall' });
        const event = await model('EventBlock').create(subject.dataset, {
          title: 'Dawn walk',
          startDate: '2026-10-10',
          location: place.id,
        });

        const [row] = await reader('EventBlock').findAll(subject.dataset, {
          where: { id: event.id },
          include: { location: true },
        });
        expect((row.location as Row | undefined)?.id).toBe(place.id);
      });

      /*
        An edit that names a to-one relation points it somewhere else — what a declared operation's
        `update` of one does, through the record's own save. Written as the one id, as a create
        writes it.
      */
      test('relations.edit-points-one', 'points a to-one relation named in an edit', async () => {
        const [here, there] = [
          await model('LocationBlock').create(subject.dataset, { name: 'Ham Wall' }),
          await model('LocationBlock').create(subject.dataset, { name: 'Shapwick' }),
        ];
        const event = await model('EventBlock').create(subject.dataset, {
          title: 'Dawn walk',
          startDate: '2026-10-10',
          location: here.id,
        });
        const [found] = (await model('EventBlock').findAll(subject.dataset, { where: { id: event.id } })) as (Row & {
          save(batch?: string): Promise<void>;
        })[];
        found.location = there.id;
        await found.save();

        const [row] = await reader('EventBlock').findAll(subject.dataset, {
          where: { id: event.id },
          include: { location: true },
        });
        expect((row.location as Row | undefined)?.id).toBe(there.id);
      });

      /*
        The contract has two ways to edit a record — the static `update` by id, and an instance's
        `save()` — and they write the same thing, relations included: a to-one pointed, a to-many
        replaced, each member's back-reference moving with it. One backend once dropped every
        relation field from the static path, so an edit that typechecked and ran moved nothing.
      */
      test('relations.update-as-save', 'writes the relations an edit names whichever edit path it takes', async () => {
        const Collection = model('CollectionBlock');
        const [here, there] = [
          await model('LocationBlock').create(subject.dataset, { name: 'Ham Wall' }),
          await model('LocationBlock').create(subject.dataset, { name: 'Shapwick' }),
        ];
        const text = () => Collection.create(subject.dataset, { kind: 'text' });
        const [a, b, c, d, e, f] = [await text(), await text(), await text(), await text(), await text(), await text()];
        const viaUpdate = await model('EventBlock').create(subject.dataset, { title: 'By id', location: here.id });
        const viaSave = await model('EventBlock').create(subject.dataset, { title: 'By save', location: here.id });
        const postA = await Collection.create(subject.dataset, { kind: 'post', children: [a.id] });
        const postB = await Collection.create(subject.dataset, { kind: 'post', children: [d.id] });

        await model('EventBlock').update(subject.dataset, viaUpdate.id, { location: there.id });
        await Collection.update(subject.dataset, postA.id, { children: [b.id, c.id] });
        const [event] = (await model('EventBlock').findAll(subject.dataset, { where: { id: viaSave.id } })) as (Row & {
          save(batch?: string): Promise<void>;
        })[];
        event.location = there.id;
        await event.save();
        const [post] = (await Collection.findAll(subject.dataset, { where: { id: postB.id } })) as (Row & {
          save(batch?: string): Promise<void>;
        })[];
        post.children = [e.id, f.id];
        await post.save();

        const events = await reader('EventBlock').findAll(subject.dataset, {
          where: { id: [viaUpdate.id, viaSave.id] },
          include: { location: true },
        });
        // Keyed by id: the query names no `order`, so the rows may come back in any order. The count
        // is checked too, since keying would hide a record answered twice.
        expect(events).toHaveLength(2);
        expect(Object.fromEntries(events.map((row) => [row.id, (row.location as Row | undefined)?.id]))).toEqual({
          [viaUpdate.id]: there.id,
          [viaSave.id]: there.id,
        });
        const posts = await reader('CollectionBlock').findAll(subject.dataset, {
          where: { id: [postA.id, postB.id] },
          include: { children: true },
        });
        expect(posts).toHaveLength(2);
        expect(Object.fromEntries(posts.map((row) => [row.id, (row.children as Row[]).map((r) => r.id)]))).toEqual({
          [postA.id]: [b.id, c.id],
          [postB.id]: [e.id, f.id],
        });
      });

      /*
        A to-one relation holds one record, and is written and read as that record's id: never a
        list of one. A reader comparing a row's to-one with an id compares two ids, on every backend,
        whether the row was just made, read back, edited, or found by a where-object.
      */
      test('relations.to-one-is-an-id', 'reads a to-one back as the one id it was written as', async () => {
        const [here, there] = [
          await model('LocationBlock').create(subject.dataset, { name: 'Ham Wall' }),
          await model('LocationBlock').create(subject.dataset, { name: 'Shapwick' }),
        ];
        const made = await model('EventBlock').create(subject.dataset, { title: 'Dawn walk', location: here.id });
        expect(made.location).toBe(here.id);
        const [read] = await reader('EventBlock').findAll(subject.dataset, { where: { id: made.id } });
        expect(read.location).toBe(here.id);

        await model('EventBlock').update(subject.dataset, made.id, { location: there.id });
        const [edited] = await reader('EventBlock').findAll(subject.dataset, { where: { id: made.id } });
        expect(edited.location).toBe(there.id);

        const [included] = await reader('EventBlock').findAll(subject.dataset, {
          where: { id: made.id },
          include: { location: true },
        });
        expect((included.location as Row).id).toBe(there.id);

        const found = await reader('EventBlock').findAll(subject.dataset, { where: { location: there.id } });
        expect(found.map((row) => row.id)).toEqual([made.id]);
        expect(await reader('EventBlock').findAll(subject.dataset, { where: { location: here.id } })).toEqual([]);
      });

      test('relations.to-one-takes-a-record', 'writes a record given for a to-one as its id', async () => {
        const place = await model('LocationBlock').create(subject.dataset, { name: 'Ham Wall' });
        const made = await model('EventBlock').create(subject.dataset, { title: 'Dawn walk', location: place });
        expect(made.location).toBe(place.id);
        const [read] = await reader('EventBlock').findAll(subject.dataset, { where: { id: made.id } });
        expect(read.location).toBe(place.id);
      });

      test('relations.to-one-refuses-a-list', 'refuses a list written to a to-one', async () => {
        const place = await model('LocationBlock').create(subject.dataset, { name: 'Ham Wall' });
        await expect(
          model('EventBlock').create(subject.dataset, { title: 'Dawn walk', location: [place.id] }),
        ).rejects.toThrow(/to-one/);
        const made = await model('EventBlock').create(subject.dataset, { title: 'Dawn walk', location: place.id });
        await expect(model('EventBlock').update(subject.dataset, made.id, { location: [place.id] })).rejects.toThrow(
          /to-one/,
        );
        expect(await reader('EventBlock').findAll(subject.dataset, { where: { title: 'Dawn walk' } })).toHaveLength(1);
      });

      test('relations.create-links-many', 'links a to-many relation named in a create', async () => {
        const Collection = model('CollectionBlock');
        const [a, b] = [
          await Collection.create(subject.dataset, { kind: 'text' }),
          await Collection.create(subject.dataset, { kind: 'text' }),
        ];
        const post = await Collection.create(subject.dataset, { kind: 'post', children: [a.id, b.id] });

        const [row] = await reader('CollectionBlock').findAll(subject.dataset, {
          where: { id: post.id },
          include: { children: true },
        });
        expect((row.children as Row[]).map((r) => r.id)).toEqual([a.id, b.id]);
      });

      test('relations.member-type', 'says what each member of a heterogeneous relation is', async () => {
        // Without this a consumer holding a mixed bag can do nothing with it — a graph cannot address
        // a node, a card cannot pick a display. The key is a wire format, so every backend writes
        // the same one.
        const board = await model('CollectionBlock').create(subject.dataset, { kind: 'board' });
        await board.addChildren(await model('TaskBlock').create(subject.dataset, { title: 'Ship it' }));

        const [row] = await reader('CollectionBlock').findAll(subject.dataset, {
          where: { id: board.id },
          include: { children: true },
        });
        expect((row.children as Row[])[0][RECORD_TYPE_KEY]).toBe('TaskBlock');
      });

      test('relations.member-counts', 'counts on each member of a heterogeneous relation', async () => {
        // A card brought by its placement, a post's blocks: records read through a relation that
        // names no type, each with what people made of it. Counted in the read that brings them,
        // rather than asked again per member.
        const Collection = model('CollectionBlock');
        const post = await Collection.create(subject.dataset, { kind: 'post' });
        const liked = await model('TextBlock').create(subject.dataset, { text: 'liked' });
        const quiet = await Collection.create(subject.dataset, { kind: 'text' });
        await post.addChildren(liked);
        await post.addChildren(quiet);
        for (let i = 0; i < 2; i++) {
          await liked.addSignals(await model('Signal').create(subject.dataset, { signalTypeId: 'like', value: 1 }));
        }

        const [row] = await reader('CollectionBlock').findAll(subject.dataset, {
          where: { id: post.id },
          include: { children: { include: { $likes: { from: 'signals', count: true } } } },
        });
        const likes = Object.fromEntries((row.children as Row[]).map((child) => [child.id, child.$likes ?? 0]));
        expect(likes).toEqual({ [liked.id]: 2, [quiet.id]: 0 });
      });
    });

    describe('several entities', () => {
      test(
        'queries.several-entities',
        'reads several entities as one list, and follows it live, each row saying what it is',
        async () => {
          // One read where there would be one per kind, and one subscription — what a canvas's tray
          // is. A backend that answers it natively hands out `$getEntitiesForDataset`; one that does
          // not gets the same list by fan-out, and the two have to agree.
          const Collection = model('CollectionBlock');
          const channel = await Collection.create(subject.dataset, { kind: 'channel' });
          const inside = { parent: { id: channel.id, relation: 'children' } };
          const task = await model('TaskBlock').create(subject.dataset, { title: 'Ship it' }, inside);
          const note = await Collection.create(subject.dataset, { kind: 'post' }, inside);
          await model('TaskBlock').create(subject.dataset, { title: 'Elsewhere' });

          const names = ['TaskBlock', 'CollectionBlock'];
          const union =
            bindings.$getEntitiesForDataset?.(names, subject.dataset) ??
            unionByFanOut(
              names.map((entity) => ({ entity, Model: bindings.$getEntity!(entity), relations: new Set<string>() })),
            );
          const kinds = (rows: readonly unknown[] | undefined) =>
            Object.fromEntries(((rows ?? []) as Row[]).map((row) => [row.id, row[RECORD_TYPE_KEY]]));

          expect(kinds(await union.findAll(subject.dataset, { ...inside, limit: 10 }))).toEqual({
            [task.id]: 'TaskBlock',
            [note.id]: 'CollectionBlock',
          });

          const { pushes } = await follow(union.query(subject.dataset, { ...inside, limit: 10 }) as RowsQuery);
          const later = await model('TaskBlock').create(subject.dataset, { title: 'Later' }, inside);
          await eventually(() => expect(kinds(pushes.at(-1))[later.id]).toBe('TaskBlock'), settle);
        },
      );
    });

    describe('live queries', () => {
      const names = (rows: Row[] | undefined) => (rows ?? []).map((r) => r.name).sort();

      test(
        'live.first-and-initial',
        'opens on the first result, flagged initial, and a change after it is not',
        async () => {
          const { handle, snapshots } = await watch('Space', {});
          expect((await handle.first).results).toEqual([]);
          expect(snapshots[0]).toMatchObject({ status: 'ready', initial: true });

          await model('Space').create(subject.dataset, { name: 'Later', description: 'd' });
          await eventually(() => expect(names(snapshots.at(-1)?.data?.results)).toEqual(['Later']), settle);
          expect(snapshots.at(-1)?.initial).toBe(false);
          expect(handle.getSnapshot()).toBe(snapshots.at(-1));
        },
      );

      test('live.pushes-writes', 'pushes the new result when a write changes it', async () => {
        const { pushes } = await watch('Space', {});
        await model('Space').create(subject.dataset, { name: 'First', description: 'd' });
        await eventually(() => expect(names(pushes.at(-1))).toEqual(['First']), settle);
      });

      test('live.dispose-stops', 'pushes nothing once disposed', async () => {
        const { pushes, dispose } = await watch('Space', {});
        await model('Space').create(subject.dataset, { name: 'Before', description: 'd' });
        await eventually(() => expect(names(pushes.at(-1))).toEqual(['Before']), settle);

        dispose();
        const count = pushes.length;
        await model('Space').create(subject.dataset, { name: 'After', description: 'd' });
        await sleep(quiet);
        expect(pushes).toHaveLength(count);
      });

      test('live.included-child-edit', 'pushes when a record it includes is edited', async () => {
        // A collection read with its children, and one child's text corrected — a transcript line,
        // a card on a board. The write changes no property of the subscribed entity, only of a record
        // it includes, so a backend that decides when to re-run from the subscribed entity's own
        // fields alone misses it, and every reader goes on showing the old words.
        const Collection = model('CollectionBlock');
        const post = await Collection.create(subject.dataset, { kind: 'post' });
        const line = await model('TextBlock').create(subject.dataset, { text: 'before' });
        await post.addChildren(line);

        const { pushes } = await watch('CollectionBlock', { where: { id: post.id }, include: { children: true } });
        const text = () => ((pushes.at(-1)?.[0]?.children as Row[] | undefined) ?? [])[0]?.text;
        await eventually(() => expect(text()).toBe('before'), settle);

        await model('TextBlock').update(subject.dataset, line.id, { text: 'after' });
        await eventually(() => expect(text()).toBe('after'), settle);
      });

      test(
        'live.identical-queries-independent',
        'keeps one subscription alive when an identical one is disposed',
        async () => {
          // Two surfaces showing the same data ask the same question. Closing one of them must not
          // silence the other — the symptom is a surface that stays stale until it remounts while
          // its neighbour updates, which reads as a rendering bug.
          const first = await watch('Space', {});
          const second = await watch('Space', {});
          first.dispose();

          await model('Space').create(subject.dataset, { name: 'Seen', description: 'd' });
          await eventually(() => expect(names(second.pushes.at(-1))).toEqual(['Seen']), settle);
        },
      );
    });

    describe('workflows', () => {
      /*
        One agent per case, so nothing here can be agreed by two people — that is each backend's own
        suite. What every backend must agree on is the shape of the answers: a definition reads back as
        it was written, a move is reported and then seen, a record that predates the workflow keeps its
        place, an ask short of agreement waits and can be taken back, a guard refuses until it holds.
      */
      const WORKFLOW: WorkflowDefinition = {
        name: 'Conformance',
        entities: ['TaskBlock'],
        states: [
          { name: 'todo' },
          { name: 'doing' },
          { name: 'done', requires: [{ kind: 'approvals', count: 2 }] },
          {
            name: 'shipped',
            requires: [
              {
                kind: 'evidence',
                entity: 'TextBlock',
                where: { text: 'release note' },
                via: { relation: 'responses' },
              },
            ],
          },
        ],
        transitions: [
          { from: 'todo', to: 'doing' },
          { from: 'doing', to: 'todo' },
          { from: 'doing', to: 'done' },
          { from: 'doing', to: 'shipped' },
        ],
      };

      const ready = async () => {
        const workflows = subject.ports.workflows;
        if (!workflows) return null;
        await workflows.install(subject.dataset, WORKFLOW);
        const task = await model('TaskBlock').create(subject.dataset, { title: 'Ship it' });
        return { workflows, task: task.id };
      };

      const watching = async (workflows: NonNullable<BackendPorts['workflows']>) => {
        const views: WorkflowView[] = [];
        const stop = await workflows.watch(subject.dataset, WORKFLOW.name, (view) => void views.push(view));
        return { views, stop };
      };

      test(
        'workflows.definition-round-trip',
        'reads a definition back as it was written, and a changed rule replaced',
        async () => {
          const workflows = subject.ports.workflows;
          if (!workflows) return;
          await workflows.install(subject.dataset, WORKFLOW);
          expect(movesAsSet(await workflows.read(subject.dataset, WORKFLOW.name))).toEqual(movesAsSet(WORKFLOW));
          expect(await workflows.list(subject.dataset)).toEqual(
            expect.arrayContaining([{ name: WORKFLOW.name, editable: true, records: 0 }]),
          );

          const three: WorkflowDefinition = {
            ...WORKFLOW,
            states: WORKFLOW.states.map((s) =>
              s.name === 'done' ? { ...s, requires: [{ kind: 'approvals', count: 3 }] } : s,
            ),
          };
          await workflows.install(subject.dataset, three);
          await eventually(async () => {
            expect(movesAsSet(await workflows.read(subject.dataset, WORKFLOW.name))).toEqual(movesAsSet(three));
          }, settle);
        },
      );

      test('workflows.move-and-watch', 'reports a move, shows it to a watcher, and keeps it as a step', async () => {
        const setup = await ready();
        if (!setup) return;
        const { workflows, task } = setup;
        const { views, stop } = await watching(workflows);
        try {
          const result = await workflows.move(subject.dataset, WORKFLOW.name, task, 'doing');
          expect(result).toMatchObject({ outcome: 'moved', state: 'doing', moves: [{ from: 'todo', to: 'doing' }] });
          await eventually(() => expect(itemFor(views.at(-1), task)?.state).toBe('doing'), settle);
          expect((await workflows.history(subject.dataset, WORKFLOW.name, task)).map((s) => [s.from, s.to])).toEqual([
            ['todo', 'doing'],
          ]);
          expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'done', {})).toMatchObject({
            outcome: 'waiting',
          });
          expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'shipped')).toMatchObject({
            outcome: 'refused',
            reason: 'unmet',
          });
        } finally {
          stop();
        }
      });

      test(
        'workflows.enter-where-it-stands',
        'enters a record that predates the workflow where the caller says it stands',
        async () => {
          const setup = await ready();
          if (!setup) return;
          const { workflows, task } = setup;
          // Doing → todo is allowed and todo → todo is not a move, so only a record entered at `doing`
          // can make this one.
          const result = await workflows.move(subject.dataset, WORKFLOW.name, task, 'todo', { from: 'doing' });
          expect(result).toMatchObject({ outcome: 'moved', state: 'todo', moves: [{ from: 'doing', to: 'todo' }] });
        },
      );

      test(
        'workflows.waiting-and-withdraw',
        'keeps an ask short of agreement waiting, and lets the asker take it back',
        async () => {
          const setup = await ready();
          if (!setup) return;
          const { workflows, task } = setup;
          await workflows.move(subject.dataset, WORKFLOW.name, task, 'doing');
          const waiting = await workflows.move(subject.dataset, WORKFLOW.name, task, 'done', {
            note: 'Looks finished',
          });
          expect(waiting).toMatchObject({ outcome: 'waiting', to: 'done', approved: true, approvers: [subject.agent] });
          expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'done')).toMatchObject({
            outcome: 'waiting',
            approved: false,
          });

          const { views, stop } = await watching(workflows);
          try {
            await eventually(
              () =>
                expect(itemFor(views.at(-1), task)?.waiting).toMatchObject([
                  { to: 'done', approvers: [subject.agent], note: 'Looks finished' },
                ]),
              settle,
            );
            expect(await workflows.withdraw(subject.dataset, WORKFLOW.name, task)).toBeGreaterThan(0);
            await eventually(
              () => expect(itemFor(views.at(-1), task)).toMatchObject({ state: 'doing', waiting: [] }),
              settle,
            );
          } finally {
            stop();
          }
        },
      );

      test(
        'workflows.evidence',
        'refuses a move until its evidence is there, then makes it with those records as its evidence',
        async () => {
          const setup = await ready();
          if (!setup) return;
          const { workflows, task } = setup;
          await workflows.move(subject.dataset, WORKFLOW.name, task, 'doing');
          expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'shipped')).toMatchObject({
            outcome: 'refused',
            reason: 'unmet',
            state: 'doing',
          });

          const note = await model('TextBlock').create(subject.dataset, { text: 'release note' });
          await model('TaskBlock').addRelation(subject.dataset, task, 'responses', note.id);
          await eventually(async () => {
            expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'shipped')).toMatchObject({
              outcome: 'moved',
            });
          }, settle);
          await eventually(async () => {
            const steps = await workflows.history(subject.dataset, WORKFLOW.name, task);
            expect(steps.at(-1)).toMatchObject({ to: 'shipped', evidence: [note.id] });
          }, settle);
        },
      );

      test(
        'workflows.remove-refused-with-records',
        'refuses to remove a workflow a record is going through',
        async () => {
          const setup = await ready();
          if (!setup) return;
          const { workflows, task } = setup;
          await workflows.start(subject.dataset, WORKFLOW.name, task);
          await expect(workflows.remove(subject.dataset, WORKFLOW.name)).rejects.toThrow();
          expect((await workflows.list(subject.dataset)).map((f) => f.name)).toContain(WORKFLOW.name);
        },
      );

      test(
        'workflows.asks-judged',
        'asks the flow check before an entry and an ask, and writes nothing it refuses',
        async () => {
          const setup = await ready();
          if (!setup) return;
          const { workflows, task } = setup;
          const asked: FlowAction[] = [];
          let refuse: (action: FlowAction) => boolean = () => false;
          const release = registerFlowActionCheck((action) => {
            asked.push(action);
            if (refuse(action)) throw new PolicyRefusal({ reason: 'not-permitted', action: action.verb });
          });
          try {
            refuse = (action) => action.verb === 'start';
            await expect(workflows.start(subject.dataset, WORKFLOW.name, task)).rejects.toSatisfy(isPolicyRefusal);
            expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'doing')).toMatchObject({
              outcome: 'refused',
              reason: 'not-permitted',
              refusal: { reason: 'not-permitted', action: 'start' },
            });
            expect((await workflows.list(subject.dataset)).find((f) => f.name === WORKFLOW.name)?.records).toBe(0);

            refuse = (action) => action.verb === 'propose' && action.to === 'done';
            asked.length = 0;
            expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'doing')).toMatchObject({
              outcome: 'moved',
            });
            expect(asked.map(({ verb, to }) => [verb, to ?? null])).toEqual([
              ['start', null],
              ['propose', 'doing'],
            ]);
            expect(asked[1]).toMatchObject({ workflow: WORKFLOW.name, id: task, entities: ['TaskBlock'] });
            // The record a flow action is on is the record going through the workflow, read when asked.
            expect(await asked[1].record?.()).toMatchObject({ id: task, title: 'Ship it' });

            expect(await workflows.move(subject.dataset, WORKFLOW.name, task, 'done')).toMatchObject({
              outcome: 'refused',
              reason: 'not-permitted',
            });
            const { views, stop } = await watching(workflows);
            try {
              await eventually(
                () => expect(itemFor(views.at(-1), task)).toMatchObject({ state: 'doing', waiting: [] }),
                settle,
              );
            } finally {
              stop();
            }
          } finally {
            release();
          }
        },
      );

      test(
        'workflows.unwired',
        'refuses an ask into a state counting a slot the space has not wired, and reads the slot back',
        async () => {
          const workflows = subject.ports.workflows;
          if (!workflows) return;
          const unwired: WorkflowDefinition = {
            name: 'Unwired',
            entities: ['TaskBlock'],
            states: [
              { name: 'todo' },
              { name: 'doing' },
              { name: 'done', requires: [{ kind: 'approvals', count: 1, from: { slot: 'reviewer' } }] },
            ],
            transitions: [
              { from: 'todo', to: 'doing' },
              { from: 'doing', to: 'done' },
            ],
          };
          await workflows.install(subject.dataset, unwired);
          expect(movesAsSet(await workflows.read(subject.dataset, unwired.name))).toEqual(movesAsSet(unwired));
          const task = (await model('TaskBlock').create(subject.dataset, { title: 'Wire it' })).id;
          // A move that counts no slot goes as ever; one the workflow does not have is still `not-allowed`.
          expect(await workflows.move(subject.dataset, unwired.name, task, 'doing')).toMatchObject({
            outcome: 'moved',
          });
          expect(await workflows.move(subject.dataset, unwired.name, task, 'todo')).toMatchObject({
            outcome: 'refused',
            reason: 'not-allowed',
          });
          expect(await workflows.move(subject.dataset, unwired.name, task, 'done')).toMatchObject({
            outcome: 'refused',
            reason: 'unwired',
            slot: 'reviewer',
            state: 'doing',
          });
          // Nothing was asked: the record waits on no move.
          const views: WorkflowView[] = [];
          const stop = await workflows.watch(subject.dataset, unwired.name, (view) => void views.push(view));
          try {
            await eventually(
              () => expect(itemFor(views.at(-1), task)).toMatchObject({ state: 'doing', waiting: [] }),
              settle,
            );
          } finally {
            stop();
          }
        },
      );
    });

    describe('workflows, who holds a role', () => {
      test(
        'workflows.revoked-holder',
        'counts the holders of a role toward a move, and not a holder whose grant was revoked',
        async () => {
          const workflows = subject.ports.workflows;
          if (!workflows) return;
          const signing: WorkflowDefinition = {
            name: 'Signing',
            entities: ['TaskBlock'],
            states: [
              { name: 'draft' },
              { name: 'signed', requires: [{ kind: 'approvals', count: 1, from: roleHolders('lead') }] },
            ],
            transitions: [{ from: 'draft', to: 'signed' }],
          };
          await workflows.install(subject.dataset, signing);
          const grant = await model('RoleGrant').create(subject.dataset, { role: 'lead', agent: subject.agent });
          await model('RoleRevocation').create(subject.dataset, { grant: grant.id });
          const task = (await model('TaskBlock').create(subject.dataset, { title: 'Sign it' })).id;
          // The only grant of the role is revoked: the ask is recorded and counts for nothing.
          expect(await workflows.move(subject.dataset, signing.name, task, 'signed')).toMatchObject({
            outcome: 'waiting',
            to: 'signed',
          });
          await workflows.withdraw(subject.dataset, signing.name, task);
          // Granted again, the same ask moves the record.
          await model('RoleGrant').create(subject.dataset, { role: 'lead', agent: subject.agent });
          await eventually(async () => {
            expect(await workflows.move(subject.dataset, signing.name, task, 'signed')).toMatchObject({
              outcome: 'moved',
              state: 'signed',
            });
          }, settle);
        },
      );
    });

    describe('workflows, votes against', () => {
      test(
        'workflows.vote-against',
        'records a vote against a waiting move as the voter’s last vote, judged as a vote, and refuses one on a move nobody asked for',
        async () => {
          const workflows = subject.ports.workflows;
          if (!workflows) return;
          const voting: WorkflowDefinition = {
            name: 'Voting',
            entities: ['TaskBlock'],
            states: [{ name: 'open' }, { name: 'decided', requires: [{ kind: 'approvals', count: 2 }] }],
            transitions: [{ from: 'open', to: 'decided' }],
          };
          await workflows.install(subject.dataset, voting);
          const task = (await model('TaskBlock').create(subject.dataset, { title: 'Decide it' })).id;
          const asked: FlowAction[] = [];
          const release = registerFlowActionCheck((action) => void asked.push(action));
          try {
            expect(await workflows.vote(subject.dataset, voting.name, task, 'decided', 'reject')).toMatchObject({
              outcome: 'refused',
              reason: 'not-asked',
            });
            expect(asked.map(({ verb, to }) => [verb, to])).toEqual([['vote', 'decided']]);
            expect(await workflows.move(subject.dataset, voting.name, task, 'decided')).toMatchObject({
              outcome: 'waiting',
              approvers: [subject.agent],
            });
            // The asker changes their mind: their ask is gone, and with nobody asking, so is the move.
            expect(await workflows.vote(subject.dataset, voting.name, task, 'decided', 'reject')).toMatchObject({
              outcome: 'waiting',
              approved: false,
              approvers: [],
            });
            const views: WorkflowView[] = [];
            const stop = await workflows.watch(subject.dataset, voting.name, (view) => void views.push(view));
            try {
              await eventually(
                () => expect(itemFor(views.at(-1), task)).toMatchObject({ state: 'open', waiting: [] }),
                settle,
              );
            } finally {
              stop();
            }
          } finally {
            release();
          }
        },
      );
    });

    describe('ephemeral', () => {
      test('ephemeral.no-echo', 'never delivers an agent its own ephemeral message', async () => {
        // Null is the contract's way of saying the capability is absent here, which is a legal
        // answer — a dataset nobody else can see has nobody to signal.
        const scope = subject.ports.ephemeral(subject.dataset);
        if (!scope) return;
        try {
          const received: unknown[] = [];
          scope.channel('cursors').onMessage((message) => void received.push(message));
          scope.channel('cursors').publish({ x: 1 });
          await sleep(quiet);
          expect(received).toHaveLength(0);
        } finally {
          scope.dispose();
        }
      });
    });
  });

  describeEmptyValues(name, harness, timeout);
  describeJsonValues(name, harness, timeout);
  describeWriteCases(name, harness, timeout);
  describeSameBatch(name, harness, timeout);
  describeStagedChecks(name, harness, timeout);
  describeTemplateQueries(name, harness, timeout);
  describeOperations(name, harness, timeout);
  describeQueryVectors(name, harness, timeout, settle);
  describeConsensusVectors(name, harness, timeout);
  describeCompletionVectors(name, harness, timeout);
}
