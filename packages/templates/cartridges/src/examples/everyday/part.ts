/**
 * One of the kit's blocks, declared once: the pages place it, and the library offers it alone.
 *
 * A block reads what it draws through its own queries, so it works wherever it is put. The rows a
 * library card draws it with are picked out of the sample by those same queries, so a block and its
 * example cannot drift apart.
 */
import { sampleDate, type SchemaNode, type TemplateSchema } from '@we/schema-shared';

import { records } from './model.ts';
import { col } from './ui.ts';

export interface Query {
  entity: string;
  where?: Record<string, unknown>;
  order?: Record<string, 'asc' | 'desc'>;
  limit?: number;
  include?: Record<string, unknown>;
}

export interface Block {
  id: string;
  name: string;
  description: string;
  icon: string;
  queries?: Record<string, Query>;
  state?: NonNullable<SchemaNode['$localState']>;
  body: SchemaNode[];
  /** Layout of the block's own column. */
  props?: Record<string, unknown>;
}

/** The block as a node a page places. */
export const place = (block: Block, props: Record<string, unknown> = {}): SchemaNode => ({
  ...col({ width: '100%', ...block.props, ...props }, ...block.body),
  ...(block.queries ? { $queries: block.queries } : {}),
  ...(block.state ? { $localState: block.state } : {}),
});

type Row = Record<string, unknown>;
const rowOf = (id: string, include: Record<string, unknown> = {}): Row => {
  const record = records.find((r) => r.id === id)!;
  const relations = Object.entries(record.relations ?? {}).map(([name, target]) => [
    name,
    name in include ? (Array.isArray(target) ? target.map((t) => rowOf(t)) : rowOf(target)) : target,
  ]);
  return {
    id: record.id,
    author: record.author,
    createdAt: record.createdAt,
    ...record.fields,
    ...(Object.fromEntries(relations) as Row),
  };
};

/** The sample rows a query finds, cut to what a card needs. */
function sampleOf({ entity, where = {}, order, include, limit = 40 }: Query): Row[] {
  const rows = records
    .filter((r) => r.entity === entity)
    .filter((r) =>
      Object.entries(where).every(([field, value]) => typeof value === 'object' || r.fields?.[field] === value),
    )
    .map((r) => rowOf(r.id, include));
  const [field, direction] = Object.entries(order ?? {})[0] ?? [];
  if (field) {
    // A date here is relative to today, and only in order once it is worked out.
    const at = (row: Row) =>
      (typeof row[field] === 'string' ? (sampleDate(row[field]) ?? row[field]) : row[field]) as string | number;
    rows.sort((a, b) => (direction === 'desc' ? -1 : 1) * (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
  }
  return rows.slice(0, limit);
}

/** The block as a part of the library. */
export const toPart = (block: Block): TemplateSchema & { id: string } => {
  const queries = Object.entries(block.queries ?? {});
  return {
    schemaVersion: 2,
    id: `everyday-${block.id}`,
    meta: {
      name: block.name,
      description: block.description,
      icon: block.icon,
      role: 'part',
      recordTypes: [...new Set(queries.map(([, q]) => q.entity))],
      sample: Object.fromEntries(queries.map(([name, q]) => [name, sampleOf(q)])),
    },
    ...place(block),
  };
};
