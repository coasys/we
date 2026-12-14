/**
 * Turns the hosting port's ledger texts (indented JSON, display only) into rows a person reads.
 * The Unyt payload shape is not a contract, so every reader guesses by field names and falls back
 * to `key: value` lines; it never throws and never shows raw braces.
 */
import type { HostingHistory, HostingWallet } from '@we/backend-shared';

const UNIT = 'HOT';
const AMOUNT_KEYS = ['amount', 'value', 'quantity', 'balance', 'available', 'spendable'];
const DIRECTION_KEYS = ['direction', 'type', 'kind'];
const DATE_KEYS = ['timestamp', 'time', 'date', 'created_at', 'createdAt'];
const UNIT_KEYS = ['unit', 'currency', 'symbol'];
const INCOMING = new Set(['incoming', 'in', 'credit', 'received', 'receive']);
const OUTGOING = new Set(['outgoing', 'out', 'debit', 'sent', 'send', 'spend']);

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pick(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  return undefined;
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** `12.5` → `12.50 HOT`. Non-numbers come back as given. */
export function formatHot(amount: string | number, unit = UNIT): string {
  const n = toNumber(amount);
  return n === null ? `${amount} ${unit}` : `${n.toFixed(2)} ${unit}`;
}

/** ISO string, or epoch in s / ms / µs (Holochain timestamps are µs). UTC, minute precision. */
export function formatLedgerDate(v: unknown): string | null {
  let d: Date | null = null;
  const n = toNumber(v);
  if (n !== null) {
    const ms = n > 1e14 ? n / 1000 : n > 1e11 ? n : n * 1000;
    d = new Date(ms);
  } else if (typeof v === 'string') d = new Date(v);
  if (!d || Number.isNaN(d.getTime())) return typeof v === 'string' && v ? v : null;
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

function scalar(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v))
    return v.every((x) => !isRecord(x) && !Array.isArray(x)) ? v.map(scalar).join(', ') : `${v.length} items`;
  return `${Object.keys(v).length} fields`;
}

/** Fallback for any payload: `key: value` lines, nested one level with indent. */
export function formatUnknown(v: unknown, indent = ''): string {
  if (typeof v === 'string') return indent + v;
  if (Array.isArray(v)) return v.length === 0 ? `${indent}(empty)` : v.map((x) => formatUnknown(x, indent)).join('\n');
  if (!isRecord(v)) return indent + scalar(v);
  const keys = Object.keys(v);
  if (keys.length === 0) return `${indent}(empty)`;
  return keys
    .map((k) => {
      const x = v[k];
      return isRecord(x) && indent === '' ? `${k}:\n${formatUnknown(x, '  ')}` : `${indent}${k}: ${scalar(x)}`;
    })
    .join('\n');
}

const COUNTERPARTY_KEYS = [
  'counterparty',
  'counterparty_agent',
  'counterpartyAgent',
  'from',
  'sender',
  'spender',
  'to',
  'recipient',
  'receiver',
];

/** What a history entry says, when it names an amount; null when it does not. */
export interface LedgerEntryFacts {
  /** Absolute amount. */
  amount: number;
  direction: 'incoming' | 'outgoing' | string | null;
  unit: string;
  date: string | null;
  /** The other agent's key when the entry names one under a known field. */
  counterparty: string | null;
}

export function historyEntryFacts(entry: unknown): LedgerEntryFacts | null {
  if (!isRecord(entry)) return null;
  const amount = toNumber(pick(entry, AMOUNT_KEYS));
  if (amount === null) return null;
  const rawDir = pick(entry, DIRECTION_KEYS);
  const dirText = typeof rawDir === 'string' ? rawDir.toLowerCase() : '';
  const direction = INCOMING.has(dirText)
    ? 'incoming'
    : OUTGOING.has(dirText)
      ? 'outgoing'
      : amount < 0
        ? 'outgoing'
        : dirText || null;
  const unit = pick(entry, UNIT_KEYS);
  const other = pick(entry, COUNTERPARTY_KEYS);
  return {
    amount: Math.abs(amount),
    direction,
    unit: typeof unit === 'string' ? unit : UNIT,
    date: formatLedgerDate(pick(entry, DATE_KEYS)),
    counterparty: typeof other === 'string' && other ? other : null,
  };
}

/** Parses one history entry as the port gives it (indented JSON text). */
export function parseLedgerEntry(text: string): unknown {
  return parse(text);
}

/** One history entry → `+1.00 HOT incoming · 2026-12-14 18:00`, or readable fallback lines. */
export function formatHistoryEntry(entry: unknown): string {
  const facts = historyEntryFacts(entry);
  if (!facts) return formatUnknown(entry);
  const { direction } = facts;
  const sign = direction === 'outgoing' ? '-' : direction === 'incoming' ? '+' : '';
  const parts = [`${sign}${formatHot(facts.amount, facts.unit)}${direction ? ` ${direction}` : ''}`];
  if (facts.date) parts.push(facts.date);
  return parts.join(' · ');
}

/** Wallet balance line for the settings card. */
export function formatHostingWallet(wallet: HostingWallet): string {
  const balance = wallet.balance;
  if (!balance) return 'No balance yet.';
  if (balance.amount !== null) {
    const parsed = parse(balance.readable);
    const unit = isRecord(parsed) ? pick(parsed, UNIT_KEYS) : undefined;
    return `Balance: ${formatHot(balance.amount, typeof unit === 'string' ? unit : UNIT)}`;
  }
  return formatUnknown(parse(balance.readable));
}

/** History page → one row per entry, newest as the ledger orders them. */
export function formatHostingHistory(history: HostingHistory): string {
  if (history.entries.length > 0) return history.entries.map((e) => formatHistoryEntry(parse(e))).join('\n');
  const page = parse(history.readable);
  if (page === null || (Array.isArray(page) && page.length === 0) || page === '') return 'No transactions yet.';
  return formatUnknown(page);
}
