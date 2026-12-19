import type { HostingLedgerEntry } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  formatAmount,
  formatHistoryEntry,
  formatHostingHistory,
  formatHostingWallet,
  formatUnknown,
} from '../src/shared/stores/runtime/hostingLedgerFormat';

const json = (v: unknown) => JSON.stringify(v, null, 2);
/** An entry as a backend reads one: the facts it found, and the entry as it came. */
const entry = (facts: Partial<HostingLedgerEntry>, raw: unknown = facts): HostingLedgerEntry => ({
  amount: null,
  direction: null,
  unit: null,
  date: null,
  counterparty: null,
  readable: json(raw),
  ...facts,
});

describe('hosting ledger formatting', () => {
  it("formats amounts with two decimals and the ledger's unit", () => {
    expect(formatAmount('12.5', 'CR')).toBe('12.50 CR');
    expect(formatAmount(1, 'CR')).toBe('1.00 CR');
    expect(formatAmount(1, '')).toBe('1.00');
    expect(formatAmount(1020, 'HF')).toBe('1,020.00 HF');
    expect(formatAmount('-1234567.5', 'HF')).toBe('-1,234,567.50 HF');
  });

  it('formats the wallet balance instead of raw JSON, in the unit the reading names if it names one', () => {
    const balance = { amount: '12.5', unit: null, readable: json({ balance: '12.5' }) };
    expect(formatHostingWallet({ agentKey: 'k', balance }, 'CR')).toBe('Balance: 12.50 CR');
    expect(formatHostingWallet({ agentKey: 'k', balance: { ...balance, unit: 'XY' } }, 'CR')).toBe('Balance: 12.50 XY');
    expect(formatHostingWallet({ agentKey: null, balance: null }, 'CR')).toBe('No balance yet.');
  });

  it('falls back to readable lines when the balance has no amount', () => {
    const text = formatHostingWallet(
      { agentKey: 'k', balance: { amount: null, unit: null, readable: json({ state: 'pending', fees: [1, 2] }) } },
      'CR',
    );
    expect(text).toBe('state: pending\nfees: 1, 2');
    expect(text).not.toContain('{');
  });

  it('formats a history entry as a row', () => {
    expect(
      formatHistoryEntry(entry({ amount: 1, direction: 'incoming', date: '2026-12-14T18:05:00.000Z' }), 'CR'),
    ).toBe('+1.00 CR incoming · 2026-12-14 18:05');
    expect(formatHistoryEntry(entry({ amount: 2.5, direction: 'outgoing', date: 'yesterday' }), 'CR')).toBe(
      '-2.50 CR outgoing · yesterday',
    );
  });

  it('formats a history page one row per line', () => {
    const text = formatHostingHistory(
      {
        entries: [
          entry({ amount: 1, direction: 'incoming', date: '2026-12-14T18:05:00Z' }),
          entry({ amount: 3, direction: 'outgoing' }),
        ],
        readable: '',
      },
      'CR',
    );
    expect(text).toBe('+1.00 CR incoming · 2026-12-14 18:05\n-3.00 CR outgoing');
    expect(formatHostingHistory({ entries: [], readable: '[]' }, 'CR')).toBe('No transactions yet.');
  });

  it('shows what the backend could not read safely and readably', () => {
    expect(formatHistoryEntry(entry({}, { id: 1, memo: 'x', meta: { a: 1 } }), 'CR')).toBe(
      'id: 1\nmemo: x\nmeta:\n  a: 1',
    );
    expect(formatHostingHistory({ entries: [], readable: json({ cursor: 'abc', total: 0 }) }, 'CR')).toBe(
      'cursor: abc\ntotal: 0',
    );
    expect(formatHostingHistory({ entries: [{ ...entry({}), readable: 'not json' }], readable: '' }, 'CR')).toBe(
      'not json',
    );
    expect(formatUnknown(null)).toBe('—');
  });
});

describe('hosting earnings', async () => {
  const { summarizeEarnings } = await import('../src/shared/stores/runtime/hostingEarnings');
  it('totals incoming entries, keeps at most five recent, and leaves unattributed payers out of perUser', () => {
    const entries = Array.from({ length: 7 }, (_, i) =>
      entry({ amount: 1, direction: 'incoming', counterparty: `addr-${i}` }),
    );
    entries.push(entry({ amount: 4, direction: 'outgoing' }), entry({}, { note: 'no amount' }));
    const e = summarizeEarnings({ entries, readable: '' }, [], 'CR');
    expect(e.total).toBe('7.00 CR');
    expect(e.count).toBe(7);
    expect(e.recent).toHaveLength(5);
    expect(e.perUser).toEqual([]);
    expect(e.scope).toBe('Loaded wallet entries: 9.');
  });
  it('dates recent payments in local time, like the payout log', () => {
    const entries = [
      entry({ amount: 1, direction: 'incoming', date: '2026-12-14T18:05:00Z' }),
      entry({ amount: 1, direction: 'incoming', date: '2026-12-14T23:30:00.000Z' }),
      entry({ amount: 1, direction: 'incoming', date: 'yesterday' }),
      entry({ amount: 1, direction: 'incoming' }),
    ];
    // CET, an hour ahead of UTC; the second payment crosses midnight.
    const e = summarizeEarnings({ entries, readable: '' }, [], 'CR', 60);
    expect(e.recent.map((r) => r.date)).toEqual(['2026-12-14 19:05', '2026-12-15 00:30', 'yesterday', '']);
    expect(summarizeEarnings({ entries: entries.slice(0, 1), readable: '' }, [], 'CR').recent[0].date).toBe(
      '2026-12-14 18:05',
    );
  });
  it('dates each payment by the offset its own date had, not the one it is read under', () => {
    const entries = [
      entry({ amount: 1, direction: 'incoming', date: '2026-12-14T18:05:00Z' }), // winter: CET
      entry({ amount: 1, direction: 'incoming', date: '2026-07-14T18:05:00Z' }), // summer: CEST
    ];
    // A lookup as `localOffset` gives: Berlin winter +60, summer +120. A single offset — today's,
    // the only one the callers used to pass — would date one of the two an hour wrong.
    const summer = (at: number) => at >= Date.parse('2026-03-29T01:00:00Z') && at < Date.parse('2026-10-25T01:00:00Z');
    const e = summarizeEarnings({ entries, readable: '' }, [], 'CR', (at) => (summer(at) ? 120 : 60));
    expect(e.recent.map((r) => r.date)).toEqual(['2026-12-14 19:05', '2026-07-14 20:05']);
  });
  it('is zero with no history', () => {
    expect(summarizeEarnings({ entries: [], readable: '[]' }, [], 'CR')).toMatchObject({ total: '0.00 CR', count: 0 });
  });
});
