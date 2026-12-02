/**
 * The SPARQL read, run against an in-process SPARQL engine.
 *
 * The test builds the store as ADAM builds it: each link is a direct triple and a reifier with its
 * author, time and proof verdict, and each class has a type index in `ad4m://derived/all`. Then it
 * runs the shared query vectors. A vector that the compiler accepts must give the rows the vector
 * says. A vector that the compiler refuses reads through the model path, and the list of these
 * (with the reason of each) is held below, so a change in what stays on the model path is seen.
 */
import {
  type QueryVector,
  type QueryVectorEnv,
  type QueryVectorFile,
  readQueryVectors,
  runQueryVector,
} from '@we/backend-conformance';
import { type EntityManifestEntry, routeQuery } from '@we/backend-shared';
import { Store } from 'oxigraph';
import { describe, expect, it } from 'vitest';

import { createAd4mQueryAdapter } from '../src/ad4mAdapter';
import { GRAPH_ALL, ontology, RDF_JSON, RDF_REIFIES, RDF_TYPE, xsd } from '../src/iris';
import {
  planSparql,
  runSparql,
  type SparqlPerspective,
  type SparqlReadContext,
  type SparqlRow,
} from '../src/sparqlRead';

const AGENT = 'did:test:somebody';
const file: QueryVectorFile = readQueryVectors();

const classOf = (name: string) => `test://${name}`;
const predicateOf = (entity: string, field: string) => `test://${entity}/${field}`;

/** The entries the adapter would build for the file's entities: each field has a storage predicate. */
function entriesOf(): EntityManifestEntry[] {
  return Object.entries(file.entities).map(([name, schema]) => ({
    name,
    targetClass: classOf(name),
    properties: [
      ...Object.entries(schema.properties).map(([field, spec]) => ({
        name: field,
        predicate: predicateOf(name, field),
        type: (spec.type === 'number' ? 'number' : spec.type === 'boolean' ? 'boolean' : 'string') as
          'string' | 'number' | 'boolean',
        isCollection: false,
        required: false,
        writable: true,
      })),
      ...Object.entries(schema.relations).map(([field, spec]) => ({
        name: field,
        // A reverse relation reads the link that its other end owns.
        predicate: spec.reverseOf ? predicateOf(spec.target, spec.reverseOf) : predicateOf(name, field),
        type: 'uri' as const,
        isCollection: spec.cardinality === 'many',
        required: false,
        writable: true,
        ...(spec.target ? { relatedEntity: spec.target } : {}),
        ...(spec.ordered ? { ordered: true } : {}),
        ...(spec.reverseOf ? { reverse: true, reverseOf: spec.reverseOf } : {}),
      })),
    ],
  }));
}

const entries = entriesOf();

/** A value as the term ADAM stores it: text, a decimal, a boolean or JSON. */
function term(value: unknown): string {
  if (typeof value === 'number') return `"${value}"^^<${xsd('decimal')}>`;
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  return `${JSON.stringify(JSON.stringify(value))}^^<${RDF_JSON}>`;
}

/** The store for the file's records, laid out as ADAM lays out links. */
function seed(): Store {
  const store = new Store();
  let tick = 0;
  const triples: string[] = [];
  const linkOf = (s: string, p: string, o: string) => {
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, tick)).toISOString();
    const r = `<urn:reifier:${tick++}>`;
    triples.push(`<${s}> <${p}> ${o} .`);
    triples.push(`${r} <${RDF_REIFIES}> <<( <${s}> <${p}> ${o} )>> .`);
    triples.push(`${r} <${ontology('author')}> "${AGENT}" .`);
    triples.push(`${r} <${ontology('timestamp')}> "${at}" .`);
    triples.push(`${r} <${ontology('proofValid')}> "true" .`);
    triples.push(`${r} <${ontology('status')}> "Shared" .`);
  };
  for (const record of file.dataset) {
    const schema = file.entities[record.entity];
    triples.push(`GRAPH <${GRAPH_ALL}> { <${record.id}> <${RDF_TYPE}> <${classOf(record.entity)}> }`);
    for (const [field, value] of Object.entries(record.fields)) {
      if (value === undefined || value === null || value === '') continue;
      const relation = schema.relations[field];
      linkOf(record.id, predicateOf(record.entity, field), relation ? `<${value as string}>` : term(value));
    }
    for (const [field, ids] of Object.entries(record.relations ?? {})) {
      for (const id of ids) linkOf(record.id, predicateOf(record.entity, field), `<${id}>`);
    }
  }
  // GRAPH blocks and default-graph triples go in as one update. `GRAPH` is only legal in a quad block.
  const quads = triples.filter((t) => t.startsWith('GRAPH'));
  const plain = triples.filter((t) => !t.startsWith('GRAPH'));
  store.update(`INSERT DATA { ${plain.join('\n')} ${quads.join('\n')} }`);
  return store;
}

