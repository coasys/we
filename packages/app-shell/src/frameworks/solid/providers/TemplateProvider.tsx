import { agentDataKernel, documentAccess } from '@shared/agentData';
import { buildStrangerBag } from '@shared/bundles/appTier';
import { createCanStanding } from '@shared/canStanding';
import { createComposerWrites } from '@shared/composerWrites';
import { datasetAddressedBy } from '@shared/datasetIdentity';
import { linkNewMentions, type MentionWriter, prepareMentionUpdate } from '@shared/lineMentions';
import { withPredictedReads } from '@shared/predictedBindings';
import { findEntityRows, moduleQueryAsOrm, subscribeEntityRows } from '@shared/recordsRead';
import { BUILT_IN_EXTRA_GROUPS, builtInTemplateGrants, builtInViewGrants } from '@shared/registries/builtInGrants';
import { moduleCardGrants } from '@shared/registries/grants';
import { HOST_PART_SLOTS } from '@shared/registries/hostParts';
import { provideModuleHostServices } from '@shared/registries/moduleHostServices';
import { resolveParts, resolvePartsInRoutes } from '@shared/registries/moduleParts';
import { moduleRegistry, moduleStores } from '@shared/registries/moduleRegistry';
import { asksBeforeDestructive } from '@shared/registries/operationGroups';
import { RECORD_SLOT, recordSlot } from '@shared/registries/recordSlot';
import { onSlotRegistryChanged, slotRegistry } from '@shared/registries/slotRegistry';
import {
  provideAppBag,
  provideBuiltInBag,
  provideChromeBag,
  provideHostStores,
  provideModuleCardBags,
  provideSignInBag,
  provideTemplateBag,
  provideTemplatePages,
} from '@shared/registries/templateBag';
import {
  buildTemplateBag,
  type CapabilityGroup,
  CHROME_TIER,
  DATASET_NAMES,
  dropPreviews,
  type OperationHost,
  PRE_SIGN_IN_TIER,
  SPACE_TIER,
} from '@shared/registries/templateSurface';
import { ENABLED_VIEWS, notHereNode, noViewsNode } from '@shared/registries/viewGate';
import { viewRegistry } from '@shared/registries/viewRegistry';
import { withRunStateReads } from '@shared/runStates';
import { installRenderSettleOnExit, installSafeModeShortcut } from '@shared/safeMode';
import { hostSourceBag, withSite } from '@shared/sources';
import { viewerLanguages } from '@shared/sources/t';
import { spaceRootIn } from '@shared/spaceSync';
import { landsOnRoot } from '@shared/templateLanding';
import { withInterpretationDefaults } from '@we/entities';
import { completeResponse, respondsThrough, threadSubject } from '@we/entities';
import type { CallSite, FunctionHost } from '@we/module-shared';

import { listenForRailToggleKey } from '../railToggleKey';
import { installWindowCover } from '../windowCover';

/** The part of a registered entity class a record write by name uses. */
interface RecordModel {
  create(dataset: unknown, fields: Record<string, unknown>, options?: Record<string, unknown>): Promise<RecordInstance>;
  update(dataset: unknown, id: string, fields: Record<string, unknown>): Promise<RecordInstance>;
  delete(dataset: unknown, id: string): Promise<void>;
  findAll(dataset: unknown, query?: unknown): Promise<RecordInstance[]>;
}

/**
 * An entity's class in the dataset written to: WE's own, or one of that space's own models, which
 * are registered for their space alone. The registry answers untyped, but every class implements these.
 */
const recordModel = (entity: string, dataset: unknown) => getEntity(entity, dataset) as unknown as RecordModel;

import { templateRootDepth } from '@shared/stores/RouteStore';
import type { Stores } from '@shared/stores/storeBag';
import { chromeComponentRegistry, componentRegistry as registry } from '@solid/registries/componentRegistry';
import { Route, Router } from '@solidjs/router';
import { manifestEntries, type RecordInstance } from '@we/backend-shared';
import { BlockDisplayOverrides, BlockHostProvider, colorFor } from '@we/block-solid';
import { RecordFormHostContext, toastService } from '@we/components/solid';
import type { DatasetProxy } from '@we/entities';
import { getEntity, isAppendOnlyEntity, Space } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { holdTopLayer, installTopLayerGuard } from '@we/primitives/top-layer';
import type { ResolvedView, SchemaNode, TemplateSchema } from '@we/schema-shared';
import {
  EDIT_SURFACE_ATTR,
  expandViewRoutes,
  expandViewSlots,
  hasViewsMarker,
  installGestureTracking,
  recordRouteBody,
  recordViewCandidates,
  refusedChoice,
  slotParam,
  SPACE_ROUTE_PATH,
  TEMPLATE_SCHEMA_VERSION,
  type ViewDraws,
} from '@we/schema-shared';
import type { OwnerRef, VisualEditorContextValue } from '@we/schema-solid';
import { RenderSchema, VisualEditorProvider } from '@we/schema-solid';
import { RECORD_ROUTE_PATH, recordPage } from '@we/template-views';
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, untrack } from 'solid-js';

import { createCollabSession } from '../collab/collabSession';
import { EdgeLanes } from '../components/EdgeLanes';
import { moduleBlockDisplays } from '../components/moduleBlockDisplays';
import { PanelHost } from '../components/PanelHost';
import { drawRecordForm } from '../components/RecordFormHost';
import { registerRecordGhost } from '../drag/recordGhost';
import { PersistentAppFrames } from '../layouts/PersistentAppFrames';
import { TemplateLayout } from '../layouts/TemplateLayout';
import { useStore } from '../stores/useStore';
import { buildRoutes } from '../utils/buildRoutes';
import { usePlatform } from './PlatformProvider';

