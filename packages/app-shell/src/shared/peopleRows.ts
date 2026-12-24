/**
 * The words of the People pages: what a row of "People I know" says, how a space's rule reads, and
 * how many of a person's credentials count toward it. Pure, so a store and a test say the same thing.
 *
 * A credential names the other person by an identifier only. The name is the one this person gave
 * when they met, kept on this device (`PeopleStore`); without one the row says "Someone you met".
 */
import type { AdmissionRuleView, CredentialView } from '@we/backend-shared';

/** What a person knows each other as, offered when they meet. */
export const CONTEXTS = ['friend', 'neighbour', 'colleague', 'family'] as const;

/** The context a rule or a meeting starts with. */
export const DEFAULT_CONTEXT = 'friend';

/** What a person is called when this device was not told. */
export const UNNAMED_PERSON = 'Someone you met';

/** Where a check of a credential stands. */
export type CheckState = 'none' | 'checking' | 'valid' | 'invalid';

/** One person this one knows, worded for a row. */
export interface PersonRow {
  id: string;
  /** The person's identifier: kept for the join of a name, never drawn. */
  other: string;
  name: string;
  /** "Friend", "Neighbour": the context, as a person says it. */
  context: string;
  /** "Met 3 March 2026". */
  since: string;
  check: CheckState;
  /** What the check found, in words; empty until one ran. */
  checkText: string;
}

export interface CheckResult {
  state: CheckState;
  text: string;
}

const sentenceCase = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "3 March 2026", from unix milliseconds, in UTC so a row reads the same wherever it is drawn. */
export function meetDate(ms: number): string {
  const day = new Date(ms);
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

export function personRows(
  credentials: CredentialView[],
  names: Record<string, string>,
  checks: Record<string, CheckResult>,
): PersonRow[] {
  return [...credentials]
    .sort((a, b) => b.issuedMs - a.issuedMs)
    .map((credential) => {
      const check = checks[credential.id];
      return {
        id: credential.id,
        other: credential.other,
        name: names[credential.other]?.trim() || UNNAMED_PERSON,
        context: sentenceCase(credential.context),
        since: `Met ${meetDate(credential.issuedMs)}`,
        check: check?.state ?? 'none',
        checkText: check?.text ?? '',
      };
    });
}

/**
 * How people know each other, as a phrase: "a friend", "friends". "Family" takes no article, and a
 * context a person typed themselves gets "a" or "an" by its first letter.
 */
export function knownAs(context: string, count = 1): string {
  if (context === 'family') return 'family';
  if (count !== 1) return `${context}s`;
  return `${/^[aeiou]/i.test(context) ? 'an' : 'a'} ${context}`;
}

function vouchWord(count: number): string {
  return count === 1 ? 'vouch' : 'vouches';
}

/** How a space's rule reads to its members, on the settings page. */
export function ruleLine(rule: AdmissionRuleView | null): string {
  if (!rule || rule.kind === 'open') return 'Anyone with the link can join.';
  const who = rule.minCount === 1 ? 'a member who knows' : 'members who know';
  return `Joining needs ${rule.minCount} ${vouchWord(rule.minCount)} from ${who} the newcomer as ${knownAs(rule.context)}.`;
}

/** What the newcomer has toward a rule: the distinct people who vouch in its context, and what is missing. */
export interface VouchCount {
  /** Distinct people the newcomer knows in the rule's context. */
  held: number;
  need: number;
  enough: boolean;
  line: string;
}

/**
 * How many of a person's credentials count toward `rule`. Only the rule's context counts, and one
 * person counts once however many credentials the two share. Whether the people are members of the
 * space is the members' judgement, not this person's: the line says "may count".
 */
export function vouchCount(rule: AdmissionRuleView | null, credentials: CredentialView[]): VouchCount {
  if (!rule || rule.kind !== 'vouches') return { held: 0, need: 0, enough: true, line: '' };
  const people = new Set(credentials.filter((c) => c.context === rule.context).map((c) => c.other));
  const held = people.size;
  const enough = held >= rule.minCount;
  const who = rule.minCount === 1 ? 'a member who knows' : 'members who know';
  const needs = `Joining needs ${rule.minCount} ${vouchWord(rule.minCount)} from ${who} you as ${knownAs(rule.context)}.`;
  const known = `You know ${held} ${held === 1 ? 'person' : 'people'} as ${knownAs(rule.context, held)}`;
  return {
    held,
    need: rule.minCount,
    enough,
    line: enough ? `${needs} ${known}. That may be enough.` : `${needs} ${known} so far.`,
  };
}
