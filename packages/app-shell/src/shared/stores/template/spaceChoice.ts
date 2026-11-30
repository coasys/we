/**
 * Which template a space is shown with: chosen on arriving in it, again when its record or the app's
 * display policy changes under it, and by this agent's own override for it. Part of `TemplateStore` —
 * see `../TemplateStore.ts`.
 *
 * The arrival and the choosing are ordered with care — what is shown at once, what waits for the
 * space's record, and which of several overlapping choices may still paint — so read the comments
 * here before moving anything between the steps.
 */
import { followedTemplateId } from '@shared/bundles/display';
import { latestBy } from '@shared/latestBy';
import type { AppDataset } from '@shared/stores/DatasetStore';
import { AGENT_DEFAULT, FOLLOW_SPACE, SpacePreference, SpaceTemplatePreference } from '@we/entities';

import { overrideOptions, overrideTemplateId, type SpaceAppearance } from '../../spaceAppearance';
import type { TemplateStore } from '../TemplateStore';
import type { TemplateApp } from './app';
import { signalOn, type TemplateContext } from './context';
import type { TemplateLibrary } from './library';
import type { TemplateScreen } from './screen';
import { createSpaceRecordWait } from './spaceRecordWait';

export interface TemplateSpaceChoiceDeps extends TemplateContext {
  library: Pick<
    TemplateLibrary,
    'allTemplates' | 'preloadSpaceTemplates' | 'clearSpaceTemplates' | 'spaceTemplateCache' | 'defaultTemplateId'
  >;
  screen: Pick<TemplateScreen, 'replaceTemplate' | 'choosing'>;
  app: Pick<TemplateApp, 'appSpaceTemplateId'>;
}

