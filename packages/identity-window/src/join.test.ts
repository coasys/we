import { describe, expect, it, vi } from 'vitest';

import { backPath } from './back';
import { createJoin, JOIN_WAIT_SECONDS, type JoinKey, reason, STORE_UNREACHABLE, storeNotAnswering } from './join';

const words = { unprotected: 'In software.', alreadyLinked: 'Linked.', keyFallback: 'a key' };

function key(over: Partial<JoinKey> = {}): JoinKey {
  return {
    status: async () => ({ keys: null, identity: null, pending: null, protection: 'hardware' }),
    create: async () => ({ protection: 'software' }),
    join: async () => ({ did: 'did:x', matchCode: '4821', progress: { state: 'waiting' } }),
    waitJoined: async () => ({ progress: { state: 'joined', did: 'did:x' } }),
    identityStatus: async () => ({ keyId: 'k1' }),
    cancelJoin: async () => undefined,
    ...over,
  };
}

describe('createJoin', () => {
  it('refuses a device that is linked already', async () => {
    const join = createJoin(
      key({ status: async () => ({ keys: {}, identity: {}, pending: null, protection: 'software' }) }),
      words,
      () => false,
    );
    expect(await join.begin()).toEqual({ screen: 'failed', message: 'Linked.' });
  });
  it('makes the key when there is none, and warns when it is kept in software', async () => {
    const create = vi.fn(async () => ({ protection: 'software' }));
    const join = createJoin(key({ create }), words, () => false);
    expect(await join.begin()).toEqual({ screen: 'enter-offer', error: null });
    expect(create).toHaveBeenCalled();
    const card = await join.offer('link', 'Laptop');
    expect(card).toMatchObject({ screen: 'device-match', code: '4821', notice: 'In software.' });
  });
  it('resumes the code of a claim already posted', async () => {
    const pending = { did: 'did:p', matchCode: '1111' };
    const join = createJoin(
      key({ status: async () => ({ keys: {}, identity: null, pending, protection: 'hardware' }) }),
      words,
      () => false,
    );
    expect(await join.begin()).toMatchObject({ screen: 'device-match', code: '1111', did: 'did:p' });
  });
  it('sends the hint, and falls back to the default one', async () => {
    const send = vi.fn(async (_: { link: string; hint?: string }) => ({
      did: 'd',
      matchCode: '1',
      progress: { state: 'waiting' as const },
    }));
    const join = createJoin(key({ join: send }), words, () => false, 'Phone');
    await join.offer('l');
    await join.offer('l', 'Mine');
    expect(send.mock.calls.map((c) => c[0])).toEqual([
      { link: 'l', hint: 'Phone' },
      { link: 'l', hint: 'Mine' },
    ]);
  });
  it('shows the offer again with its reason, keeping the link', async () => {
    const join = createJoin(key({ join: async () => Promise.reject(new Error('Ended.')) }), words, () => false);
    expect(await join.offer('l')).toEqual({ screen: 'enter-offer', error: 'Ended.', link: 'l' });
  });
  it('says the store does not answer, on the card', async () => {
    const join = createJoin(
      key({ join: async () => ({ did: 'd', matchCode: '1', progress: { state: 'waiting', detail: 'unreachable' } }) }),
      words,
      () => false,
    );
    expect(await join.offer('l')).toMatchObject({ notice: STORE_UNREACHABLE });
  });
  it('waits, then names the joined key, or the fallback', async () => {
    const wait = vi.fn(async () => ({ progress: { state: 'joined' as const, did: 'did:x' } }));
    const join = createJoin(key({ waitJoined: wait }), words, () => false);
    expect(await join.wait()).toEqual({ screen: 'joined', did: 'did:x', keyId: 'k1' });
    expect(wait).toHaveBeenCalledWith({ seconds: JOIN_WAIT_SECONDS });
    const bare = createJoin(key({ identityStatus: async () => Promise.reject(new Error('x')) }), words, () => false);
    expect(await bare.wait()).toMatchObject({ keyId: 'a key' });
  });
  it('fails with the reason an offer ended, and when cancelled', async () => {
    const ended = createJoin(
      key({ waitJoined: async () => ({ progress: { state: 'ended', reason: 'Declined.' } }) }),
      words,
      () => false,
    );
    expect(await ended.wait()).toEqual({ screen: 'failed', message: 'Declined.' });
    const gone = createJoin(key(), words, () => true);
    expect(await gone.wait()).toEqual({ screen: 'failed', message: 'Cancelled.' });
  });
  it('drops the claim, and ignores a key that cannot', async () => {
    const join = createJoin(key({ cancelJoin: async () => Promise.reject(new Error('x')) }), words, () => false);
    await expect(join.cancel()).resolves.toBeUndefined();
  });
});

describe('reason and storeNotAnswering', () => {
  it('reads an error’s words', () => {
    expect(reason(new Error('a'))).toBe('a');
    expect(reason({ message: 'b' })).toBe('b');
    expect(reason('c')).toBe('c');
    expect(reason(null)).toBe('Something went wrong.');
  });
  it('is only a waiting claim the store failed', () => {
    expect(storeNotAnswering({ state: 'waiting', detail: 'unreachable' })).toBe(true);
    expect(storeNotAnswering({ state: 'waiting', detail: 'http 502' })).toBe(true);
    expect(storeNotAnswering({ state: 'waiting', detail: 'open' })).toBe(false);
    expect(storeNotAnswering({ state: 'ended', detail: 'unreachable' })).toBe(false);
  });
});

describe('backPath', () => {
  const origin = 'https://we.example';
  it('keeps a local path and sends anything else to the start', () => {
    expect(backPath('?back=%2Fspace%3Fa%3D1', origin)).toBe('/space?a=1');
    expect(backPath('', origin)).toBe('/');
    expect(backPath('?back=https%3A%2F%2Fevil.example%2F', origin)).toBe('/');
    expect(backPath('?back=%2F%2Fevil.example', origin)).toBe('/');
    expect(backPath('?back=%2F%09%2Fevil.example', origin)).toBe('/');
    expect(backPath('?back=%5C%5Cevil', origin)).toBe('/');
  });
});
