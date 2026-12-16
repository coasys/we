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
  const state = {
    list,
    failGet: false,
    gates: new Map<string, Promise<void>>(),
    /** Who watches each dataset's schemas, and how many watches were let go. */
    watchers: new Map<string, Set<() => void>>(),
    stopped: 0,
    registered: 0,
  };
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
    foreignSchemas: async (): Promise<{ name: string; properties: never[] }[]> => {
      state.registered++;
      return [{ name: 'Message', properties: [] }];
    },
    /** The read that registers nothing: what `foreignSchemas` would answer. */
    foreignEntries: async (): Promise<{ name: string; properties: never[] }[]> => {
      const before = state.registered;
      const answer = await schemas.foreignSchemas();
      state.registered = before;
      return answer;
    },
    async watchSchemas(dataset: { id: string }, onChange: () => void) {
      const set = state.watchers.get(dataset.id) ?? new Set<() => void>();
      state.watchers.set(dataset.id, set);
      set.add(onChange);
      return () => {
        state.stopped++;
        set.delete(onChange);
      };
    },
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

  function mount(b: ReturnType<typeof backend>): DatasetStore {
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

  it('reads the space’s classes again when they change under the open space, without a switch', async () => {
    const b = backend([ref('a', 'Garden', 'neighbourhood://QmA')]);
    let classes = [{ name: 'Message', properties: [] as never[] }];
    b.schemas.foreignSchemas = async () => {
      b.state.registered++;
      return classes;
    };
    const store = mount(b);
    await store.switchDataset('a');
    await flush();
    expect(store.currentDatasetEntities().map((e) => e.name)).toEqual(['Message']);
    expect(b.state.watchers.get('a')?.size).toBe(1);
    // The first read of a switch is not a revision (the shape store follows it through
    // `currentDatasetEntitiesLoaded`); the one read the watch's opening makes, for a change that landed
    // before it opened, is.
    expect(store.schemasRevision()).toBe(1);
    const registered = b.state.registered;

    // Another member's app arrives as synced links.
    classes = [...classes, { name: 'AgendaItem', properties: [] }];
    b.state.watchers.get('a')!.forEach((fn) => fn());
    await flush();
    expect(store.currentDatasetEntities().map((e) => e.name)).toEqual(['AgendaItem', 'Message']);
    expect(store.currentDatasetEntitiesLoaded()).toBe(true);
    expect(store.schemasRevision()).toBe(2);

    // A change that leaves the classes as they were registers nothing and replaces nothing.
    const held = store.currentDatasetEntities();
    const after = b.state.registered;
    expect(after).toBeGreaterThan(registered);
    b.state.watchers.get('a')!.forEach((fn) => fn());
    await flush();
    expect(b.state.registered).toBe(after);
    expect(store.currentDatasetEntities()).toBe(held);
    // Still a revision: the models may have changed though the classes did not.
    expect(store.schemasRevision()).toBe(3);
  });

  it('still watches the space’s classes when the first read of them fails', async () => {
    const b = backend([ref('a', 'Garden')]);
    let reads = 0;
    b.schemas.foreignSchemas = async () => {
      if (reads++ === 0) throw new Error('executor busy');
      return [{ name: 'Message', properties: [] as never[] }];
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = mount(b);
    await store.switchDataset('a');
    await flush();
    expect(store.currentDatasetEntitiesLoaded()).toBe(true);
    expect(b.state.watchers.get('a')?.size).toBe(1);

    b.state.watchers.get('a')!.forEach((fn) => fn());
    await flush();
    expect(store.currentDatasetEntities().map((e) => e.name)).toEqual(['Message']);
    warn.mockRestore();
  });

  it('one announced change bumps the revision once, and a changed class list lands with it in one batch', async () => {
    const b = backend([ref('a', 'Garden', 'neighbourhood://QmA')]);
    let classes = [{ name: 'Message', properties: [] as never[] }];
    b.schemas.foreignSchemas = async () => classes;
    const store = mount(b);
    await store.switchDataset('a');
    await flush();
    const seen: string[] = [];
    disposers.push(
      reactivity.root(() =>
        reactivity.effect(() => {
          seen.push(`${store.currentDatasetEntities().length}@${store.schemasRevision()}`);
        }),
      ),
    );
    expect(seen).toEqual(['1@1']);

    classes = [...classes, { name: 'AgendaItem', properties: [] }];
    b.state.watchers.get('a')!.forEach((fn) => fn());
    await flush();
    // One run, with both new values: never the new list under the old revision.
    expect(seen).toEqual(['1@1', '2@2']);
    expect(store.schemasRevision()).toBe(2);
  });

  it('lets go of the classes watch on a switch, and ignores a read that lands for the space it left', async () => {
    const b = backend([ref('a', 'Garden'), ref('b', 'Workshop')]);
    let land!: () => void;
    const slow = new Promise<void>((resolve) => (land = resolve));
    let classesOfA = [{ name: 'Message', properties: [] as never[] }];
    let slowA = false;
    b.schemas.foreignSchemas = async (handle?: unknown) => {
      if ((handle as { id?: string } | undefined)?.id === 'b') return [];
      if (slowA) await slow;
      return classesOfA;
    };
    const store = mount(b);
    await store.switchDataset('a');
    await flush();
    slowA = true;
    classesOfA = [{ name: 'AgendaItem', properties: [] }];
    b.state.watchers.get('a')!.forEach((fn) => fn());
    await flush();

    await store.switchDataset('b');
    await flush();
    expect(b.state.watchers.get('a')?.size).toBe(0);
    expect(b.state.stopped).toBe(1);
    expect(b.state.watchers.get('b')?.size).toBe(1);
    land();
    await flush();
    expect(store.currentDatasetEntities()).toEqual([]);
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
});
