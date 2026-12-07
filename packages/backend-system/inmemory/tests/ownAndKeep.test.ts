/**
 * A delete limited to the invoker's own records, and a setRelation that keeps what it leaves out —
 * the two step options that let a reaction be taken back, and a column reordered, without the
 * operation counting as destructive.
 */
import { effectSummary, getEntity, registerOperations, runOperation, unregisterOperations } from '@we/entities';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createInMemoryBackendPorts } from '../src/lifecycle';

const ME = 'did:test:me';
const OTHER = 'did:test:other';

type Row = { id: string; [field: string]: unknown };
const model = (name: string) =>
  getEntity(name) as unknown as {
    create(d: unknown, data: Record<string, unknown>, o?: Record<string, unknown>): Promise<Row>;
    findAll(d: unknown, q?: Record<string, unknown>): Promise<Row[]>;
  };

const OPERATIONS = {
  takeBack: {
    description: 'Deletes a reaction, if it is the invoker’s.',
    params: { id: { type: 'string', required: true } },
    steps: [{ delete: { entity: 'Signal', id: { $: 'id' }, own: true } }],
  },
  takeOff: {
    description: 'Deletes an involvement, if it is about the invoker.',
    params: { id: { type: 'string', required: true } },
    steps: [{ delete: { entity: 'Involvement', id: { $: 'id' }, own: 'agent' } }],
  },
  orderKept: {
    description: 'Orders a board’s children, keeping the rest.',
    params: { board: { type: 'string', required: true }, ids: { type: 'list', required: true } },
    steps: [
      {
        setRelation: {
          entity: 'CollectionBlock',
          id: { $: 'board' },
          relation: 'children',
          targets: { $: 'ids' },
          keep: true,
        },
      },
    ],
  },
} as const;

let dataset: unknown;
let author = ME;

beforeEach(async () => {
  author = ME;
  const ports = createInMemoryBackendPorts(
    { selfId: () => author },
    { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-own', name: 'Own' }] },
  );
  dataset = (await ports.lifecycle.get('ds-own'))!.handle;
  registerOperations('demo', OPERATIONS as never);
});
afterEach(() => unregisterOperations('demo'));

describe('a delete of the invoker’s own record', () => {
  it('deletes a record the invoker made, and refuses one somebody else made', async () => {
    const mine = await model('Signal').create(dataset, { signalTypeId: 'like', value: 1 });
    author = OTHER;
    const theirs = await model('Signal').create(dataset, { signalTypeId: 'like', value: 1 });
    author = ME;
    await runOperation('demo.takeBack', { id: mine.id }, { dataset, invoker: ME });
    await expect(runOperation('demo.takeBack', { id: theirs.id }, { dataset, invoker: ME })).rejects.toMatchObject({
      class: 'precondition',
      code: 'notOwn',
    });
    expect((await model('Signal').findAll(dataset)).map((r) => r.id)).toEqual([theirs.id]);
  });

  it('takes the invoker off a record somebody else put them on, and nobody else', async () => {
    await model('InvolvementType').create(dataset, { name: 'Assignee', slug: 'assignee' });
    // Somebody else assigns the invoker, and themself.
    author = OTHER;
    await model('Involvement').create(dataset, { agent: ME, kind: 'assignee', node: 'urn:example:task' });
    const theirs = await model('Involvement').create(dataset, {
      agent: OTHER,
      kind: 'assignee',
      node: 'urn:example:task',
    });
    author = ME;
    await runOperation(
      'core.setOwnInvolvement',
      { node: 'urn:example:task', kind: 'assignee', on: false },
      { dataset, invoker: ME },
    );
    expect((await model('Involvement').findAll(dataset)).map((r) => r.id)).toEqual([theirs.id]);
    await expect(runOperation('demo.takeOff', { id: theirs.id }, { dataset, invoker: ME })).rejects.toMatchObject({
      class: 'precondition',
      code: 'notOwn',
    });
    expect(effectSummary(OPERATIONS.takeOff as never)).toMatchObject({ destructive: false });
  });

  it('counts a record written under any of the invoker’s DIDs as theirs, and nobody else’s', async () => {
    const PHONE = 'did:test:my-phone';
    author = PHONE;
    const fromPhone = await model('Signal').create(dataset, { signalTypeId: 'like', value: 1 });
    author = OTHER;
    const theirs = await model('Signal').create(dataset, { signalTypeId: 'like', value: 1 });
    author = ME;
    const invokerDids = [ME, PHONE, 'did:test:person'];
    await runOperation('demo.takeBack', { id: fromPhone.id }, { dataset, invoker: ME, invokerDids });
    await expect(
      runOperation('demo.takeBack', { id: theirs.id }, { dataset, invoker: ME, invokerDids }),
    ).rejects.toMatchObject({ class: 'precondition', code: 'notOwn' });
    expect((await model('Signal').findAll(dataset)).map((r) => r.id)).toEqual([theirs.id]);
  });

  it('refuses a list of the invoker’s DIDs holding anything but DIDs', async () => {
    const mine = await model('Signal').create(dataset, { signalTypeId: 'like', value: 1 });
    await expect(
      runOperation('demo.takeBack', { id: mine.id }, { dataset, invoker: ME, invokerDids: [ME, ''] }),
    ).rejects.toMatchObject({ class: 'static', code: 'malformed' });
  });

  it('is not destructive, and an ordering that keeps its members is not either', () => {
    expect(effectSummary(OPERATIONS.takeBack as never)).toMatchObject({
      entities: { Signal: ['deleteOwn'] },
      destructive: false,
    });
    expect(effectSummary(OPERATIONS.orderKept as never)).toMatchObject({
      entities: { CollectionBlock: ['add:children'] },
      destructive: false,
    });
  });
});

describe('a setRelation that keeps', () => {
  it('puts the named members first and the rest after them, in their order', async () => {
    const [a, b, c] = await Promise.all(
      ['a', 'b', 'c'].map((title) => model('CollectionBlock').create(dataset, { kind: 'card', title })),
    );
    const board = await model('CollectionBlock').create(dataset, { kind: 'board', children: [a.id, b.id, c.id] });
    await runOperation('demo.orderKept', { board: board.id, ids: [c.id, a.id] }, { dataset, invoker: ME });
    const [read] = await model('CollectionBlock').findAll(dataset, { where: { id: board.id } });
    expect(read.children).toEqual([c.id, a.id, b.id]);
  });
});
