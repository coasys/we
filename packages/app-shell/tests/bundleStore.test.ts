/**
 * bundleStore: an app read from a file, asked about, installed through the stores it writes into,
 * and removed again — and what it keeps for the next reload's first frame.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue). The stores it writes
 * through are stand-ins that record.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type { WorkflowDefinition } from '@we/backend-shared';
import { BundleListing, type DatasetProxy } from '@we/entities';
import type { ReactivityPort, Setter } from '@we/reactivity';
import { newSigner, signWork, type SpaceStarter, type TemplateSchema } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { SpaceFacts } from '../src/shared/bundles/exportSpace';
import { socialDnaEntry, socialDnaList } from '../src/shared/bundles/socialDna';
import { createFileTable, type FileTable } from '../src/shared/fileTable';
import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { seedBundlePieces } from '../src/shared/registries/seedBundles';
import { provideSeed } from '../src/shared/seedRegistry';
import { type BundleSpaceRow, type BundleStore, createBundleStore } from '../src/shared/stores/BundleStore';
import { createHostPrompts } from '../src/shared/stores/prompts';
import { type SpaceFillers, wiringFor } from '../src/shared/wiring';
import { reactivityPorts } from './support/engines';

provideSeed({ name: 'test', modules: [] } as never);

const DID = 'did:key:z6MkBundles';
const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

const shell = (id: string, name: string) => ({
  id,
  schemaVersion: 1,
  type: 'Column',
  meta: { name, description: '', icon: 'leaf' },
  children: [],
});

const GARDEN = {
  format: 'we-bundle',
  formatVersion: 2,
  id: 'garden',
  version: '1.0.0',
  name: 'Garden',
  templates: [shell('garden-shell', 'Garden shell')],
};

const fileOf = (content: unknown, name = 'garden.bundle.json') =>
  new File([typeof content === 'string' ? content : JSON.stringify(content)], name, { type: 'application/json' });

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  const disposers: (() => void)[] = [];
  let toasts: string[];
  let written: string[];
  let writtenTemplates: TemplateSchema[];
  let refreshes: string[];
  /** What was written into spaces, and where the person was taken, in order. */
  let inSpace: string[];
  let went: string[];
  let settingsWrites: unknown[];
  /** Every space made, as `createSpace` was called. */
  let made: unknown[][];
  let platform: TestPlatform;
  let files: FileTable;
  let setLoading: Setter<boolean>;
  let setLibrary: Setter<TemplateSchema[]>;

  function mount(
    options: {
      marketplace?: DatasetProxy;
      space?: SpaceFacts;
      signer?: Awaited<ReturnType<typeof newSigner>>;
      spaces?: BundleSpaceRow[];
      /** The id of the space on screen, if any. */
      onScreen?: string;
      /** Whether this agent may set each space up for an app, by its id: as offered, and at the press. */
      mayInstall?: Record<string, { offered: boolean | null; now: boolean }>;
      /** The space's roles and kinds of involvement, which fill an app's slots of the same name. */
      fillers?: SpaceFillers;
      /** What of an app's starting kit a space lacks; nothing unless said. */
      lacks?: (kit: SpaceStarter, spaceId: string) => SpaceStarter | null;
      /** Every workflow installed into a space, as the port was handed it. */
      installs?: WorkflowDefinition[];
      /** What the space on screen already has: its record types and sections, and the flows it lists (null: not read yet). */
      has?: { recordTypes: string[]; views: string[]; flows: string[] | null };
    } = {},
  ): BundleStore {
    let store!: BundleStore;
    const [loading, writeLoading] = reactivity.signal(true);
    const [library, writeLibrary] = reactivity.signal<TemplateSchema[]>([]);
    const [settings, setSettings] = reactivity.signal<Record<string, unknown> | null>({
      installedBundles: '',
      // The app in use is one of this agent's own, so there is something worth keeping for a reload.
      appTemplateId: 'kept',
    });
    const [spaces] = reactivity.signal<BundleSpaceRow[]>(options.spaces ?? []);
    setLoading = writeLoading;
    setLibrary = writeLibrary;
    disposers.push(
      reactivity.root(() => {
        store = createBundleStore({
          reactivity,
          platform,
          prompts: createHostPrompts(reactivity),
          files,
          toasts: { success: (message) => toasts.push(message), error: (message) => toasts.push(message) },
          workflowStore: {
            refreshWorkflows: async () => void refreshes.push('list'),
            list: () => (options.has?.flows ?? []).map((name) => ({ name })) as never,
            listLoaded: () => options.has?.flows != null,
            capabilities: () => null,
          },
          policyStore: {
            governance: () => Promise.resolve(null),
            mayOffer: (id, action) =>
              action === 'Bundle.install' ? (options.mayInstall?.[id]?.offered ?? false) : false,
            may: (id, action) =>
              Promise.resolve(action === 'Bundle.install' && (options.mayInstall?.[id]?.now ?? false)),
            wireApp: (_id, app) =>
              Promise.resolve({
                entries: wiringFor(app.slots, app.workflows, options.fillers ?? { roles: [], kinds: [] }),
                problems: [],
              }),
          },
          sessionStore: {
            me: () => ({ id: DID, did: DID }),
            backendPorts: () =>
              ({
                ...(options.signer ? { signer: options.signer } : {}),
                workflows: { install: async (_dataset: unknown, w: WorkflowDefinition) => options.installs?.push(w) },
              }) as never,
            ownDids: () => [DID],
          },
          spaceFacts: () => options.space ?? null,
          openCreateSpace: (starter) => void went.push(`new:${starter}`),
          datasetStore: {
            marketplaceDataset: () => (options.marketplace ? ({ handle: options.marketplace } as never) : null),
            agentSettings: settings as never,
            currentDataset: () => (options.onScreen ? ({ id: options.onScreen } as never) : null),
            datasets: () => (options.spaces ?? []).map((space) => ({ id: space.id, handle: {} })) as never,
            async updateAgentSettings(updates) {
              settingsWrites.push(updates);
              setSettings({ ...reactivity.untrack(settings), ...updates });
              return true;
            },
          },
          templateStore: {
            loading,
            appTemplate: () => ({ meta: {} }) as never,
            allTemplates: library,
            async writeLibraryTemplates(templates) {
              written.push(...templates.map((t) => `template:${t.id}`));
              writtenTemplates.push(...templates);
              writeLibrary([...reactivity.untrack(library), ...templates]);
            },
            async writeSpaceTemplates(templates, _origin, id) {
              inSpace.push(...templates.map((t) => `${id}:${t.id}:${t.meta.themeId ?? ''}`));
            },
            setAppTemplate: async () => true,
            async deleteTemplate(id) {
              written.push(`delete:${id}`);
            },
          },
          themeStore: {
            installedThemes: () => [],
            writeLibraryTheme: async (theme) => `library-${theme.id}`,
            copyThemeToSpace: async (id, space) => `${space}-copy-of-${id}`,
            deleteTheme: async () => {},
          },
          shapeStore: {
            spaceDefined: () => (options.has?.recordTypes ?? []).map((name) => ({ name })) as never,
            addRecordTypes: async () => [],
          },
          spaceStore: {
            spaces,
            socialDna: () =>
              socialDnaList({ app: undefined, builtIn: seedBundlePieces, seed: undefined }).map(socialDnaEntry),
            spaceFeatures: () =>
              options.has
                ? { [options.onScreen ?? '']: { views: options.has.views.map((id) => ({ id, enabled: true })) } }
                : {},
            installedModules: () => [],
            setModuleInstalled: async () => {},
            setViewEnabled: async (view, _on, id) => void inSpace.push(`${id}:on:${view}`),
            enableModules: async (ids, id) => void (ids.length && inSpace.push(`${id}:modules:${ids.join()}`)),
            noteBundle: async () => {},
            setSpaceLook: async (look, id) => void inSpace.push(`${id}:look:${JSON.stringify(look)}`),
            navigateToSpace: async (id, view) => void went.push(`${id}/${view ?? ''}`),
            missingFromKit: async (kit, id) => options.lacks?.(kit, id) ?? null,
            addKit: async (kit, id, adds) => void inSpace.push(`${id}:kit:${kit.id}${adds?.roles ? ':roles' : ''}`),
            createSpace: async (...args) => {
              made.push(args);
              return 'new-space';
            },
          },
        });
      }),
    );
    return store;
  }

  /** The install record the last settings write kept for `id`. */
  const lastEntry = (id = 'garden') =>
    (
      settingsWrites
        .map((write) => (write as { installedBundles?: { id: string; authorship?: unknown }[] }).installedBundles)
        .filter(Boolean)
        .at(-1) ?? []
    ).find((entry) => entry.id === id) as { authorship?: unknown } | undefined;

  beforeEach(() => {
    reactivity = makePort();
    toasts = [];
    written = [];
    writtenTemplates = [];
    refreshes = [];
    inSpace = [];
    went = [];
    settingsWrites = [];
    made = [];
    platform = createTestPlatform();
    files = createFileTable(platform);
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('refuses what is not an app, saying why', async () => {
    const store = mount();
    await store.installFromFile(null);
    expect(toasts).toEqual([]);
    await store.installFromFile(fileOf('not json at all'));
    await store.installFromFile(fileOf({ format: 'something-else' }));
    expect(toasts[0]).toBe('That file is not an app: it is not JSON');
    expect(toasts[1]).toContain('can read');
    expect(store.pendingInstall()).toBeNull();
  });

  it('asks about an app read from a file, in words, and forgets it when cancelled', async () => {
    const store = mount();
    // As a we-file-upload reports it: an event carrying a list of one token, the file held by the host.
    const token = await files.hold(fileOf(GARDEN));
    await store.installFromFile({ detail: [token] });
    expect(store.pendingInstall()).toMatchObject({
      name: 'Garden',
      version: '1.0.0',
      fileName: 'garden.bundle.json',
      updates: '',
      unchanged: false,
      // A space template is something a space can open in, so the prompt asks where it goes.
      needsSpace: true,
    });
    expect(store.pendingInstall()?.adds[0]).toContain('Garden shell');
    store.cancelInstall();
    expect(store.pendingInstall()).toBeNull();
    // Read here and never stored, so it is let go of as it is read.
    expect(files.take(token)).toBeUndefined();
  });

  it('reads the space on screen’s flows again once setting it up has installed them', async () => {
    const installs: WorkflowDefinition[] = [];
    const store = mount({
      spaces: [{ id: 'space-1', name: 'Launch', avatar: '', kind: 'personal' }],
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: true, now: true } },
      installs,
    });
    store.openSetUp('project-management');
    await store.confirmSetUp();
    // The Work flow is written, and the list the sidebar reads is asked again, after it.
    expect(installs.map((flow) => flow.name)).toEqual(['Work']);
    expect(refreshes).toEqual(['list']);
  });

  it('adds a community pack to the space ticked: its records with their roles, and its way to decide', async () => {
    const installs: WorkflowDefinition[] = [];
    const options = {
      spaces: [{ id: 'space-1', name: 'Garden', avatar: '', kind: 'personal' } as BundleSpaceRow],
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: true, now: true } },
      lacks: (kit: SpaceStarter) => kit,
      installs,
    };
    const store = mount(options);
    store.openSetUp('pack:stewards');
    expect(store.setUpPicker()).toMatchObject({ name: 'Stewards', pack: true });
    expect(store.spaceChoices()).toMatchObject([{ id: 'space-1', chosen: true, done: false }]);
    await store.confirmSetUp();
    expect(inSpace).toEqual(['space-1:kit:pack:stewards:roles']);
    expect(toasts).toEqual(['Added “Stewards” to “Garden”']);

    store.openSetUp('pack:consent');
    store.setMakeLook(true);
    expect(store.makeLook()).toBe(false);
    await store.confirmSetUp();
    expect(installs).toHaveLength(1);
    // Asked for by name, so a pack never opens the space in anything or moves the person.
    expect(went).toEqual([]);
  });

  it('adds a pack to no space whose rules refuse it', async () => {
    const store = mount({
      spaces: [{ id: 'space-1', name: 'Garden', avatar: '', kind: 'personal' }],
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: true, now: false } },
      lacks: (kit) => kit,
    });
    store.openSetUp('pack:stewards');
    await store.confirmSetUp();
    expect(inSpace).toEqual([]);
    expect(toasts[0]).toContain('Garden');
  });

  it('offers what an app starts with to a space that lacks it, and adds it only when ticked', async () => {
    const reaction = (slug: string) => ({ entity: 'SignalType', fields: { slug, name: slug } });
    const starter = { id: 'garden-start', records: [reaction('love'), reaction('thanks')] };
    const store = mount({
      spaces: [{ id: 'space-2', name: 'Allotments', avatar: '', kind: 'personal' }],
      mayInstall: { 'space-2': { offered: true, now: true } },
      lacks: (kit) => ({ ...kit, records: kit.records?.slice(1) }),
    });
    await store.installFromFile(fileOf({ ...GARDEN, starters: [starter] }));
    expect(store.kitAdds()).toBe('');
    store.toggleSpace('space-2');
    await flush();
    expect(store.kitAdds()).toBe('1 reaction');
    // Nothing says the space is unused, so adding for everyone in it is left to the person.
    expect(store.addKit()).toBe(false);
    store.setAddKit(true);
    await store.confirmInstall();
    expect(inSpace.filter((line) => line.includes(':kit:'))).toEqual(['space-2:kit:garden-start']);
  });

  it('lets a space already set up be ticked for the kit alone, and suggests it', async () => {
    const starter = { id: 'garden-start', records: [{ entity: 'Topic', fields: { name: 'News' } }] };
    const store = mount({
      spaces: [{ id: 'space-1', name: 'Launch', avatar: '', kind: 'personal' }],
      // On screen, with every section and record type the app has: none, so it is set up already.
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: true, now: true } },
      lacks: (kit) => kit,
    });
    await store.installFromFile(fileOf({ ...GARDEN, starters: [starter] }));
    await flush();
    expect(store.spaceChoices()[0]).toMatchObject({ done: true, chosen: false, kit: '1 topic' });
    store.toggleSpace('space-1');
    await flush();
    expect(store.addKit()).toBe(true);
    store.setMakeLook(false);
    await store.confirmInstall();
    expect(inSpace).toEqual(['space-1:kit:garden-start']);
  });

  it('says nothing of a kit the space already has', async () => {
    const store = mount({
      spaces: [{ id: 'space-1', name: 'Launch', avatar: '', kind: 'personal' }],
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: true, now: true } },
    });
    await store.installFromFile(fileOf({ ...GARDEN, starters: [{ id: 'garden-start', records: [] }] }));
    store.setInstallTo('space');
    await flush();
    expect(store.kitAdds()).toBe('');
    store.setAddKit(true);
    expect(store.addKit()).toBe(false);
  });

  // The space's own list: the registry the create dialog reads, the ones set up marked, the rest added by
  // the same set-up "Set up a space…" runs.
  it('lists every social DNA, marks the ones the space has, and sets the space up for another', async () => {
    const installs: WorkflowDefinition[] = [];
    const store = mount({
      spaces: [{ id: 'space-1', name: 'Launch', avatar: '', kind: 'personal' }],
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: true, now: true } },
      installs,
    });
    // Every built-in bundle, whatever it holds, and the bundle's own words for it.
    expect(store.socialDnaHere().map((b) => b.id)).toEqual(seedBundlePieces.map((b) => b.bundleId));
    const pm = store.socialDnaHere().find((b) => b.id === 'project-management');
    expect(pm).toMatchObject({ name: 'Project management', installed: false });
    expect(pm?.description).toBe(seedBundlePieces.find((b) => b.bundleId === 'project-management')?.description);
    await store.addHere('project-management');
    expect(installs.map((flow) => flow.name)).toEqual(['Work']);
    expect(toasts.at(-1)).toContain('set up for “Project management”');
    expect(store.setUpPicker()).toBeNull();
  });

  it('adds nothing when the asked-for app is gone, even with another app’s picker open', async () => {
    const installs: WorkflowDefinition[] = [];
    const store = mount({
      spaces: [{ id: 'space-1', name: 'Launch', avatar: '', kind: 'personal' }],
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: true, now: true } },
      installs,
    });
    store.openSetUp('project-management');
    await store.addHere('no-such-app');
    // The open picker is another app's: it is neither confirmed nor closed.
    expect(installs).toEqual([]);
    expect(store.setUpPicker()).not.toBeNull();
    expect(toasts.at(-1)).toBe('That app is no longer available to add here.');
  });

  // Set-up writes the flows after the types and before the sections, so a space that has the types and
  // sections but not the flows was cut short, and the bundle is still on its add list.
  it('keeps a bundle not installed while its flows are missing from the space, and marks it once they are listed', () => {
    const spaces = [{ id: 'space-1', name: 'Launch', avatar: '', kind: 'personal' as const }];
    const base = { spaces, onScreen: 'space-1', mayInstall: { 'space-1': { offered: true, now: true } } };
    const entry = mount(base)
      .installed()
      .find((b) => b.id === 'project-management')!;
    const full = { recordTypes: entry.shapes, views: entry.views };
    const addable = (flows: string[] | null) =>
      mount({ ...base, has: { ...full, flows } })
        .socialDnaHere()
        .some((b) => b.id === 'project-management' && !b.installed);
    expect(entry.flows).toEqual(['Work']);
    expect(addable([])).toBe(true);
    // Not judged before the list is read: the flows would look missing from every space opened.
    expect(addable(null)).toBe(false);
    expect(addable(entry.flows)).toBe(false);
  });

  it('offers nothing to add where the space’s rules do not let this agent set it up', () => {
    const store = mount({
      spaces: [{ id: 'space-1', name: 'Launch', avatar: '', kind: 'personal' }],
      onScreen: 'space-1',
      mayInstall: { 'space-1': { offered: false, now: false } },
    });
    expect(store.socialDnaHere()).toEqual([]);
  });

  it('installs through the template library and the settings, then says so', async () => {
    const store = mount();
    await store.installFromFile(fileOf(GARDEN));
    await store.confirmInstall();
    expect(written).toEqual(['template:garden--garden-shell']);
    expect(settingsWrites).toHaveLength(1);
    expect(toasts).toEqual(['“Garden” installed']);
    expect(store.pendingInstall()).toBeNull();
    expect(store.busy()).toBe(false);
    // Beside the deployment's own, which are built in.
    const fromFiles = () => store.installed().filter((entry) => entry.from === 'file');
    expect(fromFiles().map((entry) => entry.id)).toEqual(['garden']);
    // Each entry says which views it brings, for a space's Social DNA to list them under it; a shell is not one.
    expect(fromFiles()[0].views).toEqual([]);
    expect(store.installed().every((entry) => Array.isArray(entry.views))).toBe(true);

    // The same file again changes nothing, and says so rather than offering a button.
    await store.installFromFile(fileOf(GARDEN));
    expect(store.pendingInstall()).toMatchObject({ updates: '1.0.0', unchanged: true });
    store.cancelInstall();

    await store.removeBundle('garden');
    expect(written).toContain('delete:garden--garden-shell');
    expect(fromFiles()).toEqual([]);
    expect(toasts.at(-1)).toBe('“Garden” removed');
  });

  it('installs the files a bundle carries as their bytes, and refuses one that leaves them out', async () => {
    const picture = new TextEncoder().encode('a picture, or near enough');
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', picture))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const data = btoa(String.fromCharCode(...picture));
    const withPicture = {
      ...GARDEN,
      formatVersion: 4,
      templates: [{ ...shell('garden-shell', 'Garden shell'), props: { src: `asset:sha256-${hash}` } }],
      assets: { [hash]: { type: 'image/png', size: picture.length, data } },
    };
    const store = mount();
    await store.installFromFile(fileOf(withPicture));
    await store.confirmInstall();
    expect(toasts).toEqual(['“Garden” installed']);
    // Kept as the bytes, as a picture always was: no reference, no URL of this deployment's.
    expect((writtenTemplates[0] as { props?: unknown }).props).toEqual({ src: `data:image/png;base64,${data}` });

    // A file somebody shares cannot lean on a deployment's copy of its files.
    const { data: _left, ...withoutBytes } = withPicture.assets[hash];
    await store.installFromFile(fileOf({ ...withPicture, assets: { [hash]: withoutBytes } }));
    expect(store.pendingInstall()).toBeNull();
    expect(toasts.at(-1)).toContain('This file does not carry its bytes');
  });

  it('offers, and sets up, only the spaces whose rules let this agent set them up for an app', async () => {
    const FIELD = {
      ...GARDEN,
      id: 'field',
      name: 'Field',
      recordTypes: [
        {
          name: 'Species',
          manifest: {
            version: '1',
            entities: {
              Species: {
                extends: 'WeNode',
                properties: { name: { type: 'string', predicate: 'we://shape/test/name' } },
                relations: {},
              },
            },
          },
        },
      ],
    };
    const row = (id: string): BundleSpaceRow => ({ id, name: id, avatar: '', kind: 'shared' });
    const store = mount({
      spaces: [row('ours'), row('theirs'), row('unread'), row('changed')],
      mayInstall: {
        ours: { offered: true, now: true },
        theirs: { offered: false, now: false },
        unread: { offered: null, now: false },
        // The rules changed after the list was drawn: judged again at the press.
        changed: { offered: true, now: false },
      },
    });
    await store.installFromFile(fileOf(FIELD));
    expect(store.pendingInstall()).toMatchObject({ needsSpace: true });
    expect(store.spaceChoices().map((choice) => choice.id)).toEqual(['ours', 'changed']);
    store.toggleSpace('ours');
    store.toggleSpace('changed');
    await store.confirmInstall();
    expect(toasts.at(-1)).toContain('rules do not let you set it up for an app');
  });

  /** A whole design: a template drawn by its own view, in its own theme. */
  const DESIGN = {
    ...GARDEN,
    id: 'commons',
    name: 'Commons',
    templates: [
      { ...shell('commons', 'Commons'), meta: { ...shell('', 'Commons').meta, themeId: 'leaf' } },
      { ...shell('feed', 'Feed'), meta: { ...shell('', 'Feed').meta, role: 'view', segment: 'home' } },
    ],
    theme: { id: 'leaf', name: 'Leaf', overrides: {} },
  };
  const ours = {
    spaces: [{ id: 'ours', name: 'Ours', avatar: '', kind: 'shared' }],
    mayInstall: { ours: { offered: true, now: true } },
    onScreen: 'ours',
  };

  it('makes a design a space’s look when asked: its copy of the template and theme, and only its pages', async () => {
    const store = mount(ours);
    await store.installFromFile(fileOf(DESIGN));
    expect(store.pendingInstall()).toMatchObject({ bringsLook: true, startsSpace: true, needsSpace: true });
    expect(store.installTo()).toBe('space');
    // A space that cannot be read is taken for one in use, so nothing is suggested for it.
    expect(store.makeLook()).toBe(false);
    store.setMakeLook(true);
    await store.confirmInstall();
    const theme = 'ours-copy-of-library-commons--leaf';
    expect(inSpace).toEqual([
      `ours:commons--commons:${theme}`,
      'ours:commons--feed:',
      `ours:look:${JSON.stringify({ template: 'commons--commons', theme, views: ['commons--feed'] })}`,
    ]);
    expect(went).toEqual(['ours/home']);
  });

  it('adds a design to a space without changing what everyone sees, unless asked', async () => {
    const store = mount(ours);
    await store.installFromFile(fileOf(DESIGN));
    await store.confirmInstall();
    expect(inSpace.filter((line) => line.includes(':look:'))).toEqual([]);
    expect(inSpace).toContain('ours:on:commons--feed');
    expect(went).toEqual([]);
  });

  it('puts nothing in a space when only saving to the library, and opens the create dialog for a new one', async () => {
    const store = mount(ours);
    await store.installFromFile(fileOf(DESIGN));
    store.setInstallTo('library');
    await store.confirmInstall();
    expect(inSpace).toEqual([]);
    expect(went).toEqual([]);

    // The same file again: nothing to install, and still somewhere to use it.
    const before = written.length;
    await store.installFromFile(fileOf(DESIGN));
    expect(store.pendingInstall()?.unchanged).toBe(true);
    store.setInstallTo('new');
    await store.confirmInstall();
    expect(written).toHaveLength(before);
    expect(went).toEqual(['new:commons']);
    expect(store.pendingInstall()).toBeNull();
  });

  it('adds an app already installed to a space from the same prompt', async () => {
    const store = mount(ours);
    await store.installFromFile(fileOf(DESIGN));
    store.setInstallTo('library');
    await store.confirmInstall();
    await store.installFromFile(fileOf(DESIGN));
    expect(store.installTo()).toBe('space');
    store.setMakeLook(true);
    await store.confirmInstall();
    expect(inSpace.at(-1)).toContain('ours:look:');
    expect(toasts.at(-1)).toBe('“Ours” is set up for “Commons”');
  });

  it('gives a space a library template with the rest of the app it came in', async () => {
    const store = mount(ours);
    await store.installFromFile(fileOf(DESIGN));
    store.setInstallTo('library');
    await store.confirmInstall();
    await store.useTemplateInSpace('commons--commons', 'ours');
    expect(inSpace).toHaveLength(3);
    expect(inSpace.at(-1)).toContain('"views":["commons--feed"]');
  });

  it('wires an app’s slots as a space is set up, and says which wait to be wired', async () => {
    const REVIEW = {
      ...GARDEN,
      formatVersion: 3,
      id: 'review',
      name: 'Review',
      needsRoles: [{ slot: 'reviewer', hint: 'Who signs a piece off' }],
      needsParts: [{ slot: 'reviewing', hint: 'The people reviewing a piece' }],
      workflows: [
        {
          name: 'review',
          entities: ['Note'],
          states: [
            { name: 'draft' },
            { name: 'checked', requires: [{ kind: 'approvals', count: 1, from: { slot: 'reviewing' } }] },
            { name: 'signed', requires: [{ kind: 'approvals', count: 1, from: { slot: 'reviewer' } }] },
          ],
          transitions: [
            { from: 'draft', to: 'checked' },
            { from: 'checked', to: 'signed' },
          ],
        },
      ],
    };
    const installs: WorkflowDefinition[] = [];
    const store = mount({
      spaces: [{ id: 'ours', name: 'Ours', avatar: '', kind: 'shared' }],
      mayInstall: { ours: { offered: true, now: true } },
      // A kind of involvement of the part slot's name, and no role of the role slot's.
      fillers: { roles: ['admin', 'editor'], kinds: ['reviewing'] },
      installs,
    });
    await store.installFromFile(fileOf(REVIEW));
    expect(store.pendingInstall()?.adds.join(' ')).toContain(
      'Its workflows count 1 role (“reviewer”) and 1 part in a record (“reviewing”)',
    );
    store.toggleSpace('ours');
    await store.confirmInstall();

    const [review] = installs;
    const from = (state: string) =>
      review.states.find((s) => s.name === state)?.requires?.find((r) => r.kind === 'approvals')?.from;
    expect(from('checked')).toEqual({
      entity: 'Involvement',
      agentField: 'agent',
      where: { kind: 'reviewing' },
      recordField: 'node',
    });
    // Never a role guessed for it: the slot stays one, which every engine reads as nobody.
    expect(from('signed')).toEqual({ slot: 'reviewer' });
    expect(toasts.at(-1)).toBe(
      '“Review” installed, and “Ours” is set up for it — “reviewer” waits to be wired in “Ours” (People)',
    );
  });

  it('says an unsigned file runs with only what any space template gets', async () => {
    const store = mount();
    await store.installFromFile(fileOf({ ...GARDEN, author: { name: 'Ana' } }));
    const provenance = store.pendingInstall()?.provenance ?? '';
    expect(provenance).toContain('It is not signed.');
    expect(provenance).toContain('It says it is by Ana.');
    expect(provenance).toContain('only what any space template gets');
    await store.confirmInstall();
    expect(lastEntry()?.authorship).toEqual({ level: 'unverified' });
  });

  it('records the key a signed file was signed by, and holds an update to it', async () => {
    const author = await newSigner();
    const store = mount();
    await store.installFromFile(fileOf(await signWork(GARDEN, author)));
    expect(store.pendingInstall()?.provenance).toContain(`Signed by the key …${author.key.slice(-8)}.`);
    await store.confirmInstall();
    expect(lastEntry()?.authorship).toEqual({ level: 'signed', key: author.key });

    // The same content signed again is the same content.
    await store.installFromFile(fileOf(await signWork(GARDEN, author)));
    expect(store.pendingInstall()).toMatchObject({ unchanged: true });
    store.cancelInstall();

    // A later version by the same key: what it asks for beyond the agreement is told apart.
    const v2 = { ...GARDEN, version: '1.1.0', templates: [...GARDEN.templates, shell('garden-more', 'More')] };
    await store.installFromFile(fileOf(await signWork(v2, author)));
    expect(store.pendingInstall()?.newInVersion).not.toBeNull();
    store.cancelInstall();

    // The same version by another key is a new author as far as anybody can show: nothing is taken as agreed.
    await store.installFromFile(fileOf(await signWork(v2, await newSigner())));
    expect(store.pendingInstall()?.newInVersion).toBeNull();
    expect(store.pendingInstall()?.provenance).toContain('was not signed by this key');
    store.cancelInstall();

    // And an unsigned one likewise.
    await store.installFromFile(fileOf(v2));
    expect(store.pendingInstall()?.newInVersion).toBeNull();
  });

  it('reads a file changed after signing as unverified, and says why', async () => {
    const store = mount();
    const signed = await signWork(GARDEN, await newSigner());
    await store.installFromFile(fileOf({ ...signed, name: 'Garden!' }));
    expect(store.pendingInstall()?.provenance).toContain(
      'Its signature does not check: It was changed after it was signed.',
    );
  });

  it('publishes the space on screen to the marketplace, and installs it from there through the same prompt', async () => {
    const ports = createInMemoryBackendPorts(
      { selfId: () => DID },
      { agent: { id: DID, unlocked: true }, datasets: [{ id: 'market', name: 'Marketplace' }] },
    );
    const marketplace = (await ports.lifecycle.get('market'))!.handle as DatasetProxy;
    const space: SpaceFacts = {
      name: 'Elm Road',
      template: shell('elm-1', 'Elm Road') as never,
      sections: [],
      recordTypes: [],
      workflows: [],
      policy: 'community',
    };
    const store = mount({ marketplace, space });

    expect(await store.publishSpace()).toBe(true);
    const [listing] = await BundleListing.findAll(marketplace);
    expect(listing).toMatchObject({ name: 'Elm Road', slug: 'elm-road', bundleId: 'elm-road', origin: 'marketplace' });

    // Published again, it is the same listing, a version on.
    expect(await store.publishSpace({ description: 'Tools on our street.' })).toBe(true);
    const listings = await BundleListing.findAll(marketplace);
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({ version: 2, description: 'Tools on our street.' });

    await store.installFromMarketplace(listing.id);
    expect(store.pendingInstall()).toMatchObject({ name: 'Elm Road', fileName: 'Elm Road, from the Commons' });
    expect(store.pendingInstall()?.adds.join(' ')).toContain('Elm Road');
    await store.confirmInstall();
    expect(written).toEqual(['template:elm-road--space']);
    // The bundle carries the listing's version, so the marketplace can tell this publish is installed.
    expect(store.installed().find((app) => app.id === 'elm-road')?.version).toBe('2');
  });

  it('signs what it publishes with the key the backend lends, so the install reads it as signed', async () => {
    const signer = await newSigner();
    const ports = createInMemoryBackendPorts(
      { selfId: () => DID },
      { agent: { id: DID, unlocked: true }, datasets: [{ id: 'market', name: 'Marketplace' }] },
    );
    const marketplace = (await ports.lifecycle.get('market'))!.handle as DatasetProxy;
    const space: SpaceFacts = {
      name: 'Elm Road',
      template: shell('elm-1', 'Elm Road') as never,
      sections: [],
      recordTypes: [],
      workflows: [],
      policy: 'community',
    };
    const store = mount({ marketplace, space, signer });
    expect(await store.publishSpace()).toBe(true);
    const [listing] = await BundleListing.findAll(marketplace);
    await store.installFromMarketplace(listing.id);
    expect(store.pendingInstall()?.provenance).toContain(`Signed by the key …${signer.key.slice(-8)}.`);
    await store.confirmInstall();
    expect(lastEntry('elm-road')?.authorship).toEqual({ level: 'signed', key: signer.key });
  });

  it('says why nothing was shared without a space or a marketplace', async () => {
    expect(await mount().publishSpace()).toBe(false);
    expect(toasts).toEqual(['Open a space to share it as an app']);
    await mount().installFromMarketplace('x');
    expect(toasts.at(-1)).toBe('This app isn’t linked to a Commons');
  });

  describe('making a space that starts as something from the library', () => {
    /** A store with one app in the Commons that brings a space template, and that listing. */
    async function withListing() {
      const ports = createInMemoryBackendPorts(
        { selfId: () => DID },
        { agent: { id: DID, unlocked: true }, datasets: [{ id: 'market', name: 'Marketplace' }] },
      );
      const marketplace = (await ports.lifecycle.get('market'))!.handle as DatasetProxy;
      const space: SpaceFacts = {
        name: 'Elm Road',
        template: shell('elm-1', 'Elm Road') as never,
        sections: [],
        recordTypes: [],
        workflows: [],
        policy: 'community',
      };
      const store = mount({ marketplace, space });
      expect(await store.publishSpace()).toBe(true);
      const [listing] = await BundleListing.findAll(marketplace);
      return { store, start: { kind: 'listing' as const, id: listing.id, name: 'Elm Road' } };
    }
    const form = ['Garden', 'Our plot', 'personal', 'hidden', undefined, undefined, null, '', ''] as const;

    it('installs it at Create, once agreed to, then makes the space starting as it', async () => {
      const { store, start } = await withListing();
      const making = store.createSpaceFrom(start, ...form, ['reading']);
      await flush();
      // Asked first, and nothing made while the prompt waits.
      expect(store.pendingInstall()).toMatchObject({ name: 'Elm Road' });
      expect(store.installTo()).toBe('library');
      expect(made).toEqual([]);

      await store.confirmInstall();
      expect(await making).toBe('new-space');
      expect(made).toEqual([[...form, ['elm-road', 'reading'], undefined]]);
      // The dialog that asked makes the space; the install does not open another.
      expect(went).toEqual([]);
    });

    it('makes nothing, and says why, when the install is turned down', async () => {
      const { store, start } = await withListing();
      const making = store.createSpaceFrom(start, ...form, []);
      await flush();
      store.cancelInstall();
      expect(await making).toMatchObject({
        status: 'refused',
        message: expect.stringContaining('“Elm Road” was not installed'),
      });
      expect(made).toEqual([]);
    });

    it('goes straight on with one installed already, and with an entry or nothing', async () => {
      const { store, start } = await withListing();
      const first = store.createSpaceFrom(start, ...form, []);
      await flush();
      await store.confirmInstall();
      await first;

      expect(await store.createSpaceFrom({ ...start, bundleId: 'elm-road' }, ...form, [])).toBe('new-space');
      expect(store.pendingInstall()).toBeNull();
      await store.createSpaceFrom({ kind: 'dna', id: 'workshop' }, ...form, ['workshop', 'reading']);
      await store.createSpaceFrom(null, ...form, []);
      expect(made.map((call) => call[9])).toEqual([['elm-road'], ['elm-road'], ['workshop', 'reading'], []]);
    });

    it('hands the hue the dialog kept on to the space it makes', async () => {
      const { store } = await withListing();
      await store.createSpaceFrom(null, ...form, [], 200);
      expect(made.at(-1)?.[10]).toBe(200);
    });
  });

  it('keeps the app for the next reload once the library has answered, and only when it changes', async () => {
    mount();
    await flush();
    const key = [...platform.storage.entries.keys()].find((k) => k.includes(DID));
    // Not while the library is still loading: the snapshot would be of the stand-in.
    expect(key).toBeUndefined();
    setLibrary([shell('kept', 'Kept') as never]);
    setLoading(false);
    await flush();
    const stored = [...platform.storage.entries.keys()].filter((k) => k.includes(DID));
    expect(stored).toHaveLength(1);
    const first = platform.storage.getItem(stored[0]);
    expect(first).toContain('kept');

    // Written over by hand: an unchanged snapshot is not written again.
    platform.storage.setItem(stored[0], 'untouched');
    setLibrary([shell('kept', 'Kept') as never]);
    await flush();
    expect(platform.storage.getItem(stored[0])).toBe('untouched');
  });
});
