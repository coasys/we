/**
 * Every write of a template record: saving, deleting, installing from the marketplace or a bundle,
 * publishing and sharing, and hiding one from this agent's lists. Part of `TemplateStore` — see
 * `../TemplateStore.ts`.
 *
 * Last of the parts: a write puts its record back in the library, may put the template it saved on
 * screen, and deleting the app somebody is in returns them to the deployment's.
 */
import { DEFAULT_APP_ID } from '@shared/registries/appTemplates';
import { moduleRegistry } from '@shared/registries/moduleRegistry';
import { createLibraryFlow, type InstallDestination, type LibraryEntity } from '@shared/stores/libraryFlow';
import { explain } from '@shared/userMessage';
import { deepClone } from '@shared/utils';
import {
  asFileField,
  decodeTemplateFile,
  encodeTemplateFile,
  runEntityTransaction,
  Template,
  TemplateVersion,
} from '@we/entities';
import type { NameSources, TemplateSchema } from '@we/schema-shared';
import { ensureNodeIds, withRequirements } from '@we/schema-shared';

import { hostProvides } from '../../hostProvides';
import { SPACE_TIER } from '../../registries/templateSurface';
import {
  acceptTemplate,
  describeAcceptance,
  describeCapabilities,
  describeRefusal,
  missingRequiredModules,
} from '../../templateAcceptance';
import type { HostPrompts } from '../prompts';
import type { RouteStore } from '../RouteStore';
import type {
  PendingInstall,
  SpaceDataset,
  StoredTemplate,
  TemplateStore,
  TemplateVersionEntry,
} from '../TemplateStore';
import type { TemplateApp } from './app';
import type { TemplateContext } from './context';
import { emptyTemplate, savedOrigin, STARTER_ORIGIN, type TemplateLibrary } from './library';
import type { TemplateScreen } from './screen';

/**
 * The `role` mirror to store beside a saved schema. See `Template.role`.
 *
 * `''` rather than `'shell'` for a shell, so a record written here is indistinguishable from one
 * written before the field existed — which is what lets the marketplace's template list ask for
 * `not: 'view'` and get both.
 */
const roleOf = (schema: { meta?: { role?: string } }): string =>
  schema.meta?.role === 'view' || schema.meta?.role === 'part' ? schema.meta.role : '';

