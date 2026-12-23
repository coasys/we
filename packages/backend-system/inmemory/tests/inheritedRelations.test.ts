/**
 * A manifest naming a parent it does not declare — every space shape, which arrives as a manifest
 * holding only itself and extends `WeNode` from the core vocabulary.
 */
import type { EntityManifest } from '@we/backend-shared';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { describe, expect, it } from 'vitest';

import { compileEntities } from '../src/entities';

const SHAPE: EntityManifest = {
  version: '1',
  entities: {
    Sighting: { extends: 'WeNode', properties: { species: { type: 'string' } }, relations: {} },
  },
};

describe('a shape extending the core vocabulary', () => {
  it('compiles, and carries the parent’s relations', async () => {
    const { Sighting } = compileEntities(SHAPE, { selfId: () => 'did:test:me' });
    const dataset = { id: 'ds-inherited', tables: {} };
    const made = (await Sighting.create(dataset, { species: 'Wren' })) as unknown as { id: string };

    await Sighting.setRelation(dataset, made.id, 'mentions', ['did:test:someone']);
    const found = (await Sighting.findOne(dataset, { where: { id: made.id } })) as unknown as { mentions?: string[] };
    expect(found.mentions).toEqual(['did:test:someone']);
  });
});

/** A shape of another vocabulary: built on nothing of ours, holding replies all the same. */
const STANDALONE: EntityManifest = {
  version: '1',
  entities: {
    Sighting: {
      properties: { species: { type: 'string' } },
      relations: { responses: { target: '', cardinality: 'many', predicate: 'we://response' } },
    },
  },
};

describe('a reply under a shape that does not extend the core', () => {
  it('names that record as what it answers, though the reply is a core record compiled apart', async () => {
    const { Sighting } = compileEntities(STANDALONE, { selfId: () => 'did:test:me' });
    const { CollectionBlock } = compileEntities(CORE_MANIFEST, { selfId: () => 'did:test:me' });
    const dataset = { id: 'ds-reply-under-shape', tables: {} as Record<string, Array<Record<string, unknown>>> };
    const reply = (await CollectionBlock.create(dataset, { kind: 'reply' })) as unknown as { id: string };
    const made = (await Sighting.create(dataset, { species: 'Wren', responses: [reply.id] })) as unknown as {
      id: string;
    };

    const row = dataset.tables.CollectionBlock.find((r) => r.id === reply.id);
    expect(row?.respondsTo).toBe(made.id);
  });
});
