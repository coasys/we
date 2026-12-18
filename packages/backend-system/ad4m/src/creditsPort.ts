/**
 * The `CreditsPort` over the executor's hosted accounts, paid in HoloFuel.
 *
 * The account is the SDK's live value (`agent.hostingUserInfo()`), which the executor keeps current
 * with `hosting-user-info-changed`. A refusal is the SDK's event (`onInsufficientCredits`), which it
 * raises for every call the executor turns down with the words in {@link INSUFFICIENT_CREDITS},
 * whichever part of the app made the call. A top-up records the wallet (`agent.setHotWalletAddress`)
 * and asks it for a payment (`agent.requestPayment`).
 *
 * Absent ({@link createAd4mCreditsPort} answers undefined) for a client without those calls.
 */
import type { CreditAccount, CreditAccountReading, CreditsPort } from '@we/backend-shared';

/** What the executor answers a call it refuses for want of credits. The SDK matches on the same words. */
export const INSUFFICIENT_CREDITS = 'Insufficient compute credits';

/** The SDK's `HostingUserInfo`, as far as the port reads it. */
export interface HostingUserInfoLike {
  did?: string;
  email?: string | null;
  remainingCredits?: string | number;
  hotWalletAddress?: string | null;
  freeAccess?: boolean;
}

/** The SDK's live value: `state` is `unknown`, `loading`, `fresh`, `stale` or `error`. */
export interface LiveLike<T> {
  getSnapshot(): { state: string; value: T | undefined };
  subscribe(listener: (snapshot: { state: string; value: T | undefined }) => void): () => void;
}

/** The slice of the SDK client this port uses, so a test can stand one in. */
export interface CreditsClientLike {
  agent: {
    hostingUserInfo(): LiveLike<HostingUserInfoLike>;
    setHotWalletAddress(address: string): Promise<boolean>;
    requestPayment(amountHOT: string): Promise<{ success: boolean; amountHOT: string }>;
  };
  onInsufficientCredits(callback: (error: unknown) => void): () => void;
}

/** Whether an error is the executor refusing a call for want of credits, whatever its status. */
export function isInsufficientCredits(error: unknown): boolean {
  const text =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : (error as { message?: unknown } | null)?.message;
  return typeof text === 'string' && text.toLowerCase().includes(INSUFFICIENT_CREDITS.toLowerCase());
}

/** The executor's account in the contract's words. */
export function creditAccountOf(info: HostingUserInfoLike): CreditAccount {
  return {
    id: info.did ?? '',
    email: info.email ?? null,
    balance: info.remainingCredits === undefined ? '' : String(info.remainingCredits),
    walletAddress: info.hotWalletAddress ?? null,
    freeAccess: info.freeAccess === true,
  };
}

/** One snapshot of the live value as a reading: settled once a read has answered or failed. */
function readingOf(snapshot: { state: string; value: HostingUserInfoLike | undefined }): CreditAccountReading {
  return {
    account: snapshot.value ? creditAccountOf(snapshot.value) : null,
    settled: snapshot.state === 'fresh' || snapshot.state === 'error',
  };
}

function hasCredits(client: unknown): client is CreditsClientLike {
  const c = client as Partial<CreditsClientLike> | null | undefined;
  return (
    typeof c?.onInsufficientCredits === 'function' &&
    typeof c.agent?.hostingUserInfo === 'function' &&
    typeof c.agent.setHotWalletAddress === 'function' &&
    typeof c.agent.requestPayment === 'function'
  );
}

export function createAd4mCreditsPort(client: unknown): CreditsPort | undefined {
  if (!hasCredits(client)) return undefined;
  return {
    unit: 'HF',
    currency: 'HoloFuel',
    watchAccount(listener) {
      const live = client.agent.hostingUserInfo();
      const stop = live.subscribe((snapshot) => listener(readingOf(snapshot)));
      listener(readingOf(live.getSnapshot()));
      return stop;
    },
    onRefused: (listener) => client.onInsufficientCredits(() => listener()),
    isRefusal: isInsufficientCredits,
    setWalletAddress: (address) => client.agent.setHotWalletAddress(address),
    async requestCredits(amount) {
      const result = await client.agent.requestPayment(amount);
      return { success: result.success === true, amount: result.amountHOT ?? amount };
    },
  };
}
