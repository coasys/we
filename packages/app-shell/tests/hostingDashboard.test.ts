import type { HostingUser } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  deriveHostingDashboard,
  isOnline,
  needsAttention,
  ONLINE_WINDOW_MS,
} from '../src/shared/stores/runtime/hostingDashboard';
import type { HostingRateRow } from '../src/shared/stores/runtime/hostingRates';

const NOW = Date.parse('2026-12-18T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const user = (over: Partial<HostingUser>): HostingUser => ({
  email: null,
  id: 'did:key:z6MkAnna',
  lastSeen: null,
  credits: '5',
  freeAccess: false,
  walletAddress: null,
  ...over,
});

const rate = (key: string, saved: number | null): HostingRateRow => ({
  key,
  label: key,
  unit: 'per token',
  saved,
  effective: saved ?? 0,
  plain: `${saved ?? 0}`,
  suggested: 0.05,
  summary: '',
});

describe('isOnline', () => {
  it('is online within the executor window, inclusive, and offline after or never seen', () => {
    expect(isOnline(ago(0), NOW)).toBe(true);
    expect(isOnline(ago(ONLINE_WINDOW_MS), NOW)).toBe(true);
    expect(isOnline(ago(ONLINE_WINDOW_MS + 1), NOW)).toBe(false);
    expect(isOnline(null, NOW)).toBe(false);
    expect(isOnline('not a date', NOW)).toBe(false);
  });
});

describe('needsAttention', () => {
  it('names users out of credits, unsaved rates and an unreachable node', () => {
    const got = needsAttention({
      users: [
        user({ email: 'carl@x.org', credits: '0' }),
        user({ id: 'did:2', credits: '0', freeAccess: true }),
        user({ id: 'did:3', credits: '3' }),
      ],
      free: false,
      rates: [rate('llama', null), rate('link', 0)],
      reachable: false,
    });
    expect(got).toEqual([
      { text: 'People cannot reach this host. Check its public address.', page: 'node' },
      { text: 'carl@x.org is out of credits.', page: 'users' },
      { text: 'No rate saved for llama.', page: 'prices' },
    ]);
  });

  it('asks nothing about credits or rates when hosting is free for everyone', () => {
    expect(
      needsAttention({ users: [user({ credits: '0' })], free: true, rates: [rate('llama', null)], reachable: true }),
    ).toEqual([]);
  });
});

describe('deriveHostingDashboard', () => {
  it('counts users and who is online, and leaves unknown amounts empty', () => {
    const view = deriveHostingDashboard({
      users: [
        user({ email: 'anna@x.org', lastSeen: ago(60_000) }),
        user({ id: 'did:key:z6MkBenLongerThanTwentyChars', lastSeen: ago(3_600_000) }),
        user({ id: 'did:3' }),
      ],
      free: false,
      rates: [],
      reachable: true,
      earnings: null,
      balance: { amount: null, unit: null, readable: '' },
      balanceStatus: 'ok',
      unit: 'HF',
      now: NOW,
      usersRead: true,
    });
    expect(view.usersRead).toBe(true);
    expect(view.users).toBe(3);
    expect(view.online).toBe(1);
    expect(view.onlineUsers).toEqual([{ id: 'did:key:z6MkAnna', name: 'anna@x.org', standing: '5 credits' }]);
    expect(view.earned).toBe('');
    expect(view.balance).toBe('');
    expect(view.recent).toEqual([]);
  });

  it('shows the balance in its unit and the earnings with their scope', () => {
    const view = deriveHostingDashboard({
      users: [],
      free: true,
      rates: [],
      reachable: true,
      earnings: { total: '3.00 HF', count: 2, recent: [], perUser: [], scope: 'Loaded wallet entries: 4.' },
      balance: { amount: '2.1', unit: null, readable: '' },
      balanceStatus: 'ok',
      unit: 'HF',
      now: NOW,
      usersRead: false,
    });
    expect(view.balance).toBe('2.10 HF');
    expect(view.balanceUnit).toBe('HF');
    expect(view.balanceAmount).toBe('2.1');
    expect(view.earned).toBe('3.00 HF');
    expect(view.earnedScope).toBe('Loaded wallet entries: 4.');
  });

  it('offers the whole balance as an amount only in the ledger’s unit, not a unit the read named', () => {
    const inLedgerUnit = deriveHostingDashboard({
      users: [],
      free: true,
      rates: [],
      reachable: true,
      earnings: null,
      balance: { amount: '10', unit: 'hf', readable: '' },
      balanceStatus: 'ok',
      unit: 'HF',
      now: NOW,
      usersRead: true,
    });
    expect(inLedgerUnit.balanceUnit).toBe('hf');
    expect(inLedgerUnit.balanceAmount).toBe('10');
    // A reading in another unit ({balance: {'3': '10'}} → 'unit 3') stays on display but is no
    // payout amount: sending it as HF would prepare a wrong amount, so the field stays empty.
    const otherUnit = deriveHostingDashboard({
      users: [],
      free: true,
      rates: [],
      reachable: true,
      earnings: null,
      balance: { amount: '10', unit: 'unit 3', readable: '' },
      balanceStatus: 'ok',
      unit: 'HF',
      now: NOW,
      usersRead: true,
    });
    expect(otherUnit.balance).toBe('10.00 unit 3');
    expect(otherUnit.balanceUnit).toBe('unit 3');
    expect(otherUnit.balanceAmount).toBe('');
  });
});
