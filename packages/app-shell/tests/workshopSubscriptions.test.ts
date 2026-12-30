/**
 * What WE's stores ask the backend to follow, counted where the in-memory backend opens each live
 * read: at boot in a space shown with the Workshop template, when another space comes on screen, and
 * what is read again when a channel is opened and its read marker moves.
 *
 * Two numbers per read. **Readers** are the live views the stores asked the backend's pool for:
 * without the pool, each would be a subscription of its own. **Subscriptions** are what the pool
 * opened at the backend, one per distinct question. A boot that asks more of either than the bounds
 * here fails, so a store that starts following something new, or stops sharing a question, is a
 * change somebody sees.
 *
 * The template's own `$query` reads are not counted: they share these subscriptions where they ask
 * the same question, and are opened by the renderer, which this composition does not mount.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { getEntity, getRegisteredEntityNames } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { backendFor, compose, type ContractWorld, type Host, neutralContractHost } from './support/contractHost';

const ME = 'did:example:me';
const marker = (id: string, node: string, space: string) => ({
  entity: 'ReadMarker',
  id: `urn:example:read-${id}`,
  fields: { nodeId: node, spaceUuid: space, lastReadAt: '2026-11-01T10:00:00.000Z' },
});
const channel = (id: string) => ({ entity: 'CollectionBlock', id, fields: { kind: 'channel', name: id } });

/** Two spaces, each with channels this person has read, a theme each, and their own records at home. */
const WORLD: ContractWorld = {
  me: ME,
  followSpaceTemplates: true,
  spaces: [
    {
      id: 'garden',
      name: 'Garden',
      records: [
        {
          entity: 'Space',
          id: 'urn:example:space-garden',
          fields: { name: 'Garden', defaultTemplateId: 'workshop' },
        },
        channel('urn:example:garden-a'),
        channel('urn:example:garden-b'),
        { entity: 'Theme', id: 'urn:example:theme-moss', fields: { name: 'Moss', slug: 'moss' } },
      ],
    },
    {
      id: 'orchard',
      name: 'Orchard',
      records: [
        {
          entity: 'Space',
          id: 'urn:example:space-orchard',
          fields: { name: 'Orchard', defaultTemplateId: 'workshop' },
        },
        channel('urn:example:orchard-a'),
        channel('urn:example:orchard-b'),
      ],
    },
  ],
  own: [
    marker('g1', 'urn:example:garden-a', 'garden'),
    marker('g2', 'urn:example:garden-b', 'garden'),
    marker('o1', 'urn:example:orchard-a', 'orchard'),
    marker('o2', 'urn:example:orchard-b', 'orchard'),
    { entity: 'MutedAgent', id: 'urn:example:muted', fields: { did: 'did:example:loud' } },
    { entity: 'SpacePreference', id: 'urn:example:pref-garden', fields: { spaceUuid: 'garden' } },
    { entity: 'Theme', id: 'urn:example:theme-dusk', fields: { name: 'Dusk', slug: 'dusk' } },
  ],
};

type Ports = ReturnType<typeof createInMemoryBackendPorts>;
type Counts = Record<string, number>;

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
/** Long enough for every follow a change wakes to have opened and answered. */
const settle = () => tick(150);

const open: { dispose: () => void }[] = [];
afterEach(async () => {
  for (const each of open.splice(0)) each.dispose();
  vi.restoreAllMocks();
  await tick(20);
});

/** The live reads open now, by entity, and every read of rows since `reset`, by entity. */
function meter(ports: Ports) {
  const subscriptions: Counts = {};
  const readers: Counts = {};
  const reads: Counts = {};
  const rows: Counts = {};
  const bump = (into: Counts, key: string, by = 1) => (into[key] = (into[key] ?? 0) + by);
  const counted = <Q extends { dispose: () => void }>(live: Q, into: Counts, key: string): Q => {
    let gone = false;
    const dispose = live.dispose.bind(live);
    bump(into, key);
    return Object.assign(live, {
      dispose: () => {
        if (!gone) bump(into, key, -1);
        gone = true;
        dispose();
      },
    });
  };
  for (const name of getRegisteredEntityNames()) {
    const cls = getEntity(name) as unknown as {
      query: (...a: unknown[]) => { dispose: () => void };
      read?: (...a: unknown[]) => unknown[];
    };
    const query = cls.query.bind(cls);
    // Only the pool calls a class's own `query`: each call is a subscription at the backend.
    vi.spyOn(cls, 'query').mockImplementation((...args) => counted(query(...args), subscriptions, name));
    if (typeof cls.read === 'function') {
      const read = cls.read.bind(cls);
      vi.spyOn(cls, 'read').mockImplementation((...args) => {
        const found = read(...args);
        bump(reads, name);
        bump(rows, name, found.length);
        return found;
      });
    }
  }
  const viewOf = ports.livePool.query.bind(ports.livePool);
  vi.spyOn(ports.livePool, 'query').mockImplementation((raw, entities, dataset, options) =>
    counted(viewOf(raw, entities, dataset, options), readers, [...entities].sort().join('+')),
  );
  const live = (counts: Counts) =>
    Object.fromEntries(
      Object.entries(counts)
        .filter(([, n]) => n > 0)
        .sort(),
    );
  const total = (counts: Counts) => Object.values(counts).reduce((sum, n) => sum + Math.max(n, 0), 0);
  return {
    now: () => ({
      subscriptions: live(subscriptions),
      readers: live(readers),
      totalSubscriptions: total(subscriptions),
      totalReaders: total(readers),
    }),
    reads: () => ({ reads: live(reads), rows: live(rows) }),
    reset: () => {
      for (const key of Object.keys(reads)) delete reads[key];
      for (const key of Object.keys(rows)) delete rows[key];
    },
  };
}

