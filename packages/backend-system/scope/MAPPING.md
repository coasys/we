# MAPPING — `BackendPorts` members as ad4m-spec signal trees

`@we/backend-scope` implements `BackendPorts` by sending signal trees (ASK / EMIT /
DESCRIBE / SIGNAL / RESOLVE) to a `Scope` — one per dataset — plus a **home scope**
for lifecycle, agent and profile data. No `@coasys/ad4m` import, no AD4M-specific
code anywhere in the package.

Wiring: the backend takes `{ home: Scope, scopeFor: (address) => Scope | undefined,
agent: string }`. `scopeFor` is the one seam the signals do not cover: a home scope
tells you _which_ scopes are joined (`ASK /SCOPE`), but the spec hands the caller a
`Scope` object per address by construction, not through a signal. For the memory
backend it is `MemoryHome.neighbourhood`; for the adapter it is
`createAd4mScope({ perspective })` for the joined neighbourhood's perspective.

A **dataset handle** is `{ uuid, address, scope }` — `uuid` is the scope's address,
so `getEntityForDataset` resolves per-dataset classes exactly as it does for any
other backend.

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

| We side                                                             | Signal-tree side                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| entity name `TaskBlock`                                             | SHAPE `NAME "TaskBlock"` → root symbol `TASKBLOCK`; MATCH's `SHAPE` child reads it back → `RECORD_TYPE_KEY`                                                                                                                                                                                             |
| `flag: {predicate, value}`                                          | `PROPERTY(NAME "flag", TYPE address, REQUIRED, PREDICATE we://flag)` written with `flag.value`; `CLASS <flag.value>` on the SHAPE binds the target class                                                                                                                                                |
| `properties: { title: {predicate: 'we://title', type: 'string' } }` | `PROPERTY(NAME "title", TYPE string, PREDICATE "we://title")`                                                                                                                                                                                                                                           |
| `type: 'json'`                                                      | `TYPE string`; the value is `JSON.stringify`'d on write and `JSON.parse`'d on hydrate (the shape stores a string; the manifest's type is the backend's to read)                                                                                                                                         |
| `type: 'boolean' / 'number'`                                        | `TYPE boolean` / `TYPE float`                                                                                                                                                                                                                                                                           |
| `format: 'file'`                                                    | `TYPE address`; value is a RESOLVE address (`mem://…`)                                                                                                                                                                                                                                                  |
| relation to-one / to-many                                           | `RELATION(NAME n, SHAPE target, [MANY], PREDICATE …)`                                                                                                                                                                                                                                                   |
| relation `target: ''` (untyped)                                     | `RELATION(NAME n, MANY)` with SHAPE omitted — members are hydrated via the all-shapes union below                                                                                                                                                                                                       |
| `ordered: true`                                                     | `RELATION(… MANY, ORDERED)`: members read back in written order; `setRelation` re-SETs the member list in the given order (`REMOVE(REL)` + `ADD(REL …)`). Without `ordered`, member order is statement-time order, undefined within one write. On AD4M: the executor's `linkedList` collection ordering |
| `interpretationHint` (entity/property)                              | declared hints: `INTERPRETATION_HINT` on SHAPE / a `PROPERTY`'s (see "hints" below)                                                                                                                                                                                                                     |
| property `default`                                                  | written by the entity layer at create — a plain field statement                                                                                                                                                                                                                                         |

## Reads — the heart

Every `findAll` / `query` / `findOne` / `count` is: **compile flat opts → QueryIR;
push into a `PATTERN` what both implementations run identically; hydrate the match
closures with captures; compute the rest with `executeQueryIR` over a row dataset**
(the shared reference engine from `@we/query`, the same one the in-memory backend
uses). `live` = `ASK LIVE` on each shape the query touches; a push re-runs the same
pipeline and publishes a new page — which is what makes `live.included-child-edit`
correct (the member shapes are live-asked too).

Pattern push-down (verified identical on memory-scope and adapter-ad4m):

