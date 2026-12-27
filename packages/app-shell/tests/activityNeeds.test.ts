/**
 * What waits on somebody in a space's workflows: which moves their answer counts toward, and how a
 * step reads as a row.
 */
import type { WorkflowDefinition, WorkflowItem } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { assignedNeeds, stepNeed, stepsOf, waitingSteps, whoCounts } from '../src/shared/activityNeeds';

const ME = 'did:key:me';
const ROSA = 'did:key:rosa';

const decision: WorkflowDefinition = {
  name: 'HouseDecision',
  entities: ['Proposal'],
  states: [
    { name: 'TalkedOver' },
    { name: 'PutToTheHouse' },
    { name: 'Settled', requires: [{ kind: 'approvals', count: 3 }] },
  ],
  transitions: [
    { from: 'TalkedOver', to: 'PutToTheHouse', name: 'Put it to the house' },
    { from: 'PutToTheHouse', to: 'Settled', name: 'Agree' },
  ],
};

const run = (record: string, approvers: string[], more: Partial<WorkflowItem> = {}): WorkflowItem => ({
  record,
  state: 'PutToTheHouse',
  waiting: [{ to: 'Settled', approvers, askedAt: 1_700_000_000_000 }],
  stalled: false,
  ...more,
});

describe('what a workflow waits on the person for', () => {
  it('is a move asked for that their answer counts toward and that they have not answered', () => {
    const runs = [
      {
        definition: decision,
        items: [
          run('open', [ROSA]),
          run('answered', [ROSA, ME]),
          run('against', [ROSA], { waiting: [{ to: 'Settled', approvers: [ROSA], rejecters: [ME] }] }),
          run('stuck', [ROSA], { stalled: true }),
        ],
      },
    ];
    expect(waitingSteps(runs, [ME], () => true).map((w) => w.item.record)).toEqual(['open']);
    // Nobody's answer counts where who counts says no.
    expect(waitingSteps(runs, [ME], () => false)).toEqual([]);
  });

  it('asks nothing of anybody for a state that takes no agreement, nor for one counting a slot not wired', () => {
    expect(whoCounts(decision, 'PutToTheHouse')).toBe(false);
    expect(whoCounts(decision, 'Settled')).toBe(null);
    const slotted: WorkflowDefinition = {
      ...decision,
      states: [{ name: 'A' }, { name: 'B', requires: [{ kind: 'approvals', count: 1, from: { slot: 'reviewer' } }] }],
    };
    expect(whoCounts(slotted, 'B')).toBe(false);
  });

  it('reads as the record, how far its agreement has come, and the line of steps', () => {
    const [waiting] = waitingSteps([{ definition: decision, items: [run('p1', [ROSA])] }], [ME], () => true);
    const need = stepNeed(waiting, { id: 'p1', title: 'Paint the stairwell', details: 'A yellow.' }, []);
    expect(need).toMatchObject({
      id: 'step:HouseDecision:p1:Settled',
      kind: 'step',
      author: ROSA,
      at: new Date(1_700_000_000_000).toISOString(),
      about: 'Paint the stairwell',
      text: 'A yellow.',
      note: 'Needs 3 before it moves on · 1 so far',
      needed: 3,
      soFar: 1,
      opens: 'p1',
      entity: 'Proposal',
      run: 'p1',
      stateLabel: 'Put to the house',
      agree: 'Agree',
    });
    expect(stepsOf(decision, 'PutToTheHouse', 'Settled').map((s) => s.stage)).toEqual(['done', 'current', 'asked']);
  });
});

describe('what somebody else gave the person', () => {
  it('is a part of a kind that is not an answer, written by another member', () => {
    const kinds = [
      { slug: 'assignee', name: 'Assigned', reflexive: false },
      { slug: 'going', name: 'Going', reflexive: true },
    ];
    const node = { id: 'bins', title: 'Bins out', __subjectClass: 'Chore' };
    const needs = assignedNeeds(
      [
        { id: 'i1', agent: ME, kind: 'assignee', author: ROSA, createdAt: '2026-12-18T10:00:00.000Z', node },
        { id: 'i2', agent: ME, kind: 'assignee', author: ME, node },
        { id: 'i3', agent: ME, kind: 'going', author: ROSA, node },
        { id: 'i4', agent: ROSA, kind: 'assignee', author: ME, node },
      ],
      kinds,
      [ME],
    );
    expect(needs).toEqual([
      expect.objectContaining({
        id: 'assigned:i1',
        about: 'Bins out',
        entity: 'Chore',
        opens: 'bins',
        involvement: 'i1',
        part: 'assignee',
        partName: 'Assigned',
      }),
    ]);
  });
});