async function boot(): Promise<{ host: Host; ports: Ports; count: ReturnType<typeof meter> }> {
  const ports = await backendFor(WORLD);
  const count = meter(ports);
  const env = neutralContractHost.open(['/space/garden']);
  const composed = compose(env, ports);
  open.push(composed, { dispose: () => env.close() });
  const { host } = composed;
  const session = host.stores.sessionStore as unknown as { bootState: () => string };
  await vi.waitFor(() => expect(session.bootState()).toBe('ready'), { timeout: 8000 });
  env.firstScreen.answered();
  env.firstScreen.drawn();
  await settle();
  return { host, ports, count };
}

const RECORD = process.env.WE_RECORD_SUBSCRIPTIONS === '1';

describe('what the stores follow on the Workshop', () => {
  it('stays within its bounds at boot, on another space, and on opening a channel', async () => {
    const { host, count } = await boot();
    const spaceStore = host.stores.spaceStore as unknown as {
      markRead: (node: string) => Promise<void>;
      readMarkers: () => { nodeId: string }[];
    };
    const navigation = host.bag.navigation as unknown as { navigateToSpace: (id: string) => Promise<void> };
    const atBoot = { ...count.now(), ...count.reads() };
    count.reset();

    await navigation.navigateToSpace('orchard');
    await settle();
    const onAnotherSpace = { ...count.now(), ...count.reads() };
    const markersShown = host.untrack(() => spaceStore.readMarkers().map((m) => m.nodeId)).sort();

    count.reset();
    await spaceStore.markRead('urn:example:orchard-a');
    await settle();
    const onMarkRead = { ...count.now(), ...count.reads() };

    if (RECORD) console.log(JSON.stringify({ atBoot, onAnotherSpace, onMarkRead }, null, 2));

    // The markers held are the space on screen's.
    expect(markersShown).toEqual(['urn:example:orchard-a', 'urn:example:orchard-b']);

    // Every reader asking a question another already asks shares its subscription.
    for (const at of [atBoot, onAnotherSpace]) expect(at.totalSubscriptions).toBeLessThanOrEqual(at.totalReaders);
    // 16: the roles are three live reads (roles, grants and the revocations taking grants back), so a
    // role taken away by another member is taken away here at once.
    expect(atBoot.totalSubscriptions).toBeLessThanOrEqual(16);
    expect(onAnotherSpace.totalSubscriptions).toBeLessThanOrEqual(16);
    // The person's own records at home: the space on screen's markers, the mute list and the space
    // preferences, one subscription each.
    expect(atBoot.subscriptions.ReadMarker).toBe(1);
    expect(atBoot.subscriptions.MutedAgent).toBe(1);
    expect(atBoot.subscriptions.SpacePreference).toBe(1);
    /*
      A channel opened re-reads the markers of the space on screen, not every space's: the operation
      finds the one marker it moves (once as it is drawn, once as it runs), and the follow reads the
      orchard's two again — four rows, where every space's would be six.
    */
    expect(onMarkRead.reads.ReadMarker).toBeLessThanOrEqual(3);
    expect(onMarkRead.rows.ReadMarker).toBeLessThanOrEqual(4);
  }, 20000);

  it('follows the spaces held for the holarchy only once something reads it', async () => {
    const { host, count } = await boot();
    const spaceStore = host.stores.spaceStore as unknown as { spacesInside: (id: string) => string[] };
    const before = count.now();

    host.untrack(() => spaceStore.spacesInside('garden'));
    await settle();
    const after = count.now();

    // One read of each held space's own records (garden and orchard), and nothing else new.
    expect(after.readers.Space - before.readers.Space).toBe(2);
    expect(after.totalSubscriptions - before.totalSubscriptions).toBeGreaterThan(0);
    expect(after.totalSubscriptions - before.totalSubscriptions).toBeLessThanOrEqual(2);
  }, 20000);
});
