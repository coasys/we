import { describe, expect, it } from 'vitest';

import {
  isAgentKey,
  LINK_WRITE_UNSET_PRICE,
  mergeHostingBalance,
  meteredOperations,
  SUGGESTED_RATES,
  toHostingBalance,
  toHostingHistory,
  toLedgerEntry,
} from '../src/hostingLedger';

const models = [
  { name: 'Qwen', kind: 'LLM' },
  { name: 'Whisper', kind: 'TRANSCRIPTION' },
  { name: 'Bge', kind: 'EMBEDDING' },
  { name: 'Kokoro', kind: 'TTS' },
  { name: 'Qwen', kind: 'LLM' },
];

describe('what the executor bills', () => {
  it('bills link writes first and each billable model once, per link, token or word', () => {
    expect(meteredOperations(models).map((o) => [o.key, o.per])).toEqual([
      ['link write', 'per link'],
      ['Qwen', 'per token'],
      ['Whisper', 'per word'],
      ['Bge', 'per token'],
    ]);
  });
  it('charges its 0.25 fallback for an unsaved link write, and nothing for an unsaved model', () => {
    const [link, llm] = meteredOperations(models);
    expect(link.unsetPrice).toBe(LINK_WRITE_UNSET_PRICE);
    expect(LINK_WRITE_UNSET_PRICE).toBe(0.25);
    expect(llm.unsetPrice).toBe(0);
  });
  it('suggests free link writes, small transcription and higher language-model rates', () => {
    expect(SUGGESTED_RATES.linkWrite).toBe(0);
    expect(SUGGESTED_RATES.transcription).toBeLessThan(SUGGESTED_RATES.llm);
    expect(meteredOperations(models).map((o) => o.suggested)).toEqual([0, 0.05, 0.01, 0.001]);
  });
});

it('takes Holochain agent keys as addresses, and nothing else', () => {
  expect(isAgentKey(`uhCAk${'x'.repeat(48)}`)).toBe(true);
  expect(isAgentKey('uhCkk' + 'x'.repeat(48))).toBe(false);
  expect(isAgentKey('r')).toBe(false);
});

describe('reading Unyt wallet payloads', () => {
  it('reads an entry by its field names: direction from words or sign, time in s, ms or µs', () => {
    expect(toLedgerEntry({ amount: '1', direction: 'incoming', timestamp: '2026-12-14T18:05:00Z' })).toMatchObject({
      amount: 1,
      direction: 'incoming',
      date: '2026-12-14T18:05:00.000Z',
    });
    expect(toLedgerEntry({ amount: -2.5, timestamp: Date.UTC(2026, 11, 14, 9) * 1000 })).toMatchObject({
      amount: 2.5,
      direction: 'outgoing',
      date: '2026-12-14T09:00:00.000Z',
    });
    expect(toLedgerEntry({ amount: 3, type: 'debit', from: 'uhCAkabc', currency: 'HOT' })).toMatchObject({
      direction: 'outgoing',
      counterparty: 'uhCAkabc',
      unit: 'HOT',
    });
  });
  it('names no direction when the entry says none, and keeps an entry with no amount as text', () => {
    expect(toLedgerEntry({ amount: 10 }).direction).toBeNull();
    const odd = toLedgerEntry({ id: 1, memo: 'x' });
    expect(odd).toMatchObject({ amount: null, direction: null });
    expect(JSON.parse(odd.readable)).toEqual({ id: 1, memo: 'x' });
    expect(toLedgerEntry('not json').readable).toContain('not json');
  });
  it('reads a page as a list or as its items, and a balance with the unit it names', () => {
    expect(toHostingHistory([{ amount: 1 }, { amount: 2 }]).entries).toHaveLength(2);
    expect(toHostingHistory({ items: [{ amount: 1 }] }).entries).toHaveLength(1);
    expect(toHostingHistory({ cursor: 'abc' }).entries).toEqual([]);
    expect(toHostingBalance({ balance: '12.5', unit: 'HOT' })).toMatchObject({ amount: '12.5', unit: 'HOT' });
    expect(toHostingBalance({ balance: 3 })).toMatchObject({ amount: '3', unit: null });
    expect(toHostingBalance(null)).toBeNull();
  });
});

