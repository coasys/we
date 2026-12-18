/**
 * What AD4M's hosting ledger and billing mean, for the hosting port: the Unyt cell's currency and
 * unit, how its wallet payloads read, what a Holochain address looks like, and which operations
 * the executor bills (`rust-executor/src/billing.rs`).
 *
 * The Unyt payload shape is not a contract, so every reader here guesses by field names and keeps
 * the whole payload as indented text beside what it read. Nothing here throws on an odd payload.
 */
import type {
  HostingBalance,
  HostingHistory,
  HostingLedgerEntry,
  HostingMeteredOperation,
  HostingModel,
} from '@we/backend-shared';

import { toReadableJson } from './readableJson';

/** The Unyt cell's currency, and the unit its amounts are in. */
export const LEDGER_CURRENCY = 'HoloFuel';
// The executor pays in the HF unit and forwards the amount unchanged, so amounts need no conversion.
export const LEDGER_UNIT = 'HF';
export const LEDGER_ADDRESS_HINT = 'an agent key (uhCAk…)';

/** A Holochain agent public key in its `uhCAk…` text form (53 characters). */
export function isAgentKey(text: string): boolean {
  return /^uhCAk[A-Za-z0-9_-]{48}$/.test(text);
}

/** The rate key the executor bills every link a hosted agent writes under. */
export const LINK_WRITE_KEY = 'link write';
/** What the executor charges for `link write` when no rate is saved. */
export const LINK_WRITE_UNSET_PRICE = 0.25;

/** Starting prices, in HF per unit: data writes free, transcription small, language models higher. */
export const SUGGESTED_RATES = {
  linkWrite: 0,
  transcription: 0.01,
  embedding: 0.001,
  llm: 0.05,
} as const;

function kindOf(kind: string): 'llm' | 'embedding' | 'transcription' | null {
  const k = kind.toUpperCase();
  if (k === 'LLM') return 'llm';
  if (k === 'EMBEDDING') return 'embedding';
  if (k === 'TRANSCRIPTION') return 'transcription';
  return null;
}

/**
 * What the executor bills: `link write` per link (0.25 when unsaved), and each AI model by its
 * name, language and embedding models per token and transcription per word (free when unsaved).
 * No other key is read by billing.
 */
export function meteredOperations(models: HostingModel[]): HostingMeteredOperation[] {
  const operations: HostingMeteredOperation[] = [
    {
      key: LINK_WRITE_KEY,
      label: 'Link writes',
      per: 'per link',
      unsetPrice: LINK_WRITE_UNSET_PRICE,
      suggested: SUGGESTED_RATES.linkWrite,
    },
  ];
  const seen = new Set([LINK_WRITE_KEY]);
  for (const model of models) {
    const kind = kindOf(model.kind);
    if (!kind || !model.name || seen.has(model.name)) continue;
    seen.add(model.name);
    operations.push({
      key: model.name,
      label: `${model.name} (${kind === 'llm' ? 'LLM' : kind === 'embedding' ? 'embedding' : 'transcription'})`,
      per: kind === 'transcription' ? 'per word' : 'per token',
      unsetPrice: 0,
      suggested: SUGGESTED_RATES[kind],
    });
  }
  return operations;
}

const AMOUNT_KEYS = ['amount', 'value', 'quantity', 'balance', 'available', 'spendable'];
const DIRECTION_KEYS = ['direction', 'type', 'kind'];
const DATE_KEYS = ['timestamp', 'time', 'date', 'created_at', 'createdAt'];
const UNIT_KEYS = ['unit', 'currency', 'symbol'];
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
const INCOMING = new Set(['incoming', 'in', 'credit', 'received', 'receive']);
const OUTGOING = new Set(['outgoing', 'out', 'debit', 'sent', 'send', 'spend']);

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

/** ISO 8601 from an ISO string or an epoch in s, ms or µs (Holochain timestamps are µs). */
export function ledgerDate(v: unknown): string | null {
  let d: Date | null = null;
  const n = toNumber(v);
  if (n !== null) {
    const ms = n > 1e14 ? n / 1000 : n > 1e11 ? n : n * 1000;
    d = new Date(ms);
  } else if (typeof v === 'string') d = new Date(v);
  if (!d || Number.isNaN(d.getTime())) return typeof v === 'string' && v ? v : null;
  return d.toISOString();
}

