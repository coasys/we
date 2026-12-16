/**
 * One watch per workflow, however many hold it: a reader that names a generation, and one that only
 * follows the list, share it — through a backend reached again as well.
 */
import type { WorkflowPort, WorkflowView } from '@we/backend-shared';
import { createTestReactivity } from '@we/reactivity/testing';
import { describe, expect, it } from 'vitest';

import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';

/** A port whose watches answer when told, each with the view it is given. */
function fakePort() {
  const listeners: ((view: WorkflowView) => void)[] = [];
  const port = {
    watch: async (_dataset: unknown, _name: string, listener: (view: WorkflowView) => void) => {
      listeners.push(listener);
      return () => {};
    },
  } as unknown as WorkflowPort;
  return { port, answer: (view: WorkflowView) => listeners.forEach((listener) => listener(view)) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a workflow watch', () => {
  it('keeps the generation it was held under when a reader naming none starts it again for a new port', async () => {
    const reactivity = createTestReactivity();
    const first = fakePort();
    const [ports, setPorts] = reactivity.signal<{ workflows: WorkflowPort }>({ workflows: first.port });
    const dataset = { id: 'space', handle: {} };
    let watches!: ReturnType<typeof createWorkflowWatches>;
    reactivity.root(() => {
      watches = createWorkflowWatches({
        reactivity,
        sessionStore: { backendPorts: ports as never },
        datasetStore: { isWeSpace: () => true, currentDataset: () => dataset as never },
      });
      // The Workflows route, which holds the list and names no generation.
      watches.follow(() => ['TaskStates']);
    });
    // The board, which holds it under the definition it compiled.
    watches.hold('TaskStates', watches.source()!, 'G');
    await settle();

    // The backend is reached again: a new port, which the route's follow re-holds without a generation.
    const second = fakePort();
    setPorts({ workflows: second.port });
    await settle();
    second.answer({ items: [] } as unknown as WorkflowView);
    await settle();

    expect(watches.views().TaskStates?.generation).toBe('G');
  });
});
