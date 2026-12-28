/**
 * The relationship members with a custody service behind them: the credential record, the guardian
 * flows, and the exchange that hands the custody service the sealed text instead of the executor.
 */
import type { IdentityChange } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { custodyGuardianFlows, custodyRelationships, readKept } from './custodyRelationships';
import { type Ad4mCustodyHost, type Ad4mCustodyRecord, createAd4mIdentityPort } from './identityPort';
import { relationshipMembers } from './relationshipMembers';

const ME = 'did:test:me';
const OTHER = 'did:test:ana';
const vrc = { id: 'vrc-1', a: OTHER, b: ME, context: 'friend', issuedMs: 1_700_000_000_000 };

function recordOf(answer: unknown = { vrc, reply: null }): Ad4mCustodyRecord & {
  keepCredential: ReturnType<typeof vi.fn>;
} {
  return {
    credentials: vi.fn(async () => [{ did: OTHER, context: 'friend', madeAtMs: vrc.issuedMs, credential: vrc }]),
    keepCredential: vi.fn(async () => answer),
  };
}

function custodyOf(
  record: Ad4mCustodyRecord,
  outcome: 'done' | 'cancelled' | 'failed' = 'done',
): Ad4mCustodyHost & { record: Ad4mCustodyRecord; open: ReturnType<typeof vi.fn> } {
  return {
    open: vi.fn(async (_change: IdentityChange) => outcome),
    publicState: vi.fn(async () => ({ did: ME, holdsMaster: { index: 0 }, unlock: 'os' as const })),
    record,
  };
}

function executor() {
  return {
    status: async () => ({ did: ME, pending: [{ id: 'h1', kind: 'guard', dueAtMs: 5000, state: 'pending' }] }),
    vrcOffer: async () => ({ did: ME, expires: 1 }),
    vrcPropose: vi.fn(async () => ({ sealed: 'sealed-1' })),
    vrcReceive: vi.fn(async () => ({ vrc, reply: 'executor-reply' })),
    vrcCheck: vi.fn(async () => ({ valid: true })),
  };
}

describe('readKept', () => {
  it('takes the credential and, for a proposal, the accept beside it', () => {
    expect(readKept({ vrc, reply: null })).toEqual({ vrc, reply: null });
    expect(readKept({ vrc, reply: 'accept-1' })).toEqual({ vrc, reply: 'accept-1' });
    expect(readKept({ vrc, reply: 4 })).toEqual({ vrc, reply: null });
  });
});

describe('the credential exchange with custody present', () => {
  it('hands the sealed text to the custody service and never asks the executor to open it', async () => {
    const record = recordOf();
    const identity = executor();
    const members = relationshipMembers({ identity }, custodyRelationships(custodyOf(record)).credentials!);
    const step = await members.credentialReceive(' sealed-proposal ');
    expect(record.keepCredential).toHaveBeenCalledExactlyOnceWith('sealed-proposal');
    expect(identity.vrcReceive).not.toHaveBeenCalled();
    expect(step).toEqual({
      ok: true,
      made: true,
      credential: { id: 'vrc-1', other: OTHER, context: 'friend', issuedMs: vrc.issuedMs },
      reply: null,
    });
  });

  it('carries the accept when the custody service hands it back', async () => {
    const members = relationshipMembers(
      { identity: executor() },
      custodyRelationships(custodyOf(recordOf({ vrc, reply: 'accept-1' }))).credentials!,
    );
    expect(await members.credentialReceive('sealed')).toMatchObject({ ok: true, reply: 'accept-1' });
  });

  it('words a refusal of the executor that the custody service passes on, and throws the rest', async () => {
    const refusing = recordOf();
    refusing.keepCredential.mockRejectedValueOnce(new Error('vrc-offer-expired: gone'));
    const members = relationshipMembers(
      { identity: executor() },
      custodyRelationships(custodyOf(refusing)).credentials!,
    );
    expect(await members.credentialReceive('x')).toMatchObject({ ok: false, code: 'vrc-offer-expired' });
    refusing.keepCredential.mockRejectedValueOnce(new Error('another step is open'));
    await expect(members.credentialReceive('x')).rejects.toThrow('another step is open');
  });

  it('reads the credentials from the record, each as the executor made it', async () => {
    const record = recordOf();
    const credentials = custodyRelationships(custodyOf(record)).credentials!;
    expect(await credentials.held()).toEqual([vrc]);
    expect(credentials.connected).toBe(true);
    const members = relationshipMembers({ identity: executor() }, credentials);
    expect(await members.credentials()).toEqual([
      { id: 'vrc-1', other: OTHER, context: 'friend', issuedMs: vrc.issuedMs },
    ]);
    await expect(credentials.keep(vrc)).rejects.toThrow('sealed message');
  });
});

describe('the guardian flows over custody', () => {
  it('runs each flow as the custody service’s step and answers how it ended', async () => {
    const custody = custodyOf(recordOf());
    const flows = custodyGuardianFlows(custody);
    expect(flows.connected).toBe(true);
    expect(await flows.openGuardians()).toBe('done');
    expect(await flows.openApproveRecovery()).toBe('done');
    expect(await flows.openRecover()).toBe('done');
    expect(await flows.openKeepShare!()).toBe('done');
    expect(custody.open.mock.calls.map(([change]) => change)).toEqual([
      { kind: 'choose-guardians' },
      { kind: 'approve-recovery' },
      { kind: 'recover-with-guardians' },
      { kind: 'accept-share' },
    ]);
  });

  it('cancels a pending change with the cancel-pending step, and reports a failure', async () => {
    const custody = custodyOf(recordOf());
    await custodyGuardianFlows(custody).cancelPending('h1');
    expect(custody.open).toHaveBeenCalledWith({ kind: 'cancel-pending', id: 'h1' });
    await expect(custodyGuardianFlows(custodyOf(recordOf(), 'failed')).cancelPending('h1')).rejects.toThrow(
      "The change wasn't cancelled",
    );
    await expect(custodyGuardianFlows(custodyOf(recordOf(), 'cancelled')).cancelPending('h1')).resolves.toBeUndefined();
  });

  it('claims nothing about the guardians in force and has no inbox of requests', async () => {
    const flows = custodyGuardianFlows(custodyOf(recordOf()));
    expect(await flows.guardians()).toBeNull();
    expect(await flows.approvalRequests()).toEqual([]);
  });
});

describe('the identity port with a custody service that keeps the record', () => {
  it('uses the record and the flows from custody, and still reads the pending changes from the executor', async () => {
    const record = recordOf();
    const identity = executor();
    const port = createAd4mIdentityPort({ identity } as never, custodyOf(record));
    expect(port.guardians!.connected).toBe(true);
    expect(await port.guardians!.pendingChanges()).toEqual([
      { id: 'h1', kind: 'guard', dueAtMs: 5000, state: 'pending', reason: null, canCancel: true },
    ]);
    await port.credentialReceive!('sealed');
    expect(record.keepCredential).toHaveBeenCalledWith('sealed');
    expect(identity.vrcReceive).not.toHaveBeenCalled();
  });

  it('keeps the stand-ins where the custody service has no record', async () => {
    const identity = executor();
    const { record: _record, ...plain } = custodyOf(recordOf());
    const port = createAd4mIdentityPort({ identity } as never, plain);
    expect(port.guardians!.connected).toBe(false);
    await port.credentialReceive!('sealed');
    expect(identity.vrcReceive).toHaveBeenCalledWith('sealed');
  });
});
