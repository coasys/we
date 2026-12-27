/**
 * Every hand-over between the composed stores, and every registration they need, is made by the
 * composition — and a composition's registrations with the process's registries are its own: two
 * compositions alive at once each register, the newest is the one asked, and one ending takes away
 * what it registered and nothing of the other's.
 *
 * Composed whole, by `composeStores`, on the test port and the test platform over one in-memory
 * backend; nothing is booted, since nothing here reads past the registrations.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { createTestReactivity } from '@we/reactivity/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { composeStores } from '../src/shared/composeStores';
import { hostDockStores } from '../src/shared/registries/dockRegistry';
import { EDITOR_STORE_ID } from '../src/shared/registries/editorDocks';
import { createModuleStoreDeps } from '../src/shared/registries/moduleHostServices';
import { moduleRegistry } from '../src/shared/registries/moduleRegistry';
import { SHELL_DOCK_STORE_ID } from '../src/shared/registries/shellDocks';
import type { SpaceStoreLends } from '../src/shared/stores/SpaceStore';
import type { StoreRegistry } from '../src/shared/stores/storeRegistry';
import { type HostWiring, wireHost } from '../src/shared/wireHost';
import { neutralContractHost } from './support/contractHost';

const ME = 'did:test:me';

interface Composition {
  registry: StoreRegistry;
  /** What this composition's toasts were told, which is where a module's `notify` lands. */
  told: string[];
  dispose: () => void;
}

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  vi.restoreAllMocks();
});

/** One composition, as a host makes it, over the given backend ports. */
function compose(ports: ReturnType<typeof createInMemoryBackendPorts>): Composition {
  const env = neutralContractHost.open(['/']);
  const backend = { initialize: () => Promise.resolve({ client: {}, ports }) } as never;
  const told: string[] = [];
  const tell = (message: string) => void told.push(message);
  const toasts = { info: tell, success: tell, warning: tell, error: tell };
  let registry!: StoreRegistry;
  const disposeRoot = env.reactivity.root(() => (registry = composeStores({ ...env, toasts, backend })));
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    disposeRoot();
    env.close();
  };
  disposers.push(dispose);
  return { registry, told, dispose };
}

const inMemory = () =>
  createInMemoryBackendPorts({ selfId: () => ME }, { agent: { id: ME, unlocked: true }, datasets: [] });

/** A module's view of the host services, as a module store is handed them. */
const moduleDeps = () => createModuleStoreDeps(createTestReactivity());

describe('host registrations per composition', () => {
  it('asks the newest composition, and leaves it in place when an older one ends', () => {
    const ports = inMemory();
    const releases: { released: boolean }[] = [];
    const provideSettings = moduleRegistry.provideSettings.bind(moduleRegistry);
    vi.spyOn(moduleRegistry, 'provideSettings').mockImplementation((reader) => {
      const release = provideSettings(reader);
      const mark = { released: false };
      releases.push(mark);
      return () => {
        mark.released = true;
        release();
      };
    });

    const first = compose(ports);
    const second = compose(ports);
    // Each composition registered its own.
    expect(releases).toHaveLength(2);
    expect(hostDockStores[SHELL_DOCK_STORE_ID]).toBe(second.registry.shellStore);
    expect(hostDockStores[EDITOR_STORE_ID]).toBe(second.registry.editorStore);
    moduleDeps().notify?.('info', 'from a module');
    expect(second.told).toEqual(['from a module']);
    expect(first.told).toEqual([]);

    // The older one ends: the newer one's registrations are where they were.
    first.dispose();
    expect(releases.map((mark) => mark.released)).toEqual([true, false]);
    expect(hostDockStores[SHELL_DOCK_STORE_ID]).toBe(second.registry.shellStore);
    expect(hostDockStores[EDITOR_STORE_ID]).toBe(second.registry.editorStore);
    moduleDeps().notify?.('info', 'still heard');
    expect(second.told).toEqual(['from a module', 'still heard']);
    expect(first.told).toEqual([]);

    second.dispose();
    expect(releases.map((mark) => mark.released)).toEqual([true, true]);
    expect(hostDockStores[SHELL_DOCK_STORE_ID]).toBeUndefined();
    expect(hostDockStores[EDITOR_STORE_ID]).toBeUndefined();
  });

  it('hands the registrations back to the older composition when the newer one ends first', () => {
    const ports = inMemory();
    const first = compose(ports);
    const second = compose(ports);
    second.dispose();
    expect(hostDockStores[SHELL_DOCK_STORE_ID]).toBe(first.registry.shellStore);
    expect(hostDockStores[EDITOR_STORE_ID]).toBe(first.registry.editorStore);
    moduleDeps().notify?.('info', 'back to the first');
    expect(first.told).toEqual(['back to the first']);
    expect(second.told).toEqual([]);
  });
});

