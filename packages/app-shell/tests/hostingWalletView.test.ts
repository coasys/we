import type { HostingHistory, HostingLedgerEntry, HostingUser } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { mergeHostingBalance, toHostingBalance, toHostingHistory } from '../../backend-system/ad4m/src/hostingLedger';
import { hostingWalletView as deriveWalletView } from '../src/shared/stores/runtime/hostingWalletView';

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

/** The view with both reads answered, which is what these cases are about. */
const hostingWalletView = (
  wallet: Parameters<typeof deriveWalletView>[0],
  history: Parameters<typeof deriveWalletView>[1],
  users: Parameters<typeof deriveWalletView>[2],
  unit: string,
) => deriveWalletView(wallet, history, users, unit, { balance: 'ok', history: 'ok' });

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
      page([
        entry({
          amount: 9,
          direction: 'incoming',
          status: null,
          kind: 'WeirdStep',
          readable: '{"WeirdStep":{"reason":"source chain stalled"}}',
        }),
        entry({ amount: 1 }),
      ]),
      [],
      'HF',
    );
    expect(view.entries[0]).toMatchObject({ label: 'Unclassified', amount: '9.00 HF', unclassified: true });
    // The record as the adapter wrote it — the row where the raw values matter, since the
    // transfer itself could not be read.
    expect(view.entries[0].details).toEqual([
      'Ledger type: WeirdStep',
      '{"WeirdStep":{"reason":"source chain stalled"}}',
    ]);
    expect(view.incoming).toEqual({ total: '1.00 HF', count: 1 });
  });

  it('is empty without history', () => {
    const view = hostingWalletView(null, null, [], 'HF');
    expect(view.entries).toEqual([]);
    expect(view.incoming).toEqual({ total: '0.00 HF', count: 0 });
    expect(view.historyRead).toBe(false);
    expect(view.scope).toBe('No wallet history loaded yet.');
  });

  it('calls an answered page of no entries loaded, not missing', () => {
    const view = hostingWalletView(null, page([]), [], 'HF');
    expect(view.entries).toEqual([]);
    expect(view.historyRead).toBe(true);
    expect(view.scope).toBe('Loaded wallet entries: 0.');
  });

  it('labels the ledger’s promised balance and fees in the ledger’s unit, not the balance’s', () => {
    // The adapter keeps only HF amounts for `proposed`/`feesOwed`: the balance's own unit may be a
    // different index, and it must not label them.
    const view = hostingWalletView(
      {
        agentKey: 'uhCAkSelf',
        balance: { amount: '2', unit: 'unit-index-3', proposed: '5', feesOwed: '0.1', readable: '' },
      },
      null,
      [],
      'HF',
    );
    expect(view.balance).toBe('2.00 unit-index-3');
    expect(view.proposed).toBe('Proposed balance: 5.00 HF');
    expect(view.feesOwed).toBe('Fees owed: 0.10 HF');
  });

  it('scopes a no-id entry’s key to the page it came on, so a refresh opens a fresh disclosure', () => {
    const first = hostingWalletView(
      null,
      page([entry({ amount: 1, date: '2026-12-14T18:00:00Z' }), entry({ amount: 2 })]),
      [],
      'HF',
    );
    const samePage = hostingWalletView(
      null,
      page([entry({ amount: 1, date: '2026-12-14T18:00:00Z' }), entry({ amount: 2 })]),
      [],
      'HF',
    );
    const newPage = hostingWalletView(
      null,
      page([entry({ amount: 7, date: '2026-12-15T09:00:00Z' }), entry({ amount: 2 })]),
      [],
      'HF',
    );
    // The same loaded page keys its rows the same way; a different page does not hand an open
    // disclosure to whichever entry now sits in the slot.
    expect(samePage.entries.map((e) => e.key)).toEqual(first.entries.map((e) => e.key));
    expect(newPage.entries[0].key).not.toBe(first.entries[0].key);
    // An entry that names itself keeps its id key whatever page it is on.
    const withId = hostingWalletView(null, page([entry({ id: 'uhCkkX', amount: 2 })]), [], 'HF');
    expect(withId.entries[0].key).toBe('uhCkkX');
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

describe('mergeHostingBalance', () => {
  it('labels the amount with the unit its own reading named', () => {
    // `wallet`'s spendable answer kept an index the ledger's answer does not carry: the unit
    // follows the amount's own read, never the other read's scale.
    const merged = mergeHostingBalance(
      { amount: '7', unit: 'index-3', readable: 'w' },
      { amount: '100', unit: 'index-9', proposed: '2', readable: 'l' },
    );
    expect(merged).toMatchObject({ amount: '7', unit: 'index-3', proposed: '2' });
    // And the other way: the amount fell back to the ledger's read, so the unit does too.
    const fellBack = mergeHostingBalance(
      { amount: null, unit: 'index-3', readable: 'w' },
      { amount: '100', unit: 'index-9', readable: 'l' },
    );
    expect(fellBack).toMatchObject({ amount: '100', unit: 'index-9' });
  });
});
