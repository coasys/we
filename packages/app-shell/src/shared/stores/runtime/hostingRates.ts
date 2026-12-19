/**
 * The host-rate editor's model: one row per operation the node bills (`HostingAdminPort.meteredOperations`),
 * with the rate saved for it, or what the node bills when none is. Saving replaces the whole table,
 * so a save always sends every row.
 */
import type { HostingMeteredOperation, HostingRate } from '@we/backend-shared';

export interface HostingRateRow {
  /** The rate's key. */
  key: string;
  label: string;
  /** `per link`, `per token`, `per word`. */
  unit: string;
  /** The saved rate, or null when nothing is saved for the key. */
  saved: number | null;
  /** The rate in effect now: saved, else what the node bills unsaved. */
  effective: number;
  /** `effective` as plain decimal text, for prefilling an edit field. */
  plain: string;
  suggested: number;
  /** Shown price text, in the ledger's unit: `0.05 HF per token`, marked when unsaved. */
  summary: string;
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

/** One row per operation the node bills, in the order the backend gives them, priced in `unit`. */
export function meteredRateRows(
  saved: HostingRate[],
  operations: HostingMeteredOperation[],
  unit: string,
): HostingRateRow[] {
  return operations.map((op) => {
    const rate = saved.find((r) => r.description === op.key)?.price ?? null;
    const effective = rate ?? op.unsetPrice;
    return {
      key: op.key,
      label: op.label,
      unit: op.per,
      saved: rate,
      effective,
      plain: plainRate(effective),
      suggested: op.suggested,
      summary: `${withUnit(plainRate(effective), unit)} ${op.per}${rate === null ? " (not saved, the node's default)" : ''}`,
    };
  });
}

/** An amount and its unit, or the amount alone when there is none. */
export function withUnit(amount: string, unit: string): string {
  return unit ? `${amount} ${unit}` : amount;
}

/** Saved keys the node bills nothing by (an old free-text entry, a deleted model). */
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
  const refusal = 'Enter a rate of zero or more, like 0 or 0.05.';
  if (!/^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) return refusal;
  const n = Number(t);
  return Number.isFinite(n) ? n : refusal;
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
