/**
 * The task status write kernel: whether a write may set a record's state where the space's states ask
 * for agreement. Replayed from its recorded vectors, the contract a second host's write check keeps.
 */
import { readFileSync } from 'node:fs';

import { describeRefusal } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { taskStatusRefusal, type TaskStatusWriteInput } from '../src/shared/kernels/taskStatusWrite';

const vectors = JSON.parse(
  readFileSync(new URL('../src/shared/kernels/vectors/taskStatusWrite.json', import.meta.url), 'utf8'),
) as { name: string; input: TaskStatusWriteInput; output: ReturnType<typeof taskStatusRefusal> }[];

describe('taskStatusRefusal', () => {
  it('names the state as the community does, in the words the policy says a refusal in', () => {
    const refusal = taskStatusRefusal({
      action: 'TaskBlock.edit',
      kind: 'edit',
      data: { status: 'review' },
      before: { status: 'todo' },
      stateField: 'status',
      workflow: { status: 'enabled', states: [{ slug: 'review', name: 'In review', needsAgreement: true }] },
      agreed: undefined,
    });
    expect(refusal).toEqual({ reason: 'needs-agreement', action: 'TaskBlock.edit', state: 'In review' });
    expect(describeRefusal(refusal!)).toBe('Moving this to In review needs agreement. Ask for the move instead.');
  });
});

describe('the recorded vectors', () => {
  it.each(vectors.map((vector) => [vector.name, vector] as const))('%s', (_name, vector) => {
    expect(taskStatusRefusal(vector.input)).toEqual(vector.output);
  });
});
