/**
 * The completion vectors (`vectors/workflows/completion.json`) replayed through a backend's workflow
 * port: the vectors' operations registered under their namespace, the records made, a workflow from
 * `open` into a final `done` that calls an operation, then each ask in order, as its agent, under a
 * flow check refusing `<workflow>.complete` to the agents a case denies it. Each ask's outcome, what
 * held a waiting move back, what the operation returned, and the records' titles after are compared
 * with the case.
 *
 * Runs only where the backend's workflows declare the `completion` level; otherwise skipped, and says
 * why — a backend that refuses such a definition on install has nothing here to get wrong. A case with
 * several askers needs the harness to act as another agent ({@link ConformanceSubject.as}).
 */
import { readFileSync } from 'node:fs';

import {
  type CompletionCall,
  type MoveResult,
  type OperationDefinition,
  PolicyRefusal,
  type WorkflowDefinition,
} from '@we/backend-shared';
import { getEntityForDataset, registerFlowActionCheck, registerOperations, unregisterOperations } from '@we/entities';
import { describe, expect, it } from 'vitest';

import type { ConformanceHarness, ConformanceSubject } from './index';

export const COMPLETION_VECTORS_FILE = new URL('../vectors/workflows/completion.json', import.meta.url);

export interface CompletionAsk {
  by: string;
  outcome: MoveResult['outcome'];
  /** For a waiting move: what held it back, as far as the case pins it. */
  held?: { by: 'policy' | 'operation'; error?: { class: string; code: string } };
  /** For a move that completed: what the operation returned. */
  completed?: unknown;
}

export interface CompletionVector {
  id: string;
  about: string;
  /** Made in order; `mentions` names earlier records by key. */
  records: { key: string; title: string; mentions?: string[] }[];
  /** A string arg `@key` names the record made under that key. */
  onComplete: CompletionCall;
  count: number;
  /** Agents the policy does not let complete a run. */
  deny?: string[];
  refusedAtInstall?: boolean;
  asks: CompletionAsk[];
  /** Each record's title after the asks, by key. */
  titles?: Record<string, string>;
  /** Where the record stands after the asks. Absent: `done` when an ask moved it. */
  state?: string;
}

export interface CompletionVectors {
  about: string;
  namespace: string;
  operations: Record<string, OperationDefinition>;
  cases: CompletionVector[];
}

export function readCompletionVectors(): CompletionVectors {
  return JSON.parse(readFileSync(COMPLETION_VECTORS_FILE, 'utf8')) as CompletionVectors;
}

/** Every completion vector's case name, as a harness lists it in `knownGaps`. */
export type CompletionCase = `workflows.completion.${string}`;

type Model = {
  create(d: unknown, data: Record<string, unknown>): Promise<{ id: string }>;
  addRelation(d: unknown, id: string, relation: string, target: string): Promise<void>;
  findAll(d: unknown, query?: Record<string, unknown>): Promise<{ id: string; title?: string }[]>;
};

/** Args with every `@key` string replaced by the id of the record made under it. */
function withIds(value: unknown, ids: Map<string, string>): unknown {
  if (typeof value === 'string' && value.startsWith('@')) return ids.get(value.slice(1)) ?? value;
  if (Array.isArray(value)) return value.map((entry) => withIds(entry, ids));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withIds(entry, ids)]));
  return value;
}

async function replay(subject: ConformanceSubject, vector: CompletionVector, index: number): Promise<void> {
  const workflows = subject.ports.workflows!;
  const tasks = getEntityForDataset('TaskBlock', subject.dataset) as unknown as Model;
  const ids = new Map<string, string>();
  for (const record of vector.records) {
    const made = await tasks.create(subject.dataset, { title: record.title });
    ids.set(record.key, made.id);
    for (const key of record.mentions ?? [])
      await tasks.addRelation(subject.dataset, made.id, 'mentions', ids.get(key)!);
  }
  const subjectId = ids.get(vector.records.at(-1)!.key)!;
  const definition: WorkflowDefinition = {
    name: `Completion${index}`,
    entities: ['TaskBlock'],
    states: [
      { name: 'open' },
      {
        name: 'done',
        requires: [{ kind: 'approvals', count: vector.count }],
        onComplete: withIds(vector.onComplete, ids) as CompletionCall,
      },
    ],
    transitions: [{ from: 'open', to: 'done' }],
  };
  if (vector.refusedAtInstall) {
    await expect(workflows.install(subject.dataset, definition)).rejects.toThrow();
    return;
  }
  await workflows.install(subject.dataset, definition);

  let acting = subject.agent;
  const deny = new Set(vector.deny ?? []);
  const release = registerFlowActionCheck((action) => {
    if (action.verb === 'complete' && deny.has(acting))
      throw new PolicyRefusal({ reason: 'not-permitted', action: `${action.workflow}.complete` });
  });
  let moved = false;
  try {
    for (const [at, ask] of vector.asks.entries()) {
      const work = () => {
        acting = ask.by;
        return workflows.move(subject.dataset, definition.name, subjectId, 'done');
      };
      const result = ask.by === subject.agent ? await work() : await subject.as!(ask.by, work);
      acting = subject.agent;
      expect({ at, outcome: result.outcome }).toEqual({ at, outcome: ask.outcome });
      if (result.outcome === 'moved') {
        moved = true;
        if (ask.completed !== undefined) expect(result.completed?.result).toEqual(ask.completed);
      }
      if (ask.held)
        expect({ at, held: result.outcome === 'waiting' ? result.held : undefined }).toMatchObject({
          at,
          held: ask.held,
        });
    }
  } finally {
    release();
  }
  for (const [key, title] of Object.entries(vector.titles ?? {})) {
    const [row] = await tasks.findAll(subject.dataset, { where: { id: ids.get(key)! } });
    expect({ key, title: row?.title }).toEqual({ key, title });
  }
  const expected = vector.state ?? (moved ? 'done' : 'open');
  const [item] = await new Promise<{ record: string; state: string | null }[]>((resolve) => {
    void workflows
      .watch(subject.dataset, definition.name, (view) => resolve(view.items.filter((i) => i.record === subjectId)))
      .then((stop) => setTimeout(stop));
  });
  expect(item?.state ?? null).toBe(expected);
}

export function describeCompletionVectors(name: string, harness: ConformanceHarness, timeout: number): void {
  const vectors = readCompletionVectors();
  describe(`backend conformance: ${name} — completions`, () => {
    vectors.cases.forEach((vector, index) => {
      const id: CompletionCase = `workflows.completion.${vector.id}`;
      const gap = harness.knownGaps?.[id];
      const title = `${id}: ${vector.about}`;
      const run = async (context: { skip: (note?: string) => never }) => {
        const subject = await harness.setup();
        registerOperations(vectors.namespace, vectors.operations);
        try {
          const workflows = subject.ports.workflows;
          if (!workflows) context.skip('no workflows on this backend');
          if (!workflows.capabilities.requirements.includes('completion'))
            context.skip('the backend does not declare the completion level');
          if (vector.asks.some((ask) => ask.by !== subject.agent) && !subject.as)
            context.skip('the harness cannot act as another agent');
          await replay(subject, vector, index);
        } finally {
          unregisterOperations(vectors.namespace);
          await harness.teardown?.(subject);
        }
      };
      if (gap) it.fails(`${title} (known gap: ${gap})`, run, timeout);
      else it(title, run, timeout);
    });
  });
}