| QueryIR / flat where                        | pattern                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------- |
| `{f: v}` (eq)                               | `F="v"`                                                                               |
| `{f: {in:[…]}}`                             | `F={"a","b"}`                                                                         |
| `{f: {not:v}}` / `{nin:[…]}`                | `F!="v"` / `F!={…}`                                                                   |
| `{f: {lt                                    | lte                                                                                   | gt                 | gte:v}}`, `{between:[a,b]}` | `F<v`, `F<=v`, `F>v`, `F>=v` (×2 for between) |
| `{f: {contains:v}}` (case-insensitive only) | `F~"v"`                                                                               |
| `{f: {exists:true}}`, `{rel:{exists:true}}` | bare `F` child                                                                        |
| `{f: {exists:false}}`, `{rel:{none:{}}}`    | `~(..., F)` group                                                                     |
| `{rel: id}` (to-one or membership)          | `REL="id"`                                                                            |
| `{author: did}`                             | `{by:"did"}` on the root                                                              |
| `{createdAt: {lt                            | lte                                                                                   | gt                 | gte}}`                      | `{at<"T"}` etc. on the root                   |
| `{id: x}` / `{id:{in:[…]}}`                 | `/E="x"` / `/E={"a","b"}` — needs addition 1+2                                        |
| `order:{createdAt                           | updatedAt}`                                                                           | `ORDER(KEY created | updated, DIRECTION …)`      |
| `order:{f}` (plain property)                | `<k:F>` capture + `ORDER(KEY k, DIRECTION …)` (orders by statement value — vector 09) |
| `limit`/`offset`/`count`                    | `LIMIT`/`OFFSET`/`COUNT` — only when _all_ filter+sort pushed                         |
| conjuncts of pushables                      | joined in one children group (`and` splits across pattern/engine)                     |

Computed (hydrate → `executeQueryIR` — never dropped, never approximated):
`or`/`not` branches that are not all pushable, `startsWith`/`endsWith`,
case-sensitive `contains`, `updatedAt` filters (no `at-updated` clause), `author`
with `{not}`/`{in}`, `sort` on `id`/aggregate alias/dotted to-one path/`nulls`,
`select`-narrowed projection metadata, `include` (hydration, member filtering,
member sort/page/`first`, aliases, nested includes, per-member aggregates),
`aggregate` (count/sum/min/max/avg, transitive), `scope` walks (via/anchorId(s)/
transitive/direction in|out/limitPerAnchor/levels), `parent:{id,relation[,levels,
transitive]}` (= `scope{via,anchorId,out}`), `after` cursor pages, `deepQuery`.

`query()` (live) is the same pipeline behind `LIVE` asks; the renderer's pooled
reads share one backend subscription per distinct question through `livePool`.

Hydration specifics: each `MATCH` gives `INSTANCE` (id), `SHAPE` (entity name),
and captures `*<f:FIELD>` / `<f:FIELD>` per declared field plus `{by:<author>}` on
the root for the record's author. `createdAt` = earliest statement time,
`updatedAt` = latest statement time (instance rule), consistent on both
implementations. Include members: their entity is unknown for untyped relations —
one ASK per member id over the union of every shape symbol the scope knows,
`/S1="id"|S2="id"|…`; typed relations shrink the union to one symbol.

## `agentSession`

| member                          | mapping                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `me()`                          | `ASK /ME(*<a:AGENT>)` on home → `{ id, did }` from capture `a`                                                                                                                                                                                                                                                     |
| `status()`                      | `{ hasAgent: true, unlocked: true }` — a home scope the caller handed in _is_ an unlocked session                                                                                                                                                                                                                  |
| `signUp` / `signIn` / `signOut` | **cannot be said**: there is no credential signal (spec §4.4: "Sign-in stays with the host"). `signUp`/`signIn` reject with a plain error; `signOut` resolves `false` (nothing this backend began). `SessionTimeoutError`/`AgentExistsError` cannot be produced — session lifecycle is the host's, not the scope's |

## `lifecycle`

