/**
 * Who holds a value through one relation — the scope `ReferencePort`.
 *
 * A to-many relation's members are statements on the holder's instance, so finding every record
 * holding a value is a scan of the hydrated tables whose entity declares that relation — the same
 * table-scan shape as the in-memory port's, reading this backend's rows rather than its own.
 */
import type { DatasetHandle, EntityManifest, ReferencePort, Referrer } from '@we/backend-shared';

import { resolvedEntity, type ScopeDataset, type SpecRegistry, tablesNow } from './scopeData';

type Row = Record<string, unknown>;

const timeOf = (value: unknown) =>
  typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) || 0 : 0;

export function createScopeReferencePort(manifest: EntityManifest, registry: SpecRegistry): ReferencePort {
  return {
    referrers: async (dataset: DatasetHandle, relation, target: string, opts) => {
      const entry = dataset as ScopeDataset;
      const tables = await tablesNow(entry, registry);
      const found: Referrer[] = [];
      for (const name of Object.keys(manifest.entities)) {
        if (relation.entity && relation.entity !== name) continue;
        const spec = resolvedEntity(manifest, name).relations[relation.relation];
        if (!spec || spec.reverseOf) continue;
        for (const row of tables[name] ?? []) {
          const value = (row as Row)[relation.relation];
          const holds = Array.isArray(value) ? value.includes(target) : value === target;
          if (!holds || typeof row.id !== 'string') continue;
          found.push({
            id: row.id,
            author: typeof row.author === 'string' ? row.author : '',
            at: new Date(timeOf(row.createdAt)).toISOString(),
          });
        }
      }
      found.sort((a, b) => timeOf(b.at) - timeOf(a.at));
      return opts?.limit !== undefined ? found.slice(0, opts.limit) : found;
    },
  };
}
