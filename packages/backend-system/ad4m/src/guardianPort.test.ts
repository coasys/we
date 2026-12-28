/**
 * The guardian port: the changes that wait are read from the executor (`identity.status`, field
 * `pending`); the flows that need the vault come from a flows port, here the not-connected one.
 */
import { describe, expect, it } from 'vitest';

import {
  createNotConnectedGuardianFlows,
  createNotConnectedGuardianPort,
  GUARDIAN_DELAY_S,
  NOT_CONNECTED_CANCEL,
  TEST_APPROVAL_REQUEST,
  TEST_GUARDIANS,
} from './guardianFlows.notConnected';
import { createAd4mGuardianPort, readPendingChanges } from './guardianPort';

const status = (pending: unknown) => ({ did: 'did:test:me', pending });

describe('readPendingChanges', () => {
  it('reads the executor’s pending field and keeps the store’s reason for a failure', () => {
    const changes = readPendingChanges(
      status([
        { id: 'h1', kind: 'guard', dueAtMs: 5000, state: 'pending' },
        { id: 'h2', kind: 'recover', dueAtMs: 6000, state: 'failed', reason: 'a credential is too young' },
        { id: 'h3', kind: 'recover', dueAtMs: 7000, state: 'cancelled' },
      ]),
      true,
    );
    expect(changes).toEqual([
      { id: 'h1', kind: 'guard', dueAtMs: 5000, state: 'pending', reason: null, canCancel: true },
      {
        id: 'h2',
        kind: 'recover',
        dueAtMs: 6000,
        state: 'failed',
        reason: 'a credential is too young',
        canCancel: false,
      },
      { id: 'h3', kind: 'recover', dueAtMs: 7000, state: 'cancelled', reason: null, canCancel: false },
    ]);
  });

  it('cannot cancel where no master key is reachable', () => {
    const [change] = readPendingChanges(status([{ id: 'h1', kind: 'guard', dueAtMs: 1, state: 'pending' }]), false);
    expect(change.canCancel).toBe(false);
  });

  it('leaves out what it cannot read and answers an empty list for no field', () => {
    expect(readPendingChanges(status([{ id: 1 }, { id: 'x', kind: 'other', state: 'pending' }, null]), true)).toEqual(
      [],
    );
    expect(readPendingChanges({ did: null }, true)).toEqual([]);
    expect(readPendingChanges(null, true)).toEqual([]);
  });
});

describe('createAd4mGuardianPort', () => {
  it('reads the changes from the executor, not from the flows', async () => {
    const flows = createNotConnectedGuardianFlows(() => 0);
    await flows.openGuardians();
    const port = createAd4mGuardianPort(
      async () => status([{ id: 'real-1', kind: 'guard', dueAtMs: 9, state: 'pending' }]),
      flows,
    );
    expect((await port.pendingChanges()).map((c) => c.id)).toEqual(['real-1']);
    expect(port.connected).toBe(false);
    expect((await port.pendingChanges())[0].canCancel).toBe(false);
  });

  it('cannot cancel a real change while the flows are not connected', async () => {
    const port = createAd4mGuardianPort(async () => status([]), createNotConnectedGuardianFlows());
    await expect(port.cancelPending('real-1')).rejects.toThrow(NOT_CONNECTED_CANCEL);
  });

  it('lets a connected flows port cancel', async () => {
    const cancelled: string[] = [];
    const flows = {
      ...createNotConnectedGuardianFlows(),
      connected: true,
      cancelPending: async (id: string) => {
        cancelled.push(id);
      },
    };
    const port = createAd4mGuardianPort(
      async () => status([{ id: 'real-1', kind: 'recover', dueAtMs: 9, state: 'pending' }]),
      flows,
    );
    expect((await port.pendingChanges())[0].canCancel).toBe(true);
    await port.cancelPending('real-1');
    expect(cancelled).toEqual(['real-1']);
  });
});

describe('guardianFlows.notConnected', () => {
  it('starts empty, sets the fixed guardians with a pending change, and cancels it', async () => {
    const port = createNotConnectedGuardianPort(() => 1000);
    expect(await port.guardians()).toBeNull();
    expect(await port.openGuardians()).toBe('done');
    expect(await port.guardians()).toEqual({ guardians: TEST_GUARDIANS, threshold: 2, delayS: GUARDIAN_DELAY_S });
    const [change] = await port.pendingChanges();
    expect(change).toMatchObject({ kind: 'guard', state: 'pending', dueAtMs: 1000 + GUARDIAN_DELAY_S * 1000 });
    await port.cancelPending(change.id);
    expect((await port.pendingChanges())[0].state).toBe('cancelled');
  });

  it('holds one request, and takes it away once approved', async () => {
    const port = createNotConnectedGuardianPort();
    expect(await port.approvalRequests()).toEqual([TEST_APPROVAL_REQUEST]);
    await port.openApproveRecovery(TEST_APPROVAL_REQUEST);
    expect(await port.approvalRequests()).toEqual([]);
  });

  it('starts a recovery that waits for the delay', async () => {
    const port = createNotConnectedGuardianPort(() => 0);
    await port.openRecover();
    expect(await port.pendingChanges()).toEqual([
      { id: 'pending-test-2', kind: 'recover', dueAtMs: GUARDIAN_DELAY_S * 1000, state: 'pending', canCancel: true },
    ]);
  });
});

describe('createAd4mGuardianPort: keeping a guardian code', () => {
  it('offers it only where the flows do, and reads the changes from the status either way', async () => {
    const without = createAd4mGuardianPort(async () => status([]), createNotConnectedGuardianFlows());
    expect(without.openKeepShare).toBeUndefined();

    const flows = { ...createNotConnectedGuardianFlows(), openKeepShare: async () => 'done' as const };
    const port = createAd4mGuardianPort(
      async () => status([{ id: 'h1', kind: 'guard', dueAtMs: 5000, state: 'pending' }]),
      flows,
    );
    expect(await port.openKeepShare?.()).toBe('done');
    expect((await port.pendingChanges()).map((c) => c.id)).toEqual(['h1']);
  });
});
