import { describe, expect, it } from 'vitest';

import {
  isAgentKey,
  ledgerAmount,
  LINK_WRITE_UNSET_PRICE,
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

describe('balance shapes the Unyt ledger answers with', () => {
  it('reads the ADAM Launcher shapes: a JSON unit map as a string, and a plain string', () => {
    // runtime.unytWalletBalance hands over get_ledger as JSON text; the Launcher reads "0", else the first unit.
    expect(toHostingBalance('{"0":"12.5"}')).toMatchObject({ amount: '12.5' });
    expect(toHostingBalance('{"0":"12.5","3":"1"}')?.amount).toBe('12.5');
    expect(toHostingBalance('{"7":"4.25"}')?.amount).toBe('4.25');
    expect(toHostingBalance('12.5')?.amount).toBe('12.5');
    expect(toHostingBalance('12.5 HF')?.amount).toBe('12.5');
    expect(JSON.parse(toHostingBalance('{"0":"12.5"}')!.readable)).toEqual({ '0': '12.5' });
  });
  it('reads unit maps and nested balances as objects too', () => {
    expect(ledgerAmount({ '0': '12.5' })).toBe('12.5');
    expect(ledgerAmount({ balance: { '0': '9', '3': '1' } })).toBe('9');
    expect(ledgerAmount({ ledger: { balance: '2.5' } })).toBe('2.5');
    expect(ledgerAmount({ balances: [{ amount: '1' }] })).toBe(null);
    expect(ledgerAmount({ spendable: '2', balance: '9' })).toBe('2');
    expect(ledgerAmount(3.5)).toBe('3.5');
  });
  it('reads an exponent amount exactly, as the plain decimal a transfer takes', () => {
    // `send` takes a positive plain decimal, so an exponent token becomes one digit by digit —
    // never through Number, which would round a long mantissa or hand the exponent form back.
    expect(ledgerAmount('1.5e-7')).toBe('0.00000015');
    expect(ledgerAmount('12.5e3')).toBe('12500');
    expect(ledgerAmount('-2E+2 HF')).toBe('-200');
    expect(ledgerAmount(1e21)).toBe(`1${'0'.repeat(21)}`);
    expect(toHostingBalance('{"balance":"1e3"}')).toMatchObject({ amount: '1000' });
    // A dangling 'e' is no exponent: the token is refused rather than guessed.
    expect(ledgerAmount('12.5e')).toBeNull();
  });
  it('names no amount it would have to guess', () => {
    // Several units and no HoloFuel index: picking one could pay out the wrong currency.
    expect(ledgerAmount({ '3': '1', '4': '2' })).toBeNull();
    expect(toHostingBalance('{"3":"1","4":"2"}')).toMatchObject({ amount: null });
    expect(ledgerAmount('not a number')).toBeNull();
    expect(ledgerAmount('{broken')).toBeNull();
    expect(toHostingBalance('')).toBeNull();
  });
});