describe('reading the shapes a real Unyt cell answers', () => {
  const own = `uhCAk${'o'.repeat(45)}self`;
  const peer = `uhCAk${'p'.repeat(45)}peer`;
  // `get_ledger`, as a node answered it.
  const ledger = { balance: { '0': 1020 }, carry_forward_units: {}, fees_owed: {}, proposed_balance: {} };
  // One `get_history` entry, as a node answered it.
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

  it('reads the balance from the unit map, and names no proposed balance or fees when their maps are empty', () => {
    const balance = toHostingBalance(ledger)!;
    expect(balance.amount).toBe('1020');
    expect(balance.proposed ?? null).toBeNull();
    expect(balance.feesOwed ?? null).toBeNull();
  });
  it('reads string values, the first unit when "0" is absent, and non-empty proposed and fee maps', () => {
    expect(toHostingBalance({ ...ledger, balance: { '0': '1020.5' } })!.amount).toBe('1020.5');
    expect(toHostingBalance({ balance: { '3': 7 } })!.amount).toBe('7');
    const busy = toHostingBalance({ ...ledger, proposed_balance: { '0': '5' }, fees_owed: { '0': 0.1 } })!;
    expect(busy).toMatchObject({ proposed: '5', feesOwed: '0.1' });
  });
  it('reads runtime.unytWalletBalance() as JSON text of the map or as a plain amount, as the Launcher does', () => {
    expect(toHostingBalance('{"0":"1020"}')!.amount).toBe('1020');
    expect(toHostingBalance('42.5')!.amount).toBe('42.5');
    expect(toHostingBalance('')).toBeNull();
  });
  it('writes an exponent amount as the plain decimal a transfer takes', () => {
    // `send` takes a plain decimal: a tiny or huge balance must not come back as `1.5e-7`.
    expect(toHostingBalance({ balance: { '0': 1.5e-7 } })!.amount).toBe('0.00000015');
    expect(toHostingBalance({ balance: { '0': '1e21' } })!.amount).toBe(`1${'0'.repeat(21)}`);
  });
  it('keeps every digit a decimal token carries, where a double would round it', () => {
    // `send` submits the text it is handed: a balance Number() cannot hold must not arrive rounded.
    const precise = '0.99999999999999999';
    expect(toHostingBalance({ balance: precise })!.amount).toBe(precise);
    expect(toHostingBalance({ balance: { '0': precise } })!.amount).toBe(precise);
    expect(toHostingBalance(`{"0":"${precise}"}`)!.amount).toBe(precise);
    // A bare decimal answer is the amount itself, not JSON to be parsed through a double.
    expect(toHostingBalance(precise)!.amount).toBe(precise);
    // And an exponent in the token still comes out as plain decimal.
    expect(toHostingBalance({ balance: '2.5e-3' })!.amount).toBe('0.0025');
  });
  it('folds two reads of one wallet: the spendable amount kept, the ledger’s metadata beside it', () => {
    const ledger = toHostingBalance({
      balance: { '0': '1020' },
      unit: 'HF',
      proposed_balance: { '0': '5' },
      fees_owed: { '0': '0.1' },
    })!;
    const wallet = toHostingBalance('{"0":"7"}')!;
    expect(mergeHostingBalance(wallet, ledger)).toMatchObject({
      amount: '7',
      // The unit belongs to the reading the amount came from: '7' is the wallet's number, so
      // the ledger's 'HF' must not label it.
      unit: null,
      proposed: '5',
      feesOwed: '0.1',
    });
    // And when the wallet read held no amount, the ledger's amount keeps the ledger's unit.
    const bare = toHostingBalance({ proposed_balance: { '0': '1' } })!;
    expect(mergeHostingBalance(bare, ledger)).toMatchObject({ amount: '1020', unit: 'HF' });
    // Nothing to fold: a missing read hands back the other as it is.
    expect(mergeHostingBalance(null, ledger)).toBe(ledger);
    expect(mergeHostingBalance(wallet, null)).toBe(wallet);
  });
  it('reads a history entry: unit-map amount, µs timestamp, signed direction, status from tx_type', () => {
    expect(toLedgerEntry(accept)).toMatchObject({
      amount: 1000,
      direction: 'incoming',
      status: 'completed',
      kind: 'Accept',
      id: 'uhCkkAccept',
      counterparty: peer,
      date: new Date(1797590588358).toISOString(),
    });
    expect(toLedgerEntry({ ...accept, amount: { '0': '-0.5' }, fee: { '0': '0.01' } })).toMatchObject({
      amount: 0.5,
      direction: 'outgoing',
      fee: 0.01,
    });
    expect(toLedgerEntry({ ...accept, tx_type: 'Proposal' }).status).toBe('pending');
    expect(toLedgerEntry({ ...accept, tx_type: 'Reject' }).status).toBe('rejected');
  });
  it('folds the steps of one flow into the step that says where it stands, newest first', () => {
    const proposal = { ...accept, id: 'uhCkkProposal', tx_type: 'Proposal', history: [], timestamp: 1797590000000000 };
    const older = { ...accept, id: 'uhCkkOld', history: [], timestamp: 1797500000000000, amount: { '0': -3 } };
    const page = toHostingHistory([proposal, older, accept]);
    expect(page.entries.map((e) => [e.id, e.status])).toEqual([
      ['uhCkkAccept', 'completed'],
      ['uhCkkOld', 'completed'],
    ]);
    // The RPC may answer the page as JSON text.
    expect(toHostingHistory(JSON.stringify([accept])).entries).toHaveLength(1);
  });
  it('lets each rejected spelling outrank a pending proposal of the same flow', () => {
    for (const tx_type of ['Reject', 'Rejection', 'Declined', 'Cancelled']) {
      const proposal = { ...accept, id: 'uhCkkP', tx_type: 'Proposal', history: [], timestamp: 1797590000000000 };
      const refusedStep = { ...accept, id: 'uhCkkR', tx_type, history: [{ id: 'uhCkkP', tx_type: 'Proposal' }] };
      const page = toHostingHistory([proposal, refusedStep]);
      expect(page.entries).toHaveLength(1);
      expect(page.entries[0]).toMatchObject({ id: 'uhCkkR', status: 'rejected' });
    }
  });
  it('keeps a validated decimal string’s precision instead of rounding through a float', () => {
    expect(toHostingBalance({ balance: { '0': '1.0000000000000001' } })!.amount).toBe('1.0000000000000001');
    // The RPC may answer the balance as bare JSON text of the amount: it must survive identically.
    expect(toHostingBalance('1.0000000000000001')!.amount).toBe('1.0000000000000001');
    expect(toHostingBalance('2.5000000000000004')!.amount).toBe('2.5000000000000004');
    expect(toHostingBalance({ balance: { '0': '0.30000000000000004' } })!.amount).toBe('0.30000000000000004');
  });
  it('names a non-HF unit-map index as its own unit, never HoloFuel’s', () => {
    expect(toHostingBalance({ balance: { '3': 7 } })).toMatchObject({ amount: '7', unit: 'unit 3' });
    const entry = toLedgerEntry({ ...accept, amount: { '3': '4' } });
    expect(entry.unit).toBe('unit 3');
    expect(toLedgerEntry({ ...accept, amount: { '0': '4' } }).unit).toBeNull();
    expect(toLedgerEntry({ ...accept, amount: { '3': '4' }, fee: { '3': '0.01' } }).fee).toBeUndefined();
  });
  it('shows an ancillary amount only while it sits under HF’s own index, never as another unit’s', () => {
    // Proposed balance, fees owed and a fee are shown as HF: an answer under another index is no
    // HF reading, so nothing is shown rather than a mislabelled amount.
    const offUnit = toHostingBalance({ ...ledger, proposed_balance: { '3': '5' }, fees_owed: { '3': 0.1 } })!;
    expect(offUnit.proposed ?? null).toBeNull();
    expect(offUnit.feesOwed ?? null).toBeNull();
    const onUnit = toHostingBalance({ ...ledger, proposed_balance: { '0': '5' }, fees_owed: { '0': 0.1 } })!;
    expect(onUnit).toMatchObject({ proposed: '5', feesOwed: '0.1' });
    expect(toLedgerEntry({ ...accept, fee: { '0': '0.01' } }).fee).toBe(0.01);
    expect(toLedgerEntry({ ...accept, fee: { '3': '0.01' } }).fee).toBeUndefined();
  });
  it('marks a tx_type it does not know as a named-but-unplaced standing, not settled', () => {
    const odd = toLedgerEntry({ ...accept, tx_type: 'WeirdNewStep' });
    expect(odd.status).toBeNull();
    expect(odd.kind).toBe('WeirdNewStep');
    // The names it does know still read as before.
    expect(toLedgerEntry({ ...accept, tx_type: 'Proposal' }).status).toBe('pending');
    expect(toLedgerEntry({ ...accept, tx_type: 'Reject' }).status).toBe('rejected');
  });
});
