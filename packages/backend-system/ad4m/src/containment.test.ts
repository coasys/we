/**
 * Containment is named by its neutral key everywhere above this backend, and stored as AD4M's own
 * `has_child`. A missed translation is silent in both directions — a record written under one
 * predicate and read under the other is simply not in its container — so each surface is pinned.
 */
import { CONTAINMENT_PREDICATE } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { AD4M_CONTAINMENT_PREDICATE, installContainmentPredicate, toAd4mPredicate, toAd4mScope } from './containment';
import { installParentByRelation } from './parentByRelation';

describe('toAd4mPredicate', () => {
  it('stores the neutral containment key as has_child', () => {
    expect(toAd4mPredicate(CONTAINMENT_PREDICATE)).toBe(AD4M_CONTAINMENT_PREDICATE);
  });

  it('leaves every other predicate alone, the AD4M spelling included', () => {
    expect(toAd4mPredicate('we://response')).toBe('we://response');
    expect(toAd4mPredicate(AD4M_CONTAINMENT_PREDICATE)).toBe(AD4M_CONTAINMENT_PREDICATE);
    expect(toAd4mPredicate(undefined)).toBeUndefined();
  });
});

describe('toAd4mScope', () => {
  it('translates the raw form and the traverse form', () => {
    expect(toAd4mScope({ id: 'c1', predicate: CONTAINMENT_PREDICATE })).toEqual({
      id: 'c1',
      predicate: AD4M_CONTAINMENT_PREDICATE,
    });
    expect(toAd4mScope({ ids: ['a', 'b'], predicate: CONTAINMENT_PREDICATE, transitive: true })).toEqual({
      ids: ['a', 'b'],
      predicate: AD4M_CONTAINMENT_PREDICATE,
      transitive: true,
    });
  });

  it('hands back the same object when there is nothing to translate', () => {
    const other = { id: 'c1', predicate: 'we://response' };
    const model = { model: class {}, id: 'c1' };
    expect(toAd4mScope(other)).toBe(other);
    expect(toAd4mScope(model)).toBe(model);
    expect(toAd4mScope(undefined)).toBeUndefined();
  });
});

describe('installContainmentPredicate', () => {
  /** A stand-in for `Ad4mModel`: a `create` that records what it was called with. */
  function makeModelClass() {
    const seen: unknown[][] = [];
    class FakeModel {
      static create(...args: unknown[]): unknown {
        seen.push(args);
        return this;
      }
    }
    return { FakeModel, seen };
  }

  const neutral = { id: 'channel-1', predicate: CONTAINMENT_PREDICATE };
  const stored = { id: 'channel-1', predicate: AD4M_CONTAINMENT_PREDICATE };

  it('translates the parent of a create, and keeps `this` as the class it was called on', () => {
    const { FakeModel, seen } = makeModelClass();
    installContainmentPredicate(FakeModel as never);
    class Sub extends FakeModel {}

    expect(Sub.create('p', { text: 'hi' }, { parent: neutral, batchId: 'b' })).toBe(Sub);
    expect(seen[0]).toEqual(['p', { text: 'hi' }, { parent: stored, batchId: 'b' }]);
  });

  it.each([
    ['containment first', [installContainmentPredicate, installParentByRelation]],
    ['relations first', [installParentByRelation, installContainmentPredicate]],
  ] as const)(
    'stores containment as has_child however the parent is named, beside the relation translation (%s)',
    (_, installs) => {
      // Both wrap `create`. A relation-named parent resolves to `has_child` itself, so the order they
      // are installed in decides nothing.
      const { FakeModel, seen } = makeModelClass();
      for (const install of installs) install(FakeModel as never);

      FakeModel.create('p', {}, { parent: { id: 'channel-1', relation: 'children', entity: 'CollectionBlock' } });
      FakeModel.create('p', {}, { parent: neutral });
      expect(seen).toEqual([
        ['p', {}, { parent: stored }],
        ['p', {}, { parent: stored }],
      ]);
    },
  );

  it('installs once, however many times it is asked', () => {
    const { FakeModel } = makeModelClass();
    installContainmentPredicate(FakeModel as never);
    const wrapped = FakeModel.create;
    installContainmentPredicate(FakeModel as never);
    expect(FakeModel.create).toBe(wrapped);
  });
});
