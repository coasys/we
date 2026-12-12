/**
 * The lifecycle half of the backend over an ad4m-spec home scope — and the ports bundle.
 *
 * A dataset is a scope the agent holds. The home's vocabulary covers *shared* scopes only:
 * `ASK /SCOPE` lists joined neighbourhoods, `EMIT CREATE(SCOPE)` mints and joins one, `JOIN` /
 * `LEAVE` manage membership. A **local** dataset — the unshared one a personal space is — has no
 * signal: `CREATE(SCOPE)` always publishes, and `PUBLISH` on an existing scope is refused
 * not-supported by both implementations today. So `create` runs one of two honest paths:
 *
 * - `options.createLocal` — the host's own mechanism for a private scope (a `MemoryScope` on the
 *   memory lane; a perspective added without publish on the adapter lane). Not a workaround the
 *   backend hides: the port's options declare it, and MAPPING.md lists the `LOCAL` marker on
 *   `CREATE(SCOPE)` as the principled addition the spec needs.
 * - Otherwise `EMIT CREATE(SCOPE(NAME n))` — a dataset that is shared-addressable from its first
 *   moment, which is the *only* thing the home can be asked for.
 *
 * `publish(id)` answers the URI a shared entry already carries, and refuses for a local one: the
 * signals have nothing that shares an existing scope. `members` answers `[]` — membership is not a
 * signal-visible fact today (a `/SCOPE` instance carries ADDRESS and NAME only).
 */
import type {
  AgentProfileSummary,
  BackendPorts,
  BackendPortsContext,
  DataBindingDeps,
  DatasetChangeHandlers,
  DatasetLifecyclePort,
  DatasetRef,
  EphemeralPort,
  EntityManifest,
  RendererDataBindings,
} from '@we/backend-shared';
import { createLivePool, frozenInDev, type LiveSource } from '@we/backend-shared';
import {
  createInMemoryAgentSession,
  createInMemoryProfileDirectory,
  createInMemoryWorkflowPort,
} from '@we/backend-inmemory';
import { getEntity, getEntityForDataset, registerFileStore, registerTransactionRunner } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { type QueryOptions } from '@we/query';
import { get, handleOf, isRefusal, matchList, receiptIds, t, type Scope, type Tree } from '@ad4m-spec/core';

import { type EntityRuntime } from './entities';
import { createScopeEphemeralPort } from './ephemeral';
import { scopeQueryAdapter } from './queryAdapter';
import { createScopeReferencePort } from './references';
import { createScopeSchemaPort } from './schemaPort';
import { makeScopeTransactionRunner, type ScopeDataset, type SpecRegistry } from './scopeData';

export interface ScopeBackendOptions {
  /** The agent's home scope — the shared-scope directory. */
  home: Scope;
  /** Resolve a joined shared scope's address to its view (`home.neighbourhood`, or an adapter-side perspective lookup). */
  scopeFor: (address: string) => Scope | undefined | Promise<Scope | undefined>;
  /**
   * Mint a fresh *local* dataset scope — the home's vocabulary has none (see the file note).
   * Absent, `create` emits `CREATE(SCOPE)` and the dataset is a shared one.
   */
  createLocal?: (name: string) => Scope | Promise<Scope>;
  /** Refuse the local-vs-shared question differently: report a dataset's `sharedUri` only for
   *  scopes minted through `CREATE(SCOPE)`/`JOIN`. Default true — honesty over cosmetics. */
  agent?: Parameters<typeof createInMemoryAgentSession>[0];
  profiles?: readonly AgentProfileSummary[];
  /** Extra entities to declare beside the core manifest at connect. */
  entities?: EntityManifest | null;
}

interface LocalEntry {
  id: string;
  name: string;
  scope: Scope;
  sharedUri?: string;
  /** `sharedUri` the create minted — for `publish` to hand back rather than mint twice. */
  minted?: boolean;
}

let datasetCounter = 0;

/**
 * Datasets: locally-minted entries, plus whatever `ASK /SCOPE` answers for the shared side.
 * Every dataset's handle is a {@link ScopeDataset}: the scope is the store, and the hydration
 * cache + listener set ride on it.
 */
