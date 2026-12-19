/**
 * The hosted-users list as the Hosting page shows it: one row per account with when it was last
 * seen, whether it counts as online, its standing and what it paid on the loaded wallet page.
 * Nothing here is guessed: a value the backend did not give is shown as absent.
 */
import type { HostingUser } from '@we/backend-shared';

import type { HostingEarnings } from './hostingEarnings';

/**
 * How recent a sighting counts as online. The AD4M executor calls a managed user online when it
 * was seen within 600 s, and writes `last_seen` on authenticated requests at most every 200 s.
 */
export const ONLINE_WINDOW_MS = 10 * 60 * 1000;

export interface HostingUserRow {
  /** The account's DID. */
  id: string;
  /** Email, or the shortened DID when the account has none. */
  name: string;
  /** `3 min ago`, `Never`, or the timestamp as it came when it cannot be read. */
  lastSeen: string;
  /** Seen within {@link ONLINE_WINDOW_MS}; false when never seen. */
  online: boolean;
  /** `Free access` or `Metered · 12.5 credits` — the effective standing: free while the node hosts free, or this user's own override is on. */
  standing: string;
  credits: string;
  /** The user's own free-access override — what its switch is bound to, unaffected by the node-wide mode. */
  freeAccess: boolean;
  /** What this user paid on the loaded wallet page, `` when nothing is attributed. */
  paid: string;
  /** `3 spaces`, `` when the backend does not say. */
  perspectives: string;
  walletAddress: string | null;
}

export interface HostingUsersSummary {
  total: number;
  online: number;
  metered: number;
  free: number;
}

export function shortDid(did: string): string {
  return did.length > 24 ? `${did.slice(0, 14)}…${did.slice(-6)}` : did;
}

function ago(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.floor(h / 24)} days ago`;
}

function seenAt(user: HostingUser): number | null {
  if (!user.lastSeen) return null;
  const t = Date.parse(user.lastSeen);
  return Number.isNaN(t) ? null : t;
}

/**
 * Rows, online first, then most recently seen, never-seen last. `free` is the node-wide free mode:
 * while it is on every row's standing reads free — `freeAccess` stays the user's own override, what
 * the row's switch is bound to.
 */
export function hostingUserRows(
  users: HostingUser[],
  earnings: HostingEarnings | null,
  now: number,
  free = false,
): HostingUserRow[] {
  const paidBy = new Map((earnings?.perUser ?? []).map((p) => [p.did, p.total]));
  return users
    .map((user) => {
      const at = seenAt(user);
      const online = at !== null && now - at <= ONLINE_WINDOW_MS;
      const count = user.perspectiveCount;
      const row: HostingUserRow = {
        id: user.id,
        name: user.email ?? shortDid(user.id),
        lastSeen: at !== null && Number.isFinite(now) ? ago(now - at) : (user.lastSeen ?? 'Never'),
        online,
        standing: free || user.freeAccess ? 'Free access' : `Metered · ${user.credits} credits`,
        credits: user.credits,
        freeAccess: user.freeAccess,
        paid: paidBy.get(user.id) ?? '',
        perspectives:
          typeof count === 'number' && Number.isFinite(count) ? `${count} ${count === 1 ? 'space' : 'spaces'}` : '',
        walletAddress: user.walletAddress,
      };
      return { row, at };
    })
    .sort((a, b) => {
      if (a.row.online !== b.row.online) return a.row.online ? -1 : 1;
      if (a.at === null || b.at === null) return a.at === null ? (b.at === null ? 0 : 1) : -1;
      return b.at - a.at;
    })
    .map((x) => x.row);
}

export function hostingUsersSummary(rows: HostingUserRow[], free = false): HostingUsersSummary {
  const freeCount = rows.filter((r) => free || r.freeAccess).length;
  return {
    total: rows.length,
    online: rows.filter((r) => r.online).length,
    metered: rows.length - freeCount,
    free: freeCount,
  };
}
