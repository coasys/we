/**
 * The lifecycle half of the backend over an ad4m-spec home scope — and the ports bundle.
 *
 * A dataset is a scope the agent holds. The home says everything the lifecycle needs:
 *
 * - `ASK /SCOPE` lists every scope as `SCOPE(ADDRESS, LOCAL, ?SHARED, ?NAME, ?STATE)`. A dataset's
 *   id is the last path segment of its `LOCAL` address (on AD4M the perspective uuid, as the AD4M
 *   backend's ids): it never changes — publishing does not rename a space — and it is safe in a
 *   route (`/space/<id>`), which the full address is not.
 * - `create` = `EMIT CREATE(SCOPE(NAME, LOCAL))` — a scope on this node only, as the AD4M backend's
 *   `perspective.add`.
 * - `publish` = `EMIT PUBLISH(ADDRESS, ?LANGUAGE)` → the shared address.
 * - `join` = `EMIT JOIN(ADDRESS)`, `remove` = `EMIT LEAVE(ADDRESS)`.
 * - `members` = the `MEMBER` children of the scope's `/SCOPE` instance.
 * - `subscribe` = a `LIVE` ask on `/SCOPE`, its answers diffed.
 *
 * Nothing is kept here but the handles (each dataset's scope + read cache) — the list is the home's.
 */
import { handleOf, isRefusal, matchList, receiptIds, type Scope, t, type Tree } from '@ad4m-spec/core';
import type {
  BackendPorts,
  BackendPortsContext,
  DataBindingDeps,
  DatasetChangeHandlers,
  DatasetLifecyclePort,
  DatasetRef,
  EntityManifest,
  EphemeralPort,
  RendererDataBindings,
} from '@we/backend-shared';
import { createLivePool, frozenInDev, type LiveSource } from '@we/backend-shared';
import { getEntity, getEntityForDataset, registerFileStore, registerTransactionRunner } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { type QueryOptions } from '@we/query';

import { createScopeCan, type ScopeCan } from './can';
import { type EntityRuntime } from './entities';
import { createScopeEphemeralPort } from './ephemeral';
import { createScopeAgentSession, createScopeProfileDirectory, fetchFile, storeFile } from './home';
import { scopeQueryAdapter } from './queryAdapter';
import { createScopeReferencePort } from './references';
import { createScopeSchemaPort } from './schemaPort';
import { makeScopeTransactionRunner, type ScopeDataset, type SpecRegistry } from './scopeData';
import { createScopeWorkflowPort } from './workflows';

export interface ScopeBackendOptions {
  /** The agent's home scope: /ME, /SCOPE, /PROFILE, CREATE(SCOPE), PUBLISH, JOIN, LEAVE, RESOLVE. */
  home: Scope;
  /** The dataset scope behind a home address (a `LOCAL` or a shared `ADDRESS`). */
  scopeFor: (address: string) => Scope | undefined | Promise<Scope | undefined>;
  /** The language files are stored in (`RESOLVE PUT` KIND). Default `mem`. */
  fileLanguage?: string;
  /** Extra entities to declare beside the core manifest at connect. */
  entities?: EntityManifest | null;
  /** Hand reads' value tests to the scope (default true). */
  pushDown?: boolean;
}

/** One `/SCOPE` instance, read. */
interface HomeScopeEntry {
  local: string;
  address: string;
  shared: boolean;
  name?: string;
  state?: string;
  members: string[];
}

const SCOPE_PATTERN = '/SCOPE(<a:ADDRESS>|<l:LOCAL>|<s:SHARED>|<n:NAME>|<st:STATE>|.)*';

function readScopeMatch(match: Tree): HomeScopeEntry | undefined {
  const caps = new Map<string, Tree[]>();
  for (const c of match.children ?? []) caps.set(c.symbol, [...(caps.get(c.symbol) ?? []), ...(c.children ?? [])]);
  const first = (cap: string) => caps.get(cap)?.[0];
  const local = first('l')?.value;
  const address = first('a')?.value;
  if (typeof local !== 'string' || typeof address !== 'string') return undefined;
  const name = first('n')?.value;
  const state = first('st')?.value;
  const members = (caps.get('m') ?? []).map((m) => m.value).filter((v): v is string => typeof v === 'string');
  return {
    local,
    address,
    shared: caps.has('s') && (caps.get('s')?.length ?? 0) > 0,
    ...(typeof name === 'string' ? { name } : {}),
    ...(typeof state === 'string' ? { state } : {}),
    members,
  };
}

