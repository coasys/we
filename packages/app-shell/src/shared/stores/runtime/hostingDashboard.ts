/**
 * The host dashboard, derived from what the hosting store already holds: hosted users, the wallet
 * snapshot, the earnings on the loaded history page, and the rate table. No number here comes from a
 * read the store does not make. Where one is unknown the field is empty, and the template leaves it out.
 *
 * Hosted users are named by email, or by their DID when they have none. Never by their spaces: the
 * host sees counts, not what anybody keeps here.
 */
import type { HostingBalance, HostingUser } from '@we/backend-shared';

import type { HostingEarnings } from './hostingEarnings';
import { formatAmount } from './hostingLedgerFormat';
import type { HostingRateRow } from './hostingRates';
import type { HostingReadStatus } from './hostingWalletView';

/**
 * How recently a hosted user must have been seen to count as online. The executor's own window
 * (`MANAGED_USER_ONLINE_WINDOW_S` in `rust-executor/src/presence.rs`, 600 s). It writes `last_seen`
 * at most every 200 s, so a shorter window would drop active users.
 */
export const ONLINE_WINDOW_MS = 600_000;

export interface HostingDashboardUser {
  id: string;
  /** Email, or a shortened DID. */
  name: string;
  /** `Free access` or `12.50 credits`. */
  standing: string;
}

export interface HostingAttention {
  /** What needs looking at, in one sentence. */
  text: string;
  /** The host page that fixes it: `users`, `prices` or `node`. */
  page: 'users' | 'prices' | 'node';
}

export interface HostingDashboardView {
  /** The hosted-users read answered at least once; until then the counts and empty states are not shown. */
  usersRead: boolean;
  users: number;
  online: number;
  onlineUsers: HostingDashboardUser[];
  /** Incoming payments on the loaded history page, `12.50 HF`; empty without a history page. */
  earned: string;
  /** Says what `earned` covers; never shown without it. */
  earnedScope: string;
  /** The node's spendable balance, `2.10 HF`; empty when the ledger names no amount. */
  balance: string;
  /** The balance read, as `HostingWalletView.balanceStatus`: an empty `balance` is "none" only on 'ok'. */
  balanceStatus: HostingReadStatus;
  /** The unit `balance` was read in — the ledger's own when the reading named none; empty without an amount. */
  balanceUnit: string;
  /**
   * The same balance as a plain decimal, for a payout's amount — only while it was read in the
   * ledger's unit (or named none, which the ledger's own stands in for): a balance in another
   * unit is shown in `balance`, never prepared as an amount in that unit. Empty when unknown.
   */
  balanceAmount: string;
  attention: HostingAttention[];
  /** The last few incoming payments, newest first. */
  recent: HostingEarnings['recent'];
}

export function isOnline(lastSeen: string | null, now: number): boolean {
  if (!lastSeen) return false;
  const seen = Date.parse(lastSeen);
  return Number.isFinite(seen) && now - seen <= ONLINE_WINDOW_MS;
}

function displayName(u: HostingUser): string {
  if (u.email) return u.email;
  return u.id.length > 20 ? `${u.id.slice(0, 14)}…${u.id.slice(-4)}` : u.id;
}

/** Users with no credits and no free access, operations billed without a saved rate, an unreachable node. */
export function needsAttention(s: {
  users: HostingUser[];
  free: boolean;
  rates: HostingRateRow[];
  reachable: boolean;
}): HostingAttention[] {
  const out: HostingAttention[] = [];
  if (!s.reachable) out.push({ text: 'People cannot reach this host. Check its public address.', page: 'node' });
  if (!s.free) {
    for (const u of s.users) {
      const credits = Number(u.credits);
      if (!u.freeAccess && Number.isFinite(credits) && credits <= 0)
        out.push({ text: `${displayName(u)} is out of credits.`, page: 'users' });
    }
    for (const r of s.rates) if (r.saved === null) out.push({ text: `No rate saved for ${r.label}.`, page: 'prices' });
  }
  return out;
}

export function deriveHostingDashboard(s: {
  users: HostingUser[];
  free: boolean;
  rates: HostingRateRow[];
  reachable: boolean;
  earnings: HostingEarnings | null;
  balance: HostingBalance | null;
  balanceStatus: HostingReadStatus;
  unit: string;
  now: number;
  usersRead: boolean;
}): HostingDashboardView {
  const online = s.users.filter((u) => isOnline(u.lastSeen, s.now));
  const amount = s.balance?.amount ?? null;
  // A reading that names no unit is in the ledger's own (the documented default); one that names
  // another stays displayable but is never the payout shortcut's amount.
  const readUnit = s.balance?.unit ?? s.unit;
  const inLedgerUnit = readUnit.toUpperCase() === s.unit.toUpperCase();
  return {
    usersRead: s.usersRead,
    users: s.users.length,
    online: online.length,
    onlineUsers: online.map((u) => ({
      id: u.id,
      name: displayName(u),
      standing: u.freeAccess || s.free ? 'Free access' : `${u.credits} credits`,
    })),
    earned: s.earnings ? s.earnings.total : '',
    earnedScope: s.earnings ? s.earnings.scope : '',
    balance: amount === null ? '' : formatAmount(amount, readUnit),
    balanceStatus: s.balanceStatus,
    balanceUnit: amount === null ? '' : readUnit,
    balanceAmount: amount !== null && inLedgerUnit ? amount : '',
    attention: needsAttention(s),
    recent: s.earnings?.recent ?? [],
  };
}
