/**
 * An app's slots and how a space fills them: the wiring a set-up writes, the workflow a space holds
 * under it, and which version of a wiring is in force.
 */
import type { WorkflowDefinition } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  readWiringEntries,
  rewired,
  slotNeedsOf,
  slotUsesOf,
  unwiredOf,
  wiredWorkflow,
  wiringFor,
  wiringsInForce,
} from '../src/shared/wiring';

const REVIEW: WorkflowDefinition = {
  name: 'review',
  entities: ['Note'],
  states: [
    { name: 'draft' },
    { name: 'checked', requires: [{ kind: 'approvals', count: 1, from: { slot: 'reviewing' } }] },
    { name: 'signed', requires: [{ kind: 'approvals', count: 2, from: { slot: 'reviewer' } }] },
    {
      name: 'archived',
      requires: [{ kind: 'approvals', count: 1, from: { entity: 'RoleGrant', agentField: 'agent' } }],
    },
  ],
  transitions: [
    { from: 'draft', to: 'checked' },
    { from: 'checked', to: 'signed' },
    { from: 'signed', to: 'archived' },
  ],
};

const NEEDS = slotNeedsOf({
  needsRoles: [{ slot: 'reviewer', hint: 'Who signs a piece off' }],
  needsParts: [{ slot: 'reviewing', hint: 'The people reviewing a piece' }],
});

const fromAt = (definition: WorkflowDefinition, state: string) =>
  definition.states.find((s) => s.name === state)?.requires?.find((r) => r.kind === 'approvals')?.from;

describe('an app’s slots', () => {
  it('lists its role slots, then its part slots, and where its workflows count each', () => {
    expect(NEEDS.map(({ slot, kind }) => `${kind}:${slot}`)).toEqual(['role:reviewer', 'part:reviewing']);
    expect(Object.fromEntries(slotUsesOf([REVIEW]))).toEqual({
      reviewing: [{ workflow: 'review', state: 'checked' }],
      reviewer: [{ workflow: 'review', state: 'signed' }],
    });
  });

  it('fills a new slot only with a role or kind of the slot’s own name, and keeps what the space wired', () => {
    const first = wiringFor(NEEDS, [REVIEW], { roles: ['admin', 'editor'], kinds: ['reviewing'] });
    expect(first.map((entry) => [entry.slot, entry.to])).toEqual([
      ['reviewer', undefined],
      ['reviewing', 'reviewing'],
    ]);
    expect(unwiredOf(first)).toEqual(['reviewer']);

    // Wired by hand to a role of another name, it stays so when the space is set up again.
    const wired = rewired(first, 'reviewer', 'editor');
    const again = wiringFor(NEEDS, [REVIEW], { roles: ['admin', 'editor', 'reviewer'], kinds: [] }, wired);
    expect(again.find((entry) => entry.slot === 'reviewer')?.to).toBe('editor');
    // So does one left unwired on purpose: the guess is for a slot the space has not seen.
    const left = rewired(wired, 'reviewing', null);
    expect(wiringFor(NEEDS, [REVIEW], { roles: [], kinds: ['reviewing'] }, left)[1].to).toBeUndefined();
  });

  it('fills each counted step with what wires it, leaves an unwired one a slot, and touches nothing else', () => {
    const entries = rewired(wiringFor(NEEDS, [REVIEW], { roles: [], kinds: ['reviewing'] }), 'reviewer', null);
    const held = wiredWorkflow(REVIEW, entries);
    expect(fromAt(held, 'checked')).toEqual({
      entity: 'Involvement',
      agentField: 'agent',
      where: { kind: 'reviewing' },
      recordField: 'node',
    });
    expect(fromAt(held, 'signed')).toEqual({ slot: 'reviewer' });
    expect(fromAt(held, 'archived')).toEqual(fromAt(REVIEW, 'archived'));

    // Rewired later, the workflow as installed — its slots already filled — is reached by the steps listed.
    const rewiredHeld = wiredWorkflow(held, rewired(entries, 'reviewer', 'editor'));
    expect(fromAt(rewiredHeld, 'signed')).toEqual({
      entity: 'RoleGrant',
      agentField: 'agent',
      where: { role: 'editor' },
      // A revoked grant does not hold the role: grants a revocation names are not counted.
      revokedBy: { entity: 'RoleRevocation', field: 'grant' },
    });
    expect(fromAt(wiredWorkflow(rewiredHeld, rewired(entries, 'reviewing', null)), 'checked')).toEqual({
      slot: 'reviewing',
    });
  });

  it('takes the newest version of each app’s wiring, and reads a stored one leniently', () => {
    const entries = wiringFor(NEEDS, [REVIEW], { roles: [], kinds: [] });
    const inForce = wiringsInForce([
      { id: 'a', bundle: 'review', slots: JSON.stringify(entries), createdAt: '2026-12-01T00:00:00Z' },
      {
        id: 'b',
        bundle: 'review',
        slots: JSON.stringify(rewired(entries, 'reviewer', 'editor')),
        createdAt: '2026-12-02T00:00:00Z',
      },
      { id: 'c', bundle: 'other', slots: [], createdAt: '2026-12-01T00:00:00Z' },
    ]);
    expect(inForce.get('review')?.id).toBe('b');
    expect(inForce.get('review')?.entries[0].to).toBe('editor');
    expect(inForce.get('other')?.entries).toEqual([]);

    expect(readWiringEntries('not json')).toEqual([]);
    expect(
      readWiringEntries([
        { slot: 'x', kind: 'neither' },
        { slot: 'y', kind: 'role', to: 'admin' },
      ]),
    ).toEqual([{ slot: 'y', kind: 'role', hint: '', to: 'admin', uses: [] }]);
  });
});
