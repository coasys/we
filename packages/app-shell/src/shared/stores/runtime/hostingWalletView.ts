/**
 * The node's own wallet as the Hosting page shows it: balance, the address others pay it at, what
 * came in and went out on the loaded history page, and one line per transfer. Built from the same
 * readings as the earnings summary; entries without a readable amount, direction or with another
 * unit stay out of the totals but keep a line of their own marked `Unclassified`, with the raw
 * record in its details. Offers still waiting and refused ones are listed but not totalled: they
 * moved nothing. An entry whose `tx_type` the backend could not place is `Unclassified` too.
 */
import type { HostingHistory, HostingLedgerEntry, HostingUser, HostingWallet } from '@we/backend-shared';

import { historyScope, readEntries, type ReadEntry, shortKey } from './hostingEarnings';
import { formatAmount, formatLocalDate } from './hostingLedgerFormat';

/** Where a read of the node stands: not answered yet, answered, or its latest attempt failed. */
export type HostingReadStatus = 'idle' | 'ok' | 'failed';

export interface HostingWalletEntry {
  /** Stable within the page, for opening one row's details. */
  key: string;
  /** 'unknown' when the reading named none; only an unclassified row carries it. */
  direction: 'in' | 'out' | 'unknown';
  /**
   * What happened, for a person: `Received`, `Sent`, `Sending`, `Incoming proposal`, `Rejected` —
   * or `Unclassified` when the entry's standing or shape could not be read.
   */
  label: string;
  /** Signed, with unit: `+1,000.00 HF`, `-2.50 HF`; unsigned for an unclassified row's amount, `` when unreadable. */
  amount: string;
  /** A hosted user's email when the address is theirs, else the shortened address (`uhCAk…wxyz`). */
  counterparty: string;
  /** Local date and time, `2026-12-14 19:05`; `` when the entry names none. */
  date: string;
  /** `label: value` lines for the opened row: the full address, the ledger's type and id, the fee. */
  details: string[];
  /** The reading stayed out of the totals: details show the raw record. */
  unclassified?: boolean;
}

export interface HostingWalletView {
  /** `1,020.00 HF`, or `` when the ledger gave no amount. Stays the last known one while a re-read is out or failed. */
  balance: string;
  /** The balance read: only on 'ok' does an empty `balance` mean there is none. */
  balanceStatus: HostingReadStatus;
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
  /** The history read, as `balanceStatus`. */
  historyStatus: HostingReadStatus;
  /** Says the totals cover the loaded history page only. */
  scope: string;
}

/**
 * As the Launcher's Wallet names them, from where the transfer stands and which way it went.
 * Entries whose `tx_type` the backend could not place never reach here — `status` explicitly
 * `null` is `Unclassified` already, not `Sent`.
 */
function labelFor(e: HostingLedgerEntry & { direction: 'incoming' | 'outgoing' }): string {
  const incoming = e.direction === 'incoming';
  if (e.status === 'rejected') return 'Rejected';
  if (e.status === 'pending') return incoming ? 'Incoming proposal' : 'Sending';
  return incoming ? 'Received' : 'Sent';
}

/** One row for an entry that stayed out of the totals: what was read, and the raw record. */
function unclassifiedEntry(
  e: HostingLedgerEntry,
  key: string,
  unit: string,
  counterparty: string,
  date: string,
): HostingWalletEntry {
  return {
    key,
    direction: e.direction === 'incoming' ? 'in' : e.direction === 'outgoing' ? 'out' : 'unknown',
    label: 'Unclassified',
    amount: e.amount !== null ? formatAmount(e.amount, e.unit ?? unit) : '',
    counterparty,
    date,
    details: [
      e.kind ? `Ledger type: ${e.kind}` : '',
      e.id ? `Id: ${e.id}` : '',
      e.counterparty ? `Other side: ${e.counterparty}` : '',
      // The record as the adapter wrote it — this is the row where the raw values matter, since
      // the app could not read the transfer itself.
      e.readable,
    ].filter(Boolean),
    unclassified: true,
  };
}

