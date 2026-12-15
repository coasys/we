/**
 * The operation suites that need no backend, held to the committed files twice over: each file
 * re-records to what is committed, and each case is run again from the file alone, through
 * `runners/operations.mjs` (the runner any implementation uses) with the reference's own functions
 * bound to its contract.
 */
import { readFileSync } from 'node:fs';

import type { OperationDefinition } from '@we/backend-shared';
import { CORE_MANIFEST, CORE_OPERATIONS } from '@we/entities/manifest';
import { describe, expect, it } from 'vitest';

import {
  type OperationsFile,
  type OperationsImplementation,
  readOperationsFile,
  runCase,
} from '../runners/operations.mjs';
import { readWorkflowVectors } from '../runners/workflows.mjs';
import { expectCaseMatches } from '../src/expectCase';
import { FORMAT_ENTITIES, isRetired, OPERATION_VECTOR_SUITES, readOperationVectors } from '../src/operations';
import { recordEffects, summaryOf } from '../src/suites/effects';
import { derivedId, type IdCase, recordIds, segmentsOf } from '../src/suites/ids';
import {
  fromNQuads,
  OPERATIONS_CONTEXT_PATH,
  type OperationsDocument,
  recordRdf,
  summaryNQuads,
  toNQuads,
} from '../src/suites/rdf';
import { recordStaticChecks, staticIssues } from '../src/suites/staticChecks';

const load = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../vectors/operations/${name}`, import.meta.url), 'utf8')) as T;
const loadFile = (name: string): OperationsFile =>
  readOperationsFile(new URL(`../vectors/operations/${name}`, import.meta.url));

type Operations = Record<string, OperationDefinition>;

/** WE's reference, bound to the runner's contract: what another implementation writes for itself. */
const WE: OperationsImplementation = {
  check: (file, c) => {
    const { entities, namespace } = file as { entities: Record<string, unknown>; namespace: string };
    return staticIssues((c as { operations: Record<string, unknown> }).operations, entities, namespace);
  },
  summarise: (operation, calls) =>
    summaryOf({ operation: operation as OperationDefinition, calls: calls as Operations }),
  deriveId: (c) => derivedId(c as IdCase),
  toNQuads: (document) => toNQuads(document as OperationsDocument),
  fromNQuads: (nquads) => fromNQuads(nquads),
  effectNQuads: (name, operation, calls) =>
    summaryNQuads(name, summaryOf({ operation: operation as OperationDefinition, calls: calls as Operations })),
};

/** Run each case of a file through the runner, one test each. */
function eachCase(name: string, title: (c: { id: string }) => string) {
  const file = loadFile(name);
  for (const c of file.cases as { id: string }[])
    it(title(c), async () => expectCaseMatches(await runCase(file, c, WE), file.compare));
}

/** JSON compared as values: an object's keys in any order. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value;

describe('static-checks.json', () => {
  const file = load<ReturnType<typeof recordStaticChecks>>('static-checks.json');

  it('re-records to the committed content', () => {
    expect(recordStaticChecks()).toEqual(file);
  });

  eachCase('static-checks.json', (c) => `${c.id}: refused or accepted, as the file says`);

  it('the reference refuses each case at the paths the file records', () => {
    for (const c of file.cases) expect(staticIssues(c.operations), c.id).toEqual(c.paths);
  });

  it('has a refused case for every check the spec lists, and one that passes', () => {
    const refused = new Set(file.cases.filter((c) => c.refused).map((c) => c.check));
    expect([...Array(17).keys()].map((i) => i + 1).filter((n) => !refused.has(n))).toEqual([]);
    expect(file.cases.some((c) => !c.refused)).toBe(true);
  });
});

for (const [name, profile] of [
  ['effects.json', 'format'],
  ['we-core/effects.json', 'we-core'],
] as const)
  describe(name, () => {
    const file = load<ReturnType<typeof recordEffects>>(name);

    it('re-records to the committed content', () => {
      expect(recordEffects(profile)).toEqual(file);
    });

    eachCase(name, (c) => `${c.id}: the summary and what invoking it needs`);
  });

describe('ids.json', () => {
  const file = load<{ cases: (IdCase & { framed: string; result: string })[] }>('ids.json');

  it('re-records to the committed content', async () => {
    expect(await recordIds()).toEqual(file);
  });

  for (const c of file.cases)
    it(`${c.id}: framed as the spec words it`, async () => {
      // The framing as the spec words it, written out here rather than taken from the reference.
      const framed = segmentsOf(c)
        .map((part) => `${new TextEncoder().encode(part).length}:${part}`)
        .join('');
      expect(framed).toBe(c.framed);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(framed)));
      const bytes = digest.slice(0, 16);
      bytes[6] = (bytes[6] & 0x0f) | 0x80;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const uuid = `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      expect(uuid).toBe(c.result);
    });

  eachCase('ids.json', (c) => `${c.id}: derived as recorded`);
});

