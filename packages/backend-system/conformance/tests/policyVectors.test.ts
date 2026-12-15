/**
 * The policy vectors, run the way any implementation runs them: `runners/policy.mjs` hands each case
 * to a `judge(policy, request, who)`, here WE's (`runners/we-policy.mjs`), and compares the answer by
 * the file's own rule. `node runners/policy.mjs --judge runners/we-policy.mjs` is the same run.
 *
 * The file's inputs are written by hand; `expected` is recorded from WE's evaluator.
 * `UPDATE_POLICY_VECTORS=1` re-records it (then run prettier over the file), so a change to the
 * evaluator shows up as the cases it changed.
 */
import { writeFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  POLICY_VECTORS,
  printPolicyVectors,
  readPolicyVectors,
  recordPolicyVectors,
  runPolicyVectors,
} from '../runners/policy.mjs';
import { judge } from '../runners/we-policy.mjs';

const vectors = readPolicyVectors();

describe('policy vectors', () => {
  it('every case is what WE’s judgement answers', async () => {
    if (process.env.UPDATE_POLICY_VECTORS)
      writeFileSync(POLICY_VECTORS, printPolicyVectors(await recordPolicyVectors(vectors, judge)));
    const failed = (await runPolicyVectors(vectors, judge)).filter((r) => r.difference !== null);
    expect(failed).toEqual([]);
  });

  it('holds one case for every policy, request and writer it names, and no other', () => {
    const made = Object.keys(vectors.policies).flatMap((policy) =>
      Object.keys(vectors.requests).flatMap((request) =>
        Object.keys(vectors.who).map((who) => `${policy} / ${request} / ${who}`),
      ),
    );
    expect(vectors.cases.map((c) => `${c.policy} / ${c.request} / ${c.who}`)).toEqual(made);
  });
});
