/**
 * The space store's modules-and-views part: which modules run here (registered, installed by this
 * agent, on in the space, not muted here), which sections the space has and this agent sees, the rail
 * of launchers, and the writes behind each switch.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { Space } from '@we/entities';
import type { ModuleDefinition } from '@we/module-shared';
import type { Setter } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createModuleStoreDeps } from '../src/shared/registries/moduleHostServices';
import { moduleRegistry } from '../src/shared/registries/moduleRegistry';
import { createSpaceModules, type SpaceModules } from '../src/shared/stores/space/modules';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { createSpaceWrites } from '../src/shared/stores/space/writes';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, type SpaceHarness, spaceHarness } from './support/spaceParts';

const host = { backend: 'inmemory', framework: 'solid' };
const mod = (id: string, overrides: Partial<ModuleDefinition> = {}): ModuleDefinition => ({
  manifest: { id, name: id },
  contributes: { slots: [{ anchor: 'dock-right', node: { type: 'Column' } }] },
  ...overrides,
});

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  const registered: string[] = [];

  function register(definition: ModuleDefinition) {
    const result = moduleRegistry.register(
      definition,
      host as never,
      createModuleStoreDeps({ signal: makePort().signal, effect: () => {} }),
    );
    expect(result.problems ?? []).toEqual([]);
    registered.push(definition.manifest.id);
  }

  beforeEach(() => {
    register(mod('notes'));
    register(mod('polls', { createStore: () => ({ open: () => false }) }));
    register(mod('pocket', { manifest: { id: 'pocket', name: 'Pocket', scope: 'agent' } }));
  });

  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    for (const id of registered.splice(0)) moduleRegistry.unregister(id);
    // What one case's operations drew belongs to that case's backend.
    testPredictions.clear();
  });

  interface Built {
    h: SpaceHarness;
    spaces: SpaceList;
    modules: SpaceModules;
    setOnScreen: Setter<Space | null>;
  }

  async function build(shell: Record<string, unknown> = { type: 'Column' }): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-root', name: 'we-root' },
    ]);
    await Space.create((await h.datasets.get('ds-a')).handle, {
      uuid: 'ds-a',
      name: 'The Allotment',
      enabledModules: ['notes', 'polls'],
    });
    h.datasets.setRoot('ds-root');
    const { reactivity } = h;
    let spaces!: SpaceList;
    let modules!: SpaceModules;
    let setOnScreen!: Setter<Space | null>;
    disposers.push(
      reactivity.root(() => {
        const [onScreen, writeOnScreen] = reactivity.signal<Space | null>(null);
        setOnScreen = writeOnScreen;
        spaces = createSpaceList({
          emailCheck: () => null,
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: {
            appTemplate: () => ({ type: 'Column' }),
            preloadSpaceTemplates: () => Promise.resolve(),
          } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        const writes = createSpaceWrites(h.ctx);
        modules = createSpaceModules({
          ...h.ctx,
          templateStore: {
            allTemplates: () => [],
            draftOf: () => undefined,
            defaultTemplateId: () => '',
            currentTemplate: shell,
            appTemplate: () => ({ type: 'Column' }),
          } as never,
          layoutStore: {
            dockGeometry: () => ({}),
            revealDock: () => {},
            toggleModulePanel: () => {},
          } as never,
          spaces,
          onScreen: { currentSpace: onScreen },
          writes,
        });
      }),
    );
    // As `wireHost` registers them.
    for (const [name, steps] of Object.entries(modules.hostSteps))
      disposers.push(h.ctx.operations.hostSteps(name, steps));
    await spaces.members.loadSpaces();
    h.datasets.show('ds-a');
    const ds = await h.datasets.get('ds-a');
    setOnScreen(spaces.heldSpace(ds)!);
    return { h, spaces, modules, setOnScreen };
  }

  /** What the space on screen's record now says, as the live read would bring it. */
  async function reread({ h, setOnScreen }: Built) {
    const ds = await h.datasets.get('ds-a');
    const [stored] = await Space.findAll(ds.handle, {});
    setOnScreen(stored);
  }

  it('installs everything registered until this agent decides, and pins the list when they do', async () => {
    const { h, modules } = await build();
    expect(modules.members.installedModules()).toEqual(['notes', 'polls', 'pocket']);
    await modules.members.setModuleInstalled('polls', false);
    expect(h.ctx.datasetStore.agentSettings()?.installedModules).toEqual(['notes', 'pocket']);
    expect(modules.members.installedModules()).toEqual(['notes', 'pocket']);
  });

  it('runs what is registered, installed, on in the space and not muted here — and agent modules anywhere', async () => {
    const built = await build();
    const { modules } = built;
    expect(modules.members.activeModules()).toEqual(['notes', 'polls', 'pocket']);
    // The gate the shell is lent answers the same.
    expect(modules.moduleGate('notes')).toBe(true);
    expect(modules.moduleGate('unknown')).toBe(false);

    // As Settings invokes it.
    const space = built.spaces.heldSpace(await built.h.datasets.get('ds-a'))!;
    await built.h.ctx.runCore('setModuleEnabled', { space: space.id, module: 'notes', on: false });
    await reread(built);
    expect(modules.members.enabledModules()).toEqual(['polls']);
    expect(modules.moduleGate('notes')).toBe(false);
    expect(modules.members.activeModules()).toEqual(['polls', 'pocket']);

    await modules.members.setModuleVisible('polls', false);
    await flush();
    expect(modules.members.activeModules()).toEqual(['pocket']);
    // The community's list is untouched by one agent hiding a module for themselves.
    expect(modules.members.enabledModules()).toEqual(['polls']);
  });

  it('lists the sections the community has, less those this agent hid — and gates routes on the first', async () => {
    const built = await build();
    const { modules } = built;
    const all = ['about', 'cards', 'graph', 'globe', 'boards', 'calendar'];
    expect(modules.members.enabledViewIds()).toEqual(all);

    await modules.members.setViewVisible('graph', false);
    await flush();
    expect(modules.members.spaceViews().map((view) => view.id)).toEqual(all.filter((id) => id !== 'graph'));
    expect(modules.members.viewNav().map((entry) => entry.path)).toContain('./cards');
    expect(modules.members.enabledViewIds()).toEqual(all);

    await modules.members.setViewEnabled('cards', false);
    await reread(built);
    expect(modules.members.enabledViewIds()).toEqual(all.filter((id) => id !== 'cards'));
  });

  it('says so when a section is switched in a space the list has no record of, rather than going on as though it was', async () => {
    const { modules } = await build();
    // we-root is a dataset the harness knows, with no Space record on the list: nowhere to keep the switch.
    await expect(modules.members.setViewEnabled('cards', true, 'ds-root')).rejects.toThrow(/no record yet/);
    // Nothing named is still nothing to do.
    await expect(modules.members.setViewEnabled('', true, 'ds-a')).resolves.toBeUndefined();
  });

  it('switches a section in a space whose record the list is not holding at that moment', async () => {
    const { h, modules } = await build();
    // A space just made, as its setup sees it: the record is written, and the list has not read it — as
    // when a new space drops out of the list while its record types are read again.
    const ds = await h.datasets.get('ds-root');
    await Space.create(ds.handle, { uuid: 'ds-root', name: 'Just made' });
    await modules.members.setViewEnabled('cards', true, 'ds-root');
    const [stored] = await Space.findAll(ds.handle, {});
    expect(stored.enabledViews).toContain('cards');
  });

  it('offers the page a slot draws as a view, for any template, and lists it among no slot’s choices', async () => {
    const { modules } = await build({
      type: 'Column',
      children: [
        {
          type: '$viewSlot',
          props: {
            id: 'flow',
            label: 'Flow',
            accepts: { subject: 'space' },
            subject: { $: "{ type: 'space' }" },
            default: { type: 'we-text', children: ['own'] },
          },
        },
      ],
    });
    const own = modules.members.slotViewPool().find((view) => view.id === 'slot:flow');
    expect(own?.schema.meta).toMatchObject({ name: 'Flow', role: 'view', draws: [{ subject: 'space' }] });
    // The page shown with no choice is no choice to pick, so the slot’s list leaves it out.
    expect(modules.members.viewSlots()[0].options.map((option) => option.id)).not.toContain('slot:flow');
  });

  it('offers the views that draw one type of record apart from a record slot’s choices, for the sidebar', async () => {
    const page = (id: string, draws: unknown[]) =>
      ({
        id,
        meta: { role: 'view', name: id, description: '', icon: 'flag', draws },
        type: 'Column',
      }) as never;
    moduleRegistry.unregister('notes');
    register(
      mod('notes', {
        contributes: {
          views: [
            page('goal-page', [{ subject: 'record', entity: 'StateOfAffair' }]),
            page('any-record', [{ subject: 'record' }]),
            page('map', [{ subject: 'space' }]),
          ],
        },
      }),
    );
    const { modules } = await build({
      type: 'Column',
      children: [
        {
          type: '$viewSlot',
          props: {
            id: 'inspector',
            label: 'Inspector',
            accepts: { subject: 'record' },
            subject: { $: "{ type: 'record', id: '' }" },
            default: { type: 'we-text', children: ['own'] },
          },
        },
        {
          type: '$viewSlot',
          props: {
            id: 'overview',
            label: 'Overview',
            accepts: { subject: 'space' },
            subject: { $: "{ type: 'space' }" },
            default: { type: 'we-text', children: ['own'] },
          },
        },
      ],
    });
    const [inspector, overview] = modules.members.viewSlots();
    // A choice for the slot fits whatever it shows: the view for any record, and not the goal's page.
    // (The built-in views of the deployment's bundles are in the pool too, so look for these by id.)
    const ids = (list?: { id: string }[]) => (list ?? []).map((option) => option.id);
    expect(ids(inspector.options)).toContain('any-record');
    expect(ids(inspector.options)).not.toContain('goal-page');
    expect(ids(inspector.options)).not.toContain('map');
    // The goal's page is offered per entity, with the entity it draws.
    expect(inspector.recordOptions).toContainEqual(
      expect.objectContaining({ id: 'goal-page', entity: 'StateOfAffair' }),
    );
    expect(ids(inspector.recordOptions)).not.toContain('any-record');
    // A slot that does not take any record has no such list.
    expect(overview.recordOptions).toBeUndefined();
  });

  it('hands the rail the same row while nothing about its button changes', async () => {
    const { modules, h } = await build();
    // Read before the module arrives, as the rail has by then.
    const before = modules.members.moduleLaunchers();
    register(
      mod('timer', {
        manifest: { id: 'timer', name: 'Timer', scope: 'agent' },
        contributes: { launchers: [{ icon: 'clock', label: 'Timer', action: 'start' }] },
        createStore: () => ({ start: () => {} }),
      }),
    );
    // The registry is not reactive, so the list is read again once something it follows changes.
    h.setAgentSettings({ installedModules: ['notes', 'polls', 'pocket', 'timer'] });
    const rows = modules.members.moduleLaunchers();
    const timer = rows.find((row) => row.id.startsWith('timer'));
    expect(timer).toMatchObject({ icon: 'clock', label: 'Timer', active: false });
    h.setAgentSettings({ installedModules: ['notes', 'polls', 'pocket', 'timer'], moduleSettings: '{}' } as never);
    expect(modules.members.moduleLaunchers().find((row) => row.id === timer!.id)).toBe(timer);
    expect(before).not.toBe(rows);
  });
});
