/**
 * The check for an older store, asked of a real executor.
 *
 * It tells by how the executor answers a query (see `storeFormat.ts`). If a change there made the pinned
 * one answer as an older one does, WE would open no space at all.
 */
import { Ad4mClient } from '@coasys/ad4m';
import { describe, expect, inject, it } from 'vitest';

import { createAd4mDatasetLifecycle } from '../../src/lifecycleAdapter';

describe('the store format', () => {
  it('is the one this build writes, so datasets are handed out', async () => {
    const { url, token } = inject('ad4mExecutor');
    const client = new Ad4mClient(url, token);
    try {
      const lifecycle = createAd4mDatasetLifecycle(client);
      const made = await lifecycle.create('Store format');
      // Asked itself, not through the check, which lets an executor that cannot say pass.
      await expect(
        (made.handle as { querySparql(q: string): Promise<unknown> }).querySparql(
          'SELECT ?s WHERE { ?s rdf:type sh:NodeShape } LIMIT 1',
        ),
      ).resolves.toEqual([]);
      expect((await lifecycle.list()).map((ref) => ref.id)).toContain(made.id);
      await lifecycle.remove(made.id);
    } finally {
      client.close();
    }
  });
});
