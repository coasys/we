/**
 * A vector case's result, as a test asserts it: passes when the runner found no difference under the
 * file's rule, and otherwise fails showing both sides as the rule compares them.
 */
import { expect } from 'vitest';

import { type CompareRule, normalise } from '../runners/compare.mjs';

export interface RunnerResult {
  id: string;
  expected?: unknown;
  actual?: unknown;
  difference?: string | null;
  skipped?: string;
}

export function expectCaseMatches(result: RunnerResult, rule: CompareRule): void {
  if (result.skipped) throw new Error(`${result.id} was not run: ${result.skipped}`);
  if (result.difference === null) return;
  expect(normalise(result.actual, rule), `${result.id} differs at ${result.difference}`).toEqual(
    normalise(result.expected, rule),
  );
  // Equal once normalised, yet the runner found a difference: the comparison itself is wrong.
  throw new Error(`${result.id}: the runner reports a difference at ${result.difference} that the values do not show`);
}
