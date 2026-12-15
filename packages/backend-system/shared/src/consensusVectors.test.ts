/**
 * The consensus vectors: every form of a state's approvals rule as recorded cases, made from
 * `consensusHolds`.
 *
 * Each case is a rule, the role grants it counts against (some revoked), and the votes on one move in
 * the order they were cast. Recorded with each: whether the rule holds over everybody's last vote
 * (`holds`), and the vote at which an engine moves the record (`movesAt`) — the first ask after which
 * the rule holds, since a move happens the moment it does, and a vote against never moves anything.
 * The backend conformance suite replays the votes through each engine and checks `movesAt`. This test
 * fails when the recorded file no longer matches (`UPDATE_CONSENSUS_VECTORS=1` rewrites it).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { consensusHolds, type ConsensusRule, type HoldersOf, type VoteValue } from './consensus';

const FILE = join(import.meta.dirname, '../../conformance/vectors/workflows/consensus.json');

interface Grant {
  role: string;
  agent: string;
  revoked?: boolean;
}

interface Case {
  id: string;
  about: string;
  rule: ConsensusRule;
  grants: Grant[];
  votes: { by: string; value: VoteValue }[];
}

const A = 'did:example:ann';
const B = 'did:example:bob';
const C = 'did:example:cat';
const D = 'did:example:dan';
const OUT = 'did:example:out';

const LEADS: Grant[] = [
  { role: 'lead', agent: A },
  { role: 'lead', agent: B },
  { role: 'lead', agent: C },
];
const accept = (by: string) => ({ by, value: 'accept' as const });
const reject = (by: string) => ({ by, value: 'reject' as const });
const abstain = (by: string) => ({ by, value: 'abstain' as const });
const lead = { role: 'lead' };

const CASES: Case[] = [
  {
    id: 'at-least-met',
    about: 'two leads accept',
    rule: { atLeast: 2, of: lead },
    grants: LEADS,
    votes: [accept(A), accept(OUT), accept(B)],
  },
  {
    id: 'at-least-outsider',
    about: 'somebody who is not a lead accepts; only one lead does',
    rule: { atLeast: 2, of: lead },
    grants: LEADS,
    votes: [accept(A), accept(OUT)],
  },
  {
    id: 'at-least-revoked',
    about: 'a lead whose grant was revoked accepts, and does not count',
    rule: { atLeast: 2, of: lead },
    grants: [...LEADS, { role: 'lead', agent: D, revoked: true }],
    votes: [accept(A), accept(D)],
  },
  {
    id: 'at-least-changed-mind',
    about: 'a lead accepts, then rejects: the last vote counts',
    rule: { atLeast: 2, of: lead },
    grants: LEADS,
    votes: [accept(A), reject(B), accept(B)],
  },
  {
    id: 'at-least-anybody',
    about: 'no `of`: anybody counts',
    rule: { atLeast: 2 },
    grants: [],
    votes: [accept(OUT), accept(A)],
  },
  {
    id: 'ratio-met',
    about: 'two of three leads is at least two thirds',
    rule: { ratio: 0.66, of: lead },
    grants: LEADS,
    votes: [accept(A), accept(B)],
  },
  {
    id: 'ratio-short',
    about: 'one of three leads is short of a half',
    rule: { ratio: 0.5, of: lead },
    grants: LEADS,
    votes: [accept(A), reject(B)],
  },
  {
    id: 'ratio-revoked',
    about: 'a revoked grant is not a holder: one of two leads is a half',
    rule: { ratio: 0.5, of: lead },
    grants: [
      { role: 'lead', agent: A },
      { role: 'lead', agent: B },
      { role: 'lead', agent: C, revoked: true },
    ],
    votes: [accept(A)],
  },
  {
    id: 'ratio-no-holders',
    about: 'nobody holds the role: zero accepts is at least the ratio of zero holders',
    rule: { ratio: 0.5, of: lead },
    grants: [],
    votes: [accept(OUT)],
  },
  {
    id: 'majority-met',
    about: 'asked by somebody who is not a lead; one lead rejects, then two accept',
    rule: { majority: true, of: lead },
    grants: LEADS,
    votes: [accept(OUT), reject(C), accept(A), accept(B)],
  },
  {
    id: 'majority-tie',
    about: 'one lead accepts, one rejects: a tie is not a majority',
    rule: { majority: true, of: lead },
    grants: LEADS,
    votes: [accept(OUT), reject(B), accept(A)],
  },
  {
    id: 'majority-abstain',
    about: 'an abstention counts neither way',
    rule: { majority: true, of: lead },
    grants: LEADS,
    votes: [accept(OUT), abstain(B), accept(A)],
  },
  {
    id: 'every-met',
    about: 'every lead accepts',
    rule: { every: true, of: lead },
    grants: LEADS,
    votes: [accept(A), accept(B), accept(C)],
  },
  {
    id: 'every-one-short',
    about: 'one lead abstains',
    rule: { every: true, of: lead },
    grants: LEADS,
    votes: [accept(A), accept(B), abstain(C)],
  },
  {
    id: 'every-revoked',
    about: 'the lead who has not voted has had the role revoked',
    rule: { every: true, of: lead },
    grants: [
      { role: 'lead', agent: A },
      { role: 'lead', agent: B },
      { role: 'lead', agent: C, revoked: true },
    ],
    votes: [accept(A), accept(B)],
  },
  {
    id: 'every-no-holders',
    about: 'nobody holds the role: every holder accepts, vacuously',
    rule: { every: true, of: lead },
    grants: [],
    votes: [accept(OUT)],
  },
  {
    id: 'no-veto-first-ask',
    about: 'nothing rejects at the first ask, so the rule alone holds at once',
    rule: { noVeto: true, of: lead },
    grants: LEADS,
    votes: [accept(A)],
  },
  {
    id: 'no-veto-vetoed',
    about: 'two leads, and no lead against: one lead rejects, and two accepts do not move it',
    rule: {
      allOf: [
        { atLeast: 2, of: lead },
        { noVeto: true, of: lead },
      ],
    },
    grants: LEADS,
    votes: [accept(A), reject(C), accept(B)],
  },
  {
    id: 'no-veto-outsider',
    about: 'a rejection by somebody who is not a lead is not a veto',
    rule: {
      allOf: [
        { atLeast: 2, of: lead },
        { noVeto: true, of: lead },
      ],
    },
    grants: LEADS,
    votes: [accept(A), reject(OUT), accept(B)],
  },
  {
    id: 'all-of',
    about: 'two leads, and no veto from anybody: blocked until the rejection is changed',
    rule: { allOf: [{ atLeast: 2, of: lead }, { noVeto: true }] },
    grants: LEADS,
    votes: [accept(A), reject(OUT), accept(B), abstain(OUT), accept(C)],
  },
  {
    id: 'any-of',
    about: 'every lead, or three people: three people accept',
    rule: { anyOf: [{ every: true, of: lead }, { atLeast: 3 }] },
    grants: LEADS,
    votes: [accept(A), accept(OUT), accept(D)],
  },
];

function holdersFor(grants: readonly Grant[]): HoldersOf {
  return (who) => {
    if (who === undefined || who === 'members') return null;
    if (typeof who === 'object' && 'role' in who)
      return new Set(grants.filter((g) => g.role === who.role && !g.revoked).map((g) => g.agent));
    throw new Error(`the vectors name roles only, not ${JSON.stringify(who)}`);
  };
}

function record(c: Case) {
  const holders = holdersFor(c.grants);
  const tally = new Map<string, VoteValue>();
  let movesAt: number | null = null;
  c.votes.forEach((vote, at) => {
    tally.set(vote.by, vote.value);
    if (movesAt === null && vote.value === 'accept' && consensusHolds(c.rule, tally, holders)) movesAt = at;
  });
  return { ...c, holds: consensusHolds(c.rule, tally, holders), movesAt };
}

describe('consensus vectors', () => {
  const made = {
    about:
      'Consensus rules as cases: a rule, the role grants it counts against, the votes in the order cast; whether the rule holds over the last votes, and the vote at which an engine moves the record (null: never). Made from @we/backend-shared by src/consensusVectors.test.ts.',
    cases: CASES.map(record),
  };

  it('re-records to the committed file', () => {
    const text = `${JSON.stringify(made, null, 2)}\n`;
    if (process.env.UPDATE_CONSENSUS_VECTORS) writeFileSync(FILE, text);
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(made);
  });

  it('reaches every form, a tie, zero holders and a revoked holder', () => {
    const forms = new Set(CASES.flatMap((c) => Object.keys(c.rule)));
    expect([...forms].sort()).toEqual(['allOf', 'anyOf', 'atLeast', 'every', 'majority', 'noVeto', 'of', 'ratio']);
    expect(made.cases.map((c) => c.id)).toEqual(expect.arrayContaining(['majority-tie', 'every-no-holders']));
    expect(made.cases.filter((c) => c.grants.some((g) => g.revoked)).length).toBeGreaterThan(1);
    // A vote is on a move somebody asked for, so every case starts with an ask.
    expect(CASES.filter((c) => c.votes[0]?.value !== 'accept').map((c) => c.id)).toEqual([]);
    // Some move and some never do.
    expect(made.cases.some((c) => c.movesAt === null)).toBe(true);
    expect(made.cases.some((c) => c.movesAt !== null)).toBe(true);
  });

  it('says what it could not judge rather than guessing', () => {
    expect(consensusHolds({ atLeast: 1, of: lead }, new Map([[A, 'accept']]), () => undefined)).toBeNull();
    expect(
      consensusHolds({ anyOf: [{ atLeast: 1, of: lead }, { atLeast: 1 }] }, new Map([[A, 'accept']]), (w) =>
        w === undefined ? null : undefined,
      ),
    ).toBe(true);
  });
});
