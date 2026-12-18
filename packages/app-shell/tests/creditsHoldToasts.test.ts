/**
 * While a paid host needs credits, its "Add credits to start" screen is the one thing that says why
 * nothing works: no store's failure toast goes over it, whether or not the store knows about credits.
 * Opened from Settings, the screen is a choice, and failures are told as usual.
 *
 * Composed whole, by `composeStores`, over the in-memory backend with a credits port added.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type { CreditAccountReading, CreditsPort } from '@we/backend-shared';
import { afterEach, describe, expect, it } from 'vitest';

import { composeStores } from '../src/shared/composeStores';
import type { StoreRegistry } from '../src/shared/stores/storeRegistry';
import { holdFailuresWhile, type Toasts } from '../src/shared/toasts';
import { neutralContractHost } from './support/contractHost';

const ME = 'did:test:me';

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

function creditsPort(balance: string): CreditsPort & { credit(next: string): void } {
  let reading: CreditAccountReading = {
    account: { id: ME, email: null, balance, walletAddress: null, freeAccess: false },
    settled: true,
  };
  const listeners = new Set<(r: CreditAccountReading) => void>();
  return {
    unit: 'HF',
    currency: 'HoloFuel',
    credit(next) {
      reading = { account: { ...reading.account!, balance: next }, settled: true };
      for (const listener of [...listeners]) listener(reading);
    },
    watchAccount(listener) {
      listeners.add(listener);
      listener(reading);
      return () => listeners.delete(listener);
    },
    onRefused: () => () => {},
    isRefusal: () => false,
    setWalletAddress: async () => true,
    requestCredits: async (amount) => ({ success: true, amount }),
  };
}

/** One composition on a hosted session, recording the failures its stores tell. */
function compose(credits: CreditsPort) {
  const env = neutralContractHost.open(['/']);
  const errors: string[] = [];
  const toasts: Toasts = { ...env.toasts, error: (message) => void errors.push(message) };
  const ports = { ...createInMemoryBackendPorts({ selfId: () => ME }, { agent: { id: ME, unlocked: true } }), credits };
  const backend = { initialize: () => Promise.resolve({ client: {}, ports, hosted: true }) } as never;
  let registry!: StoreRegistry;
  disposers.push(env.reactivity.root(() => (registry = composeStores({ ...env, toasts, backend }))));
  disposers.push(() => env.close());
  return { registry, errors };
}

async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 1));
  expect(ok()).toBe(true);
}

describe('failures while the host needs credits', () => {
  it('are not told over the screen, by a store that knows nothing of credits', async () => {
    const credits = creditsPort('0');
    const { registry, errors } = compose(credits);
    await until(() => registry.sessionStore.creditGate()?.required === true);

    expect(await registry.bundleStore.exportSpace()).toBe(false);
    expect(errors).toEqual([]);

    // Credits arrive: the screen comes down, and a failure is told again.
    credits.credit('5');
    await until(() => registry.sessionStore.creditGate() === null);
    await registry.bundleStore.exportSpace();
    expect(errors).toEqual(['Open a space to save it as an app']);
  });

  it('are told as usual when the person opened the screen from Settings', async () => {
    const { registry, errors } = compose(creditsPort('7'));
    await until(() => registry.sessionStore.billing() !== null);
    registry.sessionStore.addCredits();
    expect(registry.sessionStore.creditGate()?.required).toBe(false);

    await registry.bundleStore.exportSpace();
    expect(errors).toEqual(['Open a space to save it as an app']);
  });
});

describe('holdFailuresWhile', () => {
  it('holds errors and warnings while held, and passes everything else', () => {
    const told: string[] = [];
    const record =
      (kind: string) =>
      (message: string): void =>
        void told.push(`${kind}: ${message}`);
    let held = true;
    const toasts = holdFailuresWhile(
      { info: record('info'), success: record('success'), warning: record('warning'), error: record('error') },
      () => held,
    );
    toasts.error('a');
    toasts.warning('b');
    toasts.info('c');
    toasts.success('d');
    held = false;
    toasts.error('e');
    expect(told).toEqual(['info: c', 'success: d', 'error: e']);
  });
});
