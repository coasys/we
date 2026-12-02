/**
 * The AD4M query adapter — the {@link QueryAdapter} the renderer routes every `QueryIR` through.
 *
 * AD4M's `Ad4mModel.query`/`findAll` speak the flat `$query` dialect, so lowering a `QueryIR` to AD4M
 * is just the neutral `irToFlatQuery` (in `@we/schema-shared`). What's AD4M-*specific* — and lives
 * here, not in the agnostic renderer — is the capability profile (`ad4mCapabilities`) plus the two
 * conditional degradations that no capability boolean can express (see `plan` below). `planQuery`
 * uses the profile to classify anything AD4M can't push down, so that nothing is silently
 * mis-executed.
 *
 * **What a classification then does is the renderer's business, and only two outcomes exist**, in
 * `compileQueryOptions` (`@we/schema-solid`'s `SchemaRenderer`): a `degraded` gap warns once per
 * entity/feature and runs; *every other* gap calls `onError` and returns null, so the query does not
 * run at all. Read the rest of this file with that in mind — `compute-up` names an *intent* (a gap
 * something could fake in JS) and no such fallback is wired on this path, so it behaves today
 * exactly as `unsupported` does. `executeQueryIR` is the in-memory backend's own engine, not a
 * fallback this adapter reaches for; an earlier version of this comment said otherwise.
 *
 * What's native (read off the executor's own `WhereOps`, where-clause compiler and pagination gate
 * at the pinned build, rather than off a changelog):
 * - Scalar operators eq / not(→ne,nin) / lt / lte / gt / gte / contains, plus OR/AND/NOT combinators.
 * - Relation quantifiers `some` / `none`, which compile to a SPARQL `EXISTS` group.
 * - `include` (nested), `count` projections, `parent` drill-down (`scope`).
 * - Sort by property, by a relation path, and by a projection count — but **one sort key only**
 *   (the SPARQL pagination pushdown is single-key), and the last two only with a `limit`/`offset`.
 *
 * Classified `compute-up` — not native, and so (per the note above) currently refused rather than
 * faked. A template using one gets an error and no rows, which is the honest outcome but not the
 * intended one: `startsWith`/`endsWith` operators, and sum/min/max/avg aggregates.
 *
 * One caveat is not a clean capability boolean and is not a capability gap either — it is an **AD4M
 * bug**: a projection or relation-path sort silently needs a `limit`. The rows come back correct and
 * the ordering is ignored, so it is reported as `degraded` (run + warn) rather than `compute-up`
 * (which, per the note above, refuses) — see {@link Disposition}. The real fix is upstream; when it
 * lands, grep `sort:needs-limit` and delete that block.
 */
