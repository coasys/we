import type { HostingLedgerEntry } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { summarizeEarnings } from '../src/shared/stores/runtime/hostingEarnings';

const entry = (facts: Partial<HostingLedgerEntry>): HostingLedgerEntry => ({
  amount: null,
  direction: null,
  unit: null,
  date: null,
  counterparty: null,
  readable: '',
  ...facts,
});
const page = (...entries: HostingLedgerEntry[]) => ({ entries, readable: '' });

describe('hosting incoming totals never guess ledger semantics', () => {
  it('does not count positive amounts with no direction as incoming', () => {
    expect(summarizeEarnings(page(entry({ amount: 10 })), [], 'CR')).toMatchObject({ total: '0.00 CR', count: 0 });
  });
  it("does not relabel or add other units into the ledger's total", () => {
    const history = page(
      entry({ amount: 1, direction: 'incoming', unit: 'CR' }),
      entry({ amount: 100, direction: 'incoming', unit: 'USD' }),
    );
    expect(summarizeEarnings(history, [], 'CR')).toMatchObject({ total: '1.00 CR', count: 1 });
  });
  it('does not count an entry whose named standing the backend could not place', () => {
    const history = page(
      entry({ amount: 1, direction: 'incoming', status: 'completed' }),
      entry({ amount: 100, direction: 'incoming', status: null, kind: 'WeirdStep' }),
    );
    expect(summarizeEarnings(history, [], 'CR')).toMatchObject({ total: '1.00 CR', count: 1 });
  });
  it('calls an answered page of no entries loaded, not missing', () => {
    // A read that came back empty is still a read: the scope says what it covered.
    expect(summarizeEarnings(page(), [], 'CR').scope).toBe('Loaded wallet entries: 0.');
  });
});
