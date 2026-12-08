import {
  type AdapterCapabilities,
  createLiveQuery,
  irToFlatQuery,
  planQuery,
  type QueryAdapter,
  type QueryIR,
  type QueryOptions,
} from '@we/query';
import { describe, expect, it } from 'vitest';

import type { EntityClass } from './dataSource';
import { type ReadSources, resolveRead } from './resolveRead';

// Like a backend that cannot compare text: a read using `contains` is refused.
const capabilities: AdapterCapabilities = {
  operators: ['eq', 'ne', 'in', 'nin', 'exists'],
  booleanCombinators: true,
  relationFilters: true,
  scope: true,
  boundedTraversal: { multiAnchor: true, transitive: true, inbound: true, perAnchorLimit: true, levelWalk: true },
  include: { supported: true },
  aggregate: ['count'],
  sort: { multiKey: true, byRelationPath: false, byAggregate: false },
  pagination: ['offset'],
  live: 'push',
};

/**
 * A backend whose scope resolves through the entity read, as an inbound scope does on AD4M: the same
 * read lowers differently per entity once it has a scope, and identically without one.
 */
const adapter: QueryAdapter = {
  capabilities,
  plan: (ir: QueryIR) => planQuery(ir, capabilities),
  lower: (ir: QueryIR) => {
    // As every adapter lowers: the flat options without the entity, and the scope resolved here.
    const { scope, ...rest } = ir;
    const { entity: _entity, ...flat } = irToFlatQuery(rest);
    return scope ? { ...flat, parent: { via: `${ir.entity}.${scope.via}` } } : flat;
  },
};

/** A handle that answers with the options it was sent, so a test can see what reached it. */
function recorder(name: string) {
  const sent: QueryOptions[] = [];
  const Model: EntityClass = {
    query: (_dataset, opts) => {
      sent.push(opts);
      return createLiveQuery({ read: () => ({ results: [] }), watch: () => () => undefined });
    },
    findAll: (_dataset, opts) => {
      sent.push(opts);
      return Promise.resolve([{ id: `${name}-1`, __subjectClass: name }]);
    },
  };
  return { Model, sent };
}

function sources(names: string[], extra: Partial<ReadSources> = {}) {
  const models = Object.fromEntries(names.map((name) => [name, recorder(name)]));
  const relations: Record<string, string[]> = { Task: ['author', 'signals'], Event: ['author'] };
  return {
    models,
    sources: {
      adapter,
      model: (entity: string) => models[entity]?.Model,
      relations: (entity: string) => new Set(relations[entity] ?? []),
      ...extra,
    } satisfies ReadSources,
  };
}