describe('rdf.json', () => {
  const file = load<Awaited<ReturnType<typeof recordRdf>>>('rdf.json');

  it('re-records to the committed content', async () => {
    expect(await recordRdf()).toEqual(file);
  });

  eachCase('rdf.json', (c) => `${c.id}: its triples, its summaries, and back to the document`);

  it('maps every key the format defines, so a processor drops none', () => {
    const context = (
      JSON.parse(readFileSync(OPERATIONS_CONTEXT_PATH, 'utf8')) as { '@context': Record<string, unknown> }
    )['@context'];
    // format.md: a manifest, a definition, a param's container, every verb and every step body's keys.
    const keys = [
      ...['version', 'entities', 'operations', 'description', 'params', 'errors', 'steps', 'returns', 'serial'],
      ...['find', 'create', 'update', 'delete', 'link', 'unlink', 'setRelation', 'forEach', 'check', 'call', 'when'],
      ...['as', 'entity', 'oneOf', 'fields', 'parent', 'identity', 'id', 'unset', 'own', 'relation', 'target'],
      ...['strict', 'moveTo', 'targets', 'keep', 'in', 'key', 'condition', 'error', 'operation', 'args'],
      ...['where', 'order', 'limit', 'scope', 'one', 'expect', 'anchor', 'via', 'anchorId', 'levels', 'transitive'],
      ...['inverse', 'duplicateOf', 'same', 'under', 'unanswered'],
      '$',
    ];
    expect(keys.filter((key) => !(key in context))).toEqual([]);
    // A param's keys are read in the params' own scope; `required` is rewritten to `minCount` first.
    const params = (context.params as { '@context': Record<string, unknown> })['@context'];
    expect(['type', 'minCount', 'description'].filter((key) => !(key in params))).toEqual([]);
    // What a param, an error and a oneOf entry become: the index keys and the category.
    expect(['path', 'code', 'message', 'category'].filter((key) => !(key in context))).toEqual([]);
  });
});

describe('every operation reads back as itself', () => {
  const read = async (operations: Record<string, OperationDefinition>) => {
    const document = { version: '1', operations };
    expect(canonical(await fromNQuads(await toNQuads(document)))).toEqual(canonical(document));
  };

  for (const [name, definition] of Object.entries(CORE_OPERATIONS))
    it(`core.${name}`, () => read({ [name]: definition }), 30_000);

  for (const suite of OPERATION_VECTOR_SUITES)
    it(`every manifest the ${suite.profile} operations vectors carry, and its calls`, async () => {
      for (const vector of readOperationVectors(suite).cases) {
        if (isRetired(vector)) continue;
        // A replay's case runs no operation, so it carries none to read back.
        if (Object.keys(vector.manifest.operations).length) await read(vector.manifest.operations);
        if (Object.keys(vector.calls).length) await read(vector.calls);
      }
    }, 120_000);
});

describe("the format's and the workflow vectors' neutral entities", () => {
  it('name no relation the way WE does, so declaring them leaves a relation named alone unambiguous', () => {
    // A backend may resolve a relation by its name alone, across every entity it has been given, and
    // the cases' entities are declared into the same backend WE's are. A shared name would make it
    // ambiguous there for whatever runs after the cases.
    const core = new Set(
      Object.values(CORE_MANIFEST.entities).flatMap((schema) => Object.keys(schema.relations ?? {})),
    );
    // The workflow vectors' entities are declared into the same backends, for the same reason.
    const neutral = [...Object.values(FORMAT_ENTITIES), ...Object.values(readWorkflowVectors().entities)].flatMap(
      (schema) => Object.keys(schema.relations),
    );
    expect(neutral.filter((name) => core.has(name))).toEqual([]);
  });
});
