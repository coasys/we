/**
 * platformStore: the person's account with the Coasys platform, over a fake fetch and a fake signer.
 * The store signs in with a challenge, a signature made by the person's own executor, and a session;
 * keeps the token in memory; signs in again once on a 401; and words everything in credits.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue).
 */
import type { PlatformProof, PlatformSignRequest } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { platformApiOf } from '../src/shared/platformApi';
import { accountView } from '../src/shared/platformRows';
import type { PlatformFetch } from '../src/shared/platformSession';
import { createPlatformStore, type PlatformStore } from '../src/shared/stores/PlatformStore';
import { reactivityPorts } from './support/engines';

const ORIGIN = 'https://api.example.org';
const DID = 'did:key:z6MkPerson';

interface Sent {
  method: string;
  path: string;
  auth: string | null;
  body: Record<string, unknown> | undefined;
}

/** A platform that answers by route, in order, and remembers what it was asked. */
function fakePlatform() {
  const sent: Sent[] = [];
  const routes = new Map<string, { status: number; body: unknown }[]>();
  /** The next answers to `METHOD path`: the last one repeats. */
  const on = (key: string, ...answers: { status?: number; body?: unknown }[]) =>
    routes.set(
      key,
      answers.map((a) => ({ status: a.status ?? 200, body: a.body ?? null })),
    );
  let nonces = 0;
  const fetch: PlatformFetch = async (url, init) => {
    const path = url.replace(ORIGIN, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    sent.push({ method: init.method, path, auth: init.headers.authorization ?? null, body });
    const key = `${init.method} ${path.split('?')[0]}`;
    if (key === 'POST /v1/auth/challenge')
      return {
        status: 200,
        json: async () => ({ nonce: `nonce-${++nonces}`, audience: ORIGIN, executor: 'did:key:exec', expiresAt: 1 }),
      };
    const queue = routes.get(key);
    if (!queue) return { status: 404, json: async () => ({ error: { code: 'no-route', message: key } }) };
    const answer = queue.length > 1 ? queue.shift()! : queue[0]!;
    return { status: answer.status, json: async () => answer.body };
  };
  return {
    fetch,
    sent,
    on,
    actions: () => sent.filter((s) => s.path === '/v1/auth/challenge').map((s) => s.body?.action),
  };
}

const summary = (over: Record<string, unknown> = {}) => ({
  plan: 'pro_monthly',
  status: 'active',
  unit: 'credit',
  balances: { planGrantMicro: 800_000_000, topUpMicro: 250_000_000 },
  balanceMicro: 1_050_000_000,
  debtMicro: 0,
  creditLimitMicro: 0,
  spendableMicro: 1_050_000_000,
  hasStripeCustomer: true,
  subscription: { status: 'active', currentPeriodEnd: 1_799_798_400, cancelAtPeriodEnd: false },
  executor: null,
  entries: [],
  ...over,
});

const catalog = {
  unit: 'credit',
  termsVersion: '2026-12',
  plans: [
    {
      id: 'free',
      allowanceMicro: 100_000_000,
      usageLimitMicro: 0,
      executorTier: 'none',
      maxSpaces: 3,
      storageBytes: 0,
    },
    {
      id: 'pro_monthly',
      allowanceMicro: 1_000_000_000,
      usageLimitMicro: 0,
      executorTier: 'standard',
      maxSpaces: 20,
      storageBytes: 5e9,
    },
  ],
  packs: [{ id: 'pack_500', creditsMicro: 500_000_000 }],
};

const entry = (id: number, delta: number, kind = 'usage') => ({
  id,
  accountId: 'acc',
  bucket: 'top_up',
  deltaMicro: delta,
  kind,
  ref: '',
  idempotencyKey: `k${id}`,
  createdAt: 1_799_798_400_000,
});

/** A signed-in person's routes. */
function signedIn(p: ReturnType<typeof fakePlatform>, over: { summary?: Record<string, unknown> } = {}) {
  p.on('GET /v1/billing/catalog', { body: catalog });
  p.on('POST /v1/auth/session', { body: { accessToken: 'tok-1', expiresIn: 600, accountId: 'acc' } });
  p.on('GET /v1/accounts/me', {
    body: { accountId: 'acc', did: DID, plan: 'pro_monthly', status: 'active', emailVerified: true },
  });
  p.on('GET /v1/billing/summary', { body: summary(over.summary) });
  p.on('GET /v1/billing/entries', {
    body: { entries: [entry(9, -3_000_000), entry(8, 500_000_000, 'purchase')], next: 8 },
  });
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let did: Accessor<string>;
  const disposers: (() => void)[] = [];
  const signed: PlatformSignRequest[] = [];
  const opened: string[] = [];
  let location = { pathname: '/', search: '', hash: '', origin: 'https://we.example', protocol: 'https:' };

  const proofOf = (request: PlatformSignRequest): PlatformProof => ({
    statement: { v: 1, audience: request.url, challenge: request.challenge, executor: request.executor },
    signature: `sig-${request.challenge}`,
  });

  function mount(
    p: ReturnType<typeof fakePlatform>,
    options: { origin?: string | null; signer?: boolean } = {},
  ): PlatformStore {
    let store!: PlatformStore;
    disposers.push(
      reactivity.root(() => {
        store = createPlatformStore({
          reactivity,
          platform: { location: () => location, now: () => Date.now() },
          sessionStore: {
            backendPorts: () =>
              options.signer === false
                ? {}
                : {
                    platformSigner: {
                      sign: async (request) => {
                        signed.push(request);
                        return proofOf(request);
                      },
                    },
                  },
          },
          identityStore: { did },
          origin: options.origin === undefined ? ORIGIN : options.origin,
          fetch: p.fetch,
          openUrl: (url) => void opened.push(url),
        });
      }),
    );
    return store;
  }

  beforeEach(() => {
    reactivity = makePort();
    [did] = reactivity.signal(DID);
    signed.length = 0;
    opened.length = 0;
    location = { pathname: '/', search: '', hash: '', origin: 'https://we.example', protocol: 'https:' };
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    vi.restoreAllMocks();
  });

  describe('with no platform in the seed', () => {
    it('is off, and a call makes no request', async () => {
      const p = fakePlatform();
      const store = mount(p, { origin: null });
      expect(store.enabled).toBe(false);
      expect(await store.refresh()).toBe(false);
      expect(p.sent).toEqual([]);
      expect(signed).toEqual([]);
    });

    it('makes no request just by existing', () => {
      const p = fakePlatform();
      const store = mount(p);
      expect(store.enabled).toBe(true);
      expect(p.sent).toEqual([]);
    });

    it('says so, with no request, when this computer has nothing to sign with', async () => {
      const p = fakePlatform();
      const store = mount(p, { signer: false });
      expect(await store.refresh()).toBe(false);
      expect(store.error()).toBe('This computer cannot sign in to Coasys.');
      expect(p.sent).toEqual([]);
    });
  });

  describe('signing in', () => {
    it('asks a challenge for login, has the executor sign it for the platform origin, and sends the proof as it came', async () => {
      const p = fakePlatform();
      signedIn(p);
      const store = mount(p);
      expect(await store.refresh()).toBe(true);

      const calls = p.sent.map((s) => `${s.method} ${s.path}`);
      expect(calls.slice(0, 3)).toEqual([
        'GET /v1/billing/catalog',
        'POST /v1/auth/challenge',
        'POST /v1/auth/session',
      ]);
      expect(p.sent[1]!.body).toEqual({ did: DID, action: 'login' });
      expect(signed).toEqual([{ executor: 'did:key:exec', url: ORIGIN, challenge: 'nonce-1' }]);
      expect(p.sent[2]!.body).toEqual({ did: DID, proof: proofOf(signed[0]!) });
      // The catalog is open to anyone; the rest carries the token.
      expect(p.sent[0]!.auth).toBeNull();
      for (const s of p.sent.slice(3)) expect(s.auth).toBe('Bearer tok-1');
      expect(p.actions()).toEqual(['login']);
    });

    it('signs in once for all the reads, and not again while the token holds', async () => {
      const p = fakePlatform();
      signedIn(p);
      const store = mount(p);
      await store.refresh();
      await store.refresh();
      expect(p.actions()).toEqual(['login']);
    });

    it('signs in again once on a 401 and repeats the call with the new token', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on(
        'POST /v1/auth/session',
        { body: { accessToken: 'tok-1', expiresIn: 600 } },
        { body: { accessToken: 'tok-2', expiresIn: 600 } },
      );
      p.on(
        'GET /v1/billing/summary',
        { status: 401, body: { error: { code: 'unauthorized', message: 'unauthorized' } } },
        { body: summary() },
      );
      const store = mount(p);
      expect(await store.refresh()).toBe(true);
      expect(p.actions()).toEqual(['login', 'login']);
      const summaries = p.sent.filter((s) => s.path === '/v1/billing/summary');
      expect(summaries.map((s) => s.auth)).toEqual(['Bearer tok-1', 'Bearer tok-2']);
      expect(store.error()).toBe('');
    });

    it('does not sign in a third time: a 401 after one re-sign says "Sign in again"', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('GET /v1/billing/summary', {
        status: 401,
        body: { error: { code: 'unauthorized', message: 'unauthorized' } },
      });
      const store = mount(p);
      expect(await store.refresh()).toBe(false);
      expect(p.actions()).toEqual(['login', 'login']);
      expect(store.error()).toBe('Sign in again');
      expect(store.banners().map((b) => b.id)).toContain('sign-in-again');
      expect(store.banners().find((b) => b.id === 'sign-in-again')?.action).toBe('refresh');
    });

    it('offers sign-up when the identity has no account', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('POST /v1/auth/session', {
        status: 404,
        body: { error: { code: 'account-not-found', message: 'This DID has no account.' } },
      });
      const store = mount(p);
      expect(await store.refresh()).toBe(true);
      expect(store.needsSignup()).toBe(true);
      expect(store.account()).toBeNull();
      expect(store.loaded()).toBe(true);
    });
  });

  describe('what it shows', () => {
    it('counts in credits, never micro, and marks the current plan without a price', async () => {
      const p = fakePlatform();
      signedIn(p);
      const store = mount(p);
      await store.refresh();

      expect(store.billing()).toMatchObject({
        planName: 'Pro monthly',
        planCredits: '800 credits',
        topUpCredits: '250 credits',
        spendable: '1,050 credits',
        subscription: 'Renews on 13 Jan 2027',
        canManage: true,
      });
      const plans = store.catalog()!.plans;
      expect(plans.map((x) => [x.name, x.allowance, x.current])).toEqual([
        ['Free', '100 credits a month', false],
        ['Pro monthly', '1,000 credits a month', true],
      ]);
      expect(plans[1]!.includes).toEqual(['Up to 20 spaces', '5 GB of storage', 'A hosted executor']);
      expect(store.catalog()!.packs).toEqual([{ id: 'pack_500', credits: '500 credits' }]);
      expect(JSON.stringify([store.billing(), store.catalog(), store.entries()])).not.toMatch(/micro|\d{7,}/i);
      expect(store.account()).toEqual({ did: DID, plan: 'pro_monthly', status: 'Active' });
    });

    it('says when a subscription ends', async () => {
      const p = fakePlatform();
      signedIn(p, {
        summary: { subscription: { status: 'active', currentPeriodEnd: 1_799_798_400, cancelAtPeriodEnd: true } },
      });
      const store = mount(p);
      await store.refresh();
      expect(store.billing()!.subscription).toBe('Ends on 13 Jan 2027');
    });

    it('pages the entries with the cursor, and stops at the end', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on(
        'GET /v1/billing/entries',
        { body: { entries: [entry(9, -3_000_000), entry(8, 500_000_000, 'purchase')], next: 8 } },
        { body: { entries: [entry(7, 1_500_000, 'grant')], next: null } },
      );
      const store = mount(p);
      await store.refresh();
      expect(store.entries().map((e) => [e.what, e.amount])).toEqual([
        ['Used', '−3 credits'],
        ['Credit pack', '+500 credits'],
      ]);
      expect(store.moreEntries()).toBe(true);
      await store.loadMoreEntries();
      expect(p.sent.at(-1)!.path).toBe('/v1/billing/entries?limit=20&before=8');
      expect(store.entries().map((e) => e.amount)).toEqual(['−3 credits', '+500 credits', '+1.5 credits']);
      expect(store.moreEntries()).toBe(false);
    });
  });

  describe('the lines at the top', () => {
    it('says a payment was canceled when Stripe sent the person back', async () => {
      const p = fakePlatform();
      signedIn(p);
      location = { ...location, search: '?checkout=canceled' };
      const store = mount(p);
      await store.refresh();
      const line = store.banners().find((b) => b.id === 'canceled');
      expect(line?.text).toBe('Payment canceled. Nothing was charged.');
      store.dismissCanceled();
      expect(store.banners().some((b) => b.id === 'canceled')).toBe(false);
    });

    it('offers the portal when a payment is past due', async () => {
      const p = fakePlatform();
      signedIn(p, {
        summary: { subscription: { status: 'past_due', currentPeriodEnd: 1_799_798_400, cancelAtPeriodEnd: false } },
      });
      const store = mount(p);
      await store.refresh();
      const line = store.banners().find((b) => b.id === 'past-due');
      expect(line).toMatchObject({ action: 'portal', actionLabel: 'Manage billing' });
    });

    it('says the hosted executor is paused when it is held', async () => {
      const p = fakePlatform();
      signedIn(p, { summary: { executor: { host: 'eu1.example.org', state: 'held' } } });
      const store = mount(p);
      await store.refresh();
      expect(store.banners().map((b) => b.text)).toContain('Your hosted executor is paused');
      expect(store.executor()).toEqual({ host: 'eu1.example.org', state: 'Paused', held: true });
    });

    it('asks for credits when none can be spent', async () => {
      const p = fakePlatform();
      signedIn(p, { summary: { spendableMicro: 0, balances: { planGrantMicro: 0, topUpMicro: 0 }, balanceMicro: 0 } });
      const store = mount(p);
      await store.refresh();
      expect(store.banners().map((b) => b.text)).toContain('Add credits to continue');
    });

    it('says billing is not available on a 503', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('GET /v1/billing/summary', {
        status: 503,
        body: { error: { code: 'stripe-not-configured', message: 'stripe-not-configured' } },
      });
      const store = mount(p);
      expect(await store.refresh()).toBe(false);
      expect(store.error()).toBe('Billing is not available right now');
      expect(store.banners().map((b) => b.text)).toContain('Billing is not available right now');
    });

    it('says the platform could not be reached, without internals', async () => {
      const p = fakePlatform();
      const store = mount({ ...p, fetch: async () => Promise.reject(new TypeError('Failed to fetch')) });
      expect(await store.refresh()).toBe(false);
      expect(store.error()).toBe('Could not reach Coasys. Check your connection.');
    });
  });

  describe('paying', () => {
    it('opens the payment page for a plan, and for a pack', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('POST /v1/billing/checkout', { body: { url: 'https://checkout.stripe.com/c/1' } });
      const store = mount(p);
      await store.refresh();
      await store.subscribe('pro_monthly');
      await store.buyPack('pack_500');
      const checkouts = p.sent.filter((s) => s.path === '/v1/billing/checkout');
      expect(checkouts.map((c) => c.body)).toEqual([
        { kind: 'plan', id: 'pro_monthly' },
        { kind: 'pack', id: 'pack_500' },
      ]);
      expect(checkouts.every((c) => c.auth === 'Bearer tok-1')).toBe(true);
      expect(opened).toEqual(['https://checkout.stripe.com/c/1', 'https://checkout.stripe.com/c/1']);
    });

    it('opens the billing portal', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('POST /v1/billing/portal', { body: { url: 'https://billing.stripe.com/p/1' } });
      const store = mount(p);
      await store.refresh();
      await store.openPortal();
      expect(opened).toEqual(['https://billing.stripe.com/p/1']);
    });

    it('opens nothing that is not an https address', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('POST /v1/billing/portal', { body: { url: 'javascript:alert(1)' } });
      const store = mount(p);
      await store.refresh();
      await store.openPortal();
      expect(opened).toEqual([]);
      expect(store.error()).not.toBe('');
    });

    it('says billing is not available when checkout answers 503', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('POST /v1/billing/checkout', {
        status: 503,
        body: { error: { code: 'billing-urls-not-configured', message: 'billing-urls-not-configured' } },
      });
      const store = mount(p);
      await store.refresh();
      await store.subscribe('pro_monthly');
      expect(store.error()).toBe('Billing is not available right now');
      expect(opened).toEqual([]);
    });
  });

  describe('the hosted executor', () => {
    it('asks for one and reads the account again', async () => {
      const p = fakePlatform();
      signedIn(p);
      const store = mount(p);
      await store.refresh();
      expect(store.executor()).toBeNull();
      p.on('POST /v1/executors', { body: { host: 'eu1.example.org', state: 'pending' } });
      p.on('GET /v1/billing/summary', { body: summary({ executor: { host: 'eu1.example.org', state: 'pending' } }) });
      await store.provision();
      expect(p.sent.some((s) => s.method === 'POST' && s.path === '/v1/executors')).toBe(true);
      expect(store.executor()).toEqual({ host: 'eu1.example.org', state: 'Starting', held: false });
    });
  });

  describe('the account', () => {
    it('signs up with a signup challenge, the proof, the DID and the terms', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('POST /v1/auth/session', { status: 404, body: { error: { code: 'account-not-found', message: 'none' } } });
      const store = mount(p);
      await store.refresh();
      expect(store.needsSignup()).toBe(true);

      p.on('POST /v1/accounts', { status: 201, body: { accountId: 'acc', accessToken: 'tok-new', expiresIn: 600 } });
      expect(await store.signUp(true)).toBe(true);
      expect(p.actions()).toEqual(['login', 'signup']);
      const made = p.sent.find((s) => s.method === 'POST' && s.path === '/v1/accounts')!;
      // The terms are the version the platform's catalog names.
      expect(made.body).toEqual({ did: DID, proof: proofOf(signed.at(-1)!), terms: '2026-12' });
      // The token the account came with is used: the reads after it need no second login.
      expect(p.sent.filter((s) => s.path === '/v1/billing/summary').map((s) => s.auth)).toEqual(['Bearer tok-new']);
      expect(store.needsSignup()).toBe(false);
    });

    it('does not sign up when the platform names no terms version', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('POST /v1/auth/session', { status: 404, body: { error: { code: 'account-not-found', message: 'none' } } });
      p.on('GET /v1/billing/catalog', { body: { ...catalog, termsVersion: null } });
      const store = mount(p);
      await store.refresh();
      expect(await store.signUp(true)).toBe(false);
      expect(store.error()).toBe('Sign-up is not available right now.');
      expect(p.actions()).toEqual(['login']);
      expect(p.sent.some((s) => s.path === '/v1/accounts')).toBe(false);
    });

    it('does not sign up without the terms accepted, and asks nothing of the platform', async () => {
      const p = fakePlatform();
      signedIn(p);
      const store = mount(p);
      expect(await store.signUp(false)).toBe(false);
      expect(store.error()).toBe('Accept the terms to make an account.');
      expect(p.sent).toEqual([]);
    });

    it('closes the account with a delete challenge and the token, and forgets everything', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('DELETE /v1/accounts/me', { status: 202, body: { status: 'closed' } });
      const store = mount(p);
      await store.refresh();
      expect(await store.deleteAccount()).toBe(true);
      expect(p.actions()).toEqual(['login', 'delete']);
      const closed = p.sent.find((s) => s.method === 'DELETE')!;
      expect(closed.path).toBe('/v1/accounts/me');
      expect(closed.auth).toBe('Bearer tok-1');
      expect(closed.body).toEqual({ proof: proofOf(signed.at(-1)!) });
      expect(store.account()).toBeNull();
      expect(store.billing()).toBeNull();
      expect(store.entries()).toEqual([]);
      expect(store.needsSignup()).toBe(true);
    });

    it('keeps the account when the platform refuses to close it', async () => {
      const p = fakePlatform();
      signedIn(p);
      p.on('DELETE /v1/accounts/me', { status: 500, body: { error: { code: 'boom', message: 'boom' } } });
      const store = mount(p);
      await store.refresh();
      expect(await store.deleteAccount()).toBe(false);
      expect(store.account()).not.toBeNull();
      expect(store.error()).toBe('Coasys is not answering. Try again soon.');
    });
  });
});

describe('the seed key platformApi', () => {
  it('is the platform origin, or none', () => {
    expect(platformApiOf({ platformApi: 'https://api.example.org/' })).toBe('https://api.example.org');
    expect(platformApiOf({})).toBeNull();
    expect(platformApiOf(null)).toBeNull();
  });

  it('reads an address the app would not call as none', () => {
    for (const bad of ['http://api.example.org', 'https://api.example.org/v1', '', '  ', 'api.example.org'])
      expect(platformApiOf({ platformApi: bad }), bad).toBeNull();
  });
});

describe('the account status', () => {
  it('words each status the platform gives, and an unknown one as Unknown', () => {
    const words = ['active', 'past_due', 'held', 'closed', 'later'].map(
      (status) => accountView({ did: DID, plan: 'pro_monthly', status }).status,
    );
    expect(words).toEqual(['Active', 'Payment due', 'Paused', 'Closed', 'Unknown']);
  });
});
