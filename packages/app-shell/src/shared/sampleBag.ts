/**
 * A template's bag with an example's people in the space's place: what a library card draws a part
 * against, so a rota shows the faces its sample was written with and a greeting says a name.
 *
 * Only who people are is replaced, and the space's name and what it says of itself. Everything else
 * is the page's own bag, so what a part may name is unchanged.
 */
import type { Stores } from '@shared/stores/storeBag';

/** A person as an example's sample lists them. */
export interface SamplePerson {
  did: string;
  firstName?: string;
  lastName?: string;
  handle?: string;
  bio?: string;
  avatar?: string;
}

/** `bag` with `members` answering in place of one contract's own, the rest of it read through. */
function withMembers(bag: object, contract: string, members: Record<string, unknown>): PropertyDescriptorMap {
  const own = (bag as Record<string, object | undefined>)[contract];
  return {
    [contract]: {
      value: { ...own, ...members },
      enumerable: true,
      configurable: true,
      writable: true,
    },
  };
}

export function sampleBag(bag: Stores, people: readonly SamplePerson[], space?: string): Stores {
  const profiles = people.map((person) => ({
    ...person,
    name: [person.firstName, person.lastName].filter(Boolean).join(' '),
  }));
  const dids = people.map((person) => person.did);
  const own = Object.getOwnPropertyDescriptors(bag);
  return Object.create(Object.getPrototypeOf(bag) as object | null, {
    ...own,
    ...withMembers(bag, 'identity', {
      profiles,
      ownProfile: profiles[0],
      ownDids: dids.slice(0, 1),
      memberDids: dids,
    }),
    ...(space ? withMembers(bag, 'spaceSettings', { currentSpace: { id: 'sample', name: space } }) : {}),
  }) as Stores;
}
