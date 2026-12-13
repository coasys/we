# MAPPING — `BackendPorts` members as ad4m-spec signal trees

`@we/backend-scope` implements `BackendPorts` by sending signal trees (ASK / EMIT /
DESCRIBE / SIGNAL / RESOLVE) to a `Scope` — one per dataset — plus a **home scope**
for lifecycle, agent and profile data. No `@coasys/ad4m` import, no AD4M-specific
code anywhere in the package.

Wiring: the backend takes `{ home: Scope, scopeFor: (address) => Scope | undefined,
fileLanguage?, pushDown? }` (`ScopeBackendOptions`). `scopeFor` is the one seam the
signals do not cover: the home says _which_ scopes the agent holds (`ASK /SCOPE`), but
a `Scope` object per address is handed over by construction, not through a signal.
Memory lane: `MemoryHome.neighbourhood`. AD4M: `createAd4mScope({ perspective })` for
the perspective whose LOCAL or shared address it is. There is no other option — no
`createLocal`, no in-memory session, profile, hint or workflow store.

**In the app** (`?backend=scope`, `apps/we-web/src/platform/ad4mConnector.ts`): the
`Ad4mClient` ad4m-connect hands over is passed to `createScopeBackendPortsForAd4mClient`
(`src/ad4mClient.ts`). That builds `createAd4mHome({ agent, perspectives,
neighbourhoods, expressions, linkLanguageFor })` and `createAd4mScope` per perspective
from the client's own sub-clients. Same connection as the AD4M backend; only the
ports differ. `linkLanguageFor` applies a link-language template exactly as the AD4M
backend's `publish` does (same template choice, same template values); the expression
wrapper installs the file-storage language before the first file PUT.

A **dataset handle** is a `ScopeDataset` `{ id, uuid, name?, sharedUri?, scope, cache,
listeners }`. `id` = `uuid` = the last path segment of the scope's `LOCAL` address (on
AD4M the perspective uuid, the same id the AD4M backend uses), so routes
(`/space/<id>`) and `getEntityForDataset` work unchanged.

## Notation

- `↦` — maps to the signal tree(s) shown.
- `computed` — answered honestly by the backend (hydration + the shared query
  engine or bookkeeping), no signal invented, nothing faked.
- `cannot be said` — refused with a contract-legal answer, listed in the report.
- `omitted` — an optional port the bundle simply does not carry.

## The two additions made in ad4m-spec (each with a vector + NOTES entry)

1. **Instance root `value` = the instance's address** (memory-scope fix, spec
   §5.1 already says it). Without it `/SHAPE="addr"` — the only id lookup the
   pattern language has — matches nothing.
2. **Root value test → `where.id`** (adapter-ad4m `patternToModelQuery`):
   `/TASK="addr"` and `/TASK={"a","b"}` and the union
   `/A="a"|B="b"` translate to id queries. Root-value is already ceptr-parseable
   (`{kind:'value',field:'TASK'}`); the adapter's table lacked the row.
3. **IRI bindings on SHAPE defs** — `SHAPE(…, CLASS <iri>)` and
   `PROPERTY|RELATION(…, PREDICATE <iri>)`. Spec shapes mint URIs from names
   (`spec://` + name), which cannot say `we://image` for `avatar` or
   `we://module/shape/…/species`. With the children, `DESCRIBE` returns the real
   bindings, so foreign-schema discovery (`foreignEntries`) round-trips
   predicates instead of losing them. `CLASS`/`PREDICATE` are optional — absent,
   the minting rule is unchanged.

## Symbols and names

