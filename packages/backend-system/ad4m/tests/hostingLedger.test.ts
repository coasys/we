import { describe, expect, it } from 'vitest';

import {
  isAgentKey,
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
