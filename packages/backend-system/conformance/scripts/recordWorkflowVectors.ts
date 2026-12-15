/**
 * Record the workflow vectors: run every case's steps on the in-memory backend, the reference, and
 * write what each step answered as its `expect` in `vectors/workflows/workflows.json`. The file's
 * inputs (entities, definitions, each case's dataset and steps) are written by hand; only `expect` is
 * recorded.
 *
 * Run after changing a case or the reference: `pnpm --filter @we/backend-conformance record:workflows`.
 * Every backend's conformance suite then runs the same steps and compares, so a re-record is a change
 * to the contract and its diff is what a reviewer reads.
 *
 * The in-memory backend is imported by path, as for the operation vectors: it depends on this package.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { EntitySchema } from '@we/backend-shared';
import { format, resolveConfig } from 'prettier';

import { createInMemoryBackendPorts } from '../../inmemory/src/lifecycle';
import { normalise } from '../runners/compare.mjs';
import { readWorkflowVectors, resolveStep, WORKFLOW_VECTORS } from '../runners/workflows.mjs';
import { VECTOR_INVOKER } from '../src/operations';
import { openWorkflowSession } from '../src/workflowVectors';

const file = readWorkflowVectors();

for (const [index, c] of file.cases.entries()) {
  const id = `ds-workflows-${index}`;
  const ports = createInMemoryBackendPorts(
    { selfId: () => VECTOR_INVOKER },
    {
      agent: { id: VECTOR_INVOKER, unlocked: true },
      datasets: [{ id, name: id }],
      entities: { version: '1', entities: file.entities as Record<string, EntitySchema> },
    },
  );
  const dataset = (await ports.lifecycle.get(id))!.handle;
  const session = await openWorkflowSession({ ports, dataset, agent: VECTOR_INVOKER }, ports.workflows!, c.dataset, 0);
  for (const step of c.steps) {
    const { expect: _expect, settles: _settles, ...asked } = resolveStep(file, step);
    const answer = await session.step(asked);
    // As JSON holds it, and without what the file's rule never compares (when a move was made, which
    // is each backend's clock), so the file does not show a value nobody is held to.
    const kept = normalise({ [step.do]: answer ?? null }, { ignore: file.compare.ignore }) as Record<string, unknown>;
    step.expect = kept[step.do];
  }
}

const path = fileURLToPath(WORKFLOW_VECTORS);
writeFileSync(path, await format(JSON.stringify(file), { ...(await resolveConfig(path)), filepath: path }));
console.log(`Recorded ${file.cases.length} workflow vectors to ${path}`);
