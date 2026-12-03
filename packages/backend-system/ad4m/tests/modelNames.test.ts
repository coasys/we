/**
 * Every read through an entity handle reaches the model in the model's own names.
 *
 * The renderer's field list is `select`; `Ad4mModel` reads `properties` and ignores `select` without
 * a word, answering with every field. Only `$query` used to be renamed (in the query adapter's
 * `lower`), so the graph engine's reads — which call the handles directly — asked for a card's source
 * by id and got the whole source record, relation lists and all, on every card. These pin the rename
 * where every caller passes: the handle.
 */
import { Ad4mModel } from '@coasys/ad4m';
import { createLiveQuery } from '@we/backend-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { toRendererEntity, toRendererUnion } from '../src/ad4mAdapter';
import { EventBlock, TaskBlock, WeNode } from '../src/entities';

const dataset = { uuid: 'p-model-names' };
afterEach(() => vi.restoreAllMocks());

/** What a canvas asks: a root field list, and a relation read by id only. */
const asked = {
  select: ['title'],
  include: { extractedFrom: { select: ['id'] }, $signalsCount: { from: 'signals', count: true } },
  limit: 10,
};

/** The options the model was called with, as the executor would receive them. */
function expectModelNames(sent: Record<string, unknown>) {
  expect(sent).not.toHaveProperty('select');
  expect(sent.properties).toEqual(['title']);
  const include = sent.include as Record<string, Record<string, unknown>>;
  expect(include.extractedFrom).toEqual({ properties: ['id'] });
  // A projection takes no field list, and goes on as it was.
  expect(include.$signalsCount).toEqual({ from: 'signals', count: true });
  expect(sent.limit).toBe(10);
}

const empty = () => createLiveQuery({ read: () => ({ results: [] }), watch: () => () => undefined });

describe('an entity handle renames `select` to `properties`', () => {
  it('on a read', async () => {
    const findAll = vi.spyOn(WeNode as unknown as typeof Ad4mModel, 'findAll').mockResolvedValue([] as never);
    await toRendererEntity(WeNode as never).findAll(dataset as never, asked as never);
    expectModelNames(findAll.mock.calls[0][1] as Record<string, unknown>);
  });

  it('on a live read', async () => {
    const query = vi.spyOn(WeNode as unknown as typeof Ad4mModel, 'query').mockReturnValue(empty() as never);
    const live = toRendererEntity(WeNode as never).query(dataset as never, asked as never);
    await live.first;
    expectModelNames(query.mock.calls[0][1] as Record<string, unknown>);
    live.dispose();
  });

  it('on a read over several classes, and a live one', async () => {
    const findAllOf = vi.spyOn(Ad4mModel, 'findAllOf').mockResolvedValue([] as never);
    const queryOf = vi.spyOn(Ad4mModel, 'queryOf').mockReturnValue(empty() as never);
    const union = toRendererUnion([TaskBlock, EventBlock] as never);

    await union.findAll(dataset as never, asked as never);
    const live = union.query(dataset as never, asked as never);
    await live.first;

    expectModelNames(findAllOf.mock.calls[0][2] as Record<string, unknown>);
    expectModelNames(queryOf.mock.calls[0][2] as Record<string, unknown>);
    live.dispose();
  });

  it('leaves options already in the model names as they are', async () => {
    const findAll = vi.spyOn(WeNode as unknown as typeof Ad4mModel, 'findAll').mockResolvedValue([] as never);
    const lowered = { properties: ['title'], include: { extractedFrom: { properties: ['id'] } } };
    await toRendererEntity(WeNode as never).findAll(dataset as never, lowered as never);
    expect(findAll.mock.calls[0][1]).toEqual(lowered);
  });
});
