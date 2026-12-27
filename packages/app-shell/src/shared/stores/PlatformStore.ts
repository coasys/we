/**
 * PlatformStore — the person's account with the Coasys platform: the plan they are on, their credits
 * and entries, their hosted executor, and the account itself.
 *
 * Off unless the seed names a platform (`platformApi`): `enabled` is false, the Settings pages do not
 * show, and nothing here ever reads the network. On, nothing is read until the person presses
 * "Connect" (`refresh`): that signs in with their own executor (`PlatformSession`) and reads the
 * account, the catalog, the balance, the entries and the executor.
 *
 * The platform counts in micro-credits and names plans by id. Rows leave this store worded
 * (`platformRows.ts`): credits, never micro, and no prices, which the catalog does not carry.
 *
 * Paying happens on Stripe's pages. `subscribe`, `buyPack` and `openPortal` ask the platform for the
 * address and open it (`openUrl`); the platform is told of the payment by Stripe, so the store reads
 * the account again when the person comes back (`refresh`).
 *
 * Chrome tier only (`chrome-only` in `templateSurface.ts`): an app or a community's template never
 * sees a person's account.
 */
import type { BackendPorts } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { PlatformPort } from '../platform/port';
import {
  type BillingView,
  billingView,
  type Catalog,
  type EntryRow,
  entryRows,
  type ExecutorView,
  executorView,
  type PackRow,
  packRows,
  type PlanRow,
  planRows,
  type Summary,
} from '../platformRows';
import { createPlatformSession, PlatformError, type PlatformFetch, type PlatformSession } from '../platformSession';

/** The page of entries asked for each time. */
const ENTRIES_PAGE = 20;

export interface PlatformAccount {
  accountId: string;
  did: string;
  plan: string;
  status: string;
  emailVerified: boolean;
}

/** A line shown at the top of a page, and what pressing its button does. */
export interface PlatformBanner {
  id: string;
  tone: 'danger' | 'warning' | 'info';
  text: string;
  /** The button's label and what it does: `portal` opens billing, `refresh` signs in again. */
  action: '' | 'portal' | 'refresh' | 'dismiss';
  actionLabel: string;
}

export interface PlatformStore {
  /** The seed names a platform: the pages are there. */
  enabled: boolean;
  /** The account has been read from the platform. */
  loaded: Accessor<boolean>;
  /** A call to the platform is running. */
  busy: Accessor<boolean>;
  /** Why the last call failed, worded, or empty. */
  error: Accessor<string>;
  /** Signed in, but no account yet: Account offers sign-up. */
  needsSignup: Accessor<boolean>;
  account: Accessor<PlatformAccount | null>;
  /** The plans and packs on offer, with the person's current plan marked. Null until read. */
  catalog: Accessor<{ plans: PlanRow[]; packs: PackRow[] } | null>;
  /** Credits by bucket, what can be spent, the subscription's date. Null until read. */
  billing: Accessor<BillingView | null>;
  /** The ledger, newest first, as many pages as were asked for. */
  entries: Accessor<EntryRow[]>;
  /** There are older entries to load. */
  moreEntries: Accessor<boolean>;
  /** The hosted executor, or null when the person has none. */
  executor: Accessor<ExecutorView | null>;
  /** What the page says at its top: canceled payment, past due, paused executor, no credits, no service, sign in again. */
  banners: Accessor<PlatformBanner[]>;
  /** Signs in and reads everything again. Resolves true when it was read. */
  refresh: () => Promise<boolean>;
  /** Opens Stripe to subscribe to a plan. */
  subscribe: (planId: string) => Promise<void>;
  /** Opens Stripe to buy a pack of credits. */
  buyPack: (packId: string) => Promise<void>;
  /** Opens Stripe's page for the payment method and invoices. */
  openPortal: () => Promise<void>;
  /** Asks for a hosted executor. */
  provision: () => Promise<void>;
  /** Makes the account, accepting the terms. Resolves true once it exists. */
  signUp: (accept: boolean) => Promise<boolean>;
  /** Closes the account. Resolves true once closed. The page asks first. */
  deleteAccount: () => Promise<boolean>;
  /** Reads the next page of entries. */
  loadMoreEntries: () => Promise<void>;
  /** Hides the "Payment canceled" line. */
  dismissCanceled: () => void;
}

export interface PlatformStoreDeps {
  reactivity: ReactivityPort;
  platform: Pick<PlatformPort, 'location' | 'now'>;
  sessionStore: { backendPorts: Accessor<Pick<BackendPorts, 'platformSigner'> | null> };
  identityStore: { did: Accessor<string> };
  /** The seed's `platformApi`, or null: the pages are off. */
  origin: string | null;
  fetch: PlatformFetch;
  /** Opens a payment page the platform named. */
  openUrl: (url: string) => void;
}

