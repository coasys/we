/**
 * `canAt`: every action on a record, open or closed with why — the parts the agreement test against
 * the backend (`canAtAgrees.test.ts`) does not reach: what is pending before the rules arrive, a board's
 * worth of records at once, a workflow entered by its first move, who counts toward a move, evidence
 * that cannot be told, and `can`/`why` reading one action of it.
 */
import { roleHolders, type WorkflowDefinition } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import type { CanAnswer } from '../src/shared/canAt';
import type { CanStanding } from '../src/shared/canStanding';
import { can, canAt, why } from '../src/shared/sources/can';
import { COMMUNITY_POLICY, policyView } from '../src/shared/spacePolicy';

const ME = 'did:me';
const view = (loaded = true) => policyView(COMMUNITY_POLICY, { roles: [], creator: 'did:admin' }, ME, loaded);

const REVIEW: WorkflowDefinition = {
  name: 'review',
  entities: ['TaskBlock'],
  states: [
    { name: 'draft' },
    {
      name: 'done',
      requires: [
        { kind: 'approvals', count: 2, from: { entity: 'TaskInvolvement', agentField: 'agent', recordField: 'task' } },
        { kind: 'evidence', entity: 'TextBlock', via: { field: 'about' } },
      ],
    },
  ],
  transitions: [{ from: 'draft', to: 'done' }],
};

const standing = (overrides: Partial<CanStanding> = {}): CanStanding => ({
  recordType: () => ({ relations: [] }),
  workflowsOn: () => [],
  agreement: () => undefined,
  dids: () => [ME],
  ...overrides,
});
const host = (s: CanStanding = standing(), loaded = true) => ({
  personOf: (did: string) => did,
  policy: () => view(loaded),
  standing: () => s,
});

const mine = { id: 't1', author: ME, title: 'Mine' };
const theirs = { id: 't2', author: 'did:them', title: 'Theirs' };

