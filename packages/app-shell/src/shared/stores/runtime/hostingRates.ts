/**
 * The host-rate editor's model of what the executor actually meters (ad4m `rust-executor/src/billing.rs`):
 *
 * - `link write`: every link a hosted agent writes, per link. When the key is absent the executor
 *   charges its built-in fallback of 0.25 HOT, not 0.
 * - one key per AI model, the model's `name`: LLM and embedding models per token, transcription
 *   models per word. An AI model without a key is free (rate 0).
 *
 * No other key is read by billing. `runtime.setHostRates` replaces the whole table, so a save
 * always sends every row.
 */
import type { HostingModel, HostingRate } from '@we/backend-shared';

export const LINK_WRITE_KEY = 'link write';
/** What the executor charges for `link write` when no rate is saved. */
export const EXECUTOR_LINK_WRITE_FALLBACK = 0.25;

/** Suggested defaults, in HOT per unit: data writes free, transcription small, LLM higher. */
export const SUGGESTED_RATES = {
  linkWrite: 0,
  transcription: 0.01,
  embedding: 0.001,
  llm: 0.05,
} as const;

export interface HostingRateRow {
  /** The exact host_rates key. */
  key: string;
  label: string;
  /** `per link`, `per token`, `per word`. */
  unit: string;
  /** The saved rate, or null when nothing is saved for the key. */
  saved: number | null;
  /** The rate in effect now: saved, else the executor's fallback. */
  effective: number;
  suggested: number;
  /** Shown price text: `0.05 HOT per token`, with `(not saved)` when unsaved. */
  summary: string;
}

function kindOf(kind: string): 'llm' | 'embedding' | 'transcription' | null {
  const k = kind.toUpperCase();
  if (k === 'LLM') return 'llm';
  if (k === 'EMBEDDING') return 'embedding';
  if (k === 'TRANSCRIPTION') return 'transcription';
  return null;
}

/**
 * A rate as plain decimal text, never exponent notation and never rounded to zero:
 * `1e-7` is `0.0000001`, `0.05` stays `0.05`.
 */
export function plainRate(n: number): string {
  const text = String(n);
  const m = /^(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(text);
  if (!m) return text;
  const digits = m[1] + (m[2] ?? '');
  const point = m[1].length + Number(m[3]);
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length);
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

function price(n: number): string {
  return `${plainRate(n)} HOT`;
}

/** One row per metered key: `link write` first, then each billable model once, in list order. */
export function meteredRateRows(saved: HostingRate[], models: HostingModel[]): HostingRateRow[] {
  const savedPrice = (key: string) => saved.find((r) => r.description === key)?.price ?? null;
  const link = savedPrice(LINK_WRITE_KEY);
  const rows: HostingRateRow[] = [
    {
      key: LINK_WRITE_KEY,
      label: 'Link writes',
      unit: 'per link',
      saved: link,
      effective: link ?? EXECUTOR_LINK_WRITE_FALLBACK,
      suggested: SUGGESTED_RATES.linkWrite,
      summary: '',
    },
  ];
  const seen = new Set([LINK_WRITE_KEY]);
  for (const model of models) {
    const kind = kindOf(model.kind);
    if (!kind || !model.name || seen.has(model.name)) continue;
    seen.add(model.name);
    const s = savedPrice(model.name);
    rows.push({
      key: model.name,
      label: `${model.name} (${kind === 'llm' ? 'LLM' : kind === 'embedding' ? 'embedding' : 'transcription'})`,
      unit: kind === 'transcription' ? 'per word' : 'per token',
      saved: s,
      effective: s ?? 0,
      suggested: SUGGESTED_RATES[kind],
      summary: '',
    });
  }
  for (const row of rows)
    row.summary = `${price(row.effective)} ${row.unit}${row.saved === null ? ' (not saved, executor default)' : ''}`;
  return rows;
}

/** Saved keys no executor billing path reads (an old free-text entry, a deleted model). */
export function unmeteredRates(saved: HostingRate[], rows: HostingRateRow[]): HostingRate[] {
  const keys = new Set(rows.map((r) => r.key));
  return saved.filter((r) => !keys.has(r.description));
}

/**
 * A rate as typed: a finite, non-negative decimal, optionally in exponent notation (`1e-7`) so a
 * saved rate prefilled from its number round-trips. Returns the number or an error message.
 */
export function parseRatePrice(text: string): number | string {
  const t = text.trim();
  if (!/^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) return 'Enter a non-negative HOT rate, like 0 or 0.05.';
  const n = Number(t);
  return Number.isFinite(n) ? n : 'Enter a non-negative HOT rate, like 0 or 0.05.';
}

/**
 * The full table to send when one metered key changes. Unmetered saved keys are kept as they
 * were; nothing is removed behind the operator's back.
 */
export function ratesWith(saved: HostingRate[], rows: HostingRateRow[], key: string, value: number): HostingRate[] {
  if (!rows.some((r) => r.key === key)) throw new Error(`"${key}" is not an operation this node meters.`);
  return [...saved.filter((r) => r.description !== key), { description: key, price: value }];
}

/** The full table with a suggested default filled in for every metered key that has no saved rate. */
export function ratesWithDefaults(saved: HostingRate[], rows: HostingRateRow[]): HostingRate[] {
  const missing = rows.filter((r) => r.saved === null).map((r) => ({ description: r.key, price: r.suggested }));
  return [...saved, ...missing];
}
