/**
 * datasetStore: the dataset list, which dataset is on screen, and what a switch publishes — including
 * the switches that must not land, and a re-publish of the space on screen that must wake nobody.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue).
 */
import type { DatasetChangeHandlers, DatasetRef } from '@we/backend-shared';
import { registerEntity } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { provideSeed } from '../src/shared/seedRegistry';
import { createDatasetStore, type DatasetStore } from '../src/shared/stores/DatasetStore';
import type { BootState } from '../src/shared/stores/SessionStore';
import { reactivityPorts } from './support/engines';

provideSeed({ name: 'test', modules: [] } as never);

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

const ref = (id: string, name = id, sharedUri?: string): DatasetRef => ({
  id,
  name,
  ...(sharedUri ? { sharedUri, sharedId: sharedUri.replace('neighbourhood://', '') } : {}),
  handle: { id } as never,
});

/** A backend's dataset lifecycle and schema ports over a list the test holds. */
function backend(list: DatasetRef[]) {
  const state = { list, failGet: false, gates: new Map<string, Promise<void>>() };
  const subscribers = new Set<DatasetChangeHandlers>();
  const lifecycle = {
    // This backend's own spelling of a shared dataset's address.
    sharedIdOf: (uri: string) => uri.replace('test://', ''),
    list: async () => state.list.map((d) => ({ ...d })),
    // A fresh object each time, as the real adapter builds one per call.
    async get(id: string) {
      if (state.failGet) throw new Error('unreachable');
      await state.gates.get(id);
      const found = state.list.find((d) => d.id === id);
      return found ? { ...found } : null;
    },
    create: async (name: string) => {
      const made = ref(`new-${name}`, name);
      state.list.push(made);
      return made;
    },
    async remove(id: string) {
      state.list = state.list.filter((d) => d.id !== id);
    },
    subscribe(h: DatasetChangeHandlers) {
      subscribers.add(h);
      return () => void subscribers.delete(h);
    },
  };
  const schemas = {
    installRoot: async () => {},
    hasCoreSchema: async () => true,
    hasAnySchema: async () => true,
    installModules: async () => {},
    refreshSpace: async () => [] as string[],
    foreignSchemas: async () => [{ name: 'Message', properties: [] }],
  };
  /** Says a change to everybody listening. */
  const emit = (): Required<DatasetChangeHandlers> => ({
    onAdded: (added) => subscribers.forEach((h) => h.onAdded?.(added)),
    onUpdated: (updated) => subscribers.forEach((h) => h.onUpdated?.(updated)),
    onRemoved: (id) => subscribers.forEach((h) => h.onRemoved?.(id)),
  });
  return { lifecycle, schemas, state, subscribers, emit };
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  const disposers: (() => void)[] = [];
  const toasts: string[] = [];

  function mount(
    b: ReturnType<typeof backend>,
    creditRefusal: (error: unknown, key: string, retry: () => void | Promise<void>) => boolean = () => false,
  ): DatasetStore {
    let store!: DatasetStore;
    const [bootState] = reactivity.signal<BootState>('ready');
    disposers.push(
      reactivity.root(() => {
        ({ store } = createDatasetStore({
          reactivity,
          platform: createTestPlatform(),
          firstScreen: { whenOpen: () => Promise.resolve() },
          toasts: { error: (message) => toasts.push(message) },
          sessionStore: {
            bootState,
            lifecycle: () => b.lifecycle as never,
            backendPorts: () => ({ schemas: b.schemas }) as never,
            me: () => undefined,
            ownDids: () => [],
            ephemeralPort: () => null,
            creditRefusal,
          },
        }));
      }),
    );
    return store;
  }

  beforeEach(() => {
    reactivity = makePort();
    toasts.length = 0;
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('asks the backend which shared ids the seed’s addresses name', () => {
    provideSeed({
      name: 'test',
      modules: [],
      globalSpaceUrl: 'test://global',
      marketplaceUrl: 'test://market',
    } as never);
    try {
      const store = mount(backend([]));
      expect(store.globalSpaceId()).toBe('global');
      expect(store.marketplaceId()).toBe('market');
    } finally {
      provideSeed({ name: 'test', modules: [] } as never);
    }
  });

  it('publishes the list, and says it has answered even when it could not be read', async () => {
    const b = backend([ref('a', 'Garden'), ref('root', 'we-root')]);
    const store = mount(b);
    expect(store.datasetsLoaded()).toBe(false);
    await store.loadDatasets([ref('a', 'Garden'), ref('root', 'we-root')] as never);
    expect(store.datasetsLoaded()).toBe(true);
    expect(store.datasets().map((d) => d.id)).toEqual(['a', 'root']);
    // The system datasets stay out of the sidebar's list.
    expect(store.orderedDatasets().map((d) => d.id)).toEqual(['a']);
    expect(store.systemDatasetUuids()).toEqual(['root']);
  });

  it('switches to a dataset, then reads its foreign models behind the switch', async () => {
    const b = backend([ref('a', 'Garden', 'neighbourhood://QmA')]);
    const store = mount(b);
    await store.switchDataset('a');
    expect(store.currentDataset()?.id).toBe('a');
    expect(store.currentDataset()?.sharedId).toBe('QmA');
    expect(store.isWeSpace()).toBe(true);
    await flush();
    expect(store.currentDatasetEntitiesLoaded()).toBe(true);
    expect(store.currentDatasetEntities().map((e) => e.name)).toEqual(['Message']);
  });

  it("never offers the last space's classes as the next one's while its own are read", async () => {
    const b = backend([ref('a', 'Coasys space'), ref('b', 'Workshop space')]);
    let land!: () => void;
    const held = new Promise<void>((resolve) => (land = resolve));
    b.schemas.foreignSchemas = async (handle?: unknown) => {
      if ((handle as { id?: string } | undefined)?.id === 'b') {
        await held;
        return [];
      }
      return [{ name: 'AgendaItem', properties: [] }];
    };
    const store = mount(b);
    await store.switchDataset('a');
    await flush();
    expect(store.currentDatasetEntities().map((e) => e.name)).toEqual(['AgendaItem']);

    await store.switchDataset('b');
    expect(store.currentDatasetEntitiesLoaded()).toBe(false);
    expect(store.currentDatasetEntities()).toEqual([]);
    land();
    await flush();
    expect(store.currentDatasetEntitiesLoaded()).toBe(true);
  });

  it('publishing the space on screen again wakes nothing that reads it', async () => {
    const b = backend([ref('a', 'Garden', 'neighbourhood://QmA')]);
    const store = mount(b);
    await store.switchDataset('a');
    let wakes = 0;
    disposers.push(reactivity.root(() => reactivity.effect(() => void (store.currentDataset(), wakes++))));
    const before = wakes;
    // The same dataset, a new object with the same handle, as the backend hands one back.
    b.state.list = [{ ...b.state.list[0] }];
    await store.switchDataset('a');
    expect(wakes).toBe(before);
  });

  it('a switch overtaken by a later one never lands', async () => {
    const b = backend([ref('a'), ref('b')]);
    let open!: () => void;
    b.state.gates.set('a', new Promise<void>((resolve) => (open = resolve)));
    const store = mount(b);
    const first = store.switchDataset('a');
    await store.switchDataset('b');
    open();
    await first;
    expect(store.currentDataset()?.id).toBe('b');
  });

  it('a switch the caller no longer wants is abandoned, and clearing withdraws one in flight', async () => {
    const b = backend([ref('a'), ref('b')]);
    const store = mount(b);
    await store.switchDataset('a', { stillWanted: () => false });
    expect(store.currentDataset()).toBeNull();
    let open!: () => void;
    b.state.gates.set('b', new Promise<void>((resolve) => (open = resolve)));
    const pending = store.switchDataset('b');
    store.clearCurrentDataset();
    open();
    await pending;
    expect(store.currentDataset()).toBeNull();
    expect(store.isWeSpace()).toBe(false);
  });

  it('says so when a space cannot be opened', async () => {
    const b = backend([ref('a')]);
    const store = mount(b);
    b.state.failGet = true;
    await store.switchDataset('a');
    expect(toasts).toEqual(['Could not open that space']);
  });

  it('follows the backend: added, published and removed datasets, telling who asked', async () => {
    const b = backend([ref('a')]);
    const store = mount(b);
    store.subscribeToChanges();
    await store.loadDatasets([ref('a')] as never);
    await store.switchDataset('a');
    const removed: string[] = [];
    store.onDatasetRemoved((id) => removed.push(id));
    b.emit().onAdded!(ref('c'));
    b.emit().onAdded!(ref('c'));
    expect(store.datasets().map((d) => d.id)).toEqual(['a', 'c']);
    // A publish of the space on screen gives it its shared address.
    b.emit().onUpdated!(ref('a', 'a', 'neighbourhood://QmA'));
    expect(store.currentDatasetUri()).toBe('neighbourhood://QmA');
    b.emit().onRemoved!('c');
    expect(store.datasets().map((d) => d.id)).toEqual(['a']);
    expect(removed).toEqual(['c']);
  });

  it('listens once however often it subscribes, and not at all once torn down', async () => {
    const b = backend([ref('a')]);
    const store = mount(b);
    // Once per unlock.
    store.subscribeToChanges();
    store.subscribeToChanges();
    await store.loadDatasets([ref('a')] as never);
    const removed: string[] = [];
    store.onDatasetRemoved((id) => removed.push(id));
    b.emit().onRemoved('a');
    expect(removed).toEqual(['a']);
    for (const dispose of disposers.splice(0)) dispose();
    expect(b.subscribers.size).toBe(0);
  });

  it('applies what it heard before a list was published on top of that list, at every load', async () => {
    const b = backend([]);
    const store = mount(b);
    const read = [ref('a'), ref('b')] as never;
    // Twice, as signing out and in again loads twice, the second time over a list already published.
    for (let load = 0; load < 2; load++) {
      store.subscribeToChanges();
      b.emit().onAdded!(ref('c'));
      b.emit().onUpdated!(ref('a', 'a', 'neighbourhood://QmA'));
      b.emit().onRemoved!('b');
      await store.loadDatasets(read);
      expect(store.datasets().map((d) => d.id)).toEqual(['a', 'c']);
      expect(store.datasets().flatMap((d) => (d.sharedId ? [d.sharedId] : []))).toEqual(['QmA']);
    }
  });

  it('tracks a dataset the app made, replacing an entry the backend listed first', async () => {
    const b = backend([]);
    const store = mount(b);
    await store.trackDataset(ref('s', 'Space'));
    await store.trackDataset(ref('s', 'Space', 'neighbourhood://QmS'));
    expect(store.datasets()).toHaveLength(1);
    expect(store.datasets().map((d) => d.sharedId)).toEqual(['QmS']);
  });

  it('brings the system datasets up, and every settings write wakes its readers though the record is the same', async () => {
    const saved: unknown[] = [];
    let refuse = false;
    const settings = {
      datasetOrder: ['a'],
      async save() {
        if (refuse) throw new Error('offline');
        saved.push([...(this.datasetOrder as string[])]);
      },
    };
    // The settings model as a backend registers it, answering with the one record.
    registerEntity('AgentSettings', { findOne: async () => settings } as never);
    const b = backend([ref('root', 'we-root'), ref('me', 'we-personal'), ref('t', 'we-test'), ref('a')]);
    const store = mount(b);
    await store.initSystemDatasets();
    expect(store.rootDataset()?.id).toBe('root');
    expect(store.testDataset()?.id).toBe('t');
    expect(await store.whenPersonalDataset()).toMatchObject({ id: 'me' });
    expect(store.personalDataset()?.id).toBe('me');

    const orders: string[] = [];
    disposers.push(
      reactivity.root(() => reactivity.effect(() => void orders.push(String(store.agentSettings()?.datasetOrder)))),
    );
    await flush();
    const before = orders.length;
    expect(await store.updateAgentSettings({ datasetOrder: ['a', 'b'] })).toBe(true);
    expect(orders.slice(before)).toEqual(['a,b']);
    expect(saved).toEqual([['a', 'b']]);

    refuse = true;
    expect(await store.updateAgentSettings({ datasetOrder: ['b'] })).toBe(false);
    expect(store.agentSettings()?.datasetOrder).toEqual(['a', 'b']);
    expect(toasts).toEqual(['That setting could not be saved']);
  });

  describe('on a host that refuses for credits', () => {
    const refusal = () => new Error('Insufficient compute credits');

    /** What `hostedAccount.refused` does: stay quiet for the refusal, keep one retry per key. */
    function holding() {
      const kept = new Map<string, () => void | Promise<void>>();
      return {
        kept,
        refused: (error: unknown, key: string, retry: () => void | Promise<void>) => {
          if (!(error instanceof Error) || !error.message.includes('Insufficient compute credits')) return false;
          kept.set(key, retry);
          return true;
        },
      };
    }

    it('says nothing of its own about the root, the personal space or the test space, and makes them once the gate is down', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      // The root's settings record, as a backend registers the model: made, then read back.
      registerEntity('AgentSettings', {
        create: async () => ({}),
        findOne: async () => ({ datasetOrder: [] }),
      } as never);
      const b = backend([]);
      // A new personal space gets the space schema installed, which the shared fake does not offer.
      Object.assign(b.schemas, { installSpace: async () => {} });
      let charged = true;
      const create = b.lifecycle.create;
      b.lifecycle.create = async (name: string) => {
        if (charged) throw refusal();
        return create(name);
      };
      const held = holding();
      const store = mount(b, held.refused);

      await store.initSystemDatasets();

      expect(error).not.toHaveBeenCalled();
      expect(toasts).toEqual([]);
      expect(store.rootDataset()).toBeNull();
      // Three refusals, one retry: they are the same work.
      expect([...held.kept.keys()]).toEqual(['dataset:system']);

      charged = false;
      await held.kept.get('dataset:system')!();
      expect(await store.whenPersonalDataset()).toMatchObject({ name: 'we-personal' });
      expect(store.rootDataset()?.name).toBe('we-root');
      expect(store.personalDataset()?.name).toBe('we-personal');
      expect(store.testDataset()?.name).toBe('we-test');
      expect(error).not.toHaveBeenCalled();
    });

    it('still logs a failure that is not a credit refusal', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const b = backend([]);
      b.lifecycle.create = async () => {
        throw new Error('disk full');
      };
      const held = holding();
      const store = mount(b, held.refused);

      await store.initSystemDatasets();

      expect(error).toHaveBeenCalled();
      expect(held.kept.size).toBe(0);
    });
  });
});