describe('canAt', () => {
  it('lists every write on a record, open or closed, with what to send', () => {
    const answer = canAt({ record: theirs, entity: 'TaskBlock' }, host()) as CanAnswer;
    expect(answer.status).toEqual({ state: 'ready' });
    // Under the community preset anybody may move a card's status, only its author anything else.
    expect(answer.actions.find((a) => a.name === 'TaskBlock.edit')?.send).toEqual({
      invoke: 'record.update',
      args: ['TaskBlock', 't2'],
      params: [{ name: 'fields', type: 'object', rules: [{ only: ['status'] }] }],
    });
    expect(answer.closed.find((a) => a.name === 'TaskBlock.delete')).toMatchObject({ why: 'not-permitted' });
  });

  it('opens every write, and any field of one, where nobody is held to the rules, read or not', () => {
    for (const loaded of [true, false]) {
      const free = { ...host(), policy: () => ({ ...view(loaded), enforced: false }) };
      const answer = canAt({ record: theirs, entity: 'TaskBlock' }, free) as CanAnswer;
      expect(answer.status).toEqual({ state: 'ready' });
      expect(answer.closed).toEqual([]);
      expect(answer.pending).toEqual([]);
      expect(answer.actions.find((a) => a.name === 'TaskBlock.edit')?.send?.params).toEqual([
        { name: 'fields', type: 'object', rules: [] },
      ]);
      expect(can({ action: 'Policy.edit' }, free)).toBe(true);
      expect(why({ action: 'TaskBlock.delete', record: theirs }, free)).toBeNull();
    }
    // What a kind of record is, is not a rule of the space's: an append-only one stays closed.
    const ledger = { ...host(standing({ recordType: () => ({ relations: [], appendOnly: true }) })) };
    const free = { ...ledger, policy: () => ({ ...view(), enforced: false }) };
    expect((canAt({ record: theirs, entity: 'Entry' }, free) as CanAnswer).closed.map((c) => c.why)).toEqual([
      'append-only',
      'append-only',
    ]);
  });

  it('says pending, and refuses nothing, before the rules arrive', () => {
    const answer = canAt({ record: mine, entity: 'TaskBlock' }, host(standing(), false)) as CanAnswer;
    expect(answer.status.state).toBe('loading');
    expect(answer.actions).toEqual([]);
    expect(answer.closed).toEqual([]);
    expect(answer.pending.map((a) => a.name)).toEqual(['TaskBlock.edit', 'TaskBlock.delete']);
  });

  it('closes an append-only kind’s edits whatever the rules say', () => {
    const answer = canAt(
      { record: mine, entity: 'RoleGrant' },
      host(standing({ recordType: () => ({ relations: [], appendOnly: true }) })),
    ) as CanAnswer;
    expect(answer.closed.map((a) => [a.name, a.why])).toEqual([
      ['RoleGrant.edit', 'append-only'],
      ['RoleGrant.delete', 'append-only'],
    ]);
  });

  it('is loading while the record’s workflows have not been read', () => {
    const answer = canAt({ record: mine, entity: 'TaskBlock' }, host(standing({ workflowsOn: () => undefined })));
    expect((answer as CanAnswer).status.state).toBe('loading');
  });

  it('answers a board of records at once, by id', () => {
    const answers = canAt({ records: [mine, theirs, { title: 'no id' }], entity: 'TaskBlock' }, host()) as Record<
      string,
      CanAnswer
    >;
    expect(Object.keys(answers)).toEqual(['t1', 't2']);
    expect(answers.t1.actions.some((a) => a.name === 'TaskBlock.delete')).toBe(true);
    expect(answers.t2.actions.some((a) => a.name === 'TaskBlock.delete')).toBe(false);
  });

  it('offers the moves out of where a record would enter a workflow entered by its first move', () => {
    const answer = canAt(
      { record: mine, entity: 'TaskBlock' },
      host(
        standing({
          workflowsOn: () => [{ definition: REVIEW, startable: false, item: null, entersAt: 'draft' }],
        }),
      ),
    ) as CanAnswer;
    expect(answer.actions.find((a) => a.workflow === 'review')).toMatchObject({
      name: 'review.done.propose',
      send: { invoke: 'workflows.move', args: ['review', 't1', 'done'] },
    });
    expect(answer.actions.some((a) => a.kind === 'start')).toBe(false);
  });

  it('says whose asks count, and what it could not tell, from the rows a template passes', () => {
    const inDraft = {
      record: 't1',
      state: 'draft',
      waiting: [{ to: 'done', approvers: ['did:other'] }],
      stalled: false,
    };
    const s = standing({ workflowsOn: () => [{ definition: REVIEW, startable: true, item: inDraft }] });
    const unknown = (canAt({ record: mine, entity: 'TaskBlock' }, host(s)) as CanAnswer).actions.find(
      (a) => a.to === 'done',
    );
    expect(unknown).toMatchObject({
      name: 'review.done.vote',
      counts: { yes: null, agreed: null, need: 2 },
      unchecked: ['evidence'],
    });

    const related = {
      TaskInvolvement: [
        { agent: ME, task: 't1' },
        { agent: 'did:other', task: 't9' },
      ],
      TextBlock: [{ id: 'x', about: 't1' }],
    };
    const told = (canAt({ record: mine, entity: 'TaskBlock', related }, host(s)) as CanAnswer).actions.find(
      (a) => a.to === 'done',
    );
    expect(told).toMatchObject({ counts: { yes: true, agreed: 0, need: 2 } });
    expect(told?.unchecked).toBeUndefined();

    const nothingThere = canAt({ record: mine, entity: 'TaskBlock', related: { ...related, TextBlock: [] } }, host(s));
    expect((nothingThere as CanAnswer).closed.find((a) => a.to === 'done')).toMatchObject({ why: 'unmet' });
  });

  it('counts the holders of a role, less the grants a revocation names', () => {
    const SIGN: WorkflowDefinition = {
      name: 'sign',
      entities: ['TaskBlock'],
      states: [
        { name: 'draft' },
        { name: 'signed', requires: [{ kind: 'approvals', count: 1, from: roleHolders('lead') }] },
      ],
      transitions: [{ from: 'draft', to: 'signed' }],
    };
    const item = {
      record: 't1',
      state: 'draft',
      waiting: [{ to: 'signed', approvers: ['did:other'] }],
      stalled: false,
    };
    const s = standing({ workflowsOn: () => [{ definition: SIGN, startable: true, item }] });
    const RoleGrant = [
      { id: 'g-me', role: 'lead', agent: ME },
      { id: 'g-other', role: 'lead', agent: 'did:other' },
    ];
    const signed = (related: Record<string, Record<string, unknown>[]>) =>
      (canAt({ record: mine, entity: 'TaskBlock', related }, host(s)) as CanAnswer).actions.find(
        (a) => a.to === 'signed',
      );

    // Without the revocations, nobody can tell who still holds the role.
    expect(signed({ RoleGrant })).toMatchObject({ counts: { yes: null, agreed: null, need: 1 } });
    expect(signed({ RoleGrant, RoleRevocation: [] })).toMatchObject({ counts: { yes: true, agreed: 1, need: 1 } });
    expect(signed({ RoleGrant, RoleRevocation: [{ id: 'r1', grant: 'g-other' }] })).toMatchObject({
      counts: { yes: true, agreed: 0, need: 1 },
    });
    expect(signed({ RoleGrant, RoleRevocation: [{ id: 'r1', grant: 'g-me' }] })).toMatchObject({
      counts: { yes: false, agreed: 1, need: 1 },
    });
  });

  it('answers nothing for input it cannot read', () => {
    expect(canAt(undefined)).toMatchObject({ at: null, actions: [], closed: [], pending: [] });
    expect(canAt({ entity: 'TaskBlock' }, host())).toMatchObject({ at: null, actions: [] });
  });
});

