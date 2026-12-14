import { describe, expect, it } from 'vitest';

import {
  formatHistoryEntry,
  formatHostingHistory,
  formatHostingWallet,
  formatHot,
  formatUnknown,
} from '../src/shared/stores/runtime/hostingLedgerFormat';

const json = (v: unknown) => JSON.stringify(v, null, 2);

describe('hosting ledger formatting', () => {
  it('formats amounts with two decimals and HOT', () => {
    expect(formatHot('12.5')).toBe('12.50 HOT');
    expect(formatHot(1)).toBe('1.00 HOT');
  });

  it('formats the wallet balance instead of raw JSON', () => {
    const text = formatHostingWallet({
      agentKey: 'k',
      balance: { amount: '12.5', readable: json({ balance: '12.5' }) },
    });
    expect(text).toBe('Balance: 12.50 HOT');
    expect(formatHostingWallet({ agentKey: null, balance: null })).toBe('No balance yet.');
  });

  it('falls back to readable lines when the balance has no amount', () => {
    const text = formatHostingWallet({
      agentKey: 'k',
      balance: { amount: null, readable: json({ state: 'pending', fees: [1, 2] }) },
    });
    expect(text).toBe('state: pending\nfees: 1, 2');
    expect(text).not.toContain('{');
  });

  it('formats a history entry as a row', () => {
    expect(formatHistoryEntry({ amount: '1', direction: 'incoming', timestamp: '2026-12-14T18:05:00Z' })).toBe(
      '+1.00 HOT incoming · 2026-12-14 18:05',
    );
    expect(formatHistoryEntry({ amount: -2.5, timestamp: Date.UTC(2026, 11, 14, 9) * 1000 })).toBe(
      '-2.50 HOT outgoing · 2026-12-14 09:00',
    );
  });

  it('formats a history page one row per line', () => {
    const text = formatHostingHistory({
      entries: [json({ amount: 1, type: 'credit', time: '2026-12-14T18:05:00Z' }), json({ amount: 3, type: 'debit' })],
      readable: '',
    });
    expect(text).toBe('+1.00 HOT incoming · 2026-12-14 18:05\n-3.00 HOT outgoing');
    expect(formatHostingHistory({ entries: [], readable: '[]' })).toBe('No transactions yet.');
  });

  it('shows unknown payloads safely and readably', () => {
    expect(formatHistoryEntry({ id: 1, memo: 'x', meta: { a: 1 } })).toBe('id: 1\nmemo: x\nmeta:\n  a: 1');
    expect(formatHostingHistory({ entries: [], readable: json({ cursor: 'abc', total: 0 }) })).toBe(
      'cursor: abc\ntotal: 0',
    );
    expect(formatHostingHistory({ entries: ['not json'], readable: '' })).toBe('not json');
    expect(formatUnknown(null)).toBe('—');
  });
});

describe('hosting earnings', async () => {
  const { summarizeEarnings } = await import('../src/shared/stores/runtime/hostingEarnings');
  it('totals incoming entries, keeps at most five recent, and leaves unattributed payers out of perUser', () => {
    const entries = Array.from({ length: 7 }, (_, i) =>
      JSON.stringify({ amount: 1, direction: 'in', from: `uhCAk${i}` }),
    );
    entries.push(JSON.stringify({ amount: 4, direction: 'out' }), JSON.stringify({ note: 'no amount' }));
    const e = summarizeEarnings({ entries, readable: '' }, []);
    expect(e.total).toBe('7.00 HOT');
    expect(e.count).toBe(7);
    expect(e.recent).toHaveLength(5);
    expect(e.perUser).toEqual([]);
    expect(e.scope).toBe('Loaded wallet entries: 9.');
  });
  it('is zero with no history', () => {
    expect(summarizeEarnings({ entries: [], readable: '[]' }, [])).toMatchObject({ total: '0.00 HOT', count: 0 });
  });
});
