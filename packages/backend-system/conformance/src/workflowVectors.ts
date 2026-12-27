/**
 * The workflow vectors (`vectors/workflows/workflows.json`), run on a backend.
 *
 * Each case is a sequence of steps on one fresh dataset. `runners/workflows.mjs` hands the steps one at
 * a time to `open(file, case).step(step)` and compares each answer by the file's own rule; here `open`
 * is WE's, made of the backend's workflow port and its models, and nothing else of WE's. So the cases
 * every backend runs are the cases another implementation runs from the file.
 *
 * One person per case, so nothing here is agreed by two people: that is each backend's own suite. What
 * every backend must agree on is the shape of the answers.
 */
import type { DatasetHandle, VoteValue, WorkflowDefinition, WorkflowPort, WorkflowView } from '@we/backend-shared';
import { beforeEach, describe, it } from 'vitest';

import type { CompareRule } from '../runners/compare.mjs';
import { readWorkflowVectors, runWorkflowCase, type WorkflowVectors } from '../runners/workflows.mjs';
import { expectCaseMatches } from './expectCase';
import type { ConformanceCase, ConformanceHarness, ConformanceSubject } from './index';
import {
  installVectorEntities,
  model,
  seed,
  type SeedRecord,
  swap,
  VECTOR_INVOKER,
  type VectorEntity,
} from './operations';

interface Step {
  do: string;
  workflow?: string;
  record?: string;
  to?: string;
  /** A vote against (`reject`) or neither way (`abstain`); an ask for the move is a `move`. */
  value?: Exclude<VoteValue, 'accept'>;
  at?: string;
  options?: { from?: string; note?: string };
  definition?: WorkflowDefinition;
  entity?: string;
  id?: string;
  fields?: Record<string, unknown>;
  relation?: string;
  target?: string;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What a watch shows now: its first delivery, waited for up to `settle`. */
async function viewOnce(workflows: WorkflowPort, dataset: DatasetHandle, workflow: string, settle: number) {
  let latest: WorkflowView | undefined;
  const stop = await workflows.watch(dataset, workflow, (view) => void (latest = view));
  try {
    const until = Date.now() + settle;
    while (!latest && Date.now() < until) await sleep(10);
    return latest ?? null;
  } finally {
    stop();
  }
}

/** A refusal the contract reports by rejecting: only that it refused is compared, never the message. */
async function refusedOr(write: () => Promise<unknown>) {
  try {
    await write();
    return null;
  } catch {
    return { refused: true };
  }
}

/**
 * WE's side of the runner's contract: a session on the subject's dataset, the case's records seeded
 * as the invoker, answering each step in the file's terms. The file's invoker is the subject's agent
 * (and the person it speaks for, in answers), so wherever one is named the other is put.
 */
export async function openWorkflowSession(
  subject: ConformanceSubject,
  workflows: WorkflowPort,
  dataset: readonly SeedRecord[],
  settle: number,
) {
  const { agent, person } = subject;
  const ds = subject.dataset;
  await seed(ds, swap(dataset, VECTOR_INVOKER, agent));
  const answer = async (step: Step): Promise<unknown> => {
    const workflow = step.workflow ?? '';
    const record = step.record ?? '';
    switch (step.do) {
      case 'install':
        return refusedOr(() => workflows.install(ds, step.definition!));
      case 'read':
        return workflows.read(ds, workflow);
      case 'list':
        return workflows.list(ds);
      case 'remove':
        return refusedOr(() => workflows.remove(ds, workflow));
      case 'start':
        return workflows.start(ds, workflow, record, step.at ? { at: step.at } : undefined);
      case 'move':
        return workflows.move(ds, workflow, record, step.to!, step.options);
      case 'vote':
        return workflows.vote(ds, workflow, record, step.to!, step.value!);
      case 'withdraw':
        return workflows.withdraw(ds, workflow, record);
      case 'history':
        return workflows.history(ds, workflow, record);
      case 'view':
        return viewOnce(workflows, ds, workflow, settle);
      case 'create':
        await model(step.entity!, ds).create(ds, step.fields ?? {}, { id: step.id });
        return null;
      case 'link':
        await model(step.entity!, ds).addRelation(ds, step.id!, step.relation!, step.target!);
        return null;
      default:
        throw new Error(`no step "${step.do}" in the workflow vectors`);
    }
  };
  return {
    step: async (step: unknown) => {
      const answered = swap(await answer(swap(step as Step, VECTOR_INVOKER, agent)), agent, VECTOR_INVOKER);
      return person ? swap(answered, person, VECTOR_INVOKER) : answered;
    },
  };
}

export function describeWorkflowVectors(name: string, harness: ConformanceHarness, timeout: number, settle: number) {
  describe(`backend conformance: ${name} — workflow vectors`, () => {
    const file: WorkflowVectors = readWorkflowVectors();
    let subject: ConformanceSubject;

    beforeEach(async () => {
      subject = await harness.setup();
      if (subject.ports.workflows) await installVectorEntities(subject, file.entities as Record<string, VectorEntity>);
      return () => harness.teardown?.(subject);
    }, timeout);

    for (const c of file.cases) {
      // Listed in CONFORMANCE_CASES, so a harness can name a gap under it.
      const id = `workflows.${c.id}` as ConformanceCase;
      const body = async () => {
        // A backend with no workflow port has nothing to run; the contract makes the port optional.
        const workflows = subject.ports.workflows;
        if (!workflows) return;
        const open = () => openWorkflowSession(subject, workflows, c.dataset, settle);
        const result = await runWorkflowCase(file, c, { open }, { settle });
        expectWorkflowCase(result, file.compare);
      };
      const gap = harness.knownGaps?.[id];
      const intermittent = harness.knownIntermittent?.[id];
      if (gap) it.fails(`${c.note} [known gap: ${gap}]`, body, timeout);
      else if (intermittent) it(`${c.note} [intermittent: ${intermittent}]`, { timeout, retry: 4 }, body);
      else it(c.note, body, timeout);
    }
  });
}

/** A case's result as a test asserts it: the first step that differs, both sides as the rule compares them. */
function expectWorkflowCase(result: Awaited<ReturnType<typeof runWorkflowCase>>, rule: CompareRule): void {
  const step = result.steps.at(-1);
  if (result.difference === null || !step) return;
  expectCaseMatches({ ...step, id: `${result.id}, step ${step.index} (${step.do})` }, rule);
}
