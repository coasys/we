/**
 * One answer to who I am. The session reads who this device speaks for once (`me.person`, `ownDids`),
 * and roles, the policy, the write check and the profile cache all take it from there: the backend's
 * `PersonPort` is asked about other people's keys, and never about one of mine.
 *
 * Composed whole, as the app composes it, over an in-memory backend whose key log says this device
 * and a laptop speak for one person, who holds the garden's `admin` grant.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getEntity } from '@we/entities';
import { afterEach, describe, expect, it } from 'vitest';

import { backendFor, compose, neutralContractHost } from './support/contractHost';

const ME = 'did:test:desktop';
const LAPTOP = 'did:test:laptop';
const PERSON = 'did:test:person';
const ADA = 'did:test:ada';

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

async function boot() {
  const env = neutralContractHost.open(['/space/garden']);
  const ports = await backendFor({
    me: ME,
    persons: { [ME]: PERSON, [LAPTOP]: PERSON, [ADA]: ADA },
    spaces: [
      {
        id: 'garden',
        name: 'Garden',
        shared: true,
        members: [ADA],
        records: [
          { entity: 'Space', id: 'urn:example:space-garden', fields: { name: 'Garden' } },
          { entity: 'Role', id: 'urn:example:role-admin', fields: { slug: 'admin', name: 'Admin' } },
          { entity: 'RoleGrant', id: 'urn:example:grant', fields: { role: 'admin', agent: PERSON } },
        ],
      },
    ],
  });
  // Every key the backend is asked about, in order.
  const asked: string[] = [];
  const persons = ports.persons!;
  ports.persons = {
    personOf: (did) => {
      asked.push(did);
      return persons.personOf(did);
    },
  };
  const { host, dispose } = compose(env, ports);
  disposers.push(() => {
    dispose();
    env.close();
  });
  const stores = host.stores as unknown as {
    sessionStore: { bootState: () => string; ownDids: () => string[] };
    spaceStore: {
      myRoles: () => string[];
      canAdministerCurrentSpace: () => boolean;
      rolesLoaded: () => boolean;
      policy: () => { me: string | null; loaded: boolean };
    };
    profileStore: { personOf: (did: string) => string };
    datasetStore: { currentDataset: () => { handle: unknown } | null };
  };
  const started = Date.now();
  while (stores.sessionStore.bootState() !== 'ready') {
    if (Date.now() - started > 8000) throw new Error('the host never finished booting');
    await tick(20);
  }
  env.firstScreen.answered();
  env.firstScreen.drawn();
  while (!stores.spaceStore.rolesLoaded() || !stores.spaceStore.policy().loaded) {
    if (Date.now() - started > 8000) throw new Error('the garden’s roles never arrived');
    await tick(20);
  }
  return { stores, asked };
}

describe('one me', () => {
  it('judges roles, the policy and the write check by the session’s person, asking the backend only about others', async () => {
    const { stores, asked } = await boot();
    expect(stores.sessionStore.ownDids()).toEqual([ME, LAPTOP, PERSON]);

    expect(stores.spaceStore.myRoles()).toContain('admin');
    expect(stores.spaceStore.canAdministerCurrentSpace()).toBe(true);
    expect(stores.spaceStore.policy().me).toBe(PERSON);
    // The write check judges this as the person too: an admin may make a task state.
    const garden = stores.datasetStore.currentDataset()!.handle;
    await getEntity('TaskState').create(garden as never, { name: 'Review', slug: 'review' } as never);
    // Somebody else's key is asked about, as it should be.
    stores.profileStore.personOf(ADA);
    await tick(20);

    expect(asked).toContain(ADA);
    expect(asked.filter((did) => [ME, LAPTOP, PERSON].includes(did))).toEqual([]);
  });
});

/** Every source file under a directory, by path. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('one me, in the source', () => {
  // A second derivation of "every DID that is me", or a second copy of "my person", is how two
  // answers to "is this me" came about. The session's `ownDids` and `me.person` are the only ones.
  it('derives my DIDs and my person nowhere but the session', () => {
    const root = fileURLToPath(new URL('../src/', import.meta.url));
    const offenders = sources(root).filter((path) => /me\(\)\??\.dids \?\?|mePerson/.test(readFileSync(path, 'utf8')));
    expect(offenders.map((path) => path.slice(root.length))).toEqual([]);
  });
});
