import { describe, expect, it } from 'vitest';

import { agreementProblems, agreementWorkflow, agreementWorkflowName } from './agreement';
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
