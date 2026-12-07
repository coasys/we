/**
 * Every read through an entity handle arrives in the model's own names.
 *
 * The renderer's field list is `select`; `Ad4mModel` reads `properties` and ignores `select` without
 * a word, answering with every field. The query adapter's `lower` renames it, and every caller
 * reaches a handle through that adapter (`routeQuery`, `resolveRead`). A handle asked with `select`
 * is a caller that skipped it, and a development build says so where it happens rather than renaming
 * after it. These pin both halves.
 */
import { Ad4mModel } from '@coasys/ad4m';
import { createLivePool } from '@we/backend-shared';
import { createLiveQuery, routeQuery } from '@we/query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ad4mRendererEntities, createAd4mQueryAdapter } from '../src/ad4mAdapter';
import { EventBlock, TaskBlock, WeNode } from '../src/entities';

const dataset = { uuid: 'p-model-names' };
afterEach(() => vi.restoreAllMocks());

const handles = ad4mRendererEntities(
  createLivePool({
    releaseGraceMs: 0,
    datasetKey: (handle) => handle as object,
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id as never) },
  }),
);

/** What a canvas asks: a root field list, and a relation read by id only. */
const asked = {
  select: ['title'],
  include: { extractedFrom: { select: ['id'] }, $signalsCount: { from: 'signals', count: true } },
  limit: 10,
};

/** The same read lowered by the query adapter, as every caller sends it. */
const lowered = {
  properties: ['title'],
  include: { extractedFrom: { properties: ['id'] }, $signalsCount: { from: 'signals', count: true } },
  limit: 10,
};

const empty = () => createLiveQuery({ read: () => ({ results: [] }), watch: () => () => undefined });

describe('an entity handle takes options already in the model names', () => {
  it('as the query adapter lowers them', () => {
    const route = routeQuery(
      { entity: 'WeNode', ...asked } as never,
      createAd4mQueryAdapter(() => []),
    );
    expect(route.ok && route.options).toMatchObject({ properties: ['title'] });
    expect(route.ok && route.options).not.toHaveProperty('select');
  });

  it('passes them to the model as they are, on a read and a live one', async () => {
    const findAll = vi.spyOn(WeNode as unknown as typeof Ad4mModel, 'findAll').mockResolvedValue([] as never);
    const query = vi.spyOn(WeNode as unknown as typeof Ad4mModel, 'query').mockReturnValue(empty() as never);
    await handles.entity(WeNode as never).findAll(dataset as never, lowered as never);
    const live = handles.entity(WeNode as never).query(dataset as never, lowered as never);
    await live.first;
    expect(findAll.mock.calls[0][1]).toEqual(lowered);
    expect(query.mock.calls[0][1]).toEqual(lowered);
    live.dispose();
  });

  it('refuses `select`, at the root and in a relation, saying where to route the read', async () => {
    const findAll = vi.spyOn(WeNode as unknown as typeof Ad4mModel, 'findAll').mockResolvedValue([] as never);
    const entity = handles.entity(WeNode as never);
    expect(() => entity.query(dataset as never, asked as never)).toThrow(/`select` \(at the root\).*routeQuery/);
    await expect(
      entity.findAll(dataset as never, { include: { extractedFrom: { select: ['id'] } } } as never),
    ).rejects.toThrow(/at include\.extractedFrom/);
    const union = handles.union([TaskBlock, EventBlock] as never);
    expect(() => union.query(dataset as never, asked as never)).toThrow(/`select`/);
    expect(findAll).not.toHaveBeenCalled();
  });

  it('leaves a projection, which takes no field list, alone', async () => {
    const findAll = vi.spyOn(WeNode as unknown as typeof Ad4mModel, 'findAll').mockResolvedValue([] as never);
    const projection = { include: { $first: { from: 'children', limit: 1, select: ['id'] } } };
    await handles.entity(WeNode as never).findAll(dataset as never, projection as never);
    expect(findAll.mock.calls[0][1]).toEqual(projection);
  });
});
