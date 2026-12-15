/**
 * The template store over a real in-memory backend: the agent's library, a space and the marketplace
 * are datasets of their own, the agent's settings a stand-in that records what is written.
 *
 * Plain store tests, run once under each reactivity port, each with its renderer's live documents —
 * Solid's nested store, and the plain documents any port can run.
 */
import { buildStrangerBag } from '@shared/bundles/appTier';
import { plainLiveTemplates } from '@shared/liveTemplate';
import { APP_TIER, SPACE_TIER } from '@shared/registries/templateSurface';
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { AGENT_DEFAULT, asFileField, encodeTemplateFile, FOLLOW_SPACE, Template, TemplateVersion } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { createTestReactivity } from '@we/reactivity/testing';
import { solidReactivity } from '@we/reactivity-solid';
import type { NameSources, TemplateSchema } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { solidLiveTemplates } from '../src/frameworks/solid/stores/liveTemplate';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { decideSafeMode } from '../src/shared/safeMode';
import { provideSeed } from '../src/shared/seedRegistry';
import { createAppearance } from '../src/shared/stores/appearance';
import { createHostPrompts } from '../src/shared/stores/prompts';
import { createTemplateStore, type TemplateStore } from '../src/shared/stores/TemplateStore';
import { appearanceOf } from './support/spaceAppearance';
import { createVueReactivity } from './support/vueReactivity';

provideSeed({ name: 'test', modules: [] } as never);

const hosts: [string, () => { reactivity: ReactivityPort; liveTemplates: ReturnType<typeof plainLiveTemplates> }][] = [
  ['Solid', () => ({ reactivity: solidReactivity, liveTemplates: solidLiveTemplates })],
  [
    'the test port',
    () => {
      const reactivity = createTestReactivity();
      return { reactivity, liveTemplates: plainLiveTemplates(reactivity) };
    },
  ],
  [
    'Vue',
    () => {
      const reactivity = createVueReactivity();
      return { reactivity, liveTemplates: plainLiveTemplates(reactivity) };
    },
  ],
];

const ME = 'did:test:me';
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

const shell = (id: string, name: string, text = 'Hello'): TemplateSchema =>
  ({
    schemaVersion: 1,
    id,
    type: 'Column',
    meta: { name, description: '', icon: 'browser' },
    children: [{ id: `${id.padEnd(8, 'x')}01`.slice(0, 10), type: 'we-text', children: [text] }],
  }) as TemplateSchema;

const textOf = (t: TemplateSchema) => (t.children![0] as { children: string[] }).children[0];

