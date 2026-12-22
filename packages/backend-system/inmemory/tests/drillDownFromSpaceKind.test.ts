/** Records reached from a kind only this space declares, through the class of a core kind. */
import { getEntity } from '@we/entities';
import { describe, expect, it } from 'vitest';

import { createInMemoryBackendPorts } from '../src/index';

describe('a drill-down from a record of a space’s own kind', () => {
  it('finds the core records linked to it, as the same read from a core kind does', async () => {
    const ports = createInMemoryBackendPorts({ selfId: () => 'did:me' }, { datasets: [] });
    const dataset = await ports.lifecycle.create('house');
    const { Motion } = ports.schemas!.declareInDataset(
      dataset.handle,
      {
        version: '1',
        entities: { Motion: { extends: 'WeNode', properties: { title: { type: 'string' } }, relations: {} } },
      },
      { moduleId: 'house' },
    ) as unknown as Record<string, { create: (d: unknown, data: object) => Promise<{ id: string }> }>;
    const motion = await Motion.create(dataset.handle, { title: 'Paint the stairwell' });
    const Text = getEntity('TextBlock');
    const parent = { id: motion.id, relation: 'responses', entity: 'Motion' };
    const reply = await Text.create(dataset.handle, { text: 'Yellow' }, { parent });
    await Text.create(dataset.handle, { text: 'Said to nobody' });

    const found = await Text.findAll(dataset.handle, {
      scope: { anchor: 'Motion', via: 'responses', anchorId: motion.id },
    });
    expect(found.map((row: { id?: string }) => row.id)).toEqual([reply.id]);
    expect(await Text.findAll(dataset.handle, { parent })).toHaveLength(1);
  });
});
