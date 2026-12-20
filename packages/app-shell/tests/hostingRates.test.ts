import type { HostingMeteredOperation } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  meteredRateRows,
  parseRatePrice,
  plainRate,
  ratesWith,
  ratesWithDefaults,
  unmeteredRates,
} from '../src/shared/stores/runtime/hostingRates';
import {
  describeTransfer,
  isPositiveDecimal,
  reviewTransfer,
  type TransferLedger,
} from '../src/shared/stores/runtime/hostingTransfer';

// What a backend says it bills: the shell knows none of this itself.
const operations: HostingMeteredOperation[] = [
  { key: 'writes', label: 'Writes', per: 'per write', unsetPrice: 0.25, suggested: 0 },
  { key: 'Model', label: 'Model (LLM)', per: 'per token', unsetPrice: 0, suggested: 0.05 },
  { key: 'Voice', label: 'Voice (transcription)', per: 'per word', unsetPrice: 0, suggested: 0.01 },
];

describe('metered host rates', () => {
  it('offers the operations the backend bills, in its order, with what one price buys', () => {
    const rows = meteredRateRows([], operations, 'CR');
    expect(rows.map((r) => [r.key, r.label, r.unit])).toEqual([
      ['writes', 'Writes', 'per write'],
      ['Model', 'Model (LLM)', 'per token'],
      ['Voice', 'Voice (transcription)', 'per word'],
    ]);
    expect(meteredRateRows([], [], 'CR')).toEqual([]);
  });
  it("shows the node's price for an unsaved rate, in the ledger's unit", () => {
    const [writes, model] = meteredRateRows([], operations, 'CR');
    expect(writes.effective).toBe(0.25);
    expect(writes.summary).toBe("0.25 CR per write (not saved, the node's default)");
    expect(model.effective).toBe(0);
    expect(meteredRateRows([{ description: 'Model', price: 0.05 }], operations, 'CR')[1].summary).toBe(
      '0.05 CR per token',
    );
    expect(meteredRateRows([{ description: 'Model', price: 0.05 }], operations, '')[1].summary).toBe('0.05 per token');
  });
  it("fills the backend's suggested price for every unsaved rate", () => {
    const rows = meteredRateRows([{ description: 'Model', price: 1 }], operations, 'CR');
    expect(ratesWithDefaults([{ description: 'Model', price: 1 }], rows)).toEqual([
      { description: 'Model', price: 1 },
      { description: 'writes', price: 0 },
      { description: 'Voice', price: 0.01 },
    ]);
  });
  it('refuses keys the backend does not bill and keeps unmetered saved rates', () => {
    const saved = [{ description: 'legacy', price: 2 }];
    const rows = meteredRateRows(saved, operations, 'CR');
    expect(unmeteredRates(saved, rows)).toEqual(saved);
    expect(() => ratesWith(saved, rows, 'legacy', 1)).toThrow('not an operation');
    expect(ratesWith(saved, rows, 'Voice', 0.02)).toEqual([...saved, { description: 'Voice', price: 0.02 }]);
  });
  it('parses only non-negative decimals', () => {
    expect(parseRatePrice('0')).toBe(0);
    expect(parseRatePrice(' 0.05 ')).toBe(0.05);
    expect(parseRatePrice('1e-7')).toBe(1e-7);
    expect(parseRatePrice(`${0.0000001}`)).toBe(0.0000001);
    const writes = (price: number) => meteredRateRows([{ description: 'writes', price }], operations, 'CR')[0].summary;
    expect(writes(1e-7)).toBe('0.0000001 CR per write');
    expect(writes(1.5e-7)).toBe('0.00000015 CR per write');
    for (const bad of ['', '-1', 'abc', '1e', 'e3', '-1e-3', 'NaN', 'Infinity', '1e400'])
      expect(typeof parseRatePrice(bad)).toBe('string');
  });
});

describe('transfer gating', () => {
  const key = `addr-${'x'.repeat(8)}`;
  const ledger: TransferLedger = {
    unit: 'CR',
    addressHint: 'an address (addr-…)',
    isAddress: (t) => t.startsWith('addr-'),
  };
  it('accepts only a positive plain decimal as an amount', () => {
    for (const ok of ['1', '0.5', '12.000', '0010']) expect(isPositiveDecimal(ok)).toBe(true);
    for (const bad of ['0', '0.000', '-1', '--5', 'abc', '1e400', '1.', '.5', ' 1', '1,5', 'NaN', '', '1'.repeat(41)])
      expect(isPositiveDecimal(bad)).toBe(false);
  });
  it("resolves emails, asks the ledger what an address is, and explains refusals in the ledger's words", () => {
    const users = [
      { email: 'a@b.c', id: 'd', lastSeen: null, credits: '0', freeAccess: false, walletAddress: key },
      { email: 'n@b.c', id: 'e', lastSeen: null, credits: '0', freeAccess: false, walletAddress: null },
    ];
    const review = reviewTransfer('A@B.C', ' 3 ', users, ledger);
    expect(review).toEqual({ recipient: key, recipientEmail: 'a@b.c', amount: '3' });
    expect(describeTransfer(review as never, 'CR')).toBe(`Send 3 CR to a@b.c (${key}). This cannot be undone.`);
    expect(reviewTransfer('n@b.c', '1', users, ledger)).toMatch('no wallet address');
    expect(reviewTransfer('x@y.z', '1', users, ledger)).toMatch('No hosted user');
    expect(reviewTransfer(key, '0', users, ledger)).toMatch('above zero');
    expect(reviewTransfer('', '1', users, ledger)).toBe(
      'Enter a recipient: an address (addr-…) or a hosted user’s email.',
    );
    expect(reviewTransfer('elsewhere', '1', users, ledger)).toBe('The recipient is not an address (addr-…).');
  });
});

it('formats every positive finite rate without rounding it to zero', () => {
  expect(plainRate(Number.MIN_VALUE)).toBe(`0.${'0'.repeat(323)}5`);
  expect(plainRate(1e21)).toBe('1000000000000000000000');
});