export default function TemplateProvider() {
  // Stores
  const sessionStore = useStore('sessionStore');
  const accountStore = useStore('accountStore');
  const runtimeStore = useStore('runtimeStore');
  const modelAdminStore = useStore('modelAdminStore');
  const datasetStore = useStore('datasetStore');
  const profileStore = useStore('profileStore');
  const editorStore = useStore('editorStore');
  /** The editing session behind that stub — whether visual editing is on. */
  const editorSession = useStore('editorSession');
  const appStore = useStore('appStore');
  const spaceStore = useStore('spaceStore');
  const policyStore = useStore('policyStore');
  const historyStore = useStore('historyStore');
  const shapeStore = useStore('shapeStore');
  const recordStore = useStore('recordStore');
  const themeStore = useStore('themeStore');
  // How this composition runs declared operations, and the predictions every read draws.
  const operations = useStore('operations');
  const templateStore = useStore('templateStore');
  /** What the editor edits — the app is an edit surface only while it is the target. */
  const editTarget = useStore('editTarget');
  const routeStore = useStore('routeStore');
  // The leave guards the templates hold, which the main router asks before it moves.
  const leaveGuards = useStore('leaveGuards');
  const platform = usePlatform();
  const shellStore = useStore('shellStore');
  const layoutStore = useStore('layoutStore');
  const chatStore = useStore('chatStore');
  const assistantStore = useStore('assistantStore');
  const presenceStore = useStore('presenceStore');
  const interpretationStore = useStore('interpretationStore');
  const clockStore = useStore('clockStore');
  const bundleStore = useStore('bundleStore');
  const workflowStore = useStore('workflowStore');
  const identityStore = useStore('identityStore');
  const activityStore = useStore('activityStore');
  const messagesStore = useStore('messagesStore');
  const deviceStore = useStore('deviceStore');
  const peopleStore = useStore('peopleStore');
  const guardianStore = useStore('guardianStore');
  const hostStore = useStore('hostStore');

  // Set CSS custom properties on :root so position:fixed elements (e.g. CesiumGlobe canvas)
  // can consume the shell's own furniture without hard-coding it.
  //
  // The rail width goes out for the same reason the sidebar's does, and for one more: the editor is
  // in a package that cannot import the shell's templates, so the editing bar has no other way to
  // know how much of its edge the rail is holding. Its fallback is `0px`, which is the right answer
  // for an editor embedded somewhere with no WE rail at all.
  //
  // Both follow the app's frame, which the app template declares (`meta.frame`): a frame with no rail
  // publishes no rail width, so nothing keeps clear of a rail that is not there.
  // The bands the app's chrome holds, as it declares them — what panels dock against.
  // At phone width an app may hold different bands — its sidebar a bar across the top — so the frame
  // follows the window across the `sm` breakpoint as well as the app template. And while a cover
  // asks for the whole window — a phone's thread — it holds none at all, so the surface the cover
  // stands in reaches every edge and the cover has it (see `windowCover.ts`).
  createEffect(() =>
    layoutStore.declareAppFrame(
      templateStore.appTemplate().meta?.frame,
      layoutStore.narrowWindow(),
      layoutStore.chromeCovered(),
      layoutStore.railOpen(),
    ),
  );
  // And how its edges frame the panels pushing the content aside there (`meta.edges`).
  createEffect(() => layoutStore.declareAppEdges(templateStore.appTemplate().meta?.edges));

  createEffect(() => {
    const frame = layoutStore.appFrame();
    document.documentElement.style.setProperty('--we-sidebar-width', `${frame.left}px`);
    document.documentElement.style.setProperty('--we-chrome-rail-width', `${frame.right}px`);
  });

  /*
    The console, as a store, so a schema author can print from an `$invoke` while working something
    out. This is the one place `console.log` is the *feature* rather than a leftover — hence the
    disable, rather than an exemption in the lint config that would cover the whole file.
  */
  const consoleStore = {
    // eslint-disable-next-line no-console
    log: (...args: unknown[]) => console.log(...args),
    warn: (...args: unknown[]) => console.warn(...args),
    error: (...args: unknown[]) => console.error(...args),
    info: (...args: unknown[]) => console.info(...args),
  };

  // Record mutations — one instance of an entity, written through the entity's registered class
  // with the dataset injected. Pass `{ dataset: 'store.path' }` in options to target a
  // different one (e.g. 'datasetStore.rootDataset' for we-root entities like AgentSettings).
  const recordActions = {
    create: async (entity: string, data: Record<string, unknown> = {}, options?: Record<string, unknown>) => {
      const [Entity, p] = resolve(entity, options);
      const rest = Object.fromEntries(Object.entries(options ?? {}).filter(([k]) => k !== 'dataset'));
      const fields = await withCollectionDefaults(entity, data, p);
      const created = await Entity.create(p, fields, Object.keys(rest).length ? rest : undefined);
      threadResponse(p, created, rest);
      return created;
    },
    update: (entity: string, id: string, data: Record<string, unknown>, options?: { dataset?: string }) => {
      const [Entity, p] = resolve(entity, options);
      return Entity.update(p, id, data);
    },
    delete: (entity: string, id: string, options?: { dataset?: string }) => {
      const [Entity, p] = resolve(entity, options);
      return Entity.delete(p, id);
    },
  };

  /*
    Declared operations from a template: the dataset named the way `record.create` takes one (the
    space on screen when none is), run as whoever is signed in, and the bag's judgement of an
    entity chosen at call time. Run as the host runs every operation (`operations.invoke`): drawn before
    it lands, queued by its `serial` key, and a failure said once, so a press that did nothing never
    does so silently; the error still reaches the template's onError.
  */
  const operationHost: OperationHost = {
    run: async (name, params, options) => {
      // A preview with nowhere to run, or nobody signed in, previews nothing: nobody pressed anything.
      // A space named by its dataset id answers only for a space this agent holds; anything else is
      // refused rather than run in the space on screen, which is not the one asked for.
      const named = options?.space ? datasetStore.datasets().find((d) => d.id === options.space) : undefined;
      if (options?.space && !named) throw new Error('That space is not one you are in.');
      const dataset = named?.handle ?? resolveDataset(options?.dataset) ?? datasetStore.currentDataset()?.handle;
      if (!dataset && options?.preview) return undefined;
      if (!dataset) throw new Error('Open a space to do this.');
      return operations.invoke(name, params, {
        dataset,
        notify: (message) => toastService.error(message),
        ...(options?.admitChosen ? { admitChosen: options.admitChosen } : {}),
        // The bag's own layer, and what the template asked of it — see `operationNamespaces`.
        ...(options?.previews ? { previews: options.previews } : {}),
        ...(options?.preview ? { preview: options.preview } : {}),
        ...(options?.replacesPreview ? { replacesPreview: options.replacesPreview } : {}),
        // What undoes the run, remembered under the key the template named for its owner.
        ...(options?.history
          ? {
              recordUndo: historyStore.recorder(
                options.history,
                { dataset, ...(options.admitChosen ? { admitChosen: options.admitChosen } : {}) },
                name,
              ),
            }
          : {}),
      });
    },
    // One per bag: what a surface previews is drawn on that surface alone.
    previewLayer: () => operations.previewLayer(),
  };

  /**
   * The dataset a module's write means: the one it named, or the space on screen.
   *
   * Named by **URI**, not by store path: a module is not a template and has no store bag, and the
   * URI is the string it already holds — presence anchors an activity with it, which is how
   * transcribe knows the call's space at all. Matched against the dataset list rather than a
   * registry, so this answers only for datasets this agent actually holds.
   *
   * `null` for a name that does not resolve, and the callers refuse rather than falling back. See
   * `DatasetTarget` for why those two must not be the same outcome.
   */
  function moduleTarget(uri?: string): DatasetProxy | null {
    if (!uri) return datasetStore.currentDataset()?.handle ?? null;
    const found = datasetStore.datasets().find((d) => d.sharedUri === uri || d.id === uri);
    if (!found) {
      console.warn(`module host: no dataset for "${uri}" — refusing rather than writing elsewhere`);
      return null;
    }
    return found.handle;
  }

  /**
   * The space collection of a dataset — where its top-level records live: its Space record's, as the
   * spaces list holds it for every space, since a call can outlive the view of its space. Read once
   * where the list has no row for it yet.
   */
  async function spaceRootOf(dataset: DatasetProxy): Promise<string> {
    return spaceRootIn(dataset, datasetStore.datasets(), spaceStore.mySpaces());
  }

  /**
   * A new feed starts with its space's interpretation defaults — written onto it, not inherited.
   *
   * Every collection that conversations happen in holds its own answer to "is this interpreted as it
   * grows, and for what", copied from the space when it is made; see `collectionInterpretation` in `@we/entities`
   * for why a copy. Done here because this is where both of the ways a new one arrives meet: a
   * template's `record.create` (a channel) and a module's write (a call). Anything the caller
   * already said wins, and a dataset with no space gets nothing, which leaves the collection unset.
   *
   * Feeds only. A document is one author's artifact and is not interpreted as it grows; stamping
   * every post would be two links on each for an answer nobody asks.
   */
  async function withCollectionDefaults(
    entity: string,
    fields: Record<string, unknown>,
    dataset?: DatasetProxy,
  ): Promise<Record<string, unknown>> {
    if (entity !== 'CollectionBlock' || fields.mode !== 'feed' || 'autoExtract' in fields || !dataset) return fields;
    const space =
      dataset === datasetStore.currentDataset()?.handle
        ? spaceStore.currentSpace()
        : await Space.findOne(dataset).catch(() => null);
    return withInterpretationDefaults(entity, fields, space);
  }

  /**
   * A record written as a response is linked into its thread — see `completeResponse` in `@we/entities`. Not awaited:
   * the response exists, and the press that wrote it should not wait on the thread link.
   */
  function threadResponse(dataset: DatasetProxy, created: { id?: string } | undefined, options: unknown): void {
    const subject = respondsThrough(options);
    if (subject && created?.id) void completeResponse(dataset, created.id, subject);
  }

  /** `record.create`, against a resolved handle rather than a store path. */
  async function createInDataset(
    entity: string,
    fields: Record<string, unknown>,
    dataset: DatasetProxy,
    rest: Record<string, unknown>,
  ) {
    const stamped = await withCollectionDefaults(entity, fields, dataset);
    const created = await recordModel(entity, dataset).create(
      dataset,
      stamped,
      Object.keys(rest).length ? rest : undefined,
    );
    threadResponse(dataset, created, rest);
    return created;
  }

  /** The same, for `record.update` — `recordActions` resolves a store *path*, and a module has a handle. */
  function updateInDataset(entity: string, id: string, fields: Record<string, unknown>, dataset: DatasetProxy) {
    return recordModel(entity, dataset).update(dataset, id, fields);
  }

  // The same capability schemas get as `record.create`, lent to module stores that must write
  // without a click to hang a schema action on — a transcript appears because somebody spoke.
  onCleanup(
    provideModuleHostServices({
      // Only the host can turn a URI a module named into a handle. See `targeted` in
      // `moduleHostServices.ts` for why a name it cannot resolve refuses instead of falling back.
      datasetByUri: (uri) => datasetStore.datasets().find((d) => d.sharedUri === uri || d.id === uri)?.handle,
      // `options` is forwarded rather than swallowed so a module can parent its write — a transcript
      // block belongs inside the call that contains it, and creating it unparented then linking it
      // afterwards leaves a window where a crash orphans the block into the space.
      /*
        `options.dataset` names where, and an unresolvable name refuses.

        Passing no dataset used to mean `resolve()` fell through to `datasetStore.currentDataset()`
        — the space *on screen* — which is right for a write caused by the person looking at it and
        wrong for every module whose work outlives the view. #161 made a call survive navigation, and
        transcribe kept writing utterances into whichever space had been opened since. See
        `DatasetTarget`.
      */
      createEntity: async (entity, fields, options) => {
        const dataset = moduleTarget(options?.dataset);
        if (!dataset) return null;
        const { dataset: _dataset, topLevel, ...rest } = (options ?? {}) as Record<string, unknown>;
        if (topLevel && !rest.parent) {
          const root = await spaceRootOf(dataset);
          if (root) rest.parent = { id: root, relation: 'children', entity: 'CollectionBlock' };
        }
        const created = (await createInDataset(entity, fields, dataset, rest)) as { id?: string } | undefined;
        // A line written with marks mentions whoever they name — see `lineMentions`.
        if (created?.id) {
          await linkNewMentions(
            getEntity(entity, dataset) as unknown as MentionWriter,
            dataset,
            entity,
            created.id,
            fields,
          ).catch((error: unknown) => console.warn('module host: could not link the mentions in a new line', error));
        }
        return created?.id ?? null;
      },

      threadSubject: async (id, options) => {
        const dataset = moduleTarget(options?.dataset);
        return dataset ? threadSubject(dataset, id) : null;
      },

      // A post, from a module: always the space on screen. See `RecordsKernel.documents`.
      documents: documentAccess(
        () => datasetStore.currentDataset(),
        () => sessionStore.me()?.did,
      ),

      /*
        This agent's own records, in their personal space — the write half of
        `entities: { scope: 'agent' }`.

        Every write names the personal space's handle, never a store path, so an agent-scoped module
        cannot reach a space by accident. See `agentDataKernel`.
      */
      agentData: agentDataKernel(datasetStore, {
        create: (handle, entity, fields, options) =>
          createInDataset(entity, fields, handle, options) as Promise<{ id?: string } | undefined>,
        find: async (handle, entity, query) =>
          (await recordModel(entity, handle).findAll(handle, query)) as unknown as Record<string, unknown>[],
        update: (handle, entity, id, fields) => updateInDataset(entity, id, fields, handle),
        remove: (handle, entity, id) => recordModel(entity, handle).delete(handle, id),
        run: (handle, name, args) => operations.invoke(name, args, { dataset: handle }),
        invoker: () => sessionStore.me()?.did,
      }),

      // Add-one on a to-many relation. An instance bound to an existing base expression is enough —
      // `addRelationValue` writes a single link and never reads the current set, which is what makes
      // several agents appending to the same list safe without coordination.
      linkEntity: async (entity, id, relation, value, options) => {
        const p = moduleTarget(options?.dataset);
        if (!p) return;
        const Model = getEntity(entity, p);
        const instance = new (Model as unknown as new (dataset: unknown, base: string) => Record<string, unknown>)(
          p,
          id,
        );
        const add = instance[`add${relation.charAt(0).toUpperCase()}${relation.slice(1)}`];
        if (typeof add !== 'function') {
          console.warn(`linkEntity: ${entity} has no to-many relation "${relation}"`);
          return;
        }
        await (add as (v: string) => Promise<void>).call(instance, value);
      },
      // The counterpart, through the registered class's own removal — see `RecordsKernel.unlink`.
      unlinkEntity: async (entity, id, relation, value, options) => {
        const p = moduleTarget(options?.dataset);
        if (!p) return;
        const Model = getEntity(entity, p) as unknown as {
          removeRelation: (dataset: unknown, id: string, relation: string, targetId: string) => Promise<void>;
        };
        await Model.removeRelation(p, id, relation, value);
      },

      // The scalar counterpart of `linkEntity`, resolved the same way `createEntity` is: a module
      // names a dataset by URI, and an unresolvable name refuses rather than writing to whatever is
      // on screen. See `ModuleStoreDeps.updateEntity` for why a module needs this when a schema's
      // `record.update` already exists.
      updateEntity: async (entity, id, fields, options) => {
        const p = moduleTarget(options?.dataset);
        if (!p) return;
        // A line's words changing carries its marks over and moves its mentions — see `lineMentions`.
        const mentions = await prepareMentionUpdate(
          getEntity(entity, p) as unknown as MentionWriter,
          p,
          entity,
          id,
          fields,
        );
        await updateInDataset(entity, id, mentions.fields, p);
        await mentions
          .after()
          .catch((error: unknown) => console.warn('module host: could not move the mentions in an edited line', error));
      },

      /*
        A declared operation from a module store: the dataset named by URI as every write here is, an
        unresolvable name refusing rather than running elsewhere, run as whoever is signed in.
      */
      runOperation: async (name, args, target) => {
        const dataset = moduleTarget(target?.dataset);
        if (!dataset) throw new Error(`${name}: no dataset to run it in`);
        return operations.invoke(name, args, { dataset });
      },

      removeEntity: async (entity, id, options) => {
        const p = moduleTarget(options?.dataset);
        if (!p) return;
        await recordModel(entity, p).delete(p, id);
      },

      /*
        The read half of the records kernel — what a module that observes records had no way to do.

        Bounded by the same query a `$query` takes, and resolved against the same entity class the
        renderer uses, so a module can read nothing a template rendering the same space could not.
        `subscribe` is the one trigger a module has: the entity's live query, whose subscription
        resolves with the first page and fires again on change. The dispose is handed back so a store
        can register it through `deps.onDispose`.
      */
      findEntities: async (entity, query, options) => {
        const p = moduleTarget(options?.dataset);
        if (!p) return [];
        return findEntityRows(entity, p, moduleQueryAsOrm(query));
      },
      subscribeEntities: (entity, query, cb, options) => {
        const p = moduleTarget(options?.dataset);
        if (!p) return () => {};
        return subscribeEntityRows(entity, p, moduleQueryAsOrm(query), cb);
      },
    }),
  );

  /*
    The `me` a template reads: who is signed in, as this device. The person and their other devices
    are the host's; a template asks "is this me" through `identity.ownDids`.
  */
  const templateMe = createMemo(() => {
    const me = sessionStore.me();
    if (!me || (me.person === undefined && me.dids === undefined)) return me;
    const { person: _person, dids: _dids, ...device } = me;
    return device;
  });

  const stores: Stores = {
    sessionStore,
    accountStore,
    runtimeStore,
    modelAdminStore,
    datasetStore,
    profileStore,
    editorStore,
    appStore,
    spaceStore,
    policyStore,
    shapeStore,
    recordStore,
    historyStore,
    themeStore,
    templateStore,
    routeStore,
    shellStore,
    layoutStore,
    chatStore,
    // Its open, close and toggle are the `shell` contract's: without it here no template or chrome bag has
    // them, and a template's button that opens the assistant reads it as closed and does nothing.
    assistantStore,
    presenceStore,
    interpretationStore,
    clockStore,
    bundleStore,
    workflowStore,
    identityStore,
    activityStore,
    messagesStore,
    deviceStore,
    peopleStore,
    guardianStore,
    hostStore,
    // Always present, even with no modules registered: a read of `modules.x` resolves through the
    // single-segment path, which indexes the store object without a guard and would throw on a
    // missing `modules` key rather than returning undefined.
    modules: moduleStores,
    consoleStore,
    record: recordActions,
    /*
      Declared operations, run as the signed-in agent. The bag hands each `ops.<ns>.<name>` this one
      runner with its own name, classified by what it writes — see `operationNamespaces` in
      `templateSurface.ts`.
    */
    ops: operationHost,
    /*
      Copy a string, and say so. A host action rather than a store's, because what is copied is
      whatever the schema is showing — a prompt, a log, an id — and no store owns that. The toast is
      the only sign a copy happened, so it names what was copied when the caller says.
    */
    clipboard: {
      copy: async (text: unknown, what?: unknown) => {
        const named = typeof what === 'string' && what ? what : 'Text';
        if (await platform.copyText(typeof text === 'string' ? text : JSON.stringify(text ?? ''))) {
          toastService.success(`${named} copied`);
        } else {
          toastService.error(`Could not copy the ${named.toLowerCase()}`);
        }
      },
    },
    // Host wiring, not backend adaptation — any backend would wire these the same way, so they stay
    // here rather than pretending to be AD4M-specific.
    $onError: (msg: string) => toastService.error(msg),
    // The space on screen has its own models, read from its Shape records after the first frame. A
    // query for one waits until they have been, rather than reporting it missing.
    $modelsPending: (dataset: unknown) =>
      !!dataset && dataset === datasetStore.currentDataset()?.handle && !shapeStore.shapesLoaded(),
    // The router binding behind $localState's syncParam: view state a template
    // mirrors into the URL (?type=…&sort=…) so a shared link reproduces the view.
    $routeParams: {
      get: (name: string) => routeStore.params()[name],
      set: (name: string, value: string | null, options?: { push?: boolean }) =>
        routeStore.setParam(name, value, options),
      // Where the window is, for a link drawn before the router has told the route store.
      address: () => {
        const path = platform.location().pathname;
        return { path, root: templateRootDepth(path) };
      },
    },
    // The renderer's binding behind a node's `leaveGuard`: it holds a guard while the node is
    // mounted, and nothing more — whether to ask is `TemplateLayout`'s, through the whole registry.
    $leaveGuards: { hold: leaveGuards.hold },
    // Template-facing vocabulary (templates read `$me.did`), as opposed to the renderer-facing
    // bindings below: the renderer never reads `$me` itself, it resolves like any `$store` path.
    $me: templateMe,
    // Everything the *renderer* needs to read data comes from the connector-supplied backend —
    // model resolution, the dataset handle, the identity directory, and the query adapter. The
    // bindings can only be built once the connector's ports exist (post-connect), while this bag
    // is created at provider init — so the known binding keys are getter-delegated onto a memo.
    // Pre-connect they read as absent, which is each consumer's documented degradation mode.
  };

  /**
   * WE's own entities, in the flat form the ports resolve a query's `scope` against.
   *
   * Constant — the core vocabulary does not change with the dataset — so it is built once rather
   * than per switch.
   */
  const coreEntries = manifestEntries(CORE_MANIFEST);

  /**
   * What the backend ports see: the synced foreign schemas, plus WE's own.
   *
   * `datasetStore.currentDatasetEntities` holds *only* foreign schemas, and deliberately — it is also
   * what the AI layer injects as `externalEntities`, where core entities would be a duplicate of what
   * the generated reference already documents. But an adapter resolving `scope` looks `via` up in
   * this same list, so with foreign models alone a drill-down through core vocabulary could never
   * resolve: `{ anchor: 'CollectionBlock', via: 'children' }` failed with a "no such relation" refusal, and every existing `scope` in the templates happened to
   * be on a Flux entity, so nothing had caught it.
   *
   * Merged here, at the host, rather than inside an adapter: `DataBindingDeps` is declared in
   * `@we/backend-shared` and every backend receives this same list, so the gap was every backend's
   * and fixing it in one would have left the next to rediscover it.
   *
   * Foreign first, so nothing that resolves today changes: `resolveScopeToParent` takes the first
   * match by name, and core is purely a fallback behind it.
   *
   * Module-declared entities are the third source, and were missing for the same reason core was:
   * they are in neither of the other two. A module that declares a relation and then drills into it
   * — the Pocket, reading a folder's contents — got a "no such relation" refusal on a completely correct query. Behind core, since a module may not shadow the
   * host's vocabulary.
   */
  const moduleEntries = createMemo(() => {
    const schemas = sessionStore.backendPorts()?.schemas;
    return schemas ? moduleRegistry.entityEntries(schemas) : [];
  });
  const modelsForBindings = () => [...datasetStore.currentDatasetEntities(), ...coreEntries, ...moduleEntries()];

  /*
    Every read a template makes draws the writes this agent has invoked and not yet seen land, over the
    states of the records a workflow governs, filled from their runs.
  */
  const boundBindings = createMemo(() =>
    withPredictedReads(
      withRunStateReads(
        sessionStore.backendPorts()?.dataBindings({
          // The backend's own handle, not the shell's ref — these bindings feed model calls.
          currentDataset: () => datasetStore.currentDataset()?.handle ?? null,
          currentDatasetEntities: modelsForBindings,
          profiles: profileStore.profiles,
          // Per-DID, so a `$agent` row depends on its own agent rather than on the whole cache. A
          // device's DID is answered with its person's profile; which device signed stays the host's.
          profileFor: (did: string) => {
            const profile = profileStore.profileFor(did);
            if (!profile?.device && !profile?.devices) return profile;
            const { device: _signer, devices: _keys, ...person } = profile;
            return person;
          },
          fetchProfile: profileStore.fetchProfile,
          ephemeral: sessionStore.ephemeralPort,
        }),
        spaceStore.runStates,
      ),
      operations.predictions,
    ),
  );
  /*
    Computed sources a template may iterate — the `$source` registry.

    Registered by the host beside components, for the same reason components are: a deployment
    decides what its templates can reach, and a module could contribute its own. Plain data rather
    than a memo, because a source is a pure function and there is nothing here to react to.
  */
  /*
    The catalog functions, then the ones registered modules lend — `contributes.functions`. A module
    may not shadow a catalog function: the catalogs are what every template was written against, and
    a module redefining `calendarMonth` would change every calendar at once. A module's names carry
    its id (`lintModule`), so this is a backstop; reported, since a silently ignored contribution is
    the failure this codebase most often meets.
  */
  // Who each DID speaks for, and the space's policy, which every function is lent: `can()` and `why()`
  // judge under the policy of the space on screen when a template names none.
  // And the viewer's languages, which `t()` picks a template's table by.
  // And what the host has read of the space beside its policy, so `canAt()` judges a record's
  // workflow actions and its kind's rules from data already on screen.
  const canStanding = createCanStanding({
    memo: (compute) => createMemo(compute),
    declared: () => recordStore.declared(),
    appendOnly: (entity) => isAppendOnlyEntity(entity, datasetStore.currentDataset()?.handle),
    workflows: () => workflowStore.standing(),
    agreement: (entity, record) => spaceStore.taskAgreement(entity, record),
    dids: () => sessionStore.ownDids(),
  });
  const functionHost: FunctionHost = {
    personOf: profileStore.personOf,
    policy: () => policyStore.policy(),
    standing: () => canStanding,
    languages: viewerLanguages,
  };
  const hostSources = hostSourceBag(functionHost);
  const moduleSources: Record<string, (options: unknown, site?: CallSite) => unknown> = {};
  for (const fn of moduleRegistry.functions()) {
    if (fn.name in hostSources || fn.name in moduleSources) {
      console.warn(
        `module "${fn.moduleId}" function "${fn.name}" would shadow another function and was not registered`,
      );
      continue;
    }
    const call = fn.fn as (options: unknown, host: FunctionHost) => unknown;
    moduleSources[fn.name] = (options: unknown, site?: CallSite) => call(options, withSite(functionHost, site));
  }
  stores.$sources = { ...hostSources, ...moduleSources };

  const BINDING_KEYS = [
    '$getEntity',
    '$getEntityForDataset',
    '$currentDataset',
    '$identities',
    '$queryAdapter',
    '$ephemeral',
  ] as const;
  for (const key of BINDING_KEYS) {
    Object.defineProperty(stores, key, {
      enumerable: true,
      get: () => (boundBindings() as Record<string, unknown> | undefined)?.[key],
    });
  }

  /**
   * The dataset accessors a `dataset` option may name.
   *
   * ## Why this is a list and not a walk
   *
   * It used to walk the **raw** `stores` object — the host's own handle, holding every store
   * unfiltered — and then *call whatever it landed on*. The third argument of `record.create` flows
   * straight here from a template, so
   *
   * ```json
   * { "$invoke": "record.create", "args": ["TextBlock", {}, { "dataset": "sessionStore.logout" }] }
   * ```
   *
   * logged the user out from a synced space template, and `runtimeStore.restartExecutor`,
   * `runtimeStore.exportDatabase` and `themeStore.restorePersonalTheme` were reachable the same way.
   * `buildTemplateBag` protects `{ "$invoke": "sessionStore.logout" }` and did nothing for this
   * closure's own lookup — a filtered bag around an unfiltered walk.
   *
   * The fix is not a better walk. The option means *which dataset*, and the datasets are a closed
   * set of five accessors the host itself names; there is no template for which the answer is "some
   * arbitrary path". So this is the whole vocabulary, and anything else resolves to null — which
   * falls through to the current dataset, exactly as an omitted option does.
   *
   * Adding a dataset accessor to `DatasetStore` means adding it to `DATASET_NAMES`. That is the point: a new one
   * is a deliberate widening of what a template may write into, not something that arrives by
   * being reachable.
   */
  const DATASET_PATHS = DATASET_NAMES;

  // Resolves one of the named dataset accessors above, by the name a template writes, to the
  // `DatasetStore` accessor behind it. Only called at action-dispatch time, so `stores` is always
  // fully initialized.

  function resolveDataset(path?: string): DatasetProxy | null {
    const member = path ? DATASET_PATHS.get(path) : undefined;
    if (!member) {
      if (path) console.warn(`dataset: "${path}" is not a dataset accessor; using the current one`);
      return null;
    }
    const accessor = (datasetStore as unknown as Record<string, unknown>)[member];
    // Every entry above is a dataset accessor, so it is a function; guarded anyway rather than
    // assumed, since the assertion this list makes is about *names*, not about shapes.
    let val: unknown = typeof accessor === 'function' ? (accessor as () => unknown)() : accessor;
    // Dataset accessors resolve to refs; model calls consume the handle inside.
    if (val && typeof val === 'object' && 'handle' in val) val = val.handle;
    return val ?? null;
  }

  // Mutations need the raw model class (create/update/delete), not the renderer's read-only
  // handle — resolved through the model layer's own registry.
  function resolve(entityName: string, opts?: { dataset?: string }) {
    const dataset = resolveDataset(opts?.dataset) ?? datasetStore.currentDataset()!.handle;
    return [recordModel(entityName, dataset), dataset] as const;
  }

  /*
    The two bags, built once from the one raw `stores` object.

    `stores` itself is never handed to a renderer any more — it is the host's own handle, holding
    wiring, credentials and backend ports. What a schema renders against is a filtered copy, and
    which copy depends on who authored the schema: host chrome gets the chrome tier, a space's
    template gets the space tier. See `templateSurface.ts` for what those mean.

    Built here rather than inside `RenderSchema` because trust is a property of the *render site* —
    who wrote this schema — and the renderer has no way to know that. It stays neutral and walks
    whatever bag it is given, which is the same division that keeps `ModuleStoreDeps` honest.
  */
  /*
    Whether somebody asked, for the gesture gate on both bags below: an action other than an
    `ambient` one runs only when a press, a key or typing reached the part of the template calling
    it, so an image that finishes loading cannot write into a space. See `gesture.ts` in
    `@we/schema-shared`.

    Chrome only reports — runs the action and says so in the console. It is authored here and
    reviewed, so refusing there buys little and could break something nobody has exercised since;
    the report is how anything that slips through gets found before it is turned on.
  */
  onCleanup(installGestureTracking(window));
  /*
    Two of safe mode's doors, opened before anything a template renders can listen: the key, heard
    in the capture phase on the window, and the record of a render in progress, cleared when the
    page leaves with JavaScript still running — so only a page that hung or crashed leaves it
    behind for the next boot. See `safeMode.ts`.
  */
  onCleanup(installSafeModeShortcut(platform, templateStore.safeMode()));
  onCleanup(installRenderSettleOnExit(platform));
  const chromeBag = buildTemplateBag(stores, { grants: CHROME_TIER, gesture: 'report' });
  onCleanup(() => dropPreviews(chromeBag));
  /*
    The bags for a stranger's work — a space template, an installed app — with the host's own
    confirmation in front of every destructive action.

    Not the chrome bag. Chrome is authored here, in this repo, and asks its own questions where it
    needs to — `removeAccountModal`, the account-removal flow, the editor's discard guards — so
    guarding it too would put two dialogs in front of one click. A stranger's template is the case the
    flag was invented for: whether it asks before deleting is the stranger's decision, and this takes
    that decision away from them.
  */
  /*
    Lent to `TemplatePanelBody`, which renders a template's panel contents inside a chrome-authored
    frame. Grants follow authorship, not render site — see `shared/registries/templateBag.ts`.
  */
  /*
    The host's confirmation, in front of a destructive action from anything a stranger wrote — a space
    template, an installed app, its sign-in screen, in the host's own words. Not in front of a delete
    of a space's content alone (`asksBeforeDestructive`).
  */
  const confirmDestructive = (path: string, args: unknown[]) =>
    asksBeforeDestructive(path, args) ? shellStore.requestDestructive(path, args) : Promise.resolve(true);
  // And before a space a stranger's template asks to join: joining shares who the person is.
  const confirmJoin = (link: string) => shellStore.requestJoin(link);
  const strangerBag = (grants: readonly CapabilityGroup[], owner?: () => string) =>
    buildStrangerBag(stores, grants, { destructive: confirmDestructive, join: confirmJoin }, owner);

  /*
    Whose undo stacks each bag reaches: the template on screen for a space's, the app for an app's
    and its pages'. One template's keys are never another's (`history` in `templateSurface.ts`).
  */
  const templateOwner = () => `template:${templateStore.currentSwitcherId()}`;
  const templateBag = strangerBag(SPACE_TIER, templateOwner);
  /*
    WE's own built-in sections and templates that hold more than the space tier — the person's list of
    spaces, for Cards, the Globe and the Default template's home page (`builtInGrants.ts`) — drawn as
    the template on screen otherwise is.
  */
  const builtInBag = strangerBag([...SPACE_TIER, ...BUILT_IN_EXTRA_GROUPS], templateOwner);
  const appOwner = () => `app:${templateStore.appTemplateId()}`;
  onCleanup(() => dropPreviews(templateBag));
  onCleanup(() => dropPreviews(builtInBag));

  /*
    The app around every space, drawn with the bag its source earns — see `bundles/appTier.ts`. WE's
    own app, and one made here, are chrome. An installed app is a stranger's work, so it gets the
    stranger's bag at what was agreed for it: gestures enforced, and the host asking before anything
    destructive. Rebuilt only when that answer changes, which remounts the app.
  */
  const appBag = createMemo(() => {
    const grants = templateStore.appGrants();
    if (!grants) return chromeBag;
    const bag = strangerBag(grants, appOwner);
    // The app is remounted with a new bag, and what the old one previewed goes with it.
    onCleanup(() => dropPreviews(bag));
    return bag;
  });
  // Lent for the app's own pieces drawn outside its tree: its space panel. See `SpacePanel.tsx`.
  onCleanup(provideAppBag(appBag));
  /** The bag and grants a bundle's page is drawn with: those of the bundle it came in. */
  const pageTier = (page: TemplateSchema) => {
    const grants = templateStore.grantsOf(page);
    return grants ? { bag: strangerBag(grants, appOwner), grants } : { bag: chromeBag, grants: CHROME_TIER };
  };
  // An installed app's own sign-in screen, at the fixed tier every such screen gets. See `AppSignInScreen`.
  onCleanup(provideSignInBag(strangerBag(PRE_SIGN_IN_TIER)));

  onCleanup(provideTemplateBag(templateBag));
  /*
    And what a `$page` draws a page of the template with: the same routes, and this bag over a route
    store of the page's own. The stores are the host's with that one replaced — and the router binding
    behind `syncParam` with it, so a page's view state is in its own address and not the window's.
  */
  onCleanup(
    provideTemplatePages({
      routes: () => routesWithViews(),
      bag: (pageRoutes) =>
        buildStrangerBag(
          {
            ...stores,
            routeStore: pageRoutes,
            $routeParams: {
              get: (name: string) => pageRoutes.params()[name],
              set: (name: string, value: string | null, options?: { push?: boolean }) =>
                pageRoutes.setParam(name, value, options),
            },
          },
          SPACE_TIER,
          { destructive: confirmDestructive, join: confirmJoin },
          templateOwner,
        ),
      release: dropPreviews,
    }),
  );
  onCleanup(provideBuiltInBag(builtInBag));
  // And the chrome bag, for WE's own parts an app places. See `templateBag.ts`.
  onCleanup(provideChromeBag(chromeBag));
  onCleanup(provideHostStores(stores));
  /*
    A module's declared card, drawn inside a template's post: the template's grants ∩ what the module
    asks for (`grants.ts`). One bag per module, built the first time a card of it is drawn.
  */
  const cardBags = new Map<string, ReturnType<typeof strangerBag>>();
  onCleanup(
    provideModuleCardBags((moduleId) => {
      const held = cardBags.get(moduleId);
      if (held) return held;
      const asked = moduleRegistry.get(moduleId)?.definition.manifest.requires?.groups;
      const bag = strangerBag(moduleCardGrants(asked), templateOwner);
      cardBags.set(moduleId, bag);
      return bag;
    }),
  );
  // Built where a card is first drawn, under that card's owner, so let go of here, with the provider.
  onCleanup(() => {
    for (const bag of cardBags.values()) dropPreviews(bag);
  });

  /*
    What a drag looks like. Registered from here because it is the same kind of knowledge as
    `openRef` below — the host's, provided once, so no source of a drag has to carry it.

    The chrome bag rather than the template one: this card is host-authored, and a ghost is chrome.
  */
  onMount(() => {
    onCleanup(
      registerRecordGhost({
        stores: chromeBag,
        registry: chromeComponentRegistry,
        agent: (did) => {
          const profile = profileStore.profileFor(did);
          return profile ? { name: profile.name ?? '', avatar: profile.avatar ?? '' } : undefined;
        },
        // The same handle `BlockHostProvider` hands the composer — a ghost renders outside it.
        dataset: () => datasetStore.currentDataset()?.handle as Record<string, unknown> | undefined,
      }),
    );
  });

  /*
    Shell chrome — host slots plus anything feature modules or the interface itself contribute.

    Outside the keyed Router, so it never remounts on template switches; that isolation is why a
    template has no channel into the shell.

    ## Why the children are a getter, and why the node has a type

    Contributions used to all arrive before the first render — modules register at boot — so reading
    `nodes()` once was enough. A template declaring panels breaks that: its frames register when a
    template says it has them, which is after this runs. So the list is re-read when the registry
    announces.

    The `type` is what makes the re-read reach anything. A *typeless* node renders its children
    through an unmemoized fragment, so the read is untracked and a getter would never re-run; a typed
    one goes through `createMemo(() => renderChildren(node.children))`. `display: contents` keeps the
    wrapper out of the layout entirely — the same trick `dockFrame` uses, for the same reason.

    The node's own identity never changes, so nothing here rebuilds. `renderChildren` maps with a
    reference-keyed `<For>`, so a newly declared panel mounts on its own and every other piece of
    chrome — a call's live video among them — stays exactly where it was.
  */
  const [slotVersion, setSlotVersion] = createSignal(0);
  onCleanup(onSlotRegistryChanged(() => setSlotVersion((version) => version + 1)));

  /*
    The app — the template WE's own chrome is drawn from — rendered before the host's chrome, in a
    wrapper of its own so it can be edited where it is drawn: while the app is the editor's target the
    wrapper is an edit surface, so presses inside it select the app's nodes; otherwise it is not, and
    the chrome keeps behaving as chrome.
  */
  const appSchema: TemplateSchema = {
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    meta: {
      name: 'App',
      description: 'The app around every space',
      icon: '',
      // The app's own tables, for `t()` in the nodes drawn here: read by the pass at its root.
      get messages() {
        return templateStore.appTemplate().meta?.messages;
      },
      get language() {
        return templateStore.appTemplate().meta?.language;
      },
    },
    type: 'Column',
    props: { styles: { display: 'contents' } },
    get children() {
      const { meta: _meta, ...app } = templateStore.appTemplate();
      const expanded = resolveParts(app);
      return Array.isArray(expanded) ? expanded : [expanded];
    },
  };
  const appEditing = () => editTarget.target().kind === 'app';

  const shellSchema: TemplateSchema = {
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    meta: { name: 'Shell', description: 'App shell chrome', icon: '' },
    type: 'Column',
    props: { styles: { display: 'contents' } },
    get children() {
      slotVersion();
      /*
        `$part` expanded here as well as `$slot`, which the registry does on its way out.

        A module composing its own chrome out of its own published parts is an ordinary thing to
        write — the transcript panel builds its feed from `transcriptLines`, and the interpretation panel
        its chips from `interpretationTargets` — and until now the only thing that expanded a part was a
        *template* placing one. So the workshop, which supplies both panel bodies and renders them
        through `TemplatePanelBody`, worked; the default template rendered the module's own panels
        through this path and drew "Unknown component $part" in a red box where each fragment should
        have been.

        Not in the slot registry itself, which `moduleParts` already imports for the parts map —
        putting it there makes a cycle out of two modules that currently only point one way.
      */
      /*
        The app first: the template WE's own chrome is drawn from, placing the sidebar and the rail as
        host parts beside nodes of its own (`templateStore.appTemplate`). Then everything the host draws
        whatever the app says — the editor's panels and bar, the boot screen and its modals, module
        chrome — less the pieces the app places itself, so none is drawn twice.
      */
      return slotRegistry.nodes({ except: HOST_PART_SLOTS }).flatMap((node) => {
        const expanded = resolveParts(node);
        return Array.isArray(expanded) ? expanded : [expanded];
      });
    },
  };

  /*
    The host's safety prompts — consent, install, delete, screen choice, account removal — in a
    layer of their own, after everything else.

    While one is open, two things hold, and both are the host's doing rather than anything the
    rest of the app has to cooperate with:

    - **Nothing else enters the top layer.** A template can mount an overlay with nobody touching
      anything (`$setLocal` is ungated, `onAnimationEnd` fires by itself), and the top layer stacks
      by arrival, so a sheet opened after the prompt is drawn over it. `holdTopLayer` defers every
      `showPopover`/`showModal` outside this layer until the question is answered, and raises the
      prompt above anything that arrived in the same breath. See `top-layer.ts` in `@we/primitives`.
    - **Everything else is inert**, so what is under the prompt cannot be focused, typed into or
      clicked through while it is up.

    Whether a prompt is open is read from this layer's own DOM rather than from a list of the stores
    behind each one, so a safety prompt added to `PROTECTED_SLOTS` is covered by being added.
  */
  const promptSchema: TemplateSchema = {
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    meta: { name: 'Safety prompts', description: "The host's own questions", icon: '' },
    type: 'Column',
    props: { styles: { display: 'contents' } },
    get children() {
      slotVersion();
      return slotRegistry.promptNodes();
    },
  };
  let appLayer: HTMLDivElement | undefined;
  let promptLayer: HTMLDivElement | undefined;
  const [asking, setAsking] = createSignal(false);
  onCleanup(installTopLayerGuard(window));
  onMount(() => {
    const layer = promptLayer;
    if (!layer) return;
    const update = () => setAsking(layer.querySelector('[data-we-overlay]') !== null);
    const observer = new MutationObserver(update);
    observer.observe(layer, { childList: true, subtree: true });
    update();
    onCleanup(() => observer.disconnect());
  });
  /*
    And while something of the app's covers the whole window — a phone's menu, open — the rest of
    the app is inert behind it and Tab stays inside it. See `windowCover.ts`.
  */
  onMount(() => {
    if (appLayer) onCleanup(installWindowCover(appLayer, layoutStore.narrowWindow));
  });
  // Ctrl/⌘+Shift+\ presses the app rail's own open-and-shut control. See `railToggleKey.ts`.
  onMount(() => onCleanup(listenForRailToggleKey()));
  createEffect(() => {
    if (!asking() || !promptLayer) return;
    const release = holdTopLayer(promptLayer);
    appLayer?.setAttribute('inert', '');
    onCleanup(() => {
      appLayer?.removeAttribute('inert');
      release();
    });
  });

  const notFoundNode = {
    type: 'Column',
    props: { ax: 'center', bg: 'surface-sunken', p: '500' },
    children: [{ type: 'we-text', props: { size: '600' }, children: ['Page not found :_('] }],
  };

  const templateSchema = templateStore.currentTemplate;

  /**
   * The template's routes with its `$views` marker replaced by the space's own sections.
   *
   * Done here, once, before `buildRoutes` — rather than inside the route builder — because the
   * expansion is a property of the *schema*, not of the walk: everything downstream (the router,
   * `keepAlive` stubs, the `$nav` base depths) then sees an ordinary route tree and needs to know
   * nothing about views at all.
   *
   * A template with no marker passes through untouched, so this costs nothing for the showcase
   * templates and for anything installed that predates views.
   */
  /**
   * What the space's content area shows while its own data is still arriving — a space joined a
   * moment ago, whose record names the template it shows. Drawing the agent's default instead, then
   * swapping, put a template on screen the space does not use, and a link into the space's own
   * template had nowhere to land. See `spaceRecordWait.ts`.
   */
  const loadingSpaceDataNode = {
    type: 'Column',
    props: { flex: '1', height: '100%', ax: 'center', ay: 'center', gap: '300', p: '600', bg: 'page' },
    children: [
      { type: 'we-animated-icon', props: { name: 'spinner', size: 'lg' } },
      { type: 'we-text', props: { variant: 'body', color: 'text' }, children: ['Loading space data…'] },
      {
        type: 'we-text',
        props: { variant: 'footnote', color: 'text-muted', textAlign: 'center', maxWidth: 'var(--we-layout-xs)' },
        children: ['Just after joining, a space can take a few seconds to arrive from its members.'],
      },
    ],
  };

  /*
    What the space's content area shows while its template is still being chosen — on a cold start,
    before its templates (or the app's own one for spaces) have been read. The template on screen then
    is the one before, from another space or the landing page, and drawing the space's address in it
    flashed that page's content (the spaces, as cards) before the space's own arrived. Quiet, because
    it is usually a moment: no words to read before they are gone.
  */
  const choosingSpaceTemplateNode = {
    type: 'Column',
    props: { flex: '1', height: '100%', ax: 'center', ay: 'center', p: '600', bg: 'page' },
    children: [{ type: 'we-animated-icon', props: { name: 'spinner', size: 'md' } }],
  };
  const CHOOSING_SPACE_TEMPLATE = 'choosing-space-template';

  /*
    The space gate: what stands in place of the space's routes while the space at the address cannot
    be drawn — one this person has not joined, or a dataset another app made that is not a WE space
    (`spaceStore.spaceGate`, by the rule in `spaceGateFor`). In place of, not over: the router is
    keyed on it, so while it stands no space template is mounted and no `$query` of one is asked of a
    dataset that is not there or not WE's.

    The app's own gate where the app in use brings one, drawn with the app's bag; otherwise the slot's
    (WE's, or the seed's) with the chrome bag. Either places WE's parts for the two cases, which draw
    with WE's own grants. Nothing at all while neither case is settled.
  */
  const SPACE_GATE = 'space-gate';
  const gated = () => spaceStore.spaceGate() !== null;
  const gateSettled = createMemo(() => {
    const kind = spaceStore.spaceGate();
    return kind === 'join' || kind === 'initialize';
  });
  const spaceGateView = createMemo<{ node: SchemaNode; stores: Stores } | null>(() => {
    if (!gateSettled()) return null;
    const own = templateStore.appSpaceGate();
    slotVersion();
    const written = own ?? slotRegistry.nodeOf('core:spaceGate');
    if (!written) return null;
    const expanded = resolveParts(written);
    const node = Array.isArray(expanded)
      ? { type: 'Column', props: { styles: { display: 'contents' } }, children: expanded }
      : expanded;
    return { node, stores: own ? appBag() : chromeBag };
  });

  /** The space on screen is waiting for its own record. */
  const loadingSpaceData = () => {
    const id = datasetStore.currentDataset()?.id;
    return !!id && templateStore.awaitingSpaceRecord() === id;
  };
  const LOADING_SPACE_DATA = 'loading-space-data';

  /**
   * Routes the host puts beside a space's sections, wherever the shell mounts them.
   *
   * One list, because two things read it: `expandViewRoutes` injects it at the `$views` marker, and
   * the index redirect below has to know these segments are not sections. Written out twice, the
   * redirect bounced every one of them to the space's first section — see there.
   *
   * A page for one record is the only member so far, and it is here rather than in each template
   * because every space wants it and no template should have to remember to include it.
   */
  /*
    The record page chooses its view by what the record is: the template's own map, then any view
    here that says it draws the type, then the generic page — see `recordViews.ts` in the schema
    system. A memo, because both the template and the views available can change.
  */
  /*
    And the page is a view slot of its own, for any record: what the record page draws by default
    is that chain, and a reader or the community can choose another view that draws the record shown
    (`?view-record=…`, or `Space.slotViews['record:<Entity>[:<kind>]']`). See `viewSlots.ts`.
  */
  const hostRoutes = createMemo(() => [
    {
      ...expandViewSlots(
        recordSlot(recordRouteBody(recordPage, recordViewCandidates(templateSchema, spaceStore.routableViews()))),
        spaceStore.slotViewPool(),
      ),
      path: RECORD_ROUTE_PATH,
    },
  ]);

  /** Their first path segment — what the redirect compares a URL against. */
  const HOST_ROUTE_SEGMENTS = new Set([RECORD_ROUTE_PATH.split('/')[1]]);

  /*
    A built-in section that holds more than the space tier stands in the route as `GrantedView`, which
    draws the built-in itself with the built-ins' bag — and only the built-in: a section installed or
    copied under another id is drawn as it is, with the template's. Declared before the memo below,
    which reads it as it is created.
  */
  const grantedView = (view: ResolvedView): ResolvedView =>
    builtInViewGrants(view.id).length && view.schema === viewRegistry[view.id]
      ? {
          ...view,
          // The section's meta (its segment, whether it is kept alive) and nothing of its tree.
          schema: {
            schemaVersion: view.schema.schemaVersion,
            id: view.id,
            meta: view.schema.meta,
            type: 'GrantedView',
            props: { view: view.id },
          },
        }
      : view;

  /*
    Every space template lives under `/space/:spaceId`, and the host is what puts it there.

    A template that marks where the space's sections go declares this prefix itself, because its
    route table is *about* that shape. A template that routes itself declared nothing, and so
    mounted its own paths at the top level — `/board`, `/channel/:id` — which took it out of the one
    mechanism that answers "which space am I in": the URL. The dataset effect in SpaceStore reads
    `segments[0] === 'space'` and returns otherwise, so under a self-routing template the open space
    was whatever happened to be in the store. Reload lost it, sidebar switching landed on the
    template's catch-all, share links matched nothing, and the record page — injected at the views
    marker — was never mounted at all.

    None of that is a property of routing your own screens. It is a property of not being under the
    space prefix, so the host supplies the prefix rather than each template remembering it. What a
    template still owns is everything below: its own children here, the space's sections there.

    A transparent layout route — `$routes` and nothing else — because the template's own chrome is
    in its root node, which `TemplateLayout` renders outside the router. This adds an address, not a
    wrapper anybody can see.
  */
  const routesWithViews = createMemo(() => {
    // A template's own view slots, anywhere in its routes — see `viewSlots.ts`.
    const routes = expandViewSlots(templateSchema.routes ?? [], spaceStore.slotViewPool());
    const extras = hostRoutes() as unknown as (typeof routes)[number][];
    /*
      `$part` expanded over the whole route table, before the router sees it.

      Parts used to be a panel-only mechanism — `TemplatePanelBody` was the single call site — so an
      interface could compose a module's fragments in a panel and nowhere else. That was never a
      decision, only where the need first appeared: a template wanting a transcript on one of its
      own pages, or a *view* built out of a module's pieces, wrote a `$part` that survived the walk
      and reached the renderer, which mounts nothing for a type it does not know.

      Here, for the same reason `$views` is expanded here: it is a property of the schema rather
      than of the walk, so everything downstream — the router, the keep-alive stubs, the `$nav`
      depths — goes on seeing an ordinary route tree. Views come through this memo too, so a section
      gets parts for nothing.
    */
    if (hasViewsMarker(routes)) {
      return resolvePartsInRoutes(
        expandViewRoutes(routes, spaceStore.routableViews().map(grantedView), {
          activeIds: ENABLED_VIEWS,
          notInSpace: noViewsNode,
          notHere: notHereNode,
          extraRoutes: extras,
        }),
      );
    }
    if (!routes.length) return routes;
    return resolvePartsInRoutes([
      {
        path: SPACE_ROUTE_PATH,
        children: [{ type: '$routes' }],
        routes: [...routes, ...extras],
      },
    ]);
  });

  /**
   * What the Router is keyed on — the template, plus the shape of its section list.
   *
   * Ids and segments rather than the resolved objects: a view's *schema* changing (someone editing
   * it live in the editor) must not tear the router down, while a section being added, removed,
   * renamed or reordered must, because the route table itself is different. Keying on identity
   * would rebuild on every edit keystroke; keying on the count alone would miss a reorder.
   */
  /**
   * What the Router is keyed on — the template, and which views *exist*.
   *
   * Not which are enabled, and not their order. A remount here tears down `TemplateLayout` and
   * everything it mounts, the shell overlay included, so the key must name only the things that
   * genuinely change the route table: the template, and the set of views installed. Flicking a
   * section on or off, or dragging one up the list, changes neither.
   *
   * Sorted, because the table is a set of paths and the router matches rather than scans.
   */
  const routeKey = createMemo(() => {
    // First: while the gate stands, nothing of the space's template is mounted, whatever else holds.
    if (gated()) return SPACE_GATE;
    // Its own key, so the router remounts against the real routes once the data is here — reading
    // the address as it stands, which is the link that brought somebody in.
    if (loadingSpaceData()) return LOADING_SPACE_DATA;
    if (templateStore.choosingSpaceTemplate()) return CHOOSING_SPACE_TEMPLATE;
    /*
      The root's own state and queries are in the key too. A node whose `$localState` or `$queries`
      change is mounted afresh (`findMutations`), since what it holds is set up when it mounts, and the
      root is mounted by this router's layout: remounting the root alone left the router's outlet
      behind, and keeping it mounted left a query added at the root reading nothing until the space
      was opened again. Remounting the router with it is what a template switch already does.
    */
    const root = templateSchema as { $localState?: unknown; $queries?: unknown };
    const id = `${templateSchema.id || 'empty'}:${JSON.stringify([root.$localState ?? null, root.$queries ?? null])}`;
    if (!hasViewsMarker(templateSchema.routes ?? [])) return id;
    const table = spaceStore
      .routableViews()
      .map((view) => `${view.id}:${view.segment}:${view.schema.meta?.keepAlive ? 'k' : ''}`)
      .sort()
      .join(',');
    return `${id}|${table}`;
  });

  /**
   * Keep the URL on a section this space actually has.
   *
   * The job the index redirect used to do, moved out of the route table and into an effect, because
   * a redirect baked into the table can only change by rebuilding it — and rebuilding it remounts
   * the Router and everything under it. Two cases:
   *
   * - No section segment at all (`/space/:id`) — land on the first one in the nav.
   * - A segment the community does not have here — a link to a section since removed, or the one you
   *   were reading when somebody removed it.
   *
   * **Not every segment at that level is a section.** The host injects its own routes beside them —
   * a record's own page — and those are not in any view list, so this read them as sections the
   * community had removed and bounced every one of them to the first section in the nav. Every
   * expand button appeared to navigate to About. The exemption is derived from the same list that is
   * injected rather than written out again, so a second host route cannot reintroduce it.
   *
   * **Membership is tested against the community's list, but the landing place comes from the nav.**
   * Those differ by this agent's own hidden sections, and conflating them would bounce somebody off
   * a section they had merely hidden from their own nav — a refusal nobody asked for. Hidden means
   * "not in my list", not "closed to me".
   *
   * `replace`, so Back does not walk into the section that was just left behind. It can only act
   * where there is somewhere to go; a space with no sections leaves it nowhere, and that case is the
   * route body's to explain rather than this one's to solve.
   */
  /** Which view a URL segment addresses, from the routable table that assigned it. */
  const viewIdForSegment = (segment: string): string | undefined =>
    spaceStore.routableViews().find((view) => view.segment === segment)?.id;

  createEffect(() => {
    const segments = routeStore.segments();
    if (segments[0] !== 'space' || !segments[1]) return;

    /*
      Only while the address on screen is about the space these sections belong to.

      Everything below reads the *store's* space — its nav, its enabled sections — and writes the
      *URL's* space. Those are the same space almost always, and the window where they are not is
      the one that mattered: `navigateToSpace` switches the dataset first and navigates second, so
      between the two the stores describe B while the URL still says A. This effect woke in that
      window, because the template had just been replaced with B's default and the previous one was
      self-routing — so `hasViewsMarker` went from false to true, on a URL holding a self-routing
      template's own path, which is a section no space has.

      It then did exactly what it is written to do, to the wrong space: rewrote the URL to
      `/space/A/<B's first section>`. That is a route change naming A, so the route effect that
      keeps the dataset in step with the address dutifully switched *back* to A — landing after the
      switch to B had finished, since it starts later. The reader ended up in space B by every sign
      the URL and the sidebar could give, reading space A's records.

      The guard is the invariant stated plainly: correct an address only when it is an address about
      the space you are reading from.
    */
    if (!datasetAddressedBy(datasetStore.currentDataset(), segments[1])) return;

    /*
      Only once the space has settled which template it renders with.

      On a deep link or a reload the space's own template is fetched, and until it arrives the agent's
      default stands in for it. Reading the stand-in's sections, this took a Workshop address —
      `/space/<id>/canvas?call=…` — for a section the space did not have and rewrote it to the
      default's first, `/about`. Nothing on screen showed it: the space's template arrived, remounted
      the router against the address as it still stood, and the discarded router's navigation landed
      in `history` afterwards. The page drew the canvas under an address saying `/about`, until the
      next parameter write rebuilt the query from that address and dropped the call.

      The template's routes are read below as well, so waiting here also means they are the right
      ones. Re-runs when it settles, since reading the accessor tracks it.
    */
    if (templateStore.spaceTemplatePending()) return;

    /*
      Only for a template whose sections these are.

      Now that the host mounts every template under the space prefix, a self-routing template's own
      screens sit at exactly the depth this reads — `/space/<id>/board` — and `board` is not a view,
      so this bounced straight off it to the first section in the nav. The guard's job is "keep the
      URL on a section this space actually has", which is a question only about a template that has
      sections; one that routes itself answers for its own paths.

      The same marker as the wrap above, and it means the same thing in both places: this template
      hosts the space's sections.
    */
    if (!hasViewsMarker(templateSchema.routes ?? [])) return;

    const nav = spaceStore.viewNav();
    if (!nav.length) return;

    const current = segments[2];
    if (current && HOST_ROUTE_SEGMENTS.has(current)) return;
    /*
      Only a section is corrected. An address naming no section at all — a page of another template,
      or a mistyped one — is left as it is, and the space's catch-all says it is not part of this
      space (`notHereNode`). Rewriting it threw away a link into the space's own template whenever
      that template was a moment behind: the Workshop's `/canvas?call=…` became `/about`, with the
      call gone, and arriving afterwards changed nothing.
    */
    if (current && !viewIdForSegment(current)) return;
    if (current && spaceStore.enabledViewIds().some((id) => id === viewIdForSegment(current))) return;
    routeStore.navigate(`/space/${segments[1]}/${nav[0].segment}`, { replace: true });
  });

  /*
    A self-routing template has no home screen, so `/` is not a place it can be.

    The marker kind owns `/` deliberately — the default template's `homeRoute` is the spaces
    overview — but a template that only describes screens *inside* a space has nothing to render
    there, and after the wrap above it has no route matching it either. Send it to the space it is
    already holding rather than to the host's not-found.

    `replace`, because `/` was never somewhere anybody chose to be.
  */
  createEffect(() => {
    if (routeStore.currentPath() !== '/') return;
    if (hasViewsMarker(templateSchema.routes ?? [])) return;
    const dataset = datasetStore.currentDataset();
    if (!dataset) return;
    routeStore.navigate(`/space/${dataset.sharedId ?? dataset.id}`, { replace: true });
  });

  /*
    A template that changes under an address that is not one of its pages lands on its root.

    The address belonged to the template before: a fork made from one of its pages, a new template
    started from one, a link with `?template=`, a space's default changing. Kept, it lands on the
    new template's catch-all, a page about a mistake nobody made ("No such board." after forking
    Boards). Kept when it *is* one of the new template's pages, so moving between two templates
    with the same screens does not lose your place.

    Only on a change, never on arrival: an address somebody followed into a template that does not
    have it is a broken link, and the template's own catch-all is the right answer to that. A
    template hosting the space's sections is kept on one by the effect above; `switchTemplate`'s
    own navigation lands on the root before this looks.
  */
  let landedTemplate: string | undefined;
  createEffect(() => {
    if (routeKey() === LOADING_SPACE_DATA || routeKey() === CHOOSING_SPACE_TEMPLATE || routeKey() === SPACE_GATE)
      return;
    const id = templateSchema.id || 'empty';
    const previous = landedTemplate;
    landedTemplate = id;
    const routes = templateSchema.routes ?? [];
    untrack(() => {
      const lands = landsOnRoot({
        previous,
        current: id,
        routes,
        segments: routeStore.segments(),
        templateSegments: routeStore.templateSegments(),
      });
      if (lands) routeStore.navigate('~/', { replace: true });
    });
  });

  // Any theme the template names by `theme: { themeName }` needs its stylesheet present before the
  // section that names it paints. Re-run on template switch, since the next one names different ones.
  createEffect(() => themeStore.requestNamedThemes(templateStore.currentTemplate));

  /*
    A view chosen for a slot in the address that is here and cannot show there is said so, once, and
    taken out of the address. The expansion falls past it to the community's choice or the template's own, which
    is right, but silently — and a link that quietly shows something else reads as a broken link.
    The record page is a slot of the host's, judged by the record it shows. See `viewSlots.ts`.
  */
  // What the space template on screen keeps across navigation inside the space — see `withKeptParams`.
  createEffect(() => routeStore.setKeptParams(templateStore.currentTemplate?.meta?.keepParams ?? []));

  const refusedSlotChoices = new Set<string>();
  createEffect(() => {
    const params = routeStore.params();
    const pool = spaceStore.slotViewPool();
    const slots: { id: string; label: string; accepts: ViewDraws; subject?: { entity?: string; kind?: string } }[] = [
      ...spaceStore.viewSlots(),
      {
        id: RECORD_SLOT,
        label: 'this record’s page',
        accepts: { subject: 'record' },
        subject: { entity: routeStore.segments()[routeStore.segments().length - 1], kind: params.kind },
      },
    ];
    for (const slot of slots) {
      const param = slotParam(slot.id);
      const chosen = params[param];
      if (!chosen) continue;
      // The record page's choice only means something on the record page.
      if (
        slot.id === RECORD_SLOT &&
        routeStore.segments()[routeStore.segments().length - 2] !== RECORD_ROUTE_PATH.split('/')[1]
      )
        continue;
      /*
        Only a view that is here and does not fit. One that is not here may not have arrived yet —
        a space's own templates and the library load after the page does — and refusing it then took
        the choice out of the address before the view could answer it, so a reload lost the view the
        reader had chosen. Until it arrives the slot draws its default, and then the view.
      */
      if (!pool.some((view) => view.id === chosen)) continue;
      const reason = refusedChoice(slot, pool, chosen, slot.subject);
      if (!reason) continue;
      const key = `${slot.id}|${chosen}|${slot.subject?.entity ?? ''}|${slot.subject?.kind ?? ''}`;
      if (!refusedSlotChoices.has(key)) {
        refusedSlotChoices.add(key);
        toastService.warning(reason);
      }
      untrack(() => routeStore.setParam(param, null));
    }
  });

  // TemplateLayout receives stores via closure — SolidJS Router requires `root` to be
  // a component type, so we wrap it to pass stores through.
  const Layout = (props: { children?: unknown; gate?: boolean }) => {
    /*
      Read once: the router's children build its route outlet on every read, so reading them again
      would mount a second copy of the routes. And read late — where the template's root draws its
      `$routes` outlet — so the routes are mounted inside the root's pass and see its local state and
      shapes, as a route lexically inside the template does.
    */
    let outlet: { value: unknown } | undefined;
    return TemplateLayout({
      // The Default template's home page lists the person's spaces, as WE's own: see `builtInGrants.ts`.
      stores: builtInTemplateGrants(untrack(() => templateStore.currentTemplate?.id) ?? '').length
        ? builtInBag
        : templateBag,
      chromeStores: chromeBag,
      pageTier,
      hostStores: stores,
      ...(props.gate ? { gate: spaceGateView } : {}),
      get children() {
        outlet ??= { value: untrack(() => props.children) };
        return outlet.value as never;
      },
    });
  };

  // The same layout with the space gate in the template's place — see `spaceGateView`.
  const GateLayout = (props: { children?: unknown }) => Layout({ ...props, gate: true });

  // Visual editor context — lives here (above the Router) so context is available to all
  /**
   * Honor a link's ?template= / ?theme= suggestion — the sharing half of the
   * routing conventions (docs/architecture/routing-and-view-state.md).
   *
   * A link may carry the template/theme its sender was viewing with. When the
   * recipient has it (built-in, installed, or a space template), it is applied
   * silently, exactly as if they had picked it — clicking the link is the
   * consent. When they don't, the app falls back to what they already use and
   * says so once with a warning toast, so the link's intent isn't silently
   * lost. Each suggestion is handled once per value: the effect re-runs as
   * templates/themes stream in (a space template may arrive after boot), but a
   * suggestion is only marked handled when it either applies or is reported.
   */
  const handledSuggestions = { template: '', theme: '', templateReported: '', themeReported: '' };
  createEffect(() => {
    const params = routeStore.params();

    const wantedTemplate = params.template;
    if (wantedTemplate && handledSuggestions.template !== wantedTemplate) {
      const known = templateStore.allTemplates().find((t) => t.id === wantedTemplate);
      if (known) {
        handledSuggestions.template = wantedTemplate;
        if (untrack(() => templateStore.currentTemplate.id) !== wantedTemplate) {
          templateStore.switchTemplate(wantedTemplate);
        }
      } else if (templateStore.allTemplates().length && handledSuggestions.templateReported !== wantedTemplate) {
        // Report once templates have actually loaded — an empty list is boot, not absence.
        handledSuggestions.templateReported = wantedTemplate;
        toastService.warning(`This link suggests a template ("${wantedTemplate}") you don't have — using your own.`);
      }
    }

    const wantedTheme = params.theme;
    if (wantedTheme && handledSuggestions.theme !== wantedTheme) {
      const known = themeStore.allThemes().find((t) => t.id === wantedTheme);
      if (known) {
        handledSuggestions.theme = wantedTheme;
        if (untrack(themeStore.currentThemeId) !== wantedTheme) {
          themeStore.setCurrentTheme(wantedTheme);
        }
      } else if (themeStore.allThemes().length && handledSuggestions.themeReported !== wantedTheme) {
        handledSuggestions.themeReported = wantedTheme;
        toastService.warning(`This link suggests a theme ("${wantedTheme}") you don't have — using your own.`);
      }
    }
  });

  // route RenderSchema instances, which are called as direct functions inside the Router's
  // reactive scope rather than as JSX components with their own Solid owner boundary.
  const [hoveredNodeId, setHoveredNodeId] = createSignal<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = createSignal<string | null>(null);
  const [selectedOwner, setSelectedOwner] = createSignal<OwnerRef | null>(null);
  const nodeRegistry = new Map<string, HTMLElement>();
  const isVisualMode = () => editorSession.contentMode() === 'visual' && editorSession.isEditingTemplate();

  createEffect(() => {
    if (!isVisualMode()) {
      setSelectedNodeId(null);
      setSelectedOwner(null);
      setHoveredNodeId(null);
    }
  });

  const visualEditorCtx: VisualEditorContextValue = {
    get enabled() {
      return isVisualMode();
    },
    hoveredId: hoveredNodeId,
    selectedId: selectedNodeId,
    onHover: setHoveredNodeId,
    // One selection at a time: a node of the template, or a region somebody else provides.
    onSelect: (id) => {
      setSelectedNodeId(id);
      if (id) setSelectedOwner(null);
    },
    selectedOwner,
    onSelectOwner: (owner) => {
      setSelectedOwner(owner);
      if (owner) setSelectedNodeId(null);
    },
    registerNode: (id, el) => {
      nodeRegistry.set(id, el);
      return () => nodeRegistry.delete(id);
    },
    getNodeElement: (id) => nodeRegistry.get(id) ?? null,
  };

  // VisualEditorProvider wraps everything so that:
  // 1. Route components (called as direct functions in buildRoutes) get context via their reactive owner
  // 2. Shell chrome components like InspectorPanel (in templateEditor) get context too
  return (
    <BlockHostProvider
      dataset={() => datasetStore.currentDataset()?.handle ?? null}
      /*
        Who a composer here can @mention: every member of the space on screen. The host's knowledge,
        provided once, so no template names a store to get it.

        Every member, not only those whose profile has arrived: `members` drops anybody without a
        cached profile, and an agent — a bot like Data — often has none, so it could never be picked
        and a mention of it could only ever be a name in the text. A member with no profile is offered
        as "Someone" until its profile lands: an identifier is never a name a person reads.
      */
      mentions={() => {
        const profiles = new Map(spaceStore.members().map((m) => [m.did, m]));
        return spaceStore.memberDids().map((did) => {
          const m = profiles.get(did);
          return m
            ? { did, name: m.name || m.handle || 'Someone', avatar: m.avatar || undefined }
            : { did, name: 'Someone' };
        });
      }}
      // A live co-editing session rides the ephemeral port of the space on screen — null in a
      // personal space, where there is nobody to share with, and the composer edits alone.
      collab={(nodeId) => {
        const handle = datasetStore.currentDataset()?.handle;
        if (!handle) return null;
        return createCollabSession(sessionStore.ephemeralPort, handle, nodeId, {
          // Who may write into a draft open here. Read live rather than captured: a session
          // outlives the frame it was created in, and a member who joins mid-session should be
          // able to type. Null while the roster is still loading — see the session's docblock.
          members: () => {
            const dids = spaceStore.memberDids();
            return dids.length ? dids : null;
          },
          self: () => sessionStore.me()?.did,
        });
      }}
      collabUser={() => {
        const did = sessionStore.me()?.did ?? '';
        return { name: profileStore.ownProfile()?.name || 'Someone', color: colorFor(did) };
      }}
      // Where a reference inside a composition goes when somebody follows it. The host's knowledge
      // for the same reason the dataset is: a block cannot know where a record's page lives, and
      // threading a handler from every call site is the `dataset` string all over again.
      openRef={(ref) => void spaceStore.openRecordRef(ref)}
      // A quote names whose words it holds. A person not yet cached is fetched, and the name arrives
      // through the same reactive cache a byline reads.
      personName={(did) => {
        const profile = profileStore.profileFor(did);
        if (!profile) void profileStore.fetchProfile(did);
        return profile?.name || undefined;
      }}
      // Who a mention names, for its hover card: the face beside the name, by the same cache.
      person={(did) => {
        const profile = profileStore.profileFor(did);
        if (!profile) void profileStore.fetchProfile(did);
        return profile ? { name: profile.name || undefined, avatar: profile.avatar || undefined } : undefined;
      }}
      // How a composer writes a post itself, planned there and run as every operation here is: the
      // template only says where the post goes and what happens once it is saved.
      writes={createComposerWrites({
        operations,
        policy: () => policyStore.policy(),
        personOf: (did) => profileStore.personOf(did),
        taskStates: () => spaceStore.taskStates(),
        taskFlow: () => spaceStore.taskFlow(),
        move: (workflow, record, to) => workflowStore.move(workflow, record, to),
        toasts: toastService,
      })}
    >
      <BlockDisplayOverrides overrides={moduleBlockDisplays()}>
        {/* Every `RecordForm` a template places is drawn by the host, over that template's bag. */}
        <RecordFormHostContext.Provider value={drawRecordForm}>
          <VisualEditorProvider value={visualEditorCtx}>
            {/* Everything but the safety prompts, made inert while one is open. A box-less wrapper, so
           nothing below lays out any differently for being inside it. */}
            <div ref={appLayer} style={{ display: 'contents' }}>
              {/* The app — WE's own, at the chrome tier; or an installed one, at what it was granted. */}
              <div
                style={{ display: 'contents' }}
                data-we-app-chrome=""
                ref={(el) =>
                  createEffect(() =>
                    appEditing() ? el.setAttribute(EDIT_SURFACE_ATTR, '') : el.removeAttribute(EDIT_SURFACE_ATTR),
                  )
                }
              >
                <Show when={appBag()} keyed>
                  {(bag) => <RenderSchema node={appSchema} stores={bag} registry={chromeComponentRegistry} />}
                </Show>
              </div>
              <RenderSchema node={shellSchema} stores={chromeBag} registry={chromeComponentRegistry} />
              {/* The lanes pushing the content aside at the window's edges. */}
              <EdgeLanes />
              {/* Every panel, drawn once here, inside these providers, and moved to its place. */}
              <PanelHost />

              {/* Router — keyed on the template ID *and* the resolved section list, since both decide what
           `buildRoutes` produces. Adding, removing or reordering a section remounts the space's
           content, which is the same trade template switching already makes: both are rare,
           deliberate acts, and a router whose route table changed underneath it is worse. */}
              <Show when={routeKey()} keyed>
                {(key) => (
                  <Router root={key === SPACE_GATE ? GateLayout : Layout}>
                    {key === SPACE_GATE ? (
                      <Route path="*" component={() => null} />
                    ) : key === LOADING_SPACE_DATA ? (
                      <Route
                        path="*"
                        component={() => RenderSchema({ node: loadingSpaceDataNode, stores: templateBag, registry })}
                      />
                    ) : key === CHOOSING_SPACE_TEMPLATE ? (
                      <Route
                        path="*"
                        component={() =>
                          RenderSchema({ node: choosingSpaceTemplateNode, stores: templateBag, registry })
                        }
                      />
                    ) : (
                      [
                        buildRoutes(templateBag, routesWithViews()),
                        <Route
                          path="*"
                          component={() =>
                            routesWithViews().length
                              ? RenderSchema({ node: notFoundNode, stores: templateBag, registry })
                              : null
                          }
                        />,
                      ]
                    )}
                  </Router>
                )}
              </Show>

              {/* Persistent app iframes (e.g. Flux) — stable, never remounts. Rendered after the
           keyed Router (both are DOM order stacking, so this preserves the original
           on-top-of-template paint order) so switching templates doesn't reload embedded apps. */}
              <PersistentAppFrames stores={stores} />
            </div>

            {/* The host's safety prompts — see `promptSchema`. Last, so a prompt mounting in the same
           frame as anything above it still enters the top layer after it. */}
            <div ref={promptLayer} data-we-host-prompts style={{ display: 'contents' }}>
              <RenderSchema node={promptSchema} stores={chromeBag} registry={chromeComponentRegistry} />
            </div>
          </VisualEditorProvider>
        </RecordFormHostContext.Provider>
      </BlockDisplayOverrides>
    </BlockHostProvider>
  );
}
