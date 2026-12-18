/**
 * The themes this agent has: WE's own, its library's and the open space's, as copies of their
 * records, with the writes that put a theme in the library or a space. Part of `ThemeStore` — see
 * `../ThemeStore.ts`.
 *
 * Built ahead of the template store, which reads it: an app's look is adopted from the themes the
 * agent has, and the device remembers the app's themes for the next sign-in screen.
 */
import { readBootSnapshot } from '@shared/bundles/bootSnapshot';
import { offeredInPickers } from '@shared/devOnlyOffers';
import { devOnlyThemeIds, themeRegistry } from '@shared/registries/themeRegistry';
import { createLibraryFlow, type InstallDestination, type LibraryEntity } from '@shared/stores/libraryFlow';
import type { NewRecord } from '@we/backend-shared';
import type { ThemeData } from '@we/entities';
import { decodeFileAsString, modelToThemeData, Theme } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import type { BundleTheme } from '@we/schema-shared';

import { distinctSignal } from '../../distinctSignal';
import { followLive } from '../../followLive';
import type { PlatformPort } from '../../platform/port';
import type { SafeModeState } from '../../safeMode';
import type { Toasts } from '../../toasts';
import type { DatasetStore } from '../DatasetStore';
import type { SessionStore } from '../SessionStore';
import type { ThemeStore } from '../ThemeStore';
import { themeFiles } from './themeFiles';

export function registryToThemeData(key: string): ThemeData {
  const t = themeRegistry[key] ?? { name: key, icon: 'palette', css: null, overrides: null };
  return {
    id: key,
    slug: key,
    name: t.name,
    icon: t.icon,
    origin: 'built-in',
    version: 1,
    overrides: t.overrides ? JSON.stringify(t.overrides) : null,
    css: t.css,
  };
}

/**
 * A list of themes with one written here in it: in place of the row its id already has — the read
 * may have answered with it first — or added at the end.
 */
export function withTheme(list: readonly ThemeData[], theme: ThemeData): ThemeData[] {
  return list.some((t) => t.id === theme.id) ? list.map((t) => (t.id === theme.id ? theme : t)) : [...list, theme];
}

export interface ThemeLibraryDeps {
  reactivity: ReactivityPort;
  /** The device's storage, the clock, and how a screenshot is encoded. */
  platform: Pick<PlatformPort, 'storage' | 'now' | 'images'>;
  toasts: Toasts;
  sessionStore: Pick<SessionStore, 'devTools' | 'me' | 'ownDids'>;
  datasetStore: Pick<
    DatasetStore,
    'agentSettings' | 'currentDataset' | 'rootDataset' | 'marketplaceDataset' | 'datasets'
  >;
  /**
   * Whether this page is in safe mode: decided once for the composition, before the first store that
   * draws anything is built, and handed to every one that asks — see `safeMode.ts`.
   */
  safe: SafeModeState;
}