/** One history entry, read as far as its field names allow. */
export function toLedgerEntry(entry: unknown): HostingLedgerEntry {
  const readable = toReadableJson(entry ?? null);
  if (!isRecord(entry)) return { amount: null, direction: null, unit: null, date: null, counterparty: null, readable };
  const raw = toNumber(pick(entry, AMOUNT_KEYS));
  const rawDirection = pick(entry, DIRECTION_KEYS);
  const dirText = typeof rawDirection === 'string' ? rawDirection.toLowerCase() : '';
  const direction = INCOMING.has(dirText)
    ? 'incoming'
    : OUTGOING.has(dirText) || (raw !== null && raw < 0)
      ? 'outgoing'
      : null;
  const unit = pick(entry, UNIT_KEYS);
  const other = pick(entry, COUNTERPARTY_KEYS);
  return {
    amount: raw === null ? null : Math.abs(raw),
    direction,
    unit: typeof unit === 'string' && unit ? unit : null,
    date: ledgerDate(pick(entry, DATE_KEYS)),
    counterparty: typeof other === 'string' && other ? other : null,
    readable,
  };
}

/** Keys a balance sits under, most specific first; the executor's payout reads the same order. */
const BALANCE_KEYS = [
  'spendable',
  'available',
  'spendable_balance',
  'available_balance',
  'balance',
  'balances',
  'amount',
];

/**
 * `"1.5e-7"` → `"0.00000015"`, `"-2E+2"` → `"-200"`: the same amount written as a plain decimal,
 * the digits and the point moved exactly. `send` takes no exponent, and `String(Number(x))` would
 * only hand the exponent form back — or round a long mantissa.
 */
function plainDecimal(token: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(token);
  if (!m) return token;
  const digits = m[2] + (m[3] ?? '');
  const point = m[2].length + Number(m[4]);
  const text =
    point <= 0
      ? `0.${'0'.repeat(-point)}${digits}`
      : point >= digits.length
        ? `${digits}${'0'.repeat(point - digits.length)}`
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return m[1] + text.replace(/^0+(?=\d)/, '');
}

/** `12.5`, `"12.5"`, `"1.5e-7"` or `"12.5 HF"` as a plain decimal string; null for anything else. */
function amountText(v: unknown): string | null {
  if (typeof v === 'number') return Number.isFinite(v) ? plainDecimal(String(v)) : null;
  if (typeof v !== 'string') return null;
  // The lookahead keeps a token cut off mid-number ("12.5e", "5.") from answering as its prefix.
  const m = /^\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\d.eE+-])/.exec(v);
  return m ? plainDecimal(m[1]) : null;
}

/**
 * The amount in a balance answer, whatever its shape. `runtime.unytWalletBalance` and the
 * ledger in `runtime.unytStatus` are both the Unyt zome's `get_ledger`, whose JSON is open:
 * - a number, or a string such as `"12.5"` or `"12.5 HF"`;
 * - a JSON string of any of these (what the SDK hands over);
 * - an object with the amount under a key in {@link BALANCE_KEYS}, possibly nested
 *   (`{ balance: { "0": "12.5" } }`);
 * - a unit map, unit index → amount, as the ADAM Launcher reads it: `"0"` (HoloFuel), else its
 *   only entry. A map of several units without `"0"` names no amount: guessing one could pay out
 *   the wrong currency.
 */
export function ledgerAmount(ledger: unknown, depth = 0): string | null {
  if (depth > 6) return null;
  if (typeof ledger === 'string') {
    const trimmed = ledger.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('"')) {
      try {
        return ledgerAmount(JSON.parse(trimmed), depth + 1);
      } catch {
        return null;
      }
    }
    return amountText(trimmed);
  }
  if (typeof ledger === 'number') return amountText(ledger);
  if (!isRecord(ledger)) return null;
  for (const key of BALANCE_KEYS) {
    if (!(key in ledger)) continue;
    const found = ledgerAmount(ledger[key], depth + 1);
    if (found !== null) return found;
  }
  if ('0' in ledger) return ledgerAmount(ledger['0'], depth + 1);
  const values = Object.values(ledger);
  return values.length === 1 ? ledgerAmount(values[0], depth + 1) : null;
}

/** A JSON string answer as the value it encodes; anything else as it came. */
function decoded(ledger: unknown): unknown {
  if (typeof ledger !== 'string') return ledger;
  try {
    return JSON.parse(ledger) as unknown;
  } catch {
    return ledger;
  }
}

export function toHostingBalance(answer: unknown): HostingBalance | null {
  if (answer === null || answer === undefined || answer === '') return null;
  const ledger = decoded(answer);
  const unit = isRecord(ledger) ? pick(ledger, UNIT_KEYS) : undefined;
  return {
    amount: ledgerAmount(ledger),
    unit: typeof unit === 'string' && unit ? unit : null,
    readable: toReadableJson(ledger),
  };
}

export function toHostingHistory(page: unknown): HostingHistory {
  const list = Array.isArray(page)
    ? page
    : isRecord(page) && Array.isArray(page.items)
      ? (page.items as unknown[])
      : [];
  return { entries: list.map(toLedgerEntry), readable: toReadableJson(page ?? null) };
}
