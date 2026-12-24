/**
 * The relationship members word what the executor answers: credentials (`identity.vrc*`) and
 * admission (`neighbourhood.*Admission`). The guardians port is the fixed-data one and is tested here too.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  createNotConnectedGuardianPort,
  GUARDIAN_DELAY_S,
  TEST_APPROVAL_REQUEST,
  TEST_GUARDIANS,
} from './guardianPort.notConnected';
import {
  admissionReason,
  credentialRefusal,
  type RelationshipClientLike,
  relationshipMembers,
} from './relationshipMembers';

const ME = 'did:test:me';
const OTHER = 'did:test:ana';

const vrc = { id: 'vrc-1', a: OTHER, b: ME, context: 'friend', issuedMs: 1_700_000_000_000 };

function client(overrides: Partial<RelationshipClientLike['identity']> = {}) {
  const neighbourhood = {
    setAdmissionRule: vi.fn(async () => true),
    admissionRule: vi.fn(async () => ({ kind: 'vouches', minCount: 2, context: 'friend', membersOnly: true })),
    requestAdmission: vi.fn(async () => ({ admitted: false, reason: '1 of 2 vouches counted: need more' })),
  };
  const like: RelationshipClientLike = {
    identity: {
      status: async () => ({ did: ME }),
      vrcOffer: async () => ({ did: ME, expires: 1234 }),
      vrcPropose: vi.fn(async () => ({ sealed: 'sealed-1' })),
      vrcReceive: vi.fn(async () => ({ vrc, reply: 'reply-1' })),
      vrcs: async () => [vrc],
      vrcCheck: async () => ({ valid: true }),
      ...overrides,
    },
    neighbourhood,
    perspective: {
      queryLinks: async () => [
        { data: { source: 'admission://members', target: 'did:test:ben' } },
        { data: { source: 'admission://members', target: 'did:test:ben' } },
        { data: { source: 'admission://members', target: 'did:test:cy' } },
      ],
    },
  };
  return { like, neighbourhood };
}

describe('credentialRefusal', () => {
  it('words an expired code and a self scan', () => {
    expect(credentialRefusal(new Error('vrc-offer-expired: offer ended'))).toMatchObject({
      code: 'vrc-offer-expired',
      message: 'This code has run out. Ask them to show a new one.',
    });
    expect(credentialRefusal(new Error('vrc-self: same agent')).code).toBe('vrc-self');
  });

  it('words a key that is no longer valid', () => {
    expect(credentialRefusal(new Error('vrc-key-revoked: key 3')).message).toContain('removed');
  });

  it('marks an unknown failure', () => {
    expect(credentialRefusal(new Error('socket closed')).code).toBe('failed');
  });
});

describe('admissionReason', () => {
  it('words the executor reasons', () => {
    expect(admissionReason('vouched')).toBe('Members vouched for you.');
    expect(admissionReason('already-member')).toBe('You are already a member.');
    expect(admissionReason('1 of 3 vouches counted: x')).toBe(
      '1 of 3 vouches counted. Meet more members to get the rest.',
    );
    expect(admissionReason('something else')).toBe('something else');
  });
});

describe('relationshipMembers', () => {
  it('makes an offer whose code is the executor offer', async () => {
    const offer = await relationshipMembers(client().like).credentialOffer();
    expect(JSON.parse(offer.code)).toEqual({ did: ME, expires: 1234 });
    expect(offer.expires).toBe(1234);
  });

  it('answers an offer with a sealed reply', async () => {
    const { like } = client();
    const step = await relationshipMembers(like).credentialPropose(
      JSON.stringify({ did: OTHER, expires: 9 }),
      'friend',
    );
    expect(step).toEqual({ ok: true, made: false, reply: 'sealed-1' });
    expect(like.identity.vrcPropose).toHaveBeenCalledWith({ did: OTHER, expires: 9 }, 'friend');
  });

  it('refuses a code that is not an offer, in words', async () => {
    const step = await relationshipMembers(client().like).credentialPropose('not json', 'friend');
    expect(step).toMatchObject({ ok: false, code: 'vrc-malformed' });
  });

  it('receives a credential and names the other end', async () => {
    const step = await relationshipMembers(client().like).credentialReceive(' sealed-2 ');
    expect(step).toMatchObject({ ok: true, made: true, reply: 'reply-1' });
    expect(step.ok && step.made && step.credential).toEqual({
      id: 'vrc-1',
      other: OTHER,
      context: 'friend',
      issuedMs: vrc.issuedMs,
    });
  });

  it('turns an executor refusal into a refused step, and throws what it cannot word', async () => {
    const refused = client({
      vrcReceive: async () => {
        throw new Error('vrc-offer-expired: gone');
      },
    });
    expect(await relationshipMembers(refused.like).credentialReceive('x')).toMatchObject({
      ok: false,
      code: 'vrc-offer-expired',
    });
    const broken = client({
      vrcReceive: async () => {
        throw new Error('socket closed');
      },
    });
    await expect(relationshipMembers(broken.like).credentialReceive('x')).rejects.toThrow('socket closed');
  });

  it('lists credentials with the other end', async () => {
    expect(await relationshipMembers(client().like).credentials()).toEqual([
      { id: 'vrc-1', other: OTHER, context: 'friend', issuedMs: vrc.issuedMs },
    ]);
  });

  it('checks a credential: valid, no longer valid, and gone', async () => {
    const members = relationshipMembers(client().like);
    expect(await members.credentialCheck('vrc-1')).toEqual({ valid: true });
    expect(await members.credentialCheck('nope')).toMatchObject({ valid: false, code: 'unknown' });
    const revoked = relationshipMembers(client({ vrcCheck: async () => ({ valid: false, code: 'key-revoked' }) }).like);
    expect(await revoked.credentialCheck('vrc-1')).toMatchObject({ valid: false, code: 'key-revoked' });
  });

  it('reads and sets the admission rule', async () => {
    const { like, neighbourhood } = client();
    const members = relationshipMembers(like);
    expect(await members.admissionRule('space-1')).toEqual({ kind: 'vouches', minCount: 2, context: 'friend' });
    await members.setAdmissionRule('space-1', { kind: 'vouches', minCount: 3, context: 'neighbour' });
    expect(neighbourhood.setAdmissionRule).toHaveBeenCalledWith('space-1', {
      kind: 'vouches',
      minCount: 3,
      context: 'neighbour',
      membersOnly: true,
    });
    await members.setAdmissionRule('space-1', { kind: 'open' });
    expect(neighbourhood.setAdmissionRule).toHaveBeenLastCalledWith('space-1', { kind: 'open' });
  });

  it('words the answer to a join', async () => {
    expect(await relationshipMembers(client().like).requestAdmission('space-1')).toEqual({
      admitted: false,
      reason: '1 of 2 vouches counted. Meet more members to get the rest.',
    });
  });

  it('lists each admitted person once', async () => {
    expect(await relationshipMembers(client().like).admittedMembers('space-1')).toEqual([
      { did: 'did:test:ben' },
      { did: 'did:test:cy' },
    ]);
  });
});

describe('guardianPort.notConnected', () => {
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
      { id: 'pending-test-2', kind: 'recover', dueAtMs: GUARDIAN_DELAY_S * 1000, state: 'pending' },
    ]);
  });
});
