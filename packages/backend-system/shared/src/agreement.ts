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
import { type ConsensusRule, isWho, ruleProblems, type Who } from './consensus';
import type { OperationAgreement, OperationDefinition } from './manifest';
import { resolveWho, type WorkflowDefinition } from './workflows';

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

/** A value as text with every object's keys in one order, so two written differently compare equal. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : entry,
  );

/** Whether two rules count the same people: a role and the query of its holders are one. */
const sameWho = (a: Who | undefined, b: Who | undefined) => canonical(resolveWho(a)) === canonical(resolveWho(b));

/**
 * Whether a rule asks at least what another does: whatever votes meet `rule` meet `asked` too. Read
 * from the two rules alone, whoever holds a role now, so it answers `true` only where that follows
 * from their forms, and `false` where it does not or cannot be told: a role counted in place of
 * another, or a slot in place of the role it happens to be wired to, is a different agreement.
 */
export function ruleCovers(rule: ConsensusRule, asked: ConsensusRule): boolean {
  if ('allOf' in asked) return asked.allOf.every((part) => ruleCovers(rule, part));
  if ('anyOf' in rule) return rule.anyOf.every((part) => ruleCovers(part, asked));
  if ('allOf' in rule && rule.allOf.some((part) => ruleCovers(part, asked))) return true;
  if ('anyOf' in asked) return asked.anyOf.some((part) => ruleCovers(rule, part));
  if ('allOf' in rule) return false;
  // Fewer people named is a stricter count, so a count of some people covers the same count of anybody.
  if ('atLeast' in asked) {
    const anybody = resolveWho(asked.of) === null;
    // Every move takes one person's ask, whatever its rule.
    if (anybody && asked.atLeast <= 1) return true;
    const reaches = anybody || sameWho(rule.of, asked.of);
    if ('atLeast' in rule) return rule.atLeast >= asked.atLeast && reaches;
    // More for than against is at least one for.
    return 'majority' in rule && asked.atLeast <= 1 && reaches;
  }
  if (!sameWho(rule.of, asked.of)) return false;
  if ('ratio' in asked) return 'every' in rule || ('ratio' in rule && rule.ratio >= asked.ratio);
  if ('noVeto' in asked) return 'noVeto' in rule || 'every' in rule;
  return 'every' in asked ? 'every' in rule : 'majority' in rule;
}

/**
 * Whether an operation may run as the completion of a move `agreed` let happen: it needs no agreement,
 * or the rule the move met asks at least what the operation does ({@link agreementWorkflow} asks exactly
 * that). `agreed` absent is a move that says nothing of what it took, which is no agreement.
 */
export function agreementCovered(definition: OperationDefinition, agreed: ConsensusRule | undefined): boolean {
  if (!definition.agreement) return true;
  if (agreed === undefined) return false;
  const asked = agreementRule(definition.agreement);
  return canonical(agreed) === canonical(asked) || (!ruleProblems(agreed, '').length && ruleCovers(agreed, asked));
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