import { Ad4mModel, type PerspectiveProxy, type Query } from '@coasys/ad4m';
import type {
  AdapterCapabilities,
  CapabilityGap,
  DatasetHandle,
  EntityClass as RendererEntityClass,
  EphemeralPort,
  Filter,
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
import { nameRecordTypes, namingLive } from './recordTypes';
import { planSparql, runSparql, type SparqlReadContext } from './sparqlRead';
import { linksEndingAt, withUndeclaredReverse } from './undeclaredReverse';
import { type MemberReader, withUntypedProjectionWheres } from './untypedProjectionWheres';

/**
 * Where a record's reverse relations are read from when its own class does not declare them — see
 * `undeclaredReverse.ts`. The holders are WE's own classes, read through the same adapter.
 */
const reverseHolders = {
  holder: (entity: string) => {
    try {
      return toRendererEntity(getEntity(entity));
    } catch {
      return undefined;
    }
  },
  links: (dataset: DatasetHandle, predicate: string, ids: readonly string[]) =>
    linksEndingAt(asPerspective(dataset), predicate, ids),
};

/**
 * Adapt an AD4M model class to the renderer's neutral {@link RendererEntityClass}.
 *
 * `Ad4mModel`'s statics are `query(perspective: PerspectiveProxy, query?: TypedQuery<T>)` — the same
 * two operations the renderer needs, under a backend-specific signature. This is the mapping every
 * host owes the contract: the renderer depends on the *shape* (`query`/`findAll` over a dataset and
 * options), so each backend maps its own onto it.
 *
 * It is a pure signature map with no data conversion, because a dataset handle is opaque to the
 * renderer and round-trips untouched — the `PerspectiveProxy` handed out by `$currentDataset` is the
 * very object arriving back here. (Had the contract insisted on a structural `{ id }` handle, this
 * would instead have to flatten the proxy and re-resolve it on every query.)
 */
/**
 * Guard against a host passing a *described* dataset (a `DatasetRef`, which wraps the handle)
 * where the backend's own handle is required. `DatasetHandle` is `unknown` by contract, so the
 * compiler cannot catch this; without the guard the failure surfaces deep inside the SDK as
 * "perspective.subscribe is not a function", pointing nowhere near the mistake.
 */
function asPerspective(dataset: DatasetHandle): PerspectiveProxy {
  if (dataset && typeof dataset === 'object' && 'handle' in dataset) {
    throw new Error(
      'AD4M adapter received a DatasetRef where a dataset handle was expected — pass `ref.handle`, not the ref.',
    );
  }
  return dataset as PerspectiveProxy;
}

/**
 * One adapter per model class, so a lookup answers with the same object every time. A new wrapper per
 * `$getEntity` call made every query look like a different model to anything comparing them — the
 * renderer's subscription pool shared nothing because of it.
 */
const rendererEntities = new WeakMap<Ad4mEntityClass, WeakMap<() => EntityManifestEntry[], RendererEntityClass>>();

/** No entries: a handle made without them reads through the model, as the SPARQL read needs them. */
const NO_ENTRIES = (): EntityManifestEntry[] => [];

/**
 * Whether a field is filled by code (a getter, a filtered or ordered relation, a language lookup). Such a
 * field has no link to read, so a SPARQL read cannot answer it. A class that cannot say is read through
 * the model.
 */
function readsByCode(entity: string, field: string): boolean {
  try {
    const meta = (getEntity(entity) as unknown as typeof Ad4mModel).getModelMetadata();
    const property = meta.properties[field];
    const relation = meta.relations[field];
    return Boolean(
      property?.getter ||
      property?.resolveLanguage ||
      relation?.getter ||
      relation?.filter ||
      relation?.where ||
      relation?.ordering,
    );
  } catch {
    return true;
  }
}

function sparqlContext(entries: () => EntityManifestEntry[]): SparqlReadContext {
  return { entries, readsByCode };
}

/**
 * The renderer's handle for one model class. A `findAll` that SPARQL can say is compiled to SPARQL and
 * asked of the perspective (`sparqlRead.ts`). One that it cannot say, and every live `query`, goes
 * through the model. `entries` are the perspective's entity entries, which hold the storage predicates.
 */
export function toRendererEntity(
  Model: Ad4mEntityClass,
  entries: () => EntityManifestEntry[] = NO_ENTRIES,
): RendererEntityClass {
  const perEntries = rendererEntities.get(Model) ?? new WeakMap();
  rendererEntities.set(Model, perEntries);
  const known = perEntries.get(entries);
  if (known) return known;
  const entityName = (Model as unknown as { className?: string }).className;
  /** The rows, when the read compiles to SPARQL. Nothing, when it does not, and the model answers. */
  const sparqlFindAll = async (
    dataset: DatasetHandle,
    opts: unknown,
    ctl: unknown,
  ): Promise<ReturnType<RendererEntityClass['findAll']> | undefined> => {
    const plan = entityName
      ? planSparql(entityName, opts as Record<string, unknown>, sparqlContext(entries))
      : undefined;
    if (!plan?.ok) return undefined;
    const rows = (await runSparql(asPerspective(dataset), plan.read, ctl)) as unknown as ReturnType<
      RendererEntityClass['findAll']
    >;
    return nameRecordTypes(rows, dataset);
  };
  const adapted: RendererEntityClass = withUndeclaredReverse(
    {
      // The registry types its classes loosely; every AD4M-registered one is an Ad4mModel subclass,
      // as toRendererUnion below also relies on. Rows are named as `toRendererUnion` names them: a
      // polymorphic member says its class by IRI too.
      query: (dataset, opts) =>
        namingLive(
          (Model as unknown as typeof Ad4mModel).query(
            asPerspective(dataset),
            opts as Parameters<typeof Ad4mModel.query>[1],
          ),
          dataset,
        ),
      findAll: async (dataset, opts, ctl) =>
        (await sparqlFindAll(dataset, opts, ctl)) ??
        nameRecordTypes(
          // Called through a widened signature on purpose: `@coasys/ad4m` types `findAll` as
          // `(perspective, query?)`, with no third argument — yet the renderer passes an abort-signal
          // options object, and both the renderer and WE's own docs describe it as forwarded to the
          // executor's cancel machinery. The published `.d.ts` and the documented runtime disagree.
          // Cast rather than drop it: silently removing the signal would disable cancellation of
          // in-flight queries. Worth confirming against the executor — if it is genuinely unsupported,
          // the abort is already a no-op and the renderer's AbortController buys nothing.
          await ((Model.findAll as unknown as (p: unknown, q: unknown, c?: unknown) => unknown)(
            dataset,
            opts,
            ctl,
          ) as ReturnType<RendererEntityClass['findAll']>),
          dataset,
        ),
    },
    reverseHolders,
  );
  // A projection's `where` over an untyped relation, which the executor drops, answered here. See
  // `untypedProjectionWheres.ts`.
  const name = (Model as unknown as { className?: string }).className;
  const answered = inModelNames(name ? withUntypedProjectionWheres(adapted, name, untypedWhereDeps) : adapted);
  perEntries.set(entries, answered);
  return answered;
}

/**
 * A handle whose reads are renamed into the model's own names before anything below it sees them.
 *
 * The renderer's options are neutral (`select`); `Ad4mModel` and the reverse fill read `properties`.
 * The rename sat only in the query adapter's `lower`, so `$query` had it and every other caller — the
 * graph engine's reads among them — sent `select` as it was, which the model ignores without a word:
 * a canvas asking for each card's source by id got the whole source record, its relation lists
 * included, on every card. On the handle, every caller is renamed, whichever way it came. Renaming
 * twice is harmless: options `lower` already renamed carry no `select`.
 */
function inModelNames(handle: RendererEntityClass): RendererEntityClass {
  return {
    query: (dataset, opts) => handle.query(dataset, selectAsProperties(opts)),
    findAll: (dataset, opts, ctl) => handle.findAll(dataset, selectAsProperties(opts), ctl),
  };
}

/** Where a projection's members are asked again — see `untypedProjectionWheres.ts`. */
const untypedWhereDeps = {
  // Every class registered on this backend is an Ad4mModel subclass, whose `findAll` this is.
  entity: (name: string, dataset: DatasetHandle) =>
    getEntityForDataset(name, dataset) as unknown as MemberReader | undefined,
};

/**
 * Several model classes as one handle, which the executor answers as one query: `findAllOf` for a
 * read and `queryOf` for a live one, whose single subscription re-runs on a change to any of them.
 *
 * Each row comes back as the class the executor read it as, under `__subjectClass`. The executor
 * names that class by its target class IRI; the contract names it by entity. So each row's
 * `__subjectClass` is turned back into the entity name here (see `nameRecordTypes`), and a template
 * that compares it with `'TaskBlock'` reads the same answer from either executor.
 *
 * A union is where an undeclared reverse relation goes missing most often: one read over WE's
 * classes and a bot's, where the executor answers `extractedFrom` for the first and leaves it off
 * the second. `withUndeclaredReverse` fills only the rows that came back without it.
 */
export function toRendererUnion(Models: Ad4mEntityClass[]): RendererEntityClass {
  const classes = Models as unknown as (typeof Ad4mModel)[];
  return inModelNames(
    withUndeclaredReverse(
      {
        query: (dataset, opts) =>
          namingLive(Ad4mModel.queryOf(asPerspective(dataset), classes, opts as Query), dataset),
        findAll: async (dataset, opts, ctl) =>
          nameRecordTypes(await Ad4mModel.findAllOf(asPerspective(dataset), classes, opts as Query, ctl), dataset),
      },
      reverseHolders,
    ),
  );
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
 * Note what is *not* here: no query lowering, no capability quirks, no model-shape mapping. Those are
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
    // Adapted, not raw: AD4M's model statics take a `PerspectiveProxy` and AD4M's own query shape,
    // so `toRendererEntity` maps them onto the neutral `query`/`findAll` the renderer depends on.
    $getEntity: (name) => toRendererEntity(getEntity(name), deps.currentPerspectiveEntities),
    $getEntityForDataset: (name, dataset) => {
      const model = getEntityForDataset(name, dataset);
      return model ? toRendererEntity(model, deps.currentPerspectiveEntities) : undefined;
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
 * What the executor answers natively, for the planner to decide what to push down.
 *
 * Every line below, and both degradations in `plan`, is a **claim about somebody else's
 * software**. `planQuery` is exact about what WE does with the answers and credulous about the
 * answers themselves: if a release changes AD4M's sort pushdown, nothing here fails, and the skew
 * shows up as *wrong rows in the right shape*, with no error anywhere.
 *
 * The tests in `packages/backend-system/ad4m/tests` pin what the planner says. Only an executor can
 * say whether a claim holds, so `pnpm verify:ad4m` asks one: it runs a query per claim against a
 * local executor and against the in-memory backend and compares the rows. Run it whenever the
 * `@coasys/ad4m` pin moves (docs/contributing/ad4m-and-deploys.md).
 */
export const ad4mCapabilities: AdapterCapabilities = {
  /*
    `exists` is deliberately absent, and its absence is a correction rather than a change of policy.
    The executor has no such operator: `WhereOps` does not declare one and uses `deny_unknown_fields`,
    so `{ field: { exists: true } }` is refused as an operator object and re-read as a nested where
    clause. That is incomplete, so it routes to the post-hydration filter — where a `SubClause`
    reaching a value comparison returns false. Every row is rejected and the query answers nothing,
    always, with no error anywhere.

    Claiming it here made that silent. Dropping it makes the query refuse instead, which is the
    honest answer while the operator does not exist, and nothing in WE regresses: the two live uses
    are `filter()` in a GlobeView expression and a graph style rule, both evaluated client-side and
    neither of them a `$query`. It is the *documented* idiom for "absent counts as the default" that
    this invalidates, which is worth more attention than the code change.
  */
  operators: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in', 'nin', 'contains'],
  /*
    Numbers only. The executor's `WhereOps` holds each bound as an `f64`, so `{ dueDate: { lt:
    '2026-10-01' } }` fails to deserialise as an operator, is reread as a nested clause, and rejects
    every row — the `exists` failure above, again. A number bound is compared against the stored
    value after the executor parses it, which reads RFC 3339 timestamps but not the zone-less
    `YYYY-MM-DD` WE writes, so a date range cannot be pushed down by converting the bound either.
    Refused until the executor compares two strings as text.
  */
  rangeBounds: ['number'],
  booleanCombinators: true, // OR / AND / NOT in `where` (#868)
  relationFilters: true, // `some` / `none` compile to a SPARQL EXISTS group (#923)
  scope: true, // drill-down via `parent`
  // The executor's `Scope::Traverse`: several anchors in one query, `+` paths, inbound term
  // order, and a per-anchor slice applied between selecting ids and hydrating them.
  boundedTraversal: { multiAnchor: true, transitive: true, inbound: true, perAnchorLimit: true, levelWalk: true },
  include: { supported: true }, // nested include is a core ORM feature
  aggregate: ['count'], // count projections only; sum/min/max/avg → compute-up
  sort: { multiKey: false, byRelationPath: true, byAggregate: true }, // single sort key only (#867)
  pagination: ['offset'], // limit / offset; no stable cursor
  live: 'push', // perspective link subscriptions
};

/** A sort key AD4M can only push down with a `limit`: a projection-count or a relation-path sort. */
function sortNeedsLimit(by: string, aggregateAliases: Set<string>): boolean {
  return aggregateAliases.has(by) || by.includes('.');
}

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

  // Anything more is the executor's traverse form, which names its anchors as `ids`. An empty list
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
 * The neutral `select` under the name `Ad4mModel` reads, at the root and on every relation sub-query.
 *
 * Unrenamed, the model ignores it and returns every field — relation id lists included, which on a
 * container means the id of everything in it. A projection (`$`-key, `from:`) takes no field list.
 */
function selectAsProperties(query: Record<string, unknown>): Record<string, unknown> {
  const { select, include, ...rest } = query;
  const out: Record<string, unknown> = { ...rest };
  if (Array.isArray(select)) out.properties = select;
  if (include && typeof include === 'object') {
    out.include = Object.fromEntries(
      Object.entries(include as Record<string, unknown>).map(([key, spec]) => [
        key,
        spec && typeof spec === 'object' && !('from' in spec)
          ? selectAsProperties(spec as Record<string, unknown>)
          : spec,
      ]),
    );
  }
  return out;
}

/**
 * Where a projection (a `$`-key reading `from` a relation) asks for a field list, at any depth.
 *
 * The model takes no field list on a projection, so `selectAsProperties` leaves it as it is and the
 * records come back with every field: a select silently dropped, which the query is refused for
 * rather than answered without.
 */
function projectionSelects(include: QueryIR['include'], path: string): string[] {
  const found: string[] = [];
  for (const [key, spec] of Object.entries(include ?? {})) {
    if (spec === true) continue;
    if (spec.over && spec.select) found.push(`${path}.${key}.select`);
    found.push(...projectionSelects(spec.include, `${path}.${key}.include`));
  }
  return found;
}

/**
 * Whether a projection's or a count's `where` is one the executor compiles: equality on fields, one
 * value or a list of them, ANDed by naming several fields once each.
 */
function equalityOnly(filter: Filter): boolean {
  if ('field' in filter) return filter.op === 'eq' || filter.op === 'in';
  if (!('and' in filter)) return false;
  const fields = filter.and.map((part) => ('field' in part ? part.field : undefined));
  return filter.and.every(equalityOnly) && new Set(fields).size === fields.length;
}

/**
 * Where a projection's or a count's `where` asks for more than equality, at any depth.
 *
 * Workaround for ad4m-issue:projection-where-operators. The executor compiles a projection's
 * `where` (the list form and `count: true` alike) from bare values, lists and `eq` only. A range,
 * `not`, `contains`, a relation quantifier or `OR`/`AND`/`NOT` is dropped without an error, so the
 * projection lists or counts every member. The query is refused instead; delete this once the
 * executor compiles a projection's `where` with the grammar a top-level one has, or refuses it.
 *
 * This is not every `where` the executor drops. Over a relation with no target class (`thread`,
 * `responses`, `children`) it drops equality too, since it resolves the keys through the target
 * class (coasys/ad4m#1417). That one is not refused here, because the feed's reply counts are such
 * projections: `untypedProjectionWheres.ts` answers it on the renderer's one-class reads. A read over
 * several classes, or one made through a model's statics directly, still gets every member.
 */
function projectionWheres(ir: Pick<QueryIR, 'include' | 'aggregate'>, path: string): string[] {
  const found: string[] = [];
  (ir.aggregate ?? []).forEach((aggregate, i) => {
    if (aggregate.filter && !equalityOnly(aggregate.filter)) found.push(`${path}aggregate.${i}.filter`);
  });
  for (const [key, spec] of Object.entries(ir.include ?? {})) {
    if (spec === true) continue;
    if (spec.over && spec.filter && !equalityOnly(spec.filter)) found.push(`${path}include.${key}.filter`);
    found.push(...projectionWheres(spec, `${path}include.${key}.`));
  }
  return found;
}

/**
 * Build the AD4M {@link QueryAdapter}. A factory (not a singleton) because `lower` needs the current
 * perspective's model manifest to resolve a `scope` drill-down — so `getEntities` returns the SHACL model
 * entries (including synced ones, e.g. Flux's) at call time.
 *
 * `plan` is `planQuery` over `ad4mCapabilities` plus the one conditional degradation no capability
 * boolean captures: a projection or relation-path sort silently no-ops without a `limit`. `lower` is
 * the neutral `irToFlatQuery`, plus resolving `scope` → `parent` here (AD4M-specific;
 * `irToFlatQuery` throws on `scope` by design).
 */
/**
 * An inbound scope through a to-one the result itself declares, as the filter it is.
 *
 * `direction: 'in'` asks for the records whose `via` holds an anchor. When `via` is a to-one on the
 * result's own class, holding the anchor's id, that is a condition on the record's own field —
 * `where: { writtenBy: [ids] }` — which the executor answers from the record's own links and a live
 * query follows like any other read. Left as a scope, it is a traversal from the anchors back to
 * the records. The graph's host made this rewrite for its own reads; here it applies to every read.
 *
 * ANDed with whatever filter the read already has, so a `where` on the same field narrows the anchors
 * rather than replacing them. Left as a scope where it is anything more than one step: a walk
 * (`transitive`, `levels`) or a per-anchor bound has no filter form.
 */
function withInboundAsFilter(ir: QueryIR, entities: EntityManifestEntry[]): QueryIR {
  const scope = ir.scope;
  if (!scope || scope.direction !== 'in' || scope.transitive || scope.levels || scope.limitPerAnchor !== undefined) {
    return ir;
  }
  const property = entities.find((entry) => entry.name === ir.entity)?.properties.find((p) => p.name === scope.via);
  if (!property || property.type !== 'uri' || property.isCollection || property.reverse) return ir;
  const anchors = Array.isArray(scope.anchorId) ? scope.anchorId : [scope.anchorId];
  const inbound: Filter = { field: scope.via, op: 'in', value: anchors.map(String) };
  const { scope: _scope, ...rest } = ir;
  return { ...rest, filter: ir.filter ? { and: [ir.filter, inbound] } : inbound };
}

export function createAd4mQueryAdapter(
  getEntities: () => EntityManifestEntry[],
  /** Whether a field is filled by code. The model class answers; a test with no class says so itself. */
  fieldReadsByCode: SparqlReadContext['readsByCode'] = readsByCode,
): QueryAdapter {
  /** Whether the read of `ir` compiles to SPARQL: the same compile the handle runs. */
  const sparqlRuns = (ir: QueryIR): boolean => {
    try {
      const context = { entries: getEntities, readsByCode: fieldReadsByCode };
      return planSparql(ir.entity, adapter.lower(ir), context).ok;
    } catch {
      return false;
    }
  };
  const adapter: QueryAdapter = {
    capabilities: ad4mCapabilities,

    plan(ir: QueryIR): QueryPlan {
      /*
        A one-shot query that SPARQL can say has no capability gap: the gaps below are the model
        query's, and the read does not go through it. A live query still goes through the model, which
        keeps the subscription, so it is planned as before. So is what SPARQL cannot say.
      */
      if (ir.live === false && sparqlRuns(ir)) return { runnable: true, gaps: [] };
      const base = planQuery(ir, ad4mCapabilities);
      const gaps: CapabilityGap[] = [...base.gaps];
      if (ir.sort?.length) {
        /*
          `sort:under-boolean` used to be raised here and is gone, because the thing it described
          stopped being true. The pagination pushdown is gated on `all_where_pushable`, which is now
          nothing but `compile_where_clause(...).complete` — one compiler answering for its own
          emission rather than a second function guessing at it — and OR and NOT compile. So a sort
          beside an explicit combinator keeps its pushdown, and there is no degradation to report.
        */
        const aggregateAliases = new Set((ir.aggregate ?? []).map((a) => a.as));
        if (!ir.page && ir.sort.some((k) => sortNeedsLimit(k.by, aggregateAliases))) {
          gaps.push({
            feature: 'sort:needs-limit',
            path: 'sort',
            disposition: 'degraded',
            // Still true, and checked rather than assumed: `sparql_pagination` is only built when
            // `limit` or `offset` is present, and the post-hydration fallback sort runs before the
            // projection data is attached — so those two sort kinds have nothing to sort on.
            note: 'AD4M returns correct rows but silently ignores a projection/relation-path sort without a limit',
          });
        }
      }
      for (const path of projectionSelects(ir.include, 'include')) {
        gaps.push({
          feature: 'projection:select',
          path,
          disposition: 'unsupported',
          note: "a projection's records cannot be narrowed to a field list; sent, the select would be dropped",
        });
      }
      for (const path of projectionWheres(ir, '')) {
        gaps.push({
          feature: 'projection:where',
          path,
          disposition: 'unsupported',
          note: "a projection's or a count's `where` compiles equality only; sent, a range, `not`, `contains` or a combinator would be dropped",
        });
      }
      return { runnable: base.runnable && !gaps.some((g) => g.disposition === 'unsupported'), gaps };
    },

    lower(ir: QueryIR): QueryOptions {
      // `scope` is AD4M-resolved here (irToFlatQuery throws on it); everything else lowers neutrally.
      // `entity` is selected via getEntity(entity) separately, so the options carry only the query.
      const { scope, ...rest } = withInboundAsFilter(ir, getEntities());
      const { entity: _entity, ...opts } = irToFlatQuery(rest);
      void _entity;
      if (scope) {
        (opts as Record<string, unknown>).parent = resolveScopeToParent(getEntities(), scope, ir.entity);
      }
      return selectAsProperties(opts);
    },
  };
  return adapter;
}
