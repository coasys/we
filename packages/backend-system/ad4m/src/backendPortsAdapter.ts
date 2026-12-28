/**
 * The complete AD4M backend bundle — what an app's connector returns from
 * `BackendConnector.ports()`. One construction site for every port the shell consumes, so
 * "use AD4M" is a single line in the app and the shell names no backend at all.
 */
import type { Ad4mClient, PerspectiveProxy } from '@coasys/ad4m';
import { Ad4mModel } from '@coasys/ad4m';
import type {
  BackendPorts,
  BackendPortsContext,
  CreditsPort,
  DataBindingDeps,
  DatasetHandle,
  EntityManifest,
  EntityManifestEntry,
  ProfileDirectoryPort,
  SchemaPort,
} from '@we/backend-shared';
import { createLivePool } from '@we/backend-shared';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';
import {
  type EntityClass,
  getEntityForDataset,
  mergeDynamicEntities,
  registerDynamicEntities,
  registerEntity,
  registerFileStore,
  registerTransactionRunner,
} from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';

import { createAd4mDataBindings } from './ad4mAdapter';
import { createAd4mEphemeralPort } from './ad4mEphemeralAdapter';
import {
  createFileExpression,
  ensureFileStorageLanguage,
  getProfile,
  publishProfileToPublicPerspective,
} from './agentHelpers';
import { createAd4mAgentPort } from './agentPort';
import { installCallerIds } from './callerIds';
import { createAd4mCallPort } from './callPort';
import { installContainmentPredicate } from './containment';
import { createAd4mCreditsPort } from './creditsPort';
import { Space } from './entities';
import { createAd4mHostPort } from './hostPort';
import { type Ad4mCustodyHost, type Ad4mServing, createAd4mIdentityPort, custodyAddsHost } from './identityPort';
import { createAd4mInterpretationPort } from './interpretationAdapter';
import { readInterpretationHints, resetInterpretationHints, writeInterpretationHints } from './interpretationHints';
import { installJsonValues } from './jsonValues';
import { type Ad4mHttpConnection, createAd4mLanguageModelPort } from './languageModelPort';
import { createAd4mLetterboxPort, directMessagesSwitchedOn, type LetterboxClientLike } from './letterboxPort';
import { type Ad4mLifecycleOptions, createAd4mAgentSession, createAd4mDatasetLifecycle } from './lifecycleAdapter';
import { compileManifest, manifestToEntries } from './manifestCompiler';
import { createAd4mModelAdmin } from './modelAdminAdapter';
import { type Ad4mShapeStoreDeps, createAd4mShapeStore } from './nativeShapes';
import { installParameterNames } from './parameterNames';
import { installParentByRelation } from './parentByRelation';
import { createAd4mPersonPort } from './personPort';
import { buildEntityClasses, buildEntityManifest, getForeignShacl } from './perspectiveHelpers';
import { createAd4mRecordUpgradePort } from './recordUpgrade';
import { createAd4mReferencePort } from './referencePort';
import { registerDeclaredRelations } from './relationPredicates';
import { installRelationWrites } from './relationWrites';
import { type Ad4mRuntimeOptions, createAd4mRuntimeAdmin } from './runtimeAdminAdapter';
import {
  ensureEntityRegistered,
  installModuleSdna,
  installRootSdna,
  installSpaceSdna,
  isEntityRegistered,
  refreshSpaceSdna,
  ROOT_MODELS,
  SPACE_MODELS,
} from './sdnaEntities';
import { installSideBySideAuthor } from './sideBySideAuthor';
import { createAd4mSignerPort } from './signerPort';
import { installStagedRecords } from './stagedRecords';
import { installToOneValues } from './toOneValues';
import { runAd4mTransaction } from './transactions';
import { createAd4mTranscriptionPort } from './transcriptionAdapter';
import { createAd4mWorkflowPort } from './workflowPort';
import { installWriteChecks } from './writeChecks';

const proxy = (dataset: DatasetHandle) => dataset as PerspectiveProxy;