export function createThemeLibrary(deps: ThemeLibraryDeps) {
  const { reactivity, toasts, platform } = deps;
  const { storage } = platform;
  const { effect, untrack } = reactivity;
  const session = deps.sessionStore;
  const datasetStore = deps.datasetStore;
  /** A signal that skips a write equal to what it holds, as every signal here did under Solid. */
  const signal = <T>(initial: T) => distinctSignal<T>(reactivity, initial);
  // The composition's one decision, the template store's too. See `safeMode.ts`.
  const { safe } = deps;

  /** Every built-in theme this build has — what a theme is looked up in by name. */
  const registryThemes = (): ThemeData[] => Object.keys(themeRegistry).map(registryToThemeData);
  /*
    The ones offered: a showcase theme only while developer tools are showing — see
    `offeredInPickers`. A space already using one still resolves it, through `registryThemes` in the
    named-theme lookup below.
  */
  const builtInThemes: Accessor<ThemeData[]> = () =>
    offeredInPickers(registryThemes(), session.devTools(), devOnlyThemeIds);

  const [installedThemes, setInstalledThemes] = signal<ThemeData[]>([]);
  /**
   * Whether custom themes have been read from the root dataset yet.
   *
   * Boot caches the *id* of the theme to wear, which is enough for a built-in — the registry holds
   * its parameters — and not enough for a custom one, where an id without its record means nothing.
   * So there is a window on every load where a pinned personal theme is referenced by an id nothing
   * can answer, and the resolver has to make something up.
   *
   * What it made up was `light`, and since the token CSS's `:root` defaults *are* the light theme, a
   * wrong answer here is maximally visible: dark boot screen, white flash, then the real theme.
   * Intermittent, because it is a race — sometimes the records arrive first.
   */
  const [themesLoaded, setThemesLoaded] = signal(false);
  // IDs of custom themes visible in pickers (subset of installedThemes)
  const [visibleThemeIds, setVisibleThemeIds] = signal<Set<string>>(new Set());

  /*
    The theme the app somebody is in was drawn with last time, until the installed themes have loaded
    — the other half of `TemplateStore`'s boot snapshot, which brings the templates naming it. Without
    it the app arrived on time and in the agent's own theme, and changed colour a few seconds later.
    Loading the real list replaces it; `themesLoaded` is left alone, so nothing else mistakes this
    for the answer.
  */
  effect(() => {
    if (themesLoaded()) return;
    const remembered = readBootSnapshot(storage, session.me()?.did)?.themes;
    if (!remembered?.length) return;
    setInstalledThemes(remembered);
    setVisibleThemeIds(new Set(remembered.map((theme) => theme.id)));
  });
  const [spaceThemes, setSpaceThemes] = signal<ThemeData[]>([]);
  /** Whether the space on screen has answered with its themes, so a theme it holds is not taken for a missing one. */
  const [spaceThemesRead, setSpaceThemesRead] = signal(true);

  const allThemes: Accessor<ThemeData[]> = () => {
    /*
      Safe mode: WE's own themes and nothing else. A theme is CSS, and CSS can hide every way out of
      the app as thoroughly as a template can, so safe mode that kept the chosen theme would be safe
      from half the problem. Here because every id this store resolves — the one on screen, the
      agent's default, a template's named themes — is looked up in this list, so leaving the others
      out of it is leaving them out of everything. The settings page still lists them to delete.
    */
    if (safe.on) return builtInThemes();
    /*
      Only the ones on the visible list, an empty list included. Read as "show everything" when it was
      empty, hiding the last theme shown brought every hidden one back.
    */
    const ids = visibleThemeIds();
    const visible = installedThemes().filter((t) => ids.has(t.id));
    return [...builtInThemes(), ...visible, ...spaceThemes()];
  };

  /*
    The theme records behind the lists, by id, for writing and deleting one: each scope's as its live
    read last answered — rebuilt from every page, so a theme deleted anywhere leaves it, and a space
    left behind takes its themes with it — and, until its scope's read answers with it, a record this
    agent has just written, so a save straight after a create addresses the record rather than making
    a second one. `NewRecord` because a create answers with less than a read does (see `NewRecord`);
    nothing here reads a relation off one.
  */
  const installedRecords = new Map<string, NewRecord<Theme>>();
  const spaceRecords = new Map<string, NewRecord<Theme>>();
  const written = new Map<string, { record: NewRecord<Theme>; handle: unknown }>();

  /** A theme's record, and the dataset that holds it. */
  function themeRecord(id: string): { record: NewRecord<Theme>; handle: unknown } | undefined {
    const space = spaceRecords.get(id);
    const spaceHandle = datasetStore.currentDataset()?.handle;
    if (space && spaceHandle) return { record: space, handle: spaceHandle };
    const installed = installedRecords.get(id);
    const rootHandle = datasetStore.rootDataset()?.handle;
    if (installed && rootHandle) return { record: installed, handle: rootHandle };
    return written.get(id);
  }

  /** Hold a record this agent just wrote until its scope's read answers with it. */
  function wroteTheme(record: NewRecord<Theme>, handle: unknown): void {
    written.set(record.id, { record, handle });
  }

  /** Forget a record this agent just deleted. */
  function forgetTheme(id: string): void {
    written.delete(id);
    installedRecords.delete(id);
    spaceRecords.delete(id);
  }

  /** Put a page of one scope's records in its map, and stop holding those this agent wrote. */
  function placeRecords(into: Map<string, NewRecord<Theme>>, models: readonly Theme[]): void {
    into.clear();
    for (const model of models) {
      into.set(model.id, model);
      written.delete(model.id);
    }
  }

  /*
    The themes in this agent's library: one live read of the root dataset's, the same question any
    other reader of them asks, so one subscription. A theme written here, on another device or by an
    app being installed reaches the list with the read.

    Which of them pickers show is the agent's settings' (`AgentSettings.installedThemes`), read when
    the library first answers. A library nobody has ever chosen from shows everything, and saying so
    once is what the first answer does.
  */
  effect(() => {
    const root = datasetStore.rootDataset();
    // Deliberately leaves `themesLoaded` alone with no root dataset: there is nothing to read yet,
    // and saying "loaded" here would let a custom theme's id be guessed at before its record has had
    // any chance to arrive.
    if (!root) return;
    const handle = root.handle;
    followLive(reactivity, Theme.query(handle, {}), {
      store: 'ThemeStore',
      what: 'installed themes',
      apply: (models: Theme[], initial) => {
        placeRecords(installedRecords, models);
        setInstalledThemes(models.map(modelToThemeData));
        if (!initial && untrack(themesLoaded)) return;
        setThemesLoaded(true);
        const prefs = untrack(datasetStore.agentSettings);
        if (!prefs) {
          setVisibleThemeIds(new Set(models.map((m) => m.id)));
          return;
        }
        const trackedIds = new Set<string>();
        for (const ref of prefs.installedThemes || []) {
          const id = typeof ref === 'string' ? ref : (ref as { id?: string }).id;
          if (id) trackedIds.add(id);
        }
        if (trackedIds.size === 0 && models.length > 0) {
          // First run: every theme already there is shown.
          for (const model of models) {
            void prefs.addInstalledThemes(model).catch(() => {});
            trackedIds.add(model.id);
          }
        }
        setVisibleThemeIds(trackedIds);
      },
      stored: { read: () => Theme.findAll(handle) },
    });
  });

  /*
    The themes the space on screen holds: one live read of its dataset's, so a theme a member adds,
    changes or deletes reaches every member's pickers while they are in the space.
  */
  effect(() => {
    const handle = datasetStore.currentDataset()?.handle;
    spaceRecords.clear();
    setSpaceThemes([]);
    setSpaceThemesRead(!handle);
    if (!handle) return;
    followLive(reactivity, Theme.query(handle, {}), {
      store: 'ThemeStore',
      what: 'the space’s themes',
      apply: (models: Theme[]) => {
        placeRecords(spaceRecords, models);
        setSpaceThemes(models.map(modelToThemeData));
        setSpaceThemesRead(true);
      },
      stored: { read: () => Theme.findAll(handle) },
    });
  });

  async function setThemeInstalled(themeId: string, visible: boolean) {
    const model = themeRecord(themeId)?.record;
    const prefs = datasetStore.agentSettings();
    if (!model || !prefs) return;

    try {
      if (visible) {
        await prefs.addInstalledThemes(model);
        setVisibleThemeIds(new Set([...untrack(visibleThemeIds), themeId]));
      } else {
        await prefs.removeInstalledThemes(model);
        const next = new Set(untrack(visibleThemeIds));
        next.delete(themeId);
        setVisibleThemeIds(next);
      }
    } catch (error) {
      // Was `.catch(() => {})`, which moved the switch and wrote nothing: the picker showed the new
      // state until the next boot restored the old one.
      console.error('ThemeStore: could not change theme visibility', error);
      toasts.error('Could not save that change.');
      throw error;
    }
  }

  /*
    Installing a marketplace theme: into the agent's library, updating the copy an earlier install
    made, or into the space on screen for every member. A theme carries no grants to name, so nobody
    is asked first; its CSS is filtered where it is injected, whichever way it arrived.
  */
  async function installTheme(source: Theme, destination: InstallDestination): Promise<void> {
    const slug = source.slug || source.name.toLowerCase().replace(/\s+/g, '-');
    // Raw file-storage fields resolve to `data:<mime>;base64,...` strings, so they are decoded
    // before re-encoding — otherwise the data URI itself becomes the new file's content.
    const overridesText = decodeFileAsString(source.overrides) || null;
    const cssText = decodeFileAsString(source.css) || null;
    const files = themeFiles(overridesText, cssText);

    if (destination === 'space') {
      const space = datasetStore.currentDataset()?.handle;
      if (!space) throw new Error('There is no space open');
      if (await Theme.findOne(space, { where: { slug } })) {
        toasts.error(`"${source.name}" is already in this space`);
        return;
      }
      await Theme.create(space, {
        name: source.name,
        description: source.description,
        icon: source.icon,
        slug,
        origin: 'shared',
        version: source.version || 1,
        ...files,
      });
      toasts.success(`"${source.name}" added to this space`);
      return;
    }

    const root = datasetStore.rootDataset()?.handle;
    if (!root) throw new Error('Your library is not available yet');
    // Already installed under this slug: updated in place. Only among the library's own records —
    // slugs are not unique across datasets, and a space's theme of the same slug is that space's.
    const existing = [...installedRecords.values()].find((model) => model.slug === slug);
    if (existing) {
      await Theme.update(root, existing.id, {
        name: source.name,
        icon: source.icon,
        version: source.version,
        ...files,
      });
      // A library write is not an operation, so nothing predicts it: the list says it now, and the
      // read says it again when it answers.
      const updated: ThemeData = {
        ...modelToThemeData(existing),
        name: source.name,
        icon: source.icon,
        version: source.version,
        overrides: overridesText,
        css: cssText,
      };
      setInstalledThemes(untrack(installedThemes).map((t) => (t.id === existing.id ? updated : t)));
      toasts.success(`Theme "${source.name}" updated to v${source.version}`);
      return;
    }
    const model = await Theme.create(root, {
      name: source.name,
      icon: source.icon,
      slug,
      origin: 'marketplace',
      version: source.version,
      ...files,
    });
    wroteTheme(model, root);
    setInstalledThemes(withTheme(untrack(installedThemes), modelToThemeData(model)));
    const settings = datasetStore.agentSettings();
    if (settings) await settings.addInstalledThemes(model);
    toasts.success(`Theme "${source.name}" installed`);
  }

  const flow = createLibraryFlow<Theme, Theme>({
    reactivity,
    toasts,
    images: platform.images,
    now: () => platform.now(),
    entity: Theme as unknown as LibraryEntity<Theme>,
    noun: 'theme',
    marketplace: () => datasetStore.marketplaceDataset()?.handle,
    space: () => datasetStore.currentDataset()?.handle,
    datasetOf: (id) => datasetStore.datasets().find((d) => d.id === id)?.handle,
    me: () => session.ownDids(),
    judge: (listing) => listing,
    apply: installTheme,
  });

  const installFromMarketplace = (listingId: string) => flow.install(listingId, 'personal');

  async function writeLibraryTheme(theme: BundleTheme): Promise<string> {
    const library = datasetStore.rootDataset()?.handle;
    if (!library) throw new Error('Your library is not available yet');
    const { overrides, css } = themeFiles(JSON.stringify(theme.overrides), theme.css);
    // By slug among the library's own records only: an update must never land in a space.
    const existing = [...installedRecords.values()].find((model) => model.slug === theme.id);
    if (existing) {
      await Theme.update(library, existing.id, {
        name: theme.name,
        icon: theme.icon ?? 'palette',
        version: (existing.version || 1) + 1,
        overrides,
        css,
      });
      const updated: ThemeData = {
        ...modelToThemeData(existing),
        name: theme.name,
        icon: theme.icon ?? 'palette',
        version: (existing.version || 1) + 1,
        overrides: JSON.stringify(theme.overrides),
        css: theme.css ?? null,
      };
      setInstalledThemes(untrack(installedThemes).map((t) => (t.id === existing.id ? updated : t)));
      setVisibleThemeIds(new Set([...untrack(visibleThemeIds), existing.id]));
      return existing.id;
    }
    const model = await Theme.create(library, {
      name: theme.name,
      icon: theme.icon ?? 'palette',
      slug: theme.id,
      origin: 'bundle',
      version: 1,
      overrides,
      css,
    });
    wroteTheme(model, library);
    setInstalledThemes(withTheme(untrack(installedThemes), modelToThemeData(model)));
    /*
      Visible as well as installed. Once anything is on the visible list, a theme that is not on it is
      left out of `allThemes`, which is where every theme id is looked up — so an app's templates
      named a theme nothing could find, and fell back to the agent's own until a reload re-read the
      list. A marketplace install does the same, for the same reason.
    */
    setVisibleThemeIds(new Set([...untrack(visibleThemeIds), model.id]));
    const settings = datasetStore.agentSettings();
    if (settings) await settings.addInstalledThemes(model);
    return model.id;
  }

  /**
   * Give a space its own copy of a theme from this agent's library, by dataset id, and answer the
   * copy's id: a theme is named by its record, so what the space names has to be a record in it. The
   * same theme again — by slug — is brought up to date in place. A built-in theme is in every build,
   * so it is answered as it is.
   */
  async function copyThemeToSpace(themeId: string, datasetId: string): Promise<string> {
    const theme = untrack(installedThemes).find((t) => t.id === themeId);
    if (!theme) {
      if (themeId in themeRegistry) return themeId;
      throw new Error('That theme is not in your library');
    }
    const space = datasetStore.datasets().find((d) => d.id === datasetId)?.handle;
    if (!space) throw new Error('That space is not joined here');
    const fields = { name: theme.name, icon: theme.icon, ...themeFiles(theme.overrides, theme.css) };
    const existing = theme.slug ? await Theme.findOne(space, { where: { slug: theme.slug } }) : null;
    if (existing) {
      await Theme.update(space, existing.id, { ...fields, version: (existing.version || 1) + 1 });
      return existing.id;
    }
    const made = await Theme.create(space, { ...fields, slug: theme.slug, origin: 'shared', version: theme.version });
    return made.id;
  }

  /**
   * Copy a marketplace theme into the current space, so every member of that community gets it.
   *
   * The counterpart to `templateStore.installToSpace`, and it did not exist. The default template's
   * space-settings page browsed marketplace *templates* and installed them into the space, then
   * browsed marketplace *themes* and installed them into your personal library — the same button,
   * on the same page, meaning two different things. Nobody chose that; the space-scoped half was
   * simply missing, so the page reached for the account-scoped one.
   *
   * It matters beyond the inconsistency: writing to your root dataset is an act on your account,
   * which is why `installFromMarketplace` sits at the chrome tier. A community template can offer
   * "give this space a theme" and cannot offer "put this in your library".
   */
  function installToSpace(listingId: string): Promise<void> {
    return flow.install(listingId, 'space');
  }

  const members = {
    builtInThemes,
    installedThemes,
    spaceThemes,
    allThemes,
    setThemeInstalled,
    installFromMarketplace,
    writeLibraryTheme,
    copyThemeToSpace,
    installToSpace,
    deleteMarketplaceTheme: flow.removeListing,
    operationLoading: flow.operationLoading,
  } satisfies Partial<ThemeStore>;

  return {
    members,
    builtInThemes,
    installedThemes,
    setInstalledThemes,
    spaceThemes,
    setSpaceThemes,
    spaceThemesRead,
    themesLoaded,
    visibleThemeIds,
    setVisibleThemeIds,
    allThemes,
    themeRecord,
    wroteTheme,
    forgetTheme,
    flow,
  };
}

export type ThemeLibrary = ReturnType<typeof createThemeLibrary>;
