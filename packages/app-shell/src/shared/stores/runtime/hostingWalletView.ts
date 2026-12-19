/**
 * The node's own wallet as the Hosting page shows it: balance, the address others pay it at, what
 * came in and went out on the loaded history page, and one line per transfer. Built from the same
 * readings as the earnings summary; entries without a readable amount, direction or with another
 * unit are left out of the totals and the list. Offers still waiting and refused ones are listed
 * but not totalled: they moved nothing.
 */
import type { HostingHistory, HostingLedgerEntry, HostingUser, HostingWallet } from '@we/backend-shared';

import { historyScope, readEntries, shortKey } from './hostingEarnings';
import { formatAmount, formatLocalDate } from './hostingLedgerFormat';

export interface HostingWalletEntry {
  /** Stable within the page, for opening one row's details. */
  key: string;
  direction: 'in' | 'out';
  /** What happened, for a person: `Received`, `Sent`, `Sending`, `Incoming proposal`, `Rejected`. */
  label: string;
  /** Signed, with unit: `+1,000.00 HF`, `-2.50 HF`. */
  amount: string;
  /** A hosted user's email when the address is theirs, else the shortened address (`uhCAk…wxyz`). */
  counterparty: string;
  /** Local date and time, `2026-12-14 19:05`; `` when the entry names none. */
  date: string;
  /** `label: value` lines for the opened row: the full address, the ledger's type and id, the fee. */
  details: string[];
}

export interface HostingWalletView {
  /** `1,020.00 HF`, or `` when the ledger gave no amount. */
  balance: string;
  /** `Proposed balance: 5.00 HF`, or `` when the ledger names none. */
  proposed: string;
  /** `Fees owed: 0.10 HF`, or `` when the ledger names none. */
  feesOwed: string;
  /** The node's own address on the ledger, for receiving; `` before it has one. */
  address: string;
  incoming: { total: string; count: number };
  outgoing: { total: string; count: number };
  entries: HostingWalletEntry[];
  /** The history was read at least once: only then does an empty `entries` mean no transactions. */
  historyRead: boolean;
  /** Says the totals cover the loaded history page only. */
  scope: string;
}

/** As the Launcher's Wallet names them, from where the transfer stands and which way it went. */
function labelFor(e: HostingLedgerEntry & { direction: 'incoming' | 'outgoing' }): string {
  const incoming = e.direction === 'incoming';
  if (e.status === 'rejected') return 'Rejected';
  if (e.status === 'pending') return incoming ? 'Incoming proposal' : 'Sending';
  return incoming ? 'Received' : 'Sent';
}

export function hostingWalletView(
  wallet: HostingWallet | null,
  history: HostingHistory | null,
  users: HostingUser[],
  unit: string,
): HostingWalletView {
  const byWallet = new Map<string, HostingUser>();
  for (const u of users) if (u.walletAddress) byWallet.set(u.walletAddress, u);
  const read = history ? readEntries(history, unit) : [];
  let inSum = 0;
  let outSum = 0;
  let inCount = 0;
  let outCount = 0;
  const entries: HostingWalletEntry[] = read.map((e, i) => {
    const incoming = e.direction === 'incoming';
    const settled = e.status !== 'pending' && e.status !== 'rejected';
    if (settled && incoming) {
      inSum += e.amount;
      inCount++;
    } else if (settled) {
      outSum += e.amount;
      outCount++;
    }
    const user = e.counterparty ? byWallet.get(e.counterparty) : undefined;
    const details = [
      e.counterparty ? `${incoming ? 'From' : 'To'}: ${e.counterparty}` : '',
      e.kind ? `Ledger type: ${e.kind}` : '',
      e.fee ? `Fee: ${formatAmount(e.fee, unit)}` : '',
      e.id ? `Id: ${e.id}` : '',
    ].filter(Boolean);
    return {
      key: e.id ?? `entry-${i}`,
      direction: incoming ? 'in' : 'out',
      label: labelFor(e),
      amount: `${incoming ? '+' : '-'}${formatAmount(e.amount, unit)}`,
      counterparty: user ? (user.email ?? user.id) : e.counterparty ? shortKey(e.counterparty) : 'Unknown',
      date: formatLocalDate(e.date) ?? '',
      details,
    };
  });
  const balance = wallet?.balance ?? null;
  const balanceUnit = balance?.unit ?? unit;
  return {
    balance: balance?.amount != null ? formatAmount(balance.amount, balanceUnit) : '',
    proposed: balance?.proposed != null ? `Proposed balance: ${formatAmount(balance.proposed, balanceUnit)}` : '',
    feesOwed: balance?.feesOwed != null ? `Fees owed: ${formatAmount(balance.feesOwed, balanceUnit)}` : '',
    address: wallet?.agentKey ?? '',
    incoming: { total: formatAmount(inSum, unit), count: inCount },
    outgoing: { total: formatAmount(outSum, unit), count: outCount },
    entries,
    historyRead: history != null,
    scope: history ? historyScope(history) : 'No wallet history loaded yet.',
  };
}
