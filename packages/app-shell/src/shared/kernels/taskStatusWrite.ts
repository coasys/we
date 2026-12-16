/**
 * Whether one write may set a record's state, where the space's states ask for agreement — the rule the
 * write check keeps beside the space's policy. Data in, data out — no stores, no reactivity, no imports —
 * so a second host can implement it against the recorded vectors beside this file
 * (`vectors/taskStatusWrite.json`) or run it as is.
 *
 * A task state can ask for agreement before work enters it: several people approving, a holder of an
 * involvement kind approving, or something being there first. Then the move is asked for through the
 * space's workflow, and the record's state follows only once the move has happened. A write that sets
 * the state straight into such a state, past the workflow, is what this refuses: from a template, an
 * agent, an operation, a form — whatever wrote it.
 *
 * **Which field.** The one declared as holding a state of the space's task workflow (its declaration
 * names the `taskState` vocabulary), worked out by the host per entity and handed in as `stateField`;
 * `null` for an entity with none, whose writes all pass.
 *
 * **What the host knows of the workflow** is one of three:
 *
 * - `disabled` — nothing asks for agreement, or there is no workflow to ask. Every write passes.
 * - `unknown` — the space's states have not been read yet, or the read failed. A write that changes the
 *   state is refused as `unreadable`, as the policy refuses every write it cannot judge: a read that has
 *   not answered must not count as "nothing asks". A write that leaves the state alone passes.
 * - `enabled` — the states, each with whether it asks for agreement.
 *
 * **Refused** when enabled, the write is a create or an edit setting the state field to a slug (a
 * non-empty string) that differs from what the record held before (an edit; a create has no before),
 * the state that slug names asks for agreement, and `agreed` — where the host knows the workflow has
 * the record — is not that state. Anything else passes: a create at a state that asks for nothing, an
 * edit of other fields, writing the state the record already holds, a move into a state that asks for
 * nothing, and clearing the field.
 *
 * The sequence rule (how far a record may move between states in their order) is not judged here; a
 * move through the workflow judges it.
 */

/** What the host knows of the space's workflow right now. */
export type TaskStatusWorkflow =
  | { status: 'disabled' }
  | { status: 'unknown' }
  | {
      status: 'enabled';
      states: readonly { slug: string; name: string; needsAgreement: boolean }[];
    };

export interface TaskStatusWriteInput {
  /** The action the write is, as the policy names it (`TaskBlock.edit`). */
  action: string;
  kind: 'create' | 'edit';
  /** For an edit, the changed fields' new values; for a create, its fields. */
  data: Record<string, unknown>;
  /** The record before this write, as the backend holds it (staged, inside a transaction). Edit only. */
  before: Record<string, unknown> | null;
  /** The field holding the record's state for this write's entity, or `null` for none. */
  stateField: string | null;
  workflow: TaskStatusWorkflow;
  /** The state the workflow is known to have the record in, or `undefined`. */
  agreed: string | undefined;
}

/** Why the write is refused — the shape of the policy's own refusals. */
export type TaskStatusRefusal =
  { reason: 'unreadable'; action: string } | { reason: 'needs-agreement'; action: string; state: string };

export function taskStatusRefusal(input: TaskStatusWriteInput): TaskStatusRefusal | null {
  const { action, kind, data, before, stateField, workflow, agreed } = input;
  if (!stateField || workflow.status === 'disabled') return null;
  if (!Object.prototype.hasOwnProperty.call(data, stateField)) return null;
  const next = data[stateField];
  if (typeof next !== 'string' || next === '') return null;
  if (kind === 'edit' && before?.[stateField] === next) return null;
  if (workflow.status === 'unknown') return { reason: 'unreadable', action };
  const state = workflow.states.find((s) => s.slug === next);
  if (!state?.needsAgreement || agreed === next) return null;
  return { reason: 'needs-agreement', action, state: state.name || state.slug };
}
