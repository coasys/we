/**
 * The AD4M query adapter: the {@link QueryAdapter} that the renderer sends each `QueryIR` through,
 * and the renderer's handle for an entity.
 *
 * Each read is plain SPARQL (`sparqlRead.ts`). The model classes of `@coasys/ad4m` give the shape of an
 * entity and make its instances. They do not read.
 *
 * This file holds what the contract needs around the read: the capability profile
 * (`ad4mCapabilities`), the lowering of a `QueryIR` to the flat options that the reader takes, and the
 * `scope` drill-down, which names a relation that only the perspective's model manifest can resolve.
 *
 * What a capability gap does is the renderer's decision (`compileQueryOptions` in
 * `@we/schema-solid`): a `degraded` gap warns and runs, and each other gap refuses the query. Some
 * refusals need the class of the entity, so the reader raises them when it reads. They are listed in
 * `docs/sparql-read.md`.
 */
import type { PerspectiveProxy } from '@coasys/ad4m';
import type {
  AdapterCapabilities,
  DatasetHandle,
  EntityClass as RendererEntityClass,
  EphemeralPort,
  QueryAdapter,
  QueryIR,
  QueryOptions,
  QueryPlan,
  RendererDataBindings,
  Scope,
} from '@we/backend-shared';
import { irToFlatQuery, planQuery } from '@we/backend-shared';
import { type EntityClass as Ad4mEntityClass, getEntity, getEntityForDataset } from '@we/entities';

import { toAd4mPredicate } from './containment';
import type { EntityManifestEntry } from './manifestTypes';
import type { ModelClass } from './readShape';
import { findEntities, type ReadPerspective, watchEntities } from './sparqlRead';

/**
 * Guard against a host passing a *described* dataset (a `DatasetRef`, which wraps the handle)
 * where the backend's own handle is required. `DatasetHandle` is `unknown` by contract, so the
 * compiler cannot catch this; without the guard the failure surfaces deep inside the SDK as
 * "perspective.subscribe is not a function", pointing nowhere near the mistake.
 */
function asPerspective(dataset: DatasetHandle): ReadPerspective {
  if (dataset && typeof dataset === 'object' && 'handle' in dataset) {
    throw new Error(
      'AD4M adapter received a DatasetRef where a dataset handle was expected — pass `ref.handle`, not the ref.',
    );
  }
  return dataset as ReadPerspective;
}

/** The handle over one or more model classes, which one read answers. */
function handleOf(models: Ad4mEntityClass[]): RendererEntityClass {
  // The registry types its classes loosely. Each class that this backend registers is a model class.
  const classes = models as unknown as ModelClass[];
  return {
    query: (dataset, opts) => watchEntities(classes, asPerspective(dataset), opts),
    findAll: (dataset, opts, ctl) => findEntities(classes, asPerspective(dataset), opts, ctl),
  };
}

/**
 * One handle for each model class, so a lookup answers with the same object each time. The renderer
 * shares a subscription between the queries that ask one handle for the same thing.
 */
const rendererEntities = new WeakMap<Ad4mEntityClass, RendererEntityClass>();

/**
 * The renderer's handle for one model class: the contract's `query` and `findAll` over a dataset and
 * options. The dataset handle is opaque to the renderer. It is the `PerspectiveProxy` that
 * `$currentDataset` gave out.
 */
export function toRendererEntity(Model: Ad4mEntityClass): RendererEntityClass {
  let handle = rendererEntities.get(Model);
  if (!handle) rendererEntities.set(Model, (handle = handleOf([Model])));
  return handle;
}

/**
 * Several model classes as one handle, which one read answers. Each row says its class in
 * `__subjectClass`, as the entity name.
 */
export function toRendererUnion(Models: Ad4mEntityClass[]): RendererEntityClass {
  return handleOf(Models);
}

/**
 * What the AD4M adapter needs from the host to satisfy the data contract.
 *
 * Declared structurally rather than as `AdamStore` on purpose: that interface lives under
 * `frameworks/solid/`, and this module is framework-agnostic. Naming the four accessors it actually
 * uses also states the adapter's real dependency surface, and makes it stubbable without a store.
 */
