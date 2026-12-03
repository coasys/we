/**
 * The SPARQL read, run against an in-process SPARQL engine (`support/sparqlSpace.ts`).
 *
 * The shared query vectors run through the renderer's own path: the query adapter and then the
 * entity handle.
 */
import {
  expectRows,
  type QueryVector,
  type QueryVectorEnv,
  type QueryVectorFile,
  queryVectorManifest,
  readQueryVectors,
  runQueryVector,
} from '@we/backend-conformance';
import { type FlatQuery, routeQuery } from '@we/backend-shared';
import { getEntity, getEntityTargetClass, registerEntity, unregisterEntity } from '@we/entities';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createAd4mQueryAdapter, toRendererEntity, toRendererUnion } from '../src/ad4mAdapter';
import { CollectionBlock } from '../src/entities';
import { createAd4mInterpretationPort } from '../src/interpretationAdapter';
import { PREFIXES } from '../src/iris';
import { compileManifest, manifestToEntries } from '../src/manifestCompiler';
import type { EntityManifestEntry } from '../src/manifestTypes';
import { shapeOfModel } from '../src/readShape';
import { AGENT, OTHER, predicateOf, space, term } from './support/sparqlSpace';

const file: QueryVectorFile = readQueryVectors();
const manifest = queryVectorManifest(file);
const classes = compileManifest(manifest, { moduleId: 'query-vectors' });
const entries = manifestToEntries(manifest, { moduleId: 'query-vectors' }) as unknown as EntityManifestEntry[];
const adapter = createAd4mQueryAdapter(() => entries);

beforeAll(() => {
  for (const [name, model] of Object.entries(classes)) registerEntity(name, model as never);
  registerEntity('CollectionBlock', CollectionBlock as never);
});
afterAll(() => {
  for (const name of [...Object.keys(classes), 'CollectionBlock']) unregisterEntity(name);
});

/** A space with the records of the vector file, created as the conformance runner creates them. */
function seeded(options: { owners?: string[] } = {}) {
  const made = space(options);
  const swap = (value: unknown) => (value === file.invoker ? AGENT : value);
  for (const record of file.dataset) {
    made.create(
      record.entity,
      record.id,
      Object.fromEntries(Object.entries(record.fields).map(([k, v]) => [k, swap(v)])),
    );
  }
  for (const record of file.dataset) {
    for (const [relation, ids] of Object.entries(record.relations ?? {})) {
      for (const id of ids) made.link(record.id, predicateOf(record.entity, relation), `<${id}>`);
    }
  }
  return made;
}

const handleOf = (entity: string) => toRendererEntity(getEntity(entity) as never);

function envOf(dataset: unknown): QueryVectorEnv {
  return {
    bindings: { $getEntity: handleOf, $queryAdapter: adapter } as unknown as QueryVectorEnv['bindings'],
    dataset: dataset as QueryVectorEnv['dataset'],
    agent: AGENT,
    settle: 0,
  };
}

/** The flat options of a query, as the renderer lowers them. */
function lowered(query: FlatQuery): Record<string, unknown> {
  const route = routeQuery(query, adapter);
  if (!route.ok) throw new Error(route.error);
  return route.options as Record<string, unknown>;
}

type Row = Record<string, unknown>;

const read = async (dataset: unknown, query: FlatQuery): Promise<Row[]> =>
  (await handleOf(query.entity).findAll(dataset as never, lowered(query))) as Row[];

describe('the query vectors', () => {
  let shared: ReturnType<typeof seeded>;
  beforeAll(() => {
    shared = seeded();
  });

  const once = file.cases.filter((c) => c.level !== 'live');
  it.each(once.map((c) => [c.id, c] as const))('%s', async (_id, vector: QueryVector) => {
    await runQueryVector(envOf(shared.perspective), file, vector);
  });

  const live = file.cases.filter((c) => c.level === 'live');
  it.each(live.map((c) => [c.id, c] as const))('%s', async (_id, vector: QueryVector) => {
    const own = seeded();
    const query = vector.query as FlatQuery;
    const handle = handleOf(query.entity);
    const options = lowered(query);
    const then = vector.then!;

    if (query.subscribe === false) {
      const rows = await handle.findAll(own.perspective as never, options);
      for (const change of then.writes) own.write(change);
      expectRows(rows, then.expect, vector.id);
      expect(own.watching()).toBe(0);
      return;
    }

    const opened = handle.query(own.perspective as never, options);
    try {
      expectRows((await opened.first).results, vector.expect, vector.id);
      expect(opened.getSnapshot().initial).toBe(true);
      for (const change of then.writes) own.write(change);
      await vi.waitFor(() => {
        expectRows(opened.getSnapshot().data!.results, then.expect, `${vector.id}, after the writes`);
        expect(opened.getSnapshot().initial).toBe(false);
      });
    } finally {
      opened.dispose();
    }
    expect(own.watching()).toBe(0);
  });
});