export function createAd4mSchemaPort(backendClient: unknown): SchemaPort {
  const client = backendClient as Ad4mClient;
  void client; // schema install operates on dataset handles; the client stays for future needs

  const port: SchemaPort = {
    installRoot: (dataset) => installRootSdna(proxy(dataset)),
    installSpace: (dataset, moduleSchemas) => installSpaceSdna(proxy(dataset), moduleSchemas),
    installModules: (dataset, moduleSchemas) => installModuleSdna(proxy(dataset), moduleSchemas),
    refreshSpace: (dataset) => refreshSpaceSdna(proxy(dataset)),
    ensure: (dataset, schema) => ensureEntityRegistered(proxy(dataset), schema as never),
    hasCoreSchema: (dataset) => isEntityRegistered(proxy(dataset), Space),
    hasAnySchema: async (dataset) => (await proxy(dataset).shapes()).length > 0,

    async foreignEntries(dataset): Promise<EntityManifestEntry[]> {
      // The read half of `foreignSchemas` — registering is the switch's to do, because it
      // *replaces* the dataset's synthesised-class registry, adopted shapes' compiled classes
      // included. A candidacy ask only reads.
      return buildEntityManifest(await getForeignShacl(proxy(dataset)));
    },

    async foreignSchemas(dataset): Promise<EntityManifestEntry[]> {
      const shapes = await getForeignShacl(proxy(dataset));
      registerDynamicEntities(proxy(dataset).uuid, buildEntityClasses(shapes));
      const entries = buildEntityManifest(shapes);
      // Another app's relations are named like WE's own, so a drill-down into one resolves.
      registerDeclaredRelations(entries);
      return entries;
    },

    declare(manifest: EntityManifest, opts) {
      const classes = compileManifest(manifest, {
        ...(opts as Parameters<typeof compileManifest>[1]),
        // A module manifest holds only its own entities, so a relation it INHERITS — `signals`,
        // the one typed edge on WeNode — names a class the manifest cannot see. Without a
        // resolver the target thunk answers undefined, the shape loses `sh:class` and
        // `ad4m:targetClassName`, and `include: { signals: true }` on that entity then fails the
        // whole query at read time ("the relation declares no target class"). No dataset here, so
        // this reads the global registry, where the native classes are registered before any
        // module compiles — and the thunk is lazy, so the order does not matter either way.
        resolveExternal: (name) =>
          (opts.resolveExternal?.(name) ?? getEntityForDataset(name)) as typeof Ad4mModel | undefined,
      });
      for (const [name, cls] of Object.entries(classes)) registerEntity(name, cls as EntityClass);
      // So a module's relations can be named in `parent` like any of WE's own.
      registerDeclaredRelations(manifestToEntries(manifest, opts as never));
      return classes;
    },

    // The read half of `declare`, through the very function `compileManifest` builds its classes
    // from — so the predicate a `scope` resolves against and the one the class writes cannot differ.
    entries: (manifest: EntityManifest, opts) => manifestToEntries(manifest, opts),

    declareInDataset(dataset, manifest: EntityManifest, opts) {
      const classes = compileManifest(manifest, {
        ...opts,
        // Core vocabulary and the dataset's other dynamic entities are legitimate relation
        // targets; getEntityForDataset already prefers native classes, so a shape cannot
        // resolve a target to a shadowed core name.
        // The registry hands back the neutral class handle; this compiler is AD4M's own, so the
        // narrowing is definitionally sound here — everything registered on this backend IS one.
        resolveExternal: (name) => getEntityForDataset(name, dataset) as typeof Ad4mModel | undefined,
      });
      mergeDynamicEntities(proxy(dataset).uuid, classes as Record<string, EntityClass>);
      registerDeclaredRelations(manifestToEntries(manifest, opts));
      return classes;
    },

    interpretationHints: (dataset, entity) => readInterpretationHints(proxy(dataset), entity),
    setInterpretationHints: (dataset, entity, hints) => writeInterpretationHints(proxy(dataset), entity, hints),
    resetInterpretationHints: (dataset, entity) => resetInterpretationHints(proxy(dataset), entity),
  };
  // A space's own models are kept as their SHACL, installed the way this port installs any entity.
  port.shapes = createAd4mShapeStore(shapeStoreDeps(port));
  return port;
}