export interface Ad4mAdapterDeps {
  /** The perspective queries run against — handed to the renderer as an opaque dataset handle. */
  currentPerspective: () => PerspectiveProxy | null;
  /** SHACL models of the current perspective, incl. synced foreign ones; used to resolve `scope`. */
  currentPerspectiveEntities: () => EntityManifestEntry[];
  /**
   * Reactive agent-profile cache. Must be *read inside* the accessor so `$agent`'s effect re-runs
   * when a fetched profile lands. Typed by the only field this adapter needs — a `did` to match on —
   * rather than the host's concrete profile type, which keeps this module free of app-layer imports.
   */
  agents: () => Array<{ did?: string }>;
  /**
   * One agent, read so that it depends on that agent alone — see `DataBindingDeps.profileFor`.
   *
   * `$agent` runs an effect per row and every one of them asks here. Answered by scanning `agents()`
   * the dependency is the entire cache, so one peer arriving re-runs every row on screen; answered
   * by a host that can key its cache, it is the row's own agent and nothing else. Optional, and the
   * scan below stays as the fallback for a host that cannot.
   */
  agentFor?: (did: string) => { did?: string } | undefined;
  /** Ask AD4M to fetch a profile this client hasn't cached. */
  fetchAgent: (did: string) => Promise<void> | void;
  /**
   * The ephemeral transport (see `ad4mEphemeralAdapter.ts`). Held by the host rather than created
   * here so that a single instance is shared: it refcounts scopes per perspective, which only works
   * if every consumer goes through the same port.
   */
  ephemeralPort: EphemeralPort;
}

/**
 * The AD4M implementation of the renderer's data contract — `RendererDataBindings` minus the members
 * that aren't backend-specific.
 *
 * This is the artifact another backend copies: everything a host must supply for the renderer to read
 * data, in one place. `$onError` is deliberately excluded — surfacing an error to the UI is a host
 * concern any backend would wire the same way, so it stays with the app rather than pretending to be
 * AD4M-specific.
 *
 * Note what is *not* here: no query lowering, no capabilities, no read. Those are
 * `createAd4mQueryAdapter` and `toRendererEntity` above — this only composes them.
 */
export function createAd4mDataBindings(
  deps: Ad4mAdapterDeps,
): Pick<
  RendererDataBindings,
  | '$getEntity'
  | '$getEntityForDataset'
  | '$getEntitiesForDataset'
  | '$currentDataset'
  | '$identities'
  | '$queryAdapter'
  | '$ephemeral'
> {
  return {
    $getEntity: (name) => toRendererEntity(getEntity(name)),
    $getEntityForDataset: (name, dataset) => {
      const model = getEntityForDataset(name, dataset);
      return model ? toRendererEntity(model) : undefined;
    },
    $getEntitiesForDataset: (names, dataset) => {
      const models = names
        .map((name) => getEntityForDataset(name, dataset))
        .filter((model): model is Ad4mEntityClass => Boolean(model));
      return models.length ? toRendererUnion(models) : undefined;
    },
    // The renderer treats this as opaque and hands it straight back, so the proxy passes through
    // untouched — no flattening to an id, no re-resolution on the way in.
    $currentDataset: deps.currentPerspective,
    // Identity directory behind the `$agent` block, bound to AD4M's agent cache.
    $identities: {
      get: (did) => (deps.agentFor ? deps.agentFor(did) : deps.agents().find((a) => a.did === did)),
      fetch: (did) => void deps.fetchAgent(did),
    },
    $queryAdapter: createAd4mQueryAdapter(deps.currentPerspectiveEntities),
    // Named in the contract so *distributable* code can reach it — a marketplace feature module
    // cannot import this adapter, nor know the name of a host store to call.
    $ephemeral: deps.ephemeralPort,
  };
}

/**
 * What the SPARQL read answers, for the planner to refuse the rest.
 *
 * Each line is a claim about `sparqlRead.ts`. The query vectors of `@we/backend-conformance` and
 * `tests/sparqlRead.test.ts` check the claims. `pnpm verify:ad4m` checks them against an executor.
 */
export const ad4mCapabilities: AdapterCapabilities = {
  operators: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in', 'nin', 'contains', 'startsWith', 'endsWith', 'exists'],
  booleanCombinators: true,
  relationFilters: true,
  scope: true,
  boundedTraversal: { multiAnchor: true, transitive: true, inbound: true, perAnchorLimit: true, levelWalk: true },
  include: { supported: true },
  aggregate: ['count'],
  sort: { multiKey: true, byRelationPath: true, byAggregate: true },
  pagination: ['offset'], // there is no stable cursor
  live: 'push', // live SPARQL queries
};

/**
 * Resolve a neutral drill-down to AD4M's `parent` handle (the Tier-2 "adapter-rewrite"): find the
 * anchor entity's `via` relation in the perspective's model manifest and read its RDF `predicate`,
 * then hand AD4M the `{ id, predicate }` form directly — which sidesteps AD4M's own relation-name
 * resolver (`resolveParentPredicate`, broken for synced dynamic models). The predicate is available on
 * every relation (WE + synced) via `EntityManifestProperty.predicate`.
 */