describe('resolveRead', () => {
  it('routes a read of one entity and pairs it with that entity’s handle', () => {
    const { models, sources: from } = sources(['Task']);
    const read = resolveRead({ entity: 'Task', where: { done: true }, order: { createdAt: 'desc' }, limit: 5 }, from);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.Model).toBe(models.Task.Model);
    expect(read.options).toMatchObject({ where: { done: true }, order: { createdAt: 'desc' }, limit: 5 });
  });

  it('refuses what the backend cannot do, rather than sending it without the part it cannot', () => {
    const { sources: from } = sources(['Task']);
    const read = resolveRead({ entity: 'Task', where: { title: { contains: 'x' } } }, from);
    expect(read.ok).toBe(false);
  });

  it('refuses a read with no adapter to route it, or no model to answer it', () => {
    const { sources: from } = sources(['Task']);
    expect(resolveRead({ entity: 'Task' }, { ...from, adapter: undefined }).ok).toBe(false);
    expect(resolveRead({ entity: 'Nowhere' }, from).ok).toBe(false);
  });

  it('reads several entities as one through a native union where the read does not depend on the entity', () => {
    const native = recorder('union');
    const { sources: from } = sources(['Task', 'Event'], { union: () => native.Model });
    const read = resolveRead({ entity: ['Task', 'Event'], limit: 10 }, from);
    expect(read.ok && read.Model).toBe(native.Model);
  });

  it('asks entity by entity where the read depends on the entity, each sent its own routed read', async () => {
    const native = recorder('union');
    const { models, sources: from } = sources(['Task', 'Event'], { union: () => native.Model });
    const read = resolveRead(
      {
        entity: ['Task', 'Event'],
        scope: { anchor: 'Call', via: 'extractedFrom', anchorId: 'call-1', direction: 'in' },
        include: { signals: true },
        limit: 10,
      },
      from,
    );
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.Model).not.toBe(native.Model);

    const rows = await read.Model.findAll('ds', read.options);
    expect(rows).toHaveLength(2);
    // Each resolved its scope through its own relation, and Event is not sent an include it lacks.
    expect(models.Task.sent[0]).toMatchObject({ parent: { via: 'Task.extractedFrom' }, include: { signals: true } });
    expect(models.Event.sent[0]).toMatchObject({ parent: { via: 'Event.extractedFrom' } });
    expect(models.Event.sent[0]).not.toHaveProperty('include');
  });

  it('leaves out an entity that cannot be read and answers with the rest, saying so', () => {
    const { sources: from } = sources(['Task']);
    const read = resolveRead({ entity: ['Task', 'Nowhere'] }, from);
    expect(read.ok).toBe(true);
    expect(read.diagnostics.map((d) => d.key)).toContain('entity-unread');
  });

  it('answers a read over no entities with nothing, and refuses an offset over several', async () => {
    const { sources: from } = sources(['Task', 'Event']);
    const none = resolveRead({ entity: [] }, from);
    expect(none.ok && (await none.Model.findAll('ds', none.options))).toEqual([]);
    expect(resolveRead({ entity: ['Task', 'Event'], limit: 5, offset: 5 }, from).ok).toBe(false);
  });
});

describe('a read over several entities, fanned out', () => {
  it.each([
    ['holds rows back', { unavailable: new Error('hidden') }],
    ['has more behind its page', { hasMore: true }],
  ])('says so when a part %s', async (_what, said) => {
    const part = (page: object): EntityClass => ({
      query: () => createLiveQuery({ read: () => ({ results: [], ...page }), watch: () => () => undefined }),
      findAll: () => Promise.resolve([]),
    });
    const models: Record<string, EntityClass> = { Task: part({}), Event: part(said) };
    const { sources: from } = sources([], { model: (entity) => models[entity] });
    const read = resolveRead({ entity: ['Task', 'Event'] }, from);
    if (!read.ok) throw new Error(read.error);

    const live = read.Model.query({} as never, read.options);
    expect(await live.first).toEqual({ results: [], ...said });
    live.dispose();
  });

  it('answers none of the other parts’ rows while one is held back', async () => {
    const held = Object.assign(new Error('hidden'), { name: 'RulesUnavailable' });
    const open: EntityClass = {
      query: () => createLiveQuery({ read: () => ({ results: [{ id: 't1' }] }), watch: () => () => undefined }),
      findAll: () => Promise.resolve([{ id: 't1' }]),
    };
    const closed: EntityClass = {
      query: () => createLiveQuery({ read: () => ({ results: [], unavailable: held }), watch: () => () => undefined }),
      findAll: () => Promise.reject(held),
    };
    const { sources: from } = sources([], { model: (entity) => (entity === 'Task' ? open : closed) });
    const read = resolveRead({ entity: ['Task', 'Event'] }, from);
    if (!read.ok) throw new Error(read.error);

    const live = read.Model.query({} as never, read.options);
    expect(await live.first).toEqual({ results: [], unavailable: held });
    // A one-shot read otherwise answers with the parts that could be read.
    await expect(read.Model.findAll({} as never, read.options)).rejects.toBe(held);
    live.dispose();
  });
});
