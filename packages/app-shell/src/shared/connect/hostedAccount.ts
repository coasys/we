/**
 * The account a person holds with a host that charges for use, and the one decision made from it:
 * whether the app may start, or first has to ask for credits.
 *
 * Neutral — no UI toolkit, no browser global, no clock of its own. It is built over the backend's
 * credits port (`BackendPorts.credits`): the account as the host keeps it, and the host's refusals
 * for want of credits. It answers one thing: is the gate up. {@link createHostedAccount} is what
 * `SessionStore` composes.
 *
 * ## The decision
 *
 * The gate is up when the session is a hosted one, the host does not give this person free access,
 * and their balance is zero or less ({@link gateOpens}). A balance of `unlimited`, a balance that
 * cannot be read, and a session on this computer's own node never gate: the first two because
 * refusing somebody on a guess is worse than letting a call fail, the last because an operator is not
 * a customer of their own machine.
 *
 * A call can also cost more than a balance that is not zero. The host then refuses it, and the port
 * says so (`onRefused`). That opens the gate too, and it closes
 * only when the balance has grown past what it was at the refusal — or when the host starts giving
 * free access — because "above zero" is what the person already had when the call was refused.
 *
 * ## One place decides
 *
 * Whatever failed for credits does not say so itself. While the host needs credits, no store's
 * failure toast is told over the screen (`holdFailuresWhile`, applied once in `composeStores`), so a
 * store needs nothing of its own to stay quiet. A store whose work should run again once credits
 * arrive asks {@link HostedAccount.refused}: when it answers true the store also keeps out of an
 * error state, and its retry runs once, after the gate closes. A load that has not started yet waits
 * with {@link HostedAccount.whenAllowed}.
 */
import type { CreditAccount, CreditAccountReading, CreditsPort } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../distinctSignal';
import type { PlatformTimers } from '../platform/port';

/** What the host said of a refusal, without the transport's own prefix ("RPC error 500: "). */
export function hostWords(error: unknown): string {
  const said = error instanceof Error ? error.message : '';
  return said.replace(/^RPC error \d+:\s*/i, '').trim();
}

/** How long the first read of the account may take before the app starts without knowing it. */
export const ACCOUNT_READ_PATIENCE_MS = 5000;

/** What the "Add credits to start" screen is drawn from. Null when the gate is down. */
export interface CreditGateView {
  /** The balance, as the screen says it: "0 HF". Empty until the account has been read. */
  balance: string;
  /** The wallet address on record, or an empty string. */
  walletAddress: string;
  /** The unit an amount is in, as a person reads it after a number: "HF". Empty when the host names none. */
  unit: string;
  /** `idle`; `requesting` while the host is asked; `waiting` once it has been; `failed` with a reason. */
  status: 'idle' | 'requesting' | 'waiting' | 'failed';
  /** One plain sentence about `status`; empty when idle. */
  message: string;
  /**
   * True when the host needs credits before the app can go on: the screen cannot be closed. False when
   * the person opened it from Settings to add credits: it can be (`HostedAccount.dismiss`).
   */
  required: boolean;
}

/** What Settings shows of a hosted account, at any time. */
export interface HostBilling {
  /** The host does not charge this account: there is no balance to show. */
  free: boolean;
  /** The balance, as the screen says it: "12 HF". */
  balance: string;
}

