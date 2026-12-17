/** A template's bag with an example's people in it: what a library card draws a part against. */
import { sampleBag } from '@shared/sampleBag';
import type { Stores } from '@shared/stores/storeBag';
import { describe, expect, it } from 'vitest';

const bag = {
  identity: { profiles: [], ownDids: ['did:me'], can: 'kept' },
  spaceSettings: { currentSpace: { id: 'real', name: 'Real' } },
  navigation: { path: '/x' },
} as unknown as Stores;
const read = (stores: Stores) => stores as unknown as Record<string, Record<string, unknown>>;

describe('sampleBag', () => {
  it('puts the people in the place of who is here, the first as whoever is looking', () => {
    const { identity } = read(sampleBag(bag, [{ did: 'a', firstName: 'Iris', lastName: 'Okafor' }, { did: 'b' }]));
    expect(identity).toMatchObject({ ownDids: ['a'], memberDids: ['a', 'b'], ownProfile: { name: 'Iris Okafor' } });
    // Read as values: an expression names these without calling them.
    expect(Array.isArray(identity?.profiles)).toBe(true);
    expect(identity?.can).toBe('kept');
  });

  it('names the space only when given one, and leaves the bag it was lent as it was', () => {
    expect(read(sampleBag(bag, [{ did: 'a' }])).spaceSettings?.currentSpace).toMatchObject({ name: 'Real' });
    expect(read(sampleBag(bag, [{ did: 'a' }], 'Our street')).spaceSettings?.currentSpace).toMatchObject({
      name: 'Our street',
    });
    expect(read(bag).identity?.ownDids).toEqual(['did:me']);
  });
});
