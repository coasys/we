/**
 * The order a record's reactions were held in on a press, which a template reads as
 * `viewState.reactionOrders` and passes to `signalTypesByUse`.
 *
 * Held by the host rather than remembered by the function, so `signalTypesByUse` stays pure; held
 * until the address changes, so a record looked at again is drawn by use. These are about what
 * holding it has to guarantee; that the space store empties it on the address and on another space
 * is the contract vectors' (`view-state.reaction-orders-leave-with-the-address`).
 */
import { createTestReactivity } from '@we/reactivity/testing';
import { describe, expect, it } from 'vitest';

import { createSignalOrder } from '../src/shared/signalOrder';

function build() {
  const reactivity = createTestReactivity();
  return { reactivity, order: createSignalOrder(reactivity) };
}

describe('the order a record’s reactions were held in', () => {
  it('reads back as held, by record', () => {
    const { order } = build();
    order.hold('post-1', ['like', 'stars', 'vote']);
    order.hold('post-2', ['vote']);
    expect(order.orders()).toEqual({ 'post-1': ['like', 'stars', 'vote'], 'post-2': ['vote'] });
  });

  it('holds the newest order for a record pressed again', () => {
    const { order } = build();
    order.hold('post-1', ['like', 'stars']);
    order.hold('post-1', ['stars', 'like']);
    expect(order.orders()).toEqual({ 'post-1': ['stars', 'like'] });
  });

  it('forgets every order at once', () => {
    const { order } = build();
    order.hold('post-1', ['like']);
    order.hold('post-2', ['vote']);
    order.reset();
    expect(order.orders()).toEqual({});
  });

  it('tells its readers it changed, and says nothing when there was nothing to forget', () => {
    const { reactivity, order } = build();
    let runs = 0;
    const dispose = reactivity.root(() => {
      reactivity.effect(() => {
        order.orders();
        runs++;
      });
    });
    order.hold('post-1', ['like']);
    expect(runs).toBe(2);
    order.reset();
    expect(runs).toBe(3);
    order.reset();
    expect(runs).toBe(3);
    dispose();
  });

  it('ignores what is not a record and a list of ids', () => {
    const { order } = build();
    order.hold('', ['like']);
    order.hold('post-1', 'like' as never);
    order.hold('post-2', ['like', 3 as never]);
    expect(order.orders()).toEqual({ 'post-2': ['like'] });
  });
});
