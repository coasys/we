/**
 * The consensus vectors (`vectors/workflows/consensus.json`, recorded from `@we/backend-shared`'s
 * `consensusHolds`) replayed through a backend's workflow port: the role grants made, the votes cast in
 * order, each as its voter, and the record expected to move at the vote the vector names — or never.
 *
 * A case needs several voters, so it runs only where the harness can act as another agent
 * ({@link ConformanceSubject.as}); and a rule beyond a count only where the backend's workflows declare
 * the `consensus` level. Either missing, the case is skipped and says why: a backend with one agent, or
 * one that refuses such a rule on install, has nothing here to get wrong.
 */
import { readFileSync } from 'node:fs';

import { type ConsensusRule, isPlainCount, type VoteValue, type WorkflowDefinition } from '@we/backend-shared';
import { getEntityForDataset } from '@we/entities';
import { describe, expect, it } from 'vitest';

import type { ConformanceHarness, ConformanceSubject } from './index';

export const CONSENSUS_VECTORS_FILE = new URL('../vectors/workflows/consensus.json', import.meta.url);

export interface ConsensusVector {
  id: string;
  about: string;
  rule: ConsensusRule;
  grants: { role: string; agent: string; revoked?: boolean }[];
  votes: { by: string; value: VoteValue }[];
  holds: boolean;
  movesAt: number | null;
}

export function readConsensusVectors(): { about: string; cases: ConsensusVector[] } {
  return JSON.parse(readFileSync(CONSENSUS_VECTORS_FILE, 'utf8')) as { about: string; cases: ConsensusVector[] };
}

/** Every consensus vector's case name, as a harness lists it in `knownGaps`. */
export type ConsensusCase = `workflows.consensus.${string}`;

type Model = { create(d: unknown, data: Record<string, unknown>): Promise<{ id: string }> };

/** Replay one vector: the index of the vote at which the record moved, or null. */
async function replay(subject: ConformanceSubject, vector: ConsensusVector, index: number): Promise<number | null> {
  const workflows = subject.ports.workflows!;
  const as = subject.as!;
  const model = (name: string) => getEntityForDataset(name, subject.dataset) as unknown as Model;
  for (const grant of vector.grants) {
    const made = await model('RoleGrant').create(subject.dataset, { role: grant.role, agent: grant.agent });
    if (grant.revoked) await model('RoleRevocation').create(subject.dataset, { grant: made.id });
  }
  const definition: WorkflowDefinition = {
    name: `Consensus${index}`,
    entities: ['TaskBlock'],
    states: [{ name: 'open' }, { name: 'decided', requires: [{ kind: 'approvals', rule: vector.rule }] }],
    transitions: [{ from: 'open', to: 'decided' }],
  };
  await workflows.install(subject.dataset, definition);
  const task = (await model('TaskBlock').create(subject.dataset, { title: vector.about })).id;
  for (const [at, vote] of vector.votes.entries()) {
    const result = await as(vote.by, () =>
      vote.value === 'accept'
        ? workflows.move(subject.dataset, definition.name, task, 'decided')
        : workflows.vote(subject.dataset, definition.name, task, 'decided', vote.value),
    );
    if (result.outcome === 'moved') return at;
    expect({ at, outcome: result.outcome }).toEqual({ at, outcome: 'waiting' });
  }
  return null;
}

export function describeConsensusVectors(name: string, harness: ConformanceHarness, timeout: number): void {
  const { cases } = readConsensusVectors();
  describe(`backend conformance: ${name} — consensus rules`, () => {
    cases.forEach((vector, index) => {
      const id: ConsensusCase = `workflows.consensus.${vector.id}`;
      const gap = harness.knownGaps?.[id];
      const title = `${id}: ${vector.about}`;
      const run = async (context: { skip: (note?: string) => never }) => {
        const subject = await harness.setup();
        try {
          const workflows = subject.ports.workflows;
          if (!workflows) context.skip('no workflows on this backend');
          if (!subject.as) context.skip('the harness cannot act as another agent');
          if (!isPlainCount(vector.rule) && !workflows.capabilities.requirements.includes('consensus'))
            context.skip('the backend does not declare the consensus level');
          expect(await replay(subject, vector, index)).toBe(vector.movesAt);
        } finally {
          await harness.teardown?.(subject);
        }
      };
      if (gap) it.fails(`${title} (known gap: ${gap})`, run, timeout);
      else it(title, run, timeout);
    });
  });
}
