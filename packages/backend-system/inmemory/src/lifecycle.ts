/**
 * In-memory implementations of the lifecycle half of the backend contract — the reference
 * `DatasetLifecyclePort` and `AgentSessionPort`, and what lets the app shell's boot sequence,
 * dataset switching, and space create/join run in tests with no executor.
 *
 * Sharing is simulated: `publish` mints an `inmemory://` URI, and `join` resolves against a
 * registry of published datasets (pre-seedable, so a test can "join" a dataset another peer
 * published). Change handlers fire synchronously on the mutating call — push semantics, like the
 * query side's subscriptions.
 */
import type {
  AgentIdentity,
  AgentProfileSummary,
  AgentSessionPort,
  BackendPorts,
  BackendPortsContext,
  DataBindingDeps,
  DatasetChangeHandlers,
  DatasetLifecyclePort,
  DatasetRef,
  EntityManifest,
  EphemeralPort,
  PresenceState,
  ProfileDirectoryPort,
  RendererDataBindings,
  SchemaPort,
  SignerPort,
} from '@we/backend-shared';
import {
  AgentExistsError,
  CORE_RECORD_NAMESPACE,
  createInMemoryEphemeralPort,
  createLivePool,
  didKeyFromPublicKey,
  fieldIri,
  frozenInDev,
  InMemoryBus,
  type LiveSource,
  manifestEntries,
  moduleNamespace,
} from '@we/backend-shared';
import {
  createJsonShapeStore,
  getEntity,
  getEntityForDataset,
  mergeDynamicEntities,
  registerEntity,
  registerFileStore,
  registerTransactionRunner,
} from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { type QueryOptions } from '@we/query';

import { compileEntities, type EntityRuntime, runInMemoryTransaction } from './entities';
import { createInMemoryHostingPort, type InMemoryHostingOptions } from './hosting';
import { createInMemoryLetterNetwork, type InMemoryLetterNetwork } from './letterbox';
import { inMemoryQueryAdapter } from './queryAdapter';
import { createInMemoryReferencePort } from './references';
import { createInMemoryWorkflowPort } from './workflows';

export interface InMemoryDatasetSeed {
  id: string;
  name: string;
  sharedUri?: string;
  /** Other agents holding it, by DID: what `members` answers for it. Absent, nobody else. */
  members?: string[];
}

export interface InMemoryLifecycle extends DatasetLifecyclePort {
  publish(id: string): Promise<{ uri: string; sharedId: string }>;
  join(uri: string): Promise<DatasetRef>;
  /** Test helper: make a dataset joinable by URI without it existing locally yet. */
  seedShared(seed: InMemoryDatasetSeed & { sharedUri: string }): void;
  /** Test helper: simulate another client removing a dataset (fires onRemoved). */
  removeRemotely(id: string): void;
}

let datasetCounter = 0;

