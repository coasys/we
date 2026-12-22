import type { Ad4mClient } from '@coasys/ad4m';
import type { DatasetRef } from '@we/backend-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type Answers,
  connectToFakeExecutor,
  DID,
  type WirePerspective,
  wirePerspective,
} from '../tests/support/executorSocket';
import { createAd4mDatasetLifecycle } from './lifecycleAdapter';

// ── Helpers ──────────────────────────────────────────────────────────────────

const HOLOCHAIN = { address: 'Qm-holochain', name: 'perspectiveDiffSync', params: ['uid', 'name', 'description'] };
const SERVER = { address: 'Qm-server', name: 'server-link-language', params: ['SERVER_URL', 'UID'] };
// A build from before the room was renamed UID and the bundle gained a default server.
const OLD_SERVER = {
  address: 'Qm-old-server',
  name: 'server-link-language',
  params: ['SERVER_URL', 'ROOM_ID', 'name'],
};
const UNDECLARED = { address: 'Qm-undeclared', name: 'legacy', params: null };

// Two universes' link servers: the executor reports its own, and only that one is ever offered.
const PRODUCTION = 'https://link.coasys.app';
const STAGING = 'https://link-staging.coasys.app';

type Template = { address: string; name: string; params: string[] | null };

function mockClient(templates: Template[], universeLinkServer: string | Error = PRODUCTION) {
  const known = templates.map((t) => t.address);
  const client = {
    runtime: {
      // As the executor answers: the universe it runs in, with that universe's services.
      info: vi.fn(async () => {
        if (universeLinkServer instanceof Error) throw universeLinkServer;
        return { universe: { name: 'test', linkServer: universeLinkServer } };
      }),
      // As the executor answers: each known template with its meta, leaving out one it cannot read.
      knownLinkLanguageTemplates: vi.fn(async () =>
        known.flatMap((address) => {
          const t = templates.find((x) => x.address === address);
          return t ? [{ address, name: t.name, possibleTemplateParams: t.params ?? undefined }] : [];
        }),
      ),
      addKnownLinkLanguageTemplates: vi.fn(async (addresses: string[]) => {
        known.push(...addresses);
        return known;
      }),
    },
    languages: {
      publish: vi.fn(async (_path: string, meta: { possibleTemplateParams: string[] }) => {
        templates.push({ ...SERVER, address: 'Qm-dev-server' });
        return { address: 'Qm-dev-server', possibleTemplateParams: meta.possibleTemplateParams };
      }),
      applyTemplateAndPublish: vi.fn(async (_address: string, _templateData: string) => ({ address: 'Qm-applied' })),
    },
    perspective: { all: vi.fn(async () => ['dataset-1', 'dataset-2'].map((uuid) => ({ uuid, name: 'Garden' }))) },
    neighbourhood: { publishFromPerspective: vi.fn(async () => 'neighbourhood://Qm-hood') },
  };
  return client;
}

const templateData = (client: ReturnType<typeof mockClient>) =>
  JSON.parse(client.languages.applyTemplateAndPublish.mock.calls[0][1]);

// ── Tests ────────────────────────────────────────────────────────────────────

describe('sharedIdOf', () => {
  it('names the bare id a neighbourhood URL carries, and leaves a bare id as it is', () => {
    const lifecycle = createAd4mDatasetLifecycle(mockClient([]) as unknown as Ad4mClient);
    expect(lifecycle.sharedIdOf('neighbourhood://Qm-hood')).toBe('Qm-hood');
    expect(lifecycle.sharedIdOf('Qm-hood')).toBe('Qm-hood');
  });
});

