/**
 * The graph's reads answer as the query semantics say: every query vector, asked through the graph's
 * own read path.
 *
 * The graph used to translate its reads into backend options by hand, beside the pipeline every
 * `$query` takes, and the in-memory backend these tests run on read both spellings of a field list —
 * so a canvas that asked for a record's id alone was sent every field on AD4M, and no test here could
 * see it (we#615). Running the vectors through `createGraphDataHost` holds the graph's path to the
 * same answers as the shared suite's.
 *
 * A live case is asked through `resolveRead`, the step the graph's `watch` and `watchRead` take, and
 * read through the handle it picks; the rest through the host's `query`.
 */
import {
  type QueryVectorEnv,
  queryVectorManifest,
  queryVectorTitle,
  readQueryVectors,
  runQueryVector,
  seedQueryDataset,
} from '@we/backend-conformance';
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { type EntityClass, manifestEntries, type ReadSources, resolveRead } from '@we/backend-shared';
import { RulesUnavailable } from '@we/entities';
import { createLiveQuery } from '@we/query';
import { describe, expect, it } from 'vitest';

import { createGraphDataHost } from '../src/shared/graphDataHost';
import { toEntityShape } from '../src/shared/graphEntityShape';
import { idsOf } from '../src/shared/graphWatch';

const AGENT = 'did:test:somebody';
const file = readQueryVectors();
const entries = manifestEntries(queryVectorManifest(file));

