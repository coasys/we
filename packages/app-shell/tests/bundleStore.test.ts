/**
 * bundleStore: an app read from a file, asked about, installed through the stores it writes into,
 * and removed again — and what it keeps for the next reload's first frame.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue). The stores it writes
 * through are stand-ins that record.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { BundleListing, type DatasetProxy } from '@we/entities';
import type { ReactivityPort, Setter } from '@we/reactivity';
import { newSigner, signWork, type TemplateSchema } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { SpaceFacts } from '../src/shared/bundles/exportSpace';
import { createFileTable, type FileTable } from '../src/shared/fileTable';
import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { provideSeed } from '../src/shared/seedRegistry';
import { type BundleSpaceRow, type BundleStore, createBundleStore } from '../src/shared/stores/BundleStore';
import { createHostPrompts } from '../src/shared/stores/prompts';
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
  let refreshes: string[];
  let settingsWrites: unknown[];
  let platform: TestPlatform;
  let files: FileTable;
  let setLoading: Setter<boolean>;
  let setLibrary: Setter<TemplateSchema[]>;

  function mount(
    options: {
      marketplace?: DatasetProxy;
      space?: SpaceFacts;
      signer?: Awaited<ReturnType<typeof newSigner>>;
      /** Spaces this agent runs, the first on screen, and the flows the backend was asked to install. */
      running?: BundleSpaceRow[];
      installed?: string[];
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
    const [spaces] = reactivity.signal<BundleSpaceRow[]>(options.running ?? []);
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
          policyStore: { governance: () => Promise.resolve(null) },
          workflowStore: { refreshWorkflows: async () => void refreshes.push('list') },
          sessionStore: {
            me: () => ({ id: DID, did: DID }),
            backendPorts: () =>
              options.signer || options.installed
                ? ({
                    signer: options.signer,
                    workflows: {
                      install: async (_ds: unknown, flow: { name: string }) => void options.installed?.push(flow.name),
                    },
                  } as never)
                : null,
            ownDids: () => [DID],
          },
          spaceFacts: () => options.space ?? null,
          datasetStore: {
            marketplaceDataset: () => (options.marketplace ? ({ handle: options.marketplace } as never) : null),
            agentSettings: settings as never,
            currentDataset: () => (options.running?.[0] ? ({ id: options.running[0].id } as never) : null),
            datasets: () => (options.running ?? []).map((row) => ({ id: row.id, handle: {} }) as never),
            async updateAgentSettings(updates) {
              settingsWrites.push(updates);
              setSettings({ ...reactivity.untrack(settings), ...updates });
              return true;
            },
          },
          templateStore: {
            loading,
            allTemplates: library,
            async writeLibraryTemplates(templates) {
              written.push(...templates.map((t) => `template:${t.id}`));
              writeLibrary([...reactivity.untrack(library), ...templates]);
            },
            writeSpaceTemplates: async () => {},
            setAppTemplate: async () => true,
            async deleteTemplate(id) {
              written.push(`delete:${id}`);
            },
          },
          themeStore: {
            installedThemes: () => [],
            writeLibraryTheme: async (theme) => theme.id,
            deleteTheme: async () => {},
          },
          shapeStore: { spaceDefined: () => [], addRecordTypes: async () => [] },
          spaceStore: {
            spaces,
            spaceFeatures: () => ({}),
            installedModules: () => [],
            setModuleInstalled: async () => {},
            setViewEnabled: async () => {},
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
    refreshes = [];
    settingsWrites = [];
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
      needsSpace: false,
    });
    expect(store.pendingInstall()?.adds[0]).toContain('Garden shell');
    store.cancelInstall();
    expect(store.pendingInstall()).toBeNull();
    // Read here and never stored, so it is let go of as it is read.
    expect(files.take(token)).toBeUndefined();
  });

  it('reads the space on screen’s flows again once setting it up has installed them', async () => {
    const installed: string[] = [];
    const row: BundleSpaceRow = { id: 'space-1', name: 'Launch', avatar: '', kind: 'personal', canAdminister: true };
    const store = mount({ running: [row], installed });
    store.openSetUp('project-management');
    await store.confirmSetUp();
    // The Work flow is written, and the list the sidebar reads is asked again, after it.
    expect(installed).toEqual(['Work']);
    expect(refreshes).toEqual(['list']);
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
    expect(store.pendingInstall()).toMatchObject({ name: 'Elm Road', fileName: 'Elm Road, from the marketplace' });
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
    expect(toasts.at(-1)).toBe('Marketplace not connected');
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
