/**
 * The vocabulary order's recorded vectors — what a second host implements its task states and kinds of
 * involvement against — replayed against the kernel, so a change that alters an answer fails here until
 * the vectors are recorded again (`pnpm --filter @we/app-shell record:kernels`) and the diff is reviewed as
 * the behaviour change it is.
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import * as kernel from '../src/shared/kernels/vocabularyOrder';

const ENTRY_POINTS = { orderTaskStates: kernel.orderTaskStates, orderInvolvementKinds: kernel.orderInvolvementKinds };

const vectors = JSON.parse(
  readFileSync(new URL('../src/shared/kernels/vectors/vocabularyOrder.json', import.meta.url), 'utf8'),
) as { name: string; fn: keyof typeof ENTRY_POINTS; input: never; output: unknown }[];

describe('the vocabulary order kernel', () => {
  it('has vectors for both its entry points, and no two of the same name', () => {
    expect([...new Set(vectors.map((v) => v.fn))].sort()).toEqual(Object.keys(ENTRY_POINTS).sort());
    const names = vectors.map((v) => v.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    expect(JSON.parse(JSON.stringify(ENTRY_POINTS[vector.fn](vector.input)))).toEqual(vector.output);
  });
});

describe('ordering task states', () => {
  it('puts a state the order names before every state it does not, whatever each counts as', () => {
    const { states } = kernel.orderTaskStates({
      states: [
        { id: 'a', slug: 'todo', semantic: 'open' },
        { id: 'b', slug: 'done', semantic: 'done' },
      ],
      order: ['b'],
    });
    expect(states.map((s) => s.slug)).toEqual(['done', 'todo']);
  });

  it('draws the same order whatever order the records arrived in', () => {
    const rows = [
      { id: '2', slug: 'b', semantic: 'active' },
      { id: '1', slug: 'b', semantic: 'active' },
      { id: '3', slug: 'a', semantic: 'active' },
    ];
    const one = kernel.orderTaskStates({ states: rows }).states.map((s) => s.id);
    const two = kernel.orderTaskStates({ states: [...rows].reverse() }).states.map((s) => s.id);
    expect(one).toEqual(['3', '1', '2']);
    expect(two).toEqual(one);
  });
});
