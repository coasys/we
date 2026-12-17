/**
 * Transfer-out gate for the host wallet (`runtime.unytSendHot`). Mirrors the executor's own checks
 * (ad4m `runtime_ws.rs` `unyt_send_hot`, `unyt_service::is_positive_decimal_amount`) so a bad
 * request is refused before a review is shown; the executor checks again.
 */
import type { HostingUser } from '@we/backend-shared';

/** The word the operator types to send. */
export const TRANSFER_CONFIRMATION = 'SEND';

/** Digits, optionally `.` and more digits, not zero; no sign, exponent, spaces or separators; ≤ 40 chars. */
export function isPositiveDecimal(amount: string): boolean {
  if (!amount || amount.length > 40) return false;
  if (!/^\d+(\.\d+)?$/.test(amount)) return false;
  return /[1-9]/.test(amount);
}

/** A Holochain agent public key in its `uhCAk…` text form (53 characters). */
export function isAgentKey(text: string): boolean {
  return /^uhCAk[A-Za-z0-9_-]{48}$/.test(text);
}

export interface TransferReview {
  /** The agent key the HOT goes to. */
  recipient: string;
  /** What the operator typed, when it was a hosted user's email. */
  recipientEmail: string | null;
  amount: string;
}

/**
 * Checks a transfer request and resolves a hosted user's email to their HOT wallet address.
 * Returns the review to show, or an error message.
 */
export function reviewTransfer(rawRecipient: string, rawAmount: string, users: HostingUser[]): TransferReview | string {
  const input = rawRecipient.trim();
  const amount = rawAmount.trim();
  if (!input) return 'Enter a recipient: an agent key (uhCAk…) or a hosted user’s email.';
  if (!isPositiveDecimal(amount)) return 'Enter a positive HOT amount, like 12 or 0.5.';
  let recipient = input;
  let recipientEmail: string | null = null;
  if (input.includes('@')) {
    const user = users.find((u) => u.email?.toLowerCase() === input.toLowerCase());
    if (!user) return `No hosted user with the email ${input}.`;
    if (!user.walletAddress) return `${user.email ?? user.id} has no HOT wallet address on this node.`;
    recipient = user.walletAddress;
    recipientEmail = user.email ?? user.id;
  }
  if (!isAgentKey(recipient)) return 'The recipient is not a Holochain agent key (uhCAk…).';
  return { recipient, recipientEmail, amount };
}

/** The review line the operator confirms. */
export function describeTransfer(review: TransferReview): string {
  const who = review.recipientEmail ? `${review.recipientEmail} (${review.recipient})` : review.recipient;
  return `Send ${review.amount} HOT to ${who}. This cannot be undone.`;
}
