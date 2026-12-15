/**
 * The workflow vectors run from the file alone: a backend built from nothing but the file's
 * `entities`, so a record type the file leaves out fails a case. The shared suite runs the same cases
 * on a backend that also holds WE's whole manifest.
 */
import { expectCaseMatches, openWorkflowSession, readWorkflowVectors, runWorkflowCase } from '@we/backend-conformance';
import type { EntitySchema } from '@we/backend-shared';
import { describe, it } from 'vitest';

import { createInMemoryBackendPorts } from '../src/lifecycle';

const AGENT = 'did:test:somebody';
const file = readWorkflowVectors();

describe('workflow vectors, from the file alone', () => {
  for (const c of file.cases)
    it(c.note, async () => {
      const ports = createInMemoryBackendPorts(
        { selfId: () => AGENT },
        {
          agent: { id: AGENT, unlocked: true },
          datasets: [{ id: 'ds-workflows', name: 'Workflows' }],
          entities: { version: '1', entities: file.entities as Record<string, EntitySchema> },
        },
      );
      const dataset = (await ports.lifecycle.get('ds-workflows'))!.handle;
      const subject = { ports, dataset, agent: AGENT };
      const result = await runWorkflowCase(file, c, {
        open: () => openWorkflowSession(subject, ports.workflows!, c.dataset, 0),
      });
      const step = result.steps.at(-1);
      if (result.difference !== null && step)
        expectCaseMatches({ ...step, id: `${c.id}, step ${step.index} (${step.do})` }, file.compare);
    });
});
