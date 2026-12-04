/**
 * The space order kernel's recorded vectors — what a second host orders its list of spaces against —
 * replayed against the kernel, so a change that alters an answer fails here until the vectors are
 * recorded again (`pnpm --filter @we/app-shell record:kernels`) and the diff is reviewed as the
 * behaviour change it is.
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { inStoredOrder, spaceOrder, type SpaceOrderInput, type SpaceOrderRow } from '../src/shared/kernels/spaceOrder';

const vectors = JSON.parse(
  readFileSync(new URL('../src/shared/kernels/vectors/spaceOrder.json', import.meta.url), 'utf8'),
) as { name: string; input: SpaceOrderInput; output: SpaceOrderRow[] }[];

describe('the space order kernel', () => {
  it('has vectors, and no two of the same name', () => {
    expect(vectors.length).toBeGreaterThan(0);
    const names = vectors.map((v) => v.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    expect(spaceOrder(vector.input)).toEqual(vector.output);
  });

  it('keeps whatever it orders, as it was given', () => {
    const items = [{ id: 'a', extra: 1 }, { id: 'b' }];
    const ordered = inStoredOrder(items, ['b']);
    expect(ordered).toEqual([{ id: 'b' }, { id: 'a', extra: 1 }]);
    expect(ordered[1]).toBe(items[0]);
  });
});