describe('every hand-over, made by the composition', () => {
  it('lends each store what the stores composed after it hold, and takes back what it registered', () => {
    const calls: string[] = [];
    const released: string[] = [];
    const lend =
      (name: string) =>
      (..._args: unknown[]) => {
        calls.push(name);
      };
    const slot = (name: string) => () => {
      calls.push(name);
      return () => void released.push(name);
    };
    const lends = {
      appearance: {} as SpaceStoreLends['appearance'],
      installedModules: () => [],
      datasetOnScreen: () => true,
      moduleGate: () => true,
      vocabularies: () => undefined,
      contentHomes: { forCanvas: (canvas: string) => canvas, root: () => '' },
      spaceRecord: () => '',
      moduleSettings: () => ({}),
      moduleHostServices: {},
      agreementCheck: () => {},
      provideDesignSetUp: () => {},
      identityDomain: () => Promise.resolve(null),
      hostSteps: { 'core.updateSpaceMeta': {}, 'core.deletePost': {} },
    } satisfies SpaceStoreLends;
    const stores = {
      appStore: { provideInstalledModules: lend('app.installedModules') },
      chatStore: { provideAgentDid: lend('chat.agentDid') },
      editorStore: {},
      recordStore: {
        provideVocabularies: slot('record.vocabularies'),
        provideContentHomes: slot('record.contentHomes'),
        provideSpaceRecord: slot('record.spaceRecord'),
        hostSteps: {},
      },
      sessionStore: { me: () => ({ did: ME }) },
      shapeStore: { provideInterpretationEnroller: slot('shape.interpretationEnroller') },
      shellStore: { provideAppPages: lend('shell.appPages'), provideSettingsPanel: lend('shell.settingsPanel') },
      layoutStore: {
        provideAgentDid: lend('layout.agentDid'),
        provideTemplateSaver: lend('layout.templateSaver'),
        provideDatasetOnScreen: lend('layout.datasetOnScreen'),
        provideModuleGate: lend('layout.moduleGate'),
      },
      templateStore: {},
      themeStore: { allThemes: () => [] },
    } as unknown as HostWiring['stores'];
    const none = { moduleHostServices: {} };

    const reactivity = createTestReactivity();
    const dispose = reactivity.root(() =>
      wireHost({
        reactivity,
        toasts: { error: () => {} },
        appearance: { provideSpaceAppearance: lend('appearance') },
        stores,
        lends: {
          space: lends,
          policy: { policyCheck: () => {}, flowCheck: () => {} },
          dataset: none,
          profile: none,
          presence: none,
          interpretation: { ...none, interpretationEnroller: () => Promise.resolve() },
        },
        operations: { hostSteps: slot('operations.hostSteps') },
      }),
    );
    expect(calls.sort()).toEqual(
      [
        'app.installedModules',
        'chat.agentDid',
        'record.contentHomes',
        'record.spaceRecord',
        'record.vocabularies',
        'shape.interpretationEnroller',
        'layout.agentDid',
        'shell.appPages',
        'shell.settingsPanel',
        'layout.moduleGate',
        'layout.datasetOnScreen',
        'layout.templateSaver',
        'appearance',
        'operations.hostSteps',
        'operations.hostSteps',
      ].sort(),
    );
    expect(released).toEqual([]);
    dispose();
    expect(released.sort()).toEqual([
      'operations.hostSteps',
      'operations.hostSteps',
      'record.contentHomes',
      'record.spaceRecord',
      'record.vocabularies',
      'shape.interpretationEnroller',
    ]);
  });
});