| We side                                                             | Signal-tree side                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| entity name `TaskBlock`                                             | SHAPE `NAME "TaskBlock"` → root symbol `TASKBLOCK`; MATCH's `SHAPE` child reads it back → `RECORD_TYPE_KEY`                                                                                                                                                                                                                                                                                        |
| `flag: {predicate, value}`                                          | `PROPERTY(NAME "flag", TYPE address, REQUIRED, PREDICATE we://flag)` written with `flag.value`; `CLASS <flag.value>` on the SHAPE binds the target class                                                                                                                                                                                                                                           |
| `properties: { title: {predicate: 'we://title', type: 'string' } }` | `PROPERTY(NAME "title", TYPE string, PREDICATE "we://title")`                                                                                                                                                                                                                                                                                                                                      |
| `type: 'json'`                                                      | `TYPE string`; the value is `JSON.stringify`'d on write and `JSON.parse`'d on hydrate (the shape stores a string; the manifest's type is the backend's to read)                                                                                                                                                                                                                                    |
| `type: 'boolean' / 'number'`                                        | `TYPE boolean` / `TYPE float`                                                                                                                                                                                                                                                                                                                                                                      |
| `format: 'file'`                                                    | `TYPE address`; value is a RESOLVE address (`mem://…`)                                                                                                                                                                                                                                                                                                                                             |
| relation to-one / to-many                                           | `RELATION(NAME n, SHAPE target, [MANY], PREDICATE …)`                                                                                                                                                                                                                                                                                                                                              |
| relation `target: ''` (untyped)                                     | `RELATION(NAME n, MANY)` with SHAPE omitted — members are hydrated via the all-shapes union below                                                                                                                                                                                                                                                                                                  |
| `ordered: true`                                                     | `RELATION(… MANY, ORDERED)`: members read back in written order; `setRelation` re-SETs the member list in the given order (`REMOVE(REL)` + `ADD(REL …)`). Without `ordered`, member order is statement-time order, undefined within one write. On AD4M: the adapter keeps the order in a hidden `<rel>__order` property (not the executor's `linkedList`, which loses the order on a `mutate set`) |
| `interpretationHint` (entity/property)                              | declared hints: `INTERPRETATION_HINT` on SHAPE / a `PROPERTY`'s (see "hints" below)                                                                                                                                                                                                                                                                                                                |
| property `default`                                                  | written by the entity layer at create — a plain field statement                                                                                                                                                                                                                                                                                                                                    |

## Reads — the heart

Every `findAll` / `query` / `findOne` / `count` is: **compile flat opts → QueryIR;
push into a `PATTERN` what both implementations run identically; hydrate the match
closures with captures; compute the rest with `executeQueryIR` over a row dataset**
(the shared reference engine from `@we/query`, the same one the in-memory backend
uses). `live` = `ASK LIVE` on each shape the query touches; a push re-runs the same
pipeline and publishes a new page — which is what makes `live.included-child-edit`
correct (the member shapes are live-asked too).

**Push-down** (`pushableTest` in `entities.ts`, `pushedPatternFor` in `scopeData.ts`).
A read is pushed when it names one entity that declares no reverse view, has no
`include`, `aggregate`, scope walk or `parent`, no relation test anywhere in `where`,
and a top-level conjunct `eq` or `in` on a `string`/`number` property (not a file
field). Then one ASK replaces the whole-table hydration:

| QueryIR conjunct   | pattern                               |
| ------------------ | ------------------------------------- |
| `{f: v}` (eq)      | `/E(<all>*, <f:F="v">, <all>*)`       |
| `{f: [a, b]}` (in) | `/E(<all>*, <f:F={"a","b"}>, <all>*)` |

`<all>*` is the hydration star `(<p1:P1>|…|<r1:R1>|…|.)*`; the value test is
captured, so the row still carries the field. memory-scope runs it as a Semtrex
sequence (the test child between two star groups); the adapter turns it into
`where.F` of one `modelQuery`. Captures that repeat (two star groups, or the adapter
reporting one per group) are merged in order, an identical statement kept once
(`mergeCaptures`). The engine (`executeQueryIR`) then answers the **whole** query
over the returned rows — sort, page, the other conjuncts — so a pushed test only has
to keep every row the query keeps. `tests/pushdown.test.ts` runs 11 queries per lane,
checks each answer equals the answer with push-down off, and checks in the call log
which were pushed.

Not pushed, computed over hydrated tables (never dropped, never approximated): ranges,
`contains`, `ne`/`nin`, `exists`, `or`/`not`, relation tests, `id`/`author`/
`createdAt`/`updatedAt` filters, `ORDER`/`LIMIT`/`OFFSET` (the scope's tie order is not
specified, so a pushed LIMIT could pick other rows than the engine), `include`,
`aggregate`, scope walks, `parent`, `after` cursors, and every entity that declares a
reverse view (`respondsTo`, `partOf`, `inThread`, `extractedFrom`: all WeNode types),
since those rows need the holders' tables. Why not more:

- a range or `~` inside a capture is refused by the adapter (`<p:PRIO>2>`), and outside
  one memory-scope consumes the child uncaptured, so the row would lack the field;
- several value tests would have to appear in statement order on memory-scope (a
  sequence), which the backend cannot know.

A reverse view is a field only of the entity that declares it (as a SHACL getter on
AD4M); `hydrateTables` writes it only onto that entity's rows. An entity the scope
holds no shape for reads as an empty table (DESCRIBE decides, only after a refusal).

`query()` (live) is the same pipeline behind `LIVE` asks; the renderer's pooled
reads share one backend subscription per distinct question through `livePool`.

Hydration specifics: each `MATCH` gives `INSTANCE` (id), `SHAPE` (entity name),
and captures `*<f:FIELD>` / `<f:FIELD>` per declared field plus `{by:<author>}` on
the root for the record's author. `createdAt` = earliest statement time,
`updatedAt` = latest statement time (instance rule), consistent on both
implementations. Include members: their entity is unknown for untyped relations —
one ASK per member id over the union of every shape symbol the scope knows,
`/S1="id"|S2="id"|…`; typed relations shrink the union to one symbol.

## `agentSession` (`src/home.ts`)

| member                          | mapping                                                                                                                                                                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `me()`                          | `ASK /ME(<a:AGENT>)` on home → `{ id: did, did }`                                                                                                                                                                                                                           |
| `status()`                      | `{ hasAgent: true, unlocked: true }` — a home the host handed in is an unlocked session                                                                                                                                                                                     |
| `signUp` / `signIn` / `signOut` | **cannot be said**: no credential signal (spec §4.4, sign-in is the host's). In the app the host is ad4m-connect, which signs in before the ports exist. `signUp`/`signIn` reject; `signOut` resolves `false` and the shell ends the connection (ad4m-connect `disconnect`) |

## `lifecycle` (`src/lifecycle.ts`)

Home additions (ad4m-spec `863174e`, vectors 69/70): `/SCOPE` lists **every** scope as
`SCOPE(ADDRESS, LOCAL, ?SHARED, ?NAME, ?STATE, MEMBER…)`; `CREATE(SCOPE(NAME, LOCAL))`;
`PUBLISH(ADDRESS, ?LANGUAGE)`.

| member                                                  | mapping                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list()`                                                | `ASK /SCOPE(<a:ADDRESS>\|<l:LOCAL>\|<s:SHARED>\|<n:NAME>\|<st:STATE>\|.)*` → `DatasetRef{id: last segment of LOCAL, name, sharedUri: ADDRESS if SHARED, syncState}`. "Agent perspective …" scopes are the executor's bookkeeping and are hidden, as the AD4M backend does |
| `get(id)`                                               | the same ask, picked by id, LOCAL or ADDRESS; `null` when absent                                                                                                                                                                                                          |
| `create(name)`                                          | `EMIT CREATE(SCOPE(NAME "n", LOCAL))` → a scope on this node only (AD4M: `perspective.add`)                                                                                                                                                                               |
| `publish(id, {sharing})`                                | `EMIT PUBLISH(ADDRESS <LOCAL>, ?LANGUAGE <template>)` → `{uri, sharedId}`. The id does not change. AD4M: template applied (`linkLanguageFor`), then `publishFromPerspective`                                                                                              |
| `join(idOrUri)`                                         | `EMIT JOIN(ADDRESS <uri>)`, then the scope the home lists for it                                                                                                                                                                                                          |
| `remove(id)`                                            | `EMIT LEAVE(ADDRESS <LOCAL>)`                                                                                                                                                                                                                                             |
| `members(id)`                                           | the `MEMBER` children of the scope's `/SCOPE` instance (`/SCOPE(…\|<m:MEMBER>\|.)*`, picked by LOCAL after the match). AD4M: `neighbourhood.otherAgents`, asked only when the pattern names MEMBER. memory-scope has no membership list: `[]`                             |
| `subscribe(h)`                                          | `ASK /SCOPE … LIVE`, answers diffed into `onAdded`/`onRemoved`/`onUpdated`. AD4M home: re-answered after each of its own EMITs (the client's perspective list has no subscription port)                                                                                   |
| `syncState`                                             | `STATE` mapped by the AD4M backend's table (`PRIVATE`→local, …, `SYNCED`→synced); no STATE (memory) → `synced` if shared else `local`                                                                                                                                     |
| `sharedIdOf(uri)`                                       | the address without its scheme                                                                                                                                                                                                                                            |
| `sharingOptions`, `whenSynced`, `status`, `languageLog` | **omitted** (optional): no signal lists link-language templates or reads a sync log. The app falls back to the default template                                                                                                                                           |

## `schemas`

| member                                | mapping                                                                                                                                                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `declare(manifest, {moduleId})`       | `computed`: compile manifest → `Record<string, EntityClass>` (+ `.shapeDef` SHAPE trees carried on the classes for `ensure`/`installModules`) and `registerEntity` — no signals; the contract's `declare` produces opaque payloads                   |
| `entries(manifest)`                   | `computed`: shared `manifestEntries` helper — the PREDICATE bindings make the projected entries honest                                                                                                                                               |
| `declareInDataset(dataset, manifest)` | `computed`: same compile, `registerDynamicEntities` keyed by `handle.uuid`; nothing emitted (per contract — `ensure` installs)                                                                                                                       |
| `installSpace(dataset, modules)`      | `EMIT BATCH( CREATE(SHAPE def)… )` for core + each payload's `.shapeDef`                                                                                                                                                                             |
| `installModules(dataset, modules)`    | same for payloads only; `ModuleSchemasRefused` per refused def                                                                                                                                                                                       |
| `installRoot(dataset)`                | `EMIT` the root-dataset SHAPE set                                                                                                                                                                                                                    |
| `ensure(dataset, schema)`             | `EMIT CREATE(SHAPE)` for what DESCRIBE lacks. `schema` is a payload from `declare` or, as the shell passes it, the entity class (its def built from the manifest that declared it)                                                                   |
| `refreshSpace(dataset)`               | `computed`: DESCRIBE → diff installed defs vs declared; installs the _missing_; an installed def that _changed_ **cannot be said** — spec has no shape amendment (`CREATE(SHAPE)` same-name is refused `already-exists`). Returns only what it wrote |
| `hasCoreSchema`                       | `DESCRIBE` → SOCIAL_DNA contains the `Space` SHAPE def                                                                                                                                                                                               |
| `hasAnySchema`                        | `DESCRIBE` → SOCIAL_DNA contains ≥1 SHAPE                                                                                                                                                                                                            |
| `foreignSchemas` / `foreignEntries`   | `DESCRIBE` → SHAPE defs not among declared → parsed back to `EntityManifestEntry`s (CLASS → flag, PREDICATE → predicates); `foreignSchemas` also `registerDynamicEntities`                                                                           |
| `interpretationHints`                 | declared hints (kept from `declare`) overlaid by the `WeHints` instance in the dataset: `ASK /WEHINTS(<e:ENTITY>\|<c:CLASSHINT>\|<p:PROPHINTS>\|.)*`, picked by ENTITY; customized = the instance exists                                             |
| `setInterpretationHints`              | `EMIT` upsert of that instance (`customized` = its presence)                                                                                                                                                                                         |
| `resetInterpretationHints`            | `EMIT DELETE(INSTANCE <hints-id>)`                                                                                                                                                                                                                   |
| `shapes`                              | `createJsonShapeStore` — `Shape` records are ordinary entities → instance trees (no new signals)                                                                                                                                                     |

## `profiles` (`src/home.ts`)

Home addition (ad4m-spec `863174e`, vector 70): `ASK /PROFILE(AGENT="did")` →
`PROFILE(AGENT, ENTRY(SOURCE, KEY, VALUE)…)`; `EMIT PROFILE(ENTRY…)` replaces this
agent's own profile. On AD4M the entries are the agent's public-perspective links
(`agent.me()` / `agent.byDID`, written with `agent.mutatePublicPerspective` and the
diff); memory-scope keeps them on the registry, shared like an agent language.

| member             | mapping                                                                                                                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get(did)`         | `ASK /PROFILE(AGENT="did",(<e:ENTRY>\|.)*)` → the AD4M backend's own reading (`we://profile` fields, Flux and launcher fallbacks, `we://location`, `literal:` values, length caps); images via `RESOLVE GET` → data URI. Blank summary when unknown |
| `publish(fields)`  | read own entries, apply the AD4M backend's partial-update rule (`updatedEntries`), `EMIT PROFILE(ENTRY…)`; nothing sent when nothing changes                                                                                                        |
| `uploadFile(file)` | `RESOLVE PUT(KIND <fileLanguage>, VALUE(JSON {data_base64, name, file_type}))` → the address. AD4M: `expression.create` in the file-storage language (installed first)                                                                              |

## files (`format: 'file'` fields)

`registerFileStore` → the same `RESOLVE PUT` / `RESOLVE GET` on the home. A read turns
the stored address back into a data URI (`resolveFiles`), as the AD4M backend's file
properties read. No inline data-URI store.

## `ephemeral` (`src/ephemeral.ts`)

| member                                  | mapping                                                                                                                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ephemeral(dataset)`                    | per-dataset `EphemeralScope` over the dataset scope's `SIGNAL`                                                                                                                           |
| `channel(tag).publish(msg, {agentId}?)` | `SIGNAL(TAG "tag", ?TO "did", PAYLOAD(JSON "<msg>"))` — a top-level signal (spec §4, §8.15), never under EMIT. AD4M: `sendBroadcastU` / `sendSignalU` on the perspective's neighbourhood |
| `onMessage`                             | `scope.on('signal:' + tag)`; `from` = the push's provenance author; the JSON node decoded                                                                                                |
| `onPublishResult`                       | the scope's answer: RECEIPT → `ok`, REFUSAL → `ok: false` with the refusal                                                                                                               |
| capabilities                            | `fanout`, `unicast: 'native'`, `reliability: 'send-acked'`, `authenticatedSender: true`, `heartbeatRequired: true`                                                                       |

Own views never hear their own signal (`no-echo`). `ownClients` cannot be said: a
second client of the same agent hears nothing. `tests/ephemeral.test.ts`: two agents
(memory + adapter fake) — delivery, `from`, `TO`, tags, no echo, and the call log shows
a top-level SIGNAL.

## `workflows` (`src/workflows.ts`)

The reference port's rules (`@we/backend-inmemory` `workflows.ts`: moves, asks,
approvals, evidence, `contention: 'first'`), with all state as instance data in the
dataset: `WeWorkflow(NAME, DEFINITION json)` and `WeWorkflowItem(WORKFLOW, RECORD, ITEM
json)`. Every call reads with `ASK`, writes what changed with `EMIT CREATE/UPDATE/
DELETE`; `watch` is `ASK … LIVE` on both shapes. Capabilities: `enforcement: 'peers'` —
each member's software applies the rules; the signals have no authority that could
refuse a move. The spec's FLOW (PROPOSE/ACCEPT, enforced by the scope) is the stronger
form and not used yet. The three bookkeeping shapes (`WeHints`, `WeWorkflow`,
`WeWorkflowItem`) are hidden from the space's social DNA (`INTERNAL_SHAPES`).

## `dataBindings` (the renderer surface — structural copy of the in-memory bundle)

`$currentDataset`, `$getEntity` (registered class, reads through `livePool`,
`frozenInDev`), `$getEntityForDataset`, `$queryAdapter` (this package's adapter),
`$identities` (deps.profileFor/profiles + fetchProfile), `$ephemeral`
(deps.ephemeral), `model.{create,update,delete}` → entity statics on
`deps.currentDataset()` (or `mutationOpts.dataset.handle`), `mutations` the same.

`$getEntitiesForDataset(names, dataset)` — provided: a union EntityClass whose
asks are `/(A|B|…)` (bare-symbol union parses and translates on both impls) with
rows merged by `combineEntityRows`; falls back to `unionByFanOut` per entity when a
union cannot be asked.

`$onError`, `$modelsPending`, `$sources` — see binding names: `$onError` comes
from `deps`, `$sources`/`$modelsPending` are only real on the ad4m backend (they
expose AD4M-specific source bookkeeping) — returned as honest empties/absent,
matching what a scope can say.

## `livePool`

`computed` — the shared `createLivePool` (no signals; it is client plumbing:
dataset-keyed question dedupe over the entity classes' raw `query`).

## Optional ports

| port                                                                                                             | disposition                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `references.referrers`                                                                                           | **implemented**: `relation` → the field symbols that carry its predicate (from installed defs via DESCRIBE, so foreign shapes count too) → one ASK `/<S>(<m:FIELD>="did")` … per shape carrying the predicate — a union with a shared children group does not translate on the adapter, so fan-out + merge, sorted by captured statement time desc, `limit` post-merge. `Referrer{id, author}`: id = INSTANCE, author = captured statement's provenance |
| `workflows`                                                                                                      | **implemented** over instance data — see `workflows` above                                                                                                                                                                                                                                                                                                                                                                                              |
| `schemas.shapes`                                                                                                 | implemented (ShapeStore over `Shape` entity records — see schemas)                                                                                                                                                                                                                                                                                                                                                                                      |
| `runtime`, `models`, `transcription`, `languageModel`, `agents`, `interpretation`, `call`, `identity`, `persons` | **omitted** — no signal covers them; the contract allows absence                                                                                                                                                                                                                                                                                                                                                                                        |

## Cannot be said with the signals today (summary list)

1. `agentSession.signUp` / `signIn` / `signOut` — no credential signal (by design:
   sign-in is the host's; in the app, ad4m-connect's).
2. `lifecycle.members` on memory-scope — the memory home has no membership list
   (AD4M answers through MEMBER).
3. `lifecycle.sharingOptions` / `whenSynced` / `status` / `languageLog` — no signal
   lists link-language templates or reads a sync log.
4. `schemas.refreshSpace` for an installed but changed shape — no shape amendment
   (`CREATE(SHAPE)` same name → `already-exists`).
5. `references` for a foreign predicate — only fields whose symbol the owner declared
   can be enumerated (`/*(*="v")` is not in the grammar). Same residual gap for
   delete-cascade.
6. `SET` under co-authorship (spec §8.17) replaces only the emitter's statements; on
   AD4M a `set` replaces every author's link (open question for the executor).
7. Ordered relations: the adapter keeps the order itself (`<rel>__order`), last writer
   wins; the executor's `linkedList` + `mutate set` loses the order (AD4M follow-up).
8. Workflows are `enforcement: 'peers'`: FLOW is not used yet.
9. The optional ports `runtime`, `models`, `transcription`, `languageModel`, `agents`,
   `interpretation`, `call`, `identity`, `persons` — omitted, no signal covers them.

## Environment notes

- `package.json` deps: `@ad4m-spec/core`, `@ad4m-spec/memory-scope` and
  `@ad4m-spec/adapter-ad4m` via `link:../../../../ad4m-spec/packages/*` —
  pnpm's workspace protocol does not reach outside the workspace, and `file:`
  would drag the packages' internal `@ad4m-spec/*:"*"` ranges into registry
  resolution; `link:` symlinks them in place so their own deps resolve inside
  their own repo. `@we/backend-shared`, `@we/entities`, `@we/query`,
  `@we/backend-inmemory` are `workspace:*`; `@we/backend-conformance` +
  `vitest` in devDependencies.
- No `@coasys/*` import anywhere — the only ad4m-spec imports are its public
  package entry points. `src/ad4mClient.ts` takes the host's `Ad4mClient` untyped.
