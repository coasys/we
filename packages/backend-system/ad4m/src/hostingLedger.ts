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
export const LEDGER_ADDRESS_HINT = 'a Unyt wallet address (uhCAk…, shown under Receive in the Unyt app)';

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

/** A bare decimal the RPC answered as text — one `JSON.parse` would round through a double first. */
const DECIMAL_TOKEN = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

/** The text the RPC answered, parsed when it is JSON (the runtime may hand back either). */
function parsed(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  // A bare decimal token is itself the answer: parsing it as JSON rounds digits a double cannot hold.
  const token = v.trim();
  if (DECIMAL_TOKEN.test(token)) return token;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

/** The ledger's own unit index for HF in a Unyt amount map. */
const UNYT_HF_UNIT = '0';

/**
 * What a Unyt map key that is not HF's names on a reading: `unit 3` — the index kept, never read
 * as HF. Entries and balances carrying it stay out of the HF totals.
 */
export const unknownUnit = (index: string): string => `unit ${index}`;

/**
 * The value a Unyt amount map names, and the unit index it was named under (`{"0": 1000}` →
 * `unitIndex "0"`). The Launcher's Wallet reads the map's first value; this keeps which key it sat
 * under so a unit that is not HF is never mistaken for it. A non-map amount has no index.
 */
function unytEntry(v: unknown): { unitIndex: string | null; value: unknown } {
  if (!isRecord(v)) return { unitIndex: null, value: v };
  if (UNYT_HF_UNIT in v) return { unitIndex: UNYT_HF_UNIT, value: v[UNYT_HF_UNIT] };
  const first = Object.entries(v)[0];
  return first === undefined ? { unitIndex: null, value: undefined } : { unitIndex: first[0], value: first[1] };
}

/**
 * An amount as a number. Unyt writes amounts as maps from unit index to value (`{"0": 1000}`,
 * values numbers or strings); HF is unit `"0"`, else the map's first value is read, as the ADAM
 * Launcher's Wallet does. An empty map is no amount.
 */
export function unytAmount(v: unknown): number | null {
  return toNumber(unytEntry(v).value);
}

/** How `value` names its unit: the entry's own key when it names one, else the map index read. */
function namedUnit(explicit: unknown, unitIndex: string | null): string | null {
  if (typeof explicit === 'string' && explicit) return explicit;
  if (unitIndex !== null && unitIndex !== UNYT_HF_UNIT) return unknownUnit(unitIndex);
  return null;
}

/**
 * An amount the page would print beside an HF reading, read only while it sits under HF's index —
 * or names no index at all (a bare string or number carries none to contradict HF). One under
 * another index is not HF, and is dropped rather than mislabelled. Whether an Unyt cell can answer
 * ancillary fields in a second unit is not a documented guarantee; this is the safe side.
 */
function hfAmount(v: unknown): { value: unknown } | null {
  const { unitIndex, value } = unytEntry(v);
  return unitIndex !== null && unitIndex !== UNYT_HF_UNIT ? null : { value };
}

/** Unyt's `tx_type` → where the transfer stands, as the Launcher's Wallet reads it. */
function unytStatus(txType: string): 'completed' | 'pending' | 'rejected' | null {
  if (txType === 'Accept' || txType === 'Receipt') return 'completed';
  if (txType === 'Proposal' || txType === 'Commitment') return 'pending';
  if (['Reject', 'Rejection', 'Declined', 'Cancelled'].includes(txType)) return 'rejected';
  return null;
}

/** One history entry, read as far as its field names allow. */
export function toLedgerEntry(entry: unknown): HostingLedgerEntry {
  const readable = toReadableJson(entry ?? null);
  if (!isRecord(entry)) return { amount: null, direction: null, unit: null, date: null, counterparty: null, readable };
  const amountField = unytEntry(pick(entry, AMOUNT_KEYS));
  const raw = toNumber(amountField.value);
  const txType = typeof entry.tx_type === 'string' ? entry.tx_type : null;
  const rawDirection = pick(entry, DIRECTION_KEYS);
  const dirText = typeof rawDirection === 'string' ? rawDirection.toLowerCase() : '';
  // A Unyt entry carries its direction in the amount's sign: negative is this node sending
  // (`unyt_service::send_hot` negates the amount), positive is this node receiving.
  const direction = INCOMING.has(dirText)
    ? 'incoming'
    : OUTGOING.has(dirText) || (raw !== null && raw < 0)
      ? 'outgoing'
      : txType && raw !== null && raw > 0
        ? 'incoming'
        : null;
  const named = pick(entry, UNIT_KEYS);
  const otherRaw = pick(entry, COUNTERPARTY_KEYS);
  const other: unknown = Array.isArray(otherRaw) ? (otherRaw as unknown[])[0] : otherRaw;
  const feeField = hfAmount(entry.fee);
  const fee = feeField === null ? null : toNumber(feeField.value);
  const id = entry.id;
  return {
    amount: raw === null ? null : Math.abs(raw),
    direction,
    unit: namedUnit(named, amountField.unitIndex),
    date: ledgerDate(pick(entry, DATE_KEYS)),
    counterparty: typeof other === 'string' && other ? other : null,
    ...(txType ? { status: unytStatus(txType), kind: txType } : {}),
    ...(typeof id === 'string' || typeof id === 'number' ? { id: String(id) } : {}),
    ...(fee !== null && fee !== 0 ? { fee: Math.abs(fee) } : {}),
    readable,
  };
}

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

/**
 * A validated amount as it came: a finite decimal string stays itself (`"1.0000000000000001"`
 * keeps its tail rather than rounding through a float), a number becomes one.
 */
function amountText(v: unknown): string | null {
  // An exponent (`1.5e-7`) is written out: `send` takes a plain decimal. Other digits stay as typed.
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return plainDecimal(v.trim());
  const n = toNumber(v);
  return n === null ? null : plainDecimal(String(n));
}

/** A non-empty Unyt amount map (or plain amount) as a decimal string, with the index it sat under. */
function ledgerAmount(v: unknown): { amount: string | null; unitIndex: string | null } {
  const { unitIndex, value } = unytEntry(v);
  return { amount: amountText(value), unitIndex };
}

/** The same read for an amount shown only as HF: an off-HF index answers null instead. */
function hfAmountText(v: unknown): string | null {
  const field = hfAmount(v);
  return field === null ? null : amountText(field.value);
}

/**
 * The node's balance from `get_ledger` (`{ balance: {"0": 1020}, proposed_balance, fees_owed, … }`)
 * or from `runtime.unytWalletBalance()` (that map as JSON text, or a plain amount).
 */
export function toHostingBalance(ledger: unknown): HostingBalance | null {
  if (ledger === null || ledger === undefined || ledger === '') return null;
  const value = parsed(ledger);
  const named = isRecord(value) ? pick(value, UNIT_KEYS) : undefined;
  let amount: string | null = null;
  let unitIndex: string | null = null;
  if (isRecord(value)) {
    const top = pick(value, ['balance', 'available', 'amount']);
    // A bare unit map (`{"0": "1020"}`) is the balance itself.
    const read = ledgerAmount(top !== undefined ? top : value);
    amount = read.amount;
    unitIndex = read.unitIndex;
  } else amount = ledgerAmount(value).amount;
  const proposed = isRecord(value) ? hfAmountText(value.proposed_balance) : null;
  const feesOwed = isRecord(value) ? hfAmountText(value.fees_owed) : null;
  return {
    amount,
    unit: namedUnit(named, unitIndex),
    ...(proposed !== null ? { proposed } : {}),
    ...(feesOwed !== null ? { feesOwed } : {}),
    readable: toReadableJson(value),
  };
}

/**
 * Two reads of the same wallet folded into one: `wallet`'s spendable amount is kept and whatever
 * its answer did not carry — the unit, a promised balance, fees owed — stays as `ledger` read it,
 * the ledger's whole payload beside it. Either read path ends here, since callers merge nothing.
 */
export function mergeHostingBalance(
  wallet: HostingBalance | null,
  ledger: HostingBalance | null,
): HostingBalance | null {
  if (!wallet) return ledger;
  if (!ledger) return wallet;
  const proposed = wallet.proposed ?? ledger.proposed;
  const feesOwed = wallet.feesOwed ?? ledger.feesOwed;
  return {
    amount: wallet.amount ?? ledger.amount,
    // The unit comes from the reading the amount came from — a unit falling back independently
    // would label one read's number with the other's scale.
    unit: wallet.amount != null ? wallet.unit : ledger.unit,
    ...(proposed != null ? { proposed } : {}),
    ...(feesOwed != null ? { feesOwed } : {}),
    readable: ledger.readable,
  };
}

/**
 * The flow an entry belongs to: Unyt nests each step's predecessors in `history`, so the deepest
 * one is the proposal it started from. As the Launcher's Wallet groups them.
 */
function rootId(tx: Record<string, unknown>): string | null {
  const deepest = (t: Record<string, unknown>): string | null => {
    const h = t.history;
    if (!Array.isArray(h) || h.length === 0) return null;
    for (const x of h) {
      const d = isRecord(x) ? deepest(x) : null;
      if (d) return d;
    }
    const last: unknown = h[h.length - 1];
    return isRecord(last) && (typeof last.id === 'string' || typeof last.id === 'number') ? String(last.id) : null;
  };
  const own = typeof tx.id === 'string' || typeof tx.id === 'number' ? String(tx.id) : null;
  return deepest(tx) ?? own;
}

/**
 * Which step of a flow stands for it: a refusal over a settlement over a commitment over the
 * offer. `unytStatus`'s rejected spellings must all rank here — an unranked one loses to a pending
 * proposal of the same flow and reads as still offered.
 */
const STEP_PRIORITY: Record<string, number> = {
  Reject: 5,
  Rejection: 5,
  Declined: 5,
  Cancelled: 5,
  Accept: 4,
  Receipt: 4,
  Commitment: 2,
  Proposal: 1,
};

/**
 * One entry per transfer, newest first: the steps of one Unyt flow (proposal, commitment,
 * accept) fold into the step that says where it stands, as the Launcher's Wallet shows them.
 */
function collapseFlows(list: unknown[]): unknown[] {
  const flows = new Map<string, Record<string, unknown>>();
  const loose: unknown[] = [];
  for (const tx of list) {
    const root = isRecord(tx) && typeof tx.tx_type === 'string' ? rootId(tx) : null;
    if (!root || !isRecord(tx)) {
      loose.push(tx);
      continue;
    }
    const existing = flows.get(root);
    const rank = (t: Record<string, unknown>) => STEP_PRIORITY[String(t.tx_type)] ?? 0;
    if (!existing || rank(tx) > rank(existing)) flows.set(root, tx);
  }
  if (flows.size === 0) return list;
  const time = (t: unknown) => (isRecord(t) ? (toNumber(t.timestamp) ?? 0) : 0);
  return [...flows.values(), ...loose].sort((a, b) => time(b) - time(a));
}

export function toHostingHistory(page: unknown): HostingHistory {
  const value = parsed(page);
  const list = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.items)
      ? (value.items as unknown[])
      : [];
  return { entries: collapseFlows(list).map(toLedgerEntry), readable: toReadableJson(value ?? null) };
}
