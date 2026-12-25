/**
 * The boot after unlock, when the person signs out of the credit screen while it waits.
 *
 * `logout` wakes the boot that waits on the credit gate. That boot must stop there: reading the
 * person's data and calling `markReady` would leave the shell 'ready' on a session that has ended.
 */
import { describe, expect, it, vi } from 'vitest';

import { startBoot } from '../src/shared/composeStores';

function fakeStores(whenCreditsAllow: () => Promise<boolean>) {
  let unlocked!: () => Promise<void>;
  const sessionStore = {
    lifecycle: () => ({}),
    onSessionUnlocked: (handler: () => Promise<void>) => {
      unlocked = handler;
    },
    whenCreditsAllow,
    refreshMe: vi.fn(async () => undefined),
    markReady: vi.fn(),
    me: () => undefined,
  };
  const datasetStore = {
    subscribeToChanges: vi.fn(),
    readDatasets: vi.fn(async () => []),
    initSystemDatasets: vi.fn(async () => []),
    loadDatasets: vi.fn(async () => undefined),
  };
  const spaceStore = { prepareSpaceAt: vi.fn() };
  const profileStore = { fetchProfile: vi.fn() };
  const routeStore = { navigate: vi.fn() };
  startBoot({
    platform: { location: () => ({ pathname: '/', search: '' }) } as never,
    firstScreen: { whenOpen: async () => {} } as never,
    sessionStore: sessionStore as never,
    datasetStore: datasetStore as never,
    profileStore: profileStore as never,
    spaceStore: spaceStore as never,
    routeStore: routeStore as never,
  });
  return { run: () => unlocked(), sessionStore, datasetStore, routeStore };
}

describe('startBoot', () => {
  it('stops at the credit gate when the session ended while it waited', async () => {
    const stores = fakeStores(async () => false);
    await stores.run();
    expect(stores.sessionStore.markReady).not.toHaveBeenCalled();
    expect(stores.datasetStore.readDatasets).not.toHaveBeenCalled();
    expect(stores.routeStore.navigate).not.toHaveBeenCalled();
  });

  it('goes on to load the data when the credit gate lets it', async () => {
    const stores = fakeStores(async () => true);
    await stores.run();
    expect(stores.datasetStore.readDatasets).toHaveBeenCalledTimes(1);
    expect(stores.sessionStore.markReady).toHaveBeenCalledTimes(1);
  });
});
