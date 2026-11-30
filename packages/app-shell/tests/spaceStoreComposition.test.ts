/**
 * The space store composed whole, as `BootController` builds it, under each reactivity port: no part
 * reads a later one while the store is being built, the spaces list is answered by the parts that own
 * its columns, and it returns what it lends — to the template, theme, app, shell, record and shape
 * stores, and to the registries below them — rather than reaching into them; the composition makes
 * every hand-over (see `wireHost`).
 */
import { Space } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { afterEach, describe, expect, it } from 'vitest';

import type { SpaceAppearance } from '../src/shared/spaceAppearance';
import {
  createSpaceStore,
  type SpaceStore,
  type SpaceStoreLends,
  type SpaceStoreParts,
} from '../src/shared/stores/SpaceStore';
import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';
import { createTaskWorkflowLive } from '../src/shared/taskWorkflowLive';
import { reactivityPorts } from './support/engines';
import { testOperations } from './support/operations';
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
    go: Setter<string>;
    dispose: () => void;
  }

  async function build(): Promise<Built> {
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
    let go!: Setter<string>;
    const dispose = reactivity.root(() => {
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
          interpretationCandidates: () => [],
          interpretationCandidatesLoaded: () => true,
          interpretationCandidatesFor: () => Promise.resolve({ candidates: [], installed: [] }),
        } as never,
        shellStore: {
          activeShellView: () => null,
          closeShellView: () => {},
          dockGeometry: () => ({}),
          revealDock: () => {},
          toggleModulePanel: () => {},
        } as never,
        templateStore: {
          appTemplate: () => null,
          preloadSpaceTemplates: () => Promise.resolve(),
          currentTemplate: { type: 'Column' },
          allTemplates: () => [],
          draftOf: () => undefined,
          defaultTemplateId: () => '',
        } as never,
        host: {
          signalOrder: { reset: () => {} },
          taskWorkflowLive: createTaskWorkflowLive(reactivity.signal),
        },
      }));
      // As `composeStores` hands it over.
      lent.appearance.push(lends.appearance);
    });
    disposers.push(dispose);
    return { h, store, lent, lends, parts, go, dispose };
  }

  it('builds whole, with every part’s members on the one store', async () => {
    const { store } = await build();
    for (const member of [
      'mySpaces',
      'currentSpace',
      'viewNav',
      'autoInterpret',
      'roles',
      'taskStates',
      'involvementTypes',
      'unreadNodeIds',
      'createPost',
      'moveCardToColumn',
      'members',
      'spaceList',
      'exportCallTranscript',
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
      lends.spaceGate,
      lends.moduleGate,
      lends.vocabularies,
      lends.moduleSettings,
      lends.writeCheck,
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
    expect(store.approveTaskMove).toBe(parts.taskWorkflow.members.approveTaskMove);
    expect(parts.taskWorkflow.archivedWorkflows).toBe(store.archivedWorkflows);
  });

  it('answers the spaces list from the parts that own its columns', async () => {
    const { store, lent } = await build();
    await store.loadSpaces();
    await flush();
    const row = store.spaceList().find((entry) => entry.id === 'ds-a');
    expect(row).toMatchObject({ name: 'The Allotment', canAdminister: true });
    expect(lent.appearance[0].spaces().map((space) => space.uuid)).toEqual(['ds-a']);
  });

  it('goes to a space and reads its jobs there', async () => {
    const { h, store, go } = await build();
    await store.loadSpaces();
    h.datasets.show('ds-a');
    go('/space/ds-a');
    await flush();
    expect(store.currentSpace()?.uuid).toBe('ds-a');
    expect(store.rolesLoaded()).toBe(true);
    expect(store.taskStatesLoaded()).toBe(true);
    expect(store.involvementTypesLoaded()).toBe(true);
    expect(store.policy().loaded).toBe(true);
  });
});
