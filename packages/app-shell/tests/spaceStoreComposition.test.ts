/**
 * The space store composed whole, as `BootController` builds it, under each reactivity port: no part
 * reads a later one while the store is being built, the spaces list is answered by the parts that own
 * its columns, and it returns what it lends — to the template, theme, app, shell, record and shape
 * stores, and to the registries below them — rather than reaching into them; the composition makes
 * every hand-over (see `wireHost`).
 */
import { Role, Space } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { HOST_CONTRACTS } from '@we/schema-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SPACE_PACKS } from '../src/shared/packs/spacePacks';
import { dockRegistry } from '../src/shared/registries/dockRegistry';
import { registerShellDocks, SHELL_DOCK_STORE_ID, SPACE_SETTINGS_DOCK_ID } from '../src/shared/registries/shellDocks';
import type { SpaceAppearance } from '../src/shared/spaceAppearance';
import type { LayoutStore } from '../src/shared/stores/LayoutStore';
import type { PolicyStore } from '../src/shared/stores/PolicyStore';
import type { ShellStore } from '../src/shared/stores/ShellStore';
import {
  createSpaceStore,
  type SpaceStore,
  type SpaceStoreLends,
  type SpaceStoreParts,
} from '../src/shared/stores/SpaceStore';
import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';
import { reactivityPorts } from './support/engines';
import { testOperations } from './support/operations';
import { administrationSlot, policyBeside } from './support/policy';
import { buildShell, type BuiltShell } from './support/shellPorts';
import { flush, type SpaceHarness, spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  interface Built {
    h: SpaceHarness;
    store: SpaceStore;
    lent: { appearance: SpaceAppearance[] };
    lends: SpaceStoreLends;
    parts: SpaceStoreParts;
    policy: PolicyStore;
    go: Setter<string>;
    /** The real shell and layout stores, when asked for. */
    chrome?: BuiltShell;
    dispose: () => void;
  }

  async function build(
    shell: Record<string, () => unknown> = {},
    options: { realChrome?: boolean } = {},
  ): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-root', name: 'we-root' },
    ]);
    await Space.create((await h.datasets.get('ds-a')).handle, { uuid: 'ds-a', name: 'The Allotment' });
    h.datasets.setRoot('ds-root');
    const { reactivity, ctx } = h;
    const lent = { appearance: [] as SpaceAppearance[] };
    let store!: SpaceStore;
    let lends!: SpaceStoreLends;
    let parts!: SpaceStoreParts;
    let policy!: PolicyStore;
    let go!: Setter<string>;
    let chrome: BuiltShell | undefined;
    if (options.realChrome) {
      registerShellDocks();
      chrome = buildShell(reactivity, { platform: h.platform });
      disposers.push(chrome.dispose);
    }
    const dispose = reactivity.root(() => {
      const slot = administrationSlot(reactivity);
      const [path, setPath] = reactivity.signal('/');
      go = setPath;
      const segments = () => path().split('/').filter(Boolean);
      ({ store, lends, parts } = createSpaceStore({
        operations: testOperations,
        workflowWatches: createWorkflowWatches({
          reactivity,
          sessionStore: ctx.sessionStore,
          datasetStore: ctx.datasetStore,
        }),
        reactivity,
        platform: h.platform,
        toasts: ctx.toasts,
        firstScreen: ctx.firstScreen,
        sessionStore: ctx.sessionStore,
        datasetStore: ctx.datasetStore,
        profileStore: {
          profileFor: () => undefined,
          fetchProfile: () => Promise.resolve(undefined),
          personOf: (did: string) => did,
          didsOf: (did: string) => [did],
        } as never,
        routeStore: {
          segments,
          currentPath: path,
          params: () => ({}),
          navigate: (to: string) => setPath(to.split('?')[0]),
          setParam: () => {},
        },
        shapeStore: {
          addRecordTypes: () => Promise.resolve([]),
          interpretationCandidatesFor: () => Promise.resolve({ candidates: [], installed: [] }),
        } as never,
        recordStore: { interpretable: () => [], entitiesLoaded: () => true },
        shellStore: (chrome?.shell ?? {
          activeView: () => '',
          closeView: () => {},
          dockGeometry: () => ({}),
          revealDock: () => {},
          toggleModulePanel: () => {},
          ...shell,
        }) as ShellStore as never,
        layoutStore: (chrome?.layout ?? {
          // The space-settings panel docked and showing, for a test that stubs it open.
          dockGeometry: () => ({ [SPACE_SETTINGS_DOCK_ID]: { edge: 'right' } }),
          revealDock: () => {},
          toggleModulePanel: () => {},
        }) as LayoutStore,
        templateStore: {
          appTemplate: () => ({ type: 'Column' }),
          preloadSpaceTemplates: () => Promise.resolve(),
          currentTemplate: { type: 'Column' },
          allTemplates: () => [],
          draftOf: () => undefined,
          defaultTemplateId: () => '',
        } as never,
        host: {
          signalOrder: { reset: () => {}, orders: () => ({}), hold: () => {} },
        },
        administration: slot.administration,
      }));
      ({ policyStore: policy } = policyBeside(
        {
          reactivity,
          platform: h.platform,
          toasts: ctx.toasts,
          sessionStore: ctx.sessionStore,
          datasetStore: ctx.datasetStore,
        },
        store,
        slot,
      ));
      // As `composeStores` hands it over.
      lent.appearance.push(lends.appearance);
    });
    disposers.push(dispose);
    return { h, store, lent, lends, parts, policy, go, chrome, dispose };
  }

  it('builds whole, with every part’s members on the one store', async () => {
    const { store } = await build();
    for (const member of [
      'mySpaces',
      'currentSpace',
      'viewNav',
      'autoInterpret',
      'taskStates',
      'involvementKinds',
      'members',
      'spaces',
      'spaceInvites',
    ] as const) {
      expect(store[member], member).toBeTypeOf('function');
    }
  });

  it('returns what it lends, rather than reaching into the stores and registries it lends to', async () => {
    const { store, lends } = await build();
    await store.loadSpaces();
    await flush();
    expect(lends.appearance.spaces().map((space) => space.uuid)).toEqual(['ds-a']);
    expect(Array.isArray(lends.installedModules())).toBe(true);
    for (const lent of [
      lends.datasetOnScreen,
      lends.moduleGate,
      lends.vocabularies,
      lends.moduleSettings,
      lends.agreementCheck,
      lends.identityDomain,
      lends.contentHomes.forCanvas,
      lends.moduleHostServices.spaceRoot,
      lends.moduleHostServices.ensureBoardFor,
    ]) {
      expect(lent).toBeTypeOf('function');
    }
  });

  it('returns the parts it builds for the stores after it, whose members it fronts', async () => {
    const { store, parts } = await build();
    // The extraction runtime and the wizard's enrolment are the interpretation store's to lend.
    expect(parts.extraction.moduleHostServices.interpretationTargets).toBeTypeOf('function');
    expect(parts.extraction.interpretationEnroller).toBeTypeOf('function');
    expect(store.autoInterpret).toBe(parts.extraction.members.autoInterpret);
    expect(parts.taskWorkflow.archivedWorkflows).toBe(store.archivedWorkflows);
  });

  it('answers the list of spaces from the parts that own its columns', async () => {
    const { store, lent } = await build();
    await store.loadSpaces();
    await flush();
    const row = store.spaces().find((entry) => entry.id === 'ds-a');
    expect(row).toMatchObject({ name: 'The Allotment', canAdminister: true });
    // Exactly the contract's fields: what WE's settings page draws beyond them is keyed apart.
    const shape = HOST_CONTRACTS.find((c) => c.id === 'shell')!.members.find((m) => m.path === 'shell.spaces')!.shape!;
    const fields = [...shape.slice(shape.indexOf('{') + 1).matchAll(/(?:^\s*|, )(\w+):/g)].map((m) => m[1]);
    expect(Object.keys(row!).sort()).toEqual([...new Set(fields)].sort());
    expect(store.spaceFeatures()['ds-a']).toMatchObject({ usesViews: expect.any(Boolean) });
    expect(lent.appearance[0].spaces().map((space) => space.uuid)).toEqual(['ds-a']);
  });

  it('watches the status of the Settings page on screen, over the space a docked panel is open for', async () => {
    const reactivity = makePort();
    const [view, setView] = reactivity.signal('settings');
    const { h, store } = await build({
      // The docked panel stays open under the overlay, about the space on screen.
      spaceSettingsOpen: () => true,
      activeView: view,
      viewRoute: () => '/spaces/space?id=ds-b',
    });
    h.datasets.show('ds-a');
    await flush();

    store.watchSpaceStatus('ds-b', 'page');
    await flush();
    expect(store.spaceStatus().phase).not.toBe('off');

    // The overlay closed: the docked panel's space is the one open again.
    setView('');
    store.watchSpaceStatus('ds-a', 'panel');
    await flush();
    expect(store.spaceStatus().phase).not.toBe('off');
  });

  describe('the docked Status section, while the panel holding it stays mounted', () => {
    /** The shell, layout and space stores together, with Status open in the docked panel on `ds-a`. */
    async function openStatus() {
      const built = await build({}, { realChrome: true });
      const { h, store } = built;
      const chrome = built.chrome!;
      const reads = { status: 0, log: 0 };
      Object.assign(h.ports.lifecycle, {
        status: async (id: string) => {
          reads.status += 1;
          return {
            id,
            state: 'synced',
            sync: {},
            outbound: { queuedDiffs: 0, queuedBytes: 0, parkedDiffs: 0 },
            inbound: {},
            store: { links: 0, sharedLinks: 0, linksAdded: 0, linksRemoved: 0 },
            sharedWith: 1,
          };
        },
        languageLog: async () => {
          reads.log += 1;
          return { lines: [{ seq: reads.log, at: 0, level: 'info', text: `line ${reads.log}` }], next: reads.log };
        },
      });
      h.datasets.show('ds-a');
      await flush();
      vi.useFakeTimers();
      const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
      /** Time passing, with the frames a returning panel fades in over. */
      const settle = async () => {
        for (let i = 0; i < 3; i++) {
          await tick(200);
          h.platform.flushFrames();
        }
      };
      // An app opened at `/` starts on the About page, over everything.
      chrome.shell.closeView();
      chrome.shell.openSpaceSettings('status');
      await settle();
      // What the section does on being drawn, and it is not undone until the panel unmounts.
      store.watchSpaceStatus('ds-a', 'panel');
      await settle();

      const readsIn = async (ms: number) => {
        const before = { ...reads };
        await tick(ms);
        return { status: reads.status - before.status, log: reads.log - before.log };
      };
      const expectPolling = async () => {
        const got = await readsIn(20_000);
        expect(got.status).toBeGreaterThanOrEqual(4);
        expect(got.log).toBeGreaterThanOrEqual(9);
      };
      const expectStopped = async () => expect(await readsIn(60_000)).toEqual({ status: 0, log: 0 });
      return { ...built, chrome, settle, expectPolling, expectStopped };
    }

    /** A second panel on the same edge, to take the window over. */
    const COVER_DOCK = 'shell:test-cover';

    afterEach(() => {
      vi.useRealTimers();
      dockRegistry.remove(COVER_DOCK);
    });

    const covers: [string, (chrome: BuiltShell) => void, (chrome: BuiltShell) => void][] = [
      [
        'the lane is put away',
        ({ layout }) => layout.toggleStowLane(SPACE_SETTINGS_DOCK_ID),
        ({ layout }) => layout.toggleStowLane(SPACE_SETTINGS_DOCK_ID),
      ],
      [
        'every panel is put away',
        ({ layout }) => layout.togglePanelsHidden(),
        ({ layout }) => layout.togglePanelsHidden(),
      ],
      [
        'the floating card is folded',
        ({ layout }) => {
          layout.toggleDockDisplace(SPACE_SETTINGS_DOCK_ID);
          layout.toggleCollapseDock(SPACE_SETTINGS_DOCK_ID);
        },
        ({ layout }) => layout.toggleCollapseDock(SPACE_SETTINGS_DOCK_ID),
      ],
      [
        'another panel covers the window',
        ({ layout }) => {
          dockRegistry.register({
            id: COVER_DOCK,
            moduleId: SHELL_DOCK_STORE_ID,
            edge: 'spaceSettingsEdge',
            node: { type: 'Column' },
            order: 25,
          });
          layout.toggleMaximiseDock(COVER_DOCK);
        },
        ({ layout }) => layout.toggleMaximiseDock(COVER_DOCK),
      ],
      [
        'an overlay that is no space’s is opened over it',
        ({ shell }) => shell.openView('settings', '/devices'),
        ({ shell }) => shell.closeView(),
      ],
    ];

    it.each(covers)('stops reading while %s, and reads again once it is back', async (_name, cover, reveal) => {
      const { store, chrome, settle, expectPolling, expectStopped } = await openStatus();
      await expectPolling();
      const shown = store.spaceLog().text;

      cover(chrome);
      await settle();
      await expectStopped();
      // The section stays mounted, so what it shows is still there to come back to.
      expect(store.spaceStatus().phase).toBe('ready');
      expect(store.spaceLog().available).toBe(true);
      expect(store.spaceLog().text).toContain(shown);

      reveal(chrome);
      await settle();
      await expectPolling();
    });

    /** The Settings page for the docked panel's own space, opened over the panel — and landed there, as the overlay's router reports it. */
    const openPage = ({ shell }: BuiltShell) => {
      shell.openView('settings', '/spaces/space?id=ds-a');
      shell.rememberShellPath('/spaces/space?id=ds-a');
    };

    it('reads nothing while the Settings page for its space is on another tab', async () => {
      const { chrome, settle, expectStopped } = await openStatus();
      openPage(chrome);
      await settle();
      await expectStopped();
    });

    it('reads nothing once the Settings page leaves its Status tab', async () => {
      const { store, chrome, settle, expectPolling, expectStopped } = await openStatus();
      openPage(chrome);
      store.watchSpaceStatus('ds-a', 'page');
      await settle();
      await expectPolling();

      // The page's section is disposed; the panel's stays mounted under the page.
      store.unwatchSpaceStatus('ds-a', 'page');
      await settle();
      await expectStopped();
    });

    it('reads for the panel again once the Settings page over it closes', async () => {
      const { chrome, settle, expectPolling, expectStopped } = await openStatus();
      openPage(chrome);
      await settle();
      await expectStopped();

      chrome.shell.closeView();
      await settle();
      await expectPolling();
    });

    it('stays paused over a cover when the log was paused', async () => {
      const { store, chrome, settle } = await openStatus();
      store.followSpaceLog(false);
      chrome.layout.togglePanelsHidden();
      await settle();
      chrome.layout.togglePanelsHidden();
      await settle();
      expect(store.spaceLog().following).toBe(false);
    });
  });

  /** A dataset status the in-memory lifecycle does not answer until a test adds it. */
  const answeredStatus = (id: string) => ({
    id,
    state: 'synced' as const,
    sync: {},
    outbound: { queuedDiffs: 0, queuedBytes: 0, parkedDiffs: 0 },
    inbound: {},
    store: { links: 0, sharedLinks: 0, linksAdded: 0, linksRemoved: 0 },
    sharedWith: 1,
  });

  it('reads the space on screen while WE’s settings panel is open and the view is empty', async () => {
    const { h, store, chrome } = await build({}, { realChrome: true });
    const shell = chrome!.shell;
    // The app opens on About. The panel has to be the only reason Settings counts as up.
    shell.closeView();
    expect(shell.activeView()).toBe('');
    const reads: string[] = [];
    Object.assign(h.ports.lifecycle, {
      status: async (id: string) => {
        reads.push(id);
        return answeredStatus(id);
      },
    });
    h.datasets.track({ ...(await h.datasets.get('ds-a')), syncState: 'synced' });
    h.datasets.show('ds-a');
    vi.useFakeTimers();
    try {
      shell.openAppSettings();
      expect(shell.activeView()).toBe('');
      expect(shell.appSettingsOpen()).toBe(true);
      // At once, then every 30s: the space on screen, with no Status section drawn.
      await vi.advanceTimersByTimeAsync(0);
      expect(reads).toEqual(['ds-a']);
      await vi.advanceTimersByTimeAsync(29_000);
      expect(reads).toEqual(['ds-a']);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(reads).toEqual(['ds-a', 'ds-a']);

      shell.closeAppSettings();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reads).toEqual(['ds-a', 'ds-a']);
    } finally {
      vi.useRealTimers();
    }
    expect(store.spaceSync()['ds-a']).toEqual({ light: 'synced', label: 'Synced' });
  });

  it('reads the Settings page in the panel while the view is empty, and stops when the panel closes', async () => {
    const { h, store, chrome } = await build({}, { realChrome: true });
    const shell = chrome!.shell;
    shell.closeView();
    expect(shell.activeView()).toBe('');
    const reads: string[] = [];
    Object.assign(h.ports.lifecycle, {
      status: async (id: string) => {
        reads.push(id);
        return answeredStatus(id);
      },
    });
    vi.useFakeTimers();
    try {
      shell.openAppSettings('/spaces/space?id=ds-b');
      // The path counts once the panel's router reports it, as on the Settings page.
      shell.appSettingsPaths.remember('/spaces/space?id=ds-b');
      expect(shell.activeView()).toBe('');
      store.watchSpaceStatus('ds-b', 'page');
      // Every 5s: a Status section is drawn, so this is the page's read, not the space on screen.
      await vi.advanceTimersByTimeAsync(0);
      expect(reads).toEqual(['ds-b']);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(reads).toEqual(['ds-b', 'ds-b']);

      shell.closeAppSettings();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(reads).toEqual(['ds-b', 'ds-b']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('adds a pack’s roles only where they were asked for, and once', async () => {
    const { h, store } = await build();
    const handle = (await h.datasets.get('ds-a')).handle;
    const pack = SPACE_PACKS.find((p) => p.id === 'pack:stewards')!;
    const starter = { id: pack.id, records: pack.records };
    const roles = async () => (await Role.findAll(handle)).map((role) => role.name).sort();

    await store.addKit(starter, 'ds-a');
    expect(await roles()).toEqual([]);

    expect((await store.missingFromKit(starter, 'ds-a', { roles: true }))?.records).toHaveLength(4);
    await store.addKit(starter, 'ds-a', { roles: true });
    const added = ['Secretary', 'Steward', 'Treasurer', 'Welcomer'];
    expect(await roles()).toEqual(added);
    await store.addKit(starter, 'ds-a', { roles: true });
    expect(await roles()).toEqual(added);
  });

  it('goes to a space and reads its jobs there', async () => {
    const { h, store, policy, go } = await build();
    await store.loadSpaces();
    h.datasets.show('ds-a');
    go('/space/ds-a');
    await flush();
    expect(store.currentSpace()?.uuid).toBe('ds-a');
    expect(policy.rolesLoaded()).toBe(true);
    expect(store.vocabularyLoaded()).toBe(true);
    expect(policy.policy().loaded).toBe(true);
  });
});