const shapeStoreDeps = (schemas: SchemaPort): Ad4mShapeStoreDeps => ({
  declare: (dataset, manifest, opts) => schemas.declareInDataset(dataset, manifest, opts),
  ensure: (dataset, cls) => schemas.ensure(dataset, cls),
  resolveExternal: (dataset, name) => getEntityForDataset(name, dataset),
});

export function createAd4mProfileDirectory(backendClient: unknown): ProfileDirectoryPort {
  return {
    get: (id) => getProfile(id, backendClient),
    publish: (fields) => publishProfileToPublicPerspective(fields, backendClient),
    uploadFile: (file) => createFileExpression(backendClient, file),
  };
}

/** The port of the executor's HTTP base this connection dials, when the executor is on this machine. */
function connectionPort(options: Ad4mRuntimeOptions & Ad4mConnectionOptions): number | undefined {
  if (options.onThisMachine === false) return undefined;
  const url = options.connection?.()?.url;
  if (!url) return undefined;
  try {
    const port = Number(new URL(url).port);
    return Number.isInteger(port) && port > 0 ? port : undefined;
  } catch {
    return undefined;
  }
}

/**
 * How to reach the executor over plain HTTP, for the surfaces its RPC client does not cover.
 *
 * `Ad4mClient` keeps its base URL and token private, and a tool-calling conversation goes through
 * `/v1/chat/completions` rather than an RPC. So the connector — which chose both — hands them over.
 */
export interface Ad4mConnectionOptions {
  connection?: () => Ad4mHttpConnection | null;
  /**
   * The custody service that keeps the person's master key, where the host runs one beside the
   * executor. The identity port signs changes through it; without it, the identity is read-only.
   */
  custody?: Ad4mCustodyHost;
  /**
   * Which device serves this session, where the host lets the person choose (see `keySession.ts`).
   * The identity port then lists the devices and switches between them.
   */
  serving?: Ad4mServing;
  /**
   * The client the identity port reads through, when it is not `backendClient`: on a server, the
   * key log and the device list are still this computer's executor's — it holds this device's key,
   * and it is what signs the next login.
   */
  identityClient?: unknown;
  /**
   * The connector's connection already found the agent unlocked — see `Ad4mAgentSessionOptions`.
   * Only a connector that waited for that answer may set it.
   */
  unlockedAtConnect?: boolean;
}

/**
 * What WE's contract asks of every model class, patched onto the SDK's base class in the order each
 * patch needs the others. Installed before any model is registered, so every class inherits it:
 * generated, compiled or built from foreign SHACL. Its own export so a test can hold a model to
 * exactly what the ports install.
 */
export function installModelLayer(model: typeof Ad4mModel, selfId: () => string | undefined): void {
  // The relation writes: the contract can say "this relation's membership is now that list", and
  // every model class inherits the ability to carry it out. See `relationWrites.ts`.
  installRelationWrites(model);
  // And `json` properties as values: written as a list or an object and read back as one, swapped
  // for their stored form around each save. Before the write check, so the check sees the values.
  // See `jsonValues.ts`.
  installJsonValues(model, CORE_MANIFEST);
  // And what each open batch has written, as the batch would leave it — the records a relation write
  // and the write check reach before any read can see them. After the json values, so it holds
  // values; before the write check, so a check sees the batch as it stood. See `stagedRecords.ts`.
  installStagedRecords(model, selfId);
  // And the host's write check, asked before every create, edit, delete and relation write any model
  // makes — the one place none of them can go around. See `writeChecks.ts`.
  installWriteChecks(model);
  // And a to-one relation held as the one id it reads back as, from the moment it is written.
  // Outside the write check, so the check sees the id. See `toOneValues.ts`.
  installToOneValues(model);
  // And containment: AD4M stores it as `has_child`, so a `parent` scope that names the neutral key
  // is translated before any model sees it. See `containment.ts`.
  installContainmentPredicate(model);
  // And a parent named by the relation it joins, which is how the contract names one — translated to
  // the predicate AD4M stores it under before any model sees it. See `parentByRelation.ts`.
  installParentByRelation(model);
  // And a `where` naming `author` beside a property, sent in the form the executor answers rather
  // than the one it times out on. See `sideBySideAuthor.ts`.
  installSideBySideAuthor(model);
  // And a property stored under a predicate holding the word `value`, written so the executor does
  // not substitute into the predicate. See `parameterNames.ts`.
  installParameterNames(model);
  // And a create under an id the caller chose, refused when that id is already held. See
  // `callerIds.ts`.
  installCallerIds(model);
}

