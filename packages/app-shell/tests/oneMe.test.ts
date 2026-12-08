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

import { NO_IDENTITY_CAPABILITIES } from '@we/backend-shared';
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
    isBot: persons.isBot,
  };
  const { host, dispose } = compose(env, ports);
  disposers.push(() => {
    dispose();
    env.close();
  });
  const stores = host.stores as unknown as {
    sessionStore: { bootState: () => string; ownDids: () => string[] };
    policyStore: {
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
  while (!stores.policyStore.rolesLoaded() || !stores.policyStore.policy().loaded) {
    if (Date.now() - started > 8000) throw new Error('the garden’s roles never arrived');
    await tick(20);
  }
  return { stores, asked };
}

describe('one me', () => {
  it('judges roles, the policy and the write check by the session’s person, asking the backend only about others', async () => {
    const { stores, asked } = await boot();
    expect(stores.sessionStore.ownDids()).toEqual([ME, LAPTOP, PERSON]);

    expect(stores.policyStore.myRoles()).toContain('admin');
    expect(stores.policyStore.canAdministerCurrentSpace()).toBe(true);
    expect(stores.policyStore.policy().me).toBe(PERSON);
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

/**
 * Booted over a backend whose key log says this device speaks for a person, on a computer that could
 * sign identity changes — where the first-run question would come up for a device speaking for
 * nobody. The status answers slowly, and every read of it is counted.
 */
async function bootSigning() {
  const env = neutralContractHost.open(['/']);
  const ports = await backendFor({ me: ME, persons: { [ME]: PERSON, [LAPTOP]: PERSON } });
  const reads = { status: 0 };
  const keyLog = ports.identity!;
  const status = {
    did: PERSON,
    deviceKey: 'z6MkDesktop',
    keyId: 'd1',
    revoked: null,
    head: null,
    fork: null,
    storeBehind: null,
  };
  ports.identity = {
    ...keyLog,
    capabilities: () => ({ ...NO_IDENTITY_CAPABILITIES, keyLog: true, devices: true }),
    status: async () => {
      reads.status++;
      await tick(150);
      return status;
    },
    log: async (did: string) => ({ did, events: [], head: null, fork: null }),
    custody: async () => ({ did: PERSON, holdsMaster: false, unlock: 'passphrase', blocked: null }),
    change: async () => 'done',
  } as never;
  const firstRun: boolean[] = [];
  const { host, dispose } = compose(env, ports);
  const stores = host.stores as unknown as {
    sessionStore: { bootState: () => string };
    identityStore: {
      needsFirstRun: () => boolean;
      statusLoaded: () => boolean;
      did: () => string;
      refresh: () => Promise<void>;
    };
  };
  // Every answer it gives, from the moment the stores exist.
  const stopWatching = env.reactivity.root(() =>
    env.reactivity.effect(() => void firstRun.push(stores.identityStore.needsFirstRun())),
  );
  disposers.push(() => {
    stopWatching();
    dispose();
    env.close();
  });
  const started = Date.now();
  let readsAtReady = -1;
  while (stores.sessionStore.bootState() !== 'ready') {
    if (Date.now() - started > 8000) throw new Error('the host never finished booting');
    await tick(10);
  }
  readsAtReady = reads.status;
  env.firstScreen.answered();
  env.firstScreen.drawn();
  return { stores, reads, readsAtReady, firstRun };
}

describe('one read of who this device speaks for', () => {
  it('reads the status once before ready, the identity store drawing that read, and once per refresh after', async () => {
    const { stores, reads, readsAtReady } = await bootSigning();
    expect(readsAtReady).toBe(1);
    expect(stores.identityStore.statusLoaded()).toBe(true);
    expect(stores.identityStore.did()).toBe(PERSON);
    await tick(400);
    expect(reads.status).toBe(1);
    await stores.identityStore.refresh();
    expect(reads.status).toBe(2);
  });

  it('never asks a device that speaks for a person to make an identity, not even while its status is read', async () => {
    const { firstRun } = await bootSigning();
    await tick(1000);
    expect(firstRun.length).toBeGreaterThan(0);
    expect(firstRun.filter(Boolean)).toEqual([]);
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
