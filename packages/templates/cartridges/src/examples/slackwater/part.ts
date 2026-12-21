/**
 * A block as a part of the library, with the rows its card is drawn from: the sample's own, found by
 * the block's own queries, as the Everyday kit's are.
 */
import { sampleDate, type TemplateSchema } from '@we/schema-shared';
import type { FixtureRecord } from '@we/template-fixtures';

import { type Block, place, type Query } from '../everyday/part.ts';

type Row = Record<string, unknown>;

export function partsFrom(prefix: string, records: FixtureRecord[]) {
  const rowOf = (id: string, include: Record<string, unknown>): Row => {
    const { relations = {}, fields, author, createdAt } = records.find((r) => r.id === id)!;
    const linked = Object.entries(relations).map(([name, to]) => {
      const opened = (target: string) => (name in include ? rowOf(target, {}) : target);
      return [name, Array.isArray(to) ? to.map(opened) : opened(to)];
    });
    return { id, author, createdAt, ...fields, ...(Object.fromEntries(linked) as Row) };
  };
  const sampleOf = ({ entity, where = {}, order, include = {}, limit = 40 }: Query): Row[] => {
    const rows = records
      .filter((r) => r.entity === entity)
      .filter((r) => Object.entries(where).every(([field, value]) => r.fields?.[field] === value))
      .map((r) => rowOf(r.id, include));
    const [field, direction] = Object.entries(order ?? {})[0] ?? [];
    if (field) {
      const at = (row: Row) => (sampleDate(String(row[field])) ?? row[field]) as string | number;
      rows.sort((a, b) => (direction === 'desc' ? -1 : 1) * (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
    }
    return rows.slice(0, limit);
  };
  return (block: Block): TemplateSchema & { id: string } => {
    const queries = Object.entries(block.queries ?? {});
    return {
      schemaVersion: 2,
      id: `${prefix}-${block.id}`,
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
}
