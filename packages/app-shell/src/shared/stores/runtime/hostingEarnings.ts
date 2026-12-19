/**
 * Host earnings from the operator's wallet history page: incoming payments, their total, and a
 * per-user split where an entry names the payer's address and that address is a hosted user's
 * wallet address. Entries the backend could not read an amount or a direction from are left out
 * rather than guessed, and so are entries in another unit than the ledger's or ones naming a
 * standing the backend does not know.
 */
import type { HostingHistory, HostingLedgerEntry, HostingUser } from '@we/backend-shared';

import { formatAmount } from './hostingLedgerFormat';
import { formatLocalDateTime } from './hostingPayout';

export const RECENT_PAYMENTS = 5;

export interface HostingEarnings {
  /** `12.50 HF`, in the ledger's unit. */
  total: string;
  /** Incoming entries counted. */
  count: number;
  /** Newest first as the ledger orders them, at most {@link RECENT_PAYMENTS}; `date` in local time. */
  recent: { amount: string; from: string; date: string }[];
  /** One row per hosted user who paid on this page; empty when no entry could be attributed. */
  perUser: { did: string; email: string | null; total: string; count: number }[];
  /** Says the total covers the loaded history page only. */
  scope: string;
}

/** An entry whose amount and direction the backend read, in the ledger's own unit. */
export type ReadEntry = HostingLedgerEntry & { amount: number; direction: 'incoming' | 'outgoing' };

/**
 * The entries of a page that can be read: an amount, a direction, and the ledger's unit (or none
 * named). Others are left out rather than guessed.
 */
export function readEntries(history: HostingHistory, unit: string): ReadEntry[] {
  return history.entries.filter(
    (e): e is ReadEntry =>
      e.amount !== null && e.direction !== null && (e.unit === null || e.unit.toUpperCase() === unit.toUpperCase()),
  );
}

/**
 * Settled read entries: an offer still waiting, or one refused, moved nothing and is not counted.
 * Neither is an entry whose `tx_type` the backend could not place (`status` explicitly `null`,
 * distinct from naming none) — it is kept for listing but never counts toward a total.
 */
export function countableEntries(history: HostingHistory, unit: string): ReadEntry[] {
  return readEntries(history, unit).filter(
    (e) => e.status !== 'pending' && e.status !== 'rejected' && e.status !== null,
  );
}

/** Says what a total covers: the loaded history page only. */
export function historyScope(history: HostingHistory): string {
  return history.entries.length > 0
    ? `Loaded wallet entries: ${history.entries.length}.`
    : 'No wallet history loaded yet.';
}

/** A ledger date as a local `2026-12-14 19:05`; empty when absent, unchanged when it is not a date. */
export function localPaymentDate(date: string | null, offsetAt: (at: number) => number): string {
  if (!date) return '';
  const ms = Date.parse(date);
  return Number.isNaN(ms) ? date : formatLocalDateTime(ms / 1000, offsetAt(ms));
}

/**
 * `offset`: minutes to add to UTC for local time, one value or a lookup by payment instant — each
 * payment's own, so a daylight-saving boundary between two payments shifts only the later date.
 */
export function summarizeEarnings(
  history: HostingHistory,
  users: HostingUser[],
  unit: string,
  offset: number | ((at: number) => number) = 0,
): HostingEarnings {
  const offsetAt = typeof offset === 'function' ? offset : () => offset;
  const byWallet = new Map<string, HostingUser>();
  for (const u of users) if (u.walletAddress) byWallet.set(u.walletAddress, u);
  let sum = 0;
  let count = 0;
  const recent: HostingEarnings['recent'] = [];
  const perUser = new Map<string, { user: HostingUser; sum: number; count: number }>();
  for (const facts of countableEntries(history, unit)) {
    if (facts.direction !== 'incoming') continue;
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
        amount: `+${formatAmount(facts.amount, unit)}`,
        from: payer ? (payer.email ?? payer.id) : facts.counterparty ? shortKey(facts.counterparty) : 'Unknown payer',
        date: localPaymentDate(facts.date, offsetAt),
      });
  }
  return {
    total: formatAmount(sum, unit),
    count,
    recent,
    perUser: [...perUser.values()].map((r) => ({
      did: r.user.id,
      email: r.user.email,
      total: formatAmount(r.sum, unit),
      count: r.count,
    })),
    scope: historyScope(history),
  };
}

export function shortKey(key: string): string {
  return key.length > 16 ? `${key.slice(0, 5)}…${key.slice(-4)}` : key;
}