describe('sharingOptions', () => {
  it('reads an older executor that lists bare addresses, and drops anything with none', async () => {
    const client = mockClient([HOLOCHAIN]);
    client.runtime.knownLinkLanguageTemplates = vi.fn(async () => [HOLOCHAIN.address, {}, null]) as never;
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect(await lifecycle.sharingOptions?.()).toEqual([
      { id: HOLOCHAIN.address, name: HOLOCHAIN.address, kind: 'peer-to-peer' },
    ]);
  });

  it('hides an old server build when no link server is configured', async () => {
    const client = mockClient([HOLOCHAIN, OLD_SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect(await lifecycle.sharingOptions?.()).toEqual([
      { id: HOLOCHAIN.address, name: HOLOCHAIN.name, kind: 'peer-to-peer' },
    ]);
  });

  it('offers an old server build only the configured server, which is all it is offered for', async () => {
    const client = mockClient([HOLOCHAIN, OLD_SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    expect((await lifecycle.sharingOptions?.())?.find((o) => o.kind === 'server')?.servers).toEqual([
      'https://links.example.org',
    ]);
  });

  it('offers a current server build with no link server configured, the universe’s server', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect(await lifecycle.sharingOptions?.()).toEqual([
      { id: SERVER.address, name: SERVER.name, kind: 'server', servers: [PRODUCTION] },
      { id: HOLOCHAIN.address, name: HOLOCHAIN.name, kind: 'peer-to-peer' },
    ]);
  });

  it('offers a staging executor’s space only staging’s server, never production’s', async () => {
    const client = mockClient([SERVER], STAGING);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect((await lifecycle.sharingOptions?.())?.[0].servers).toEqual([STAGING]);
  });

  it('offers only the configured server when the executor’s universe cannot be read', async () => {
    const client = mockClient([SERVER], new Error('runtime.info: unknown method'));
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    expect((await lifecycle.sharingOptions?.())?.[0].servers).toEqual(['https://links.example.org']);
  });

  it('offers no server, and publishes with the language’s default, when nothing names one', async () => {
    const client = mockClient([SERVER], new Error('no runtime.info'));
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect((await lifecycle.sharingOptions?.())?.[0].servers).toEqual([]);
    await lifecycle.publish?.('dataset-1', { sharing: SERVER.address });
    expect(templateData(client)).not.toHaveProperty('SERVER_URL');
  });

  it('offers it once a link server is configured, before the peer-to-peer templates', async () => {
    // AD4M sorts known templates by address, so a peer-to-peer template can come first. It must not
    // become the default for that.
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    expect(await lifecycle.sharingOptions?.()).toEqual([
      {
        id: SERVER.address,
        name: SERVER.name,
        kind: 'server',
        servers: ['https://links.example.org', PRODUCTION],
      },
      { id: HOLOCHAIN.address, name: HOLOCHAIN.name, kind: 'peer-to-peer' },
    ]);
  });

  it('lists a configured server that is also the universe’s once, as the default', async () => {
    const client = mockClient([SERVER], STAGING);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, { linkServerUrl: STAGING });

    expect((await lifecycle.sharingOptions?.())?.[0].servers).toEqual([STAGING]);
  });

  it('does not offer a universe server that is not an http(s) address', async () => {
    const client = mockClient([SERVER], 'wss://link.example.org');
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    expect((await lifecycle.sharingOptions?.())?.[0].servers).toEqual(['https://links.example.org']);
  });

  it('does not offer a server carrying a password', async () => {
    const client = mockClient([SERVER], 'https://user:secret@link.example.org');
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect((await lifecycle.sharingOptions?.())?.[0].servers).toEqual([]);
  });

  it('lists https://x/ and https://x once', async () => {
    const client = mockClient([SERVER], 'https://links.example.org/');
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    expect((await lifecycle.sharingOptions?.())?.[0].servers).toEqual(['https://links.example.org']);
  });

  it('sends no SERVER_URL for an empty server when none is offered, as the dialog’s default submits', async () => {
    const client = mockClient([SERVER], new Error('no runtime.info'));
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await lifecycle.publish?.('dataset-1', { sharing: SERVER.address, server: '' });
    expect(templateData(client)).not.toHaveProperty('SERVER_URL');
  });

  it('keeps a template that declares no parameters', async () => {
    const client = mockClient([UNDECLARED]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect(await lifecycle.sharingOptions?.()).toHaveLength(1);
  });

  it('reads every template and its meta in one call', async () => {
    const client = mockClient([HOLOCHAIN, SERVER, UNDECLARED]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect(await lifecycle.sharingOptions?.()).toHaveLength(3);
    expect(client.runtime.knownLinkLanguageTemplates).toHaveBeenCalledTimes(1);
  });
});

describe('publish', () => {
  it('gives a Holochain template only the parameters it declares', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    await lifecycle.publish?.('dataset-1', { sharing: HOLOCHAIN.address });

    const data = templateData(client);
    expect(Object.keys(data).sort()).toEqual(['name', 'uid']);
    expect(data.name).toBe('Garden-link-language');
  });

  it('gives a server template the configured URL and a fresh room', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    await lifecycle.publish?.('dataset-1', { sharing: SERVER.address });
    await lifecycle.publish?.('dataset-2', { sharing: SERVER.address });

    const [first, second] = client.languages.applyTemplateAndPublish.mock.calls.map(
      (call) => JSON.parse(call[1]) as Record<string, string>,
    );
    expect(Object.keys(first).sort()).toEqual(['SERVER_URL', 'UID']);
    expect(first.SERVER_URL).toBe('https://links.example.org');
    expect(first.UID).not.toBe(second.UID);
  });

  it('names the universe’s server when none is configured or chosen', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await lifecycle.publish?.('dataset-1', { sharing: SERVER.address });

    const data = templateData(client);
    expect(Object.keys(data).sort()).toEqual(['SERVER_URL', 'UID']);
    expect(data.SERVER_URL).toBe(PRODUCTION);
  });

  it.each([
    ['the universe’s', PRODUCTION],
    ['staging', STAGING],
    ['a custom server', 'https://links.example.org:8443/sync'],
  ])('gives a server template the server chosen: %s', async (_name, server) => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await lifecycle.publish?.('dataset-1', { sharing: SERVER.address, server });

    expect(templateData(client).SERVER_URL).toBe(server);
  });

  it('prefers the server chosen over the configured one', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    await lifecycle.publish?.('dataset-1', { sharing: SERVER.address, server: STAGING });

    expect(templateData(client).SERVER_URL).toBe(STAGING);
  });

  it.each(['links.example.org', 'ftp://links.example.org', 'javascript:alert(1)', 'https://', 'not a url'])(
    'refuses %s as a server, publishing nothing',
    async (server) => {
      const client = mockClient([HOLOCHAIN, SERVER]);
      const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

      await expect(lifecycle.publish?.('dataset-1', { sharing: SERVER.address, server })).rejects.toThrow(
        /not an http\(s\) address/,
      );
      expect(client.languages.applyTemplateAndPublish).not.toHaveBeenCalled();
    },
  );

  it('gives a Holochain template no server, whichever was chosen', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await lifecycle.publish?.('dataset-1', { sharing: HOLOCHAIN.address, server: STAGING });

    expect(templateData(client)).not.toHaveProperty('SERVER_URL');
  });

  it('gives an old server build its room as ROOM_ID', async () => {
    const client = mockClient([HOLOCHAIN, OLD_SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    await lifecycle.publish?.('dataset-1', { sharing: OLD_SERVER.address });

    const data = templateData(client);
    expect(Object.keys(data).sort()).toEqual(['ROOM_ID', 'SERVER_URL', 'name']);
    expect(data.ROOM_ID).toMatch(/[0-9a-f-]{36}/);
  });

  it('refuses an old server build when no link server is configured', async () => {
    const client = mockClient([HOLOCHAIN, OLD_SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await expect(lifecycle.publish?.('dataset-1', { sharing: OLD_SERVER.address })).rejects.toThrow(
      /needs SERVER_URL,/,
    );
    expect(client.languages.applyTemplateAndPublish).not.toHaveBeenCalled();
  });

  it('uses the first publishable template, the server one, when none is chosen', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await lifecycle.publish?.('dataset-1', { sharing: '' });

    expect(client.languages.applyTemplateAndPublish.mock.calls[0][0]).toBe(SERVER.address);
  });

  it('gives a template declaring no parameters the uid and name it always had', async () => {
    const client = mockClient([UNDECLARED]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, {
      linkServerUrl: 'https://links.example.org',
    });

    await lifecycle.publish?.('dataset-1');

    expect(Object.keys(templateData(client)).sort()).toEqual(['name', 'uid']);
  });
});

describe('development registration', () => {
  const devOptions = (bundle: string | null) => ({
    linkServerUrl: 'https://links.example.org',
    devLinkLanguageBundle: async () => bundle,
  });

  it('publishes the local build and adds it to the known templates, once', async () => {
    const client = mockClient([HOLOCHAIN]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, devOptions('/ad4m/bundle.js'));

    const templates = await lifecycle.sharingOptions?.();
    await lifecycle.sharingOptions?.();

    expect(client.languages.publish).toHaveBeenCalledTimes(1);
    expect(client.languages.publish.mock.calls[0]).toEqual([
      '/ad4m/bundle.js',
      expect.objectContaining({ possibleTemplateParams: expect.arrayContaining(['SERVER_URL', 'UID']) }),
    ]);
    expect(client.runtime.addKnownLinkLanguageTemplates).toHaveBeenCalledWith(['Qm-dev-server']);
    expect(templates?.map((t) => t.id)).toEqual(['Qm-dev-server', HOLOCHAIN.address]);
  });

  it('does not register a build the language store holds under other parameters', async () => {
    // A repeat publish of identical bytes returns the meta stored first, whatever was sent.
    const client = mockClient([HOLOCHAIN]);
    client.languages.publish.mockResolvedValueOnce({
      address: 'Qm-stale',
      possibleTemplateParams: ['uid', 'name', 'linkServerUrl'],
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, devOptions('/ad4m/bundle.js'));

    await lifecycle.sharingOptions?.();

    expect(client.runtime.addKnownLinkLanguageTemplates).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('linkServerUrl'));
    warn.mockRestore();
  });

  it('does nothing when the node already knows a server template', async () => {
    const client = mockClient([HOLOCHAIN, SERVER]);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, devOptions('/ad4m/bundle.js'));

    await lifecycle.sharingOptions?.();

    expect(client.languages.publish).not.toHaveBeenCalled();
  });

  it('does nothing without a bundle or without a link server', async () => {
    const noBundle = mockClient([HOLOCHAIN]);
    await createAd4mDatasetLifecycle(noBundle as unknown as Ad4mClient, devOptions(null)).sharingOptions?.();

    const noServer = mockClient([HOLOCHAIN]);
    await createAd4mDatasetLifecycle(noServer as unknown as Ad4mClient, {
      devLinkLanguageBundle: async () => '/ad4m/bundle.js',
    }).sharingOptions?.();

    expect(noBundle.languages.publish).not.toHaveBeenCalled();
    expect(noServer.languages.publish).not.toHaveBeenCalled();
  });

  it('still lists templates when registration fails, and tries again next time', async () => {
    const client = mockClient([HOLOCHAIN]);
    client.languages.publish.mockRejectedValueOnce(new Error('agent locked'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, devOptions('/ad4m/bundle.js'));

    expect(await lifecycle.sharingOptions?.()).toHaveLength(1);
    await lifecycle.sharingOptions?.();

    expect(client.languages.publish).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('datasets over the SDK’s perspective list', () => {
  const open: Ad4mClient[] = [];
  afterEach(() => open.splice(0).forEach((client) => client.close()));

  type Executor = ReturnType<typeof connectToFakeExecutor>;

  function connect(answers: Answers = {}) {
    const executor = connectToFakeExecutor(
      [wirePerspective('a', 'Alpha'), wirePerspective('b', 'Beta'), wirePerspective('peer', 'Agent perspective of x')],
      answers,
    );
    open.push(executor.client);
    return { executor, lifecycle: createAd4mDatasetLifecycle(executor.client) };
  }

  /** Changes the adapter announced, in the order it announced them. */
  function recorder() {
    const heard: string[][] = [];
    const say = (change: string) => (ref: DatasetRef) =>
      heard.push([change, ref.id, ref.name, ...(ref.sharedUri ? [ref.sharedUri] : [])]);
    return {
      heard,
      handlers: {
        onAdded: say('added'),
        onUpdated: say('updated'),
        onRemoved: (id: string) => heard.push(['removed', id]),
      },
    };
  }

  /** Long enough for an event to be heard and everything it starts to finish. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  /**
   * A `perspective.all` live query the test drives by hand, shaped as the SDK's own handle:
   * `getSnapshot`, `subscribe` (which answers at once, as the SDK does once loaded) and `then`
   * resolving to the snapshot — the same object `list` awaits.
   */
  function liveList(initial: unknown[] | undefined) {
    const listeners = new Set<(snapshot: { value: unknown }) => void>();
    const snapshot = { value: initial as unknown };
    return {
      getSnapshot: () => snapshot,
      subscribe: (cb: (s: { value: unknown }) => void) => {
        listeners.add(cb);
        cb(snapshot);
        return () => listeners.delete(cb);
      },
      then: (resolve: (v: unknown) => unknown) => void Promise.resolve().then(() => resolve(snapshot.value)),
      emit: (next: unknown[]) => {
        snapshot.value = next;
        for (const cb of [...listeners]) cb(snapshot);
      },
    };
  }

  /** A wire perspective with the one call `list`'s store-format check makes of it. */
  const queryable = (p: WirePerspective) => ({ ...p, querySparql: async () => '[]' });

  /** Timers the adapter asks for whose callbacks the test fires itself, in order asked. */
  const manualTimers = () => {
    const pending: (() => void)[] = [];
    return {
      pending,
      timers: {
        setTimeout: (fn: () => void, _ms: number) => (pending.push(fn), pending.length),
        clearTimeout: () => {},
      },
      fire: () => pending.splice(0).forEach((fn) => fn()),
    };
  };

  it('lists the SDK’s perspectives without the executor’s own, asking once and keeping one handle each', async () => {
    const { executor, lifecycle } = connect();

    const first = await lifecycle.list();
    const again = await lifecycle.list();
    const got = await lifecycle.get('a');

    expect(first.map((d) => d.id)).toEqual(['a', 'b']);
    expect(again[0].handle).toBe(first[0].handle);
    expect(got?.handle).toBe(first[0].handle);
    expect(await lifecycle.get('nowhere')).toBeNull();
    expect(executor.count('perspective.all')).toBe(1);
    expect(executor.count('perspective.get')).toBe(0);
  });

  it("leaves out a hosted user's perspective on an operator's node, and keeps its own and unowned ones", async () => {
    const executor = connectToFakeExecutor([
      { ...wirePerspective('mine', 'Mine'), owners: [DID] },
      { ...wirePerspective('legacy', 'Legacy'), owners: [] },
      { ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] },
    ]);
    open.push(executor.client);
    const lifecycle = createAd4mDatasetLifecycle(executor.client);

    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine', 'legacy']);
  });

  it('asks the agent DID again after a failed read rather than caching it as "unknown"', async () => {
    let reads = 0;
    const executor = connectToFakeExecutor(
      [
        { ...wirePerspective('mine', 'Mine'), owners: [DID] },
        { ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] },
      ],
      {
        'agent.get': () => {
          reads++;
          if (reads === 1) throw new Error('agent locked');
          return { did: DID, perspective: { links: [] } };
        },
      },
    );
    open.push(executor.client);
    const lifecycle = createAd4mDatasetLifecycle(executor.client);

    // The failed read hides nothing rather than the wrong thing.
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine', 'hosted']);
    // And the next list asks again: the answered DID then filters as it should.
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine']);
  });

  it("announces nothing for a hosted user's perspective once the agent DID lands", async () => {
    const executor = connectToFakeExecutor([
      { ...wirePerspective('mine', 'Mine'), owners: [DID] },
      { ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] },
    ]);
    open.push(executor.client);
    const lifecycle = createAd4mDatasetLifecycle(executor.client);
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);
    await settle();

    // The baseline is compared only once the owners filter can run, so 'hosted' was never seeded
    // and its executor-side removal is no event of ours either.
    expect(heard).toEqual([]);
    executor.announceRemoval('hosted');
    await settle();
    expect(heard).toEqual([]);
    executor.announceRemoval('mine');
    await settle();
    expect(heard).toEqual([['removed', 'mine']]);
  });

  it('announces what is added, changed and removed, with the list showing it and nothing read again', async () => {
    const { executor, lifecycle } = connect();
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);
    const [alpha] = await lifecycle.list();

    executor.announce('perspective-added', wirePerspective('c', 'Gamma'));
    executor.announce('perspective-updated', wirePerspective('a', 'Alpha, renamed'));
    executor.announce('perspective-updated', wirePerspective('a', 'Alpha, renamed', 'neighbourhood://Qm-a'));
    executor.announceRemoval('b');
    await settle();

    expect(heard).toEqual([
      ['added', 'c', 'Gamma'],
      ['updated', 'a', 'Alpha, renamed'],
      ['updated', 'a', 'Alpha, renamed', 'neighbourhood://Qm-a'],
      ['removed', 'b'],
    ]);
    expect((alpha.handle as { name: string }).name).toBe('Alpha, renamed');
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['a', 'c']);
    expect(executor.count('perspective.all')).toBe(1);
  });

  it('announces nothing for an event that changes nothing a dataset shows', async () => {
    const { executor, lifecycle } = connect();
    await lifecycle.list();
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);

    executor.announce('perspective-updated', wirePerspective('a', 'Alpha'));
    // The executor's own perspectives are no datasets, whatever happens to them.
    executor.announce('perspective-added', wirePerspective('peer-2', 'Agent perspective of y'));
    executor.announce('perspective-updated', wirePerspective('peer-2', 'Agent perspective of z'));
    executor.announceRemoval('peer');
    await settle();

    expect(heard).toEqual([]);
  });

  it('announces a change of sync state, naming the new one', async () => {
    const { executor, lifecycle } = connect();
    expect((await lifecycle.get('b'))?.syncState).toBe('local');
    const updated: DatasetRef[] = [];
    lifecycle.subscribe({ onUpdated: (ref) => updated.push(ref) });

    for (const state of [
      'NEIGHBOURHOOD_CREATION_INITIATED',
      'LINK_LANGUAGE_INSTALLED_BUT_NOT_SYNCED',
      'SYNCED',
      'LINK_LANGUAGE_FAILED_TO_INSTALL',
    ]) {
      executor.announce('perspective-updated', { ...wirePerspective('b', 'Beta'), state });
    }
    await settle();

    expect(updated.map((ref) => [ref.id, ref.syncState])).toEqual([
      ['b', 'creating'],
      ['b', 'syncing'],
      ['b', 'synced'],
      ['b', 'failed'],
    ]);
  });

  it('reads a dataset’s status and its sync language’s log from the executor', async () => {
    const status = {
      uuid: 'a',
      state: 'NEIGHBOURHOOD_JOIN_INITIATED',
      sync: { lastAt: 1000 },
      outbound: { queuedDiffs: 2, queuedBytes: 300, parkedDiffs: 0 },
      inbound: { lastDiffAt: 900 },
      store: { links: 9, sharedLinks: 7, linksAdded: 5, linksRemoved: 1 },
      sharedWith: 1,
    };
    const log = { lines: [{ seq: 4, at: 2000, level: 'warn', text: 'slow pull' }], next: 4, dropped: true };
    const asked: Record<string, unknown>[] = [];
    const { lifecycle } = connect({
      'perspective.status': () => status,
      'perspective.languageLog': (params) => (asked.push(params), log),
    });

    const { uuid: _uuid, ...rest } = status;
    expect(await lifecycle.status!('a')).toEqual({ ...rest, id: 'a', state: 'joining' });
    expect(await lifecycle.languageLog!('a', { after: 3, minLevel: 'warn' })).toEqual(log);
    expect(asked).toEqual([expect.objectContaining({ uuid: 'a', after: 3, minLevel: 'warn' })]);
  });

  it('reads a refused sync log as null, and passes any other failure on', async () => {
    const refusal = (status: number) => Object.assign(new Error(`RPC error ${status}`), { status });
    let fails = refusal(404);
    const { lifecycle } = connect({
      'perspective.languageLog': () => {
        throw fails;
      },
    });

    expect(await lifecycle.languageLog!('a')).toBeNull();
    fails = refusal(403);
    expect(await lifecycle.languageLog!('a')).toBeNull();
    fails = refusal(500);
    await expect(lifecycle.languageLog!('a')).rejects.toThrow('RPC error 500');
  });

  it('announces a rename into or out of the executor’s own as a removal or an addition', async () => {
    const { executor, lifecycle } = connect();
    await lifecycle.list();
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);

    executor.announce('perspective-updated', wirePerspective('a', 'Agent perspective of a'));
    executor.announce('perspective-updated', wirePerspective('peer', 'Garden'));
    await settle();

    expect(heard).toEqual([
      ['removed', 'a'],
      ['added', 'peer', 'Garden'],
    ]);
  });

  it('announces what changed while the connection was down, once it is back', async () => {
    const { executor, lifecycle } = connect();
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);
    await lifecycle.list();

    executor.dropConnection();
    // No events: there is no socket to send them on.
    executor.perspectives.set('a', wirePerspective('a', 'Alpha, renamed'));
    executor.perspectives.delete('b');
    executor.perspectives.set('c', wirePerspective('c', 'Gamma'));

    await vi.waitFor(
      () =>
        expect(heard).toEqual([
          ['removed', 'b'],
          ['updated', 'a', 'Alpha, renamed'],
          ['added', 'c', 'Gamma'],
        ]),
      { timeout: 3000 },
    );
    expect(executor.count('perspective.all')).toBe(2);
  });

  // The answer to the first read is sent before the event. The SDK reads again when an event
  // overtakes an answer, so `list` gets the list with the change, and no event repeats it.
  it.each([
    {
      change: 'a removal',
      happen: (executor: Executor) => executor.announceRemoval('b'),
      listed: ['a'],
    },
    {
      change: 'an addition',
      happen: (executor: Executor) => executor.announce('perspective-added', wirePerspective('c', 'Gamma')),
      listed: ['a', 'b', 'c'],
    },
  ])(
    'lists $change that lands while the first list is being read, and announces nothing more',
    async ({ happen, listed }) => {
      let first = true;
      const { executor, lifecycle } = connect({
        'perspective.all': () => {
          const answer = [...executor.perspectives.values()];
          if (first) queueMicrotask(() => happen(executor));
          first = false;
          return answer;
        },
      });
      const { heard, handlers } = recorder();
      lifecycle.subscribe(handlers);

      expect((await lifecycle.list()).map((d) => d.id)).toEqual(listed);
      await settle();

      expect(heard).toEqual([]);
    },
  );

  it('announces the first list read after a failed first read in full, then goes on following it', async () => {
    let refusals = 1;
    const { executor, lifecycle } = connect({
      'perspective.all': () => {
        if (refusals-- > 0) throw new Error('busy');
        return [...executor.perspectives.values()];
      },
    });
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);
    await settle();

    // The shell's own `list` failed too and published nothing: every dataset is new to it.
    expect(heard).toEqual([
      ['added', 'a', 'Alpha'],
      ['added', 'b', 'Beta'],
    ]);

    executor.announceRemoval('b');
    await settle();

    expect(heard.at(-1)).toEqual(['removed', 'b']);
  });

  it.each(['before', 'after'])('announces nothing once released, %s the first list is read', async (when) => {
    const { executor, lifecycle } = connect();
    const { heard, handlers } = recorder();
    const release = lifecycle.subscribe(handlers);
    if (when === 'after') await lifecycle.list();

    release();
    await lifecycle.list();
    executor.announce('perspective-added', wirePerspective('c'));
    executor.announceRemoval('b');
    await settle();

    expect(heard).toEqual([]);
  });

  it('tells a caller holding a stale list when the retried DID read filters a returned ref out', async () => {
    let reads = 0;
    const executor = connectToFakeExecutor(
      [
        { ...wirePerspective('mine', 'Mine'), owners: [DID] },
        { ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] },
      ],
      {
        'agent.get': () => {
          reads++;
          if (reads === 1) throw new Error('agent locked');
          return { did: DID, perspective: { links: [] } };
        },
      },
    );
    open.push(executor.client);
    const lifecycle = createAd4mDatasetLifecycle(executor.client);

    // The failed DID read hides nothing: the caller got 'hosted' as its own dataset and keeps it.
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine', 'hosted']);

    // The retry then names the agent: what the caller keeps is a hosted user's, and as far as the
    // caller knows it left — a removal has to be announced, since no compare can have made it.
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);
    await settle();

    expect(heard).toEqual([['removed', 'hosted']]);
  });

  it('re-filters an open subscription when a later list answers the DID its first read failed to', async () => {
    let reads = 0;
    const executor = connectToFakeExecutor(
      [
        { ...wirePerspective('mine', 'Mine'), owners: [DID] },
        { ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] },
      ],
      {
        'agent.get': () => {
          reads++;
          if (reads === 1) throw new Error('agent locked');
          return { did: DID, perspective: { links: [] } };
        },
      },
    );
    open.push(executor.client);
    const lifecycle = createAd4mDatasetLifecycle(executor.client);
    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);
    await settle();

    // The failed read hid nothing, so 'hosted' was shown. A `list` then retries the DID read and
    // answers it: the subscription hears the removal then, not on the next perspective snapshot.
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine']);
    await settle();

    expect(heard).toEqual([['removed', 'hosted']]);
  });

  it('asks the agent DID again after an answer that held none yet', async () => {
    // The agent is still being made on the first read: a DID-less answer, not an error — and not
    // "no DID" either, so the read is retried rather than left unfiltered for good.
    const me = vi.fn().mockResolvedValueOnce({ did: null }).mockResolvedValue({ did: DID });
    const mine = queryable({ ...wirePerspective('mine', 'Mine'), owners: [DID] });
    const hosted = queryable({ ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] });
    const live = liveList([mine, hosted]);
    const client = {
      agent: { me },
      perspective: { all: () => live },
    };
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    // An unanswered DID filters nothing rather than the wrong thing.
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine', 'hosted']);
    // A DID-less answer did not close the read: the next list asks again and now filters.
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine']);
    expect(me).toHaveBeenCalledTimes(2);
  });

  it('announces a filtered returned ref to every open subscription, not only the first to reconcile', async () => {
    let reads = 0;
    const executor = connectToFakeExecutor(
      [
        { ...wirePerspective('mine', 'Mine'), owners: [DID] },
        { ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] },
      ],
      {
        'agent.get': () => {
          reads++;
          if (reads === 1) throw new Error('agent locked');
          return { did: DID, perspective: { links: [] } };
        },
      },
    );
    open.push(executor.client);
    const lifecycle = createAd4mDatasetLifecycle(executor.client);

    // 'hosted' went out in this answer and stays held — each subscription owes its caller its removal.
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine', 'hosted']);
    const a = recorder();
    const b = recorder();
    lifecycle.subscribe(a.handlers);
    lifecycle.subscribe(b.handlers);
    await settle();

    expect(a.heard).toEqual([['removed', 'hosted']]);
    expect(b.heard).toEqual([['removed', 'hosted']]);
  });

  it('stops replaying the queued changes once a handler releases the subscription', async () => {
    const { timers, fire } = manualTimers();
    const live = liveList([queryable(wirePerspective('a', 'Alpha'))]);
    const client = {
      // The DID never answers, so comparisons wait on the deadline the injected timers run.
      agent: { me: () => new Promise(() => {}) },
      perspective: { all: () => live },
    };
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, { timers });

    const heard: string[] = [];
    const release = lifecycle.subscribe({
      onAdded: (ref: DatasetRef) => {
        heard.push(`added ${ref.id}`);
        if (ref.id === 'b') release();
      },
      onRemoved: (id: string) => heard.push(`removed ${id}`),
    });
    // Heard while the DID wait is out, queued: 'b' is announced on replay, the handler lets go of
    // its own event on the stack, and 'c' is never announced.
    live.emit([wirePerspective('a', 'Alpha'), wirePerspective('b', 'Beta')]);
    live.emit([wirePerspective('a', 'Alpha'), wirePerspective('b', 'Beta'), wirePerspective('c', 'Gamma')]);
    fire();
    await settle();

    expect(heard).toEqual(['added b']);
  });

  it('publishes unfiltered once the DID wait runs out, and reconciles once the DID lands', async () => {
    let answer!: (agent: { did: string }) => void;
    const { timers, fire } = manualTimers();
    const mine = queryable({ ...wirePerspective('mine', 'Mine'), owners: [DID] });
    const hosted = queryable({ ...wirePerspective('hosted', 'Somebody else'), owners: ['did:key:zHostedUser'] });
    const live = liveList([mine, hosted]);
    const client = {
      agent: { me: () => new Promise<{ did: string }>((res) => (answer = res)) },
      perspective: { all: () => live },
    };
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient, { timers });

    const { heard, handlers } = recorder();
    lifecycle.subscribe(handlers);
    const listing = lifecycle.list();
    await settle();

    // The identity answer is still out: nothing announced, and the list is still waiting.
    expect(heard).toEqual([]);
    expect(await Promise.race([listing.then(() => 'listed'), Promise.resolve('waiting')])).toBe('waiting');

    // Past the deadline the unfiltered view stands: the list answers with both, and the live list
    // announces a hosted user's dataset as it comes — the filter cannot run until the DID lands.
    fire();
    expect((await listing).map((d) => d.id)).toEqual(['mine', 'hosted']);
    const another = queryable({ ...wirePerspective('another', 'Another'), owners: ['did:key:zHostedUser'] });
    live.emit([mine, hosted, another]);
    await settle();
    expect(heard).toEqual([['added', 'another', 'Another']]);

    // Once the DID lands the filter runs over what was shown: the hosted users' go, announced
    // removed, and reads filter again.
    answer({ did: DID });
    await settle();
    expect(heard).toEqual([
      ['added', 'another', 'Another'],
      ['removed', 'hosted'],
      ['removed', 'another'],
    ]);
    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['mine']);
  });

  it('lists a dataset no event announced, once the connection has dropped', async () => {
    const { executor, lifecycle } = connect();
    await lifecycle.list();

    executor.perspectives.set('j', wirePerspective('j', 'Joined, unannounced'));
    executor.dropConnection();

    expect((await lifecycle.list()).map((d) => d.id)).toEqual(['a', 'b', 'j']);
  });

  it('shows a published dataset’s shared address on the same handle from the next read', async () => {
    const { executor, lifecycle } = connect({
      'runtime.linkLanguageTemplates': () => [
        { address: HOLOCHAIN.address, name: HOLOCHAIN.name, possibleTemplateParams: HOLOCHAIN.params },
      ],
      'language.applyTemplate': () => ({ address: 'Qm-applied' }),
      // The reply is only the address: no handle comes with it, and no event is sent here.
      'neighbourhood.publish': ({ perspectiveUuid }) => {
        executor.perspectives.set(perspectiveUuid, wirePerspective('a', 'Alpha', 'neighbourhood://Qm-hood'));
        return 'neighbourhood://Qm-hood';
      },
    });
    const before = await lifecycle.get('a');

    await lifecycle.publish?.('a', { sharing: HOLOCHAIN.address });
    const after = await lifecycle.get('a');

    expect(after).toMatchObject({ sharedUri: 'neighbourhood://Qm-hood', sharedId: 'Qm-hood' });
    expect(after?.handle).toBe(before?.handle);
  });

  it('answers a join with the handle the list holds', async () => {
    const joined = wirePerspective('j', 'neighbourhood://Qm-j', 'neighbourhood://Qm-j');
    const { executor, lifecycle } = connect({ 'neighbourhood.join': () => joined });
    await lifecycle.list();
    executor.perspectives.set('j', joined);

    const ref = await lifecycle.join!('Qm-j');

    expect(ref).toMatchObject({ id: 'j', sharedId: 'Qm-j' });
    expect((await lifecycle.list()).find((d) => d.id === 'j')?.handle).toBe(ref.handle);
    expect(executor.count('perspective.all')).toBe(1);
  });
});

