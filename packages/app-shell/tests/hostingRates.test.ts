import { describe, expect, it } from 'vitest';

import {
  EXECUTOR_LINK_WRITE_FALLBACK,
  meteredRateRows,
  parseRatePrice,
  plainRate,
  ratesWith,
  ratesWithDefaults,
  SUGGESTED_RATES,
  unmeteredRates,
} from '../src/shared/stores/runtime/hostingRates';
import {
  describeTransfer,
  isAgentKey,
  isPositiveDecimal,
  reviewTransfer,
} from '../src/shared/stores/runtime/hostingTransfer';

const models = [
  { name: 'Qwen', kind: 'LLM' },
  { name: 'Whisper', kind: 'TRANSCRIPTION' },
  { name: 'Bge', kind: 'EMBEDDING' },
  { name: 'Kokoro', kind: 'TTS' },
  { name: 'Qwen', kind: 'LLM' },
];

describe('metered host rates', () => {
  it('offers link write first and each billable model once, with units', () => {
    const rows = meteredRateRows([], models);
    expect(rows.map((r) => [r.key, r.unit])).toEqual([
      ['link write', 'per link'],
      ['Qwen', 'per token'],
      ['Whisper', 'per word'],
      ['Bge', 'per token'],
    ]);
  });
  it('shows the executor fallback for an unsaved link write and 0 for unsaved models', () => {
    const [link, llm] = meteredRateRows([], models);
    expect(link.effective).toBe(EXECUTOR_LINK_WRITE_FALLBACK);
    expect(link.summary).toBe('0.25 HOT per link (not saved, executor default)');
    expect(llm.effective).toBe(0);
    expect(meteredRateRows([{ description: 'Qwen', price: 0.05 }], models)[1].summary).toBe('0.05 HOT per token');
  });
  it('suggests free link writes, small transcription and higher LLM rates', () => {
    expect(SUGGESTED_RATES.linkWrite).toBe(0);
    expect(SUGGESTED_RATES.transcription).toBeLessThan(SUGGESTED_RATES.llm);
    const rows = meteredRateRows([{ description: 'Qwen', price: 1 }], models);
    expect(ratesWithDefaults([{ description: 'Qwen', price: 1 }], rows)).toEqual([
      { description: 'Qwen', price: 1 },
      { description: 'link write', price: 0 },
      { description: 'Whisper', price: 0.01 },
      { description: 'Bge', price: 0.001 },
    ]);
  });
  it('refuses keys billing never reads and keeps unmetered saved rates', () => {
    const saved = [{ description: 'legacy', price: 2 }];
    const rows = meteredRateRows(saved, models);
    expect(unmeteredRates(saved, rows)).toEqual(saved);
    expect(() => ratesWith(saved, rows, 'legacy', 1)).toThrow('not an operation');
    expect(ratesWith(saved, rows, 'Whisper', 0.02)).toEqual([...saved, { description: 'Whisper', price: 0.02 }]);
  });
  it('parses only non-negative decimals', () => {
    expect(parseRatePrice('0')).toBe(0);
    expect(parseRatePrice(' 0.05 ')).toBe(0.05);
    expect(parseRatePrice('1e-7')).toBe(1e-7);
    expect(parseRatePrice(`${0.0000001}`)).toBe(0.0000001);
    expect(meteredRateRows([{ description: 'link write', price: 1e-7 }], [])[0].summary).toBe('0.0000001 HOT per link');
    expect(meteredRateRows([{ description: 'link write', price: 1.5e-7 }], [])[0].summary).toBe(
      '0.00000015 HOT per link',
    );
    for (const bad of ['', '-1', 'abc', '1e', 'e3', '-1e-3', 'NaN', 'Infinity', '1e400'])
      expect(typeof parseRatePrice(bad)).toBe('string');
  });
});

describe('transfer gating', () => {
  const key = `uhCAk${'x'.repeat(48)}`;
  it('accepts only what the executor accepts as an amount', () => {
    for (const ok of ['1', '0.5', '12.000', '0010']) expect(isPositiveDecimal(ok)).toBe(true);
    for (const bad of ['0', '0.000', '-1', '--5', 'abc', '1e400', '1.', '.5', ' 1', '1,5', 'NaN', '', '1'.repeat(41)])
      expect(isPositiveDecimal(bad)).toBe(false);
  });
  it('accepts agent keys only', () => {
    expect(isAgentKey(key)).toBe(true);
    expect(isAgentKey('uhCkk' + 'x'.repeat(48))).toBe(false);
    expect(isAgentKey('r')).toBe(false);
  });
  it('resolves emails and explains refusals', () => {
    const users = [
      { email: 'a@b.c', id: 'd', lastSeen: null, credits: '0', freeAccess: false, walletAddress: key },
      { email: 'n@b.c', id: 'e', lastSeen: null, credits: '0', freeAccess: false, walletAddress: null },
    ];
    const review = reviewTransfer('A@B.C', ' 3 ', users);
    expect(review).toEqual({ recipient: key, recipientEmail: 'a@b.c', amount: '3' });
    expect(describeTransfer(review as never)).toBe(`Send 3 HOT to a@b.c (${key}). This cannot be undone.`);
    expect(reviewTransfer('n@b.c', '1', users)).toMatch('no HOT wallet address');
    expect(reviewTransfer('x@y.z', '1', users)).toMatch('No hosted user');
    expect(reviewTransfer(key, '0', users)).toMatch('positive HOT amount');
    expect(reviewTransfer('', '1', users)).toMatch('Enter a recipient');
  });
});

it('formats every positive finite rate without rounding it to zero', () => {
  expect(plainRate(Number.MIN_VALUE)).toBe(`0.${'0'.repeat(323)}5`);
  expect(plainRate(1e21)).toBe('1000000000000000000000');
});