/** A record's timestamp as milliseconds: a backend answers a number, a date or its text. */
const millisOf = (stamp: unknown): number => {
  const ms = typeof stamp === 'number' ? stamp : new Date(stamp as string | Date).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

export interface TemplateWritesDeps extends TemplateContext {
  routeStore: Pick<RouteStore, 'navigate' | 'segments'>;
  library: Pick<
    TemplateLibrary,
    | 'savedTemplateMap'
    | 'refusedRecords'
    | 'refusedTemplates'
    | 'setRefusedTemplates'
    | 'spaceTemplateMap'
    | 'ownSaves'
    | 'writingElsewhere'
    | 'noteOwnWrite'
    | 'hiddenHere'
    | 'createLibraryTemplate'
    | 'spaceTemplateCache'
    | 'allTemplates'
    | 'setAllTemplates'
    | 'changeAll'
    | 'changeInstalled'
    | 'loadSavedTemplates'
    | 'loadSpaceTemplates'
    | 'refreshSpaceTemplatesInPlace'
    | 'recordOfTemplate'
    | 'isBuiltInTemplateId'
    | 'isInstalled'
    | 'reserveTemplateId'
  >;
  screen: Pick<TemplateScreen, 'onScreen' | 'commitTemplate'>;
  app: Pick<TemplateApp, 'setAppTemplate' | 'deploymentAppId'>;
  /** Where a marketplace install waits for a person's answer: the host's install prompt. */
  prompts: Pick<HostPrompts, 'cell'>;
  /**
   * What the names a template may use mean here: WE's, the modules', the installed apps' operations and
   * the space's own types. Every save, fork and export fills the template's `meta.requires` lists from
   * its body with these (`withRequirements`), so nobody keeps them by hand.
   */
  names?: () => Partial<NameSources>;
}

export function createTemplateWrites(deps: TemplateWritesDeps) {
  /** The template with every name it uses listed in `meta.requires`, where it writes one. */
  const listed = <T extends TemplateSchema>(template: T): T =>
    deps.names ? withRequirements(template, { names: deps.names() }) : template;
  const { reactivity, toasts, platform, routeStore, library, screen, app } = deps;
  const { untrack } = reactivity;
  const session = deps.sessionStore;
  const datasetStore = deps.datasetStore;
  const {
    savedTemplateMap,
    refusedRecords,
    setRefusedTemplates,
    refusedTemplates,
    spaceTemplateMap,
    ownSaves,
    writingElsewhere,
    noteOwnWrite,
    hiddenHere,
    createLibraryTemplate,
    spaceTemplateCache,
    allTemplates,
    setAllTemplates,
    changeAll,
    changeInstalled,
    loadSavedTemplates,
    loadSpaceTemplates,
    refreshSpaceTemplatesInPlace,
    recordOfTemplate,
    isBuiltInTemplateId,
    isInstalled,
    reserveTemplateId,
  } = library;
  const { onScreen, commitTemplate } = screen;
  const { setAppTemplate, deploymentAppId } = app;

  /** What a long action is doing: the library flow's (below), so every action says it the same way. */
  const setOperationLoading = (key: string | null) => flow.setOperationLoading(key);

  /** Delete a template by ID (does not need to be the current template) */
  async function deleteTemplate(templateId: string): Promise<void> {
    if (!templateId || !savedTemplateMap.has(templateId)) return;

    setOperationLoading(`delete:${templateId}`);
    const template = savedTemplateMap.get(templateId)!;

    // Delete the record first, before updating local state
    try {
      const prefs = datasetStore.agentSettings();
      if (prefs) await prefs.removeHiddenTemplates(template).catch(() => {});
      await template.delete();
    } catch (err) {
      console.error('TemplateStore: deleteTemplate error', err);
      toasts.error('Failed to delete template');
      setOperationLoading(null);
      return;
    }

    // Only update local state once the record is gone
    savedTemplateMap.delete(templateId);
    setAllTemplates(allTemplates().filter((t) => t.id !== templateId));
    changeInstalled((prev) => {
      const next = new Set(prev);
      next.delete(templateId);
      return next;
    });

    // An app of the agent's own is deleted from the same library. If it was the app they are in, they
    // are back in the deployment's: the choice is cleared with the record, so nothing goes on naming an
    // app that no longer exists.
    if (datasetStore.agentSettings()?.appTemplateId === templateId)
      await setAppTemplate(deploymentAppId() || DEFAULT_APP_ID);

    // If we deleted the current template, switch to the default
    if (onScreen().id === templateId) {
      const fallback = allTemplates().find((t) => t.id === 'default') || allTemplates()[0] || emptyTemplate;
      commitTemplate(fallback);
    }
    setOperationLoading(null);
  }

  /**
   * Delete a library template that could not be loaded. By record id, since a refused template was
   * never given a library id; see {@link RefusedTemplate}.
   */
  async function deleteRefusedTemplate(recordId: string): Promise<void> {
    const template = refusedRecords.get(recordId);
    if (!template) return;
    setOperationLoading(`delete:${recordId}`);
    try {
      const prefs = datasetStore.agentSettings();
      if (prefs) await prefs.removeHiddenTemplates(template).catch(() => {});
      await template.delete();
      refusedRecords.delete(recordId);
      setRefusedTemplates(untrack(refusedTemplates).filter((row) => row.id !== recordId));
    } catch (err) {
      console.error('TemplateStore: deleteRefusedTemplate error', err);
      toasts.error('Failed to delete template');
    } finally {
      setOperationLoading(null);
    }
  }

  /** Add a template to the installed set (appears in sidebar) */
  async function installTemplate(templateId: string): Promise<void> {
    if (!savedTemplateMap.has(templateId)) return;
    const template = savedTemplateMap.get(templateId)!;

    setOperationLoading(`install:${templateId}`);
    try {
      const prefs = datasetStore.agentSettings();
      // `.catch(() => {})` swallowed the only write this function makes, so the sidebar gained a
      // template that the next boot would not have — the state moved and the record did not.
      if (prefs) await prefs.removeHiddenTemplates(template);
      hiddenHere.set(template.id, false);

      changeInstalled((prev) => {
        const next = new Set(prev);
        next.add(templateId);
        return next;
      });
    } catch (error) {
      console.error('TemplateStore: installTemplate error', error);
      toasts.error('Could not install this template.');
      throw error;
    } finally {
      setOperationLoading(null);
    }
  }

  /** Remove a template from the installed set (hidden from sidebar, not deleted) */
  async function uninstallTemplate(templateId: string): Promise<void> {
    if (!savedTemplateMap.has(templateId)) return;
    const template = savedTemplateMap.get(templateId)!;

    setOperationLoading(`uninstall:${templateId}`);
    try {
      const prefs = datasetStore.agentSettings();
      if (prefs) await prefs.addHiddenTemplates(template);
      hiddenHere.set(template.id, true);

      changeInstalled((prev) => {
        const next = new Set(prev);
        next.delete(templateId);
        return next;
      });
    } catch (error) {
      console.error('TemplateStore: uninstallTemplate error', error);
      toasts.error('Could not uninstall this template.');
      throw error;
    } finally {
      setOperationLoading(null);
    }
  }

  /** Write an already-inspected marketplace template into the agent's own library. */
  async function writeLibraryTemplates(templates: TemplateSchema[], origin: string): Promise<void> {
    const library = datasetStore.rootDataset()?.handle;
    if (!library) throw new Error('Your library is not available yet');
    for (const template of templates) {
      const id = template.id;
      if (!id) continue;
      const schema = asFileField(encodeTemplateFile(template));
      const existing = savedTemplateMap.get(id);
      if (existing) {
        existing.schema = schema;
        existing.name = template.meta.name;
        existing.version = (existing.version || 1) + 1;
        noteOwnWrite(existing);
        await existing.save();
        continue;
      }
      const record = await createLibraryTemplate(library, {
        name: template.meta.name,
        description: template.meta.description,
        icon: template.meta.icon,
        origin,
        slug: id,
        version: 1,
        schema,
        role: roleOf(template),
      });
      savedTemplateMap.set(id, record);
    }
    changeInstalled((prev) => new Set([...prev, ...templates.map((t) => t.id ?? '').filter(Boolean)]));
    await loadSavedTemplates();
  }

  async function writeSpaceTemplates(templates: TemplateSchema[], origin: string, datasetId?: string): Promise<void> {
    const current = datasetStore.currentDataset();
    const dataset = datasetId ? datasetStore.datasets().find((d) => d.id === datasetId) : current;
    if (!dataset) throw new Error(datasetId ? 'That space is not joined here' : 'There is no space open');
    await writeTemplatesInto(templates, origin, dataset);
  }

  /** {@link writeSpaceTemplates} into a dataset given rather than found: one not on the list yet too. */
  async function writeTemplatesInto(templates: TemplateSchema[], origin: string, dataset: SpaceDataset): Promise<void> {
    const current = datasetStore.currentDataset();
    const onScreen = !!current && dataset.id === current.id;
    // A space not on screen has nothing in the map, so its own records are read to update in place.
    const records = onScreen
      ? spaceTemplateMap
      : new Map((await Template.findAll(dataset.handle)).map((record) => [record.slug, record] as const));
    for (const template of templates) {
      const id = template.id;
      if (!id) continue;
      // The space's copy carries nothing of where it was read from but the bundle it came in.
      const { _fromSpace: _ignored, ...clean } = template;
      const schema = asFileField(encodeTemplateFile(clean));
      const existing = records.get(id);
      if (existing) {
        existing.schema = schema;
        existing.name = template.meta.name;
        existing.version = (existing.version || 1) + 1;
        noteOwnWrite(existing);
        await existing.save();
        continue;
      }
      noteOwnWrite(
        await Template.create(dataset.handle, {
          name: template.meta.name,
          description: template.meta.description,
          icon: template.meta.icon,
          origin,
          slug: id,
          version: 1,
          schema,
          role: roleOf(template),
        }),
      );
    }
    // The next visit to another space reads it afresh rather than from what was cached before.
    spaceTemplateCache.delete(dataset.id);
    if (onScreen) await loadSpaceTemplates(current);
  }

  /**
   * Give a space its own copy of a template the app has — what a starter naming a `template` does —
   * and answer the copy's id. The copy is the space's to change: it keeps nothing that would make it
   * read as the original (`source`, or where it was read from), and its record says a starter wrote
   * it (`origin: 'starter'`), which with its first version is how "nothing built yet" is told.
   */
  async function forkIntoSpace(templateId: string, dataset: SpaceDataset): Promise<string | undefined> {
    const original = library.allTemplates().find((t) => t.id === templateId && !t._fromSpace);
    if (!original) return undefined;
    const { source: _source, _fromSpace: _space, _fromStranger: _stranger, ...rest } = original;
    const copy = listed({
      ...deepClone(rest),
      id: `${templateId}-${platform.randomId().slice(0, 8)}`,
    });
    await writeTemplatesInto([copy], STARTER_ORIGIN, dataset);
    return copy.id;
  }

  /**
   * A listing's template as it is installed: nothing it says about where it came from is kept. Only a
   * bundle install writes `source`, and the record's `origin` is what says this one is a stranger's.
   */
  const asListed = (schema: TemplateSchema): TemplateSchema => {
    const { source: _source, _fromStranger: _claimed, ...listed } = deepClone(schema);
    return listed;
  };

  /** Write a confirmed marketplace template into the agent's own library. */
  async function applyPersonalInstall(request: PendingInstall): Promise<void> {
    const library = datasetStore.rootDataset()?.handle;
    if (!library) throw new Error('Your library is not available yet');
    const templateId = reserveTemplateId(
      request.schema.id || request.name.toLowerCase().replace(/\s+/g, '-') || request.marketplaceId,
    );
    const newVersion = request.version;
    const schemaToInstall: TemplateSchema = {
      ...asListed(request.schema),
      id: templateId,
      templateVersion: newVersion,
    };
    const schemaBlob = encodeTemplateFile(schemaToInstall);

    const existingLocal = savedTemplateMap.get(templateId);
    if (existingLocal) {
      // Already installed — update schema and version in place
      existingLocal.schema = asFileField(schemaBlob);
      existingLocal.version = newVersion;
      noteOwnWrite(existingLocal);
      await existingLocal.save();
      toasts.success(`"${schemaToInstall.meta.name}" updated to v${newVersion}`);
    } else {
      const newTemplate = await createLibraryTemplate(library, {
        name: schemaToInstall.meta.name,
        origin: 'marketplace',
        slug: templateId,
        version: newVersion,
        schema: asFileField(schemaBlob),
        role: roleOf(schemaToInstall),
      });
      savedTemplateMap.set(templateId, newTemplate);
      changeInstalled((prev) => new Set([...prev, templateId]));
      toasts.success(`"${schemaToInstall.meta.name}" installed`);
    }
    await loadSavedTemplates();
  }

  /** Write a confirmed marketplace template into the current space, for every member. */
  async function applySpaceInstall(request: PendingInstall): Promise<void> {
    const spaceDs = datasetStore.currentDataset();
    if (!spaceDs) throw new Error('There is no space open');
    const templateId = reserveTemplateId(
      request.schema.id || request.name.toLowerCase().replace(/\s+/g, '-') || request.marketplaceId,
    );
    const schemaToInstall: TemplateSchema = { ...asListed(request.schema), id: templateId };
    noteOwnWrite(
      await Template.create(spaceDs.handle, {
        name: schemaToInstall.meta.name,
        origin: 'marketplace',
        slug: templateId,
        version: request.version,
        schema: asFileField(encodeTemplateFile(schemaToInstall)),
        role: roleOf(schemaToInstall),
      }),
    );
    await loadSpaceTemplates(spaceDs);
    toasts.success(`"${schemaToInstall.meta.name}" installed to space`);
  }

  /**
   * Judge a marketplace template before the install dialog shows it.
   *
   * ## Why installing asks first
   *
   * `templateSurface.ts` grants capabilities in groups deliberately worded for a person — "Read and
   * write the content of this space", "Change the name, look and defaults of THIS space" — with a
   * comment saying they are what a marketplace listing will show a human at install time.
   * `inspectTemplateSurface` has computed exactly that list since it was written. Nothing showed it:
   * the only production caller took `blocked` and dropped `groups`, and the install button wrote a
   * stranger's template into your library on one unqualified click.
   *
   * So the capability list is now what stands between the click and the write. It is not a
   * permission prompt in the OS sense — the tier is what actually bounds the template, and the
   * answer to this dialog cannot widen it — it is disclosure: this is what the thing you are about
   * to install will be able to do, before it can do any of it.
   */
  function judgeListing(listing: Template, destination: InstallDestination): PendingInstall | { refused: string } {
    const raw = decodeTemplateFile<TemplateSchema>(listing.schema);
    if (!raw) return { refused: 'Could not read template data' };
    // A deliberate install, so a refusal is worth a toast rather than a console line — the user
    // pressed a button and is owed an answer. Space tier: a marketplace template is a stranger's,
    // whatever it says about itself, and the tier is what makes it safe to press the button.
    const accepted = acceptTemplate(raw, {
      origin: 'the marketplace',
      grants: SPACE_TIER,
      hasModule: (id) => moduleRegistry.has(id),
      provides: hostProvides(
        moduleRegistry.all().map((m) => ({ id: m.definition.manifest.id, version: m.definition.manifest.version })),
      ),
    });
    if (!accepted.schema) {
      console.warn(
        describeAcceptance(accepted, 'the marketplace', { name: listing.name || raw.meta?.name, id: listing.id }).join(
          '\n',
        ),
      );
      // A template that declared a module this deployment lacks says so; anything else is broken.
      return {
        refused: missingRequiredModules(raw, (id) => moduleRegistry.has(id)).length
          ? `${describeRefusal(accepted)}. It was not installed.`
          : 'That template is not a valid schema and was not installed',
      };
    }
    return {
      marketplaceId: listing.id,
      destination,
      schema: accepted.schema,
      name: listing.name || accepted.schema.meta.name || 'This template',
      icon: accepted.schema.meta.icon || '',
      version: listing.version || 1,
      capabilities: describeCapabilities(accepted.groups),
      // Named rather than counted: "one reference is not allowed here" says nothing about which
      // part of the template will be inert, and the path is the only thing that does.
      blocked: [
        ...new Set(accepted.blocked.map((reference) => reference.path)),
        // And any element it may not mount — a `script`, an `iframe` — which will render nothing.
        ...accepted.refusedElements.map((tag) => `<${tag}>`),
      ],
    };
  }

  /*
    Publishing, sharing and installing, written once for templates and themes — see `libraryFlow.ts`.
    A template asks before it is installed: the dialog names what it will be able to do.
  */
  const flow = createLibraryFlow<Template, PendingInstall>({
    reactivity,
    toasts,
    images: platform.images,
    now: () => platform.now(),
    entity: Template as unknown as LibraryEntity<Template>,
    noun: 'template',
    marketplace: () => datasetStore.marketplaceDataset()?.handle,
    space: () => datasetStore.currentDataset()?.handle,
    datasetOf: (id) => datasetStore.datasets().find((d) => d.id === id)?.handle,
    me: () => session.ownDids(),
    judge: judgeListing,
    asks: deps.prompts.cell('core:installPrompt'),
    confirmNote: (request) =>
      request.blocked.length ? 'Installed, but parts of this template are not allowed to run here' : undefined,
    apply: (request, destination) =>
      destination === 'space' ? applySpaceInstall(request) : applyPersonalInstall(request),
  });

  /**
   * Copy a marketplace template into your own library — asking first.
   *
   * The name and the signature are unchanged, because what a template writes in its schema should
   * not have to know that a dialog appeared between the click and the write.
   */
  const installFromMarketplace = (listingId: string) => flow.install(listingId, 'personal');

  /** The same, into the space on screen, so every member of that community gets it. */
  const installToSpace = (listingId: string) => flow.install(listingId, 'space');

  /** Set a template as the default (loaded on boot) */
  function setDefaultTemplate(templateId: string): Promise<boolean> {
    return datasetStore.updateAgentSettings({ defaultTemplateId: templateId });
  }

  async function saveTemplate(name: string): Promise<void> {
    const library = datasetStore.rootDataset()?.handle;
    if (!library) {
      console.error('TemplateStore: No root dataset available');
      return;
    }

    const templateId = reserveTemplateId(name.toLowerCase().replace(/\s+/g, '-'));
    const schemaToSave: TemplateSchema = listed({
      ...deepClone(onScreen()),
      id: templateId,
      author: session.me()?.did,
      meta: { ...onScreen().meta, name },
    });

    const schemaBlob = encodeTemplateFile(schemaToSave);

    try {
      const existingTemplate = savedTemplateMap.get(templateId);
      if (existingTemplate) {
        existingTemplate.schema = asFileField(schemaBlob);
        existingTemplate.name = name;
        existingTemplate.version = (existingTemplate.version || 1) + 1;
        noteOwnWrite(existingTemplate);
        await existingTemplate.save();
      } else {
        const newTemplate = await createLibraryTemplate(library, {
          name,
          origin: savedOrigin(schemaToSave),
          slug: templateId,
          version: 1,
          schema: asFileField(schemaBlob),
          role: roleOf(schemaToSave),
        });
        savedTemplateMap.set(templateId, newTemplate);

        // Immediately mark as installed so it shows in sidebar
        changeInstalled((prev) => {
          const next = new Set(prev);
          next.add(templateId);
          return next;
        });
      }

      // Read the library again
      await loadSavedTemplates();
    } catch (error) {
      console.error('TemplateStore: saveTemplate error', error);
    }
  }

  /**
   * Append a view's save to its log, in the dataset the view is in. Only a view has a log.
   *
   * Said and not thrown when it fails: the view is saved by then, and a save that reports failure
   * for a template that was written would be the worse lie. The log then misses that one version.
   */
  async function logVersion(handle: SpaceDataset['handle'], schema: TemplateSchema, version: number): Promise<void> {
    if (schema.meta?.role !== 'view' || !schema.id) return;
    try {
      await TemplateVersion.create(handle, {
        template: schema.id,
        version,
        schema: asFileField(encodeTemplateFile(schema, { savedAt: platform.now(), version })),
      });
    } catch (error) {
      console.error(`TemplateStore: could not log version ${version} of the view ${schema.id}`, error);
    }
  }

  /** See the interface. */
  async function versionsOf(template: TemplateSchema): Promise<TemplateVersionEntry[]> {
    const handle = (template._fromSpace ? datasetStore.currentDataset() : datasetStore.rootDataset())?.handle;
    if (!handle || !template.id) return [];
    const records = await TemplateVersion.findAll(handle, { where: { template: template.id } });
    const entries: TemplateVersionEntry[] = [];
    for (const record of records) {
      const schema = decodeTemplateFile<TemplateSchema>(record.schema);
      if (schema) {
        entries.push({
          id: record.id,
          version: record.version,
          schema,
          author: record.author,
          at: millisOf(record.createdAt),
        });
      }
    }
    return entries.sort((a, b) => b.version - a.version || b.at - a.at);
  }

  /**
   * Save a provided schema as a new (or updated) template, refresh the
   * templates list, and switch to it. Returns true on success.
   * Pass destination='space' to save into the space on screen's dataset instead of we-root.
   */
  async function saveTemplateAs(
    schema: TemplateSchema,
    destination: 'root' | 'space' = 'root',
    options: { activate?: boolean; rename?: boolean } = {},
  ): Promise<boolean> {
    const isSpace = destination === 'space';
    const targetDs = isSpace ? datasetStore.currentDataset() : datasetStore.rootDataset();
    const handle = targetDs?.handle;
    if (!handle) {
      toasts.error(`Cannot save template: no ${isSpace ? 'space' : 'root'} dataset available`);
      return false;
    }

    const requestedId = schema.id || schema.meta.name.toLowerCase().replace(/\s+/g, '-');
    const templateId = reserveTemplateId(requestedId);
    /*
      Renamed exactly when the id had to be minted, and never otherwise.

      This is the fork path — "Fork as a new template" arrives here carrying the id and the name of
      whatever it was forking from — so a minted id means a second thing now exists beside a
      built-in, and two rows called "Workshop" are barely better than the one row that used to lie
      about which it was. An id that was already free is a save in place, where renaming somebody's
      template every time they pressed save would be its own bug.
    */
    const name =
      templateId === requestedId || options.rename === false ? schema.meta.name : `${schema.meta.name} (yours)`;
    setOperationLoading('save');
    /*
      With node ids, as everything committed has them: a template arriving here without them (a
      fresh start is hand-written) would otherwise be given them on screen and not in storage, and
      the two would never compare equal again — so the next change anybody made anywhere read as a
      change to this one.
    */
    const schemaToSave: TemplateSchema = listed({
      ...(ensureNodeIds(deepClone(schema)) as TemplateSchema),
      id: templateId,
      author: session.me()?.did,
      meta: { ...schema.meta, name },
    });

    const schemaBlob = encodeTemplateFile(schemaToSave);

    try {
      const targetMap = isSpace ? spaceTemplateMap : savedTemplateMap;
      const existingTemplate = targetMap.get(templateId);
      if (existingTemplate) {
        existingTemplate.schema = asFileField(schemaBlob);
        existingTemplate.name = schemaToSave.meta.name;
        existingTemplate.version = (existingTemplate.version || 1) + 1;
        noteOwnWrite(existingTemplate);
        await existingTemplate.save();
        await logVersion(handle, schemaToSave, existingTemplate.version);
      } else {
        const data = {
          name: schemaToSave.meta.name,
          origin: isSpace ? 'shared' : savedOrigin(schemaToSave),
          slug: templateId,
          version: 1,
          schema: asFileField(schemaBlob),
          role: roleOf(schemaToSave),
        };
        // In the library, made and marked installed as one write, so it appears in the pickers.
        const newTemplate = isSpace ? await Template.create(handle, data) : await createLibraryTemplate(handle, data);
        if (isSpace) noteOwnWrite(newTemplate);
        targetMap.set(templateId, newTemplate);
        await logVersion(handle, schemaToSave, 1);

        changeInstalled((prev) => {
          const next = new Set(prev);
          next.add(templateId);
          return next;
        });
      }

      if (isSpace) {
        await loadSpaceTemplates(targetDs);
      } else {
        await loadSavedTemplates();
      }

      // Ensure the just-saved template appears in allTemplates even if
      // the backend's file storage hasn't resolved the schema blob yet
      changeAll((prev) => {
        if (prev.some((t) => t.id === templateId)) return prev;
        const savedRecord = savedTemplateMap.get(templateId);
        return [...prev, { ...deepClone(schemaToSave), templateVersion: savedRecord?.version ?? 1 }];
      });
      changeInstalled((prev) => {
        if (prev.has(templateId)) return prev;
        const next = new Set(prev);
        next.add(templateId);
        return next;
      });

      if (options.activate === false) {
        setOperationLoading(null);
        return true;
      }
      commitTemplate(schemaToSave);
      const p = datasetStore.currentDataset();
      if (p) {
        const spaceId = p.sharedId ?? p.id;
        const segs = routeStore.segments();
        const view = segs[0] === 'space' && segs[2] ? segs[2] : 'globe';
        routeStore.navigate('/space/' + spaceId + '/' + view);
      } else {
        routeStore.navigate('/');
      }
      void datasetStore.updateAgentSettings({ currentTemplateId: templateId });
      setOperationLoading(null);
      return true;
    } catch (error) {
      toasts.error(explain(error, 'Could not save that template'));
      setOperationLoading(null);
      return false;
    }
  }

  /** Persist the template on screen to its record (for saved templates only) */
  async function persistCurrentTemplate(): Promise<void> {
    return persistTemplate(onScreen());
  }

  /**
   * Save a template's working copy to its own record — the agent's library or the space it lives in.
   *
   * Takes the template rather than reading `currentTemplate`, because the template being edited is not
   * always the one on screen: a section is edited inside the shell that draws it, and the app around
   * both. Which record it is follows where the copy came from, `_fromSpace`, since an agent's template
   * and a space's may share an id.
   */
  async function persistTemplate(template: TemplateSchema): Promise<void> {
    const templateId = template.id;
    const fromSpace = !!template._fromSpace;
    const recordOf = (id: string) =>
      fromSpace
        ? (spaceTemplateMap.get(id) ?? savedTemplateMap.get(id))
        : (savedTemplateMap.get(id) ?? spaceTemplateMap.get(id));
    if (!templateId || !recordOf(templateId)) return;

    const library = datasetStore.rootDataset()?.handle;
    if (!library) return;

    const cloned = deepClone(template);
    delete cloned._fromSpace;
    const schemaToSave: TemplateSchema = listed({ ...cloned, author: session.me()?.did });
    // Timestamped, so re-persisting a schema already saved (after an undo, say) is a new file
    // rather than one the content-addressed store refuses as a duplicate.
    const schemaBlob = encodeTemplateFile(schemaToSave, { savedAt: platform.now() });

    try {
      const existing = recordOf(templateId);
      if (!existing) return;
      existing.schema = asFileField(schemaBlob);
      existing.version = (existing.version || 1) + 1;
      /*
        Noted before the write, so the watch can tell this agent's own save coming back from somebody
        else's. And one transaction: the version and the content land together, so nobody watching
        sees the new version arrive with the old template behind it.
      */
      ownSaves.set(existing.id, String(existing.version));
      const dataset = (fromSpace ? datasetStore.currentDataset() : datasetStore.rootDataset())?.handle ?? library;
      await runEntityTransaction(dataset, (tx) => existing.save(tx.batchId));
      await logVersion(dataset, schemaToSave, existing.version);
    } catch (error) {
      // Content-addressed store returns "Key already exists" when the blob
      // is already stored — this is expected and the data is persisted.
      const msg = String(error);
      if (!msg.includes('Key already exists')) {
        console.error('[TemplateStore] persistCurrentTemplate failed', error);
        return; // Only bail on real errors
      }
    }

    // Update the in-memory templates signal so switching away and back preserves changes.
    // Use schemaToSave (captured before any await) — currentTemplate may have changed
    // if the user navigated to a different template while the save was in flight.
    // Preserve templateVersion from the existing entry — it's sourced from the model record
    // and may not be present on currentTemplate if the fallback path was taken.
    changeAll((prev) =>
      prev.map((t) => {
        if (t.id !== templateId || !!t._fromSpace !== fromSpace) return t;
        const tv = t.templateVersion ?? recordOf(templateId)?.version ?? 1;
        // The origin is kept: dropping it is what let a space's copy and an agent's template with the
        // same id be confused on the next load.
        return { ...schemaToSave, ...(fromSpace ? { _fromSpace: true } : {}), templateVersion: tv };
      }),
    );
    // And the space's cached copy, or coming back to the space later restores what this replaced.
    const openSpace = fromSpace ? datasetStore.currentDataset() : null;
    const cached = openSpace && spaceTemplateCache.get(openSpace.id);
    if (cached) cached.schemas = allTemplates().filter((t) => t._fromSpace);
  }

  /** See the interface. The same record and dataset `persistTemplate` writes. */
  function storedAt(template: TemplateSchema): StoredTemplate | undefined {
    // The records are kept in a plain map, filled just before this list is set, so a reader asking
    // again when the record changes (a new version of it) has the list to follow.
    allTemplates();
    const record = recordOfTemplate(template);
    const dataset = (template._fromSpace ? datasetStore.currentDataset() : datasetStore.rootDataset())?.handle;
    return record && dataset
      ? { dataset, recordId: record.id, version: record.version || 1, origin: record.origin ?? '' }
      : undefined;
  }

  /** See the interface. */
  async function writtenElsewhere<T>(
    template: TemplateSchema,
    run: () => Promise<T>,
  ): Promise<{ result: T; stored: TemplateSchema | undefined }> {
    const record = recordOfTemplate(template);
    const fromSpace = !!template._fromSpace;
    if (record) writingElsewhere.add(record.id);
    try {
      const result = await run();
      // Read back now rather than when the watch next fires, so the caller shows the write at once.
      const dataset = fromSpace ? datasetStore.currentDataset() : null;
      if (dataset) await refreshSpaceTemplatesInPlace(dataset);
      else await loadSavedTemplates();
      const stored = allTemplates().find((t) => t.id === template.id && !!t._fromSpace === fromSpace);
      return { result, stored };
    } finally {
      if (record) writingElsewhere.delete(record.id);
    }
  }

  /** Copy the current template into a joined space. */
  function publishToSpace(datasetId: string, spaceName: string): Promise<boolean> {
    const schema = onScreen();
    const templateId = reserveTemplateId(schema.id || schema.meta.name.toLowerCase().replace(/\s+/g, '-'));
    return flow.share({
      datasetId,
      spaceName,
      name: schema.meta.name,
      slug: templateId,
      content: {
        schema: asFileField(encodeTemplateFile(listed({ ...deepClone(schema), id: templateId }))),
        role: roleOf(schema),
      },
    });
  }

  /** Publish the current template to the marketplace, updating this agent's own listing under its slug. */
  function publishToMarketplace(options: {
    name: string;
    description: string;
    icon?: string;
    themeId?: string;
    slug?: string;
    screenshots: File[];
  }): Promise<boolean> {
    const schema = onScreen();
    const localId = schema.id || schema.meta.name.toLowerCase().replace(/\s+/g, '-');
    return flow.publish({
      name: options.name,
      description: options.description,
      icon: options.icon ?? schema.meta?.icon ?? '',
      slug: (options.slug || localId).trim().toLowerCase().replace(/\s+/g, '-'),
      content: {
        schema: asFileField(
          encodeTemplateFile(listed({ ...deepClone(schema), id: localId, author: session.me()?.did })),
        ),
        ...(options.themeId !== undefined ? { themeId: options.themeId } : {}),
      },
      screenshots: options.screenshots,
    });
  }

  /** Toggle a custom template's installed state */
  async function toggleInstalled(templateId: string): Promise<void> {
    if (isBuiltInTemplateId(templateId)) return;
    if (isInstalled(templateId)) {
      await uninstallTemplate(templateId);
    } else {
      await installTemplate(templateId);
    }
  }

  const members = {
    deleteTemplate,
    writeLibraryTemplates,
    writeSpaceTemplates,
    forkIntoSpace,
    deleteRefusedTemplate,
    installTemplate,
    uninstallTemplate,
    installFromMarketplace,
    pendingInstall: flow.pendingInstall,
    confirmInstall: flow.confirmInstall,
    cancelInstall: flow.cancelInstall,
    deleteMarketplaceTemplate: flow.removeListing,
    installToSpace,
    toggleInstalled,
    setDefaultTemplate,
    saveTemplate,
    saveTemplateAs,
    publishToSpace,
    publishToMarketplace,
    persistCurrentTemplate,
    persistTemplate,
    versionsOf,
    storedAt,
    writtenElsewhere,
    operationLoading: flow.operationLoading,
  } satisfies Partial<TemplateStore>;

  return { members };
}
