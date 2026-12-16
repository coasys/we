/**
 * The placement a canvas draws, as the placement operations choose it: the shared vectors in
 * `placement-drawn.json`, which the canvas's reader (`resolvePlacement`) is held to as well.
 */
import { readFileSync } from 'node:fs';

import { CORE_FUNCTIONS, evaluateExpression, getFunction, parseExpression } from '@we/expressions';
import { describe, expect, it } from 'vitest';

import { drawnPlacement, epochMillis } from '../src';

interface DrawnCase {
  id: string;
  rows: Record<string, unknown>[];
  drawn: string | null;
}

const file = JSON.parse(
  readFileSync(
    new URL('../../backend-system/conformance/vectors/operations/we-core/placement-drawn.json', import.meta.url),
    'utf8',
  ),
) as { cases: DrawnCase[] };

/** The rows as a step binds them: `updatedAt` read as epoch milliseconds, or no value. */
const bound = (row: Record<string, unknown>) => {
  const { updatedAt, ...rest } = row;
  const at = epochMillis(updatedAt);
  return at === undefined ? rest : { ...rest, updatedAt: at };
};

describe('placement-drawn.json, as the placement operations choose', () => {
  for (const c of file.cases)
    it(c.id, () => {
      const expr = parseExpression(drawnPlacement('rows'));
      const chosen = evaluateExpression(expr, {
        root: (name) =>
          name === 'rows' ? { bound: true, value: c.rows.map(bound) } : { bound: false, value: undefined },
        call: (name, args) =>
          CORE_FUNCTIONS.has(name) ? getFunction(name)!.impl(args, { context: {}, stores: {} }) : undefined,
      }) as { id: string } | undefined;
      expect(chosen?.id ?? null).toBe(c.drawn);
    });
});
