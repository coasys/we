/**
 * The relationship members word what the executor answers: credentials (`identity.vrc*`) and
 * admission (`neighbourhood.*Admission`). The credentials are kept in, and read from, a record port;
 * the executor keeps none. The guardian ports are tested in `guardianPort.test.ts`.
 */
import type { CredentialRecordPort } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { createNotConnectedCredentialRecord } from './credentialRecord.notConnected';
import {
  admissionReason,
  credentialRefusal,
  type RelationshipClientLike,
  relationshipMembers,
} from './relationshipMembers';

const ME = 'did:test:me';
const OTHER = 'did:test:ana';

const vrc = { id: 'vrc-1', a: OTHER, b: ME, context: 'friend', issuedMs: 1_700_000_000_000 };

/** A record that already holds `held`, and remembers what is kept. */
function recordOf(held: unknown[] = [vrc]): CredentialRecordPort & { kept: unknown[] } {
  const kept: unknown[] = [];
  return {
    kept,
    connected: true,
    held: async () => held,
    keep: async (value) => {
      kept.push(value);
    },
  };
}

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
    const offer = await relationshipMembers(client().like, recordOf()).credentialOffer();
    expect(JSON.parse(offer.code)).toEqual({ did: ME, expires: 1234 });
    expect(offer.expires).toBe(1234);
  });

  it('answers an offer with a sealed reply', async () => {
    const { like } = client();
    const step = await relationshipMembers(like, recordOf()).credentialPropose(
      JSON.stringify({ did: OTHER, expires: 9 }),
      'friend',
    );
    expect(step).toEqual({ ok: true, made: false, reply: 'sealed-1' });
    expect(like.identity.vrcPropose).toHaveBeenCalledWith({ did: OTHER, expires: 9 }, 'friend');
  });

  it('refuses a code that is not an offer, in words', async () => {
    const step = await relationshipMembers(client().like, recordOf()).credentialPropose('not json', 'friend');
    expect(step).toMatchObject({ ok: false, code: 'vrc-malformed' });
  });

  it('receives a credential and names the other end', async () => {
    const step = await relationshipMembers(client().like, recordOf()).credentialReceive(' sealed-2 ');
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
    const record = recordOf();
    expect(await relationshipMembers(refused.like, record).credentialReceive('x')).toMatchObject({
      ok: false,
      code: 'vrc-offer-expired',
    });
    const broken = client({
      vrcReceive: async () => {
        throw new Error('socket closed');
      },
    });
    await expect(relationshipMembers(broken.like, record).credentialReceive('x')).rejects.toThrow('socket closed');
    expect(record.kept).toEqual([]);
  });

  it('lists credentials with the other end', async () => {
    expect(await relationshipMembers(client().like, recordOf()).credentials()).toEqual([
      { id: 'vrc-1', other: OTHER, context: 'friend', issuedMs: vrc.issuedMs },
    ]);
  });

  it('checks a credential: valid, no longer valid, and gone', async () => {
    const members = relationshipMembers(client().like, recordOf());
    expect(await members.credentialCheck('vrc-1')).toEqual({ valid: true });
    expect(await members.credentialCheck('nope')).toMatchObject({ valid: false, code: 'unknown' });
    const revoked = relationshipMembers(
      client({ vrcCheck: async () => ({ valid: false, code: 'key-revoked' }) }).like,
      recordOf(),
    );
    expect(await revoked.credentialCheck('vrc-1')).toMatchObject({ valid: false, code: 'key-revoked' });
  });

  it('reads and sets the admission rule', async () => {
    const { like, neighbourhood } = client();
    const members = relationshipMembers(like, recordOf());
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
    expect(await relationshipMembers(client().like, recordOf()).requestAdmission('space-1')).toEqual({
      admitted: false,
      reason: '1 of 2 vouches counted. Meet more members to get the rest.',
    });
  });

  it('lists each admitted person once', async () => {
    expect(await relationshipMembers(client().like, recordOf()).admittedMembers('space-1')).toEqual([
      { did: 'did:test:ben' },
      { did: 'did:test:cy' },
    ]);
  });
});

describe('credentials and the record', () => {
  it('writes the credential the executor made to the record, once for each message', async () => {
    const record = recordOf();
    const members = relationshipMembers(client().like, record);
    await members.credentialReceive('proposal');
    await members.credentialReceive('accept');
    expect(record.kept).toEqual([vrc, vrc]);
  });

  it('does not answer a made credential the record could not keep', async () => {
    const record = recordOf();
    record.keep = async () => {
      throw new Error('the store is out of reach');
    };
    await expect(relationshipMembers(client().like, record).credentialReceive('x')).rejects.toThrow('out of reach');
  });

  it('lists what the record holds, not what the executor says', async () => {
    const other = { ...vrc, id: 'vrc-2', a: ME, b: 'did:test:ben', issuedMs: 5 };
    expect(await relationshipMembers(client().like, recordOf([vrc, other])).credentials()).toEqual([
      { id: 'vrc-1', other: OTHER, context: 'friend', issuedMs: vrc.issuedMs },
      { id: 'vrc-2', other: 'did:test:ben', context: 'friend', issuedMs: 5 },
    ]);
    expect(await relationshipMembers(client().like, recordOf([])).credentials()).toEqual([]);
  });

  it('hands the credentials the record holds to the executor when asking to join', async () => {
    const { like, neighbourhood } = client();
    await relationshipMembers(like, recordOf([vrc])).requestAdmission('space-1');
    expect(neighbourhood.requestAdmission).toHaveBeenCalledWith('space-1', [vrc]);
  });

  it('checks the credential the record holds, by id', async () => {
    const { like } = client({ vrcCheck: vi.fn(async () => ({ valid: true })) });
    await relationshipMembers(like, recordOf([vrc])).credentialCheck('vrc-1');
    expect(like.identity.vrcCheck).toHaveBeenCalledWith(vrc);
  });
});

describe('credentialRecord.notConnected', () => {
  it('keeps a credential once however often it is written, and refuses one with no id', async () => {
    const record = createNotConnectedCredentialRecord();
    expect(record.connected).toBe(false);
    await record.keep(vrc);
    await record.keep({ ...vrc });
    expect(await record.held()).toEqual([vrc]);
    await expect(record.keep({ context: 'friend' })).rejects.toThrow('not a credential');
    await expect(record.keep(null)).rejects.toThrow('not a credential');
  });

  it('keeps nothing between two records: it lasts for one session', async () => {
    await createNotConnectedCredentialRecord().keep(vrc);
    expect(await createNotConnectedCredentialRecord().held()).toEqual([]);
  });
});