describe('a live read', () => {
  it('opens no watch for a query that it refuses', async () => {
    const own = seeded();
    const opened = handleOf('Book').query(own.perspective as never, { properties: ['title'] });
    await expect(opened.first).rejects.toThrow('the query option properties');
    expect(own.watching()).toBe(0);
  });
});

describe('the form of the queries', () => {
  it('writes prefixed names, and asks the graphs that the dataset rules give', async () => {
    const own = seeded();
    await read(own.perspective, { entity: 'Book', include: { reviews: true }, order: { createdAt: 'desc' }, limit: 2 });
    expect(own.queries.length).toBeGreaterThan(1);
    for (const query of own.queries) {
      const body = query
        .split('\n')
        .filter((line) => !line.startsWith('PREFIX'))
        .join('\n');
      for (const namespace of [PREFIXES.rdf, PREFIXES.xsd, PREFIXES.ad4m, PREFIXES.derived]) {
        expect(body).not.toContain(`<${namespace}`);
      }
      // The dataset rules admit the links. The read adds no guard of its own.
      expect(query).not.toContain('proofValid');
    }
    expect(own.queries[0]).toContain('GRAPH derived:all');
    // The form that an ordered index answers.
    expect(own.queries[0]).toContain('ORDER BY DESC(MIN(?t))');
  });

  it('reads the Shared graphs of a perspective with more than one owner', async () => {
    const own = seeded({ owners: [AGENT, OTHER] });
    const rows = await read(own.perspective, { entity: 'Book', where: { genre: 'scifi' } });
    expect(rows).toHaveLength(2);
    expect(own.queries.join('\n')).toContain('derived:shared');
    expect(own.queries.join('\n')).not.toMatch(/derived:(all|current\b(?!-))/);
  });
});

describe('what the dataset holds', () => {
  it('does not read a link whose proof is not valid', async () => {
    const own = seeded();
    own.link('urn:example:emma', predicateOf('Book', 'title'), term('Forged'), { valid: false });
    const [row] = await read(own.perspective, { entity: 'Book', where: { id: 'urn:example:emma' } });
    expect(row.title).not.toBe('Forged');
  });

  it('gives a single-valued field the latest value only', async () => {
    const own = seeded();
    own.link('urn:example:emma', predicateOf('Book', 'genre'), term('romance'), { author: OTHER });
    const rows = await read(own.perspective, { entity: 'Book', where: { genre: 'romance' } });
    expect(rows.map((r) => r.genre)).toEqual(['romance']);
  });

  it('takes the author and the creation time of an instance from the link of its class marker', async () => {
    const own = seeded();
    // A link on the id that is older than the instance does not make its author the creator.
    own.link('urn:example:late', predicateOf('Book', 'genre'), term('romance'), { author: OTHER });
    own.create('Book', 'urn:example:late', { title: 'Late' });
    const [row] = await read(own.perspective, { entity: 'Book', where: { id: 'urn:example:late' } });
    expect(row.author).toBe(AGENT);
    expect(await read(own.perspective, { entity: 'Book', where: { author: OTHER } })).toEqual([]);
    const mine = await read(own.perspective, { entity: 'Book', where: { author: AGENT, id: 'urn:example:late' } });
    expect(mine.map((r) => r.id)).toEqual(['urn:example:late']);
  });
});

describe('the repair sweep of an interpretation', () => {
  it('links each record that the conversation made, and no other', async () => {
    const own = seeded();
    const parent = { id: 'urn:example:call', relation: 'children', entity: 'CollectionBlock' };
    const minted = `we://interpreted/${encodeURIComponent(parent.id)}/book-1`;
    own.create('Book', minted, { title: 'Minted' });
    const added: Array<{ source: string; target: string }> = [];
    const dataset = {
      ...own.perspective,
      runInterpretation: () => undefined,
      get: async () => [],
      add: async (link: { source: string; target: string }) => void added.push(link),
    };
    const linked = await createAd4mInterpretationPort().reconcile!(dataset as never, { classes: ['Book'], parent });
    expect(linked).toBe(1);
    expect(added.map(({ source, target }) => ({ source, target }))).toEqual([{ source: parent.id, target: minted }]);
  });
});

