/**
 * The credits port over the SDK's hosted account: the live value read as the contract's readings,
 * the executor's refusal recognised by its words, and the top-up calls passed through.
 */
import { describe, expect, it } from 'vitest';

import {
  createAd4mCreditsPort,
  type CreditsClientLike,
  type HostingUserInfoLike,
  isInsufficientCredits,
} from '../src/creditsPort';

type Snapshot = { state: string; value: HostingUserInfoLike | undefined };

function fakeClient(first: Snapshot) {
  let snapshot = first;
  const listeners = new Set<(s: Snapshot) => void>();
  const refusals = new Set<(error: unknown) => void>();
  const calls = { wallet: [] as string[], payment: [] as string[] };
  const client: CreditsClientLike = {
    agent: {
      hostingUserInfo: () => ({
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      }),
      async setHotWalletAddress(address) {
        calls.wallet.push(address);
        return true;
      },
      async requestPayment(amountHOT) {
        calls.payment.push(amountHOT);
        return { success: true, amountHOT };
      },
    },
    onInsufficientCredits(callback) {
      refusals.add(callback);
      return () => refusals.delete(callback);
    },
  };
  return {
    client,
    calls,
    move(next: Snapshot) {
      snapshot = next;
      for (const listener of [...listeners]) listener(next);
    },
    refuse() {
      for (const listener of [...refusals]) listener(new Error('Insufficient compute credits'));
    },
  };
}

const info: HostingUserInfoLike = {
  did: 'did:key:a',
  remainingCredits: '0',
  hotWalletAddress: 'uhCAkwallet',
  freeAccess: false,
};

describe('the AD4M credits port', () => {
  it('is absent for a client without the hosted-account calls', () => {
    expect(createAd4mCreditsPort({})).toBeUndefined();
    expect(createAd4mCreditsPort(null)).toBeUndefined();
    expect(createAd4mCreditsPort({ agent: { hostingUserInfo: () => null } })).toBeUndefined();
  });

  it('reads the account in the contract’s words, settled once a read has answered or failed', () => {
    const fake = fakeClient({ state: 'loading', value: undefined });
    const port = createAd4mCreditsPort(fake.client)!;
    const readings: unknown[] = [];
    const stop = port.watchAccount((reading) => readings.push(reading));
    expect(readings).toEqual([{ account: null, settled: false }]);

    fake.move({ state: 'fresh', value: info });
    expect(readings.at(-1)).toEqual({
      account: { id: 'did:key:a', email: null, balance: '0', walletAddress: 'uhCAkwallet', freeAccess: false },
      settled: true,
    });
    fake.move({ state: 'stale', value: { ...info, remainingCredits: '4' } });
    expect(readings.at(-1)).toMatchObject({ account: { balance: '4' }, settled: false });
    fake.move({ state: 'error', value: undefined });
    expect(readings.at(-1)).toEqual({ account: null, settled: true });

    stop();
    fake.move({ state: 'fresh', value: info });
    expect(readings).toHaveLength(4);
  });

  it('passes each refusal on, and stops when asked', () => {
    const fake = fakeClient({ state: 'fresh', value: info });
    const port = createAd4mCreditsPort(fake.client)!;
    let heard = 0;
    const stop = port.onRefused(() => heard++);
    fake.refuse();
    stop();
    fake.refuse();
    expect(heard).toBe(1);
  });

  it('recognises the executor’s refusal by its words, in whatever shape the error arrives', () => {
    expect(isInsufficientCredits(new Error('403: Insufficient compute credits'))).toBe(true);
    expect(isInsufficientCredits({ message: 'insufficient compute credits' })).toBe(true);
    expect(isInsufficientCredits('Insufficient compute credits')).toBe(true);
    expect(isInsufficientCredits(new Error('offline'))).toBe(false);
    expect(isInsufficientCredits(null)).toBe(false);
  });

  it('records the wallet and asks it for a payment in HoloFuel', async () => {
    const fake = fakeClient({ state: 'fresh', value: info });
    const port = createAd4mCreditsPort(fake.client)!;
    expect([port.unit, port.currency]).toEqual(['HF', 'HoloFuel']);
    expect(await port.setWalletAddress('uhCAknew')).toBe(true);
    expect(await port.requestCredits('5')).toEqual({ success: true, amount: '5' });
    expect(fake.calls).toEqual({ wallet: ['uhCAknew'], payment: ['5'] });
  });
});
