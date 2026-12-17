/**
 * Invoking an operation that needs agreement, through the host's one way to run an operation: nothing
 * is written or drawn, a run of the workflow it is short for is opened with the args kept, and the
 * call answers a `pending` outcome. Once the agreement holds, the operation runs with those args.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { type WorkflowPort } from '@we/backend-shared';
import { getEntity, isOperationError, registerOperations, runOperation, unregisterOperations } from '@we/entities';
import { isOutcome } from '@we/schema-shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createOperations } from '../src/shared/invokeOperation';

const ANN = 'did:test:ann';
const BOB = 'did:test:bob';

type Row = { id: string; title?: string };
const tasks = () =>
  getEntity('TaskBlock') as unknown as {
    create(d: unknown, f: object): Promise<Row>;
    findAll(d: unknown, q?: object): Promise<Row[]>;
  };

beforeAll(() =>
  registerOperations('agree-test', {
    retitle: {
      description: 'Rename a task once two agree.',
      params: { task: { type: 'string', required: true }, title: { type: 'string', required: true } },
      steps: [{ update: { entity: 'TaskBlock', id: { $: 'task' }, fields: { title: { $: 'title' } } } }],
      returns: { $: 'title' },
      agreement: { count: 2, on: { param: 'task', entity: 'TaskBlock' } },
    },
  }),
);
afterAll(() => unregisterOperations('agree-test'));

let self = ANN;
let dataset: unknown;
let workflows: WorkflowPort;
let task: Row;
const opened: string[] = [];
const operations = createOperations(undefined, undefined, () => ({ did: self, dids: [self] }), {
  port: () => workflows,
  opened: (workflow) => opened.push(workflow),
});

beforeEach(async () => {
  self = ANN;
  opened.length = 0;
  const ports = createInMemoryBackendPorts(
    { selfId: () => self },
    { agent: { id: ANN, unlocked: true }, datasets: [{ id: 'ds-agree', name: 'Agree' }] },
  );
  dataset = (await ports.lifecycle.get('ds-agree'))!.handle;
  workflows = ports.workflows!;
  task = await tasks().create(dataset, { title: 'Ship it' });
});

const titleNow = async () => (await tasks().findAll(dataset, { where: { id: task.id } }))[0]?.title;

describe('invoking an operation that needs agreement', () => {
  it('writes nothing and answers pending, with the run; the agreement runs it with the args kept', async () => {
    const answer = await operations.invoke('agree-test.retitle', { task: task.id, title: 'Shipped' }, { dataset });
    expect(isOutcome(answer)).toBe(true);
    expect(answer).toMatchObject({
      status: 'pending',
      why: 'approvals',
      workflow: 'agreeTestRetitle',
      approvers: [ANN],
      rule: { atLeast: 2 },
    });
    expect(opened).toEqual(['agreeTestRetitle']);
    expect(operations.predictions.for(dataset)).toEqual([]);
    expect(await titleNow()).toBe('Ship it');

    const run = (answer as { run: string }).run;
    self = BOB;
    expect(await workflows.move(dataset, 'agreeTestRetitle', run, 'agreed')).toMatchObject({
      outcome: 'moved',
      completed: { call: 'agree-test.retitle', result: 'Shipped' },
    });
    expect(await titleNow()).toBe('Shipped');
  });

  it('refuses args the operation would refuse, opening nothing', async () => {
    await expect(operations.invoke('agree-test.retitle', { task: task.id }, { dataset })).rejects.toMatchObject({
      code: 'badArgs',
    });
    expect((await workflows.list(dataset)).find((w) => w.name === 'agreeTestRetitle')).toBeUndefined();
  });

  it('draws nothing for a preview', async () => {
    expect(
      await operations.invoke(
        'agree-test.retitle',
        { task: task.id, title: 'Maybe' },
        { dataset, preview: { key: 'k' }, previews: operations.previewLayer() },
      ),
    ).toBeUndefined();
    expect((await workflows.list(dataset)).find((w) => w.name === 'agreeTestRetitle')).toBeUndefined();
  });

  it('is never run straight, by a call or by another operation', async () => {
    const error = await runOperation(
      'agree-test.retitle',
      { task: task.id, title: 'Sneaked' },
      { dataset, invoker: ANN },
    ).catch((e: unknown) => e);
    expect(isOperationError(error) && error.code).toBe('needsAgreement');
    expect(await titleNow()).toBe('Ship it');
  });
});