/** What a failure says to the person: no internals, no codes. */
export function platformFailure(error: unknown): string {
  if (error instanceof PlatformError) {
    if (error.status === 401) return 'Sign in again';
    if (error.status === 503) return 'Billing is not available right now';
    if (error.code === 'no-identity') return 'Your identity is not ready yet.';
    if (error.code === 'plan-required') return 'Your plan does not include a hosted executor.';
    if (error.code === 'account-exists') return 'You already have an account.';
    if (error.code === 'terms-version') return 'The terms have changed. Update the app and try again.';
    if (error.status >= 500) return 'Coasys is not answering. Try again soon.';
    return error.message || 'That did not work. Try again.';
  }
  // A fetch that could not reach the platform at all.
  return 'Could not reach Coasys. Check your connection.';
}

export function createPlatformStore(deps: PlatformStoreDeps): PlatformStore {
  const { signal, memo, onCleanup } = deps.reactivity;
  const origin = deps.origin;
  const signer = () => deps.sessionStore.backendPorts()?.platformSigner ?? null;

  const [loaded, setLoaded] = signal(false);
  const [busy, setBusy] = signal(false);
  const [error, setError] = signal('');
  const [signInAgain, setSignInAgain] = signal(false);
  const [unavailable, setUnavailable] = signal(false);
  const [needsSignup, setNeedsSignup] = signal(false);
  const [account, setAccount] = signal<PlatformAccount | null>(null);
  const [catalogRaw, setCatalogRaw] = signal<Catalog | null>(null);
  const [summary, setSummary] = signal<Summary | null>(null);
  const [entries, setEntries] = signal<EntryRow[]>([]);
  const [next, setNext] = signal<number | null>(null);
  const [canceled, setCanceled] = signal(false);

  let session: PlatformSession | null = null;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    session?.forget();
  });

  /** The session, made on first use: it needs the signer and the DID of the moment. */
  function sessionOf(): PlatformSession {
    if (!origin) throw new PlatformError(0, 'off', 'The platform is not set up.');
    const port = signer();
    if (!port) throw new PlatformError(0, 'no-signer', 'This computer cannot sign in to Coasys.');
    session ??= createPlatformSession({
      origin,
      fetch: deps.fetch,
      sign: (request) => {
        const current = signer();
        if (!current) throw new PlatformError(0, 'no-signer', 'This computer cannot sign in to Coasys.');
        return current.sign(request);
      },
      did: () => deps.identityStore.did(),
      now: () => deps.platform.now(),
    });
    return session;
  }

  function fail(e: unknown): void {
    if (disposed) return;
    if (e instanceof PlatformError && e.code === 'no-signer')
      return setError('This computer cannot sign in to Coasys.');
    if (e instanceof PlatformError && e.status === 401) setSignInAgain(true);
    if (e instanceof PlatformError && e.status === 503) setUnavailable(true);
    setError(platformFailure(e));
  }

  /** Runs one action: busy while it runs, its failure worded, never thrown. */
  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    if (busy()) return undefined;
    setBusy(true);
    setError('');
    try {
      return await work();
    } catch (e) {
      fail(e);
      return undefined;
    } finally {
      if (!disposed) setBusy(false);
    }
  }

  const get = <T>(path: string, auth = true): Promise<T> => sessionOf().call<T>('GET', path, { auth });
  const post = <T>(path: string, body?: unknown): Promise<T> =>
    sessionOf().call<T>('POST', path, { auth: true, ...(body !== undefined ? { body } : {}) });

  async function read(): Promise<boolean> {
    setSignInAgain(false);
    setUnavailable(false);
    // Stripe sends the person back to the app with `?checkout=canceled` when they leave its page.
    const where = deps.platform.location();
    setCanceled(`${where.search}${where.hash}`.includes('checkout=canceled'));
    const s = sessionOf();
    try {
      // The catalog needs no sign-in, so it is read first and shows even when the rest cannot be.
      setCatalogRaw(await s.call<Catalog>('GET', '/v1/billing/catalog'));
      await s.ensure();
    } catch (e) {
      // No account for this identity: signing in said so. The person can make one.
      if (e instanceof PlatformError && e.status === 404 && e.code === 'account-not-found') {
        setNeedsSignup(true);
        setAccount(null);
        setLoaded(true);
        return true;
      }
      throw e;
    }
    setNeedsSignup(false);
    // The summary names the hosted executor too.
    const [me, billing, page] = await Promise.all([
      get<PlatformAccount>('/v1/accounts/me'),
      get<Summary>('/v1/billing/summary'),
      get<{ entries: unknown[]; next: number | null }>(`/v1/billing/entries?limit=${ENTRIES_PAGE}`),
    ]);
    if (disposed) return false;
    setAccount(me);
    setSummary(billing);
    setEntries(entryRows(page.entries));
    setNext(page.next);
    setLoaded(true);
    return true;
  }

  const catalog = memo(() => {
    const raw = catalogRaw();
    if (!raw) return null;
    const current = summary()?.plan ?? account()?.plan ?? '';
    return { plans: planRows(raw, current), packs: packRows(raw) };
  });
  const billing = memo(() => {
    const s = summary();
    return s ? billingView(s) : null;
  });
  const executor = memo(() => executorView(summary()?.executor ?? null));

  const banners = memo((): PlatformBanner[] => {
    const out: PlatformBanner[] = [];
    if (signInAgain())
      out.push({
        id: 'sign-in-again',
        tone: 'danger',
        text: 'Sign in again',
        action: 'refresh',
        actionLabel: 'Sign in',
      });
    if (unavailable())
      out.push({
        id: 'unavailable',
        tone: 'warning',
        text: 'Billing is not available right now',
        action: '',
        actionLabel: '',
      });
    if (canceled())
      out.push({
        id: 'canceled',
        tone: 'info',
        text: 'Payment canceled. Nothing was charged.',
        action: 'dismiss',
        actionLabel: 'Dismiss',
      });
    const s = summary();
    if (s && (s.status === 'past_due' || s.subscription?.status === 'past_due'))
      out.push({
        id: 'past-due',
        tone: 'danger',
        text: 'Your last payment did not go through.',
        action: 'portal',
        actionLabel: 'Manage billing',
      });
    if (s?.executor?.state === 'held')
      out.push({
        id: 'executor-held',
        tone: 'warning',
        text: 'Your hosted executor is paused',
        action: '',
        actionLabel: '',
      });
    if (s && s.spendableMicro <= 0)
      out.push({ id: 'no-credits', tone: 'warning', text: 'Add credits to continue', action: '', actionLabel: '' });
    return out;
  });

  /** Asks the platform for a payment page and opens it. */
  async function pay(path: string, body?: unknown): Promise<void> {
    const reply = await post<{ url?: unknown }>(path, body);
    if (typeof reply?.url !== 'string' || !/^https:\/\//.test(reply.url))
      throw new PlatformError(502, 'bad-url', 'The platform sent no payment page.');
    deps.openUrl(reply.url);
  }

  return {
    enabled: origin !== null,
    loaded,
    busy,
    error,
    needsSignup,
    account,
    catalog,
    billing,
    entries,
    moreEntries: () => next() !== null,
    executor,
    banners,
    refresh: async () => (await run(read)) ?? false,
    subscribe: async (planId) => void (await run(() => pay('/v1/billing/checkout', { kind: 'plan', id: planId }))),
    buyPack: async (packId) => void (await run(() => pay('/v1/billing/checkout', { kind: 'pack', id: packId }))),
    openPortal: async () => void (await run(() => pay('/v1/billing/portal'))),
    provision: async () =>
      void (await run(async () => {
        await post('/v1/executors');
        await read();
      })),
    signUp: async (accept) => {
      if (!accept) {
        setError('Accept the terms to make an account.');
        return false;
      }
      return (
        (await run(async () => {
          const s = sessionOf();
          // The terms are the version the platform names in its catalog: the one the person read.
          const listed = catalogRaw() ?? (await s.call<Catalog>('GET', '/v1/billing/catalog'));
          setCatalogRaw(listed);
          if (!listed.termsVersion) {
            setError('Sign-up is not available right now.');
            return false;
          }
          const proof = await s.proof('signup');
          const reply = await s.call('POST', '/v1/accounts', {
            body: { did: deps.identityStore.did(), proof, terms: listed.termsVersion },
          });
          // The platform gives a token with the account, so nothing asks the person to sign twice.
          s.adopt(reply);
          await read();
          return true;
        })) ?? false
      );
    },
    deleteAccount: async () =>
      (await run(async () => {
        const s = sessionOf();
        const proof = await s.proof('delete');
        await s.call('DELETE', '/v1/accounts/me', { auth: true, body: { proof } });
        s.forget();
        setAccount(null);
        setSummary(null);
        setEntries([]);
        setNext(null);
        setNeedsSignup(true);
        return true;
      })) ?? false,
    loadMoreEntries: async () => {
      const before = next();
      if (before === null) return;
      await run(async () => {
        const page = await get<{ entries: unknown[]; next: number | null }>(
          `/v1/billing/entries?limit=${ENTRIES_PAGE}&before=${before}`,
        );
        setEntries([...entries(), ...entryRows(page.entries)]);
        setNext(page.next);
      });
    },
    dismissCanceled: () => setCanceled(false),
  };
}
