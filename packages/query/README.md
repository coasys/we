# @we/query

The query language: what a query is, how it compiles, what a backend says it can answer, how a query
is routed to it, and the reference engine that answers one in memory. No backend in it, and no runtime
dependencies.

It is WE's implementation of the query semantics in
[`docs/spec/query/`](../../docs/spec/query/README.md). Everything that speaks the query language imports
it from here, the backend contract included: `@we/backend-shared` re-exports none of it.

## Why it is its own package

A read is described in more places than the backend contract: a template's `$query`, a graph seed, a
store, an agent tool. Some of those must not depend on the contract — the graph protocol depends on
nothing, by design — so while the language lived inside `@we/backend-shared` they described reads in
shapes of their own, and translated them into a backend's options by hand. One such translation
skipped the step that renames a field list into the backend's own name, and a large canvas asked for
every field of every record it read (we#615). Here, the language can be named by anything that
describes a read, and the one route into a backend (`routeQuery`) is beside it.

## What belongs here

**Anything about what a query means, independent of who answers it.**

- `QueryIR` and its parts — the neutral, versioned form of a query
- `FlatQuery`, `compileQuery`, `irToFlatQuery` — the flat syntax a template writes, and the compiler
  between it and the IR
- `AdapterCapabilities`, `planQuery`, `CapabilityGap` — what a backend says it can do, and the plan
  that refuses or degrades what it can't
- `QueryAdapter`, `QueryOptions`, `routeQuery` — compile, plan and lower one query for one backend
- `matchesWhere`, `filterMatches`, `rangeCompare` — what a `where` means, row by row
- `executeQueryIR` — the reference engine: the semantics run over plain rows
- `entityNamesOf`, `combineEntityRows`, `RECORD_TYPE_KEY` — a query over several entities as one list
- `LiveQuery` and its builders — what a live read returns: one handle with `first` (the first result),
  `subscribe` (called at once with the current snapshot once the query is no longer loading, then on
  each change), `getSnapshot` and `dispose`. A snapshot says `initial` for the value the handle opened
  on, and results come as a `LivePage` (`{ results, totalCount?, hasMore?, unavailable? }`). A backend
  with no live query of its own builds one with `createLiveQuery` (a read plus a way to hear changes),
  `combineLiveQueries` (several into one) or `mapLiveQuery` (a result passed through a function);
  `createLiveView` is a handle its holder feeds, one reader's view of something shared. The conformance
  suite holds every backend to the same behaviour: a first result, `initial` only on that one, a
  snapshot for a later change, and no updates after `dispose`. A failed open is final for a handle a
  backend opened itself; a mapped or combined one, one made to recover, and a view from a backend's
  pool of live reads (`@we/backend-shared`'s `livePool`) may go from `error` to `ready`.
- `canonicalJson` — a value as JSON with every object's keys sorted, a Map or a Set by its contents:
  the text a question is known by when two readers share one subscription.

## What doesn't

- **Anything that needs a backend or its contract**: model handles (`EntityClass`), datasets, the
  manifest, the union over handles (`unionByFanOut`). Those are `@we/backend-shared`.
- **A runtime dependency.** The IR's zod schemas stay in `@we/backend-shared` (`queryIRSchema.ts`) for
  this reason; the IR types here are written by hand, and a test there holds the two together.
- **How a template states a query** — `$queries`, `when`, operands that have not resolved yet. That is
  the template renderer's (`@we/schema-shared`, `@we/schema-solid`).
