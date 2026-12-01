/**
 * Every live read in a composition goes through the backend's one pool: the stores' reads through
 * the entity stand-ins, a template's `$query` through the renderer's bindings, the navigation read
 * of the space on screen, the spaces list's part for it and the vocabulary's read of its order — one
 * question, `spaceRowQuery`, so one subscription. Composed as the app composes them, on the in-memory backend, with the
 * backend's own subscriptions counted where it opens them: the class's `query`, which only the pool
 * calls.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { type QueryOptions, routeQuery } from '@we/backend-shared';
import { boundLivePool, createPredictions, getEntity, Space } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { followLive } from '../src/shared/followLive';
import { withPredictedReads } from '../src/shared/predictedBindings';
import { spaceRowQuery } from '../src/shared/spaceSync';
import { backendFor, compose, type ContractWorld, type Host, neutralContractHost } from './support/contractHost';

const WORLD: ContractWorld = {
  me: 'did:me',
  spaces: [
    { id: 'garden', name: 'Garden', records: [{ entity: 'Space', id: 'space-garden', fields: { name: 'Garden' } }] },
  ],
};

/** What the navigation read and the spaces list ask of the space on screen. */
const SPACE_ROW = spaceRowQuery({ id: 'garden' });

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

type Ports = ReturnType<typeof createInMemoryBackendPorts>;
const open: { dispose: () => void }[] = [];
afterEach(async () => {
  for (const each of open.splice(0)) each.dispose();
  vi.restoreAllMocks();
  await tick(20);
});

/** Compose the stores on `ports`, booted, with the space on screen. */
async function boot(ports: Ports): Promise<{ host: Host; env: ReturnType<typeof neutralContractHost.open> }> {
  const env = neutralContractHost.open(['/space/garden']);
  const composed = compose(env, ports);
  open.push(composed);
  const { host } = composed;
  const session = host.stores.sessionStore as unknown as { bootState: () => string };
  await vi.waitFor(() => expect(session.bootState()).toBe('ready'), { timeout: 8000 });
  env.firstScreen.answered();
  env.firstScreen.drawn();
  return { host, env };
}

const currentSpace = (host: Host) =>
  host.untrack(() => (host.bag.spaceSettings.currentSpace as () => { name?: string } | null)());

/** The reads the backend opened for `Space` asking about the garden. */
const gardenOpens = (opens: ReturnType<typeof vi.fn>) =>
  opens.mock.calls.filter(([, options]) => (options as QueryOptions)?.where?.uuid === 'garden');

/** A template's `$query`, as the renderer asks it: routed by the backend's adapter, read through its bindings. */
function templateQuery(ports: Ports, handle: unknown, query: Record<string, unknown>) {
  const bindings = withPredictedReads(
    ports.dataBindings({
      currentDataset: () => handle,
      currentDatasetEntities: () => [],
      profiles: () => [],
      fetchProfile: () => undefined,
      ephemeral: ports.ephemeral,
    }),
    createPredictions(),
  );
  const routed = routeQuery({ entity: 'Space', ...query } as never, bindings.$queryAdapter!);
  if (!routed.ok) throw new Error(routed.error);
  return bindings.$getEntity!('Space').query(handle, routed.options);
}

