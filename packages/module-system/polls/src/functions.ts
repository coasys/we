import type { ModuleFunction } from '@we/module-shared';
import { newestPerPerson } from '@we/optimism';

/** One row of a tally: a choice, how many took it, and what share of the votes that is. */
export interface TallyRow {
  option: string;
  count: number;
  /** 0..1. Zero when nobody has voted, so a bar drawn from it is empty rather than undefined. */
  share: number;
  /** Whether this is the choice with the most votes. Several may lead. */
  leading: boolean;
  /** Whether this is the choice the reader voted for — their newest vote, from any of their devices. */
  mine: boolean;
}

/** The choices a poll offers, from its comma-separated string or an already-split list. */
export function pollOptions(options: unknown): string[] {
  if (Array.isArray(options)) return options.map((o) => String(o).trim()).filter(Boolean);
  if (typeof options !== 'string') return [];
  return options
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

/**
 * Count votes per choice.
 *
 * Every declared choice gets a row, voted for or not, in the poll's own order — a chart with a bar
 * missing reads as a mistake rather than as zero. A vote for a choice the poll no longer offers is
 * counted under its own name at the end, since throwing it away would misreport the total.
 *
 * One person votes from several device keys, and where two of theirs stand — two devices that each
 * voted, or a change on one that left the other's in place — only that person's newest counts
 * (`newestPerPerson`). That holds for every voter, not only the reader, so everyone reading the poll
 * counts the same total. `profiles` (one entry per person with the device keys they write from) is
 * how a voter's keys are joined; a key no profile lists yet counts as its own person until one does.
 * `me` is every id that is the reader, known before any profile arrives: the reader's newest is the
 * row marked `mine`.
 *
 * A vote just pressed is among the votes already: the host draws a declared operation's writes in
 * every read from the press (`polls.vote` is one), so the card's own query carries it.
 *
 * Pure and total, as every expression function must be: anything that is not a list of votes with an
 * `option` counts as no votes.
 */
export function tally(args: { votes?: unknown; options?: unknown; me?: unknown; profiles?: unknown }): TallyRow[] {
  const votes = Array.isArray(args?.votes) ? args.votes : [];
  const me: unknown[] = Array.isArray(args?.me)
    ? (args.me as unknown[])
    : typeof args?.me === 'string'
      ? [args.me]
      : [];
  const selves = new Set<unknown>(me);
  const persons = personIndex(args?.profiles);
  const personOf = (author: string) => (selves.has(author) ? SELF : (persons.get(author) ?? author));
  const declared = pollOptions(args?.options);
  const counts = new Map<string, number>(declared.map((option) => [option, 0]));
  const add = (option: string) => counts.set(option, (counts.get(option) ?? 0) + 1);
  type Row = { option: string; author?: unknown; id?: unknown; createdAt?: unknown };
  const rows: Row[] = [];
  for (const vote of votes) {
    const row = vote as Partial<Row> | null;
    if (typeof row?.option !== 'string' || !row.option) continue;
    rows.push({ option: row.option, author: row.author, id: row.id, createdAt: row.createdAt });
  }
  const newest = newestPerPerson(rows, personOf);
  // Mine is my newest, from any of my devices.
  const counted = newest.get(SELF)?.option;
  newest.delete(SELF);
  for (const row of newest.values()) add(row.option);
  if (counted) add(counted);
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const most = Math.max(0, ...counts.values());
  return [...counts.entries()].map(([option, count]) => ({
    option,
    count,
    share: total ? count / total : 0,
    leading: total > 0 && count === most,
    mine: option === counted,
  }));
}

/** The reader's own group in a tally: none of a voter's ids can collide with it. */
const SELF = '\u0000me';

/** Each person a profile lists, by every id that names them: the person's own and each device's. */
function personIndex(profiles: unknown): Map<string, string> {
  const index = new Map<string, string>();
  for (const entry of Array.isArray(profiles) ? profiles : []) {
    const { did, devices } = (entry ?? {}) as { did?: unknown; devices?: unknown };
    if (typeof did !== 'string' || !did) continue;
    index.set(did, did);
    for (const device of Array.isArray(devices) ? devices : []) {
      if (typeof device === 'string' && device && !index.has(device)) index.set(device, did);
    }
  }
  return index;
}

/** The function as the module lends it to expressions — catalogued beside the host's own. */
export const tallyFunction: ModuleFunction = {
  name: 'tally',
  params: ['options'],
  doc: 'Votes counted per choice — { option, count, share, leading, mine }[] — one row per choice the poll offers, in its order, plus a row for any choice a vote names that the poll no longer does. Options: votes (a Vote query), options (the poll’s comma-separated choices), me (every DID that is the reader — their votes from any of their devices count once, as the newest, and that choice is the row marked mine), profiles (identity.profiles — every voter’s votes from their several devices count once, as their newest, so every reader sees the same totals).',
  example: 'tally({ votes: local.votes, options: block.options, me: me.dids, profiles: identity.profiles })',
  fn: tally,
};