describe('a projection', () => {
  const dune = async (include: FlatQuery['include']) =>
    (await read(seeded().perspective, { entity: 'Book', where: { id: 'urn:example:dune' }, include }))[0];

  it('filters its count and its records with any operator, not equality only', async () => {
    const book = await dune({
      $good: { from: 'reviews', count: true, where: { stars: { gt: 3 } } },
      $notTwo: { from: 'reviews', count: true, where: { NOT: { stars: 2 } } },
      $worst: { from: 'reviews', limit: 1, where: { stars: { lt: 4 } } },
    });
    expect(book.$good).toBe(2);
    expect(book.$notTwo).toBe(2);
    expect(([] as Row[]).concat(book.$worst as Row | Row[]).map((r) => r.id)).toEqual(['urn:example:r2']);
  });

  it('gives only the fields that its `select` names', async () => {
    const book = await dune({ $latest: { from: 'reviews', limit: 1, order: { stars: 'desc' }, select: ['stars'] } });
    const [review] = ([] as Row[]).concat(book.$latest as Row | Row[]);
    expect(review.stars).toBe(5);
    expect(review.text).toBeFalsy();
  });
});

describe('a field list', () => {
  it('gives only the fields that `select` names, on the record and on an included one', async () => {
    const own = seeded();
    const [book] = await read(own.perspective, {
      entity: 'Book',
      where: { id: 'urn:example:dune' },
      select: ['title'],
      include: { writtenBy: { select: ['name'] } },
    });
    expect(book.title).toBe('Dune');
    expect(book.genre).toBeFalsy();
    expect(book.pages).toBeFalsy();
    const writer = ([] as Row[]).concat(book.writtenBy as Row | Row[])[0];
    expect(writer.name).toBe('Ann');
    expect(writer.age).toBeFalsy();
  });
});

describe('several classes', () => {
  it('reads them in one read, and names the class of each row', async () => {
    const own = seeded();
    const union = toRendererUnion([getEntity('Book'), getEntity('Pamphlet')] as never);
    const rows = (await union.findAll(own.perspective as never, {})) as Row[];
    const names = new Set(rows.map((r) => r.__subjectClass));
    expect(names).toEqual(new Set(['Book', 'Pamphlet']));
    expect(rows).toHaveLength(file.dataset.filter((r) => r.entity === 'Book' || r.entity === 'Pamphlet').length);
  });
});

describe('a projection’s where over an untyped relation', () => {
  it('counts and lists the members that match', async () => {
    const own = seeded();
    const [shelf] = await read(own.perspective, {
      entity: 'Shelf',
      include: {
        $scifi: { from: 'items', count: true, where: { genre: 'scifi' } },
        $first: { from: 'items', limit: 1, where: { genre: 'scifi' } },
        $all: { from: 'items', count: true },
      },
    });
    expect(shelf.$scifi).toBe(1);
    expect((shelf.$first as Row).id).toBe('urn:example:dune');
    // The third member is a pamphlet, which has no genre.
    expect(shelf.$all).toBe(3);
  });
});

describe('a reverse relation that a class does not declare', () => {
  it('is read from the side that owns the link', async () => {
    const own = seeded();
    // A book has no `extractedFrom`. The call that produced it owns the link.
    own.create('CollectionBlock', 'urn:example:call', {});
    own.link('urn:example:call', predicateOf('CollectionBlock', 'extracted'), '<urn:example:dune>');
    const [book] = await read(own.perspective, {
      entity: 'Book',
      where: { id: 'urn:example:dune' },
      include: { extractedFrom: true },
    });
    const from = book.extractedFrom as Row | Row[];
    expect(([] as Row[]).concat(from).map((r) => r.id)).toEqual(['urn:example:call']);
  });
});

describe('the class of a core entity', () => {
  it('is the class IRI of its shape, not the value of its class marker', () => {
    // The type index holds the class IRI. A read that asks the marker value finds no instance.
    const shape = shapeOfModel(CollectionBlock as never, 'CollectionBlock');
    expect(shape.classIri).toBe(getEntityTargetClass(CollectionBlock as never));
    expect(shape.classIri).not.toBe(shape.flag?.value);
  });
});
