# @we/entities — Entity Authoring Conventions

Rules and patterns for authoring WE's entities in this package.

**The vocabulary, in three words.** An **entity** is a type — a kind of thing that can be stored. A
**record** is one instance of one. A **block** is an entity whose records can be authored inline
inside a composed document; it is a flag on an entity, not a second kind of declaration.

"Model" is not one of them. It means an AI model, everywhere in WE.

## Directory Structure

```
src/
├── manifest/        ← THE SOURCE OF TRUTH — authored, per-entity neutral schemas
│   ├── <Entity>.ts  ← one module per entity: schema + prose + codegen facts
│   ├── shared.ts    ← WeNode's shared relations, declared once
│   ├── defs.ts      ← the CoreEntityDef shape a module exports
│   ├── types.ts     ← GENERATED neutral interfaces — the model contract (generate:types)
│   ├── base.ts      ← WeNodeRecord over @we/backend-shared's RecordInstance
│   └── index.ts     ← assembles CORE_MANIFEST (imported as '@we/entities/manifest')
├── index.ts         ← entity proxies, typed by the contract — never by any backend's classes
├── entityRegistry.ts ← where backends register implementations, transactions, file storage
├── constants.ts     ← shared URIs and constants
└── utils/           ← helper functions (transforms, normalisation)
```

This package has **no `@coasys` dependency**. The AD4M classes generated from this manifest live in
`@we/backend-ad4m` (`src/entities/`, rebuilt with `pnpm --filter @we/backend-ad4m generate:classes`),
beside the adapter that registers them — as any backend's implementations live beside their
adapter. The conformance assertions holding them to `manifest/types.ts` live there too.

## Authoring an entity — edit the manifest, generate the class

The decorated classes in `@we/backend-ad4m`'s `src/entities/` are build artifacts. To change an
entity, edit its module under `src/manifest/` — schema, defaults, interpretation hints and the
design prose all live there — then run both generators:

```sh
pnpm --filter @we/entities generate:types
pnpm --filter @we/backend-ad4m generate:classes
```