function resolveScopeToParent(
  models: EntityManifestEntry[],
  scope: Scope,
  entity?: string | string[],
): Record<string, unknown> {
  const relationOn = (name: string | undefined) =>
    name ? models.find((m) => m.name === name)?.properties.find((p) => p.name === scope.via) : undefined;
  /*
    `direction: 'in'` reads `result --via--> anchor`, so the relation is the *result's* own —
    "what points at this message through `replyTo`" names the reply's field, not the message's. The
    entity being read is asked first, and a class that declares no such relation falls back to the
    anchor, which keeps a tree read through one relation (`children` from both ends) as it was. A
    name both declare therefore means the result's, whatever predicate the anchor gives it.
  */
  /*
    A scope naming no anchor entity reads the relation called `via` that holds the query's entity,
    as the query spec says: every entity declaring a `via` whose target is this one is asked, and
    they must agree on its predicate and on its direction. Two that disagree leave the scope
    ambiguous, and it is refused rather than answered along whichever was found first: a forward
    relation and a reverse one sharing a predicate read the same link from opposite ends.
  */
  const targeting = () => {
    if (typeof entity !== 'string') return undefined;
    const found = models.flatMap((m) =>
      m.properties
        .filter((p) => p.name === scope.via && p.relatedEntity === entity && p.predicate)
        .map((p) => ({ holder: m.name, p })),
    );
    const readings = new Set(found.map(({ p }) => `${p.predicate} ${p.reverse === true ? 'in' : 'out'}`));
    if (readings.size > 1) {
      const directions = new Set(found.map(({ p }) => p.reverse === true));
      throw new Error(
        `ad4mQueryAdapter: scope { via: "${scope.via}" } with no anchor is ambiguous — ` +
          `${found.map(({ holder, p }) => `${holder}.${scope.via}${p.reverse ? ' (read backwards)' : ''}`).join(', ')} ` +
          `${directions.size > 1 ? 'read the link from opposite ends' : 'are stored differently'}; name the anchor`,
      );
    }
    return found[0]?.p;
  };
  const prop =
    scope.direction === 'in' && typeof entity === 'string'
      ? (relationOn(entity) ?? relationOn(scope.anchor))
      : scope.anchor
        ? relationOn(scope.anchor)
        : targeting();
  if (!prop?.predicate) {
    throw new Error(
      `ad4mQueryAdapter: cannot resolve scope { anchor: "${scope.anchor}", via: "${scope.via}" } — ` +
        `no such relation in the current perspective's model manifest`,
    );
  }

  /*
    A `reverse` relation (`belongsTo`) reads the links pointing *at* the anchor — the holder is
    the link's target, so its children arrive over the anchor's incoming links. The plain
    `{ id, predicate }` form only ever walks the anchor's outgoing ones, which is why a
    `belongsToMany`'s children answered empty: they have to be asked for on the traverse form,
    `direction: 'in'`. Asking a reverse relation inward turns it round twice, back to outgoing.
  */
  const inbound = (scope.direction === 'in') !== (prop.reverse === true);
  const bounded =
    Array.isArray(scope.anchorId) ||
    scope.transitive ||
    inbound ||
    scope.limitPerAnchor !== undefined ||
    scope.levels !== undefined;
  // A core entry names containment by its neutral key; a foreign one already holds the AD4M spelling.
  const predicate = toAd4mPredicate(prop.predicate);
  if (!bounded) return { id: scope.anchorId, predicate };

  // Anything more is a traversal, which names its anchors as `ids`. An empty list
  // stays an empty list rather than being dropped: "the replies to none of these" answers with
  // nothing, where omitting the scope would answer with the whole space.
  return {
    ids: Array.isArray(scope.anchorId) ? scope.anchorId : [scope.anchorId],
    predicate,
    ...(scope.transitive ? { transitive: true } : {}),
    ...(inbound ? { direction: 'in' } : {}),
    ...(scope.limitPerAnchor !== undefined ? { limitPerAnchor: scope.limitPerAnchor } : {}),
    ...(scope.levels !== undefined ? { levels: scope.levels } : {}),
  };
}

/**
 * The AD4M {@link QueryAdapter}. A factory, because `lower` needs the current perspective's model
 * manifest to resolve a `scope` drill-down. So `getEntities` returns the SHACL model entries, the
 * synced ones too, at the time of the call.
 *
 * `lower` is the neutral `irToFlatQuery`, and the `scope` as a `parent` (`irToFlatQuery` does not
 * take a scope).
 */
export function createAd4mQueryAdapter(getEntities: () => EntityManifestEntry[]): QueryAdapter {
  return {
    capabilities: ad4mCapabilities,

    plan(ir: QueryIR): QueryPlan {
      return planQuery(ir, ad4mCapabilities);
    },

    lower(ir: QueryIR): QueryOptions {
      // `entity` selects the handle, so the options carry only the query.
      const { scope, ...rest } = ir;
      const { entity: _entity, ...opts } = irToFlatQuery(rest);
      void _entity;
      if (scope) {
        (opts as Record<string, unknown>).parent = resolveScopeToParent(getEntities(), scope, ir.entity);
      }
      return opts;
    },
  };
}