export function createTemplateSpaceChoice(deps: TemplateSpaceChoiceDeps) {
  const { reactivity, toasts, platform, library, screen, app } = deps;
  const { memo, effect, untrack } = reactivity;
  const signal = signalOn(reactivity);
  const datasetStore = deps.datasetStore;
  const { allTemplates, preloadSpaceTemplates, clearSpaceTemplates, spaceTemplateCache, defaultTemplateId } = library;
  const { replaceTemplate, choosing } = screen;
  const { appSpaceTemplateId } = app;

  /*
    The spaces' records and this agent's overrides are the space store's, which is composed after
    this one (it depends on template preloading) and lends them, keeping the dependency one-way.
    Nothing is lent only before the space store exists, when no space can be open.
  */
  const [appearance, setAppearance] = signal<SpaceAppearance | null>(null);
  const spaceLookup = () => appearance()?.spaces() ?? [];

  function resolveSpaceFor(dataset: AppDataset) {
    const allKnownSpaces = spaceLookup();
    return dataset.sharedId
      ? allKnownSpaces.find((s) => s.url === dataset.sharedId)
      : allKnownSpaces.find((s) => s.uuid === dataset.id);
  }

  /**
   * The dataset whose template question has been answered — applied, or found to have nothing to
   * apply.
   *
   * `spaceTemplatePending` is derived from this against the current dataset rather than being a flag
   * the effect below raises, so it is true from the very frame the dataset changes. A flag would
   * depend on that effect running before every reader of it, and the reader that matters — the
   * section guard in TemplateProvider — is an effect too.
   */
  const [templateResolvedFor, setTemplateResolvedFor] = signal<string | null>(null);
  const spaceTemplatePending = () => {
    const dataset = datasetStore.currentDataset();
    return !!dataset && templateResolvedFor() !== dataset.id;
  };

  // A space joined a moment ago may not have its own record yet — see `spaceRecordWait.ts`.
  const spaceRecord = createSpaceRecordWait({
    reactivity,
    timers: platform.timers,
    currentId: () => datasetStore.currentDataset()?.id ?? null,
    spaceOf: () => {
      const dataset = datasetStore.currentDataset();
      return dataset ? resolveSpaceFor(dataset) : undefined;
    },
    hasTemplate: (id) => allTemplates().some((t) => t.id === id),
    choose: async () => {
      const dataset = datasetStore.currentDataset();
      if (dataset) await chooseSpaceTemplate(dataset);
    },
    settle: setTemplateResolvedFor,
  });

  // On space switch: apply default template.
  // When navigateToSpace pre-loads templates, the cache is already populated and the
  // template switches synchronously here. For deep links / page refresh, takes the async path.
  let lastSpaceDatasetId: string | null = null;
  effect(() => {
    const dataset = datasetStore.currentDataset();
    if (!dataset) {
      clearSpaceTemplates();
      lastSpaceDatasetId = null;
      return;
    }
    if (dataset.id === lastSpaceDatasetId) return;
    lastSpaceDatasetId = dataset.id;
    // Only arriving in a space asks again; what is read while answering is not something to follow.
    untrack(() => arriveIn(dataset));
  });

  function arriveIn(dataset: AppDataset): void {
    if (spaceTemplateCache.has(dataset.id)) {
      // Templates were pre-loaded by navigateToSpace — apply synchronously
      const cachedSpace = resolveSpaceFor(dataset);
      const followed = followedTemplateId(cachedSpace?.defaultTemplateId, appSpaceTemplateId());
      if (followed) {
        const template =
          allTemplates().find((t) => t.id === followed && t._fromSpace) ||
          allTemplates().find((t) => t.id === followed);
        if (template) replaceTemplate(template);
        // Named and not loaded yet — the app's own template, early on a cold start. The follow below
        // puts it up when it arrives; until then the one on screen is not this space's.
        else choosing.start(dataset.id);
      }
      /*
        What following the space shows is up at once; this agent's own choice for the space still has
        the last word, as on the path below. The cache holds the space's templates, not this agent's
        override, and a reload at a space's address or a switch from the sidebar both arrive warm —
        so without this read a template somebody chose for a space was dropped on every arrival.
        Quiet: a warm arrival has never said which template a space is seen with, and every switch
        from the sidebar is one.

        Settled only once that is answered and the space's own record is here. The cache says the
        templates were read, not that the record naming one of them has arrived: a join warms the
        cache before switching to the space, often before its record has synced, and settling then
        let the section guard rewrite a link into the space's own template before that template was
        known. The same holds for the stand-in shown while the override is read.
      */
      void chooseSpaceTemplate(dataset, undefined, { shownEarly: true, quiet: true }).finally(() => {
        if (lastSpaceDatasetId !== dataset.id) return;
        if (resolveSpaceFor(dataset)) setTemplateResolvedFor(dataset.id);
        else spaceRecord.wait(dataset.id);
      });
    } else {
      /*
        The app's display policy decides this space's template whenever the agent follows the space,
        which is nearly always — so it is shown now rather than after the space's templates and this
        agent's override for it have been read, seconds later on a reload. The read below still has
        the last word: an override for this space replaces it.
      */
      const policy = appSpaceTemplateId();
      const early = policy ? allTemplates().find((t) => t.id === policy) : undefined;
      if (early) replaceTemplate(early);
      else choosing.start(dataset.id);
      // Deep link or first boot — async path. Settled on every way out, a failure included: the
      // template on screen is then the answer, and anything waiting on one should stop waiting. Only
      // while still in that space: a slow answer for one already left must not overwrite the
      // answer for the space now open, which would leave it pending for good.
      void applySpaceTemplate(dataset, undefined, { shownEarly: !!early }).finally(() => {
        if (lastSpaceDatasetId !== dataset.id) return;
        // Choosing is over, whatever it decided — including "leave what is there".
        choosing.done(dataset.id);
        // A space joined a moment ago may not have its own record yet, so nothing above could say
        // which template it shows. Not settled: see `spaceRecordWait.ts`.
        if (!resolveSpaceFor(dataset)) spaceRecord.wait(dataset.id);
        else setTemplateResolvedFor(dataset.id);
      });
    }
  }

  /*
    The space's default template, followed after the space has settled.

    The choice above is made on arriving in a space. A record can arrive in pieces — the `Space`
    first and its `defaultTemplateId` a moment later — and a space need not name a default at all,
    so "none yet" and "none" read alike when it is made. And another member can change the default
    while this agent is in the space. Either way the record changes under a space that has already
    settled, and nothing asked again. Keyed on the template it names *and* whether that template is
    loaded, because a space's own template syncs in like its record.

    Only within one space: arriving in another is the effect above's to answer, and a space still
    pending is the wait's.
  */
  let followedDefault: { dataset: string; template: string } | null = null;
  effect(() => {
    const dataset = datasetStore.currentDataset();
    const named = dataset ? (resolveSpaceFor(dataset)?.defaultTemplateId ?? '') : '';
    const present = !named || allTemplates().some((t) => t.id === named);
    const key = dataset ? { dataset: dataset.id, template: present ? named : '' } : null;
    const previous = followedDefault;
    followedDefault = key;
    if (!dataset || !key || previous?.dataset !== key.dataset || previous.template === key.template) return;
    if (templateResolvedFor() !== dataset.id) return;
    void untrack(() => chooseSpaceTemplate(dataset));
  });

  /**
   * This agent's template override for a space, migrating the legacy record on the way past.
   *
   * `SpaceTemplatePreference` could say only whether to follow the space or follow your own default.
   * `SpacePreference.templateId` says *which* template, and expresses both of those as values —
   * `''` and `AGENT_DEFAULT` — so it strictly subsumes the older record. Rather than read two
   * shapes forever, the first time a space is opened with a legacy record and no new one, the old
   * answer is written across and the old record deleted.
   *
   * Migrating on read rather than in a boot sweep: it touches only spaces actually visited, needs no
   * separate pass to fail halfway through, and a record that never gets read never mattered.
   */
  async function migrateAndReadTemplateOverride(
    library: Parameters<typeof SpacePreference.findAll>[0],
    dataset: AppDataset,
  ): Promise<string> {
    const [preference] = await SpacePreference.findAll(library, {
      where: { spaceUuid: dataset.id },
    }).catch(() => [] as SpacePreference[]);
    if (preference) return preference.templateId || FOLLOW_SPACE;

    const spaceUrl = dataset.sharedId || dataset.id;
    const [legacy] = await SpaceTemplatePreference.findAll(library, { where: { spaceUrl } }).catch(
      () => [] as SpaceTemplatePreference[],
    );
    if (!legacy) return FOLLOW_SPACE;

    const templateId = legacy.preference === 'user' ? AGENT_DEFAULT : FOLLOW_SPACE;
    try {
      await SpacePreference.create(library, { spaceUuid: dataset.id, templateId });
      await legacy.delete();
    } catch (error) {
      // A failed migration must not stop the space opening — the value is still known here, and the
      // next visit will try again.
      console.warn('TemplateStore: could not migrate SpaceTemplatePreference', error);
    }
    return templateId;
  }

  async function applySpaceTemplate(
    dataset: AppDataset,
    fallback?: string,
    options: { shownEarly?: boolean } = {},
  ): Promise<void> {
    // preloadSpaceTemplates handles cache hit (sync restore) or miss (a fetch)
    await preloadSpaceTemplates(dataset);
    await chooseSpaceTemplate(dataset, fallback, options);
  }

  /*
    Chooses overlap: a republish for a failed default save starts another choose while an earlier
    one is still inside the preference read, and the earlier one's record — read before the
    rollback landed — must not paint over the newer one's. `latest` makes the newest choose the
    only one still current after the await, and the record is re-read after it, so even the newest
    answers with what the record says now rather than what it said when the choose began. Kept per
    space: a choose still reading for the space just left must not stale the one for the space the
    user is in now.
  */
  const chooseLatestFor = latestBy<string>();

  /**
   * Which template this space shows, from what has already been read — its record, this agent's
   * override, the templates loaded. The half of `applySpaceTemplate` after the preload, so the
   * late path below can run it without restoring the cached template list over newer arrivals.
   */
  async function chooseSpaceTemplate(
    dataset: AppDataset,
    fallback?: string,
    options: { shownEarly?: boolean; quiet?: boolean } = {},
  ): Promise<void> {
    const still = chooseLatestFor(dataset.id).begin();

    // Read per-space preferences from we-root directly rather than through SpaceStore, which mounts
    // after this one — the same reason it lends `SpaceAppearance`.
    const library = datasetStore.rootDataset()?.handle;
    const templateOverride = library ? await migrateAndReadTemplateOverride(library, dataset) : FOLLOW_SPACE;
    if (!still()) return;

    // Use mySpaces cache for defaultTemplateId — avoids a redundant Space.findOne round-trip. Read
    // after the await: the record can have changed under the wait — a save rolled back republishes
    // the stored id — and this paints what it says now.
    const cachedSpace = resolveSpaceFor(dataset);

    // The override names *which* template this agent wants here, so it answers on its own —
    // including when the space set no default at all, which the community-default path cannot act
    // on. `AGENT_DEFAULT` means "whatever my default is", so leave whatever is already applied.
    if (templateOverride === AGENT_DEFAULT) {
      // "Leave it" means the agent's default, not the app's template shown while this was read.
      const own = options.shownEarly ? allTemplates().find((t) => t.id === defaultTemplateId()) : undefined;
      if (own && datasetStore.currentDataset()?.id === dataset.id) replaceTemplate(own);
      return;
    }
    const spaceTemplateId =
      (templateOverride === FOLLOW_SPACE
        ? followedTemplateId(cachedSpace?.defaultTemplateId, appSpaceTemplateId())
        : templateOverride) ?? fallback;
    if (!spaceTemplateId) return;

    const spaceTemplate =
      allTemplates().find((t) => t.id === spaceTemplateId && t._fromSpace) ||
      allTemplates().find((t) => t.id === spaceTemplateId);
    if (!spaceTemplate) return;

    // Guard: if the user navigated away before the async work completed, skip
    if (datasetStore.currentDataset()?.id !== dataset.id) return;

    replaceTemplate(spaceTemplate);

    // Only worth saying when the agent prefers their own template generally and has expressed no
    // choice for this space — an explicit override, either way, is not a surprise worth a toast.
    const settings = datasetStore.agentSettings();
    if (!options.quiet && settings && !settings.useSpaceTemplate && templateOverride === FOLLOW_SPACE) {
      toasts.info(`Viewing with this space's template. Open its settings to use your own.`, 7000);
    }
  }

  /*
    Changing app changes how the space on screen is shown when the app has a display policy, so the
    space's template is chosen again. Deferred: on first run the space effect above has just chosen it.
  */
  let policySeen: { id: string | undefined } | null = null;
  effect(() => {
    const policy = appSpaceTemplateId();
    const seen = policySeen;
    policySeen = { id: policy };
    if (!seen || seen.id === policy) return;
    const dataset = untrack(datasetStore.currentDataset);
    // A space with no template of its own falls back to the agent's default, so leaving an app
    // that showed it its own way does not leave that app's template on screen.
    if (dataset) void untrack(() => applySpaceTemplate(dataset, defaultTemplateId()));
  });

  /** The template a space's override names for this agent, `''` when it names none. */
  const overriddenTemplateFor = (datasetId: string): string => {
    const lent = appearance();
    if (!lent) return '';
    return overrideTemplateId(
      lent.overrideFor(datasetId).template,
      lent.spaceFor(datasetId)?.defaultTemplateId,
      defaultTemplateId(),
    );
  };

  const templateOverrideOptions = memo(() => {
    const byId = (id: string) => allTemplates().find((t) => t.id === id)?.meta?.name;
    const space = appearance()?.spaceFor(datasetStore.currentDataset()?.id ?? '');
    return overrideOptions({
      choices: allTemplates().map((t) => ({ label: t.meta?.name || t.id || '', value: t.id || '' })),
      spaceDefaultName: byId(space?.defaultTemplateId ?? ''),
      agentDefaultName: byId(defaultTemplateId()),
    });
  });

  async function setSpaceTemplateOverride(templateId: string, spaceUuid?: string): Promise<void> {
    const lent = untrack(appearance);
    const datasetId = spaceUuid ?? datasetStore.currentDataset()?.id;
    if (!lent || !datasetId) return;
    await lent.setOverride(datasetId, 'template', templateId);
    if (datasetStore.currentDataset()?.id !== datasetId) return;
    const wanted = untrack(() => overriddenTemplateFor(datasetId));
    const template = untrack(allTemplates).find((t) => t.id === wanted);
    if (template) replaceTemplate(template);
  }

  const members = {
    provideSpaceAppearance: (lent: SpaceAppearance) => setAppearance(lent),
    templateOverrideOptions,
    setSpaceTemplateOverride,
    spaceTemplatePending,
    awaitingSpaceRecord: spaceRecord.waiting,
  } satisfies Partial<TemplateStore>;

  return { members };
}
