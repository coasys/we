/**
 * The templates this agent has: WE's own, its library's and the open space's, as copies of their
 * records run through the trust gate, and the lists every picker draws from them. Part of
 * `TemplateStore` — see `../TemplateStore.ts`.
 *
 * First of the parts, because every other one reads what it holds: the template on screen is one of
 * these, the app is chosen from them, a space's template is found among them, and every write puts
 * its record back here.
 */
import { readBootSnapshot } from '@shared/bundles/bootSnapshot';
import { readInstalledBundles } from '@shared/bundles/installedBundles';
import { offeredInPickers } from '@shared/devOnlyOffers';
import { withDerivedIds } from '@shared/registries/derivedIds';
import { reservedTemplateIds } from '@shared/registries/reservedTemplateIds';
import { seedBundlePieces } from '@shared/registries/seedBundles';
import { devOnlyTemplateIds, templateRegistry } from '@shared/registries/templateRegistry';
import { profileTemplate, settingsTemplate } from '@shared/schemas';
import type { AppDataset } from '@shared/stores/DatasetStore';
import { reserveId } from '@shared/templateIdentity';
import { withLibrary, withLibraryListed } from '@shared/templateLists';
import { deepClone } from '@shared/utils';
import { type NewRecord, trace } from '@we/backend-shared';
import { asFileField, decodeTemplateFile, encodeTemplateFile, Template } from '@we/entities';
import { latest } from '@we/module-shared';
import type { TemplateMeta, TemplateSchema } from '@we/schema-shared';
import { drawsOf, parseRecordViewKey, TEMPLATE_SCHEMA_VERSION } from '@we/schema-shared';

import { APP_TIER, type CapabilityGroup, CHROME_TIER, SPACE_TIER } from '../../registries/templateSurface';
import { acceptTemplate, describeAcceptance, describeRefusal, templateIdentityOf } from '../../templateAcceptance';
import { stampText } from '../../templateSync';
import type { RefusedTemplate, TemplateStore, TemplateSwitcherGroup, TemplateSwitcherItem } from '../TemplateStore';
import { signalOn, type TemplateContext } from './context';

const emptyMeta: TemplateMeta = { name: '', description: '', icon: '' };
export const emptyTemplate: TemplateSchema = {
  schemaVersion: TEMPLATE_SCHEMA_VERSION,
  id: '',
  meta: emptyMeta,
  type: '',
  children: [],
  slots: {},
  routes: [],
};

/** How a switcher row's id marks a space's copy of a template apart from this agent's own. */
export const SPACE_PREFIX = 'space::';

/**
 * The `origin`s of a library record that are not a stranger's: made here (`custom`, or none, for a
 * record written before origins were kept) and brought by a bundle somebody installed (`bundle`).
 * Anything else — the marketplace's — came in from outside.
 */
/** The `origin` of a space's copy of a template that a starter gave it — see `forkIntoSpace`. */
export const STARTER_ORIGIN = 'starter';

const NOT_A_STRANGERS = new Set(['', 'custom', 'bundle', STARTER_ORIGIN]);

/**
 * A template as read from a library record, marked by where the record says it came from and by
 * nothing the template says about itself. Whatever it claims is taken away (`_fromStranger`), and a
 * stranger's is marked and loses any `source` it carries, which only a bundle install writes — so a
 * marketplace template naming a built-in bundle is not that bundle's app.
 */
function readFromRecord(raw: unknown, origin: string | undefined): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const { _fromStranger: _claimed, ...rest } = raw as Record<string, unknown>;
  if (NOT_A_STRANGERS.has(origin ?? '')) return rest;
  const { source: _dropped, ...stranger } = rest;
  return { ...stranger, _fromStranger: true };
}

/**
 * The `origin` a record of a template saved here is written with. A copy of a stranger's stays a
 * stranger's, as a copy of a bundle's keeps its `source`: forking a marketplace app does not make it
 * one somebody made here.
 */
export const savedOrigin = (schema: Pick<TemplateSchema, '_fromStranger'>) =>
  schema._fromStranger ? 'marketplace' : 'custom';

