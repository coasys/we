/**
 * The agreement vectors (`vectors/workflows/agreement.json`) run on a backend, through
 * `runners/workflows.mjs`: WE's `invoke(file, case)` declares the file's record types and registers its
 * operations under their namespace, makes the records, then takes each step as its agent — an
 * invocation through `invokeWithAgreement` (what the host's `invoke` calls for an operation needing
 * agreement), an ask, a vote against or a withdrawal on a run by number. It answers each step and every
 * Errand's title after; the runner compares that with the case.
 *
 * Runs only where the backend's workflows declare the `runs` level; otherwise skipped, and says why —
 * a backend that refuses such an operation's workflow on install has nothing here to get wrong.
 */
import { type EntityManifest, type MoveResult, type OperationDefinition } from '@we/backend-shared';
import {
  getEntityForDataset,
  invokeWithAgreement,
  isOperationError,
  registerOperations,
  unregisterOperations,
} from '@we/entities';
import { describe, it } from 'vitest';

import type { AgreementStep, AgreementVectorCase, AgreementVectors } from '../runners/workflows.mjs';
import { AGREEMENT_VECTORS, readWorkflowVectors, runAgreementCase } from '../runners/workflows.mjs';
import { expectCaseMatches } from './expectCase';
import type { ConformanceHarness, ConformanceSubject } from './index';
import { installVectorEntities, type VectorEntity } from './operations';

export { AGREEMENT_VECTORS };

export function readAgreementVectors(): AgreementVectors {
  return readWorkflowVectors<AgreementVectors>(AGREEMENT_VECTORS);
}

/** Every agreement vector's case name, as a harness lists it in `knownGaps`. */
export type AgreementCase = `workflows.agreement.${string}`;

type Model = {
  create(d: unknown, data: Record<string, unknown>): Promise<{ id: string }>;
  findAll(d: unknown, query?: Record<string, unknown>): Promise<{ id: string; title?: string }[]>;
};

/** Args with every `@key` string replaced by the id of the record made under it. */
function withIds(value: unknown, ids: Map<string, string>): unknown {
  if (typeof value === 'string' && value.startsWith('@')) return ids.get(value.slice(1)) ?? value;
  if (value && typeof value === 'object' && !Array.isArray(value))
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withIds(entry, ids)]));
  return value;
}

/** An ask's or a vote's answer in the contract's terms. */
function moveAnswer(result: MoveResult): Record<string, unknown> {
  const answer: Record<string, unknown> = { outcome: result.outcome };
  if (result.outcome === 'waiting') answer.approvers = result.approvers;
  if (result.outcome === 'refused') answer.why = result.reason;
  if (result.outcome === 'moved' && result.completed) answer.completed = result.completed.result ?? null;
  return answer;
}

/** WE's side of the runner's contract for `agreement.json`, on the subject's dataset. */
async function invoke(subject: ConformanceSubject, file: AgreementVectors, vector: AgreementVectorCase) {
  const workflows = subject.ports.workflows!;
  const errands = getEntityForDataset('Errand', subject.dataset) as unknown as Model;
  const ids = new Map<string, string>();
  for (const record of vector.records)
    ids.set(record.key, (await errands.create(subject.dataset, { title: record.title })).id);

  // Each run the case's invocations open, by number, with the workflow it is a run of.
  const runs: { run: string; workflow: string }[] = [];
  const take = async (step: AgreementStep): Promise<unknown> => {
    if ('invoke' in step) {
      try {
        const answer = await invokeWithAgreement({
          port: workflows,
          dataset: subject.dataset,
          name: `${file.namespace}.${step.invoke}`,
          args: withIds(step.args, ids) as Record<string, unknown>,
        });
        if (answer.status === 'done') return { status: 'done', value: answer.value ?? null };
        if (answer.status === 'refused') return { status: 'refused', why: answer.why };
        runs.push({ run: answer.run, workflow: answer.workflow });
        return { status: 'pending', why: answer.why, run: runs.length - 1, approvers: answer.approvers };
      } catch (error) {
        if (isOperationError(error)) return { status: 'refused', why: error.code };
        throw error;
      }
    }
    const number = 'agree' in step ? step.agree : 'reject' in step ? step.reject : step.withdraw;
    const { run, workflow } = runs[number];
    if ('withdraw' in step) return { withdrawn: await workflows.withdraw(subject.dataset, workflow, run) };
    const result =
      'agree' in step
        ? await workflows.move(subject.dataset, workflow, run, 'agreed')
        : await workflows.vote(subject.dataset, workflow, run, 'agreed', 'reject');
    return moveAnswer(result);
  };
  const steps: unknown[] = [];
  for (const step of vector.steps)
    steps.push(step.by === subject.agent ? await take(step) : await subject.as!(step.by, () => take(step)));
  const titles = (await errands.findAll(subject.dataset)).map((row) => row.title ?? '');
  return { steps, titles };
}

export function describeAgreementVectors(name: string, harness: ConformanceHarness, timeout: number): void {
  const file = readAgreementVectors();
  describe(`backend conformance: ${name} — operations needing agreement`, () => {
    for (const vector of file.cases) {
      const id: AgreementCase = `workflows.agreement.${vector.id}`;
      const gap = harness.knownGaps?.[id];
      const title = `${id}: ${vector.about}`;
      const run = async (context: { skip: (note?: string) => never }) => {
        const subject = await harness.setup();
        registerOperations(file.namespace, file.operations as Record<string, OperationDefinition>, {
          entities: file.entities as EntityManifest['entities'],
        });
        try {
          const workflows = subject.ports.workflows;
          if (!workflows) context.skip('no workflows on this backend');
          if (!workflows.capabilities.requirements.includes('runs'))
            context.skip('the backend does not declare the runs level');
          if (vector.steps.some((step) => step.by !== subject.agent) && !subject.as)
            context.skip('the harness cannot act as another agent');
          await installVectorEntities(subject, file.entities as Record<string, VectorEntity>);
          const result = await runAgreementCase(file, vector, { invoke: () => invoke(subject, file, vector) });
          if (result.difference !== null) expectCaseMatches({ ...result, id }, file.compare);
        } finally {
          unregisterOperations(file.namespace);
          await harness.teardown?.(subject);
        }
      };
      if (gap) it.fails(`${title} (known gap: ${gap})`, run, timeout);
      else it(title, run, timeout);
    }
  });
}
