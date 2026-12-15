/**
 * An operation needing agreement, as the one-step workflow it is short for.
 *
 * An operation that declares `agreement` does not run when it is invoked. Invoking it opens a run of a
 * workflow with two states — `proposed`, where the run starts, and `agreed`, final, which takes the
 * agreement and calls the operation — and the invoker's call is the first ask into `agreed`. The run
 * keeps the args; once the agreement holds, the ask that makes it hold completes the run, and the
 * operation runs with those args as that person. Each invocation is a run of its own
 * ({@link WorkflowPort.open}), so one record can have many waiting at once, and each runs once.
 *
 * The workflow is derived from the declaration alone, so every host derives the same one, under the
 * same name, and whoever installs it first installs what anybody else would.
 */
import { type ConsensusRule, isWho, ruleProblems } from './consensus';
import type { OperationAgreement, OperationDefinition } from './manifest';
import type { WorkflowDefinition } from './workflows';

/** The state a run of an operation needing agreement starts in. */
export const PROPOSED = 'proposed';
/** The final state: entering it runs the operation. */
export const AGREED = 'agreed';

/**
 * The name of the workflow an operation is short for: its qualified name's letters and digits, each
 * word after the first capitalised — `polls.castVote` is `pollsCastVote`, `my-app.close_poll` is
 * `myAppClosePoll`. A space's policy names its actions by it (`pollsCastVote.agreed.vote`).
 */
export function agreementWorkflowName(operation: string): string {
  return operation
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word, index) => (index ? word[0].toUpperCase() + word.slice(1) : word))
    .join('');
}

/** The rule an agreement takes: its `rule`, or its count as `{ atLeast: count, of: from }`. */
export function agreementRule(agreement: OperationAgreement): ConsensusRule {
  if (agreement.rule) return agreement.rule;
  const count = agreement.count ?? 1;
  return agreement.from === undefined ? { atLeast: count } : { atLeast: count, of: agreement.from };
}

/**
 * The one-step workflow an operation needing agreement is short for, or `undefined` for one that
 * needs none. Its final state calls the operation with every declared param read from the run's
 * params (`receipt.params.<name>`), so what runs is what the invoker asked for.
 */
export function agreementWorkflow(operation: string, definition: OperationDefinition): WorkflowDefinition | undefined {
  const agreement = definition.agreement;
  if (!agreement) return undefined;
  const args = Object.fromEntries(
    Object.keys(definition.params ?? {}).map((param) => [param, { $: `receipt.params.${param}` }]),
  );
  return {
    name: agreementWorkflowName(operation),
    entities: agreement.on ? [agreement.on.entity] : [],
    operation,
    states: [
      { name: PROPOSED },
      {
        name: AGREED,
        requires: [{ kind: 'approvals', rule: agreementRule(agreement) }],
        onComplete: { call: operation, args },
      },
    ],
    transitions: [{ from: PROPOSED, to: AGREED }],
    hint: definition.description,
  };
}

/** What is wrong with an operation's `agreement`, as sentences — empty when nothing is. `at` names the operation. */
export function agreementProblems(definition: OperationDefinition, at: string): string[] {
  const agreement = definition.agreement;
  if (agreement === undefined) return [];
  const problems: string[] = [];
  if (agreement.rule !== undefined) {
    if (agreement.count !== undefined || agreement.from !== undefined)
      problems.push(`${at} asks for agreement by both a count and a rule; a rule says who counts and how many.`);
    problems.push(...ruleProblems(agreement.rule, at));
  } else {
    if (!(Number.isInteger(agreement.count) && (agreement.count ?? 0) >= 1))
      problems.push(
        `${at} asks for the agreement of ${String(agreement.count)}; it must be a whole number, at least 1.`,
      );
    if (agreement.from !== undefined && !isWho(agreement.from))
      problems.push(`${at} counts somebody it cannot name toward its agreement.`);
  }
  if (agreement.on && !Object.prototype.hasOwnProperty.call(definition.params ?? {}, agreement.on.param))
    problems.push(`${at} is on the record its param "${agreement.on.param}" names, and declares no such param.`);
  return problems;
}