| member            | mapping                                                                                                                                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list()`          | `ASK /SCOPE(*<a:ADDRESS>, *<n:NAME>)` on home → `DatasetRef{id: ADDRESS, name: NAME ?? id, sharedUri: ADDRESS, handle}`                                                                                                                                                    |
| `get(id)`         | same ask, match filtered; `null` when absent                                                                                                                                                                                                                               |
| `create(name)`    | `EMIT CREATE(SCOPE(NAME "n"))` → `RECEIPT ID` is the address; `handle.scope = scopeFor(address)`                                                                                                                                                                           |
| `join(idOrUri)`   | `EMIT JOIN(ADDRESS <uri>)` → receipt id = joined address                                                                                                                                                                                                                   |
| `remove(id)`      | `EMIT LEAVE(ADDRESS <uri>)` on home                                                                                                                                                                                                                                        |
| `publish(id)`     | resolves `{uri: <scope address>, sharedId: <address>}` — a scope is shared by construction (memory home: every scope is a `nh://`; adapter home: `CREATE(SCOPE)` already publishes). `EMIT PUBLISH` itself is refused `not-supported` on both impls — nothing else to call |
| `sharedIdOf(uri)` | `uri` verbatim (the address is the shared id)                                                                                                                                                                                                                              |
| `members(id)`     | `[]` — neighbourhood membership has no signal shape in the two impls (no `/MEMBER` instances); **cannot be said** without a spec change                                                                                                                                    |
| `subscribe(h)`    | live `ASK /SCOPE` on home; answer diffs drive `onAdded`/`onRemoved`/`onUpdated`                                                                                                                                                                                            |
| `syncState`       | `'synced'` when joined/`sharedUri` known, else `'local'`                                                                                                                                                                                                                   |

## `schemas`

| member                                | mapping                                                                                                                                                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `declare(manifest, {moduleId})`       | `computed`: compile manifest → `Record<string, EntityClass>` (+ `.shapeDef` SHAPE trees carried on the classes for `ensure`/`installModules`) and `registerEntity` — no signals; the contract's `declare` produces opaque payloads                   |
| `entries(manifest)`                   | `computed`: shared `manifestEntries` helper — the PREDICATE bindings make the projected entries honest                                                                                                                                               |
| `declareInDataset(dataset, manifest)` | `computed`: same compile, `registerDynamicEntities` keyed by `handle.uuid`; nothing emitted (per contract — `ensure` installs)                                                                                                                       |
| `installSpace(dataset, modules)`      | `EMIT BATCH( CREATE(SHAPE def)… )` for core + each payload's `.shapeDef`                                                                                                                                                                             |
| `installModules(dataset, modules)`    | same for payloads only; `ModuleSchemasRefused` per refused def                                                                                                                                                                                       |
| `installRoot(dataset)`                | `EMIT` the root-dataset SHAPE set                                                                                                                                                                                                                    |
| `ensure(dataset, schema)`             | `EMIT CREATE(SHAPE)`; `already-exists` counted as installed (idempotent)                                                                                                                                                                             |
| `refreshSpace(dataset)`               | `computed`: DESCRIBE → diff installed defs vs declared; installs the _missing_; an installed def that _changed_ **cannot be said** — spec has no shape amendment (`CREATE(SHAPE)` same-name is refused `already-exists`). Returns only what it wrote |
| `hasCoreSchema`                       | `DESCRIBE` → SOCIAL_DNA contains the `Space` SHAPE def                                                                                                                                                                                               |
| `hasAnySchema`                        | `DESCRIBE` → SOCIAL_DNA contains ≥1 SHAPE                                                                                                                                                                                                            |
| `foreignSchemas` / `foreignEntries`   | `DESCRIBE` → SHAPE defs not among declared → parsed back to `EntityManifestEntry`s (CLASS → flag, PREDICATE → predicates); `foreignSchemas` also `registerDynamicEntities`                                                                           |
| `interpretationHints`                 | `computed`: declared hints (kept from `declare`) overlaid by the `WeHints` _instance_ in the dataset (`/WEHINTS(ENTITY="e")` — ordinary instance data, customized = instance exists)                                                                 |
| `setInterpretationHints`              | `EMIT` upsert of that instance (`customized` = its presence)                                                                                                                                                                                         |
| `resetInterpretationHints`            | `EMIT DELETE(INSTANCE <hints-id>)`                                                                                                                                                                                                                   |
| `shapes`                              | `createJsonShapeStore` — `Shape` records are ordinary entities → instance trees (no new signals)                                                                                                                                                     |

## `profiles`

