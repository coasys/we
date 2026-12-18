import { describe, expect, it } from 'vitest';

import { agreementCovered, agreementProblems, agreementWorkflow, agreementWorkflowName, ruleCovers } from './agreement';
import type { ConsensusRule } from './consensus';
import type { OperationDefinition } from './manifest';
import { validateWorkflowDefinition, type WorkflowCapabilities } from './workflows';

const VOTE: OperationDefinition = {
  description: 'Vote in a poll.',
  params: { poll: { type: 'string', required: true }, option: { type: 'string', required: true } },
  steps: [{ create: { entity: 'PollVote', fields: { option: { $: 'option' } } } }],
  agreement: { count: 2, from: { role: 'member' }, on: { param: 'poll', entity: 'Poll' } },
};

const ENGINE: WorkflowCapabilities = {
  requirements: ['approvals', 'evidence', 'consensus', 'completion', 'runs'],
  enforcement: 'server',
  sealedEvidence: false,
  contention: 'first',
};

describe('an operation needing agreement, as the workflow it is short for', () => {
  it('is named by its qualified name, each word after the first capitalised', () => {
    expect(agreementWorkflowName('polls.castVote')).toBe('pollsCastVote');
    expect(agreementWorkflowName('my-app.close_poll')).toBe('myAppClosePoll');
  });

  it('is one step from proposed into a final agreed that takes the agreement and calls it with the run’s params', () => {
    const definition = agreementWorkflow('polls.vote', VOTE)!;
    expect(definition).toEqual({
      name: 'pollsVote',
      entities: ['Poll'],
      operation: 'polls.vote',
      states: [
        { name: 'proposed' },
        {
          name: 'agreed',
          requires: [{ kind: 'approvals', rule: { atLeast: 2, of: { role: 'member' } } }],
          onComplete: {
            call: 'polls.vote',
            args: { poll: { $: 'receipt.params.poll' }, option: { $: 'receipt.params.option' } },
          },
        },
      ],
      transitions: [{ from: 'proposed', to: 'agreed' }],
      hint: 'Vote in a poll.',
    });
    expect(validateWorkflowDefinition(definition, ENGINE)).toEqual([]);
    expect(validateWorkflowDefinition(definition, { ...ENGINE, requirements: ['approvals', 'completion'] })).toEqual([
      '"pollsVote" opens a run for each invocation of an operation needing agreement, which this backend cannot do.',
    ]);
    expect(agreementWorkflow('polls.vote', { ...VOTE, agreement: undefined })).toBeUndefined();
  });

  it('says what is wrong with an agreement', () => {
    expect(agreementProblems(VOTE, 'polls.vote')).toEqual([]);
    expect(
      agreementProblems({ ...VOTE, agreement: { count: 0, on: { param: 'nope', entity: 'Poll' } } }, 'polls.vote'),
    ).toEqual([
      'polls.vote asks for the agreement of 0; it must be a whole number, at least 1.',
      'polls.vote is on the record its param "nope" names, and declares no such param.',
    ]);
    expect(agreementProblems({ ...VOTE, agreement: { count: 2, rule: { majority: true } } }, 'polls.vote')).toEqual([
      'polls.vote asks for agreement by both a count and a rule; a rule says who counts and how many.',
    ]);
  });
});

describe('ruleCovers', () => {
  const lead = { role: 'lead' };
  const yes: [string, ConsensusRule, ConsensusRule][] = [
    ['the same count', { atLeast: 3 }, { atLeast: 3 }],
    ['a higher count', { atLeast: 4 }, { atLeast: 3 }],
    ['a count of some for a count of anybody', { atLeast: 3, of: lead }, { atLeast: 3, of: 'members' }],
    ['any rule for one ask', { noVeto: true }, { atLeast: 1 }],
    ['one part of an allOf', { allOf: [{ atLeast: 3 }, { noVeto: true }] }, { atLeast: 2 }],
    ['every part of an asked allOf', { allOf: [{ atLeast: 3 }, { noVeto: true }] }, { allOf: [{ noVeto: true }] }],
    ['every branch of an anyOf', { anyOf: [{ atLeast: 3 }, { atLeast: 2, of: lead }] }, { atLeast: 2 }],
    ['one branch of an asked anyOf', { atLeast: 2, of: lead }, { anyOf: [{ atLeast: 5 }, { atLeast: 1, of: lead }] }],
    ['everybody for a share', { every: true, of: lead }, { ratio: 0.5, of: lead }],
    ['a larger share', { ratio: 0.75, of: lead }, { ratio: 0.5, of: lead }],
  ];
  it.each(yes)('%s', (_name, rule, asked) => expect(ruleCovers(rule, asked)).toBe(true));

  const no: [string, ConsensusRule, ConsensusRule][] = [
    ['a lower count', { atLeast: 2 }, { atLeast: 3 }],
    ['anybody for a role', { atLeast: 3 }, { atLeast: 1, of: lead }],
    ['another role', { atLeast: 3, of: { role: 'cook' } }, { atLeast: 1, of: lead }],
    ['a branch of an anyOf that asks less', { anyOf: [{ atLeast: 3 }, { atLeast: 1 }] }, { atLeast: 3 }],
    ['everybody, who may be nobody, for a count', { every: true, of: lead }, { atLeast: 1, of: lead }],
    ['a count for no veto', { atLeast: 3 }, { noVeto: true }],
  ];
  it.each(no)('not %s', (_name, rule, asked) => expect(ruleCovers(rule, asked)).toBe(false));

  it('a rule that is not one, or none, covers no operation needing agreement', () => {
    expect(agreementCovered(VOTE, undefined)).toBe(false);
    expect(agreementCovered(VOTE, 'two' as never)).toBe(false);
    expect(agreementCovered({ ...VOTE, agreement: undefined }, undefined)).toBe(true);
  });
});