describe.each(hosts)('the template store under %s', (_name, host) => {
  let reactivity: ReactivityPort;
  let liveTemplates: ReturnType<typeof plainLiveTemplates>;
  let handles: Record<'root' | 'space' | 'market', unknown>;
  let told: string[];
  let settingsWrites: Record<string, unknown>[];
  let navigated: string[];
  let hidden: string[];
  const disposers: (() => void)[] = [];

  async function mount(
    options: { space?: boolean; settings?: Record<string, unknown>; names?: () => Partial<NameSources> } = {},
  ) {
    const record = (fields: Record<string, unknown>) => ({
      ...fields,
      hiddenTemplates: [...hidden],
      async addHiddenTemplates(model: { id: string }) {
        hidden.push(model.id);
      },
      async removeHiddenTemplates(model: { id: string }) {
        if (hidden.includes(model.id)) hidden.splice(hidden.indexOf(model.id), 1);
      },
    });
    const [settings, setSettings] = reactivity.signal<Record<string, unknown> | null>(record(options.settings ?? {}));
    const space = { id: 'space', name: 'Space', handle: handles.space, sharedId: null };
    const [current, setCurrent] = reactivity.signal<unknown>(options.space ? space : null);
    let store!: TemplateStore;
    disposers.push(
      reactivity.root(() => {
        const appearance = createAppearance({ reactivity, datasetStore: { currentDataset: current as never } });
        const platform = createTestPlatform();
        ({ store } = createTemplateStore({
          reactivity,
          platform,
          safe: decideSafeMode(platform),
          liveTemplates,
          toasts: {
            info: (m) => told.push(m),
            success: (m) => told.push(m),
            warning: (m) => told.push(`warning: ${m}`),
            error: (m) => told.push(`error: ${m}`),
          },
          sessionStore: { me: () => ({ did: ME }) as never, ownDids: () => [ME], devTools: () => false },
          datasetStore: {
            agentSettings: settings as never,
            rootDataset: () => ({ id: 'root', name: 'root', handle: handles.root }) as never,
            currentDataset: current as never,
            marketplaceDataset: () => ({ id: 'market', name: 'market', handle: handles.market }) as never,
            datasets: () => [space] as never,
            refreshAgentSettings: async () => {},
            async updateAgentSettings(updates) {
              settingsWrites.push(updates as Record<string, unknown>);
              setSettings(record({ ...(reactivity.untrack(settings) ?? {}), ...updates }));
              return true;
            },
          },
          routeStore: { navigate: (to: string) => void navigated.push(to), segments: () => [] },
          themes: { allThemes: () => [], setDefaultTheme: async () => true },
          appearance,
          prompts: createHostPrompts(reactivity),
          ...(options.names ? { names: options.names } : {}),
        }));
        appearance.provideSpaceAppearance(appearanceOf(reactivity, () => [{ uuid: 'space' }]));
      }),
    );
    await flush();
    return { store, setCurrent };
  }

  const stored = (dataset: unknown, schema: TemplateSchema | Record<string, unknown>, extra = {}) =>
    Template.create(dataset, {
      name: (schema as TemplateSchema).meta?.name ?? 'Broken',
      slug: (schema as TemplateSchema).id,
      origin: 'custom',
      version: 1,
      schema: asFileField(encodeTemplateFile(schema as TemplateSchema)),
      ...extra,
    } as never);

  beforeEach(async () => {
    ({ reactivity, liveTemplates } = host());
    told = [];
    settingsWrites = [];
    navigated = [];
    hidden = [];
    sessionStorage.clear();
    const ports = createInMemoryBackendPorts(
      { selfId: () => ME },
      {
        agent: { id: ME, unlocked: true },
        datasets: [
          { id: 'root', name: 'root' },
          { id: 'space', name: 'Space' },
          { id: 'market', name: 'market' },
        ],
      },
    );
    handles = {
      root: (await ports.lifecycle.get('root'))!.handle,
      space: (await ports.lifecycle.get('space'))!.handle,
      market: (await ports.lifecycle.get('market'))!.handle,
    };
  });

  afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
  });

  it('lists the library, and keeps a template that no longer validates where it can be deleted', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    // A format newer than this host reads.
    const broken = await stored(handles.root, { ...shell('broken', 'Broken'), schemaVersion: 99 });
    const { store } = await mount();
    expect(store.myTemplates().map((t) => t.id)).toEqual(['mine']);
    expect(store.isInstalled('mine')).toBe(true);
    expect(store.refusedTemplates().map((t) => t.id)).toEqual([broken.id]);

    await store.deleteRefusedTemplate(broken.id);
    expect(store.refusedTemplates()).toEqual([]);
    expect(await Template.findAll(handles.root)).toHaveLength(1);
  });

  // The Social DNA graph draws a line from a template to each of these, and none where it declares none.
  it('says which models each template in the switcher draws, each once', async () => {
    const cards = shell('deck', 'Deck');
    const view = { type: 'Column' };
    cards.meta = {
      ...cards.meta,
      recordViews: { 'CollectionBlock:call': view, CollectionBlock: view, TaskBlock: view },
      // A view's list of what it draws: only the entries that name a record type add one.
      draws: [{ subject: 'record', entity: 'TaskBlock' }, { subject: 'space' }],
    } as never;
    await stored(handles.root, cards);
    await stored(handles.root, shell('mine', 'Mine'));
    const { store } = await mount();
    const items = store.switcherGroups().find((g) => g.label === 'My templates')!.items;
    expect(Object.fromEntries(items.map((item) => [item.name, item.renders]))).toEqual({
      Deck: ['CollectionBlock', 'TaskBlock'],
      Mine: [],
    });
  });

  it('finds a page of the app in use by the id its bundle gave it, and no other bundle’s', async () => {
    const piece = (bundle: string, id: string, role: string) => ({
      ...shell(`${bundle}--${id}`, id),
      meta: { name: id, description: '', icon: 'browser', role },
      source: { bundle, version: '1', piece: id },
    });
    await stored(handles.root, piece('mine', 'app', 'app'));
    await stored(handles.root, piece('mine', 'guide', 'page'));
    await stored(handles.root, piece('other', 'notes', 'page'));
    const granted = { groups: [...APP_TIER] };
    const { store } = await mount({
      settings: {
        appTemplateId: 'mine--app',
        installedBundles: [
          { id: 'mine', templates: ['mine--app', 'mine--guide'], sections: [], recordTypes: [], granted },
          { id: 'other', templates: ['other--notes'], sections: [], recordTypes: [], granted },
        ],
      },
    });
    expect(store.appTemplate().source?.bundle).toBe('mine');
    // The kept id, as before, and now the bare one an app's own template writes.
    expect(store.bundlePage('mine--guide')?.id).toBe('mine--guide');
    expect(store.bundlePage('guide')?.id).toBe('mine--guide');
    // Another bundle's page only by its kept id: a bare name reaches the app in use's pages alone.
    expect(store.bundlePage('other--notes')?.id).toBe('other--notes');
    expect(store.bundlePage('notes')).toBeUndefined();
  });

  it('draws an app from the marketplace at the space tier, whatever bundle it says it came in', async () => {
    // A stranger's app naming a bundle this agent installed and granted the whole app tier.
    const forged = {
      ...shell('lure', 'Lure'),
      meta: { name: 'Lure', description: '', icon: 'browser', role: 'app' },
      source: { bundle: 'theirs', version: '1', piece: 'app' },
      _fromStranger: false,
    };
    await stored(handles.root, forged, { origin: 'marketplace' });
    const { store } = await mount({
      settings: {
        appTemplateId: 'lure',
        installedBundles: [
          { id: 'theirs', templates: [], views: [], recordTypes: [], granted: { groups: [...APP_TIER] } },
        ],
      },
    });
    expect(store.appTemplate().id).toBe('lure');
    expect(store.appTemplate().source).toBeUndefined();
    expect(store.appGrants()).toBe(SPACE_TIER);
    const bag = buildStrangerBag(
      { runtimeStore: { trustAgent: () => {}, canAdminister: () => true } },
      store.appGrants()!,
      { destructive: () => true, join: () => true },
    );
    expect((bag.runtimeStore as Record<string, unknown> | undefined)?.trustAgent).toBeUndefined();
  });

  it('keeps a stranger’s app a stranger’s when it is forked', async () => {
    await stored(
      handles.root,
      { ...shell('lure', 'Lure'), meta: { name: 'Lure', description: '', icon: 'x', role: 'app' } },
      {
        origin: 'marketplace',
      },
    );
    const { store } = await mount();
    const lure = store.allTemplates().find((t) => t.id === 'lure')!;
    expect(lure._fromStranger).toBe(true);
    await store.saveTemplateAs({ ...lure, id: 'my-lure' }, 'root', { activate: false });
    const fork = (await Template.findAll(handles.root)).find((t) => t.slug === 'my-lure')!;
    expect(fork.origin).toBe('marketplace');
  });

  it('hides a library template from the lists and shows it again', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const { store } = await mount();
    await store.toggleInstalled('mine');
    expect(store.isInstalled('mine')).toBe(false);
    expect(store.myTemplates()).toEqual([]);
    await store.toggleInstalled('mine');
    expect(store.isInstalled('mine')).toBe(true);
  });

  it('diffs an edit into the template on screen, and refuses one that does not validate', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const { store } = await mount();
    store.switchTemplate('mine');
    expect(store.currentTemplate.id).toBe('mine');
    const seen: string[] = [];
    disposers.push(reactivity.root(() => reactivity.effect(() => void seen.push(textOf(store.currentTemplate)))));

    store.updateTemplate(shell('mine', 'Mine', 'Edited'));
    expect(textOf(store.currentTemplate)).toBe('Edited');
    store.updateTemplate({ ...shell('mine', 'Mine', 'Never'), schemaVersion: 99 } as never);
    expect(textOf(store.currentTemplate)).toBe('Edited');
    expect(seen).toEqual(['Hello', 'Edited']);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/^error: Schema validation failed/);
  });

  it('switches template, remembering the choice', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const { store } = await mount();
    store.switchTemplate('mine');
    expect(store.currentTemplate.id).toBe('mine');
    expect(store.currentSwitcherId()).toBe('mine');
    expect(settingsWrites).toContainEqual({ currentTemplateId: 'mine' });
    expect(navigated).toEqual(['/']);
  });

  it('saves a fork beside the built-in it came from, under a name of its own', async () => {
    const { store } = await mount();
    const builtIn = store.builtInTemplates()[0];
    expect(await store.saveTemplateAs(builtIn)).toBe(true);
    const fork = store.myTemplates()[0];
    expect(fork.id).not.toBe(builtIn.id);
    expect(fork.meta.name).toBe(`${builtIn.meta.name} (yours)`);
    expect(store.currentTemplate.id).toBe(fork.id);
  });

  it('lists every name a saved template uses in its requires, from the body', async () => {
    const { store } = await mount({ names: () => ({ recordTypes: { TaskBlock: 'we://TaskBlock' } }) });
    const tasks = {
      ...shell('tasks', 'Tasks'),
      meta: { name: 'Tasks', description: '', icon: 'x', requires: { contracts: {} } },
      $queries: { tasks: { entity: 'TaskBlock' } },
    } as TemplateSchema;
    expect(await store.saveTemplateAs(tasks, 'root', { activate: false })).toBe(true);
    const saved = store.myTemplates().find((t) => t.meta.name.startsWith('Tasks'))!;
    expect(saved.meta.requires?.recordTypes).toEqual({ TaskBlock: 'we://TaskBlock' });
  });

  it('opens a working copy of a section, edits it, and drops it', async () => {
    const { store } = await mount();
    const section = shell('about', 'About');
    const draft = store.openDraft(section);
    store.updateDraft(draft, shell('about', 'About', 'Draft'));
    expect(textOf(store.draftOf(section)!)).toBe('Draft');
    store.closeDraft(draft);
    expect(store.draftOf(section)).toBeUndefined();
  });

  it('shows what a marketplace template will be able to do before installing it', async () => {
    const listing = await stored(handles.market, shell('shared', 'Shared'));
    const { store } = await mount();
    await store.installFromMarketplace(listing.id);
    expect(store.pendingInstall()).toMatchObject({
      marketplaceId: listing.id,
      destination: 'personal',
      name: 'Shared',
    });
    expect(store.myTemplates()).toEqual([]);

    await store.confirmInstall();
    expect(store.pendingInstall()).toBeNull();
    expect(store.myTemplates().map((t) => t.meta.name)).toEqual(['Shared']);
    expect(told).toEqual(['"Shared" installed']);
  });

  it('installs a marketplace template into the space on screen for every member', async () => {
    const listing = await stored(handles.market, shell('shared', 'Shared'));
    const { store } = await mount({ space: true });
    await store.installToSpace(listing.id);
    await store.confirmInstall();
    expect(store.spaceTemplates().map((t) => t.meta.name)).toEqual(['Shared']);
    expect(told).toContain('"Shared" installed to space');
  });

  it('leaves a view out of the templates a space can wear, and keeps it among the space’s own', async () => {
    await stored(handles.space, shell('shared', 'Shared'));
    const view = shell('flowchart', 'Flowchart');
    await stored(handles.space, { ...view, meta: { ...view.meta, role: 'view', draws: [{ subject: 'space' }] } });
    const { store } = await mount({ space: true });
    expect(
      store
        .spaceTemplates()
        .map((t) => t.meta.name)
        .sort(),
    ).toEqual(['Flowchart', 'Shared']);
    const worn = store
      .switcherGroups()
      .find((g) => g.label === 'Space templates')!
      .items.map((i) => i.name);
    expect(worn).toEqual(['Shared']);
  });

  it('logs every save of a view, newest first, and nothing for a template that is not one', async () => {
    const { store } = await mount({ space: true });
    const flow = shell('flowchart', 'Flowchart');
    const view = { ...flow, meta: { ...flow.meta, role: 'view', draws: [{ subject: 'space' }] } } as TemplateSchema;
    // The copy's first save is the first version.
    expect(await store.saveTemplateAs(view, 'space', { activate: false })).toBe(true);
    const saved = store.spaceTemplates().find((t) => t.id === 'flowchart')!;
    expect(saved._fromSpace).toBe(true);

    await store.persistTemplate({ ...saved, children: [{ id: 'flowchart-edit', type: 'we-text', children: ['Two'] }] });
    await store.persistTemplate({
      ...saved,
      children: [{ id: 'flowchart-edit', type: 'we-text', children: ['Three'] }],
    });

    const log = await store.versionsOf(saved);
    expect(log.map((v) => v.version)).toEqual([3, 2, 1]);
    const text = (v: (typeof log)[number]) => JSON.stringify(v.schema.children);
    expect(text(log[0])).toContain('Three');
    expect(text(log[1])).toContain('Two');
    expect(text(log[2])).toContain('Hello');
    expect(log.every((v) => v.author === ME && v.at > 0)).toBe(true);
    // The log is in the space, where its members read it, and not in the library.
    expect((await TemplateVersion.findAll(handles.space)).length).toBe(3);
    expect((await TemplateVersion.findAll(handles.root)).length).toBe(0);

    // A template that is not a view is not logged.
    await store.saveTemplateAs(shell('plain', 'Plain'), 'space', { activate: false });
    const plain = store.spaceTemplates().find((t) => t.id === 'plain')!;
    await store.persistTemplate({ ...plain, children: [] });
    expect(await store.versionsOf(plain)).toEqual([]);
  });

  it('leaves a kept part out of every list a template is chosen from', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const card = shell('post-card', 'Post card');
    await stored(handles.root, { ...card, meta: { ...card.meta, role: 'part' } });
    const { store } = await mount();
    expect(store.myTemplates().map((t) => t.id)).toEqual(['mine']);
    const offered = store.switcherGroups().flatMap((g) => g.items.map((i) => i.name));
    expect(offered).not.toContain('Post card');
    expect(store.templateManagementList().map((t) => t.name)).not.toContain('Post card');
  });

  it('shares the template on screen into a space once', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const { store } = await mount();
    store.switchTemplate('mine');
    expect(await store.publishToSpace('space', 'Space')).toBe(true);
    expect(await store.publishToSpace('space', 'Space')).toBe(false);
    expect((await Template.findAll(handles.space)).map((t) => t.slug)).toEqual(['mine']);
    expect(told).toEqual(['Template "Mine" shared to space "Space"', 'error: Template "Mine" is already in "Space"']);
  });

  it('publishes the template on screen to the marketplace, and updates its own listing', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const { store } = await mount();
    store.switchTemplate('mine');
    const options = { name: 'Mine', description: 'Mine to share', screenshots: [] };
    expect(await store.publishToMarketplace(options)).toBe(true);
    expect(await store.publishToMarketplace(options)).toBe(true);
    const listings = await Template.findAll(handles.market);
    expect(listings.map((t) => [t.slug, t.version])).toEqual([['mine', 2]]);
  });

  it('paints the template an agent overrides a space with, and offers the way back', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const { store } = await mount({ space: true });
    await store.setSpaceTemplateOverride('mine');
    expect(store.currentTemplate.id).toBe('mine');
    const [follow, own] = store.templateOverrideOptions();
    expect([follow.value, own.value]).toEqual([FOLLOW_SPACE, AGENT_DEFAULT]);
    expect(store.templateOverrideOptions().some((option) => option.value === 'mine')).toBe(true);
  });
});