/** The credits member, only when the client has the calls: absent, the shell asks nobody for credits. */
function withCredits(credits: CreditsPort | undefined): { credits?: CreditsPort } {
  return credits ? { credits } : {};
}

export function createAd4mBackendPorts(
  backendClient: unknown,
  ctx: BackendPortsContext,
  // Everything a host knows about the connection that the ports cannot see for themselves: whether
  // the node is ours to administer (`Ad4mRuntimeOptions`), and the deployment's sharing
  // infrastructure (`Ad4mLifecycleOptions`).
  options: Ad4mRuntimeOptions & Ad4mLifecycleOptions & Ad4mConnectionOptions = {},
): BackendPorts {
  installModelLayer(Ad4mModel, ctx.selfId);
  // Register the native model classes for name-based $query resolution. Previously a module-load
  // side effect in the shell; it belongs to the backend choice. Use .className (set by @Model)
  // rather than .name — bundlers mangle the native .name in production builds.
  for (const M of [...ROOT_MODELS, ...SPACE_MODELS]) {
    registerEntity((M as { className?: string }).className ?? M.name, M);
  }
  // Batching, registered beside the models it batches: the neutral runEntityTransaction resolves
  // to AD4M's own transaction here, and to individual writes on a backend without one. See
  // `transactions.ts`.
  registerTransactionRunner(runAd4mTransaction);
  // File storage the same way: format:'file' properties resolve their bytes through this backend's
  // file-storage language, and the address shape is this backend's own.
  registerFileStore({
    store: async (dataset, file) => {
      // The boot installs the language only after the first screen — see `createFileExpression`.
      await ensureFileStorageLanguage(backendClient);
      return (dataset as PerspectiveProxy).createExpression(file, FILE_STORAGE_LANGUAGE);
    },
    fetch: async (dataset, address) => {
      const expr = await (dataset as PerspectiveProxy).getExpression(address);
      if (!expr?.data) return null;
      const data: unknown = typeof expr.data === 'string' ? JSON.parse(expr.data) : expr.data;
      if (!data || typeof data !== 'object') return null;
      const { data_base64, file_type } = data as Record<string, unknown>;
      if (typeof data_base64 !== 'string' || !data_base64) return null;
      if (typeof file_type !== 'string' || !file_type) return null;
      // Both fields just checked; the payload is handed on whole, as the language stored it.
      return data as { data_base64: string; file_type: string };
    },
  });

  const ephemeral = createAd4mEphemeralPort(ctx.selfId);

  const livePool = createLivePool({
    // Since the executor fix WE pins, disposing one holder no longer ends a shared subscription. Two
    // things remain. A second client asking a question identical to one already open is answered
    // from the same subscription, and its first read replaces the holder's last result; and a
    // dispose and a subscribe for the same id can race. Within one WE client the pool means neither
    // happens: a question is asked once, and kept this long after its last reader lets go, so a
    // reader asking again a moment later finds it still open. Across clients on one executor (two
    // tabs, desktop and web) nothing in-process can prevent the first; it is tracked as ad4m#1207.
    //
    // Nothing here calls `reopenAll` on a reconnect: the client's own live query opens a new
    // subscription after one (the executor ends a socket's subscriptions when it closes) and keeps
    // its last result meanwhile, so re-opening every question here as well would ask each twice.
    releaseGraceMs: 1500,
    // A perspective by its uuid: the client may hand out a new proxy for the same perspective.
    datasetKey: (handle) => {
      const uuid = (handle as { uuid?: unknown } | null | undefined)?.uuid;
      return typeof uuid === 'string' ? uuid : (handle as object);
    },
    timers: ctx.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as never),
    },
  });

  const schemas = createAd4mSchemaPort(backendClient);

  return {
    livePool,
    agentSession: createAd4mAgentSession(backendClient, {
      unlockedAtConnect: options.unlockedAtConnect,
      afterFirstScreen: ctx.afterFirstScreen,
    }),
    lifecycle: createAd4mDatasetLifecycle(backendClient, { timers: ctx.timers, ...options }),
    schemas,
    recordUpgrade: createAd4mRecordUpgradePort(shapeStoreDeps(schemas)),
    profiles: createAd4mProfileDirectory(backendClient),
    runtime: createAd4mRuntimeAdmin(backendClient, { ...options, apiPort: connectionPort(options) }),
    models: createAd4mModelAdmin(backendClient, options),
    transcription: createAd4mTranscriptionPort(backendClient, options),
    languageModel: createAd4mLanguageModelPort(backendClient, options.connection),
    agents: createAd4mAgentPort(backendClient as Ad4mClient),
    // Per-dataset: every call carries the dataset handle it needs. The one thing it asks the client
    // for is the executor's default embedding model, so a watch can retrieve and dedupe by meaning.
    interpretation: createAd4mInterpretationPort(ctx.selfId, async () => {
      try {
        return (await (backendClient as Ad4mClient).ai.getDefaultModel('EMBEDDING'))?.id;
      } catch {
        // A node without `ai` read access or without the method has no model to offer.
        return undefined;
      }
    }),
    workflows: createAd4mWorkflowPort(ctx.selfId),
    references: createAd4mReferencePort(),
    // The key log and the device list, as the executor's identity module holds them, and changes to
    // them through the host's custody service where it runs one.
    identity: createAd4mIdentityPort(options.identityClient ?? backendClient, options.custody, options.serving),
    // Who each device key speaks for: a person's posts from every computer they use are one author.
    persons: createAd4mPersonPort(backendClient),
    // The agent's own key, so what this person exports is signed and checks on any host.
    signer: createAd4mSignerPort(backendClient as Ad4mClient),
    // The tenant half signs in to a host with this computer's own executor, which only the desktop
    // (the custody service's computer) may ask. A phone's custody says `addsHost: false`: it has no such
    // executor to sign with, so it gets no host port.
    ...(custodyAddsHost(options.custody)
      ? {
          // The operator half administers the executor that serves this page (`backendClient`), which this
          // computer operates unless a host serves it as a tenant (`administersNode`). The tenant half signs
          // with this computer's own executor, which holds the key (`identityClient`).
          hosts: createAd4mHostPort(backendClient as Ad4mClient, {
            signerClient: (options.identityClient ?? backendClient) as Ad4mClient,
            operates: options.administersNode ?? true,
          }),
        }
      : {}),
    // Letters between people through the executor's direct-message language, where its seed has one;
    // `available` asks the executor, and Messages says it is not here where it answers no. Only where
    // switched on for now: see `directMessagesSwitchedOn`.
    // The client is cast because the one WE is pinned to does not yet name the `direct-message` event.
    letterbox: directMessagesSwitchedOn()
      ? createAd4mLetterboxPort(backendClient as LetterboxClientLike, ctx.selfId)
      : undefined,
    // A hosted account's credits, and the executor turning calls down for want of them. The shell asks
    // only on a session the connector marked as a customer's of the host.
    ...withCredits(createAd4mCreditsPort(backendClient)),
    // Per-dataset like interpretation: every operation names the space the call is in.
    call: createAd4mCallPort(),
    ephemeral,
    dataBindings: (deps: DataBindingDeps) =>
      createAd4mDataBindings(
        {
          currentPerspective: () => (deps.currentDataset() as PerspectiveProxy | null) ?? null,
          currentPerspectiveEntities: deps.currentDatasetEntities,
          agents: deps.profiles,
          ...(deps.profileFor ? { agentFor: deps.profileFor } : {}),
          fetchAgent: deps.fetchProfile,
          ephemeralPort: deps.ephemeral,
        },
        livePool,
      ),
  };
}
