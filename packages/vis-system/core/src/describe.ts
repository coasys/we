/**
 * The text alternative: what a chart shows, said in words and as tables, generated from the same
 * layers the chart is drawn from so the two cannot drift apart. A renderer puts it where a screen
 * reader finds it (and where a sighted reader can open it).
 */
import { flatten, type Leaf, markDef } from './layout';
import { asText, readField } from './transform';
import type { Channel, ChannelDef, Datum, VisSpec } from './types';

export interface VisTable {
  layer: string;
  caption: string;
  columns: string[];
  rows: string[][];
}

/** A run of a sentence: plain, or emphasised (a number the reader should catch). */
export interface TextRun {
  text: string;
  strong?: boolean;
}

export interface VisDescription {
  /** The summary as plain text, emphasis marks dropped: for an `aria-label`. */
  summary: string;
  /** The same summary as runs, emphasis kept: for a paragraph that can set them in bold. */
  runs: TextRun[];
  tables: VisTable[];
}

/**
 * A sentence's emphasis, as runs: `**…**` marks an emphasised run, as in Markdown — "grew from
 * **59** to **89**". A lone `**` with no partner is kept as written.
 */
export function emphasisRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) runs.push({ text: text.slice(at, m.index) });
    runs.push({ text: m[1], strong: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) runs.push({ text: text.slice(at) });
  return runs;
}

const MARK_NOUN: Record<string, string> = {
  arc: 'ring',
  rect: 'block',
  bar: 'bar',
  point: 'point',
  line: 'line',
  area: 'area',
  rule: 'rule',
  text: 'label',
};

const MAX_ROWS = 200;

function cell(value: unknown, def: ChannelDef | undefined): string {
  if (value === null || value === undefined) return '';
  if (def?.type === 'temporal' || value instanceof Date) {
    const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(asText(value));
    if (Number.isFinite(ms)) return new Date(ms).toISOString().slice(0, 10);
  }
  if (typeof value === 'number') return String(Number(value.toPrecision(6)));
  return asText(value);
}

function tableOf(leaf: Leaf): VisTable {
  const fields: { field: string; def: ChannelDef }[] = [];
  const seen = new Set<string>();
  // The identifying channels first, so each row reads "what, then how much".
  const order: Channel[] = [
    'text',
    'key',
    'x',
    'y',
    'theta',
    'radius',
    'color',
    'fill',
    'x2',
    'y2',
    'theta2',
    'radius2',
    'size',
    'opacity',
    'stroke',
    'tooltip',
  ];
  for (const channel of order) {
    const def = leaf.encoding[channel];
    if (!def?.field || seen.has(def.field)) continue;
    seen.add(def.field);
    fields.push({ field: def.field, def });
  }
  return {
    layer: leaf.name,
    caption: `${leaf.name}: ${leaf.rows.length} ${MARK_NOUN[leaf.mark.type] ?? 'mark'}${leaf.rows.length === 1 ? '' : 's'}`,
    columns: fields.map((f) => f.def.title ?? f.field),
    rows: leaf.rows.slice(0, MAX_ROWS).map((row: Datum) => fields.map((f) => cell(readField(row, f.field), f.def))),
  };
}

/** A summary line and one table per layer that draws data (decorative layers are left out). */
export function describe(spec: VisSpec, data?: readonly Datum[], now?: number): VisDescription {
  const leaves = flatten(spec, data, now).filter((l) => !l.mark.decorative && l.rows.length > 0);
  const tables = leaves.map(tableOf).filter((t) => t.columns.length > 0);
  const kinds = [...new Set(leaves.map((l) => MARK_NOUN[l.mark.type] ?? l.mark.type))];
  const top = markDef(spec.mark);
  const shape = kinds.length ? `${kinds.join(' and ')} chart` : top ? `${MARK_NOUN[top.type]} chart` : 'chart';
  const counts = leaves.map((l) => `${l.rows.length} in ${l.name}`).join(', ');
  const lead = emphasisRuns(spec.description ?? spec.title ?? `A ${shape}`);
  // The counts follow the author's sentence; a sentence that already ends in a stop keeps it.
  const last = lead[lead.length - 1]?.text ?? '';
  const stop = /[.!?]$/.test(last.trim()) ? '' : '.';
  const runs: TextRun[] = [...lead, { text: counts ? ` (${counts})${stop ? '.' : ''}` : stop }].filter((r) => r.text);
  if (counts && !stop) {
    // "…the August break. (22 in events)" reads oddly: put the counts in a sentence of their own.
    runs[runs.length - 1] = { text: ` Drawn from ${counts}.` };
  }
  return { summary: runs.map((r) => r.text).join(''), runs, tables };
}