async function throughTheGraph(): Promise<QueryVectorEnv> {
  const ports = createInMemoryBackendPorts(
    { selfId: () => AGENT },
    {
      agent: { id: AGENT, unlocked: true },
      datasets: [{ id: 'ds-graph-vectors', name: 'Graph vectors' }],
      entities: { version: '1', entities: file.entities },
    },
  );
  const dataset = (await ports.lifecycle.get('ds-graph-vectors'))!.handle;
  const bindings = ports.dataBindings({
    currentDataset: () => dataset,
    currentDatasetEntities: () => entries,
    profiles: () => [],
    fetchProfile: () => {},
    ephemeral: ports.ephemeral,
  });
  await seedQueryDataset(dataset, file.dataset);

  const sources: ReadSources = {
    adapter: bindings.$queryAdapter,
    model: (name) => bindings.$getEntityForDataset?.(name, dataset) ?? bindings.$getEntity?.(name),
    union: (names) => bindings.$getEntitiesForDataset?.([...names], dataset),
    relations: (name) => {
      const entry = entries.find((e) => e.name === name);
      return new Set(entry ? toEntityShape(entry).relations.map((r) => r.name) : []);
    },
  };
  const host = createGraphDataHost({ sources: () => sources, handle: () => dataset });

  return {
    bindings,
    dataset,
    agent: AGENT,
    settle: 200,
    async ask(query, live) {
      if (live && !Array.isArray(query.entity) && query.subscribe !== false) {
        const read = resolveRead(query, sources);
        return read.ok ? { live: read.Model.query(dataset, read.options) as never } : { refused: read.error };
      }
      try {
        return { rows: await host.query(query) };
      } catch (error) {
        return { refused: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}

/*
  On the in-memory backend a read that skipped lowering looks like one that didn't: its own names are
  the neutral ones. So the vectors above show the graph's path answers as the semantics say, and this
  shows it reaches a backend in that backend's own names — with a backend that renames on `lower`, as
  AD4M renames a field list to `properties`. The graph sending `select` as it was is the bug it pins.
*/
describe('a graph read reaches its backend lowered', () => {
  function stub() {
    const sent: Record<string, unknown>[] = [];
    const Model = {
      query: () => {
        throw new Error('not used');
      },
      findAll: (_dataset: unknown, options: Record<string, unknown>) => {
        sent.push(options);
        return Promise.resolve([]);
      },
    };
    const inMemory = createInMemoryBackendPorts(
      { selfId: () => AGENT },
      { agent: { id: AGENT, unlocked: true }, datasets: [], entities: { version: '1', entities: {} } },
    ).dataBindings({
      currentDataset: () => null,
      currentDatasetEntities: () => [],
      profiles: () => [],
      fetchProfile: () => {},
    } as never).$queryAdapter!;
    // A backend whose own name for a field list is `properties`, at every depth, as AD4M's is.
    const rename = (options: Record<string, unknown>): Record<string, unknown> => {
      const { select, include, ...rest } = options;
      return {
        ...rest,
        ...(select ? { properties: select } : {}),
        ...(include
          ? {
              include: Object.fromEntries(
                Object.entries(include as Record<string, unknown>).map(([key, spec]) => [
                  key,
                  spec && typeof spec === 'object' ? rename(spec as Record<string, unknown>) : spec,
                ]),
              ),
            }
          : {}),
      };
    };
    const sources: ReadSources = {
      adapter: { ...inMemory, lower: (ir) => rename(inMemory.lower(ir)) },
      model: () => Model as never,
      relations: () => new Set(['extractedFrom']),
    };
    return { sent, host: createGraphDataHost({ sources: () => sources, handle: () => 'ds' }) };
  }

  it('sends the field lists of a canvas card read in the backend’s names, not as asked', async () => {
    const { sent, host } = stub();
    await host.query({ entity: 'TaskBlock', select: ['title'], include: { extractedFrom: { select: ['id'] } } });
    expect(sent[0]).toMatchObject({ properties: ['title'], include: { extractedFrom: { properties: ['id'] } } });
    expect(JSON.stringify(sent[0])).not.toContain('"select"');
  });

  it('refuses a read its backend cannot answer, rather than sending it without the part', async () => {
    const { sent, host } = stub();
    await expect(
      host.query({ entity: 'TaskBlock', limit: 5, offset: 2, order: { a: 'asc', b: 'desc' } }),
    ).resolves.toEqual([]);
    await expect(host.query({ entity: 'TaskBlock', offset: 2 })).rejects.toThrow(/offset/i);
    expect(sent).toHaveLength(1);
  });
});

describe('query vectors, through the graph’s read path', () => {
  for (const vector of file.cases) {
    it(queryVectorTitle(vector), async () => runQueryVector(await throughTheGraph(), file, vector));
  }
});

/*
  A judged read whose rules are lost answers its live view with an empty page that says why. Taken as
  an answer, the graph's nodes went as if deleted, with nothing said; through a union, the parts
  still readable were drawn as the whole. Handed on with no rows, the engine reads again, and that
  read's rejection is what drops the nodes and reaches the status strip.
*/
describe('a graph read whose rows are held back', () => {
  function judged(rows: { id: string }[]) {
    const listeners = new Set<() => void>();
    let held: Error | undefined;
    const Model: EntityClass = {
      query: () =>
        createLiveQuery({
          read: () => (held ? { results: [], unavailable: held } : { results: rows }),
          watch: (changed) => {
            listeners.add(changed);
            return () => void listeners.delete(changed);
          },
        }),
      findAll: () => (held ? Promise.reject(held) : Promise.resolve(rows)),
    };
    const judge = (error: Error | undefined) => {
      held = error;
      for (const changed of listeners) changed();
    };
    return { Model, judge, watching: () => listeners.size };
  }

  const open: EntityClass = {
    query: judged([{ id: 't1' }]).Model.query,
    findAll: () => Promise.resolve([{ id: 't1' }]),
  };

  const { $queryAdapter } = createInMemoryBackendPorts(
    { selfId: () => AGENT },
    { agent: { id: AGENT, unlocked: true }, datasets: [], entities: { version: '1', entities: {} } },
  ).dataBindings({
    currentDataset: () => null,
    currentDatasetEntities: () => [],
    profiles: () => [],
    fetchProfile: () => {},
  } as never);

  function graph(event: EntityClass) {
    const sources: ReadSources = {
      adapter: $queryAdapter,
      model: (name) => (name === 'Task' ? open : event),
      union: () => undefined,
      relations: () => new Set(),
    };
    return createGraphDataHost({ sources: () => sources, handle: () => ({}) as never });
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  describe.each([
    ['one entity', 'Event', ['e1']],
    ['a union with a readable part', ['Event', 'Task'], ['e1', 't1']],
  ])('over %s', (_what, entity, all) => {
    it.each(['watch', 'watchRead'] as const)('says why through `%s`, and recovers on that watch', async (path) => {
      const event = judged([{ id: 'e1' }]);
      const host = graph(event.Model);
      const request = { entity };
      const changes: (string[] | undefined)[] = [];
      const onChange = (rows?: readonly Record<string, unknown>[]) => void changes.push(rows && idsOf(rows).sort());
      let stop: () => void;
      if (path === 'watch') {
        await host.query(request);
        stop = host.watch(request, onChange);
      } else {
        const read = host.watchRead(request, onChange);
        stop = read.stop;
        await read.rows;
      }
      await settle();

      const lost = new RulesUnavailable();
      event.judge(lost);
      await settle();
      // No rows: neither an empty answer nor the readable part's, and said once.
      expect(changes).toEqual([undefined]);
      await expect(host.query(request)).rejects.toBe(lost);
      expect(event.watching()).toBe(1);

      event.judge(undefined);
      await settle();
      expect(changes).toEqual([undefined, all]);
      stop();
    });

    it('refuses a first read through a watch', async () => {
      const event = judged([{ id: 'e1' }]);
      const lost = new RulesUnavailable();
      event.judge(lost);
      const read = graph(event.Model).watchRead({ entity }, () => undefined);

      await expect(read.rows).rejects.toBe(lost);
      read.stop();
    });
  });

  it('reports rules lost between an empty read and its watch', async () => {
    const event = judged([]);
    const host = graph(event.Model);
    await host.query({ entity: 'Event' });
    event.judge(new RulesUnavailable());
    const changes: unknown[] = [];
    const stop = host.watch({ entity: 'Event' }, (rows) => void changes.push(rows));
    await settle();

    expect(changes).toEqual([undefined]);
    stop();
  });
});