/** The credits a balance string stands for: a number, `Infinity` for unlimited, null when unreadable. */
export function creditsOf(remaining: unknown): number | null {
  if (typeof remaining === 'number') return Number.isFinite(remaining) ? remaining : null;
  if (typeof remaining !== 'string') return null;
  const text = remaining.trim().toLowerCase();
  if (text === 'unlimited') return Infinity;
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

/**
 * Whether this account has to add credits before the app can start: paid (`freeAccess` is not set)
 * and nothing left. A balance that cannot be read answers false.
 */
export function needsCredits(account: CreditAccount | null | undefined): boolean {
  if (!account || account.freeAccess) return false;
  const credits = creditsOf(account.balance);
  return credits !== null && credits <= 0;
}

/** The gate's decision: a hosted session whose account has to add credits. */
export function gateOpens(input: { hosted: boolean; account: CreditAccount | null | undefined }): boolean {
  return input.hosted && needsCredits(input.account);
}

/**
 * The balance as the screen says it, in the host's unit: "0 HF". Empty while it is not known (the
 * account has not been read, or the host gave no figure): a balance not read is not a balance of zero.
 */
function describeBalance(account: CreditAccount | null, unit: string): string {
  const text = account?.balance.trim();
  return text && creditsOf(text) !== null ? `${text} ${unit}`.trim() : '';
}

/** A positive plain decimal: what `CreditsPort.requestCredits` takes. */
const AMOUNT = /^\d+(\.\d{1,6})?$/;

export interface HostedAccountDeps {
  reactivity: Pick<ReactivityPort, 'signal' | 'untrack'>;
  timers: PlatformTimers;
  /**
   * Where the view is kept, when something else owns that place (the host's prompts hold it, so the
   * prompt layer finds it with the other safety prompts). A cell of its own otherwise.
   */
  gate?: readonly [Accessor<CreditGateView | null>, (view: CreditGateView | null) => void];
}

export interface HostedAccount {
  /** The screen's state: null while the gate is down. */
  view: Accessor<CreditGateView | null>;
  /** The balance of a hosted session, live, whether or not the gate is up; null on any other. */
  billing: Accessor<HostBilling | null>;
  /**
   * Open the same screen from Settings, so a person can add credits before the host asks. Does
   * nothing off a hosted session, or while the screen is up.
   */
  open: () => void;
  /** Close a screen opened with `open`. One the host needs (`required`) stays. */
  dismiss: () => void;
  /**
   * Follow this session's account through the backend's credits port. Only a hosted session is
   * followed; any other, or a backend without the port, leaves the gate down.
   */
  attach(credits: CreditsPort | null | undefined, hosted: boolean): void;
  /** Stop following, drop what was waiting, and bring the gate down. */
  detach(): void;
  /**
   * Resolves once the app may use the account: the first read of it has answered (or run out of
   * patience), and the gate is down. A session that is not hosted resolves at once.
   */
  whenAllowed: () => Promise<void>;
  /**
   * A store's catch for an error it would otherwise show. True when the error is a credit refusal on
   * a hosted session: the gate is up, the store stays quiet, and `retry` runs once when the gate
   * comes down. `key` makes a second refusal of the same work replace its retry, not add one.
   */
  refused: (error: unknown, key: string, retry: () => void | Promise<void>) => boolean;
  /**
   * Save the wallet address if it changed, then ask the host for a payment of `amount` in its currency.
   * Never rejects: the outcome is in `view` (`waiting` or `failed`).
   */
  topUp: (address: string, amount: string) => Promise<void>;
}

export function createHostedAccount(deps: HostedAccountDeps): HostedAccount {
  const { timers } = deps;
  const [view, setView] = deps.gate ?? distinctSignal<CreditGateView | null>(deps.reactivity, null);
  const [billing, setBilling] = distinctSignal<HostBilling | null>(
    deps.reactivity,
    null,
    (a, b) => a === b || (!!a && !!b && a.free === b.free && a.balance === b.balance),
  );

  let hosted = false;
  let current: CreditsPort | null = null;
  let account: CreditAccount | null = null;
  /** The balance when a call was refused, while that is what holds the gate up; null otherwise. */
  let refusedAt: number | null = null;
  let up = false;
  /** The gate is up because the person opened it (`open`), not because the host needs credits. */
  let manual = false;
  /** Changes when the gate closes or the session detaches: a top-up of an older gate must not touch this one. */
  let generation = 0;
  let status: CreditGateView['status'] = 'idle';
  let message = '';
  let read = false;
  const releases: (() => void)[] = [];
  let readers: (() => void)[] = [];
  let closers: (() => void)[] = [];
  const retries = new Map<string, () => void | Promise<void>>();

  function publish(): void {
    const unit = current?.unit ?? '';
    setBilling(hosted && account ? { free: account.freeAccess, balance: describeBalance(account, unit) } : null);
    setView(
      up
        ? {
            balance: describeBalance(account, unit),
            walletAddress: account?.walletAddress ?? '',
            unit,
            status,
            message,
            required: !manual,
          }
        : null,
    );
  }

  function wake(waiting: (() => void)[]): void {
    for (const resolve of waiting) resolve();
  }

  function raise(): void {
    if (up) return;
    up = true;
    status = 'idle';
    message = '';
  }

  function lower(): void {
    if (!up) return;
    up = false;
    manual = false;
    generation++;
    refusedAt = null;
    status = 'idle';
    message = '';
    const waiting = closers;
    closers = [];
    const runs = [...retries.values()];
    retries.clear();
    publish();
    wake(waiting);
    // Once each, after the screen is down. A retry that fails for credits again raises the gate again.
    for (const retry of runs) {
      void Promise.resolve()
        .then(retry)
        .catch((error: unknown) => console.error('hostedAccount: a retry after the credits arrived failed', error));
    }
  }

  /** Settle the gate from what the account says now. */
  function reconcile(): void {
    if (!hosted) return;
    const credits = creditsOf(account?.balance);
    const free = !!account?.freeAccess;
    if (refusedAt !== null) {
      // Held by a refusal: it ends when there is more than there was, or nothing is charged.
      if (free || (credits !== null && credits > refusedAt)) lower();
      else publish();
      return;
    }
    // Opened by the person: it stays until they close it, unless the host now needs credits.
    if (manual && gateOpens({ hosted, account })) manual = false;
    if (manual) {
      publish();
      return;
    }
    if (gateOpens({ hosted, account })) raise();
    else if (account) lower();
    publish();
  }

  function settleRead(): void {
    if (read) return;
    read = true;
    wake(readers);
    readers = [];
  }

  function onReading(reading: CreditAccountReading): void {
    if (reading.account) account = reading.account;
    if (reading.settled) {
      reconcile();
      settleRead();
    } else if (reading.account) {
      reconcile();
    }
  }

  function detach(): void {
    for (const release of releases.splice(0)) release();
    hosted = false;
    current = null;
    generation++;
    account = null;
    refusedAt = null;
    up = false;
    manual = false;
    status = 'idle';
    message = '';
    retries.clear();
    read = false;
    const waiting = [...readers, ...closers];
    readers = [];
    closers = [];
    publish();
    wake(waiting);
  }

  function attach(credits: CreditsPort | null | undefined, isHosted: boolean): void {
    detach();
    if (!isHosted || !credits) {
      read = true;
      return;
    }
    hosted = true;
    // Before the first reading, so the balance it publishes is in the host's unit.
    current = credits;
    releases.push(credits.watchAccount(onReading));
    releases.push(credits.onRefused(refuse));
    // A host that never answers must not hold the app on a blank screen: start without knowing.
    const patience = timers.setTimeout(settleRead, ACCOUNT_READ_PATIENCE_MS);
    releases.push(() => timers.clearTimeout(patience));
  }

  /** A call was refused for credits: the gate is up until the balance grows. */
  function refuse(): void {
    if (!hosted || account?.freeAccess) return;
    manual = false;
    const credits = creditsOf(account?.balance);
    refusedAt ??= credits !== null && Number.isFinite(credits) ? Math.max(credits, 0) : 0;
    raise();
    publish();
  }

  return {
    view,
    billing,
    open() {
      if (!hosted || !current || up) return;
      manual = true;
      raise();
      publish();
    },
    dismiss() {
      if (up && manual) lower();
    },
    attach,
    detach,
    whenAllowed() {
      if (!hosted) return Promise.resolve();
      const afterRead = read ? Promise.resolve() : new Promise<void>((resolve) => readers.push(resolve));
      return afterRead.then(() => (up ? new Promise<void>((resolve) => closers.push(resolve)) : undefined));
    },
    refused(error, key, retry) {
      if (!hosted || !current?.isRefusal(error)) return false;
      refuse();
      retries.set(key, retry);
      return true;
    },
    async topUp(address, amount) {
      const credits = current;
      if (!up || !credits) return;
      if (status === 'requesting') return;
      const wallet = address.trim() || account?.walletAddress || '';
      const value = amount.trim();
      const mine = generation;
      const stale = () => mine !== generation || current !== credits;
      const fail = (reason: string) => {
        if (stale()) return;
        status = 'failed';
        message = reason;
        publish();
      };
      if (!wallet) return fail(`Enter your ${credits.currency} wallet address.`);
      if (!AMOUNT.test(value) || Number(value) <= 0) return fail('Enter an amount above 0.');
      status = 'requesting';
      message = 'Asking the host for a payment…';
      publish();
      try {
        if (wallet !== (account?.walletAddress ?? '')) {
          const saved = await credits.setWalletAddress(wallet);
          if (saved === false) return fail('The host did not accept that wallet address.');
          if (stale()) return;
        }
        const result = await credits.requestCredits(value);
        if (!result.success) return fail('The host did not accept the payment request.');
        if (stale()) return;
        status = 'waiting';
        message = `Payment of ${result.amount || value} ${credits.unit} requested. Accept it in your ${credits.currency} wallet.`;
        publish();
      } catch (error) {
        // The host's own words, without the transport's "RPC error 500:" in front of them.
        fail(hostWords(error) || 'The host did not accept the payment request.');
      }
    },
  };
}
