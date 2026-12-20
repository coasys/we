/**
 * Credits — the account a person holds with a host that charges for use: what they have left, the
 * wallet that pays for more, and the host turning a call down for want of credits.
 *
 * Reached as `BackendPorts.credits`. Optional: a backend whose hosts never charge omits it, and the
 * shell then never asks anybody for credits. Present, it is still only asked about a session the
 * connector marked as somebody else's host (`BackendInitResult.hosted`): an operator is not a
 * customer of their own machine.
 *
 * Amounts are decimal strings, because a ledger counts in units a float cannot hold exactly.
 */

/** A person's account with the host, as the host keeps it. */
export interface CreditAccount {
  /** The account's id with the host: its DID. */
  id: string;
  /** The email the account was made with, or null when it has none. */
  email: string | null;
  /** What is left to spend: a decimal string, or `unlimited`. */
  balance: string;
  /** The wallet the person pays from, or null before they have given one. */
  walletAddress: string | null;
  /** The host does not charge this account. */
  freeAccess: boolean;
}

/** One reading of the account. */
export interface CreditAccountReading {
  /** The account as last read, or null before any read has answered. */
  account: CreditAccount | null;
  /**
   * The backend has answered the first read, or failed to. Until then `account` may be null only
   * because nothing has been asked yet; after, a null `account` means the host did not say.
   */
  settled: boolean;
}

/** What a request for credits answered. */
export interface CreditRequestResult {
  /** The host sent the request to the wallet. */
  success: boolean;
  /** The amount requested, as the host wrote it back. */
  amount: string;
}

export interface CreditsPort {
  /** The unit a balance counts in, as a person reads it after a number: `HF`. */
  readonly unit: string;
  /** The currency a wallet holds, as a person reads it before "wallet": `HoloFuel`. */
  readonly currency: string;
  /**
   * Follow this session's account. `listener` hears the current reading at once, then every change,
   * until the returned function is called.
   */
  watchAccount(listener: (reading: CreditAccountReading) => void): () => void;
  /**
   * Hear each call the host turned down for want of credits, whichever part of the app made it,
   * until the returned function is called.
   */
  onRefused(listener: () => void): () => void;
  /** Whether an error is the host turning a call down for want of credits. */
  isRefusal(error: unknown): boolean;
  /** Record the wallet this account pays from. False when the host did not take it. */
  setWalletAddress(address: string): Promise<boolean>;
  /** Ask the wallet, through the host, for a payment of `amount` (a positive plain decimal). */
  requestCredits(amount: string): Promise<CreditRequestResult>;
}
