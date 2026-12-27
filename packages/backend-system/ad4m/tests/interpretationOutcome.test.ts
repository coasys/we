/**
 * How a pass ended, as the executor says it, reaches the callers that write the pass down.
 *
 * The executor sends `outcome` on the `processed` step of a watched pass and of a one-shot's
 * observe events. A watched pass hands it on in its row; a pressed pass hands it back with the
 * result, next to the prompt and response, because that is where the caller already looks. An event
 * with no outcome is from an executor that predates it, and says nothing.
 */
import { createAd4mInterpretationPort, registerEntity, unregisterEntity } from '@we/backend-ad4m';
import type { InterpretationActivity } from '@we/backend-shared';
import { getEntityTargetClass } from '@we/entities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TaskBlock } from '../src/entities';

beforeAll(() => registerEntity('TaskBlock', TaskBlock as never));
afterAll(() => unregisterEntity('TaskBlock'));

const TASK = getEntityTargetClass(TaskBlock as never) as string;

const event = (over: Record<string, unknown>) => ({
  perspectiveUuid: 'p1',
  processorId: 'watch-1',
  agentDid: 'did:me',
  step: 'processed',
  itemIds: [],
  batchKey: 'batch-1',
  bases: [],
  detail: null,
  llmInput: null,
  llmOutput: null,
  toolName: null,
  toolArgsJson: null,
  toolResult: null,
  ...over,
});

/** A perspective whose one-shot sends `events` (given the pass id it was asked to observe under). */
function perspective(events: (observationId: string) => object[] = () => []) {
  const handlers = new Map<string, Set<(event: unknown) => void>>();
  const emit = (type: string, e: object) => {
    for (const h of handlers.get(type) ?? []) h(e);
  };
  const handle = {
    uuid: 'p1',
    on: (type: string, handler: (event: unknown) => void) => {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type)!.add(handler);
      return () => handlers.get(type)!.delete(handler);
    },
    runInterpretation: (
      _turns: unknown,
      _prefix: unknown,
      _classes: string[],
      options: { observe?: { observationId: string } },
    ) => {
      for (const e of events(options.observe!.observationId)) emit('auto-processor-event', e);
      return Promise.resolve([] as string[]);
    },
    shapes: () => Promise.resolve([{ name: 'TaskBlock', shape: { targetClass: TASK }, hash: '' }]),
    interpretationOverlays: () => Promise.resolve([]),
    get: () => Promise.resolve([]),
    add: () => Promise.resolve(),
    addLinks: () => Promise.resolve(),
  };
  return { handle: handle as never, emit };
}

const turns = [{ speaker: 'did:a', text: 'Nothing to do here', timestamp: '2026-11-03T10:00:00Z' }];
const request = {
  classes: ['TaskBlock'],
  parent: { id: 'call-1', relation: 'children', entity: 'CollectionBlock' },
  provenance: { id: 'call-1', relation: 'extracted', entity: 'CollectionBlock' },
  recognised: { id: 'call-1', relation: 'recognised', entity: 'CollectionBlock' },
};

describe('a pressed pass reports how it ended', () => {
  it.each(['noAnswer', 'doesNotFit', 'nothingNew', 'wrote'])('hands back %s', async (outcome) => {
    const { handle } = perspective((id) => [event({ batchKey: id, processorId: id, outcome })]);
    const result = await createAd4mInterpretationPort(() => 'did:me').interpret(handle, turns, request as never);
    expect(result.outcome).toBe(outcome);
  });

  it('says nothing when the executor sent no outcome', async () => {
    const { handle } = perspective((id) => [event({ batchKey: id, processorId: id, outcome: null })]);
    const result = await createAd4mInterpretationPort(() => 'did:me').interpret(handle, turns, request as never);
    expect(result.outcome).toBeUndefined();
  });

  it('does not carry one pass’s outcome into the next', async () => {
    let outcome: string | null = 'noAnswer';
    const { handle } = perspective((id) => [event({ batchKey: id, processorId: id, outcome })]);
    const port = createAd4mInterpretationPort(() => 'did:me');
    await port.interpret(handle, turns, request as never);
    outcome = null;
    expect((await port.interpret(handle, turns, request as never)).outcome).toBeUndefined();
  });
});

describe('a watched pass reports how it ended', () => {
  it('carries the outcome on the settled row', async () => {
    const p = perspective();
    const port = createAd4mInterpretationPort(() => 'did:me');
    const rows: InterpretationActivity[] = [];
    await port.observe!(p.handle, (row) => rows.push(row));

    p.emit('auto-processor-event', event({ step: 'runningInterpretation' }));
    p.emit('auto-processor-event', event({ outcome: 'doesNotFit' }));

    expect(rows.at(-1)).toEqual(expect.objectContaining({ phase: 'done', outcome: 'doesNotFit' }));
  });

  it('keeps the outcome when a later update settles the same row again', async () => {
    const p = perspective();
    const port = createAd4mInterpretationPort(() => 'did:me');
    const rows: InterpretationActivity[] = [];
    await port.observe!(p.handle, (row) => rows.push(row));

    p.emit('auto-processor-event', event({ outcome: 'noAnswer' }));
    p.emit('auto-processor-neighbourhood-state', {
      perspectiveUuid: 'p1',
      processorId: 'watch-1',
      batchKey: 'batch-1',
      phase: 'finished',
      claimantDid: 'did:me',
    });

    expect(rows.every((row) => row.outcome === 'noAnswer' || row.outcome === undefined)).toBe(true);
    expect(rows.some((row) => row.outcome === 'noAnswer')).toBe(true);
  });
});
