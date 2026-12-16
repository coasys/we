/**
 * Consensus rules: what a state's approvals requirement asks of the votes on a move into it.
 *
 * A move asked for collects votes: each person's last vote on it is `accept` (asking for the move is
 * accepting it), `reject` or `abstain`, and a person who withdraws has none. A **rule** is a test over
 * those votes, and the move happens the first time it holds. The forms, as WE writes them in a
 * workflow's definition:
 *
 * | Form                          | Holds when                                                    |
 * | ----------------------------- | ------------------------------------------------------------- |
 * | `{ atLeast: n, of? }`         | at least `n` distinct people of `of` accept                   |
 * | `{ ratio: r, of }`            | the people of `of` who accept are at least `r` × its holders  |
 * | `{ majority: true, of? }`     | more people of `of` accept than reject                        |
 * | `{ every: true, of }`         | every holder of `of` accepts                                  |
 * | `{ noVeto: true, of? }`       | nobody of `of` rejects                                        |
 * | `{ allOf: [rule, …] }`        | every rule holds                                              |
 * | `{ anyOf: [rule, …] }`        | at least one rule holds                                       |
 *
 * `of` names who: a role (`{ role }`, its holders less the grants revoked), a part people hold in the
 * record moved (`{ part }`, an involvement kind), a slot of the app the workflow came with (`{ slot }`),
 * a query naming people ({@link AgentQuery}), or `members` — anybody, which is also what an absent `of`
 * means. A **holder** of `of` is a person it names now; `ratio` and `every` count against the holders,
 * so they need an `of` that names a set, never `members`.
 *
 * The pure test is here, so every engine and `canAt()` judge a rule the same way, and the recorded
 * vectors (`conformance/vectors/workflows/consensus.json`) are made from it.
 */
import type { AgentQuery, SlotRef } from './workflows';

/** Who a rule counts. */
export type Who = AgentQuery | SlotRef | { role: string } | { part: string } | 'members';

export type ConsensusRule =
  | { atLeast: number; of?: Who }
  | { ratio: number; of: Who }
  | { majority: true; of?: Who }
  | { every: true; of: Who }
  | { noVeto: true; of?: Who }
  | { allOf: ConsensusRule[] }
  | { anyOf: ConsensusRule[] };

/** One person's last vote on a move. */
export type VoteValue = 'accept' | 'reject' | 'abstain';

/** The votes on one move: each person's last, by person. */
export type Tally = ReadonlyMap<string, VoteValue>;

/**
 * Who a `Who` names now, as a set of people, or `null` for anybody. An unknown set — the rows that
 * would say were not given — is `undefined`, and a rule needing it cannot be judged.
 */
export type HoldersOf = (who: Who | undefined) => ReadonlySet<string> | null | undefined;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The `Who` of a rule form, or undefined for a combinator. */
const whoOf = (rule: ConsensusRule): Who | undefined => ('of' in rule ? rule.of : undefined);

/**
 * Whether a rule holds over the votes on a move: `true`, `false`, or `null` where who it counts is not
 * known from what was given.
 */
export function consensusHolds(rule: ConsensusRule, tally: Tally, holdersOf: HoldersOf): boolean | null {
  if ('allOf' in rule) {
    let known = true;
    for (const part of rule.allOf) {
      const holds = consensusHolds(part, tally, holdersOf);
      if (holds === false) return false;
      if (holds === null) known = false;
    }
    return known ? true : null;
  }
  if ('anyOf' in rule) {
    let known = true;
    for (const part of rule.anyOf) {
      const holds = consensusHolds(part, tally, holdersOf);
      if (holds === true) return true;
      if (holds === null) known = false;
    }
    return known ? false : null;
  }
  const holders = holdersOf(whoOf(rule));
  if (holders === undefined) return null;
  const count = (value: VoteValue) => {
    let n = 0;
    for (const [person, vote] of tally) if (vote === value && (!holders || holders.has(person))) n++;
    return n;
  };
  if ('atLeast' in rule) return count('accept') >= rule.atLeast;
  if ('majority' in rule) return count('accept') > count('reject');
  if ('noVeto' in rule) return count('reject') === 0;
  // `ratio` and `every` count against the holders, which `members` does not name.
  if (!holders) return false;
  if ('ratio' in rule) return count('accept') >= rule.ratio * holders.size;
  return count('accept') >= holders.size;
}

/** Every `Who` a rule counts, in the order written. */
export function whosOf(rule: ConsensusRule): Who[] {
  if ('allOf' in rule) return rule.allOf.flatMap(whosOf);
  if ('anyOf' in rule) return rule.anyOf.flatMap(whosOf);
  const who = whoOf(rule);
  return who === undefined ? [] : [who];
}

/** The rule with every `Who` replaced by what `map` makes of it. */
export function mapWho(rule: ConsensusRule, map: (who: Who) => Who): ConsensusRule {
  if ('allOf' in rule) return { allOf: rule.allOf.map((part) => mapWho(part, map)) };
  if ('anyOf' in rule) return { anyOf: rule.anyOf.map((part) => mapWho(part, map)) };
  return 'of' in rule && rule.of !== undefined ? { ...rule, of: map(rule.of) } : rule;
}

/** Whether a rule is a plain count of distinct people — the form every engine enforces. */
export function isPlainCount(rule: ConsensusRule): rule is { atLeast: number; of?: Who } {
  return 'atLeast' in rule;
}

/** What is wrong with a rule, as sentences — empty when nothing is. `at` names the state it is on. */
export function ruleProblems(rule: unknown, at: string): string[] {
  if (!isObject(rule)) return [`"${at}" has a consensus rule that is not an object.`];
  const keys = ['atLeast', 'ratio', 'majority', 'every', 'noVeto', 'allOf', 'anyOf'].filter((k) => k in rule);
  if (keys.length !== 1) return [`"${at}" has a consensus rule that is not exactly one of the forms.`];
  const [form] = keys;
  if (form === 'allOf' || form === 'anyOf') {
    const parts = rule[form];
    if (!Array.isArray(parts) || !parts.length) return [`"${at}" combines no rules with ${form}.`];
    return parts.flatMap((part) => ruleProblems(part, at));
  }
  const problems: string[] = [];
  const of = rule.of;
  if (form === 'atLeast' && !(Number.isInteger(rule.atLeast) && (rule.atLeast as number) >= 1))
    problems.push(`"${at}" asks for at least ${String(rule.atLeast)}; it must be a whole number, at least 1.`);
  if (form === 'ratio' && !(typeof rule.ratio === 'number' && rule.ratio > 0 && rule.ratio <= 1))
    problems.push(`"${at}" asks for a ratio of ${String(rule.ratio)}; it must be above 0 and at most 1.`);
  if ((form === 'majority' || form === 'every' || form === 'noVeto') && rule[form] !== true)
    problems.push(`"${at}" writes ${form} as something other than true.`);
  if ((form === 'ratio' || form === 'every') && (of === undefined || of === 'members'))
    problems.push(
      `"${at}" asks for ${form} of everybody; it needs a role, a part, a slot or a query to count against.`,
    );
  if (of !== undefined && !isWho(of)) problems.push(`"${at}" counts somebody it cannot name.`);
  return problems;
}

/** Whether a value is a `Who`. */
export function isWho(value: unknown): value is Who {
  if (value === 'members') return true;
  if (!isObject(value)) return false;
  if (typeof value.role === 'string') return Boolean(value.role);
  if (typeof value.part === 'string') return Boolean(value.part);
  if (typeof value.slot === 'string') return Boolean(value.slot);
  return typeof value.entity === 'string' && typeof value.agentField === 'string';
}
