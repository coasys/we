/**
 * Turns the hosting ledger's readings into lines a person reads. The backend reads its own
 * payloads (`HostingLedgerEntry`, `HostingBalance`); what it could not read comes as indented text,
 * shown as `key: value` lines. Nothing here throws and nothing shows raw braces.
 */
import type { HostingHistory, HostingLedgerEntry, HostingWallet } from '@we/backend-shared';

/** A `readable` JSON payload back as a value; the text itself when it is not JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** `1020.00` → `1,020.00`: comma thousands, whatever the device's locale, like the amounts typed. */
function groupThousands(fixed: string): string {
  const [whole, frac] = fixed.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${digits}${frac !== undefined ? `.${frac}` : ''}`;
}

/** `12.5` in `HF` → `12.50 HF`, `1020` → `1,020.00 HF`. Non-numbers come back as given; no unit, no unit shown. */
export function formatAmount(amount: string | number, unit: string): string {
  const n = toNumber(amount);
  const text = n === null ? String(amount) : groupThousands(n.toFixed(2));
  return unit ? `${text} ${unit}` : text;
}

/** An ISO time as `2026-12-14 18:00` (UTC, minute precision); anything else as it came. */
export function formatLedgerDate(v: string | null): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toISOString().slice(0, 16).replace('T', ' ');
}

/** An ISO time in the device's own time zone, as `2026-12-14 19:05`; anything else as it came. */
export function formatLocalDate(v: string | null): string | null {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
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

/** One history entry → `+1.00 HF incoming · 2026-12-14 18:00`, or its readable lines. */
export function formatHistoryEntry(entry: HostingLedgerEntry, unit: string): string {
  if (entry.amount === null) return formatUnknown(parseJson(entry.readable));
  const { direction } = entry;
  const sign = direction === 'outgoing' ? '-' : direction === 'incoming' ? '+' : '';
  const parts = [`${sign}${formatAmount(entry.amount, entry.unit ?? unit)}${direction ? ` ${direction}` : ''}`];
  const date = formatLedgerDate(entry.date);
  if (date) parts.push(date);
  return parts.join(' · ');
}

/** Wallet balance line for the settings card, in `unit` unless the reading names its own. */
export function formatHostingWallet(wallet: HostingWallet, unit: string): string {
  const balance = wallet.balance;
  if (!balance) return 'No balance yet.';
  if (balance.amount !== null) return `Balance: ${formatAmount(balance.amount, balance.unit ?? unit)}`;
  return formatUnknown(parseJson(balance.readable));
}

/** History page → one row per entry, newest as the ledger orders them. */
export function formatHostingHistory(history: HostingHistory, unit: string): string {
  if (history.entries.length > 0) return history.entries.map((e) => formatHistoryEntry(e, unit)).join('\n');
  const page = parseJson(history.readable);
  if (page === null || (Array.isArray(page) && page.length === 0) || page === '') return 'No transactions yet.';
  return formatUnknown(page);
}