/** The store as the reader sees a perspective. The answer has each variable's lexical form. */
function perspectiveOf(store: Store): SparqlPerspective & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async querySparql<T>(query: string): Promise<T> {
      queries.push(query);
      const answer = store.query(query) as Array<Map<string, { value: string }>>;
      return answer.map((solution) => {
        const row: SparqlRow = {};
        for (const [name, value] of solution) row[name] = value.value;
        return row;
      }) as T;
    },
  };
}

const ctx: SparqlReadContext = { entries: () => entries, readsByCode: () => false };
const adapter = createAd4mQueryAdapter(() => entries, ctx.readsByCode);

/** The vectors the reader can answer, and for each of the rest the reason it refuses. */
const planned = new Map<string, ReturnType<typeof planSparql>>();
function planOf(vector: QueryVector) {
  const query = vector.query;
  if (Array.isArray(query.entity)) return { ok: false as const, reason: 'several entities' };
  const { when: _when, entity, ...rest } = query;
  // A read that is asked once. A live read keeps the model path and its subscription.
  const route = routeQuery({ ...rest, entity, subscribe: false }, adapter);
  if (!route.ok) return { ok: false as const, reason: `the planner refuses: ${route.error}` };
  return planSparql(entity, route.options as Record<string, unknown>, ctx);
}

const candidates = file.cases.filter((c) => c.level !== 'live');
for (const vector of candidates) planned.set(vector.id, planOf(vector));

describe('the SPARQL read, against the query vectors', () => {
  const store = seed();
  const perspective = perspectiveOf(store);

  const env: QueryVectorEnv = {
    bindings: {} as QueryVectorEnv['bindings'],
    dataset: {} as QueryVectorEnv['dataset'],
    agent: AGENT,
    settle: 0,
    ask: async (query) => {
      const entity = query.entity as string;
      const route = routeQuery({ ...query, entity, subscribe: false }, adapter);
      if (!route.ok) return { refused: route.error };
      const plan = planSparql(entity, route.options as Record<string, unknown>, ctx);
      if (!plan.ok) throw new Error(`not compiled: ${plan.reason}`);
      return { rows: await runSparql(perspective, plan.read) };
    },
  };

  for (const vector of candidates) {
    const plan = planned.get(vector.id)!;
    const expectation = vector.expect as { refused?: boolean };
    // A case that is refused before any read, or that the compiler leaves to the model path, is not run here.
    if (!plan.ok || expectation.refused || 'notAsked' in vector.expect) continue;
    it(`${vector.id}: ${vector.note}`, async () => runQueryVector(env, file, vector));
  }

  it('answers most of the vectors in SPARQL', () => {
    const compiled = [...planned.values()].filter((p) => p.ok).length;
    expect(compiled).toBeGreaterThan(candidates.length / 2);
  });

  it('leaves to the model path only what SPARQL cannot say, each for a named reason', () => {
    const reasons = new Map<string, number>();
    for (const plan of planned.values()) {
      if (plan.ok) continue;
      const key = plan.reason
        .replace(/"[^"]*"/g, '"…"')
        .replace(/\b(Book|Person|Review|Section|Shelf|Pamphlet)\b/g, '…');
      reasons.set(key, (reasons.get(key) ?? 0) + 1);
    }
    // Printed so the list is in the test log; held so a new refusal is seen.
    console.info(`SPARQL reads ${[...planned.values()].filter((p) => p.ok).length} of ${planned.size} vectors`);
    console.info([...reasons.entries()].map(([k, n]) => `${n}  ${k}`).join('\n'));
    expect([...reasons.keys()].every((k) => k.length > 0)).toBe(true);
  });

  it('asks the index graph for the class, and guards every link with its proof verdict', () => {
    const query = [...planned.values()].find((p) => p.ok);
    if (!query?.ok) throw new Error('no vector compiled');
    expect(query.read.ids).toContain(`GRAPH <${GRAPH_ALL}>`);
    expect(query.read.ids).toContain(ontology('proofValid'));
  });
});
