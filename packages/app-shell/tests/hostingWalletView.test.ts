import type { HostingHistory, HostingLedgerEntry, HostingUser } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { hostingWalletView } from '../src/shared/stores/runtime/hostingWalletView';

const entry = (e: Partial<HostingLedgerEntry>): HostingLedgerEntry => ({
  amount: 1,
  direction: 'incoming',
  unit: null,
  date: null,
  counterparty: null,
  readable: '{}',
  ...e,
});
const page = (entries: HostingLedgerEntry[]): HostingHistory => ({ entries, readable: '[]' });
const payer: HostingUser = {
  email: 'p@x.org',
  id: 'did:p',
  lastSeen: null,
  credits: '0',
  freeAccess: false,
  walletAddress: 'uhCAkPayer',
};

describe('hostingWalletView', () => {
  it('splits incoming and outgoing and names hosted payers', () => {
    const view = hostingWalletView(
      { agentKey: 'uhCAkSelf', balance: { amount: '12.5', unit: null, readable: '' } },
      page([
        entry({ amount: 2, counterparty: 'uhCAkPayer', date: '2026-12-14T18:00:00Z' }),
        entry({ amount: 1.5, direction: 'outgoing', counterparty: 'uhCAkSomeoneElseLongKey' }),
      ]),
      [payer],
      'HF',
    );
    expect(view.balance).toBe('12.50 HF');
    expect(view.address).toBe('uhCAkSelf');
    expect(view.incoming).toEqual({ total: '2.00 HF', count: 1 });
    expect(view.outgoing).toEqual({ total: '1.50 HF', count: 1 });
    expect(view.entries).toEqual([
      { direction: 'in', amount: '+2.00 HF', counterparty: 'p@x.org', date: '2026-12-14 18:00' },
      { direction: 'out', amount: '-1.50 HF', counterparty: 'uhCAkSomeo…gKey', date: '' },
    ]);
  });

  it('skips unreadable entries and foreign units', () => {
    const view = hostingWalletView(
      null,
      page([entry({ amount: null }), entry({ direction: null }), entry({ unit: 'BTC' }), entry({ unit: 'hf' })]),
      [],
      'HF',
    );
    expect(view.entries).toHaveLength(1);
    expect(view.incoming.count).toBe(1);
    expect(view.balance).toBe('');
    expect(view.address).toBe('');
  });

  it('is empty without history', () => {
    const view = hostingWalletView(null, null, [], 'HF');
    expect(view.entries).toEqual([]);
    expect(view.incoming).toEqual({ total: '0.00 HF', count: 0 });
    expect(view.scope).toBe('No wallet history loaded yet.');
  });
});
