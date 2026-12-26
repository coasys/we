/**
 * The hosted account: when does a person on a host that charges have to add credits before the app
 * starts, and what do the stores do while that is asked.
 *
 * The decision is a pure function of the account and whether the session is hosted, so it is tested
 * as one; the rest runs the module over a fake credits port whose account the test moves.
 * Run once under each engine (Solid, the test port, Vue).
 */
import type { CreditAccount, CreditAccountReading, CreditsPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ACCOUNT_READ_PATIENCE_MS,
  createHostedAccount,
  creditsOf,
  gateOpens,
  type HostedAccount,
  needsCredits,
} from '../src/shared/connect/hostedAccount';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { reactivityPorts } from './support/engines';

const account = (over: Partial<CreditAccount> = {}): CreditAccount => ({
  id: 'did:key:a',
  email: 'a@example.org',
  balance: '0',
  walletAddress: null,
  freeAccess: false,
  ...over,
});

describe('the gate decision', () => {
  it('stays down for a host that gives this person free access', () => {
    expect(gateOpens({ hosted: true, account: account({ freeAccess: true }) })).toBe(false);
  });
  it('stays down for a paid account with credit', () => {
    expect(gateOpens({ hosted: true, account: account({ balance: '12.5' }) })).toBe(false);
  });
  it('opens for a paid account with none left', () => {
    expect(gateOpens({ hosted: true, account: account({ balance: '0' }) })).toBe(true);
    expect(gateOpens({ hosted: true, account: account({ balance: '0.000000' }) })).toBe(true);
    expect(gateOpens({ hosted: true, account: account({ balance: '-3' }) })).toBe(true);
  });
  it('stays down for unlimited credits', () => {
    expect(gateOpens({ hosted: true, account: account({ balance: 'unlimited' }) })).toBe(false);
    expect(gateOpens({ hosted: true, account: account({ balance: 'Unlimited' }) })).toBe(false);
  });
  it('never opens for a local operator session, whatever the account says', () => {
    expect(gateOpens({ hosted: false, account: account() })).toBe(false);
  });
  it('does not open on a balance it cannot read, or on no account at all', () => {
    expect(gateOpens({ hosted: true, account: account({ balance: 'soon' }) })).toBe(false);
    expect(gateOpens({ hosted: true, account: null })).toBe(false);
    expect(needsCredits(undefined)).toBe(false);
  });
  it('reads balances as numbers, unlimited as infinite, and nonsense as null', () => {
    expect(creditsOf('3.25')).toBe(3.25);
    expect(creditsOf('unlimited')).toBe(Infinity);
    expect(creditsOf('')).toBeNull();
    expect(creditsOf(undefined)).toBeNull();
  });
});

/** What the fake host refuses a call with; the fake port recognises its own words. */
const REFUSAL = 'Insufficient compute credits';

/** A fake credits port: an account the test moves, and the calls the screen makes. */
function fakeClient(first: CreditAccountReading) {
  let reading = first;
  const listeners = new Set<(r: CreditAccountReading) => void>();
  const refusals = new Set<() => void>();
  const calls = { wallet: [] as string[], payment: [] as string[] };
  const behaviour = {
    payment: async (amount: string): Promise<{ success: boolean; amount: string }> => ({ success: true, amount }),
    wallet: async (_address: string): Promise<boolean> => true,
  };
  const client: CreditsPort = {
    unit: 'HF',
    currency: 'HoloFuel',
    watchAccount(listener) {
      listeners.add(listener);
      listener(reading);
      return () => listeners.delete(listener);
    },
    onRefused(listener) {
      refusals.add(listener);
      return () => refusals.delete(listener);
    },
    isRefusal: (error) => String((error as { message?: unknown } | null)?.message ?? error).includes(REFUSAL),
    async setWalletAddress(address) {
      calls.wallet.push(address);
      return behaviour.wallet(address);
    },
    async requestCredits(amount) {
      calls.payment.push(amount);
      return behaviour.payment(amount);
    },
  };
  return {
    calls,
    behaviour,
    listeners,
    move(next: CreditAccountReading) {
      reading = next;
      for (const listener of [...listeners]) listener(next);
    },
    refuse() {
      for (const listener of [...refusals]) listener();
    },
    client,
  };
}

