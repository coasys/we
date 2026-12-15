/**
 * The completion vectors (`vectors/workflows/completion.json`) run on a backend, through
 * `runners/workflows.mjs`: WE's `complete(file, case)` declares the file's record types and registers
 * its operations under their namespace, makes the records, installs a workflow from `open` into a final
 * `done` that calls an operation, then asks each move in order, as its agent, under a flow check
 * refusing `<workflow>.complete` to the agents a case denies it. It answers each ask's outcome, what
 * held a waiting move back, what the operation returned, the records' titles after and where the record
 * ends; the runner compares that with the case.
 *
 * Runs only where the backend's workflows declare the `completion` level; otherwise skipped, and says
 * why — a backend that refuses such a definition on install has nothing here to get wrong. A case with
 * several askers needs the harness to act as another agent ({@link ConformanceSubject.as}).
 */
import {
  type CompletionCall,
  type EntityManifest,
  type MoveResult,
  type OperationDefinition,
  PolicyRefusal,
  type WorkflowDefinition,
} from '@we/backend-shared';
import { getEntityForDataset, registerFlowActionCheck, registerOperations, unregisterOperations } from '@we/entities';
import { describe, it } from 'vitest';

import type { CompletionAnswer, CompletionVectorCase, CompletionVectors } from '../runners/workflows.mjs';
import { COMPLETION_VECTORS, readWorkflowVectors, runCompletionCase } from '../runners/workflows.mjs';
import { expectCaseMatches } from './expectCase';
import type { ConformanceHarness, ConformanceSubject } from './index';
import { installVectorEntities, type VectorEntity } from './operations';

export { COMPLETION_VECTORS };

export function readCompletionVectors(): CompletionVectors {
  return readWorkflowVectors<CompletionVectors>(COMPLETION_VECTORS);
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

/** A move's answer in the contract's terms: its outcome, what held it, what the operation returned. */
function answerOf(result: MoveResult): CompletionAnswer {
  const answer: CompletionAnswer = { outcome: result.outcome };
  if (result.outcome === 'waiting' && result.held)
    answer.held =
      result.held.by === 'policy'
        ? { by: 'policy' }
        : { by: 'operation', error: { class: result.held.error.class, code: result.held.error.code } };
  if (result.outcome === 'moved' && result.completed?.result !== undefined) answer.completed = result.completed.result;
  return answer;
}

/** WE's side of the runner's contract for `completion.json`, on the subject's dataset. */
async function complete(subject: ConformanceSubject, vector: CompletionVectorCase, index: number) {
  const workflows = subject.ports.workflows!;
  const errands = getEntityForDataset('Errand', subject.dataset) as unknown as Model;
  const ids = new Map<string, string>();
  for (const record of vector.records) {
    const made = await errands.create(subject.dataset, { title: record.title });
    ids.set(record.key, made.id);
    for (const key of record.mentions ?? [])
      await errands.addRelation(subject.dataset, made.id, 'mentions', ids.get(key)!);
  }
  const subjectId = ids.get(vector.records.at(-1)!.key)!;
  const definition: WorkflowDefinition = {
    name: `Completion${index}`,
    entities: ['Errand'],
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
  try {
    await workflows.install(subject.dataset, definition);
  } catch {
    return { refusedAtInstall: true as const };
  }

  let acting = subject.agent;
  const deny = new Set(vector.deny ?? []);
  const release = registerFlowActionCheck((action) => {
    if (action.verb === 'complete' && deny.has(acting))
      throw new PolicyRefusal({ reason: 'not-permitted', action: `${action.workflow}.complete` });
  });
  const asks: CompletionAnswer[] = [];
  try {
    for (const ask of vector.asks) {
      const work = () => {
        acting = ask.by;
        return workflows.move(subject.dataset, definition.name, subjectId, 'done');
      };
      const result = ask.by === subject.agent ? await work() : await subject.as!(ask.by, work);
      acting = subject.agent;
      asks.push(answerOf(result));
    }
  } finally {
    release();
  }
  const titles: Record<string, string> = {};
  for (const [key, id] of ids) {
    const [row] = await errands.findAll(subject.dataset, { where: { id } });
    titles[key] = row?.title ?? '';
  }
  const [item] = await new Promise<{ record: string; state: string | null }[]>((resolve) => {
    void workflows
      .watch(subject.dataset, definition.name, (view) => resolve(view.items.filter((i) => i.record === subjectId)))
      .then((stop) => setTimeout(stop));
  });
  return { asks, titles, state: item?.state ?? null };
}

export function describeCompletionVectors(name: string, harness: ConformanceHarness, timeout: number): void {
  const file = readCompletionVectors();
  describe(`backend conformance: ${name} — completions`, () => {
    file.cases.forEach((vector, index) => {
      const id: CompletionCase = `workflows.completion.${vector.id}`;
      const gap = harness.knownGaps?.[id];
      const title = `${id}: ${vector.about}`;
      const run = async (context: { skip: (note?: string) => never }) => {
        const subject = await harness.setup();
        // Its record types with it, as a manifest declares them: what a completion's closed list reads.
        registerOperations(file.namespace, file.operations as Record<string, OperationDefinition>, {
          entities: file.entities as EntityManifest['entities'],
        });
        try {
          const workflows = subject.ports.workflows;
          if (!workflows) context.skip('no workflows on this backend');
          if (!workflows.capabilities.requirements.includes('completion'))
            context.skip('the backend does not declare the completion level');
          if (vector.asks.some((ask) => ask.by !== subject.agent) && !subject.as)
            context.skip('the harness cannot act as another agent');
          await installVectorEntities(subject, file.entities as Record<string, VectorEntity>);
          const result = await runCompletionCase(file, vector, { complete: () => complete(subject, vector, index) });
          if (result.difference !== null) expectCaseMatches({ ...result, id }, file.compare);
        } finally {
          unregisterOperations(file.namespace);
          await harness.teardown?.(subject);
        }
      };
      if (gap) it.fails(`${title} (known gap: ${gap})`, run, timeout);
      else it(title, run, timeout);
    });
  });
}