/** A scope's sync STATE as the shell's — the AD4M backend's table (`lifecycleAdapter.ts`). */
const SYNC_STATE: Record<string, NonNullable<DatasetRef['syncState']>> = {
  PRIVATE: 'local',
  NEIGHBOURHOOD_CREATION_INITIATED: 'creating',
  NEIGHBOURHOOD_JOIN_INITIATED: 'joining',
  LINK_LANGUAGE_FAILED_TO_INSTALL: 'failed',
  LINK_LANGUAGE_INSTALLED_BUT_NOT_SYNCED: 'syncing',
  SYNCED: 'synced',
};

/** No STATE (memory-scope): a local scope is local, a shared one synced. Unknown: still syncing. */
function syncStateOf(state: string | undefined, shared: boolean): DatasetRef['syncState'] {
  if (state === undefined) return shared ? 'synced' : 'local';
  return SYNC_STATE[state] ?? 'syncing';
}

/**
 * The executor's own bookkeeping perspectives ("Agent perspective …") are not user datasets — the
 * AD4M backend hides them by the same rule.
 */
/** The dataset id for a LOCAL address: its last path segment. */
const idOf = (local: string) => local.slice(local.lastIndexOf('/') + 1) || local;

const isBookkeeping = (name: string | undefined) => !!name?.toLowerCase().startsWith('agent perspective');

const refusalText = (answer: Tree) => JSON.stringify(answer.children);

