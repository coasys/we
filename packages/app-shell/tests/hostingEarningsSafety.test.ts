import { describe, expect, it } from 'vitest';

import { summarizeEarnings } from '../src/shared/stores/runtime/hostingEarnings';

const page = (...entries: unknown[]) => ({ entries: entries.map((entry) => JSON.stringify(entry)), readable: '' });

describe('hosting incoming totals never guess ledger semantics', () => {
  it('does not count positive amounts with no direction as incoming', () => {
    expect(summarizeEarnings(page({ amount: 10 }), [])).toMatchObject({ total: '0.00 HOT', count: 0 });
  });
  it('does not relabel or add other currencies into a HOT total', () => {
    const history = page(
      { amount: 1, direction: 'incoming', currency: 'HOT' },
      { amount: 100, direction: 'incoming', currency: 'USD' },
    );
    expect(summarizeEarnings(history, [])).toMatchObject({ total: '1.00 HOT', count: 1 });
  });
});