export function createInMemoryLifecycle(initial: InMemoryDatasetSeed[] = []): InMemoryLifecycle {
  type Entry = {
    id: string;
    /**
     * The id again, under the name the model registry keys a dataset's own models by — a space's
     * models are registered for it alone, here as on every backend (`declareInDataset`).
     */
    uuid: string;
    name: string;
    sharedUri?: string;
    members?: string[];
    tables: Record<string, unknown[]>;
  };
  const datasets = new Map<string, Entry>();
  const joinable = new Map<string, Entry>();
  const subscribers = new Set<DatasetChangeHandlers>();

  const toRef = (e: Entry): DatasetRef => ({
    id: e.id,
    name: e.name,
    ...(e.sharedUri ? { sharedUri: e.sharedUri, sharedId: e.sharedUri.replace('inmemory://', '') } : {}),
    // The handle doubles as the query side's table store — an in-memory "dataset".
    handle: e,
  });

  for (const seed of initial) {
    datasets.set(seed.id, { ...seed, uuid: seed.id, tables: {} });
  }

  const emit = (fn: (h: DatasetChangeHandlers) => void) => subscribers.forEach(fn);

  return {
    sharedIdOf: (uri) => uri.replace('inmemory://', ''),
    list() {
      return Promise.resolve([...datasets.values()].map(toRef));
    },

    get(id) {
      const e = datasets.get(id);
      return Promise.resolve(e ? toRef(e) : null);
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so a subscriber that throws reaches the caller as a rejection, as the port promises.
    async create(name) {
      const id = `ds-${++datasetCounter}`;
      const entry: Entry = { id, uuid: id, name, tables: {} };
      datasets.set(entry.id, entry);
      const ref = toRef(entry);
      emit((h) => h.onAdded?.(ref));
      return ref;
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so a subscriber that throws reaches the caller as a rejection, as the port promises.
    async remove(id) {
      if (!datasets.delete(id)) return;
      emit((h) => h.onRemoved?.(id));
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so a subscriber that throws reaches the caller as a rejection, as the port promises.
    async publish(id) {
      const e = datasets.get(id);
      if (!e) throw new Error(`publish: no dataset with id ${id}`);
      /*
        A shared id of its own, never the local one, as a real network mints one (AD4M's is the
        neighbourhood's). Reusing the local id made the two indistinguishable here, so a test could
        not see code that used one where it meant the other — the bug behind a share link that
        carried a space's local id.
      */
      e.sharedUri ??= `inmemory://shared-${e.id}`;
      joinable.set(e.sharedUri, e);
      emit((h) => h.onUpdated?.(toRef(e)));
      return { uri: e.sharedUri, sharedId: e.sharedUri.replace('inmemory://', '') };
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- Kept async so a subscriber that throws reaches the caller as a rejection, as the port promises.
    async join(idOrUri) {
      const uri = idOrUri.includes('://') ? idOrUri : `inmemory://${idOrUri}`;
      const e = joinable.get(uri);
      if (!e) throw new Error(`join: nothing published at ${uri}`);
      if (!datasets.has(e.id)) {
        datasets.set(e.id, e);
        const ref = toRef(e);
        emit((h) => h.onAdded?.(ref));
      }
      return toRef(e);
    },

    members(id) {
      return Promise.resolve([...(datasets.get(id)?.members ?? [])]);
    },

    subscribe(handlers) {
      subscribers.add(handlers);
      return () => subscribers.delete(handlers);
    },

    seedShared(seed) {
      joinable.set(seed.sharedUri, { ...seed, uuid: seed.id, tables: {} });
    },

    removeRemotely(id) {
      if (!datasets.delete(id)) return;
      emit((h) => h.onRemoved?.(id));
    },
  };
}

export interface InMemoryAgentOptions {
  id?: string;
  password?: string;
  /** Start locked (default) or already unlocked. */
  unlocked?: boolean;
  /** Start with no agent at all (first-run flow). */
  hasAgent?: boolean;
}

export function createInMemoryAgentSession(opts: InMemoryAgentOptions = {}): AgentSessionPort {
  const id = opts.id ?? 'did:test:me';
  let password = opts.password ?? 'password';
  let hasAgent = opts.hasAgent ?? true;
  let unlocked = opts.unlocked ?? false;
  // A session already open when the port was made was not begun here, so there is nothing to end.
  let signedInHere = false;

  return {
    status() {
      return Promise.resolve({ hasAgent, unlocked });
    },

    /**
     * Creating an identity takes over the password from that point on, so a test can sign up with
     * one password and then sign in with it — the same lifecycle a real agent has. Refusing when one
     * already exists mirrors a real backend, where signing up over a live identity is a caller error
     * rather than a silent key replacement.
     */
    signUp(credentials) {
      if (hasAgent) return Promise.reject(new AgentExistsError());
      password = credentials.password;
      hasAgent = true;
      unlocked = true;
      signedInHere = true;
      return Promise.resolve();
    },

    signIn(credentials) {
      if (credentials.password !== password) return Promise.reject(new Error('invalid password'));
      unlocked = true;
      signedInHere = true;
      return Promise.resolve();
    },

    signOut() {
      if (!signedInHere) return Promise.resolve(false);
      unlocked = false;
      signedInHere = false;
      return Promise.resolve(true);
    },

    me() {
      if (!unlocked) return Promise.reject(new Error('agent is locked'));
      return Promise.resolve({ id, did: id } as AgentIdentity);
    },
  };
}

// ─── Schema + profile ports, and the full bundle ──────────────────────────────

/**
 * The in-memory schema port. Installs are no-ops because rows need no schema written ahead of
 * them — the shape of a table is whatever its manifest says, resolved at query time. Presence
 * checks answer "core schema installed" so the shell treats every dataset as a WE space.
 *
 * `declare` is the part that carries weight: it compiles a module's manifest into row-backed
 * entities and registers them by name, which is the same contract the production port fulfils by
 * compiling that manifest into its own model classes. A module declaring an entity gets a working
 * one here without knowing either backend exists.
 */
export function createInMemorySchemaPort(runtime: EntityRuntime): SchemaPort {
  // Declared hint defaults by entity, captured at declare time; customizations by dataset+entity.
  // Same observable contract as the production port: reads answer the declared hints until a set()
  // marks them customized, and reset() returns to the declared ones.
  const declaredHints = new Map<string, { classHint?: string; propHints: Record<string, string> }>();
  const customized = new Map<string, { classHint?: string; propHints: Record<string, string> }>();
  const key = (dataset: unknown, entity: string) =>
    `${(dataset as { id?: string } | undefined)?.id ?? 'default'}::${entity}`;

  const seedDeclaredHints = (manifest: Parameters<SchemaPort['declare']>[0]) => {
    for (const [name, entity] of Object.entries(manifest.entities)) {
      const propHints: Record<string, string> = {};
      // Keyed by property name, as the port says.
      for (const [property, spec] of Object.entries(entity.properties)) {
        if (spec.interpretationHint) propHints[property] = spec.interpretationHint;
      }
      declaredHints.set(name, {
        ...(entity.interpretationHint ? { classHint: entity.interpretationHint } : {}),
        propHints,
      });
    }
  };

  return {
    installRoot: async () => {},
    installSpace: async () => {},
    installModules: async () => {},
    // Nothing to bring up to date: entities here are compiled from the manifest this build ships,
    // so a stored shape can never predate the declared one.
    refreshSpace: () => Promise.resolve([]),
    ensure: async () => {},
    // The default store: the manifest kept as a document on a `Shape` record, which is all a
    // backend with no schema language of its own has to keep it in.
    shapes: createJsonShapeStore(async () => {}),
    hasCoreSchema: () => Promise.resolve(true),
    hasAnySchema: () => Promise.resolve(true),
    foreignSchemas: () => Promise.resolve([]),
    foreignEntries: () => Promise.resolve([]),
    declare: (manifest) => {
      seedDeclaredHints(manifest);
      const compiled = compileEntities(manifest, runtime);
      for (const [name, cls] of Object.entries(compiled)) registerEntity(name, cls as never);
      return compiled;
    },

    /*
      Rows here are keyed by entity and property name, so nothing reads a predicate. The projection
      leaves out a field with none, though, and a module declares none: named by the Records spec's
      rule, as every backend names them, or a Poll would say it has no fields.
    */
    entries: (manifest, opts) => manifestEntries(withIris(manifest, opts), { parents: CORE_MANIFEST }),

    declareInDataset(dataset, manifest) {
      /*
        For this dataset alone, as every backend keeps a space's models. Rows here are found by
        entity name whatever registers them, so a global declare would answer every read just as
        well, and it did, until it hid that the app wrote a space's records through a lookup only a
        global class satisfies: every write here worked and every one on a real backend failed.
      */
      const uuid = (dataset as { uuid?: string } | null)?.uuid;
      if (!uuid) throw new Error('declareInDataset: the dataset handle names no dataset');
      seedDeclaredHints(manifest);
      const compiled = compileEntities(manifest, runtime);
      mergeDynamicEntities(uuid, compiled as never);
      return compiled;
    },

    interpretationHints(dataset, entity) {
      const declared = declaredHints.get(entity);
      if (!declared) return Promise.resolve(null);
      const custom = customized.get(key(dataset, entity));
      return Promise.resolve(
        custom
          ? {
              ...(custom.classHint !== undefined ? { classHint: custom.classHint } : {}),
              propHints: custom.propHints,
              customized: true,
            }
          : {
              ...(declared.classHint !== undefined ? { classHint: declared.classHint } : {}),
              propHints: { ...declared.propHints },
              customized: false,
            },
      );
    },

    setInterpretationHints(dataset, entity, hints) {
      const declared = declaredHints.get(entity);
      if (!declared) return Promise.reject(new Error(`setInterpretationHints: no declared entity "${entity}"`));
      const k = key(dataset, entity);
      const current = customized.get(k) ?? {
        ...(declared.classHint !== undefined ? { classHint: declared.classHint } : {}),
        propHints: { ...declared.propHints },
      };
      if (hints.classHint !== undefined) {
        if (hints.classHint) current.classHint = hints.classHint;
        else delete current.classHint;
      }
      for (const [name, hint] of Object.entries(hints.propHints ?? {})) {
        if (hint) current.propHints[name] = hint;
        else delete current.propHints[name];
      }
      customized.set(k, current);
      return Promise.resolve();
    },

    resetInterpretationHints(dataset, entity) {
      customized.delete(key(dataset, entity));
      return Promise.resolve();
    },
  };
}

/**
 * Map-backed profile directory; uploads echo a retrievable inmemory URL.
 *
 * `seed` pre-populates other agents' profiles — the one thing `publish` cannot do, since it writes
 * only `ctx.selfId()`'s record, as the real directory does. Without it every peer resolves to a
 * blank, and a feed, a member list or a presence roster renders as a column of identical
 * initial-less avatars: structurally correct and visually useless. Anything rendering more than one
 * person needs this, which is most of what WE renders.
 */
export function createInMemoryProfileDirectory(
  ctx: BackendPortsContext,
  seed: readonly AgentProfileSummary[] = [],
): ProfileDirectoryPort {
  const profiles = new Map<string, AgentProfileSummary>(seed.map((p) => [p.did, p]));
  let uploadCounter = 0;

  const blank = (did: string): AgentProfileSummary => ({ did, firstName: '', lastName: '', handle: '', bio: '' });

  return {
    get(id) {
      return Promise.resolve(profiles.get(id) ?? blank(id));
    },
    publish(fields) {
      const id = ctx.selfId();
      if (!id) return Promise.reject(new Error('publish: no authenticated agent'));
      const current = profiles.get(id) ?? blank(id);
      const next = { ...current };
      if ('firstName' in fields) next.firstName = fields.firstName ?? '';
      if ('lastName' in fields) next.lastName = fields.lastName ?? '';
      if ('handle' in fields) next.handle = fields.handle ?? '';
      if ('bio' in fields) next.bio = fields.bio ?? '';
      if ('avatarUrl' in fields) next.avatar = fields.avatarUrl;
      if ('coverImageUrl' in fields) next.coverImage = fields.coverImageUrl;
      if ('location' in fields) next.location = fields.location ?? undefined;
      profiles.set(id, next);
      return Promise.resolve();
    },
    uploadFile() {
      return Promise.resolve(`inmemory://file-${++uploadCounter}`);
    },
  };
}

export interface InMemoryBackendPortsOptions {
  agent?: InMemoryAgentOptions;
  /**
   * The clock the workflow port's times are read from, in milliseconds since the epoch. Absent, a
   * tick (1, 2, 3…): two writes still have an order, and what a test records is the same every run.
   * A demo host that shows when a move was asked for gives it the wall clock.
   */
  clock?: () => number;
  datasets?: InMemoryDatasetSeed[];
  /**
   * The entity vocabulary to compile and register on connect. Defaults to the host's own core
   * manifest, which is what makes `Space.findAll(...)` work in a test with no executor running.
   */
  entities?: EntityManifest | null;
  /**
   * Other agents' published profiles, by DID. See {@link createInMemoryProfileDirectory} — the
   * directory can only publish the *self* profile, so peers have no other way to exist.
   */
  profiles?: readonly AgentProfileSummary[];
  /**
   * Peers to report as present, and what they are doing.
   *
   * The ephemeral bus carries one agent — this process — so presence is otherwise always a roster
   * of one. `presence.onlineHere` is read directly by templates (the channel header in the
   * Discord-shaped template, for one), and a roster showing only yourself is the same failure as a
   * feed of one author: it renders, and shows nothing about how the design holds up.
   *
   * These beat on the same channel a real peer's heartbeat uses, so nothing about the store is
   * special-cased — see {@link startSeededPresence} for why they have to keep beating.
   */
  presence?: readonly SeededPeer[];
  /**
   * Offer the `hosting` port: this device's listing in the hosting index, kept in memory (see
   * {@link createInMemoryHostingPort}). Off unless asked, like the other optional ports a backend
   * may leave out: with it on, Settings offers "Earn with it", which a test that never asked for a
   * listing should not find. `true` starts with nothing listed; an object may start with a listing.
   */
  hosting?: boolean | InMemoryHostingOptions;
  /**
   * The letter network this backend's letterbox is on. Give several backends the same one and their
   * people can message each other; absent, the backend has a network of its own, where only letters
   * handed in with `deliver` arrive.
   */
  letters?: InMemoryLetterNetwork;
}

/**
 * A peer to announce on the ephemeral bus — a {@link PresenceState} without the two fields the
 * heartbeat owns (`agentId` comes from `did`, `updatedAt` is stamped on every beat).
 *
 * `focus` is what decides whether a peer shows up at all: `presence.online` filters on
 * `focus.datasetUri` and `onlineHere` further filters on `focus.path`. A seeded peer with no focus
 * is present in the abstract and visible nowhere.
 */
export interface SeededPeer extends Omit<PresenceState, 'agentId' | 'updatedAt'> {
  did: string;
}

/**
 * Beat seeded peers onto a dataset's presence channel until every scope over it is disposed.
 *
 * Repeating rather than announcing once, for two reasons. Presence is self-healing by design —
 * `derivePeers` ages every state out on a TTL — so a single delivery would show a roster that
 * empties itself a few seconds later, and a screenshot would then depend on when it was taken. And
 * a subscriber that has not attached yet receives nothing, so a one-shot at connect races the
 * store's own setup.
 *
 * Refcounted per dataset because a leaked interval keeps a vitest run alive forever, which is a
 * worse failure than the one this exists to fix.
 */
function startSeededPresence(bus: InMemoryBus, dataset: unknown, peers: readonly SeededPeer[]): () => void {
  // Keyed by bus *and* dataset. `keyFor` counts from zero per bus, so the first dataset of every
  // bundle is `ds-0` — a registry keyed on that alone has two independent backends sharing an entry,
  // and the second one silently never beats. Found by the tests below running in sequence.
  const beats = seededPresence.get(bus) ?? new Map<string, PresenceBeat>();
  seededPresence.set(bus, beats);

  const key = bus.keyFor(dataset);
  const existing = beats.get(key);
  if (existing) {
    existing.refs += 1;
    return () => release(beats, key);
  }

  /*
    Each beat in the envelope a real peer's heartbeat sends (`{ v: 1, state, client }`), from a client
    of its own. A bare state is what a presence source drops as malformed, so a seeded roster showed
    nobody however long it beat.
  */
  const beat = () => {
    for (const { did, ...state } of peers) {
      const message = {
        v: 1,
        client: 'seeded',
        state: { ...state, agentId: did, updatedAt: Date.now() } satisfies PresenceState,
      };
      bus.deliver(key, 'presence', did, message);
    }
  };

  // Faster than the app's own 5s DEFAULT_HEARTBEAT_INTERVAL, deliberately. That interval is tuned
  // for the cost of a broadcast over a real network; there is no network here, and what matters
  // instead is how long after load a screenshot has to wait for the roster to fill. A subscriber
  // always attaches *after* the scope it subscribes through is created, so the first beat cannot be
  // synchronous — one second is the ceiling on that gap, and still far inside the 15s idle
  // threshold, so a seeded peer reads `online` in every render.
  const timer = setInterval(beat, 1_000);
  beats.set(key, { refs: 1, timer });
  // Harmless for a subscriber that is somehow already attached, and free otherwise.
  beat();
  return () => release(beats, key);
}

interface PresenceBeat {
  refs: number;
  timer: ReturnType<typeof setInterval>;
}

/** Weak on the bus so a discarded bundle takes its beats with it. */
const seededPresence = new WeakMap<InMemoryBus, Map<string, PresenceBeat>>();

function release(beats: Map<string, PresenceBeat>, key: string): void {
  const entry = beats.get(key);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs > 0) return;
  clearInterval(entry.timer);
  beats.delete(key);
}

/**
 * The complete in-memory backend — what a test (or a backend-less demo host) returns from
 * `BackendConnector.ports()`.
 *
 * Connecting registers the core entities, which is when `Space`, `AgentSettings` and the rest
 * resolve to something that works. That mirrors the production connector: entities exist because a
 * backend supplied them, never because a module was imported.
 *
 * The data plane is real, not stubbed: `dataBindings` exposes the same binding surface the
 * production adapter does ($getEntity, $queryAdapter, model mutations, $identities, $ephemeral), backed by the
 * row-backed entities and the shared query engine, and `ephemeral` is the shared in-process bus.
 * That is what makes this bundle a conformance surface rather than a boot-only stub — a suite
 * running against these ports can exercise queries and mutations, not just lifecycle.
 *
 * Beside the ports, `holdReads()` is for tests alone: from the call, no read of records answers
 * until the function it returns is called. Writes still land, and the reads waiting then answer
 * with what the writes left.
 */
export function createInMemoryBackendPorts(
  ctx: BackendPortsContext,
  opts: InMemoryBackendPortsOptions = {},
): BackendPorts & { lifecycle: InMemoryLifecycle; holdReads: () => () => void } {
  const lifecycle = createInMemoryLifecycle(opts.datasets);
  /*
    The reads a test is holding back, while it holds them: every read of records waits on this until
    the test lets go. For a test that asks what the host shows before the backend has answered
    anything — an operation drawn from what is already on screen, a space drawn from the row its list
    holds. Nothing outside a test holds reads.
  */
  let held: Promise<void> | undefined;
  const holdReads = (): (() => void) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    held = gate;
    return () => {
      if (held === gate) held = undefined;
      release();
    };
  };
  const runtime: EntityRuntime = { selfId: () => ctx.selfId(), readGate: () => held };
  const schemas = createInMemorySchemaPort(runtime);

  const manifest = opts.entities === undefined ? CORE_MANIFEST : opts.entities;
  if (manifest) schemas.declare(manifest, { moduleId: 'core' });

  // Batching, registered beside the entities it batches: a write group is staged and made at its
  // end, all of it or none. See `runInMemoryTransaction`.
  registerTransactionRunner(runInMemoryTransaction);

  // File-format fields keep their content inline: the "address" a store hands back is the data
  // URI itself, which the resolve pass recognises as already-renderable and leaves alone. Nothing
  // is stored out-of-band because there is no out-of-band here — the honest in-memory answer.
  registerFileStore({
    store: (_dataset, file) => Promise.resolve(`data:${file.file_type};base64,${file.data_base64}`),
    fetch: (_dataset, address) => {
      const match = /^data:([^;]+);base64,(.*)$/.exec(address);
      return Promise.resolve(match ? { file_type: match[1], data_base64: match[2] } : null);
    },
  });

  // One bus per bundle; the per-agent port is constructed lazily so the agent id is read after
  // the session unlocks (mirrors the production port's lazy selfId).
  const bus = new InMemoryBus();
  const ephemeral: EphemeralPort = (dataset) => {
    const scope = createInMemoryEphemeralPort(bus, ctx.selfId() ?? 'did:inmemory:anonymous')(dataset);
    if (!scope || !opts.presence?.length) return scope;

    // Seeded peers beat for as long as somebody is listening to this dataset, and the scope's own
    // dispose is the only signal for that — hence the wrap rather than starting them at connect.
    const stop = startSeededPresence(bus, dataset, opts.presence);
    return {
      ...scope,
      dispose() {
        stop();
        scope.dispose();
      },
    };
  };

  const mutationDataset = (deps: DataBindingDeps, opts?: Record<string, unknown>): unknown => {
    const explicit = opts?.dataset as { handle?: unknown } | undefined;
    if (explicit && typeof explicit === 'object' && 'handle' in explicit) return explicit.handle;
    return deps.currentDataset();
  };

  // Nothing here races a dispose against a subscribe, so a question nobody holds is let go at once.
  const livePool = createLivePool({
    releaseGraceMs: 0,
    // A dataset's handle is its table store, one object for as long as the dataset exists.
    datasetKey: (handle) => (handle !== null && typeof handle === 'object' ? handle : String(handle)),
    timers: ctx.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as never),
    },
  });

  /**
   * A class as the renderer reads it: its live reads through the pool, so a template asking what a
   * store asks shares the store's subscription, and its views frozen as they leave, in a development
   * build. Everything else — `findAll`, the writes — is the class's own. One per class and name, so a
   * lookup answers with the same object.
   */
  const rendererEntities = new WeakMap<object, unknown>();
  const forRenderer = <C>(cls: C, name: string): C => {
    if (!cls || (typeof cls !== 'object' && typeof cls !== 'function')) return cls;
    const held = rendererEntities.get(cls);
    if (held) return held as C;
    const query = (dataset: unknown, options: QueryOptions) =>
      frozenInDev(livePool.query(cls as unknown as LiveSource<unknown>, [name], dataset, options));
    const handle = new Proxy(cls, {
      get: (target, property, receiver) =>
        property === 'query' ? query : (Reflect.get(target, property, receiver) as unknown),
    });
    rendererEntities.set(cls, handle);
    return handle;
  };

  return {
    livePool,
    holdReads,
    agentSession: createInMemoryAgentSession(opts.agent),
    lifecycle,
    schemas,
    profiles: createInMemoryProfileDirectory(ctx, opts.profiles),
    workflows: createInMemoryWorkflowPort(ctx.selfId, opts.clock),
    enforcesSpaceRules: true,
    /*
      A key made for the session and kept in memory with everything else here: what this backend
      exports is signed, so an install elsewhere reads it as signed by this key. A real backend keeps
      its key where its identity is kept.
    */
    signer: createInMemorySigner(),
    references: createInMemoryReferencePort(CORE_MANIFEST),
    ...(opts.hosting ? { hosting: createInMemoryHostingPort(opts.hosting === true ? {} : opts.hosting) } : {}),
    letterbox: (opts.letters ?? createInMemoryLetterNetwork()).port(ctx.selfId),
    ephemeral,
    dataBindings: (deps) => ({
      $currentDataset: deps.currentDataset,
      // @we/entities' EntityClass and the contract's EntityClass<unknown> are structurally
      // compatible but declared separately; the cast bridges the two declarations.
      $getEntity: (name) =>
        forRenderer(getEntity(name), name) as unknown as ReturnType<NonNullable<RendererDataBindings['$getEntity']>>,
      $getEntityForDataset: (name, dataset) =>
        forRenderer(getEntityForDataset(name, dataset), name) as ReturnType<
          NonNullable<RendererDataBindings['$getEntityForDataset']>
        >,
      $queryAdapter: inMemoryQueryAdapter,
      $identities: {
        get: (id) => (deps.profileFor ? deps.profileFor(id) : deps.profiles().find((p) => p.did === id)),
        fetch: (id) => void deps.fetchProfile(id),
      },
      $ephemeral: deps.ephemeral,
      model: {
        async create(model, data, mutationOpts) {
          const dataset = mutationDataset(deps, mutationOpts);
          const cls = getEntity(model, dataset) as unknown as {
            create(dataset: unknown, data?: Record<string, unknown>): Promise<{ id: string }>;
          };
          return cls.create(dataset, data);
        },
        async update(model, id, data, mutationOpts) {
          const dataset = mutationDataset(deps, mutationOpts);
          const cls = getEntity(model, dataset) as unknown as {
            update(dataset: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
          };
          return cls.update(dataset, id, data);
        },
        async delete(model, id, mutationOpts) {
          const dataset = mutationDataset(deps, mutationOpts);
          const cls = getEntity(model, dataset) as unknown as {
            findOne(dataset: unknown, query?: Record<string, unknown>): Promise<{ delete(): Promise<void> } | null>;
          };
          const instance = await cls.findOne(dataset, { where: { id } });
          await instance?.delete();
        },
      },
    }),
  };
}

/**
 * A signer over an Ed25519 key made the first time it is asked to sign and held for the bundle's
 * life. Web Crypto alone, as any host checking the signature uses.
 */
export function createInMemorySigner(): SignerPort {
  let pair: Promise<{ key: string; privateKey: CryptoKey }> | undefined;
  const keyPair = () =>
    (pair ??= (async () => {
      const made = await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
      const raw = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', made.publicKey));
      return { key: didKeyFromPublicKey(raw), privateKey: made.privateKey };
    })());
  return {
    async sign(bytes) {
      const { key, privateKey } = await keyPair();
      const signature = new Uint8Array(
        await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, privateKey, new Uint8Array(bytes)),
      );
      return { key, signature };
    },
  };
}

/** The manifest with every field's predicate said: its own, or the one its declarer's namespace gives it. */
function withIris(manifest: EntityManifest, opts: { moduleId: string; namespace?: string }): EntityManifest {
  const iriOpts = {
    fallback: opts.namespace ?? moduleNamespace(opts.moduleId),
    external: () => ({ manifest: CORE_MANIFEST, fallback: CORE_RECORD_NAMESPACE }),
  };
  const named = <T extends { predicate?: string }>(entity: string, fields: Record<string, T>): Record<string, T> =>
    Object.fromEntries(
      Object.entries(fields).map(([name, spec]) => [
        name,
        { ...spec, predicate: spec.predicate ?? fieldIri(manifest, entity, name, iriOpts, false) },
      ]),
    );
  return {
    ...manifest,
    entities: Object.fromEntries(
      Object.entries(manifest.entities).map(([name, entity]) => [
        name,
        { ...entity, properties: named(name, entity.properties), relations: named(name, entity.relations) },
      ]),
    ),
  };
}