describe('can and why, as one action of canAt', () => {
  it('judge a move by where the record stands, when the host knows it', () => {
    const inDraft = { record: 't1', state: 'draft', waiting: [], stalled: false };
    const s = standing({
      workflowsOn: () => [
        {
          definition: {
            ...REVIEW,
            states: [{ name: 'draft' }, { name: 'done' }, { name: 'gone' }],
            transitions: [{ from: 'draft', to: 'done' }],
          },
          startable: true,
          item: inDraft,
        },
      ],
    });
    expect(can({ action: 'review.done.propose', record: mine }, host(s))).toBe(true);
    expect(why({ action: 'review.gone.propose', record: mine }, host(s))?.why).toBe('not-allowed');
    // With no record, only the rules judge it.
    expect(can({ action: 'review.gone.propose' }, host(s))).toBe(true);
  });

  it('say append-only for a kind the host knows is', () => {
    const s = standing({ recordType: (entity) => ({ relations: [], appendOnly: entity === 'RoleGrant' }) });
    expect(why({ action: 'RoleGrant.delete', record: mine }, host(s))?.why).toBe('append-only');
    expect(why({ action: 'TaskBlock.delete', record: mine }, host(s))).toBeNull();
  });

  it('judge Wiring.edit by the rules, since a new version is written and no wiring is edited', () => {
    const s = standing({ recordType: () => ({ relations: [], appendOnly: true }) });
    const admin = { ...host(s), policy: () => ({ ...view(), roles: ['admin'] }) };
    expect(can({ action: 'Wiring.edit' }, admin)).toBe(true);
    expect(why({ action: 'Wiring.edit' }, host(s))?.why).toBe('not-permitted');
    expect(can({ action: 'Wiring.edit' }, { ...host(s), policy: () => ({ ...view(), enforced: false }) })).toBe(true);
    // The record itself is still kept as it was written.
    const answer = canAt({ record: mine, entity: 'Wiring' }, admin) as CanAnswer;
    expect(answer.closed.map((a) => a.why)).toContain('append-only');
  });
});
