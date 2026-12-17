/**
 * Transfer-out gate for the host wallet (`HostingLedgerPort.send`): a bad request is refused before
 * a review is shown, and the backend checks again when it sends. The amount is a positive plain
 * decimal; the recipient an address on the ledger (`HostingLedgerPort.isAddress`) or a hosted
 * user's email, read as that user's wallet address.
 */
import type { HostingLedgerPort, HostingUser } from '@we/backend-shared';

import { withUnit } from './hostingRates';

/** What the gate needs of the ledger: how an address looks, and the unit amounts are in. */
export type TransferLedger = Pick<HostingLedgerPort, 'isAddress' | 'addressHint' | 'unit'>;

/** The word the operator types to send. */
export const TRANSFER_CONFIRMATION = 'SEND';

/** Digits, optionally `.` and more digits, not zero; no sign, exponent, spaces or separators; ≤ 40 chars. */
export function isPositiveDecimal(amount: string): boolean {
  if (!amount || amount.length > 40) return false;
  if (!/^\d+(\.\d+)?$/.test(amount)) return false;
  return /[1-9]/.test(amount);
}

export interface TransferReview {
  /** The address the amount goes to. */
  recipient: string;
  /** What the operator typed, when it was a hosted user's email. */
  recipientEmail: string | null;
  amount: string;
}

/**
 * Checks a transfer request and resolves a hosted user's email to their wallet address.
 * Returns the review to show, or an error message.
 */
export function reviewTransfer(
  rawRecipient: string,
  rawAmount: string,
  users: HostingUser[],
  ledger: TransferLedger,
): TransferReview | string {
  const input = rawRecipient.trim();
  const amount = rawAmount.trim();
  if (!input) return `Enter a recipient: ${ledger.addressHint} or a hosted user’s email.`;
  if (!isPositiveDecimal(amount)) return 'Enter an amount above zero, like 12 or 0.5.';
  let recipient = input;
  let recipientEmail: string | null = null;
  if (input.includes('@')) {
    const user = users.find((u) => u.email?.toLowerCase() === input.toLowerCase());
    if (!user) return `No hosted user with the email ${input}.`;
    if (!user.walletAddress) return `${user.email ?? user.id} has no wallet address on this node.`;
    recipient = user.walletAddress;
    recipientEmail = user.email ?? user.id;
  }
  if (!ledger.isAddress(recipient)) return `The recipient is not ${ledger.addressHint}.`;
  return { recipient, recipientEmail, amount };
}

/** The review line the operator confirms. */
export function describeTransfer(review: TransferReview, unit: string): string {
  const who = review.recipientEmail ? `${review.recipientEmail} (${review.recipient})` : review.recipient;
  return `Send ${withUnit(review.amount, unit)} to ${who}. This cannot be undone.`;
}
