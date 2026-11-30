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

export interface ThemeLibraryDeps {
  reactivity: ReactivityPort;
  /** The device's storage, the clock, and how a screenshot is encoded. */
  platform: Pick<PlatformPort, 'storage' | 'now' | 'images'>;
  toasts: Toasts;
  sessionStore: Pick<SessionStore, 'devTools' | 'me'>;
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

  // Map theme record id → record for save/delete. `NewRecord` because entries arrive
  // both from a load and from whatever a save or install just wrote, and a create carries no
  // relations (see `NewRecord`) — nothing here reads one, an entry existing to be saved and deleted.
  const themeRecordMap = new Map<string, NewRecord<Theme>>();

  async function loadSpaceThemes() {
    const handle = datasetStore.currentDataset()?.handle;
    if (!handle) {
      setSpaceThemes([]);
      return;
    }
    try {
      const models = await Theme.findAll(handle);
      for (const model of models) themeRecordMap.set(model.id, model);
      setSpaceThemes(models.map(modelToThemeData));
    } catch (e) {
      console.error('ThemeStore: failed to load space themes', e);
    }
  }

  async function loadInstalledThemes() {
    const handle = datasetStore.rootDataset()?.handle;
    // Deliberately does *not* open the gate below: with no root dataset there is nothing to load
    // yet, and saying "loaded" here would let a custom theme's id be guessed at before its record
    // has had any chance to arrive.
    if (!handle) return;
    try {
      const models = await Theme.findAll(handle);
      for (const model of models) themeRecordMap.set(model.id, model);
      setInstalledThemes(models.map(modelToThemeData));
      setThemesLoaded(true);

      // Build visible set from AgentSettings.installedThemes HasMany
      const prefs = datasetStore.agentSettings();
      if (prefs) {
        const refs = prefs.installedThemes || [];
        const trackedIds = new Set<string>();
        for (const ref of refs) {
          const id = typeof ref === 'string' ? ref : (ref as { id?: string }).id;
          if (id) trackedIds.add(id);
        }
        if (trackedIds.size === 0 && models.length > 0) {
          // First run: auto-register all existing themes as visible
          for (const model of models) {
            await prefs.addInstalledThemes(model).catch(() => {});
            trackedIds.add(model.id);
          }
        }
        setVisibleThemeIds(trackedIds);
      } else {
        setVisibleThemeIds(new Set(models.map((m) => m.id)));
      }
    } catch (e) {
      console.error('ThemeStore: failed to load installed themes', e);
    }
  }

  // Load installed themes when the root dataset is ready
  effect(() => {
    if (datasetStore.rootDataset()) void loadInstalledThemes();
  });

  // Load space themes when the space on screen changes
  effect(() => {
    if (datasetStore.currentDataset()) void loadSpaceThemes();
    else setSpaceThemes([]);
  });

  async function setThemeInstalled(themeId: string, visible: boolean) {
    const model = themeRecordMap.get(themeId);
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
    const files = themeFiles(decodeFileAsString(source.overrides) || null, decodeFileAsString(source.css) || null);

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
      await loadSpaceThemes();
      toasts.success(`"${source.name}" added to this space`);
      return;
    }

    const root = datasetStore.rootDataset()?.handle;
    if (!root) throw new Error('Your library is not available yet');
    /*
      Already installed under this slug: updated in place.

      Constrained to models that are actually *installed*, which means the ones living in the root
      dataset. `themeRecordMap` is also filled by `loadSpaceThemes`, from every space visited
      this session and never pruned, so an unconstrained slug match could bind the record to a theme
      belonging to a *space* — and `save()` would then publish marketplace content into that space,
      for every member, while the toast said "updated" and the installed list showed nothing new.
      Slugs are not unique across datasets and were never meant to be.
    */
    const installedIds = new Set(installedThemes().map((theme) => theme.id));
    const existing = [...themeRecordMap.values()].find((model) => installedIds.has(model.id) && model.slug === slug);
    if (existing) {
      existing.name = source.name;
      existing.icon = source.icon;
      existing.version = source.version;
      Object.assign(existing, files);
      await existing.save();
      const updated = modelToThemeData(existing);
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
    themeRecordMap.set(model.id, model);
    setInstalledThemes([...untrack(installedThemes), modelToThemeData(model)]);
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
    me: () => session.me()?.dids ?? session.me()?.did,
    judge: (listing) => listing,
    asks: false,
    apply: installTheme,
  });

  const installFromMarketplace = (listingId: string) => flow.install(listingId, 'personal');

  async function writeLibraryTheme(theme: BundleTheme): Promise<string> {
    const library = datasetStore.rootDataset()?.handle;
    if (!library) throw new Error('Your library is not available yet');
    const { overrides, css } = themeFiles(JSON.stringify(theme.overrides), theme.css);
    // By slug among the installed ones only — `themeRecordMap` also holds every space's themes, and an
    // update must never land in a space. See `installFromMarketplace`.
    const installedIds = new Set(installedThemes().map((t) => t.id));
    const existing = [...themeRecordMap.values()].find(
      (model) => installedIds.has(model.id) && model.slug === theme.id,
    );
    if (existing) {
      existing.name = theme.name;
      existing.icon = theme.icon ?? 'palette';
      existing.version = (existing.version || 1) + 1;
      existing.overrides = overrides;
      existing.css = css;
      await existing.save();
      const updated = modelToThemeData(existing);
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
    themeRecordMap.set(model.id, model);
    setInstalledThemes([...untrack(installedThemes), modelToThemeData(model)]);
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
    installToSpace,
    deleteMarketplaceTheme: flow.removeListing,
    operationLoading: flow.operationLoading,
    loadInstalledThemes,
    // Schema-facing alias: templates re-pull the space theme list after a
    // mutation they performed themselves (e.g. deleting a space theme),
    // mirroring templateStore.refreshSpaceTemplates.
    refreshSpaceThemes: loadSpaceThemes,
  } satisfies Partial<ThemeStore>;

  return {
    members,
    builtInThemes,
    installedThemes,
    setInstalledThemes,
    spaceThemes,
    setSpaceThemes,
    themesLoaded,
    visibleThemeIds,
    setVisibleThemeIds,
    allThemes,
    themeRecordMap,
    loadSpaceThemes,
    flow,
  };
}

export type ThemeLibrary = ReturnType<typeof createThemeLibrary>;