The spec's home scope answers only `/ME` and `/SCOPE` (both impls refuse other
asks) — there is no profile signal. The honest form that exists: profiles are
instance data in the **root scope** — a `PROFILE` shape
(`AGENT`, `FIRST_NAME`, `LAST_NAME`, `HANDLE`, `BIO`, `AVATAR`, `COVER_IMAGE`,
`LOCATION` fields).

| member             | mapping                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `publish(fields)`  | `EMIT` upsert the `PROFILE` instance with `AGENT = selfId()`                                                   |
| `get(did)`         | `ASK /PROFILE(AGENT="did")` on the root scope → blank summary when absent (the port's own "no profile" answer) |
| `uploadFile(file)` | `RESOLVE PUT` the file payload on the root scope → its `mem://` address                                        |

Other agents' profiles live in _their_ nodes — `get(did)` can only answer a profile
this agent's scopes already carry, which is all the port can promise here.

## `ephemeral`

| member                       | mapping                                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ephemeral(dataset)`         | per-dataset `EphemeralScope` over `SIGNAL`/`on('signal:…')` — not null                                                                                   |
| `channel(tag).publish(msg)`  | `EMIT`-less `SIGNAL(TAG "tag", PAYLOAD(JSON "<msg>"))` broadcast — own view never receives its own signal (verified), so `no-echo` holds by construction |
| `channel(tag).send(did,msg)` | `SIGNAL(…, TO "did")` — native unicast on both impls                                                                                                     |
| `onMessage`                  | `scope.on('signal:' + tag)`; `JSON` payload node decoded back                                                                                            |
| capabilities                 | `fanout: true`, `unicast: 'native'`, `reliability: 'unreliable'` (fire-and-forget, no ordering guarantee)                                                |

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
| `workflows`                                                                                                      | **implemented** by re-exporting `@we/backend-inmemory`'s `createInMemoryWorkflowPort` — We workflow definitions are ordinary records over the entity layer, so the port runs unchanged on top of this backend's signal-driven entities                                                                                                                                                                                                                  |
| `schemas.shapes`                                                                                                 | implemented (ShapeStore over `Shape` entity records — see schemas)                                                                                                                                                                                                                                                                                                                                                                                      |
| `runtime`, `models`, `transcription`, `languageModel`, `agents`, `interpretation`, `call`, `identity`, `persons` | **omitted** — no signal covers them; the contract allows absence                                                                                                                                                                                                                                                                                                                                                                                        |

## Cannot be said with the signals today (summary list)

1. `agentSession.signUp` / `signIn` / `signOut` — no credential/session signal
   (by design in the spec: sign-in is the host's).
2. `lifecycle.members` — no membership listing signal.
3. `schemas.refreshSpace` for an _already-installed but changed_ shape —
   no shape-amendment op (`CREATE(SHAPE)` same-name → `already-exists`). The
   missing half wants an `AMEND`/`UPDATE(SHAPE)` op — proposed in the report.
4. `schemas.interpretationHints` — said _via data_ (a `WeHints` instance), not
   via shape defs: spec SHAPE has no per-PROPERTY `INTERPRETATION_HINT` and no
   shape update. (Decided: data approach — no spec change needed.)
5. `references` for a _foreign_ predicate — only fields whose symbol names the
   predicate's owner declared can be enumerated; an inbound statement written
   under an unknown symbol cannot be found (`/*(*="v")` is not in the grammar).
   Same residual gap for `delete`-cascade: statements pointing at a deleted
   record under symbols this backend did not declare stay behind.
6. `setRelation`/`SET` semantics under co-authorship: `SET` replaces only the
   emitter's own statements (spec §8.17) — a second author's membership
   statements coexist. Faithful to the spec; a We record is single-author in
   practice.
7. `workflows.remove` — no `DELETE(FLOW)` signal (if the port ships).
8. DESCRIBE gives no per-shape _instance count_ — `workflows.list`'s `records`
   is answered by an ask (COUNT), fine.
9. Ordered-relation order under concurrent `ADD` from two agents is the scope's
   merge (on AD4M: the linked-list CRDT); the spec only fixes one writer's order.
10. `RESOLVE` only speaks the `mem` language on these impls — a `format:'file'`
    property therefore stores `mem://`/`expr` addresses; any other language is
    the scope's business (DESCRIBE CAPABILITIES lists them).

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
  package entry points.