/** Datasets as the home lists them; each handle a {@link ScopeDataset} keyed by its LOCAL address. */
export function createScopeLifecycle(opts: ScopeBackendOptions): DatasetLifecyclePort & { scopesNow(): Scope[] } {
  const handles = new Map<string, ScopeDataset>();
  const { home } = opts;

  const askScopes = async (pattern = SCOPE_PATTERN): Promise<HomeScopeEntry[]> => {
    const answer = await home.send(t('ASK', undefined, t('PATTERN', pattern)));
    if (isRefusal(answer)) throw new Error(`/SCOPE: ${refusalText(answer)}`);
    return matchList(answer)
      .map(readScopeMatch)
      .filter((e): e is HomeScopeEntry => e !== undefined && !isBookkeeping(e.name));
  };

  const toRef = async (entry: HomeScopeEntry): Promise<DatasetRef | undefined> => {
    const id = idOf(entry.local);
    let handle = handles.get(id);
    if (!handle) {
      const scope = await opts.scopeFor(entry.local);
      if (!scope) return undefined;
      // A concurrent first call may have created the handle while scopeFor() was pending; keep one handle per dataset.
      handle = handles.get(id);
      if (!handle) {
        handle = { id, uuid: id, scope, cache: { epoch: 0 }, listeners: new Set() };
        handles.set(id, handle);
      }
    }
    // The handle is the dataset's identity for the entity layer; its name and shared address follow the home.
    if (entry.name !== undefined) handle.name = entry.name;
    if (entry.shared) handle.sharedUri = entry.address;
    const syncState = syncStateOf(entry.state, entry.shared);
    return {
      id,
      name: entry.name ?? id,
      ...(entry.shared ? { sharedUri: entry.address, sharedId: entry.address.replace(/^[a-z0-9+.-]+:\/\//, '') } : {}),
      ...(syncState ? { syncState } : {}),
      handle,
    };
  };

  const refsOf = async (entries: HomeScopeEntry[]) =>
    (await Promise.all(entries.map(toRef))).filter((r): r is DatasetRef => r !== undefined);

  /** The scope a dataset id, a LOCAL or a shared address names. */
  const byAddress = async (address: string) =>
    (await askScopes()).find((e) => idOf(e.local) === address || e.local === address || e.address === address);
  /** The home's address for a dataset id (LEAVE/PUBLISH take addresses). */
  const addressOf = async (id: string) => (await byAddress(id))?.local ?? id;

  return {
    /** The scopes of the datasets opened so far (what `can` asks CAN of). */
    scopesNow: () => [...handles.values()].map((h) => h.scope),
    sharedIdOf: (uri) => uri.replace(/^[a-z0-9+.-]+:\/\//, ''),

    async list() {
      return refsOf(await askScopes());
    },

    async get(id) {
      const entry = await byAddress(id);
      return entry ? ((await toRef(entry)) ?? null) : null;
    },

    async create(name) {
      const answer = await home.send(
        t('EMIT', undefined, t('CREATE', undefined, t('SCOPE', undefined, t('NAME', name), t('LOCAL')))),
      );
      if (isRefusal(answer)) throw new Error(`create: the home refused — ${refusalText(answer)}`);
      const local = receiptIds(answer)[0];
      const entry = (await byAddress(local)) ?? { local, address: local, shared: false, name, members: [] };
      const ref = await toRef(entry);
      if (!ref) throw new Error(`create: made ${local} but scopeFor cannot reach it`);
      return ref;
    },

    async remove(id) {
      const answer = await home.send(t('EMIT', undefined, t('LEAVE', undefined, t('ADDRESS', await addressOf(id)))));
      if (isRefusal(answer)) throw new Error(`remove: the home refused — ${refusalText(answer)}`);
      handles.delete(id);
    },

    /** `sharing` is a link-language template (`LANGUAGE`); without it the home picks one. */
    async publish(id: string, publishOptions?: { sharing?: string; server?: string }) {
      const answer = await home.send(
        t(
          'EMIT',
          undefined,
          t(
            'PUBLISH',
            undefined,
            t('ADDRESS', await addressOf(id)),
            ...(publishOptions?.sharing ? [t('LANGUAGE', publishOptions.sharing)] : []),
          ),
        ),
      );
      if (isRefusal(answer)) throw new Error(`publish: the home refused — ${refusalText(answer)}`);
      const uri = receiptIds(answer)[0];
      const handle = handles.get(id);
      if (handle) handle.sharedUri = uri;
      return { uri, sharedId: uri.replace(/^[a-z0-9+.-]+:\/\//, '') };
    },

    async join(idOrUri) {
      const uri = idOrUri.includes('://') ? idOrUri : `neighbourhood://${idOrUri}`;
      const answer = await home.send(t('EMIT', undefined, t('JOIN', undefined, t('ADDRESS', uri))));
      if (isRefusal(answer)) throw new Error(`join: the home refused — ${refusalText(answer)}`);
      const entry = await byAddress(uri);
      const ref = entry && (await toRef(entry));
      if (!ref) throw new Error(`join: joined ${uri} but the home does not list it`);
      return ref;
    },

    async members(id) {
      // A pattern's children are a sequence, so the scope is picked by its LOCAL after the match.
      const answer = await home.send(t('ASK', undefined, t('PATTERN', '/SCOPE(<a:ADDRESS>|<l:LOCAL>|<m:MEMBER>|.)*')));
      if (isRefusal(answer)) throw new Error(`members: ${refusalText(answer)}`);
      return matchList(answer)
        .map(readScopeMatch)
        .filter((e) => !!e && (idOf(e.local) === id || e.local === id || e.address === id))
        .flatMap((e) => e?.members ?? []);
    },

    subscribe(handlers: DatasetChangeHandlers) {
      let previous: Map<string, DatasetRef> | undefined;
      let released = false;
      let unsub: (() => void) | undefined;
      let handle: string | undefined;
      const compare = async (entries: HomeScopeEntry[]) => {
        const now = new Map((await refsOf(entries)).map((r) => [r.id, r]));
        const before = previous;
        previous = now;
        if (!before || released) return;
        for (const id of before.keys()) if (!now.has(id)) handlers.onRemoved?.(id);
        for (const [id, ref] of now) {
          const was = before.get(id);
          if (!was) handlers.onAdded?.(ref);
          else if (was.name !== ref.name || was.sharedUri !== ref.sharedUri || was.syncState !== ref.syncState) {
            handlers.onUpdated?.(ref);
          }
        }
      };
      void (async () => {
        const answer = await home.send(t('ASK', undefined, t('PATTERN', SCOPE_PATTERN), t('LIVE')));
        if (isRefusal(answer) || released) return;
        handle = handleOf(answer);
        await compare(
          matchList(answer)
            .map(readScopeMatch)
            .filter((e): e is HomeScopeEntry => !!e && !isBookkeeping(e.name)),
        );
        if (handle === undefined) return;
        unsub = home.on(handle, (pushed) => {
          void compare(
            matchList(pushed)
              .map(readScopeMatch)
              .filter((e): e is HomeScopeEntry => !!e && !isBookkeeping(e.name)),
          );
        });
      })();
      return () => {
        released = true;
        unsub?.();
        if (handle !== undefined) void home.send(t('CANCEL', undefined, t('HANDLE', handle)));
      };
    },
  };
}

/**
 * The complete scope backend — the ports bundle a host (or the conformance harness) is handed.
 *
 * `dataBindings`, `livePool`, and the renderer-facing entity surface mirror the in-memory bundle;
 * `schemas`, `ephemeral`, `references`, `agentSession` (home `/ME`) and `profiles` (home
 * `/PROFILE`, `RESOLVE`) are this backend's own.
 */
export function createScopeBackendPorts(
  ctx: BackendPortsContext,
  opts: ScopeBackendOptions,
): BackendPorts & {
  lifecycle: DatasetLifecyclePort;
  registry: SpecRegistry;
  /** The scopes' own answer to "what may this agent do on this record" (CAN). */
  can: ScopeCan;
  holdReads: () => () => void;
  /** Turn read push-down on or off (tests compare the two answers). */
  setPushDown: (on: boolean) => void;
} {
  const lifecycle = createScopeLifecycle(opts);
  const registry: SpecRegistry = new Map();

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

  const runtime: EntityRuntime = {
    selfId: () => ctx.selfId(),
    readGate: () => held,
    registry,
    pushDown: opts.pushDown !== false,
  };
  const schemas = createScopeSchemaPort(runtime);

  const manifest = opts.entities === undefined ? CORE_MANIFEST : opts.entities;
  if (manifest) schemas.declare(manifest, { moduleId: 'core' });

  registerTransactionRunner(makeScopeTransactionRunner(registry));

  // Files go where the AD4M backend puts them: an expression in the file language, through the
  // home's RESOLVE (`PUT` to store, `GET` to read back).
  const fileLanguage = opts.fileLanguage ?? 'mem';
  registerFileStore({
    store: (_dataset, file) => storeFile(opts.home, fileLanguage, file),
    fetch: (_dataset, address) => fetchFile(opts.home, address),
  });

  const ephemeral: EphemeralPort = createScopeEphemeralPort();

  const mutationDataset = (deps: DataBindingDeps, mutationOpts?: Record<string, unknown>): unknown => {
    const explicit = mutationOpts?.dataset as { handle?: unknown } | undefined;
    if (explicit && typeof explicit === 'object' && 'handle' in explicit) return explicit.handle;
    return deps.currentDataset();
  };

  const livePool = createLivePool({
    releaseGraceMs: 0,
    datasetKey: (handle) => (handle !== null && typeof handle === 'object' ? handle : String(handle)),
    timers: ctx.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as never),
    },
  });

  const rendererEntities = new WeakMap<object, unknown>();
  const forRenderer = <C>(cls: C, name: string): C => {
    if (!cls || (typeof cls !== 'object' && typeof cls !== 'function')) return cls;
    const heldFor = rendererEntities.get(cls);
    if (heldFor) return heldFor as C;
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
    can: createScopeCan(() => lifecycle.scopesNow()),
    livePool,
    holdReads,
    registry,
    setPushDown: (on) => {
      runtime.pushDown = on;
    },
    agentSession: createScopeAgentSession(opts.home),
    lifecycle,
    schemas,
    profiles: createScopeProfileDirectory(opts.home, { fileLanguage }),
    workflows: createScopeWorkflowPort(() => ctx.selfId()),
    references: createScopeReferencePort(CORE_MANIFEST, registry),
    ephemeral,
    dataBindings: (deps) => ({
      $currentDataset: deps.currentDataset,
      $getEntity: (name) =>
        forRenderer(getEntity(name), name) as unknown as ReturnType<NonNullable<RendererDataBindings['$getEntity']>>,
      $getEntityForDataset: (name, dataset) =>
        forRenderer(getEntityForDataset(name, dataset), name) as ReturnType<
          NonNullable<RendererDataBindings['$getEntityForDataset']>
        >,
      $queryAdapter: scopeQueryAdapter,
      $identities: {
        get: (id) => (deps.profileFor ? deps.profileFor(id) : deps.profiles().find((p) => p.did === id)),
        fetch: (id) => void deps.fetchProfile(id),
      },
      $ephemeral: deps.ephemeral,
      model: {
        async create(model, data, mutationOpts) {
          const cls = getEntity(model) as unknown as {
            create(dataset: unknown, data?: Record<string, unknown>): Promise<{ id: string }>;
          };
          return cls.create(mutationDataset(deps, mutationOpts), data);
        },
        async update(model, id, data, mutationOpts) {
          const cls = getEntity(model) as unknown as {
            update(dataset: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
          };
          return cls.update(mutationDataset(deps, mutationOpts), id, data);
        },
        async delete(model, id, mutationOpts) {
          const cls = getEntity(model) as unknown as {
            findOne(dataset: unknown, query?: Record<string, unknown>): Promise<{ delete(): Promise<void> } | null>;
          };
          const instance = await cls.findOne(mutationDataset(deps, mutationOpts), { where: { id } });
          await instance?.delete();
        },
      },
    }),
  };
}