A new entity needs more than this: see [Adding a New Entity](#adding-a-new-entity).

Doc comments in the manifest module are lifted into the generated class, so IDE hovers keep
working. `coreManifest.test.ts` (backend-ad4m) holds the generated classes and the manifest's
_runtime_ compilation in exhaustive agreement — a stale or wrong generation fails there, with
predicates, hints, defaults and storage behaviour all compared.

Codegen-only facts (TypeScript optionality, union aliases, accessor-method interfaces, typed
relation arrays) ride beside the schema in each module's `CoreEntityDef` — see `manifest/defs.ts`.
They shape the generated class; the neutral schema itself stays free of TypeScript.

## The neutral type surface

`generate:types` emits `src/manifest/types.ts` — one interface per entity (`SpaceRecord`,
`TaskBlockRecord`, …) over the neutral base in `manifest/base.ts`. These ARE the model contract:
fields only, deliberately, since relation accessors and query sugar are backend ergonomics.
`conformance.ts`, beside the generated AD4M classes in `@we/backend-ad4m`, holds them to these
interfaces with type-level assertions, so a class drifting from its interface fails the typecheck.
A new backend implements these interfaces — runtime-compiled the way `@we/backend-inmemory` does,
or generated the way the AD4M lane is — and registers its implementations in the entity proxy
registry; consumers never notice which.

## Structured values — `type: 'json'`

A property that holds a list or an object — a space's enabled modules, a block's marks, a route's
bends — is declared `type: 'json'`, and every caller reads and writes it as the value. Nobody
parses or serialises it: how it is stored is each backend's business, and the rule they all keep
is written beside `WriteValue` in `@we/backend-shared`'s `recordContract.ts`. In short:

- It reads back as the value it was written as, and its generated type is `unknown` — whoever wrote
  it may not have been this code, so a reader narrows it (`Array.isArray`, a small `…Of` helper).
- It has no `default` (the manifest refuses one). Unwritten, and written `''` or `null`, it is
  absent; an empty list or object is a value, so "none" and "not decided" stay two things.
- Text written to one is taken as JSON and refused when it is not; stored text that does not parse
  reads as absent, reported once.
- The whole value is the unit, so two people writing at once keep the later value. That is the
  right trade for a setting somebody changes occasionally. Something two people edit at the same
  moment, or that anything filters on, wants records or a relation instead (see Relations below).

## Blocks are entities, with one extra capability

`blockable: true` on an entity's schema says: **a person can create one of these fresh, inline,
while authoring a document.**

That is the whole distinction, and it is deliberately a flag rather than a folder. These lived in
two sibling directories — `entities/` beside `blocks/` — for a long time, which read as two kinds of
declaration when the manifest has only ever had one map with all of them in it. Worse, it made
blockness a fact about a file's _location_, which meant the rule below could not be checked by
anything.

### What the flag obliges

A `version: number` property, enforced by `validateManifest`. Blocks are edited collaboratively
inside a document, so resolving two concurrent edits needs a counter to compare; an entity that is
never composed is written by one owner at a time and needs none. This was prose here that nothing
enforced.

### The deciding question

> **"Can a person meaningfully create this fresh, inline, while authoring a document?"**

- **Yes** → `blockable: true`, and give it a `version`. `TextBlock`, `TaskBlock`, `ImageBlock`.
- **No** → leave it off. `Space`, `Signal`, `Template`.

Being blockable does **not** mean the entity only exists inside documents. `LocationBlock` is
referenced by `Space.location`, `TaskBlock` renders standalone on a task board — both are ordinary
records that also happen to be composable. The flag adds a capability; it takes nothing away.

`Space` is the canonical borderline case: one _could_ be created from a document, but doing so has
infrastructure consequences (registering SDNA, creating a dataset, optionally publishing a
neighbourhood) that inline authoring cannot carry. So it is not blockable.

### The other half of blockness

`blockable` is the _data_ half. Rendering one in the block editor needs Display and Input components
registered through `registerBlock()` in `@we/block-shared`. The two are separate on purpose: a
backend reading the manifest learns which entities are composable without loading any UI at all.

### EmbedBlock — the bridge

`EmbedBlock` is the block whose purpose is to embed a **reference** to a record by its stable
identifier. The renderer resolves the reference lazily.

```ts
// A task from some space, shown as a card in a document
EmbedBlock {
  target: 'we:<datasetKey>/TaskBlock/<id>',
  targetType: 'TaskBlock',
  label: 'Book the hall',
  displayMode: 'card',
}
```

`target` is a record reference (`recordRef` in `@we/backend-shared`). `label`, `thumbnail`,
`sourceAuthor` and `sourceName` are a snapshot taken when the thing was embedded, so the card draws
at once without reading another dataset. A page from the web uses `url` instead of `target`.

---

## Base Classes

### `WeNode` (base for all entities)

An entity's `base` is `'WeNode'` when people may reply to it, react to it or file it: content, and
vocabulary such as `Topic`. It is `'Ad4mModel'` for a record that only supports others: a setting, a
signal, a placement, a role or a policy.

`WeNode` provides:

- `responses: string[]` — what was made in response to the node: replies, a call about it (`we://response`)
- `thread` / `inThread` — every response under a thread's subject, at any depth (`we://thread`)
- `partOf` — the collection the node is part of (`we://child` read backwards). Empty on a response:
  a response is a child of nothing, and where it was said is its thread subject's `partOf`. See
  `docs/architecture/relations.md`
- `signals: string[]` — HasMany relation for signal IDs
- `runs` / `generatedBy` — what a model was asked to do about the node, and the run that wrote it
  (see "What a model made" below)

These are always present on every model instance but are only surfaced in the UI where contextually appropriate (e.g. a `LocationBlock` pin on a map might not show a thread of responses, but the data is there if needed in future).

### `author` is a device; the person is resolved

A record's `author` is the device key that signed it, and stays that: queries, `$query`
author filters and the write check all match on it. A person who writes from two computers is two
device keys listed in one key log, whose own id is the person. WE turns the one into the
other wherever a record is _shown_. Through `PersonPort`, `$agent` and `profileStore.profileFor`
answer an author with the person's profile (`did` is the person, `device` the key that signed), and
the Feed groups by person. A template sees no devices: `identity.profiles` and `$agent` answer a
device's DID with the person's profile, `identity.memberDids` lists one DID per person, and "mine"
is `author in identity.ownDids`, never `author == me.did` (an operation's is `invokerDids`, below). A key that no log lists is its own person, so
nothing changes for an agent without a key log. Where the backend could not confirm a signature, a
display read says so (`cantCheck`, `flagged`) and a byline draws a quiet mark.

---

## What a model made

A record a model wrote on somebody's behalf says so, one way, whatever wrote it. **Whoever writes
it marks it, in the same write, and the run's `kind` says what kind of writing it was.**

- **`ModelRun`** is one time a model was asked to do something: its `kind` (`extraction`,
  `transcription`, `chat`, `agent`), the model, what started it, how it ended (`outcome`), how many
  records it made (`recordCount`), a per-kind `detail`, and, where the writer keeps it, the exchange
  (`prompt`, `output`). What it was about holds it in its `runs`.
- **`generatedBy`**, on every `WeNode`, is the run that wrote the record. A writer sets it in the
  create itself (a to-one, as the run's id), so the record is never seen
  unmarked. The author stays the person: `author` is who it was made for, `generatedBy` that a model
  did the writing.
- **`Amendment`** is a run's change to a record that already existed, one per property, with the
  value it replaced. Hung off what it was made from (`CollectionBlock.amendments`, for a call), or
  standing alone, naming its `run`.

The writers today:

| Writer                                  | Run                                                | Marked                                                                                                                                 |
| --------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The agent's data tools                  | the conversation's, `agent`                        | what they create; what they change is an `Amendment`                                                                                   |
| The editor's own chat                   | one per reply, `chat`, hung off the chat           | the reply's `TextBlock`; the person's messages carry nothing                                                                           |
| The transcriber                         | one per speaker, call and model, `transcription`   | each spoken line, beside `source: 'spoken'`                                                                                            |
| An interpretation pass somebody presses | one per pass, `extraction`, opened before the pass | what the pass _made_, by the backend (`run` on the interpretation port), since only it knows which records it made rather than matched |

Ask **`generatedRun(record)`** (`@we/entities`, and the host expression function of the same name)
rather than reading the relation. It answers "did a model write this"; what kind of writing is the
run's `kind`, so a surface hiding replies an assistant wrote filters on it rather than on
`generatedRun` alone, which would hide every transcript too. Lineage stays separate:
`extractedFrom` says which call a record came out of, and is not provenance.

Two gaps, both in what a backend does rather than in the shape:

- **A pass a standing watch runs is not marked.** A watch is configured once per call, and its run is
  written when the pass settles, after the records are, so nothing names the run while they are
  written. Its records keep their `extracted` link.
- **Not every backend marks what a pass made.** The AD4M adapter does; a backend without
  interpretation has nothing to mark. The conformance suite has no interpretation cases, since they
  need a language model, so this is checked by the adapter's own tests.

A template edit is not an amendment: a template is one document with its own `version` history.

---

## Naming Conventions

| Type             | Suffix    | Example                          |
| ---------------- | --------- | -------------------------------- |
| Blockable entity | `*Block`  | `LocationBlock`, `TaskBlock`     |
| Any other entity | none      | `Space`, `Signal`                |
| Utility function | camelCase | `resizeImage`, `normalizeSignal` |

The `*Block` suffix is convention, not mechanism — `blockable: true` is what anything reads. Keep
them in agreement: a suffix without the flag is a lie the compiler cannot catch.

---

## Property URIs

Every property in a core manifest module names its predicate, in the `we://` namespace. Use snake_case
for multi-word predicates:

```ts
name: { type: 'string', predicate: 'we://name', default: '' },
startDate: { type: 'string', predicate: 'we://start_date', default: '' },
```

**Prefer generic, reusable predicates.** When two entities share the same semantic concept (e.g. `name`, `description`, `url`), use the same predicate — this enables graph pattern queries across types. For example, querying `?node we://name ?name` returns names from `LocationBlock`, `Theme`, `TagBlock`, and any future entity without knowing the type in advance.

---

## Relations — three tiers, and choosing between them

Before adding a relation, read
[`docs/architecture/relations.md`](../../docs/architecture/relations.md). A connection between two
records can live in three places and they are not interchangeable:

|                                      | Authored by             | Query by it                     | Carries its own data |
| ------------------------------------ | ----------------------- | ------------------------------- | -------------------- |
| Free-text label on a `Relationship`  | any member              | no                              | yes                  |
| A community-named `RelationshipType` | the community           | `where: { relationshipTypeId }` | yes                  |
| A relation declared here             | whoever owns the schema | fully                           | **no**               |

The deciding question is not scale — it is **whether the connection is a fact about the _type_ or a
claim about a _pair_**. "Every task may have an assignee" is the first and belongs on the entity.
"This task came out of that call" is the second, was made by a person after both records existed,
and belongs in a record of its own.

Two consequences worth knowing before you declare one:

- **A declared relation has no identity.** No author, no date, nothing to comment on, nothing to
  rate. If the connection can be disputed or attributed, declaring it throws that away — and no
  amount of extra properties on either end brings it back.
- **A reified relation has no query pushdown.** No `include` hydration, no ordering by a related
  property, no count projections. If you will query _by_ it, declare it.

`Relationship`, `Placement` and `Signal` are all the reified form, and each names in its own header
why it is not a declared relation. `RelationshipType` and `SignalType` are the middle tier.

---

## What a record is: its type statement

Every record says what it is with one statement, `rdf:type` and its record type's IRI, as the Records
spec's RDF reading has it (`docs/spec/records/rdf.md`). A manifest declares nothing for it: the type's
IRI is its namespace followed by its name (`we://TaskBlock` for a core type), and the generated class
writes it with the graph SDK's `@Flag`, which takes any predicate and value:

```ts
@Model({ name: 'LocationBlock', namespace: 'we://' })
export class LocationBlock extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://LocationBlock' })
  flag: string = '';
```

Rules:

- Never write it by hand: `pnpm --filter @we/backend-ad4m generate:classes` emits it from the manifest,
  and the manifest compiler writes the same statement for a module's or a space's types.
- An abstract type has none (it has no records of its own). A type from a vocabulary outside WE whose
  records carry no type statement says `typed: false`, and is then known by its required fields.
- The class names its namespace (`@Model({ namespace })`), or the SDK would take the type
  statement's `http://www.w3.org/…` for it.

---

## Declaring an operation

A compound write — a board and its columns, a vote that replaces the voter's last one, a post and
its blocks — is declared as data in the manifest, beside `entities`, rather than written as store
code. One runner (`runOperation`) runs it on every backend, inside one transaction, with every write
through the backend's write check (see `docs/architecture/space-policy.md`). Templates, stores and
agent tools then make the same writes the same way.

```ts
export const CORE_OPERATIONS: Record<string, OperationDefinition> = {
  makeBoard: {
    description: 'A board and a column for each state.',
    params: { title: { type: 'string', required: true }, columns: { type: 'list', required: true } },
    errors: { untitled: 'A board needs a title.' },
    steps: [
      { check: { condition: { $: "trim(title) != ''" }, error: 'untitled' } },
      { create: { as: 'board', entity: 'CollectionBlock', fields: { kind: 'board', title: { $: 'title' } } } },
      {
        forEach: {
          in: { $: 'columns' },
          as: 'col',
          steps: [
            {
              create: {
                as: 'column',
                entity: 'CollectionBlock',
                fields: { kind: 'column', title: { $: 'col.title' } },
              },
            },
            {
              link: {
                entity: 'CollectionBlock',
                id: { $: 'board.id' },
                relation: 'children',
                target: { $: 'column.id' },
              },
            },
          ],
        },
      },
    ],
    returns: { $: 'board.id' },
  },
};
```

- **Where.** Core operations go in `src/manifest/operations/`, listed in its `index.ts`, and reach the manifest as
  `CORE_MANIFEST.operations`. A module's go in its contributed manifest, a bundle's in its
  `operations`. Keys are bare names; the host assigns the namespace (`core`, the module's id, the
  bundle's id), so they run as `core.makeBoard`, and a manifest cannot claim another's names.
- **Data, nothing else.** Plain JSON: a value is a literal, `{ $: '…' }` an expression. The test in
  `tests/operations.test.ts` checks every core operation survives a JSON round trip unchanged, since
  another implementation reads exactly that.
- **The steps** are a closed set: `find`, `create`, `update`, `delete`, `link`, `unlink`, `setRelation`,
  `forEach` (at most three deep), `check` and `call`, each with an optional `when`. A `find` reads
  committed state and never the operation's own writes; reach what an earlier step made by the name
  its `as` bound. `link`, `unlink` and `setRelation` are for to-many relations; a to-one relation is a
  field.
- **What an expression may read:** the params, `invoker`, `invokerDids`, `invokedAt`, earlier steps'
  `as` names, and a `forEach`'s item. No stores, no `me`, no `local`, and core functions only — an
  operation means the same on every host.
- **Who the invoker is.** `invoker` is the key the writes are signed with; `invokerDids` is every DID
  that is the invoker, that key first and the person last. Match authorship against the whole list
  (`own` on a delete does; a find for "somebody else's" is `author: { not: { $: 'invokerDids' } }`),
  and a grant against the person alone (`agent: { $: 'last(invokerDids)' }`). Never `author ==
invoker`: a post written on the person's other computer would be somebody else's. The host fills
  both, never the caller.
- **Ids.** A created record's id is derived from the invocation and the step (`deriveRecordId`), a
  `forEach` contributing each item's key (the loop's `key` expression when it has one, else
  `item.id`, else `item.key`), never its position. Give every list item a stable key.
- **What it may not do:** write `Policy`, `Role`, `RoleGrant`, `RoleRevocation` or `Wiring`, call itself through any chain of
  calls, or reach a host function. What stays code is listed in the operations format: uploads,
  derived fields, diffs and merges, service calls, optimistic holds and undo.
- **Checking.** `validateOperations(manifest, { namespace, external, operations })` is the static
  check — every name bound, every entity, field and relation known, every call resolved, no cycle —
  with a path to each problem. `effectSummary` says what an operation may write, which the host maps
  to the capability group a template needs to invoke it.
- **The spec.** What another implementation must do to run the same operations, and the vectors it
  runs to prove it: [`docs/spec/operations/`](../../docs/spec/operations/README.md). A change to the
  format, the runner's semantics or a core function changes the spec in the same PR.

## Adding a New Entity

1. **Declare it.** Create `src/manifest/<Name>.ts` exporting a `CoreEntityDef`. Choose the `base` (see
   [Base Classes](#base-classes)), write each `we://` predicate out, and ask the blockable question
   above: if yes, `blockable: true` **and** a numeric `version`, which `validateManifest` requires
   together. Facts only the generated class needs (`optional`, `unions`, `methodRelations`,
   `typedArrays`) are described in `src/manifest/defs.ts`.
2. **Assemble it.** Import it in `src/manifest/index.ts` and add it to `CORE_DEFS`. Exporting it alone
   does nothing.
3. **Generate its type.** `pnpm --filter @we/entities generate:types`
4. **Give it a stand-in.** Add its type and its `defineEntity` line to `src/index.ts`, typed by the
   `M.<Name>Record` that step 3 wrote.
5. **Generate its AD4M class.** `pnpm --filter @we/backend-ad4m generate:classes`, with the workspace
   packages it depends on already built.
6. **Say which datasets hold it.** Add the class to `SPACE_MODELS`, `ROOT_MODELS` or both in
   `packages/backend-system/ad4m/src/sdnaEntities.ts`. An entity in neither is never registered, so
   nothing can store it; `coreManifest.test.ts` there fails. The in-memory backend needs no such step.
7. **Join the lists it belongs in.**
   - Not content (a setting, a vocabulary, a record of how something is drawn): `WE_PLUMBING_CLASSES` in
     `packages/app-shell/src/shared/kernels/recordCatalog.ts`, and `CONFIGURATION` in
     `packages/agent-tools/src/space/dataToolset.ts`.
   - A small set that is always read whole: `VOCABULARY` in
     `packages/schema-system/shared/src/cli/query-audit.ts`.
   - Who may do what: `GOVERNANCE_CLASSES` in `packages/backend-system/shared/src/policy.ts`.
   - Blockable: its Display and Input components, through `registerBlock()`.
8. **Regenerate what lists the record types.** `pnpm --filter @we/ai-context generate-context`, then
   `pnpm --filter @we/template-conformance record`, whose contract vectors include them.
9. **Check it.** Run the tests of `@we/entities`, `@we/backend-ad4m`, `@we/template-conformance` and
   `@we/app-shell`, then `pnpm build` and `pnpm typecheck`.

`WeNode` is the exception to step 5: its AD4M class is written by hand, so a change to
`WE_NODE_RELATIONS` in `src/manifest/shared.ts` is made again in
`packages/backend-system/ad4m/src/entities/WeNode.ts`.