const fresh = (value: CreditAccount): CreditAccountReading => ({ account: value, settled: true });
const unread: CreditAccountReading = { account: null, settled: false };

describe.each(reactivityPorts)('the hosted account under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let hosted: HostedAccount;

  beforeEach(() => {
    vi.useFakeTimers();
    reactivity = makePort();
    hosted = createHostedAccount({ reactivity, timers: createTestPlatform().timers });
  });
  afterEach(() => {
    hosted.detach();
    vi.useRealTimers();
  });

  it('opens the gate for a hosted paid account with nothing, showing the balance in HF', () => {
    const fake = fakeClient(fresh(account({ walletAddress: 'hw-1' })));
    hosted.attach(fake.client, true);
    expect(hosted.view()).toEqual({
      balance: '0 HF',
      walletAddress: 'hw-1',
      unit: 'HF',
      status: 'idle',
      message: '',
      required: true,
    });
  });

  it('stays down for free access, for credit, for unlimited and for a session that is not hosted', () => {
    for (const given of [account({ freeAccess: true }), account({ balance: '4' }), account({ balance: 'unlimited' })]) {
      hosted.attach(fakeClient(fresh(given)).client, true);
      expect(hosted.view()).toBeNull();
    }
    hosted.attach(fakeClient(fresh(account())).client, false);
    expect(hosted.view()).toBeNull();
  });

  describe('before the account has been read', () => {
    it('opened from Settings, says no balance instead of "0 HF"', () => {
      const fake = fakeClient(unread);
      hosted.attach(fake.client, true);
      hosted.open();
      expect(hosted.view()).toMatchObject({ balance: '', required: false });

      fake.move(fresh(account({ balance: '12' })));
      expect(hosted.view()?.balance).toBe('12 HF');
    });

    it('raised by a refusal that came first, says no balance instead of "0 HF"', () => {
      const fake = fakeClient(unread);
      hosted.attach(fake.client, true);
      fake.refuse();
      expect(hosted.view()?.balance).toBe('');
    });

    it('still says "0 HF" for an account that was read and is empty', () => {
      hosted.attach(fakeClient(fresh(account())).client, true);
      expect(hosted.view()?.balance).toBe('0 HF');
    });
  });

  it('closes when credits arrive, and opens again if they run out', () => {
    const fake = fakeClient(fresh(account()));
    hosted.attach(fake.client, true);
    expect(hosted.view()).not.toBeNull();

    fake.move(fresh(account({ balance: '10' })));
    expect(hosted.view()).toBeNull();

    fake.move(fresh(account({ balance: '0' })));
    expect(hosted.view()).not.toBeNull();
  });

  it('closes when the host starts giving free access', () => {
    const fake = fakeClient(fresh(account()));
    hosted.attach(fake.client, true);
    fake.move(fresh(account({ freeAccess: true })));
    expect(hosted.view()).toBeNull();
  });

  describe('a refusal from the host (onRefused)', () => {
    it('opens the gate on an account that still reads as having credit', () => {
      const fake = fakeClient(fresh(account({ balance: '0.5' })));
      hosted.attach(fake.client, true);
      expect(hosted.view()).toBeNull();

      fake.refuse();
      expect(hosted.view()?.balance).toBe('0.5 HF');
    });

    it('closes only once the balance has grown past what it was at the refusal', () => {
      const fake = fakeClient(fresh(account({ balance: '0.5' })));
      hosted.attach(fake.client, true);
      fake.refuse();

      fake.move(fresh(account({ balance: '0.5' })));
      expect(hosted.view()).not.toBeNull();
      fake.move(fresh(account({ balance: '3' })));
      expect(hosted.view()).toBeNull();
    });

    it('is ignored when the host gives free access, and on a session that is not hosted', () => {
      const free = fakeClient(fresh(account({ freeAccess: true })));
      hosted.attach(free.client, true);
      free.refuse();
      expect(hosted.view()).toBeNull();

      const local = fakeClient(fresh(account({ balance: '5' })));
      hosted.attach(local.client, false);
      local.refuse();
      expect(hosted.view()).toBeNull();
    });

    it('is no longer listened to once the session is over', () => {
      const fake = fakeClient(fresh(account({ balance: '5' })));
      hosted.attach(fake.client, true);
      hosted.detach();
      fake.refuse();
      expect(hosted.view()).toBeNull();
      expect(fake.listeners.size).toBe(0);
    });
  });

  describe('a store that was refused', () => {
    it('is told to stay quiet while the gate is up, and runs again once, after it closes', async () => {
      const fake = fakeClient(fresh(account()));
      hosted.attach(fake.client, true);
      const retry = vi.fn();

      expect(hosted.refused(new Error('403 Insufficient compute credits'), 'profile:name', retry)).toBe(true);
      // A second refusal of the same work replaces the first retry rather than adding one.
      expect(hosted.refused(new Error('Insufficient compute credits'), 'profile:name', retry)).toBe(true);
      expect(retry).not.toHaveBeenCalled();

      fake.move(fresh(account({ balance: '8' })));
      await vi.advanceTimersByTimeAsync(0);
      expect(retry).toHaveBeenCalledTimes(1);

      fake.move(fresh(account({ balance: '9' })));
      await vi.advanceTimersByTimeAsync(0);
      expect(retry).toHaveBeenCalledTimes(1);
    });

    it('is not told to stay quiet about any other error, or on a session that is not hosted', () => {
      hosted.attach(fakeClient(fresh(account())).client, true);
      expect(hosted.refused(new Error('offline'), 'k', vi.fn())).toBe(false);

      hosted.attach(fakeClient(fresh(account())).client, false);
      expect(hosted.refused(new Error('Insufficient compute credits'), 'k', vi.fn())).toBe(false);
    });

    it('raises the gate when the refusal is the first sign of it', () => {
      const fake = fakeClient(fresh(account({ balance: '2' })));
      hosted.attach(fake.client, true);
      expect(hosted.refused(new Error('Insufficient compute credits'), 'dataset:system', vi.fn())).toBe(true);
      expect(hosted.view()).not.toBeNull();
    });

    it('does not run a retry for a session that ended before credits came', async () => {
      const fake = fakeClient(fresh(account()));
      hosted.attach(fake.client, true);
      const retry = vi.fn();
      hosted.refused(new Error('Insufficient compute credits'), 'k', retry);
      hosted.detach();
      await vi.advanceTimersByTimeAsync(0);
      expect(retry).not.toHaveBeenCalled();
    });
  });

  describe('whenAllowed, which the load after unlock waits on', () => {
    it('resolves at once for a session that is not hosted', async () => {
      hosted.attach(fakeClient(fresh(account())).client, false);
      await expect(hosted.whenAllowed()).resolves.toBeUndefined();
    });

    it('resolves at once for an account with credit', async () => {
      hosted.attach(fakeClient(fresh(account({ balance: '3' }))).client, true);
      await expect(hosted.whenAllowed()).resolves.toBeUndefined();
    });

    it('waits while the gate is up, and resolves when credits arrive', async () => {
      const fake = fakeClient(fresh(account()));
      hosted.attach(fake.client, true);
      let done = false;
      void hosted.whenAllowed().then(() => (done = true));
      await vi.advanceTimersByTimeAsync(10);
      expect(done).toBe(false);

      fake.move(fresh(account({ balance: '2' })));
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
    });

    it('waits for the first read of the account, and starts without it when the host never answers', async () => {
      const fake = fakeClient(unread);
      hosted.attach(fake.client, true);
      let done = false;
      void hosted.whenAllowed().then(() => (done = true));
      await vi.advanceTimersByTimeAsync(ACCOUNT_READ_PATIENCE_MS - 1);
      expect(done).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      expect(hosted.view()).toBeNull();
    });

    it('resolves when the session ends, so nothing waits on a gate that is gone', async () => {
      hosted.attach(fakeClient(fresh(account())).client, true);
      let done = false;
      void hosted.whenAllowed().then(() => (done = true));
      hosted.detach();
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
    });
  });

  describe('topping up', () => {
    it('saves the wallet address, asks the host for the payment, and says it is waiting', async () => {
      const fake = fakeClient(fresh(account()));
      hosted.attach(fake.client, true);

      await hosted.topUp('hw-9', '10');

      expect(fake.calls).toEqual({ wallet: ['hw-9'], payment: ['10'] });
      expect(hosted.view()?.status).toBe('waiting');
      expect(hosted.view()?.message).toContain('10 HF');
    });

    it('does not request payment after detaching during a wallet save', async () => {
      const fake = fakeClient(fresh(account()));
      let finish!: (saved: boolean) => void;
      fake.behaviour.wallet = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      hosted.attach(fake.client, true);
      const pending = hosted.topUp('hw-new', '10');
      hosted.detach();
      finish(true);
      await pending;
      expect(fake.calls.payment).toEqual([]);
      expect(hosted.view()).toBeNull();
    });

    it('does not let an old payment completion change a new gate', async () => {
      const old = fakeClient(fresh(account({ walletAddress: 'hw-1' })));
      let finish!: (answer: { success: boolean; amount: string }) => void;
      old.behaviour.payment = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      hosted.attach(old.client, true);
      const pending = hosted.topUp('hw-1', '5');
      hosted.detach();
      const next = fakeClient(fresh(account()));
      hosted.attach(next.client, true);
      const before = hosted.view();
      finish({ success: true, amount: '5' });
      await pending;
      expect(hosted.view()).toEqual(before);
    });

    it('does not save an address the host already has', async () => {
      const fake = fakeClient(fresh(account({ walletAddress: 'hw-1' })));
      hosted.attach(fake.client, true);
      await hosted.topUp('hw-1', '5');
      expect(fake.calls).toEqual({ wallet: [], payment: ['5'] });
    });

    it('is requesting while the host is asked, and asks once however often it is pressed', async () => {
      const fake = fakeClient(fresh(account({ walletAddress: 'hw-1' })));
      let finish!: () => void;
      fake.behaviour.payment = (amount) =>
        new Promise((resolve) => {
          finish = () => resolve({ success: true, amount: amount });
        });
      hosted.attach(fake.client, true);

      const first = hosted.topUp('hw-1', '5');
      void hosted.topUp('hw-1', '5');
      expect(hosted.view()?.status).toBe('requesting');
      await vi.advanceTimersByTimeAsync(0);
      finish();
      await first;

      expect(fake.calls.payment).toEqual(['5']);
      expect(hosted.view()?.status).toBe('waiting');
    });

    it('shows the host’s own sentence when the request fails, unchanged', async () => {
      const sentence = 'The host is still syncing the Unyt currency network…';
      const fake = fakeClient(fresh(account({ walletAddress: 'hw-1' })));
      fake.behaviour.payment = async () => {
        throw new Error(sentence);
      };
      hosted.attach(fake.client, true);

      await hosted.topUp('hw-1', '5');

      expect(hosted.view()).toMatchObject({ status: 'failed', message: sentence });
    });

    it('drops the transport prefix from the host’s sentence', async () => {
      const fake = fakeClient(fresh(account({ walletAddress: 'hw-1' })));
      fake.behaviour.payment = async () => {
        throw new Error('RPC error 500: That is not a HoloFuel wallet address.');
      };
      hosted.attach(fake.client, true);

      await hosted.topUp('hw-1', '5');

      expect(hosted.view()).toMatchObject({ status: 'failed', message: 'That is not a HoloFuel wallet address.' });
    });

    it('says so in plain words for a missing address, an unusable amount and a refused request', async () => {
      const fake = fakeClient(fresh(account()));
      hosted.attach(fake.client, true);

      await hosted.topUp('  ', '5');
      expect(hosted.view()).toMatchObject({ status: 'failed', message: 'Enter your HoloFuel wallet address.' });

      await hosted.topUp('hw-1', 'lots');
      expect(hosted.view()).toMatchObject({ status: 'failed', message: 'Enter an amount above 0.' });
      await hosted.topUp('hw-1', '0');
      expect(hosted.view()?.message).toBe('Enter an amount above 0.');

      fake.behaviour.payment = async () => ({ success: false, amount: '5' });
      await hosted.topUp('hw-1', '5');
      expect(hosted.view()).toMatchObject({
        status: 'failed',
        message: 'The host did not accept the payment request.',
      });

      fake.behaviour.wallet = async () => false;
      await hosted.topUp('hw-2', '5');
      expect(hosted.view()?.message).toBe('The host did not accept that wallet address.');
    });

    it('can be tried again after a failure, and the screen closes when the credits arrive', async () => {
      const fake = fakeClient(fresh(account({ walletAddress: 'hw-1' })));
      fake.behaviour.payment = async () => {
        throw new Error('The host is still syncing the Unyt currency network…');
      };
      hosted.attach(fake.client, true);
      await hosted.topUp('hw-1', '5');
      expect(hosted.view()?.status).toBe('failed');

      fake.behaviour.payment = async (amount) => ({ success: true, amount: amount });
      await hosted.topUp('hw-1', '5');
      expect(hosted.view()?.status).toBe('waiting');

      fake.move(fresh(account({ balance: '5', walletAddress: 'hw-1' })));
      expect(hosted.view()).toBeNull();
    });

    it('does nothing while the gate is down', async () => {
      const fake = fakeClient(fresh(account({ balance: '5' })));
      hosted.attach(fake.client, true);
      await hosted.topUp('hw-1', '5');
      expect(fake.calls).toEqual({ wallet: [], payment: [] });
    });
  });

  describe('billing, for Settings, at any time', () => {
    it('is the live balance of a hosted session, with the gate down', () => {
      const fake = fakeClient(fresh(account({ balance: '12.5' })));
      hosted.attach(fake.client, true);
      expect(hosted.view()).toBeNull();
      expect(hosted.billing()).toEqual({ free: false, balance: '12.5 HF' });

      fake.move(fresh(account({ balance: '9' })));
      expect(hosted.billing()).toEqual({ free: false, balance: '9 HF' });
    });

    it('says a host that gives free access charges nothing', () => {
      hosted.attach(fakeClient(fresh(account({ freeAccess: true, balance: '0' }))).client, true);
      expect(hosted.billing()).toEqual({ free: true, balance: '0 HF' });
    });

    it('is nothing off a hosted session, before the host has said, and after detach', () => {
      hosted.attach(fakeClient(fresh(account())).client, false);
      expect(hosted.billing()).toBeNull();
      hosted.attach(fakeClient(unread).client, true);
      expect(hosted.billing()).toBeNull();
      hosted.attach(fakeClient(fresh(account({ balance: '3' }))).client, true);
      expect(hosted.billing()).not.toBeNull();
      hosted.detach();
      expect(hosted.billing()).toBeNull();
    });
  });

  describe('opened from Settings, before the host asks', () => {
    it('opens the same screen with credit in hand, not required, and tops up through it', async () => {
      const fake = fakeClient(fresh(account({ balance: '4', walletAddress: 'hw-1' })));
      hosted.attach(fake.client, true);
      expect(hosted.view()).toBeNull();

      hosted.open();
      expect(hosted.view()).toEqual({
        balance: '4 HF',
        walletAddress: 'hw-1',
        unit: 'HF',
        status: 'idle',
        message: '',
        required: false,
      });

      await hosted.topUp('hw-1', '10');
      expect(fake.calls.payment).toEqual(['10']);
      expect(hosted.view()?.status).toBe('waiting');
    });

    it('stays up through balance changes, until the person closes it', () => {
      const fake = fakeClient(fresh(account({ balance: '4' })));
      hosted.attach(fake.client, true);
      hosted.open();
      fake.move(fresh(account({ balance: '14' })));
      expect(hosted.view()).toMatchObject({ balance: '14 HF', required: false });
      hosted.dismiss();
      expect(hosted.view()).toBeNull();
    });

    it('becomes required when the balance runs out under it, and then cannot be closed', () => {
      const fake = fakeClient(fresh(account({ balance: '4' })));
      hosted.attach(fake.client, true);
      hosted.open();
      fake.move(fresh(account({ balance: '0' })));
      expect(hosted.view()).toMatchObject({ required: true });
      hosted.dismiss();
      expect(hosted.view()).not.toBeNull();
    });

    it('cannot close the screen the host asked for', () => {
      hosted.attach(fakeClient(fresh(account())).client, true);
      hosted.dismiss();
      expect(hosted.view()).toMatchObject({ required: true });
    });

    it('does nothing off a hosted session, and for a session that is not attached', () => {
      hosted.open();
      expect(hosted.view()).toBeNull();
      hosted.attach(fakeClient(fresh(account({ balance: '4' }))).client, false);
      hosted.open();
      expect(hosted.view()).toBeNull();
    });
  });
});
