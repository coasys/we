# @we/backend-shared

The backend contract: the typed surface the shell and feature modules consume, and every adapter
under `backend-system/` implements. Nothing here names a backend. What this package holds is where
the contract is _stated_ — the manifest an entity is declared in, the record contract a consumer
relies on, and the ports a peer transport or a model is reached through — beside the query language it speaks, which is its own package (`@we/query`) and imported from there. The reasons the layer exists
are in the directory README.

## What belongs here

**Anything about getting data in and out, or talking to peers.**

- `DataSource` / `EntityClass` / `MutationApi` — the read and write surface
- Not the query language: `QueryIR`, the compiler, capability planning, `routeQuery`, the compute-up
  engine, `LiveQuery` and its builders are `@we/query`'s, and imported from it wherever they are used.
  This package re-exports none of it, which a lint rule holds. What stays here is the part that needs the contract or zod: the
  IR's structural schemas (`queryIRSchema.ts`), validation against a manifest (`queryValidation.ts`)
  and the union over model handles (`unionByFanOut`). `LiveQuery` is what `EntityClass.query` returns;
  its behaviour is in `@we/query`'s README, and the conformance suite holds every backend to it.
- `DatasetLifecyclePort` — which datasets exist, and sharing them (`lifecycle.ts`). A ref carries
  where a shared dataset's sync stands (`syncState`). A backend whose datasets sync can also answer
  `status` (the queue, what arrived, what is stored, and the cost of the code that syncs it) and
  `languageLog` (that code's log, read from a line onwards). A backend without one of the optional
  members leaves it out, and the shell says it is not available.
- `EphemeralPort` — peer-to-peer transport for coordination that isn't stored
- presence — roster, liveness, activities
- `EntityManifest` — the neutral description of an entity's shape
- `IdentityPort` — what a backend can do with a person's identity beyond the session (keys, devices,
  bots, plan); optional, and capabilities only until a backend answers the calls behind them. A
  backend offering it and `PersonPort` answers `personOf(this device's key)` with `status().did`
  wherever that is set, and the key itself where it is not: a host reads who it is from the status,
  once, and asks `PersonPort` about other keys

## The pool of live reads

`livePool.ts` holds a backend's live reads: one subscription per distinct question, however many
readers ask it. Every backend builds one in its port factory and hands it out as
`BackendPorts.livePool`; how long a question nobody holds is kept (`releaseGraceMs`) is the backend's
to choose, since only it knows whether a dispose and a subscribe can race at its end.

- **It sits under every reader's adaptation.** The pool is handed a class's raw `query`
  (`pool.query(raw, entities, dataset, options)`, or `pooledReads(pool, cls, entities)` for a class
  whose `query` goes through it). A reader wraps the view it gets back in whatever it adds — naming,
  predictions, a filter — so two readers of one question share the subscription and each still sees
  the rows its own way. The rows are shared, so a reader copies before it changes one, and each
  reader's view is handed out through `frozenInDev`, which freezes its rows in a development or test
  build (`DEVELOPMENT_BUILD`), so a reader that changes one fails where it does it.
- **Every live read reaches it.** The renderer's model handles (`$getEntity`), which the graph
  engine's reads go through too, pool each class's live reads below the backend's own adaptation; a
  store's reads through the `@we/entities` stand-ins reach the pool bound to them
  (`bindLivePool`), below this agent's predictions. So a template's `$query` and a store asking the
  same question share one subscription.
- **A question is known by what is asked**: the entity names sorted, the dataset as `datasetKey`
  names it, and the options as `canonicalJson`. Options that cannot be written as JSON get a
  subscription of their own.
- **A view behaves as a `LiveQuery`, with one difference**: when the question cannot be opened, a
  view with no result yet moves to `error`, and moves to `ready` when the pool opens the question
  again (on the backoff schedule, while anyone holds it) and it answers. A failed question nobody
  holds is dropped at once. A handle mapped over a view (`mapLiveQuery`) recovers with it.
- **Its time is the host's.** Its timers come in through `BackendPortsContext.timers` (the platform
  port's), and it holds nothing at module level, so two backends in one process share nothing.

The rules are specified as data in `vectors/livePool.json`: scripted steps (readers opening and
letting go, the backend answering and failing, time passing) and what each produced — how many
handles the backend opened and disposed after every step, and what every view delivered.
`tests/livePool.test.ts` replays them; `pnpm --filter @we/backend-shared record:vectors` records
them again from the cases in that file.

## A read across datasets

`queryAcross.ts` holds `readAcross(open)`: one live result made of a part per dataset, for a host
listing something it holds in many of them. Each part is data (`AcrossPartSpec`: a key, the dataset,
the entity, the options, and whether to follow it), and `open` is the host's way of asking one — a
live part through the pool like any live read, a part read once as a live query that reads again only
when the host fires it (`predictedOnce` in `@we/entities` is that, with this agent's predictions laid
over it).

- **It opens at once, on an empty result.** Each part fills in as it answers (`listed[key]`), so one
  slow dataset never holds the list back.
- **A part that fails says why** (`failed[key]`) and answers with no rows; the others are untouched,
  and the whole read never fails.
- **`setParts` changes only what changed.** A part whose key, `live` and canonical entity and options
  are the same is kept and never asked again; one whose `live` or question changed gets a new handle,
  and keeps its rows until that handle's first page replaces them; one taken out is let go of.

Because the parts are data, a backend able to answer the whole set in one call could take the place
of `open` for all of them; no backend does yet. The rules are specified as data in
`vectors/readAcross.json` (scripted steps — parts set, datasets answering and failing, once-read parts
triggered — and every result the read delivered, with what the backend was asked), replayed by
`tests/readAcross.test.ts` and recorded with `record:vectors`.

## What doesn't

**Anything that knows what a `SchemaNode` is.** This package imports nothing from the schema side and
should stay that way: it is the base layer, and a backend never needs to know how a template renders.

If you are about to import `@we/schema-shared` here, the thing you are adding probably belongs in
`@we/module-shared` (which already depends on both) or in the shell.

## Why it exists

It was part of `@we/schema-shared` until that package reached 9,000 LOC across five unrelated
concerns, which every feature module peer-depended on in full — `@we/module-call` needed four exports
and pulled the entire schema engine, indexer and validator to get them.