export function createScopeLifecycle(opts: ScopeBackendOptions): DatasetLifecyclePort {
  const locals = new Map<string, LocalEntry>();
  const handles = new Map<string, ScopeDataset>();
  const subscribers = new Set<DatasetChangeHandlers>();

  const handleFor = (id: string, name: string | undefined, scope: Scope, sharedUri?: string): ScopeDataset => {
    const existing = handles.get(id);
    if (existing) return existing;
    const handle: ScopeDataset = {
      id,
      uuid: id,
      ...(name !== undefined ? { name } : {}),
      ...(sharedUri !== undefined ? { sharedUri } : {}),
      scope,
      cache: { epoch: 0 },
      listeners: new Set(),
    };
    handles.set(id, handle);
    return handle;
  };

  const emit = (fn: (h: DatasetChangeHandlers) => void) => subscribers.forEach(fn);

  /** `ASK /SCOPE` → the shared entries, each resolved through `scopeFor`. */
  const sharedRefs = async (): Promise<{ address: string; name?: string; scope?: Scope }[]> => {
    const answer = await opts.home.send(t('ASK', undefined, t('PATTERN', '/SCOPE')));
    if (isRefusal(answer)) return [];
    const out: { address: string; name?: string; scope?: Scope }[] = [];
    for (const match of matchList(answer)) {
      const inst = match.children?.find((c) => c.symbol === 'INSTANCE');
      const scopeNode = inst ?? match;
      const address = get(scopeNode, 'ADDRESS') as string | undefined;
      if (!address) continue;
      const name = get(scopeNode, 'NAME') as string | undefined;
      out.push({ address, ...(name !== undefined ? { name } : {}), scope: await opts.scopeFor(address) });
    }
    return out;
  };

  const toRef = (entry: { id: string; name?: string; sharedUri?: string }, scope: Scope): DatasetRef => {
    const handle = handleFor(entry.id, entry.name, scope, entry.sharedUri);
    return {
      id: entry.id,
      name: entry.name ?? entry.id,
      ...(entry.sharedUri !== undefined
        ? { sharedUri: entry.sharedUri, sharedId: entry.sharedUri.replace(/^[a-z]+:\/\//, '') }
        : {}),
      handle,
    };
  };

  return {
    sharedIdOf: (uri) => uri.replace(/^[a-z]+:\/\//, ''),

    async list() {
      const refs: DatasetRef[] = [];
      for (const entry of locals.values()) refs.push(toRef(entry, entry.scope));
      for (const { address, name, scope } of await sharedRefs()) {
        if (scope === undefined || locals.has(address)) continue;
        refs.push(toRef({ id: address, ...(name !== undefined ? { name } : {}), sharedUri: address }, scope));
      }
      return refs;
    },

    async get(id) {
      const entry = locals.get(id);
      if (entry) return toRef(entry, entry.scope);
      for (const { address, name, scope } of await sharedRefs()) {
        if (address !== id || scope === undefined) continue;
        return toRef({ id: address, ...(name !== undefined ? { name } : {}), sharedUri: address }, scope);
      }
      return null;
    },

    async create(name) {
      if (opts.createLocal) {
        const scope = await opts.createLocal(name);
        const entry: LocalEntry = { id: `ds-${++datasetCounter}`, name, scope };
        locals.set(entry.id, entry);
        const ref = toRef(entry, scope);
        emit((h) => h.onAdded?.(ref));
        return ref;
      }
      // Only shared scopes exist in the vocabulary — CREATE(SCOPE) mints and joins one.
      const answer = await opts.home.send(
        t('EMIT', undefined, t('CREATE', undefined, t('SCOPE', undefined, t('NAME', name)))),
      );
      if (isRefusal(answer)) throw new Error(`create: the home refused — ${JSON.stringify(answer.children)}`);
      const address = receiptIds(answer)[0];
      const scope = await opts.scopeFor(address);
      if (!scope) throw new Error(`create: minted ${address} but scopeFor cannot reach it`);
      const entry: LocalEntry = { id: address, name, scope, sharedUri: address, minted: true };
      locals.set(address, entry);
      const ref = toRef(entry, scope);
      emit((h) => h.onAdded?.(ref));
      return ref;
    },

    async remove(id) {
      const entry = locals.get(id);
      if (entry) {
        if (!entry.minted) {
          locals.delete(id);
          emit((h) => h.onRemoved?.(id));
          return;
        }
        // A minted scope is a joined neighbourhood — leaving it is the remove.
        const answer = await opts.home.send(t('EMIT', undefined, t('LEAVE', undefined, t('ADDRESS', id))));
        if (isRefusal(answer)) throw new Error(`remove: the home refused — ${JSON.stringify(answer.children)}`);
        locals.delete(id);
        emit((h) => h.onRemoved?.(id));
        return;
      }
      const answer = await opts.home.send(t('EMIT', undefined, t('LEAVE', undefined, t('ADDRESS', id))));
      if (isRefusal(answer)) throw new Error(`remove: the home refused — ${JSON.stringify(answer.children)}`);
      emit((h) => h.onRemoved?.(id));
    },

    /**
     * Nothing in the signal vocabulary shares an existing scope — the home's CREATE already
     * publishes, and `PUBLISH` is refused not-supported on both implementations. A minted or
     * joined entry answers its own URI; a local one is honestly refused rather than minting an
     * empty neighbourhood and calling it this dataset (the data would not be in it).
     */
    async publish(id) {
      const entry = locals.get(id);
      if (entry?.sharedUri) return { uri: entry.sharedUri, sharedId: entry.sharedUri.replace(/^[a-z]+:\/\//, '') };
      throw new Error(
        `publish: cannot say "share ${id}" in the signals today — a scope is shared at creation or not at all`,
      );
    },

    async join(idOrUri) {
      const uri = idOrUri.includes('://') ? idOrUri : `nh://${idOrUri}`;
      const answer = await opts.home.send(t('EMIT', undefined, t('JOIN', undefined, t('ADDRESS', uri))));
      if (isRefusal(answer)) throw new Error(`join: the home refused — ${JSON.stringify(answer.children)}`);
      const scope = await opts.scopeFor(uri);
      if (!scope) throw new Error(`join: joined ${uri} but scopeFor cannot reach it`);
      const ref = toRef({ id: uri, sharedUri: uri }, scope);
      emit((h) => h.onAdded?.(ref));
      return ref;
    },

    // Membership is not a signal-visible fact: a /SCOPE instance carries ADDRESS and NAME only.
    members() {
      return Promise.resolve([]);
    },

    subscribe(handlers) {
      subscribers.add(handlers);
      return () => subscribers.delete(handlers);
    },
  };
}

/**
 * The complete scope backend — the ports bundle a host (or the conformance harness) is handed.
 *
 * `dataBindings`, `livePool`, and the renderer-facing entity surface mirror the in-memory bundle;
 * `schemas`, `ephemeral`, `references` are this backend's own; `agentSession`, `profiles` and
 * `workflows` reuse the in-memory stand-ins — the agent session and profile directory are not
 * signal-sayable today, and the workflow port is a client-side state machine over the entities
 * (the PROPOSE/ACCEPT/RUN flow vocabulary is the signal-native path, listed in MAPPING.md).
 */
export function createScopeBackendPorts(
  ctx: BackendPortsContext,
  opts: ScopeBackendOptions,
): BackendPorts & { lifecycle: DatasetLifecyclePort; registry: SpecRegistry; holdReads: () => () => void } {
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

  const runtime: EntityRuntime = { selfId: () => ctx.selfId(), readGate: () => held, registry };
  const schemas = createScopeSchemaPort(runtime);

  const manifest = opts.entities === undefined ? CORE_MANIFEST : opts.entities;
  if (manifest) schemas.declare(manifest, { moduleId: 'core' });

  registerTransactionRunner(makeScopeTransactionRunner(registry));

  // File-format fields keep their content inline, as the in-memory backend's do — the signals
  // have no file language (RESOLVE languages are scope-local, and `mem:` is a hash store).
  registerFileStore({
    store: (_dataset, file) => Promise.resolve(`data:${file.file_type};base64,${file.data_base64}`),
    fetch: (_dataset, address) => {
      const match = /^data:([^;]+);base64,(.*)$/.exec(address);
      return Promise.resolve(match ? { file_type: match[1], data_base64: match[2] } : null);
    },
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
    const handle = new Proxy(cls as object, {
      get: (target, property, receiver) =>
        property === 'query' ? query : (Reflect.get(target, property, receiver) as unknown),
    });
    rendererEntities.set(cls as object, handle);
    return handle as unknown as C;
  };

  return {
    livePool,
    holdReads,
    registry,
    agentSession: createInMemoryAgentSession(opts.agent),
    lifecycle,
    schemas,
    profiles: createInMemoryProfileDirectory(ctx, opts.profiles),
    workflows: createInMemoryWorkflowPort(ctx.selfId),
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