export function hostingWalletView(
  wallet: HostingWallet | null,
  history: HostingHistory | null,
  users: HostingUser[],
  unit: string,
  status: { balance: HostingReadStatus; history: HostingReadStatus },
): HostingWalletView {
  const byWallet = new Map<string, HostingUser>();
  for (const u of users) if (u.walletAddress) byWallet.set(u.walletAddress, u);
  const counted = new Set<HostingLedgerEntry>(history ? readEntries(history, unit) : []);
  let inSum = 0;
  let outSum = 0;
  let inCount = 0;
  let outCount = 0;
  // The disclosure key's fallback for entries with no id of their own, scoped to the loaded page:
  // a refresh whose page differs closes the old row's disclosure rather than handing it to
  // whichever entry lands in its place. Identical rows keep the same page fingerprint.
  const pageList = history?.entries ?? [];
  const pageScope = pageList.length
    ? `${pageList.length}:${pageList[0].id ?? pageList[0].date ?? ''}:${pageList[pageList.length - 1].id ?? ''}`
    : 'none';
  const entries: HostingWalletEntry[] = pageList.map((e, i) => {
    const key = e.id ?? `${pageScope}-entry-${i}`;
    const user = e.counterparty ? byWallet.get(e.counterparty) : undefined;
    const counterparty = user ? (user.email ?? user.id) : e.counterparty ? shortKey(e.counterparty) : 'Unknown';
    const date = formatLocalDate(e.date) ?? '';
    // `status` explicitly null — a `tx_type` the backend could not place — keeps a marked row with
    // the raw record and never counts, like an entry the backend could not read.
    if (!counted.has(e) || e.status === null) return unclassifiedEntry(e, key, unit, counterparty, date);
    // `counted` holds exactly the read entries: an amount and a direction in the ledger's unit.
    const read = e as ReadEntry;
    const incoming = read.direction === 'incoming';
    const settled = read.status !== 'pending' && read.status !== 'rejected';
    if (settled && incoming) {
      inSum += read.amount;
      inCount++;
    } else if (settled) {
      outSum += read.amount;
      outCount++;
    }
    const details = [
      read.counterparty ? `${incoming ? 'From' : 'To'}: ${read.counterparty}` : '',
      read.kind ? `Ledger type: ${read.kind}` : '',
      read.fee ? `Fee: ${formatAmount(read.fee, unit)}` : '',
      read.id ? `Id: ${read.id}` : '',
    ].filter(Boolean);
    return {
      key,
      direction: incoming ? 'in' : 'out',
      label: labelFor(read),
      amount: `${incoming ? '+' : '-'}${formatAmount(read.amount, unit)}`,
      counterparty,
      date,
      details,
    };
  });
  const balance = wallet?.balance ?? null;
  const balanceUnit = balance?.unit ?? unit;
  return {
    balance: balance?.amount != null ? formatAmount(balance.amount, balanceUnit) : '',
    balanceStatus: status.balance,
    // `proposed` and `feesOwed` are read in the ledger's own unit (the adapter keeps only HF
    // amounts for them) — the balance's unit may be a different index and must not label them.
    proposed: balance?.proposed != null ? `Proposed balance: ${formatAmount(balance.proposed, unit)}` : '',
    feesOwed: balance?.feesOwed != null ? `Fees owed: ${formatAmount(balance.feesOwed, unit)}` : '',
    address: wallet?.agentKey ?? '',
    incoming: { total: formatAmount(inSum, unit), count: inCount },
    outgoing: { total: formatAmount(outSum, unit), count: outCount },
    entries,
    historyRead: history != null,
    historyStatus: status.history,
    scope: history ? historyScope(history) : 'No wallet history loaded yet.',
  };
}