describe("a composition's live reads", () => {
  it('ask one question once: the navigation read, the spaces list, the vocabulary’s order, a store read and a template $query of it', async () => {
    const ports = await backendFor(WORLD);
    const opens = vi.spyOn(getEntity('Space') as unknown as { query: (...a: unknown[]) => unknown }, 'query');
    const { host } = await boot(ports);
    await vi.waitFor(() => expect(currentSpace(host)?.name).toBe('Garden'));
    // The spaces list follows the space on screen live, through the same subscription.
    await vi.waitFor(() =>
      expect((host.bag.navigation.mySpaces as () => { name?: string }[])().map((space) => space.name)).toEqual([
        'Garden',
      ]),
    );
    // The vocabulary part reads the space's order from the same question, so the same subscription.
    const spaceStore = host.stores.spaceStore as unknown as { taskStatesLoaded: () => boolean };
    await vi.waitFor(() => expect(host.untrack(() => spaceStore.taskStatesLoaded())).toBe(true));
    const handle = (await ports.lifecycle.get('garden'))!.handle;
    expect(gardenOpens(opens)).toHaveLength(1);

    // A store asking the same question, through the entity stand-in. The rows are every reader's,
    // so a store is handed them frozen, in a development build.
    const store = Space.query(handle, SPACE_ROW);
    const storePage = await store.first;
    expect(storePage.results.map((row) => row.name)).toEqual(['Garden']);
    expect(Object.isFrozen(storePage.results[0])).toBe(true);
    // A template asking it, its keys in another order.
    const template = templateQuery(ports, handle, {
      include: { taskStates: true, location: true },
      where: { uuid: 'garden' },
    });
    const templatePage = await template.first;
    expect(templatePage.results.map((row) => (row as { name?: string }).name)).toEqual(['Garden']);

    expect(gardenOpens(opens)).toHaveLength(1);
    store.dispose();
    template.dispose();
  });

  it("goes on through the pool after another composition's cleanup", async () => {
    const first = await backendFor(WORLD);
    const firstHost = await boot(first);
    const second = await backendFor(WORLD);
    await boot(second);
    // The newest composition's pool is the one the stand-ins read through.
    expect(boundLivePool()).toBe(second.livePool);

    // The first composition ends; the second's binding is untouched by it.
    open.shift()!.dispose();
    void firstHost;
    expect(boundLivePool()).toBe(second.livePool);

    const opens = vi.spyOn(getEntity('Space') as unknown as { query: (...a: unknown[]) => unknown }, 'query');
    const handle = (await second.lifecycle.get('garden'))!.handle;
    const question = { where: { uuid: 'garden' }, include: { location: true } };
    const store = Space.query(handle, question);
    const template = templateQuery(second, handle, question);
    await Promise.all([store.first, template.first]);
    expect(gardenOpens(opens)).toHaveLength(1);
    store.dispose();
    template.dispose();
  });

  it("recovers from a failed open, and the store's follow applies the page it then answers with", async () => {
    const ports = await backendFor(WORLD);
    const SpaceClass = getEntity('Space') as unknown as { query: (...a: unknown[]) => unknown };
    const real = SpaceClass.query.bind(SpaceClass);
    let refused = 0;
    vi.spyOn(SpaceClass, 'query').mockImplementation((handle, options) => {
      // The space's question cannot be opened the first time it is asked.
      if ((options as QueryOptions)?.where?.uuid === 'garden' && refused++ === 0) {
        throw new Error('the dataset is still loading');
      }
      return real(handle, options);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, env } = await boot(ports);

    // The navigation read could not open, and nor could the list's part for the space, which asks
    // the same question: the space shows its stored record, read once.
    await vi.waitFor(() => expect(refused).toBe(1));
    await vi.waitFor(() => expect(currentSpace(host)?.name).toBe('Garden'), { timeout: 400 });
    expect(refused).toBe(1);

    // A store following the same question meanwhile, with what it is told.
    const handle = (await ports.lifecycle.get('garden'))!.handle;
    const applied: string[][] = [];
    const settled: boolean[] = [];
    const stop = env.reactivity.root(() => {
      followLive(env.reactivity, Space.query(handle, SPACE_ROW), {
        store: 'Test',
        what: 'the garden',
        apply: (rows) => applied.push(rows.map((row) => row.name)),
        settled: (loaded) => settled.push(loaded),
      });
    });
    open.push({ dispose: stop });

    // The pool opens the question again on its backoff, and both readers get its page.
    await vi.waitFor(() => expect(applied).toEqual([['Garden']]), { timeout: 4000 });
    expect(currentSpace(host)?.name).toBe('Garden');
    expect(settled).toEqual([false, true]);
    expect(refused).toBe(2);
    expect(warn.mock.calls.flat().join(' ')).toMatch(/could not watch the space on screen/);
  });
});
