/**
 * The node's own wallet as the Hosting page shows it: balance, the address others pay it at, what
 * came in and went out on the loaded history page, and one line per entry. Built from the same
 * readings as the earnings summary; entries without a readable amount, direction or with another
 * unit are left out of the totals and the list.
 */
import type { HostingHistory, HostingUser, HostingWallet } from '@we/backend-shared';

import { countableEntries, historyScope, shortKey } from './hostingEarnings';
import { formatAmount, formatLedgerDate } from './hostingLedgerFormat';

export interface HostingWalletEntry {
  direction: 'in' | 'out';
  /** Signed, with unit: `+1.00 HF`, `-2.50 HF`. */
  amount: string;
  /** A hosted user's email or name when the address is theirs, else the shortened address. */
  counterparty: string;
  date: string;
}

export interface HostingWalletView {
  /** `12.50 HF`, or `` when the ledger gave no amount. */
  balance: string;
  /** The node's own address on the ledger, for receiving; `` before it has one. */
  address: string;
  incoming: { total: string; count: number };
  outgoing: { total: string; count: number };
  entries: HostingWalletEntry[];
  /** Says the totals cover the loaded history page only. */
  scope: string;
}

export function hostingWalletView(
  wallet: HostingWallet | null,
  history: HostingHistory | null,
  users: HostingUser[],
  unit: string,
): HostingWalletView {
  const byWallet = new Map<string, HostingUser>();
  for (const u of users) if (u.walletAddress) byWallet.set(u.walletAddress, u);
  const read = history ? countableEntries(history, unit) : [];
  let inSum = 0;
  let outSum = 0;
  let inCount = 0;
  let outCount = 0;
  const entries: HostingWalletEntry[] = read.map((e) => {
    const incoming = e.direction === 'incoming';
    if (incoming) {
      inSum += e.amount;
      inCount++;
    } else {
      outSum += e.amount;
      outCount++;
    }
    const user = e.counterparty ? byWallet.get(e.counterparty) : undefined;
    return {
      direction: incoming ? 'in' : 'out',
      amount: `${incoming ? '+' : '-'}${formatAmount(e.amount, unit)}`,
      counterparty: user ? (user.email ?? user.id) : e.counterparty ? shortKey(e.counterparty) : 'Unknown',
      date: formatLedgerDate(e.date) ?? '',
    };
  });
  const amount = wallet?.balance?.amount ?? null;
  return {
    balance: amount !== null ? formatAmount(amount, wallet?.balance?.unit ?? unit) : '',
    address: wallet?.agentKey ?? '',
    incoming: { total: formatAmount(inSum, unit), count: inCount },
    outgoing: { total: formatAmount(outSum, unit), count: outCount },
    entries,
    scope: history ? historyScope(history) : 'No wallet history loaded yet.',
  };
}
