/**
 * A space template sees only the space it is in.
 *
 * Checked by derivation rather than by a list of members: two hosts over two worlds that differ only
 * in which spaces the person holds, the same space on screen, and every state member a space
 * template can read, read in both. A member whose value differs tells a template something about the
 * person's other spaces — the list itself, or anything worked out from it — and fails here, whatever
 * it is called and wherever it was added. That is how `datasetStore.datasets` and `marketplaceJoined`
 * were found beside the list everybody knew about.
 */
import { describe, expect, it } from 'vitest';

import { type ContractWorld, spaceTierReads, type WorldRecord } from './support/contractHost';

const ME = 'did:example:me';
const ADA = 'did:example:ada';

const space = (id: string, fields: Record<string, unknown>): WorldRecord => ({
  entity: 'Space',
  id: `urn:example:space-${id}`,
  fields,
});

const GARDEN = {
  id: 'garden',
  name: 'Garden',
  shared: true,
  members: [ADA],
  records: [space('garden', { name: 'Garden', description: 'Plots', enabledViews: ['about', 'cards'] })],
};

/** The person holding the garden and nothing else. */
const ONE: ContractWorld = {
  me: ME,
  profiles: [
    { did: ME, handle: 'mae' },
    { did: ADA, handle: 'ada' },
  ],
  spaces: [GARDEN],
};

/** The same person, holding two more spaces besides: one shared, one of their own. */
const THREE: ContractWorld = {
  ...ONE,
  spaces: [
    GARDEN,
    {
      id: 'clinic',
      name: 'Clinic',
      shared: true,
      members: [ADA],
      records: [space('clinic', { name: 'Clinic', description: 'Private', enabledViews: ['about'] })],
    },
    { id: 'diary', name: 'Diary', records: [space('diary', { name: 'Diary', enabledViews: ['about'] })] },
  ],
};

describe('a space template', () => {
  it('reads nothing that changes with the other spaces the person holds', async () => {
    const one = await spaceTierReads(ONE, '/space/garden');
    const three = await spaceTierReads(THREE, '/space/garden');
    // Something was read, so a bag that answered nothing could not pass.
    expect(Object.keys(one).length).toBeGreaterThan(40);
    expect(Object.keys(three).sort()).toEqual(Object.keys(one).sort());
    const differing = Object.keys(one).filter((member) => one[member] !== three[member]);
    expect(differing).toEqual([]);
  }, 30_000);
});
