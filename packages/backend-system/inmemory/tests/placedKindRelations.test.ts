/**
 * A placement's `node` is untyped, so what it holds is read as its own class. A space's own kinds are
 * compiled apart from the core vocabulary the placement is, and an include below `node` has to follow
 * the typed relations of the kind it finds — not answer them as `null` because this compile never
 * heard of the kind.
 */
import type { EntityManifest } from '@we/backend-shared';
import { registerEntity, unregisterEntity } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { afterEach, describe, expect, it } from 'vitest';

import { compileEntities } from '../src/entities';

const SHAPE: EntityManifest = {
  version: '1',
  entities: {
    Topic: { extends: 'WeNode', properties: { title: { type: 'string' } }, relations: {} },
    Position: {
      extends: 'WeNode',
      properties: { text: { type: 'string' } },
      relations: { about: { target: 'Topic', cardinality: 'one' } },
    },
  },
};

const runtime = { selfId: () => 'did:test:me' };
const registered: string[] = [];
afterEach(() => registered.splice(0).forEach((name) => unregisterEntity(name)));

describe('an include below a placement’s node', () => {
  it('follows the typed relations of a kind the space declares', async () => {
    const core = compileEntities(CORE_MANIFEST, runtime);
    const shape = compileEntities(SHAPE, runtime);
    for (const [name, cls] of Object.entries(shape)) {
      registerEntity(name, cls as never);
      registered.push(name);
    }
    const dataset = { id: 'ds-placed-kind', tables: {} as Record<string, unknown[]> };
    const topic = (await shape.Topic.create(dataset, { title: 'Roadmap' })) as unknown as { id: string };
    const position = (await shape.Position.create(dataset, { text: 'Ship it', about: topic.id })) as unknown as {
      id: string;
    };
    await core.Placement.create(dataset, { node: position.id, nodeType: 'Position', x: 1, y: 1 } as never);

    const [placement] = (await core.Placement.findAll(dataset, {
      include: { node: { include: { about: true } } },
    })) as unknown as { node: { about: { id: string } | null } }[];

    expect(placement.node.about?.id).toBe(topic.id);
  });
});