/**
 * The tier a template in the person's own library is accepted at: the space tier for a stranger's,
 * the app tier for one an installed bundle brought (`source`), which is the most that bundle can be
 * drawn with, and the chrome tier for one made here. Read off the raw value as `readFromRecord` left
 * it, before it has been judged to be a template at all — or as the boot snapshot kept it, which
 * this device wrote from the library.
 */
function libraryTier(raw: unknown): readonly CapabilityGroup[] {
  const read =
    raw && typeof raw === 'object' ? (raw as { source?: { bundle?: unknown }; _fromStranger?: unknown }) : {};
  if (read._fromStranger === true) return SPACE_TIER;
  return typeof read.source?.bundle === 'string' ? APP_TIER : CHROME_TIER;
}

// Per-session cache of space templates keyed by dataset id.
// Populated on first visit; subsequent visits restore synchronously without a fetch.
export interface SpaceTemplateCacheEntry {
  schemas: TemplateSchema[];
  models: Map<string, Template>;
  ids: Set<string>;
}

export function createTemplateLibrary(ctx: TemplateContext) {
  const { reactivity, platform } = ctx;
  const { memo, effect, untrack } = reactivity;
  const signal = signalOn(reactivity);
  const session = ctx.sessionStore;
  const datasetStore = ctx.datasetStore;

  /*
    Map template ID → the model instance, for we-root and for the current space's templates.

    `NewRecord` because both are filled from two places — a `findAll` on load, and whatever a save or
    an install just wrote — and a create carries no relations (see `NewRecord`). Nothing reads one off
    these: an entry is here to be addressed, saved and deleted by id. Saying so is what lets the two
    fills agree, rather than leaving a `screenshots` nobody may trust on half the entries.
  */
  const savedTemplateMap = new Map<string, NewRecord<Template>>();
  /** Library records that failed validation, by record id. See {@link RefusedTemplate}. */
  const refusedRecords = new Map<string, NewRecord<Template>>();
  const [refusedTemplates, setRefusedTemplates] = signal<RefusedTemplate[]>([]);
  const spaceTemplateMap = new Map<string, NewRecord<Template>>();
  /**
   * The version this agent last saved, by record id — how the watch below tells its own saves
   * coming back from somebody else's. An entry is consumed when its echo arrives. See
   * `templateChanges`.
   */
  const ownSaves = new Map<string, string>();
  /**
   * Records something outside this store is writing right now (`writtenElsewhere`). Their writer
   * reads them back itself, so the watch does not act on them meanwhile.
   */
  const writingElsewhere = new Set<string>();
  /** Note a write this agent made to a template record, so its echo is not taken for news. */
  function noteOwnWrite(record: { id: string; version?: unknown }): void {
    ownSaves.set(record.id, stampText(record.version));
  }

  /**
   * Make a template in this agent's library.
   *
   * The record is all there is to write: a library template is listed unless the agent hid it
   * (`AgentSettings.hiddenTemplates`), so another device watching the library lists it as soon as
   * it arrives, and so does one written by an agent or a bundle.
   */
  /**
   * Hides and unhides this session made, by record id, until the agent's settings read them back. A
   * reload of the library can land before the settings it reads have heard of the change, and would
   * otherwise put back a template just hidden.
   */
  const hiddenHere = new Map<string, boolean>();

  /** Whether this agent hid a library record from their lists. */
  function isHidden(recordId: string): boolean {
    const here = hiddenHere.get(recordId);
    if (here !== undefined) return here;
    // Without `include` a relation reads back as ids, or as records carrying one.
    const refs = (datasetStore.agentSettings()?.hiddenTemplates ?? []) as (string | { id: string })[];
    return refs.some((ref) => (typeof ref === 'string' ? ref : ref.id) === recordId);
  }

  async function createLibraryTemplate(
    handle: unknown,
    data: Parameters<typeof Template.create>[1],
  ): Promise<NewRecord<Template>> {
    const record = await Template.create(handle, data);
    noteOwnWrite(record);
    return record;
  }

  const spaceTemplateCache = new Map<string, SpaceTemplateCacheEntry>();
  /** Loads of a space's templates still running, by dataset id — see `preloadSpaceTemplates`. */
  const spaceTemplateLoads = new Map<string, Promise<void>>();

  // Built-in templates from registry (always available)
  const builtInTemplates: TemplateSchema[] = Object.entries(templateRegistry).map(([id, template]) => ({
    ...deepClone(template),
    id,
  }));

  // Shell templates — static system pages (profile, settings, testing)
  // The landing page is an overlay (`shellStore.activeView` is `about`), not a currentTemplate value
  const shellTemplates: TemplateSchema[] = [
    { ...deepClone(withDerivedIds(profileTemplate, 'profile')), id: 'profile' },
    { ...deepClone(withDerivedIds(settingsTemplate, 'settings')), id: 'settings' },
    /*
      The schema-test harness is deliberately absent, and was dead weight here rather than a feature.

      This list is a fallback for resolving a *template* — a persisted `defaultTemplateId` on boot,
      or a `switchTemplate` id. The harness is neither: it is only ever reached through
      `openView('schema-tests')`, which goes to the shell-view registry and never looks here. It
      is not in `templateManagementList` either, so it could not be made anyone's default.

      Its entry was therefore unreachable, and its cost was a static import of ~97KB of test schemas
      that a production build shipped. See `schemaTestsView` for where it lives now and why that
      shape is the thing keeping it out of the bundle.
    */
  ];

  // State
  const [allTemplates, setAllTemplates] = signal<TemplateSchema[]>([...builtInTemplates]);
  /** Write the list from what it holds now — the port's setters take values, never updaters. */
  const changeAll = (next: (now: TemplateSchema[]) => TemplateSchema[]) => setAllTemplates(next(untrack(allTemplates)));

  /*
    What the last session on this device was drawn with, standing in for the library and the settings
    until they answer — so a reload opens in the app somebody is in rather than in WE's for the
    seconds the library takes. See `bundles/bootSnapshot.ts`. Each template in it is accepted exactly
    as the library's are, and the whole of it is dropped the moment the library has loaded.
  */
  const [libraryLoaded, setLibraryLoaded] = signal(false);
  const bootSnapshot = memo(() => (libraryLoaded() ? null : readBootSnapshot(platform.storage, session.me()?.did)));
  effect(() => {
    const snapshot = bootSnapshot();
    if (!snapshot?.templates.length) return;
    const accepted = snapshot.templates.flatMap((raw) => {
      const result = acceptTemplate(raw, { origin: 'your library', grants: libraryTier(raw) });
      return result.schema ? [{ ...result.schema, id: raw.id }] : [];
    });
    const ids = new Set(accepted.map((t) => t.id));
    changeAll((prev) => withLibrary(prev, [...builtInTemplates.filter((t) => !ids.has(t.id)), ...accepted]));
  });
  const [installedIds, setInstalledIds] = signal<Set<string>>(new Set());
  const changeInstalled = (next: (now: Set<string>) => Set<string>) => setInstalledIds(next(untrack(installedIds)));
  const [loading, setLoading] = signal(true);

  /*
    An app template is the chrome around every space, chosen by the agent — never a space's template.
    It is stored like any template, so every list a space's template is chosen from leaves it out.
  */
  const isApp = (t: TemplateSchema) => t.meta?.role === 'app';
  // A bundle's page is the app's own as well: opened by the host, never chosen for a space.
  const isPage = (t: TemplateSchema) => t.meta?.role === 'page';
  // A kept part is a piece to put into a layout, never a layout: it is found by the assistants and the marketplace.
  const isPart = (t: TemplateSchema) => t.meta?.role === 'part';
  // A showcase template only while developer tools are showing — see `offeredInPickers`.
  const spaceChoosable = () =>
    offeredInPickers(
      allTemplates().filter((t) => !isApp(t) && !isPage(t) && !isPart(t)),
      session.devTools(),
      devOnlyTemplateIds,
    );

  const spaceTemplates = () => spaceChoosable().filter((t) => t._fromSpace);

  const builtInTemplatesAccessor = () => spaceChoosable().filter((t) => isBuiltInTemplateId(t.id || ''));

  // User-installed templates that are neither built-in core nor from the current space
  const myTemplates = () => {
    const installed = installedIds();
    return spaceChoosable().filter(
      (t) => !isBuiltInTemplateId(t.id || '') && !t._fromSpace && installed.has(t.id || ''),
    );
  };

  const toSwitcherItems = (templates: TemplateSchema[], prefix = ''): TemplateSwitcherItem[] =>
    templates.map((t) => ({
      id: prefix + (t.id || ''),
      name: t.meta?.name || '',
      icon: t.meta?.icon || '',
      // From the unprefixed id: the prefix distinguishes a space's copy from your own for keying
      // rows, and is not part of any identity the template registry knows about.
      // Not one an installed app brought, which is that app's: editing it means forking it.
      editable: !isBuiltInTemplateId(t.id || '') && !t.source,
      renders: [
        ...new Set(
          [
            ...Object.keys(t.meta?.recordViews ?? {}).map((key) => parseRecordViewKey(key)?.entity),
            ...drawsOf(t).map((draws) => draws.entity),
          ].filter((entity) => entity !== undefined),
        ),
      ],
    }));

  // Grouped template data for the template switcher UI — flat name/icon fields allow $filter in schemas
  /*
    A view is one part of a space, never a space's whole interface, so it is not among the templates a
    space can wear: chosen there, it replaced everything, tree included. Left in `spaceTemplates` and
    the rest, which the editor reads to say whose a view is; taken out only where a template is worn.
  */
  const wearable = (templates: TemplateSchema[]) => templates.filter((t) => t.meta?.role !== 'view');
  const switcherGroups = (): TemplateSwitcherGroup[] => [
    { label: 'Space templates', items: toSwitcherItems(wearable(spaceTemplates()), SPACE_PREFIX) },
    { label: 'My templates', items: toSwitcherItems(wearable(myTemplates())) },
    { label: 'Built-in', items: toSwitcherItems(wearable(builtInTemplatesAccessor())) },
  ];

  const defaultTemplateId = () => datasetStore.agentSettings()?.defaultTemplateId || 'default';

  /** Load saved templates from the root dataset and merge with built-in */
  async function loadSavedTemplates(): Promise<void> {
    try {
      const handle = datasetStore.rootDataset()?.handle;
      if (!handle) return;

      const allDbTemplates = await Template.findAll(handle);

      savedTemplateMap.clear();
      refusedRecords.clear();
      const savedTemplates: TemplateSchema[] = [];
      const refused: RefusedTemplate[] = [];

      for (const template of allDbTemplates) {
        const raw = readFromRecord(decodeTemplateFile<TemplateSchema>(template.schema), template.origin);
        if (!raw) continue;

        // Your own installed templates, at the chrome tier — this is the agent's own library, and
        // one of these may legitimately be a chrome template — at the app tier, for one an installed
        // bundle brought, or at the space tier, for one from the marketplace. Checked all the same: a
        // template installed six months ago from a marketplace is not more trustworthy for having
        // aged, and a structurally broken one blanks the app just as thoroughly.
        const accepted = acceptTemplate(raw, { origin: 'your library', grants: libraryTier(raw) });
        // Named by what the library lists it as, so a warning leads to the template to fix.
        const own = templateIdentityOf(raw);
        const identity = { name: template.name || own.name, id: own.id || template.id };
        if (!accepted.schema) {
          console.warn(describeAcceptance(accepted, 'your library', identity).join('\n'));
          refusedRecords.set(template.id, template);
          refused.push({
            id: template.id,
            name: template.name || (raw as Partial<TemplateSchema>).meta?.name || 'Untitled template',
            icon: template.icon || (raw as Partial<TemplateSchema>).meta?.icon || 'warning',
            reason: describeRefusal(accepted),
          });
          continue;
        }
        if (accepted.blocked.length || accepted.refusedElements.length)
          console.warn(describeAcceptance(accepted, 'your library', identity).join('\n'));
        const schema = accepted.schema;
        // Prefer the ID embedded in the schema (set during save) over deriving from name
        const requested = schema.id || template.name?.toLowerCase().replace(/\s+/g, '-') || template.id;
        // Re-ids a record written before ids were reserved, so it stops hiding a built-in.
        const templateId = await adoptStoredId(template, schema, requested);

        const entry = { ...schema, id: templateId, templateVersion: template.version ?? 1 };
        savedTemplates.push(entry);
        savedTemplateMap.set(templateId, template);
      }

      setRefusedTemplates(refused);

      // If a saved template shares an ID with a core template, use the saved version
      const savedIds = new Set(savedTemplates.map((t) => t.id));
      const filteredCore = builtInTemplates.filter((t) => !savedIds.has(t.id));
      changeAll((prev) => withLibrary(prev, [...filteredCore, ...savedTemplates]));
      setLibraryLoaded(true);

      const library = [...savedTemplateMap].map(([id, model]): [string, string] => [id, model.id]);
      changeInstalled((prev) => withLibraryListed(prev, library, isHidden, (id) => spaceTemplateMap.has(id)));
    } catch (error) {
      console.error('TemplateStore: loadSavedTemplates error', error);
    }
  }

  /** Remove all current-space templates from state — call before switching spaces */
  function clearSpaceTemplates() {
    const spaceIds = new Set(spaceTemplateMap.keys());
    spaceTemplateMap.clear();
    if (spaceIds.size === 0) return;
    // Remove only _fromSpace entries — personal templates with the same slug must stay
    changeAll((prev) => prev.filter((t) => !t._fromSpace));
    changeInstalled((prev) => {
      const next = new Set(prev);
      // Only drop from installedIds if the ID isn't also a personal template
      spaceIds.forEach((id) => {
        if (!savedTemplateMap.has(id)) next.delete(id);
      });
      return next;
    });
  }

  /**
   * Read a space's templates — decoded, through the trust gate, keyed by the id each is known by —
   * without touching what is on screen. `loadSpaceTemplates` puts what this reads in place on entering
   * a space; `refreshSpaceTemplatesInPlace` does when one changes while it is open.
   */
  async function readSpaceTemplates(dataset: AppDataset): Promise<SpaceTemplateCacheEntry> {
    const readStarted = platform.elapsed();
    const spaceDbTemplates = await Template.findAll(dataset.handle);
    // Each record's schema is a stored file the backend resolves as it reads, so the count is the cost.
    trace('dataset', 'space:templates', {
      dataset: dataset.id,
      count: spaceDbTemplates.length,
      ms: Math.round(platform.elapsed() - readStarted),
    });
    const schemas: TemplateSchema[] = [];
    const models = new Map<string, Template>();

    for (const template of spaceDbTemplates) {
      const raw = decodeTemplateFile<TemplateSchema>(template.schema);
      if (!raw) {
        // Skipped, it drops out of the space's templates while any copy on screen stays: said, so a
        // layout that can no longer be saved or offered to the assistant has a cause somebody can see.
        console.warn(
          `TemplateStore: the template ${template.id} in space ${dataset.id} could not be read, so it is skipped`,
        );
        continue;
      }

      // The untrusted route, and the one nobody opted into: a shared space's templates arrive
      // with the space, so merely visiting is enough to render one. Space tier, and a refusal
      // skips the template rather than the space.
      const origin = `space "${dataset.name ?? dataset.id}"`;
      const accepted = acceptTemplate(raw, { origin, grants: SPACE_TIER });
      const own = templateIdentityOf(raw);
      const identity = { name: template.name || own.name, id: own.id || template.id };
      if (!accepted.schema) {
        console.warn(describeAcceptance(accepted, origin, identity).join('\n'));
        continue;
      }
      if (accepted.blocked.length || accepted.refusedElements.length)
        console.warn(describeAcceptance(accepted, origin, identity).join('\n'));
      const schema = accepted.schema;
      const templateId = schema.id || template.name?.toLowerCase().replace(/\s+/g, '-') || template.id;

      schemas.push({ ...schema, id: templateId, _fromSpace: true });
      models.set(templateId, template);
    }

    return { schemas, models, ids: new Set(schemas.map((t) => t.id || '').filter(Boolean)) };
  }

  /** Put a space's templates in the lists and the cache — the second half of a load. */
  function placeSpaceTemplates(dataset: AppDataset, read: SpaceTemplateCacheEntry): void {
    spaceTemplateMap.clear();
    for (const [id, model] of read.models) spaceTemplateMap.set(id, model);
    // Always cache the result (including empty) so subsequent visits skip the fetch
    spaceTemplateCache.set(dataset.id, read);
    // One write, so nothing watching the list sees the space's templates gone for a moment.
    changeAll((prev) => [...prev.filter((t) => !t._fromSpace), ...read.schemas]);
    changeInstalled((prev) => {
      const next = new Set(prev);
      read.schemas.forEach((t) => t.id && next.add(t.id));
      return next;
    });
  }

  /**
   * The newest call to put a space's templates in the lists. A read that was started for one
   * space and answers after another's was asked for is cached but not placed — placed, it would
   * replace the newer space's templates with its own, and a choice for the newer space naming an id
   * both define would be applied from the wrong one. It is the newest call rather than "is the dataset
   * current" because a preload puts a space's templates in place *before* the switch to it.
   */
  const spaceTemplateTurn = latest();

  /** Load templates from a space's dataset, merge into allTemplates, and populate the cache */
  async function loadSpaceTemplates(dataset: AppDataset): Promise<void> {
    const stillNewest = spaceTemplateTurn.begin();
    clearSpaceTemplates();
    try {
      const read = await readSpaceTemplates(dataset);
      if (stillNewest()) placeSpaceTemplates(dataset, read);
      else spaceTemplateCache.set(dataset.id, read);
    } catch (error) {
      console.error('TemplateStore: loadSpaceTemplates error', error);
    }
  }

  /**
   * Read the open space's templates again and swap them in at once — what a change to one of them,
   * saved elsewhere, needs. Unlike `loadSpaceTemplates` it never clears first: an effect following
   * the space's default template would read "not loaded" in between and choose again.
   */
  async function refreshSpaceTemplatesInPlace(dataset: AppDataset): Promise<void> {
    try {
      const read = await readSpaceTemplates(dataset);
      if (datasetStore.currentDataset()?.id !== dataset.id) return;
      placeSpaceTemplates(dataset, read);
    } catch (error) {
      console.error('TemplateStore: refreshing space templates failed', error);
    }
  }

  /**
   * Ensure space templates for a dataset are in allTemplates.
   * Cache hit: restores synchronously from session cache (no fetch).
   * Cache miss: full async load that also populates the cache.
   */
  async function preloadSpaceTemplates(dataset: AppDataset): Promise<void> {
    // A boot starts this for the space the address names; the switch the route asks for moments
    // later joins the load rather than starting a second one.
    const inFlight = spaceTemplateLoads.get(dataset.id);
    if (inFlight) return inFlight;
    const cached = spaceTemplateCache.get(dataset.id);
    if (cached) {
      spaceTemplateTurn.cancel();
      clearSpaceTemplates();
      if (cached.schemas.length > 0) {
        cached.models.forEach((model, id) => spaceTemplateMap.set(id, model));
        changeAll((prev) => [...prev.filter((t) => !t._fromSpace), ...cached.schemas]);
        changeInstalled((prev) => {
          const next = new Set(prev);
          cached.ids.forEach((id) => next.add(id));
          return next;
        });
      }
      return;
    }
    const load = loadSpaceTemplates(dataset).finally(() => spaceTemplateLoads.delete(dataset.id));
    spaceTemplateLoads.set(dataset.id, load);
    await load;
  }

  // Load saved templates when the root dataset becomes available
  effect(() => {
    if (datasetStore.rootDataset()) {
      void untrack(loadSavedTemplates).finally(() => setLoading(false));
    }
  });

  function recordOfTemplate(template: TemplateSchema): NewRecord<Template> | undefined {
    const id = template.id;
    if (!id) return undefined;
    return template._fromSpace
      ? (spaceTemplateMap.get(id) ?? savedTemplateMap.get(id))
      : (savedTemplateMap.get(id) ?? spaceTemplateMap.get(id));
  }

  function isBuiltInTemplateId(templateId: string): boolean {
    return builtInTemplates.some((t) => t.id === templateId);
  }

  /**
   * The id a stored record may have — never a built-in's. Every write of one goes through here.
   *
   * The built-in or a fork, and nothing between; `@shared/templateIdentity` is why.
   */
  function reserveTemplateId(requested: string): string {
    // Built-in sections too, not only built-in templates — see `reservedTemplateIds`.
    return reserveId(requested, reservedTemplateIds(), () => platform.randomId());
  }

  /**
   * Re-id a stored template that was saved over a built-in, once, on the way in.
   *
   * Records written before ids were reserved are still out there, and each one is hiding a built-in.
   * Renamed rather than refused: what is in there is somebody's work — usually a panel arrangement
   * they pressed "Fork as a new template" to keep — and deleting it to restore the built-in would
   * answer one silent loss with another. It becomes the fork it should always have been, and the
   * built-in comes back beside it.
   *
   * Best effort. If the write fails the record is still used under its new id for the rest of the
   * session, so the built-in is un-shadowed either way and the rename is retried next load.
   */
  async function adoptStoredId(record: Template, schema: TemplateSchema, requested: string): Promise<string> {
    const reserved = reserveTemplateId(requested);
    if (reserved === requested) return requested;

    const name = schema.meta?.name ? `${schema.meta.name} (yours)` : reserved;
    schema.id = reserved;
    if (schema.meta) schema.meta.name = name;

    try {
      record.slug = reserved;
      record.name = name;
      record.schema = asFileField(encodeTemplateFile(schema));
      await record.save();
    } catch (error) {
      console.error('TemplateStore: could not re-id a template saved over a built-in', requested, error);
    }
    return reserved;
  }

  /** Check if a custom template is installed (visible in sidebar) */
  function isInstalled(templateId: string): boolean {
    return installedIds().has(templateId);
  }

  /** Get the Template record by slug ID — to address and save, not to read relations off. */
  function getTemplateRecord(templateId: string): NewRecord<Template> | undefined {
    return savedTemplateMap.get(templateId) ?? spaceTemplateMap.get(templateId);
  }

  /** Pre-computed list for Settings UI with status flags — excludes space templates */
  const templateManagementList = () => {
    const defaultId = defaultTemplateId();
    const installed = installedIds();
    return spaceChoosable()
      .filter((t) => !t._fromSpace)
      .map((t) => ({
        id: t.id || '',
        name: t.meta?.name || '',
        icon: t.meta?.icon || '',
        description: t.meta?.description || '',
        isBuiltIn: isBuiltInTemplateId(t.id || ''),
        isInstalled: isBuiltInTemplateId(t.id || '') || installed.has(t.id || ''),
        isDefault: (t.id || '') === defaultId,
        // The app it came with, when it came with one: removed with that app, never on its own.
        fromApp: t.source ? (appNames().get(t.source.bundle) ?? t.source.bundle) : '',
      }));
  };

  /** Installed and built-in apps' names by bundle id, for saying where a template came from. */
  const appNames = memo(
    () =>
      new Map<string, string>([
        ...seedBundlePieces.map((pieces) => [pieces.bundleId, pieces.name] as [string, string]),
        ...readInstalledBundles(datasetStore.agentSettings()?.installedBundles).map(
          (entry) => [entry.id, entry.name] as [string, string],
        ),
      ]),
  );

  const members = {
    spaceTemplates,
    builtInTemplates: builtInTemplatesAccessor,
    myTemplates,
    allTemplates,
    templateManagementList,
    refusedTemplates,
    switcherGroups,
    loading,
    defaultTemplateId,
    preloadSpaceTemplates,
    loadSpaceTemplates,
    clearSpaceTemplates,
    isBuiltInTemplateId,
    isInstalled,
    getTemplateRecord,
  } satisfies Partial<TemplateStore>;

  return {
    members,
    savedTemplateMap,
    refusedRecords,
    refusedTemplates,
    setRefusedTemplates,
    spaceTemplateMap,
    ownSaves,
    writingElsewhere,
    noteOwnWrite,
    hiddenHere,
    createLibraryTemplate,
    spaceTemplateCache,
    builtInTemplates,
    shellTemplates,
    allTemplates,
    setAllTemplates,
    changeAll,
    libraryLoaded,
    bootSnapshot,
    installedIds,
    changeInstalled,
    loading,
    isApp,
    isPage,
    defaultTemplateId,
    loadSavedTemplates,
    loadSpaceTemplates,
    refreshSpaceTemplatesInPlace,
    preloadSpaceTemplates,
    clearSpaceTemplates,
    recordOfTemplate,
    isBuiltInTemplateId,
    isInstalled,
    reserveTemplateId,
  };
}

export type TemplateLibrary = ReturnType<typeof createTemplateLibrary>;
