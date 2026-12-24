/**
 * The space store's navigation part: the space on screen — the list's row at once, then followed
 * live — what a setting still being saved shows, its collection and landmarks, the address a space is
 * reached at, and going to one and back.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { Space } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { VIEWS_MARKER } from '@we/schema-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createModuleStoreDeps,
  provideModuleHostServices,
  resetModuleHostServices,
} from '../src/shared/registries/moduleHostServices';
import { moduleRegistry } from '../src/shared/registries/moduleRegistry';
import { writeSpaceLandmark } from '../src/shared/spaceLandmarks';
import { sharedIdOf } from '../src/shared/stores/space/joining';
import { createSpaceNavigation, type SpaceNavigation } from '../src/shared/stores/space/navigation';
import { createSpaceOnScreen, type SpaceOnScreen } from '../src/shared/stores/space/onScreen';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  /** Whether the space on screen's template is still being chosen (its override unread). */
  let templatePending = () => false;
  afterEach(() => {
    templatePending = () => false;
    for (const dispose of disposers.splice(0)) dispose();
    resetModuleHostServices();
    testPredictions.clear();
  });

  interface Built {
    h: SpaceHarness;
    spaces: SpaceList;
    navigation: SpaceNavigation;
    onScreen: SpaceOnScreen;
    go: (path: string) => void;
    navigated: string[];
    /** What was written to the address's params, in order. */
    params: [string, unknown][];
  }

  async function build(
    callsInPlace: boolean | ((current: string | undefined) => boolean) = false,
    /** A template with sections: one enabled section, `about`, where an address naming none lands. */
    withSections = false,
  ): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
    ]);
    const { reactivity } = h;
    for (const id of ['ds-a', 'ds-b']) {
      await Space.create((await h.datasets.get(id)).handle, { uuid: id, name: `Space ${id}` });
    }
    const navigated: string[] = [];
    const params: [string, unknown][] = [];
    const installed = ['flux'];
    let setPath!: Setter<string>;
    let setQuery!: Setter<Record<string, string>>;
    let spaces!: SpaceList;
    let navigation!: SpaceNavigation;
    let onScreen!: SpaceOnScreen;
    disposers.push(
      reactivity.root(() => {
        const [path, writePath] = reactivity.signal('/');
        const [query, writeQuery] = reactivity.signal<Record<string, string>>({});
        setPath = writePath;
        setQuery = writeQuery;
        const segments = () => path().split('/').filter(Boolean);
        onScreen = createSpaceOnScreen(reactivity);
        spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments, navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        navigation = createSpaceNavigation({
          ...h.ctx,
          routeStore: {
            segments,
            currentPath: path,
            params: query,
            navigate: (to: string) => {
              navigated.push(to);
              const [where, search = ''] = to.split('?');
              writePath(where);
              writeQuery(Object.fromEntries(new URLSearchParams(search)));
            },
            setParam: (name: string, value: unknown) => void params.push([name, value]),
          },
          templateStore: {
            preloadSpaceTemplates: () => Promise.resolve(),
            spaceTemplatePending: () => templatePending(),
            // Read as the store reads it: the template of the space that is current now.
            get currentTemplate() {
              const inPlace =
                typeof callsInPlace === 'function'
                  ? callsInPlace(h.ctx.datasetStore.currentDataset()?.id)
                  : callsInPlace;
              return { meta: { callsInPlace: inPlace }, routes: withSections ? [{ path: VIEWS_MARKER }] : [] };
            },
          } as never,
          shellStore: { activeView: () => '', closeView: () => {} } as never,
          spaces,
          spaceRows: () =>
            spaces.spaceRows(() => ({
              canAdminister: false,
              modules: [],
              views: [],
              usesViews: true,
              templateOverride: '',
              themeOverride: '',
            })),
          onScreen,
          modules: {
            usesViewsFor: () => true,
            installedModules: () => installed,
            members: {
              routableViews: () => (withSections ? [{ id: 'about', segment: 'about' }] : []),
              spaceViews: () => [],
              enabledViewIds: () => (withSections ? ['about'] : []),
              viewNav: () => (withSections ? [{ segment: 'about' }] : []),
            } as never,
          },
        });
        // Lent to modules as the composition lends it (see `wireHost`).
        reactivity.onCleanup(provideModuleHostServices(navigation.moduleHostServices));
      }),
    );
    const go = (to: string) => {
      const [where, search = ''] = to.split('?');
      reactivity.batch(() => {
        setPath(where);
        setQuery(Object.fromEntries(new URLSearchParams(search)));
      });
    };
    return { h, spaces, navigation, onScreen, go, navigated, params };
  }

  it('follows the record of the space on screen, and the list follows the same read', async () => {
    const { h, spaces, navigation } = await build();
    h.datasets.show('ds-a');
    await flush();
    const ds = await h.datasets.get('ds-a');
    expect(navigation.members.currentSpace()?.name).toBe('Space ds-a');

    const [record] = await Space.findAll(ds.handle, {});
    await Space.update(ds.handle, record.id, { name: 'Renamed by a peer' });
    await flush();
    expect(navigation.members.currentSpace()?.name).toBe('Renamed by a peer');
    expect(spaces.heldSpace(ds)?.name).toBe('Renamed by a peer');

    h.datasets.show(null);
    await flush();
    expect(navigation.members.currentSpace()).toBeNull();
  });

  it('draws a write to the space’s record from the moment it is pressed, through the live read', async () => {
    const { h, navigation } = await build();
    h.datasets.show('ds-a');
    await flush();
    const ds = await h.datasets.get('ds-a');
    let land!: () => void;
    const landing = h.ctx.operations.invoke(
      'core.setThreadMode',
      { space: navigation.members.currentSpace()!.id, mode: 'flat' },
      { dataset: ds.handle, invoker: ME, before: () => new Promise<void>((resolve) => (land = resolve)) },
    );
    await vi.waitFor(() => expect(navigation.members.currentSpace()?.threadMode).toBe('flat'));
    land();
    await landing;
  });

  it('shows the list’s row for a space the moment it comes on screen, its collection with it', async () => {
    const { h, spaces, navigation } = await build();
    const ds = await h.datasets.get('ds-b');
    const [record] = await Space.findAll(ds.handle, {});
    await Space.update(ds.handle, record.id, { root: 'collection-b' });
    await spaces.members.loadSpaces();

    // Nothing the backend holds answers from here: what shows is what the list already held.
    const release = h.ports.holdReads();
    h.datasets.show('ds-b');
    expect(navigation.members.currentSpace()).toMatchObject({ name: 'Space ds-b' });
    expect(navigation.root()).toBe('collection-b');
    // What the Feed's first page is read from, lent to it as a module's `spaceRoot`.
    expect(createModuleStoreDeps(h.reactivity).spaceRoot?.()).toBe('collection-b');

    release();
    await flush();
    expect(navigation.root()).toBe('collection-b');
  });

  it('shows nothing for a space the list has not read, until the space’s own read answers', async () => {
    const { h, navigation } = await build();
    h.datasets.show('ds-a');
    await flush();
    const release = h.ports.holdReads();
    h.datasets.show('ds-b');
    // Never the space being left, under the new one's address.
    expect(navigation.members.currentSpace()).toBeNull();
    expect(navigation.root()).toBe('');
    release();
    await flush();
    expect(navigation.members.currentSpace()).toMatchObject({ name: 'Space ds-b' });
  });

  it('reads the space’s landmarks on entering it, and says when they are in', async () => {
    const { h, navigation } = await build();
    const ds = await h.datasets.get('ds-b');
    const [record] = await Space.findAll(ds.handle, {});
    await writeSpaceLandmark(ds.handle, record.id, 'board', 'board-1');
    h.datasets.show('ds-b');
    expect(navigation.members.landmarksLoaded()).toBe(false);
    await flush();
    expect(navigation.members.landmarks()).toEqual({ board: 'board-1' });
    expect(navigation.members.landmarksLoaded()).toBe(true);
  });

  it('names a space’s path, and says when the address names one the agent has not joined', async () => {
    const { go, navigation } = await build();
    expect(navigation.members.spacePath()).toBe('');
    go('/space/ds-a/about');
    expect(navigation.members.spacePath()).toBe('/space/ds-a');
    expect(navigation.members.routeSpaceUnjoined()).toBe(false);
    go('/space/shared-elsewhere');
    expect(navigation.members.routeSpaceUnjoined()).toBe(true);
  });

  it('says what stands at a space’s address: nothing yet, the space, or the gate to join it', async () => {
    const { go, navigation } = await build();
    expect(navigation.members.spaceGate()).toBe(null);
    go('/space/ds-a/about');
    // Held, but not on screen yet: nothing is drawn, rather than a guess.
    expect(navigation.members.spaceGate()).toBe('pending');
    await flush();
    expect(navigation.members.spaceGate()).toBe(null);
    // A shared space's id, which nobody here holds: the space on screen is let go, and the gate stands.
    go('/space/QmSharedElsewhere');
    await flush();
    expect(navigation.members.spaceGate()).toBe('join');
  });

  it('switches to the dataset the address names', async () => {
    const { h, go } = await build();
    go('/space/ds-b');
    await flush();
    expect(h.datasets.switched).toEqual(['ds-b']);
    expect(h.ctx.datasetStore.currentDataset()?.id).toBe('ds-b');
  });

  it('goes back to where somebody was in a space, query and all', async () => {
    const { h, go, navigation, navigated } = await build();
    go('/space/ds-a/board?call=c1');
    await flush();
    expect(h.ctx.datasetStore.currentDataset()?.id).toBe('ds-a');

    await navigation.members.navigateToSpace('ds-b');
    await flush();
    expect(navigated.at(-1)).toBe('/space/ds-b');
    await navigation.members.navigateToSpace('ds-a');
    expect(navigated.at(-1)).toBe('/space/ds-a/board?call=c1');
    // The space already on screen: its root, which is how the sidebar takes you home.
    await navigation.members.navigateToSpace('ds-a');
    expect(navigated.at(-1)).toBe('/space/ds-a');
  });

  it('tells only the installed apps, each at its own origin, which space was gone to', async () => {
    const host = { backend: 'ad4m', framework: 'solid' };
    const embed = (id: string, url: string) => ({
      manifest: { id, name: id, icon: 'app-window' },
      contributes: { embed: { url, allow: '' } },
    });
    moduleRegistry.register(embed('flux', 'https://flux.example/app/'), host);
    // Registered but not installed here: it hears nothing.
    moduleRegistry.register(embed('pad', 'https://pad.example/'), host);
    try {
      const { h, navigation } = await build();
      // Three frames: the installed app, the other app, and an embed out of a post.
      h.platform.setFrames(['https://flux.example', 'https://pad.example', 'https://elsewhere.example']);
      await navigation.members.navigateToSpace('ds-b');
      await flush();
      expect(h.platform.asked.posted).toEqual([
        { message: { type: 'NAVIGATE_PERSPECTIVE', communityId: 'ds-b' }, origin: 'https://flux.example' },
      ]);
    } finally {
      moduleRegistry.unregister('flux');
      moduleRegistry.unregister('pad');
    }
  });

  it('tells an app registered at a relative address, at the origin of the page that loads it', async () => {
    const host = { backend: 'ad4m', framework: 'solid' };
    moduleRegistry.register(
      {
        manifest: { id: 'flux', name: 'flux', icon: 'app-window' },
        contributes: { embed: { url: '../flux/app/dist', allow: '' } },
      },
      host,
    );
    try {
      const { h, navigation } = await build();
      // The frame's src resolves against the page, so it is at the page's own origin.
      h.platform.setFrames(['http://we.test']);
      await navigation.members.navigateToSpace('ds-b');
      await flush();
      expect(h.platform.asked.posted).toEqual([
        { message: { type: 'NAVIGATE_PERSPECTIVE', communityId: 'ds-b' }, origin: 'http://we.test' },
      ]);
    } finally {
      moduleRegistry.unregister('flux');
    }
  });

  describe('a call in a template that draws calls in place', () => {
    it('names the call at once where it is in the space on screen', async () => {
      const { h, go, navigated, params } = await build(true);
      await h.ports.lifecycle.publish('ds-a');
      h.datasets.track(await h.datasets.get('ds-a'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-a')!.sharedUri!;
      go(`/space/${sharedIdOf(uri)}`);
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await flush();
      expect(navigated).toEqual([]);
      expect(params).toEqual([['call', 'rec-1']]);
    });

    it('names the call when the address reaches the call’s space by the id it has on this device', async () => {
      const { h, go, navigated, params } = await build(true);
      await h.ports.lifecycle.publish('ds-b');
      h.datasets.track(await h.datasets.get('ds-b'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
      await h.ctx.datasetStore.switchDataset('ds-b');
      go('/space/ds-b');
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await flush();
      expect(navigated).toEqual([]);
      expect(params).toEqual([['call', 'rec-1']]);
    });

    it('goes to the call’s space first where it is in another, and then names it', async () => {
      const { h, go, navigated, params } = await build(true);
      await h.ports.lifecycle.publish('ds-b');
      h.datasets.track(await h.datasets.get('ds-b'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
      h.datasets.show('ds-a');
      await flush();
      go('/space/ds-a');
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await vi.waitFor(() => expect(params).toEqual([['call', 'rec-1']]));
      expect(navigated.at(-1)).toContain(sharedIdOf(uri));
    });

    it('chooses from the call’s space, not the one it leaves: in place here, a page there', async () => {
      const { h, go, navigated, params } = await build((current) => current === 'ds-a');
      await h.ports.lifecycle.publish('ds-b');
      h.datasets.track(await h.datasets.get('ds-b'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
      await h.ctx.datasetStore.switchDataset('ds-a');
      go('/space/ds-a');
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await vi.waitFor(() => expect(navigated.at(-1)).toContain('record/CollectionBlock'));
      expect(navigated.at(-1)).toContain('call=rec-1');
      expect(params).toEqual([]);
    });

    it('chooses from the call’s space, not the one it leaves: a page here, in place there', async () => {
      const { h, go, navigated, params } = await build((current) => current === 'ds-b');
      await h.ports.lifecycle.publish('ds-b');
      h.datasets.track(await h.datasets.get('ds-b'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
      await h.ctx.datasetStore.switchDataset('ds-a');
      go('/space/ds-a');
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await vi.waitFor(() => expect(params).toEqual([['call', 'rec-1']]));
      expect(navigated.some((to) => to.includes('record/CollectionBlock'))).toBe(false);
    });
  });

  it('waits for the call’s space to settle on its template before choosing a page or in place', async () => {
    let settled = false;
    // The warm template draws calls in place until the person's override for the space is read.
    const { h, go, navigated, params } = await build(() => !settled);
    templatePending = () => !settled;
    await h.ports.lifecycle.publish('ds-b');
    h.datasets.track(await h.datasets.get('ds-b'));
    const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
    await h.ctx.datasetStore.switchDataset('ds-a');
    go('/space/ds-a');
    createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
    await flush();
    expect(params).toEqual([]);
    settled = true;
    await vi.waitFor(() => expect(navigated.at(-1)).toContain('record/CollectionBlock'));
    expect(navigated.at(-1)).toContain('call=rec-1');
    expect(params).toEqual([]);
  });

  it('does not take the person back to the call when they left its space while it settled', async () => {
    let settled = false;
    const { h, go, navigated, params } = await build(() => !settled);
    templatePending = () => !settled;
    await h.ports.lifecycle.publish('ds-b');
    h.datasets.track(await h.datasets.get('ds-b'));
    const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
    await h.ctx.datasetStore.switchDataset('ds-a');
    go('/space/ds-a');
    createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
    await vi.waitFor(() => expect(navigated.at(-1)).toContain(sharedIdOf(uri)));
    // The person goes elsewhere before the call's space has its template.
    go('/space/ds-a');
    settled = true;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(navigated.some((to) => to.includes('record/CollectionBlock'))).toBe(false);
    expect(params).toEqual([]);
  });

  it('does not take the person to the call when they opened another page of its space while it settled', async () => {
    let settled = false;
    const { h, go, navigated, params } = await build(false);
    templatePending = () => !settled;
    await h.ports.lifecycle.publish('ds-b');
    h.datasets.track(await h.datasets.get('ds-b'));
    const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
    await h.ctx.datasetStore.switchDataset('ds-b');
    go(`/space/${sharedIdOf(uri)}`);
    createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
    await flush();
    // The call's space is on screen but has no template yet; the person picks one of its other pages.
    go(`/space/${sharedIdOf(uri)}/chat`);
    settled = true;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(navigated.some((to) => to.includes('record/CollectionBlock'))).toBe(false);
    expect(params).toEqual([]);
  });

  it('still takes the person to the call when the address names its space by the local id', async () => {
    let settled = false;
    const { h, go, navigated } = await build(() => !settled);
    templatePending = () => !settled;
    await h.ports.lifecycle.publish('ds-b');
    h.datasets.track(await h.datasets.get('ds-b'));
    const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
    await h.ctx.datasetStore.switchDataset('ds-a');
    go('/space/ds-a');
    createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
    await vi.waitFor(() => expect(navigated.at(-1)).toContain(sharedIdOf(uri)));
    // A remembered address of the same space, by the id the space has on this device.
    go('/space/ds-b');
    settled = true;
    await vi.waitFor(() => expect(navigated.at(-1)).toContain('record/CollectionBlock'));
    expect(navigated.at(-1)).toContain('call=rec-1');
  });

  describe('in a template with sections, whose landing correction moves a bare space address', () => {
    it('still takes the person to the call when the space on screen is corrected to its first section', async () => {
      let settled = false;
      const { h, go, navigated } = await build(false, true);
      templatePending = () => !settled;
      await h.ports.lifecycle.publish('ds-b');
      h.datasets.track(await h.datasets.get('ds-b'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
      await h.ctx.datasetStore.switchDataset('ds-b');
      go(`/space/${sharedIdOf(uri)}`);
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await flush();
      // The template settles and its section guard rewrites the bare address, nobody having moved.
      settled = true;
      go(`/space/${sharedIdOf(uri)}/about`);
      await vi.waitFor(() => expect(navigated.at(-1)).toContain('record/CollectionBlock'));
      expect(navigated.at(-1)).toContain('call=rec-1');
    });

    it('still takes the person to the call when arriving at the space is corrected to its first section', async () => {
      let settled = false;
      const { h, go, navigated } = await build(false, true);
      templatePending = () => !settled;
      await h.ports.lifecycle.publish('ds-b');
      h.datasets.track(await h.datasets.get('ds-b'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
      await h.ctx.datasetStore.switchDataset('ds-a');
      go('/space/ds-a');
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await vi.waitFor(() => expect(navigated.at(-1)).toContain(sharedIdOf(uri)));
      settled = true;
      go(`/space/${sharedIdOf(uri)}/about`);
      await vi.waitFor(() => expect(navigated.at(-1)).toContain('record/CollectionBlock'));
      expect(navigated.at(-1)).toContain('call=rec-1');
    });

    it('does not take the person to the call when they chose a page other than the correction', async () => {
      let settled = false;
      const { h, go, navigated, params } = await build(false, true);
      templatePending = () => !settled;
      await h.ports.lifecycle.publish('ds-b');
      h.datasets.track(await h.datasets.get('ds-b'));
      const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-b')!.sharedUri!;
      await h.ctx.datasetStore.switchDataset('ds-b');
      go(`/space/${sharedIdOf(uri)}`);
      createModuleStoreDeps(h.reactivity).showCallPage!('rec-1', uri);
      await flush();
      go(`/space/${sharedIdOf(uri)}/chat`);
      settled = true;
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(navigated.some((to) => to.includes('record/CollectionBlock'))).toBe(false);
      expect(params).toEqual([]);
    });
  });

  it('tells a module which dataset went, by the uri it holds for it', async () => {
    const { h } = await build();
    await h.ports.lifecycle.publish('ds-a');
    h.datasets.track(await h.datasets.get('ds-a'));
    const uri = h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-a')?.sharedUri;
    expect(uri).toBeTruthy();
    const heard: string[] = [];
    const stop = createModuleStoreDeps(h.reactivity).datasets!.onRemoved!((removed) => void heard.push(removed));
    await h.ctx.datasetStore.removeDataset('ds-a');
    // A personal space has no uri, and no module anchors to one.
    await h.ctx.datasetStore.removeDataset('ds-b');
    expect(heard).toEqual([uri]);
    stop();
  });
});
