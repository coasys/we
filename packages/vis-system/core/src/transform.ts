/**
 * Reading data, and reshaping it before it is drawn: field paths, WE expressions over a datum
 * (`filter`, `calculate`, a channel's `condition`), grouping and aggregating.
 *
 * Expressions are WE's own, not Vega's: `datum.count > 3`, `datum.kind == 'voice'`. A datum is the
 * only name they see, so a spec cannot read anything the template did not hand it.
 */
import { evaluateExpression, getFunction, parseCached } from '@we/expressions';

import { binRows, quantileRows, quantileSorted, treemapRows, treeRows, waffleRows } from './arrange';
import { formatTime } from './scales';
import type { AggregateOp, Datum, Transform } from './types';

/** A field of a datum by dotted path: `location.lat`. A literal dot is written `\\.`. */
export function readField(datum: Datum | null | undefined, field: string): unknown {
  if (!datum) return undefined;
  if (field in datum) return datum[field];
  let value: unknown = datum;
  for (const part of field.split(/(?<!\\)\./).map((p) => p.replace(/\\\./g, '.'))) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

/**
 * A WE expression over one datum: `datum`, its `index`, and `now` (ms) — the one moment a template
 * cannot spell, which a now line or a "lived so far" band needs. In a transform, `count` is how many
 * rows it was given, so `index == count - 1` is the last (a line's latest point). A broken
 * expression is undefined: it never throws into a render.
 */
export function evalOver(source: string, datum: Datum, index = 0, now: number = Date.now(), count?: number): unknown {
  try {
    return evaluateExpression(parseCached(source), {
      root: (name) =>
        name === 'datum'
          ? { bound: true, value: datum }
          : name === 'index'
            ? { bound: true, value: index }
            : name === 'now'
              ? { bound: true, value: now }
              : name === 'count' && count !== undefined
                ? { bound: true, value: count }
                : { bound: false, value: undefined },
      // `timeFormat(t, '%b %e')` names an instant by pattern (see `formatTime`): Vega-Lite's word,
      // offered inside a chart's own transforms, where labels are made.
      call: (name, args) =>
        name === 'timeFormat'
          ? formatTime(toTime(args[0]), typeof args[1] === 'string' ? args[1] : '%e %b')
          : getFunction(name)?.impl(args, { context: {}, stores: {} }),
    });
  } catch {
    return undefined;
  }
}

/** A value as a number: numbers, numeric strings, dates and ISO dates (as ms). */
export function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  return Number.NaN;
}

/** A value as an instant in ms. */
export function toTime(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
    const n = Number(value);
    return Number.isFinite(n) ? n : Number.NaN;
  }
  return Number.NaN;
}

export function aggregateValues(op: AggregateOp, values: unknown[]): number {
  if (op === 'count') return values.length;
  if (op === 'distinct') return new Set(values.map((v) => JSON.stringify(v))).size;
  const nums = values.map(toNumber).filter(Number.isFinite);
  if (!nums.length) return op === 'sum' ? 0 : Number.NaN;
  switch (op) {
    case 'sum':
      return nums.reduce((a, b) => a + b, 0);
    case 'mean':
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    case 'min':
      return Math.min(...nums);
    case 'max':
      return Math.max(...nums);
    case 'median':
    case 'q1':
    case 'q3':
      return quantileSorted(
        [...nums].sort((a, b) => a - b),
        op === 'median' ? 0.5 : op === 'q1' ? 0.25 : 0.75,
      );
  }
}

/** Rows grouped by the values of some fields, keeping first-seen order. */
export function groupRows(rows: Datum[], fields: readonly string[]): { key: Datum; rows: Datum[] }[] {
  const groups = new Map<string, { key: Datum; rows: Datum[] }>();
  for (const row of rows) {
    const key: Datum = {};
    for (const f of fields) key[f] = readField(row, f);
    const id = JSON.stringify(fields.map((f) => key[f]));
    let group = groups.get(id);
    if (!group) groups.set(id, (group = { key, rows: [] }));
    group.rows.push(row);
  }
  return [...groups.values()];
}

/**
 * The transforms applied in order. Unknown transforms are skipped (the validator names them).
 * `size` is the plot's width and height, for a layout transform (a treemap) that fills it.
 */
export function applyTransforms(
  rows: Datum[],
  transforms: readonly Transform[] | undefined,
  now?: number,
  size: [number, number] = [400, 300],
): Datum[] {
  let out = rows;
  for (const t of transforms ?? []) {
    if ('filter' in t && typeof t.filter === 'string') {
      const n = out.length;
      out = out.filter((row, i) => evalOver(t.filter, row, i, now, n) === true);
    } else if ('calculate' in t && typeof t.calculate === 'string' && t.as) {
      const n = out.length;
      out = out.map((row, i) => ({ ...row, [t.as]: evalOver(t.calculate, row, i, now, n) }));
    } else if ('fold' in t && Array.isArray(t.fold)) {
      const [key, value] = t.as ?? ['key', 'value'];
      out = out.flatMap((row) => t.fold.map((field) => ({ ...row, [key]: field, [value]: readField(row, field) })));
    } else if ('aggregate' in t && Array.isArray(t.aggregate)) {
      const by = t.groupby ?? [];
      out = groupRows(out, by).map(({ key, rows: members }) => {
        const row: Datum = { ...key };
        for (const a of t.aggregate) {
          row[a.as] = aggregateValues(a.op, a.field ? members.map((m) => readField(m, a.field as string)) : members);
        }
        return row;
      });
    } else if ('bin' in t && t.field) {
      const as: [string, string] = Array.isArray(t.as) ? t.as : [t.as, `${t.as}_end`];
      out = binRows(out, t.field, t.bin === true ? {} : t.bin, as, readField, toNumber);
    } else if ('quantile' in t && typeof t.quantile === 'string') {
      out = quantileRows(groupRows(out, t.groupby ?? []), t, readField, toNumber);
    } else if ('waffle' in t && typeof t.waffle === 'string') {
      out = waffleRows(out, t, readField, toNumber);
    } else if ('treemap' in t && typeof t.treemap === 'string') {
      out = treemapRows(out, t, t.size ?? size, readField, toNumber);
    } else if ('tree' in t && typeof t.tree === 'string') {
      out = treeRows(out, t, readField, toNumber);
    }
  }
  return out;
}

/** A value as text: objects as JSON, so a nested field never reads as "[object Object]". */
export function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string') return value;
  return typeof value === 'symbol' ? value.toString() : `${value as number | boolean | bigint}`;
}
