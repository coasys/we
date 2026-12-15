/**
 * The consensus vectors, run the way any implementation runs them: `runners/workflows.mjs` replays each
 * case's votes, asking a `holds(rule, grants, votes)` after each accept, here WE's
 * (`runners/we-workflows.mjs`), and compares `{ holds, movesAt }` by the file's own rule.
 * `node runners/workflows.mjs --implementation runners/we-workflows.mjs` is the same run.
 *
 * The file's inputs are written by hand; `holds` and `movesAt` are recorded from WE's rule.
 * `UPDATE_CONSENSUS_VECTORS=1` re-records them (then run prettier over the file). The backend suite
 * replays the same votes through each engine (`workflows.consensus.*`).
 */
import { writeFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { holds } from '../runners/we-workflows.mjs';
import {
  CONSENSUS_VECTORS,
  type ConsensusVectors,
  readWorkflowVectors,
  recordConsensusVectors,
  runConsensusCase,
} from '../runners/workflows.mjs';

const file = readWorkflowVectors<ConsensusVectors>(CONSENSUS_VECTORS);

describe('consensus vectors', () => {
  it('every case is what WE’s rule answers', async () => {
    if (process.env.UPDATE_CONSENSUS_VECTORS)
      writeFileSync(CONSENSUS_VECTORS, `${JSON.stringify(await recordConsensusVectors(file, holds), null, 2)}\n`);
    const failed = [];
    for (const c of file.cases) {
      const result = await runConsensusCase(file, c, { holds });
      if (result.difference !== null) failed.push(result);
    }
    expect(failed).toEqual([]);
  });

  it('reaches every form, a tie, zero holders and a revoked holder', () => {
    const forms = new Set<string>();
    const walk = (rule: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(rule)) {
        forms.add(key);
        if (key === 'allOf' || key === 'anyOf') (value as Record<string, unknown>[]).forEach(walk);
      }
    };
    file.cases.forEach((c) => walk(c.rule));
    expect([...forms].sort()).toEqual(['allOf', 'anyOf', 'atLeast', 'every', 'majority', 'noVeto', 'of', 'ratio']);
    expect(file.cases.map((c) => c.id)).toEqual(expect.arrayContaining(['majority-tie', 'every-no-holders']));
    expect(file.cases.filter((c) => c.grants.some((g) => g.revoked)).length).toBeGreaterThan(1);
    // A vote is on a move somebody asked for, so every case starts with an ask.
    expect(file.cases.filter((c) => c.votes[0]?.value !== 'accept').map((c) => c.id)).toEqual([]);
    // Some move and some never do.
    expect(file.cases.some((c) => c.movesAt === null)).toBe(true);
    expect(file.cases.some((c) => c.movesAt !== null)).toBe(true);
  });
});
