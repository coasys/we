/**
 * Where a task made straight into a state starts, and whether it then has to ask to get there — for a
 * template making a task in a column, which writes the first and asks for the second.
 *
 * A state that asks for agreement cannot be the state a task is born in: that would be a way round
 * the question, and the write check refuses it. So the task starts in the first state that asks for
 * nothing, and the template asks for the column's state once it exists (`workflowStore.moveRecord`).
 * The same answer the task workflow gives a move that has no state to start from
 * (`entryStateFor` in `taskWorkflow.ts`).
 */
import {
  entryStateFor,
  needsAgreement,
  readTaskStateEvidence,
  storeTaskStateEvidence,
  type TaskStateRule,
} from '../taskWorkflow';

interface StateRow {
  slug?: unknown;
  approvals?: unknown;
  approverKind?: unknown;
  evidence?: unknown;
}

/** A state as the space store lists it, as the workflow reads its rule. */
function ruleOf(row: StateRow): TaskStateRule | null {
  if (typeof row?.slug !== 'string' || !row.slug) return null;
  const evidence = Array.isArray(row.evidence)
    ? storeTaskStateEvidence(row.evidence as Parameters<typeof storeTaskStateEvidence>[0])
    : null;
  return {
    slug: row.slug,
    approvals: typeof row.approvals === 'number' ? row.approvals : undefined,
    approverKind: typeof row.approverKind === 'string' ? row.approverKind : undefined,
    evidence: readTaskStateEvidence(evidence),
  };
}

export function entryFor(options: { to?: unknown; states?: unknown; enabled?: unknown }): {
  asks: boolean;
  state: string;
} {
  const to = typeof options?.to === 'string' ? options.to : '';
  const rules = (Array.isArray(options?.states) ? (options.states as StateRow[]) : [])
    .map(ruleOf)
    .filter((rule): rule is TaskStateRule => rule !== null);
  const asks = Boolean(to && options.enabled && needsAgreement(rules.find((rule) => rule.slug === to)));
  return { asks, state: asks ? entryStateFor(rules, to) : to };
}
