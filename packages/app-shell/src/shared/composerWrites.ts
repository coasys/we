/**
 * What the host lends a composer so it can write a post itself (`ComposerWrites` in the block layer):
 * the composition's operations, the space's policy and the space's task workflow.
 *
 * The composer is the host's own component, and a post's ids are planned before it is written, so the
 * composer runs `core.createPost` and `core.updatePost` itself rather than a template handing it to an
 * action — a template binds where the post goes and what happens once it is saved, and never holds an
 * invocation id. What is here is the host's half of that: who the write runs as, and how a failure,
 * a left-out edit or a changed post is said.
 */
import type { ComposerWrites } from '@we/block-shared';

import type { Operations } from './invokeOperation';
import { entryFor } from './sources/entryFor';
import { canFrom, type SpacePolicyView } from './spacePolicy';
import { TASK_WORKFLOW } from './taskWorkflow';
import type { Toasts } from './toasts';

export interface ComposerWritesDeps {
  operations: Pick<Operations, 'invoke'>;
  /** Who is signed in — the agent a post is written as. */
  invoker: () => string | undefined;
  /** The policy of the space on screen. */
  policy: () => SpacePolicyView | undefined;
  /**
   * The person a key speaks for, so a block written on the viewer's other device is read as theirs
   * when deciding what an edit may change.
   */
  personOf: (did: string) => string;
  /**
   * The space's task states, and the workflow they run as where they ask for agreement — what decides
   * a state that asks for agreement.
   */
  taskStates: () => unknown;
  taskFlow: () => string | undefined;
  /** The one ask for a task's state (`workflowStore.move`, which templates call as `workflows.move`). */
  move: (workflow: string, record: string, to: string) => Promise<unknown>;
  toasts: Pick<Toasts, 'warning' | 'error'>;
}

export function createComposerWrites(deps: ComposerWritesDeps): ComposerWrites {
  return {
    invoke: (operation, args, { dataset, invocationId }) => {
      const invoker = deps.invoker();
      if (!invoker) return Promise.reject(new Error('Sign in to do this.'));
      return deps.operations.invoke(operation, args, {
        dataset,
        invoker,
        invocationId,
        notify: (message) => deps.toasts.error(message),
      });
    },
    // A policy not read yet decides nothing here: the write is judged again when it is made.
    mayEdit: (block) => {
      const policy = deps.policy();
      return !policy?.loaded || canFrom(policy, `${block.entity}.edit`, block, deps.personOf);
    },
    stateEntry: (state) => entryFor({ to: state, states: deps.taskStates(), enabled: Boolean(deps.taskFlow()) }),
    moveState: (record, to) => deps.move(TASK_WORKFLOW, record, to),
    say: (message, tone) => (tone === 'warning' ? deps.toasts.warning(message, 8000) : deps.toasts.error(message)),
  };
}
