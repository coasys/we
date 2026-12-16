/**
 * Watching a perspective's schemas and workflows for change — what lets a space that is already open
 * see a model or a workflow another member installed.
 *
 * The perspective is a hand-driven stand-in with the shape of the executor's live question: it
 * answers once as the rows are (`initial`), pushes when a test says the rows changed, and records
 * whether it was disposed.
 */
import { SHACLFlow } from '@coasys/ad4m';
import { describe, expect, it, vi } from 'vitest';

import { RDF_TYPE } from '../src/iris';
import { predicateQuestion, WATCHED_SCHEMA_PREDICATES, watchQuestions, watchSchemaLinks } from '../src/schemaWatch';
import { createAd4mWorkflowPort, WATCHED_DEFINITION_PREDICATES } from '../src/workflowPort';

type Snapshot = { status: 'ready' | 'failed'; initial: boolean };

function perspectiveOf(options: { failAt?: number } = {}) {
  const questions: string[] = [];
  const listeners: ((snapshot: Snapshot) => void)[] = [];
  const disposed: number[] = [];
  const perspective = {
    liveSparql(question: string) {
      const index = questions.push(question) - 1;
      const first =
        options.failAt === index ? Promise.reject(new Error('executor unreachable')) : Promise.resolve(undefined);
      first.catch(() => undefined);
      return {
        first,
        subscribe(listener: (snapshot: Snapshot) => void) {
          listeners[index] = listener;
          // Opened: the rows as they are.
          listener({ status: 'ready', initial: true });
          return () => {};
        },
        dispose: () => void disposed.push(index),
      };
    },
  };
  return {
    perspective: perspective as never,
    questions,
    disposed,
    /** The rows of question `index` changed. */
    change: (index: number) => listeners[index]!({ status: 'ready', initial: false }),
    fail: (index: number) => listeners[index]!({ status: 'failed', initial: false }),
  };
}

describe('watching a perspective’s schemas', () => {
  it('asks one question per predicate an install writes, and the shapes themselves', async () => {
    const fake = perspectiveOf();
    const stop = await watchSchemaLinks(fake.perspective, vi.fn());

    expect(fake.questions).toHaveLength(WATCHED_SCHEMA_PREDICATES.length + 1);
    for (const predicate of WATCHED_SCHEMA_PREDICATES) {
      expect(fake.questions).toContain(predicateQuestion(predicate));
    }
    stop();
  });

  it('says nothing for the rows as they are at open, and calls for a read when any change', async () => {
    const fake = perspectiveOf();
    const onChange = vi.fn();
    const stop = await watchSchemaLinks(fake.perspective, onChange);
    expect(onChange).not.toHaveBeenCalled();

    fake.change(0);
    fake.change(3);

    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
  });

  it('does not call for a read on an answer that failed', async () => {
    const fake = perspectiveOf();
    const onChange = vi.fn();
    const stop = await watchSchemaLinks(fake.perspective, onChange);

    fake.fail(1);

    expect(onChange).not.toHaveBeenCalled();
    stop();
  });

  it('lets go of every question when stopped, and hears nothing after', async () => {
    const fake = perspectiveOf();
    const onChange = vi.fn();
    const stop = await watchSchemaLinks(fake.perspective, onChange);

    stop();
    fake.change(0);

    expect(fake.disposed.sort((a, b) => a - b)).toEqual(fake.questions.map((_, i) => i));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('lets go of the questions that opened when one cannot', async () => {
    const fake = perspectiveOf({ failAt: 2 });

    await expect(watchQuestions(fake.perspective, ['a', 'b', 'c', 'd'], vi.fn())).rejects.toThrow(
      'executor unreachable',
    );

    expect(fake.disposed.sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
  });
});

describe('watching a perspective’s workflows', () => {
  it('asks for a read when the register of flows, a state or a transition changes', async () => {
    const fake = perspectiveOf();
    const onChange = vi.fn();

    const stop = await createAd4mWorkflowPort().watchDefinitions!(fake.perspective, onChange);
    expect(fake.questions).toHaveLength(WATCHED_DEFINITION_PREDICATES.length);
    expect(onChange).not.toHaveBeenCalled();

    fake.change(fake.questions.indexOf(predicateQuestion('ad4m://hasState')));

    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    expect(fake.disposed).toHaveLength(WATCHED_DEFINITION_PREDICATES.length);
  });

  // An edit of one value inside a definition — a transition's rule — writes none of the register, state
  // or transition predicates, only its own.
  it('asks for a read when only a rule inside a definition changed', async () => {
    const fake = perspectiveOf();
    const onChange = vi.fn();
    const stop = await createAd4mWorkflowPort().watchDefinitions!(fake.perspective, onChange);

    const index = fake.questions.indexOf(predicateQuestion('ad4m://consensusRule'));
    expect(index).toBeGreaterThanOrEqual(0);
    fake.change(index);

    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
  });

  // The list is the engine's, so it cannot drift from what a definition is stored with: every predicate
  // a flow with states, transitions, rules, actions and context writes is watched (but rdf:type).
  it('watches every predicate a definition is written with', () => {
    const flow = new SHACLFlow('Review', 'we://flow/');
    flow.interpretationHint = 'hint';
    flow.inputTypes = ['we://in'];
    flow.outputTypes = ['we://out'];
    flow.creationHint = 'created';
    flow.context = [{ className: 'Task' }];
    flow.consensusRule = { n: 2 };
    flow.addState({
      name: 'draft',
      value: 0,
      interpretationHint: 'state hint',
      requires: [{ className: 'Task' }],
      semanticCheck: 'check',
      consensusRule: { n: 1 },
    });
    flow.addState({ name: 'done', value: 1 });
    flow.addTransition({
      actionName: 'finish',
      fromState: 'draft',
      toState: 'done',
      actions: [{ action: 'addLink', source: 'this', predicate: 'p://q', target: 'x' }],
    });

    const written = new Set(flow.toLinks().map((link) => link.predicate));
    expect(written.size).toBeGreaterThan(10);
    for (const predicate of written) {
      if (predicate === RDF_TYPE) continue;
      expect(WATCHED_DEFINITION_PREDICATES, predicate).toContain(predicate);
    }
    expect(WATCHED_DEFINITION_PREDICATES).not.toContain(RDF_TYPE);
  });

  // The port keeps a definition for a few seconds; a change another member made inside them must not
  // be answered from it, or the store reloads the old flow and nothing reads it again.
  it('reads a flow afresh when it changed within the seconds a read of it is kept', async () => {
    const fake = perspectiveOf();
    let steps = ['draft'];
    const getFlow = vi.fn(async () => ({ flowUri: 'we://flow/reviewFlow', steps: [...steps] }));
    Object.assign(fake.perspective as object, { getFlow });
    const port = createAd4mWorkflowPort();
    const seen: unknown[] = [];
    const reread = vi.fn(async () => {
      seen.push(await port.read(fake.perspective, 'review').catch((e: Error) => e.message));
    });

    await port.watchDefinitions!(fake.perspective, () => void reread());
    await port.read(fake.perspective, 'review').catch(() => undefined);
    expect(getFlow).toHaveBeenCalledTimes(1);

    steps = ['draft', 'published'];
    fake.change(2);
    await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(1));

    expect(getFlow).toHaveBeenCalledTimes(2);
  });
});
