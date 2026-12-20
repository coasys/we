import type { HostingHistory, HostingLedgerEntry, HostingUser } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { toHostingBalance, toHostingHistory } from '../../backend-system/ad4m/src/hostingLedger';
import { hostingWalletView } from '../src/shared/stores/runtime/hostingWalletView';

/** The device's own time zone, as the page shows it. */
const local = (iso: string) => {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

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
    expect(view.entries).toMatchObject([
      {
        direction: 'in',
        label: 'Received',
        amount: '+2.00 HF',
        counterparty: 'p@x.org',
        date: local('2026-12-14T18:00:00Z'),
      },
      { direction: 'out', label: 'Sent', amount: '-1.50 HF', counterparty: 'uhCAk…gKey', date: '' },
    ]);
  });

  it('keeps unreadable entries and foreign units out of the totals, listed as Unclassified', () => {
    const view = hostingWalletView(
      null,
      page([entry({ amount: null }), entry({ direction: null }), entry({ unit: 'BTC' }), entry({ unit: 'hf' })]),
      [],
      'HF',
    );
    expect(view.incoming.count).toBe(1);
    // The three the view could not place still get a row, marked and out of the totals.
    expect(view.entries).toHaveLength(4);
    for (const e of view.entries.slice(0, 3)) expect(e).toMatchObject({ label: 'Unclassified', unclassified: true });
    expect(view.entries[1].direction).toBe('unknown');
    expect(view.entries[2].amount).toBe('1.00 BTC');
    expect(view.entries[3]).toMatchObject({ direction: 'in', label: 'Received', amount: '+1.00 HF' });
    expect(view.balance).toBe('');
    expect(view.address).toBe('');
  });

  it('labels a tx_type the backend could not place as Unclassified and never totals it', () => {
    const view = hostingWalletView(
      null,
      page([entry({ amount: 9, direction: 'incoming', status: null, kind: 'WeirdStep' }), entry({ amount: 1 })]),
      [],
      'HF',
    );
    expect(view.entries[0]).toMatchObject({ label: 'Unclassified', amount: '9.00 HF', unclassified: true });
    expect(view.entries[0].details).toEqual(['Ledger type: WeirdStep', '(empty)']);
    expect(view.incoming).toEqual({ total: '1.00 HF', count: 1 });
  });

  it('is empty without history', () => {
    const view = hostingWalletView(null, null, [], 'HF');
    expect(view.entries).toEqual([]);
    expect(view.incoming).toEqual({ total: '0.00 HF', count: 0 });
    expect(view.scope).toBe('No wallet history loaded yet.');
  });

  it('reads a real Unyt ledger and history page: balance, labels, settled totals, details', () => {
    const own = `uhCAk${'o'.repeat(45)}self`;
    const peer = `uhCAk${'p'.repeat(45)}wxyz`;
    const ledger = { balance: { '0': 1020 }, carry_forward_units: {}, fees_owed: {}, proposed_balance: {} };
    const accept = {
      id: 'uhCkkAccept',
      tx_type: 'Accept',
      amount: { '0': 1000 },
      fee: {},
      counterparty: peer,
      timestamp: 1797590588358123,
      creator: own,
      history: [{ id: 'uhCkkProposal', tx_type: 'Proposal', amount: { '0': 1000 } }],
      details: { Accept: {} },
    };
    const sending = { ...accept, id: 'uhCkkSend', tx_type: 'Proposal', amount: { '0': '-4' }, history: [] };
    const view = hostingWalletView(
      { agentKey: own, balance: toHostingBalance(ledger) },
      toHostingHistory([accept, sending]),
      [],
      'HF',
    );
    expect(view.balance).toBe('1,020.00 HF');
    expect([view.proposed, view.feesOwed]).toEqual(['', '']);
    expect(view.entries).toMatchObject([
      {
        label: 'Received',
        amount: '+1,000.00 HF',
        counterparty: 'uhCAk…wxyz',
        date: local(new Date(1797590588358).toISOString()),
        details: [`From: ${peer}`, 'Ledger type: Accept', 'Id: uhCkkAccept'],
      },
      { label: 'Sending', amount: '-4.00 HF' },
    ]);
    // The offer still waiting moved nothing.
    expect(view.incoming).toEqual({ total: '1,000.00 HF', count: 1 });
    expect(view.outgoing).toEqual({ total: '0.00 HF', count: 0 });
    const busy = hostingWalletView(
      {
        agentKey: own,
        balance: toHostingBalance({ ...ledger, proposed_balance: { '0': 5 }, fees_owed: { '0': '0.1' } }),
      },
      null,
      [],
      'HF',
    );
    expect([busy.proposed, busy.feesOwed]).toEqual(['Proposed balance: 5.00 HF', 'Fees owed: 0.10 HF']);
  });
});
