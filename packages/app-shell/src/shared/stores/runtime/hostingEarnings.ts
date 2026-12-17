/**
 * Host earnings from the operator's wallet history page: incoming payments, their total, and a
 * per-user split where an entry names the payer's agent key and that key is a hosted user's
 * HOT wallet address. The Unyt history shape is not a contract; entries without an amount or a
 * direction are left out rather than guessed.
 */
import type { HostingHistory, HostingUser } from '@we/backend-shared';

import { formatHot, historyEntryFacts, parseLedgerEntry } from './hostingLedgerFormat';

export const RECENT_PAYMENTS = 5;

export interface HostingEarnings {
  /** `12.50 HOT`. */
  total: string;
  /** Incoming entries counted. */
  count: number;
  /** Newest first as the ledger orders them, at most {@link RECENT_PAYMENTS}. */
  recent: { amount: string; from: string; date: string }[];
  /** One row per hosted user who paid on this page; empty when no entry could be attributed. */
  perUser: { did: string; email: string | null; total: string; count: number }[];
  /** Says the total covers the loaded history page only. */
  scope: string;
}

export function summarizeEarnings(history: HostingHistory, users: HostingUser[]): HostingEarnings {
  const byWallet = new Map<string, HostingUser>();
  for (const u of users) if (u.walletAddress) byWallet.set(u.walletAddress, u);
  let sum = 0;
  let count = 0;
  const recent: HostingEarnings['recent'] = [];
  const perUser = new Map<string, { user: HostingUser; sum: number; count: number }>();
  for (const text of history.entries) {
    const facts = historyEntryFacts(parseLedgerEntry(text));
    if (!facts || facts.direction !== 'incoming' || facts.unit.toUpperCase() !== 'HOT') continue;
    sum += facts.amount;
    count++;
    const payer = facts.counterparty ? byWallet.get(facts.counterparty) : undefined;
    if (payer) {
      const row = perUser.get(payer.id) ?? { user: payer, sum: 0, count: 0 };
      row.sum += facts.amount;
      row.count++;
      perUser.set(payer.id, row);
    }
    if (recent.length < RECENT_PAYMENTS)
      recent.push({
        amount: `+${formatHot(facts.amount, facts.unit)}`,
        from: payer ? (payer.email ?? payer.id) : facts.counterparty ? shortKey(facts.counterparty) : 'Unknown payer',
        date: facts.date ?? '',
      });
  }
  return {
    total: formatHot(sum),
    count,
    recent,
    perUser: [...perUser.values()].map((r) => ({
      did: r.user.id,
      email: r.user.email,
      total: formatHot(r.sum),
      count: r.count,
    })),
    scope:
      history.entries.length > 0
        ? `Loaded wallet entries: ${history.entries.length}.`
        : 'No wallet history loaded yet.',
  };
}

function shortKey(key: string): string {
  return key.length > 16 ? `${key.slice(0, 10)}…${key.slice(-4)}` : key;
}