/**
 * A join returns before the neighbourhood has synced (coasys/ad4m#1466): the perspective holds none
 * of its data until the executor reports `SYNCED`, so anything reading it must wait for that.
 */
describe('whenSynced', () => {
  function syncClient(states: string[]) {
    const listeners = new Set<(event: { perspectiveUuid: string; state: string }) => void>();
    const client = {
      on: vi.fn((type: string, cb: (event: never) => void, filter?: { perspective?: string }) => {
        expect(type).toBe('sync-state-change');
        expect(filter?.perspective).toBe('hood');
        const listener = cb as (event: { perspectiveUuid: string; state: string }) => void;
        listeners.add(listener);
        return () => listeners.delete(listener);
      }),
      perspective: { byUUID: vi.fn(async (uuid: string) => ({ uuid, name: 'Hood', state: states.shift() })) },
    };
    const emit = (state: string) => {
      for (const l of [...listeners]) l({ perspectiveUuid: 'hood', state });
    };
    return { client, listeners, emit };
  }

  const settled = async (p: Promise<unknown>) =>
    Promise.race([
      p.then(
        () => 'resolved',
        () => 'rejected',
      ),
      new Promise((r) => setTimeout(() => r('pending'), 10)),
    ]);

  it('resolves at once for a dataset that has already synced, and stops listening', async () => {
    const { client, listeners } = syncClient(['SYNCED']);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await expect(lifecycle.whenSynced!('hood')).resolves.toBeUndefined();
    expect(listeners.size).toBe(0);
  });

  it('resolves at once for a dataset that is not shared', async () => {
    const { client } = syncClient(['PRIVATE']);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await expect(lifecycle.whenSynced!('hood')).resolves.toBeUndefined();
  });

  it('waits through the join states until the dataset syncs', async () => {
    const { client, listeners, emit } = syncClient(['NEIGHBOURHOOD_JOIN_INITIATED']);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    const synced = lifecycle.whenSynced!('hood');
    expect(await settled(synced)).toBe('pending');
    emit('LINK_LANGUAGE_INSTALLED_BUT_NOT_SYNCED');
    expect(await settled(synced)).toBe('pending');
    emit('SYNCED');

    expect(await settled(synced)).toBe('resolved');
    expect(listeners.size).toBe(0);
  });

  it('hears a change that lands while the current state is being read', async () => {
    // Listening starts before the read, so a SYNCED sent meanwhile is not lost behind a stale answer.
    const { client, emit } = syncClient([]);
    client.perspective.byUUID.mockImplementationOnce(async (uuid: string) => {
      emit('SYNCED');
      return { uuid, name: 'Hood', state: 'LINK_LANGUAGE_INSTALLED_BUT_NOT_SYNCED' };
    });
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    expect(await settled(lifecycle.whenSynced!('hood'))).toBe('resolved');
  });

  it('fails, saying why, when the link language cannot be installed', async () => {
    const { client, listeners, emit } = syncClient(['NEIGHBOURHOOD_JOIN_INITIATED']);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    const synced = lifecycle.whenSynced!('hood');
    emit('LINK_LANGUAGE_FAILED_TO_INSTALL');

    await expect(synced).rejects.toThrow(/sync language/);
    expect(listeners.size).toBe(0);
  });

  it('fails for a dataset that is not there', async () => {
    const { client } = syncClient([]);
    client.perspective.byUUID.mockResolvedValueOnce(null as never);
    const lifecycle = createAd4mDatasetLifecycle(client as unknown as Ad4mClient);

    await expect(lifecycle.whenSynced!('hood')).rejects.toThrow(/hood/);
  });
});
