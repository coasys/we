# Operations: conformance

The operations suite is a set of **vectors**: language-neutral JSON cases, each an operation, the
records a dataset starts with, an invocation, and what a conforming implementation produces from
them, the outcome and the records the dataset ends with. Another implementation runs every vector
and compares; it conforms when every vector matches.

The vectors are authoritative where this prose and they disagree ([Conventions](../README.md#conventions)).
They were recorded on the reference implementation and are re-recorded only on purpose, so a change
to one is a change to the contract.

**A vector is only as right as the review it had.** Being recorded from the reference, it carries
whatever the reference got wrong. So an implementation that disagrees with a vector opens a question
about the spec, and the vector is not re-recorded to match either side until that question is
answered: what the spec says the case should produce, and which implementation, if either, does. Until
then the disagreeing implementation lists the case as a known gap, saying what it produces, as for any
other gap.

Every file of the suite is self-describing and versioned as one set ([Vector sets](../README.md#conventions)):
it names its JSON Schema beside it, and needs nothing but the files of the set to run. How each kind
of file is run is [the runner](#the-runner).

Beside them, five suites need no backend: the [core-subset expression
vectors](#the-core-subset-expression-vectors), the [static checks](#the-static-check-vectors), the
[effect summary](#the-effect-summary-vectors), the [id derivation](#the-id-vectors) and the [RDF
reading](#the-rdf-vectors). A conforming implementation passes all six.

## Two profiles

The vectors test two things, and keep them in separate files:

- **The format.** [`operations.json`](../../../packages/backend-system/conformance/vectors/operations/operations.json)
  and [`effects.json`](../../../packages/backend-system/conformance/vectors/operations/effects.json)
  run the format's rules over a few neutral entities (`Item`, `Card`, `Label`, `Status` and the
  access-control entities) and operations written for the suite. They name nothing of WE's domain.
  **An operations-only host MUST pass these**, with the static-check, id and RDF vectors and the
  core-subset expression cases.
- **WE's core operations.** [`we-core/operations.json`](../../../packages/backend-system/conformance/vectors/operations/we-core/operations.json)
  and [`we-core/effects.json`](../../../packages/backend-system/conformance/vectors/operations/we-core/effects.json)
  run WE's own `core.*` operations over WE's entities (`CollectionBlock`, `Signal`, `TaskState`…),
  and read their effects through WE's permission table. They are conformance to WE's domain, not to
  the format: a host that adopts WE's manifest and core operations passes them too, and an
  operations-only host MAY skip them.

Two files rather than a tag on each case, because what a case shares differs between the halves: the
entities, the policy and, for effects, the permission table are each file's own.

## The file

Each operations vectors file is one JSON object, the same shape in both profiles:

```json
{ "$schema": "./operations.schema.json", "family": "operations", "version": "1.1.0", "spec": { … },
  "about": "…", "compare": { … }, "entities": { … }, "protectedEntities": [ … ], "policy": { … }, "cases": [ … ] }
```

The first six members are every file's of the set: the schema the file is valid against
([`operations.schema.json`](../../../packages/backend-system/conformance/vectors/operations/operations.schema.json),
named relative to the file), the family, the set's version ([Versions](#versions)), the spec version
the cases pin, a sentence on how a case is run, and the comparison rule ([Comparing](#comparing)).
What every case shares:

| Key                 | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entities`          | The entity schemas the cases run against, in the [data model](README.md#the-data-model): every entity a case seeds, observes or names in a step (its own operations' and the ones they call), and every entity a relation of those targets. Each is `{ "properties", "relations", "abstract"?, "blockable"? }`, inheritance already applied; a property is `{ "type", "required"?, "default"? }` and a relation `{ "target", "cardinality", "ordered"?, "reverseOf"? }` (an empty `target` is untyped). The dataset has these record types and no others. |
| `protectedEntities` | The access-control entities ([Protected entities](execution.md#protected-entities)). Each is in `entities`.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `policy`            | The write check every case runs under ([below](#the-write-check)): `{ "rules", "invoker": { "member", "roles" } }`.                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Each case:

| Key            | Value                                                                                                                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | The case's name, unique in the file.                                                                                                                                                                                                                                                                           |
| `note`         | One sentence saying what the case shows.                                                                                                                                                                                                                                                                       |
| `manifest`     | `{ "version", "operations" }`: the case's operation and any of the suite's that it calls. Register its `operations` under the namespace `conformance`, with the file's `entities` as its entities.                                                                                                             |
| `calls`        | An object of qualified name to operation definition: every operation outside the suite that the case's operations call, at any depth (WE's, in `we-core`; none in the format's file). Register each under the namespace its name gives (`core.thread` as `thread` in `core`).                                  |
| `dataset`      | The records the dataset starts with: a list of `{ "entity", "id", "fields", "relations"? }`.                                                                                                                                                                                                                   |
| `operation`    | The bare name of the operation to run; it runs as `conformance.<operation>`.                                                                                                                                                                                                                                   |
| `args`         | The invocation's `args`.                                                                                                                                                                                                                                                                                       |
| `completion`   | Optional. Run as a workflow's completion ([Execution](execution.md#run-as-a-workflows-completion)): `{ "record", "entity", "args"?, "receipt"? }`, the record that completed and its entity, the call's args (evaluated against `this` and `receipt`, and used in place of `args`) and the receipt.            |
| `invoker`      | The invocation's `invoker`: `did:example:invoker`, or another name for a case about a record somebody else made ([below](#running-a-vector)).                                                                                                                                                                  |
| `invokerDids`  | Optional. The invocation's `invokerDids` ([Who the invoker is](execution.md#who-the-invoker-is)), with `did:example:invoker` read as the runner's key like any other place the file names it. Absent: none is passed, and the run binds `[invoker]`.                                                           |
| `invocationId` | The invocation's `invocationId`.                                                                                                                                                                                                                                                                               |
| `invokedAt`    | The invocation's `invokedAt`.                                                                                                                                                                                                                                                                                  |
| `concurrent`   | Optional. Records another writer commits while the operation runs, in the shape of `dataset`'s ([Running a vector](#running-a-vector), step 3).                                                                                                                                                                |
| `domain`       | Optional. The dataset's identity domain ([Identity ids](execution.md#identity-ids)), or `{ "arriving": true }` for one whose domain has not arrived. Absent: the dataset has none.                                                                                                                             |
| `version`      | Optional. The invocation's `version`. Absent: none is passed.                                                                                                                                                                                                                                                  |
| `deniedChosen` | Optional. Entities the host refuses this caller when a step chooses them at call time ([Chosen entities](execution.md#chosen-entities)). Absent: every entity the `oneOf` admits is written.                                                                                                                   |
| `inverse`      | Optional. `true`: run asking for the inverse ([Inverses](execution.md#inverses)); a successful `outcome` then also carries `inverse` (the recorded inverse, or `null`) and `destroyed`.                                                                                                                        |
| `revert`       | Optional. An inverse to replay instead of running an operation ([Replaying an inverse](execution.md#replaying-an-inverse)), with `invocationId` as the replay's. `operation` is then `revert` and `manifest.operations` empty; `outcome` is `{ "applied": true, "inverse", "ids" }` or `{ "applied": false }`. |
| `retired`      | Present only on a case that no longer holds, which is then `{ "id", "note", "retired" }` and nothing else: why, and the case that took its place. Its id is never reused. Run nothing for it.                                                                                                                  |
| `observe`      | What to read back afterwards: a list of `{ "entity", "fields", "relations" }`. `fields` may name `author`.                                                                                                                                                                                                     |
| `outcome`      | `{ "result": … }` when the operation succeeds (with `inverse` and `destroyed` for a case asking for them), or `{ "error": { "class", "code" } }` when it fails.                                                                                                                                                |
| `records`      | What the reads in `observe` produce: an object of entity name to a list of observed records.                                                                                                                                                                                                                   |

## Running a vector

For each case, on a fresh, empty dataset holding the file's `entities`:

**The invoker.** The runner runs each case as one key of its own, which plays the invoker: wherever
the file names the invoker (in `args`, `dataset` and `concurrent`), the runner puts that key's id,
and wherever that id comes back (in the outcome and the records observed), it reads it as the
invoker's name. That key writes the seed records, so they are the invoker's, and the operation is
invoked as it, so what it creates is the invoker's too ([Invocation](execution.md#invocation):
the invoker is the key making the call).

A case whose `invoker` is another name (`did:example:visitor`) is about what may be done to a record
somebody else made: the seeds are still written by the runner's key, as `did:example:invoker`'s,
and the operation is invoked with `invoker` set to that other name as it is written. Such a case
fails before it writes anything, so the runner's key remains the only writer — unless its
`invokerDids` names `did:example:invoker`: the runner's key is then another of the invoker's
keys, a device the seeds were written on, and the case may write as it.

1. **Seed.** As that key, and with no write check, create every record in `dataset`, with the `id`
   given and its `fields`. Then, once all exist, set each record's `relations`: each key a to-many
   relation, its value the members' ids in order. Seeding is not part of the operation and is not
   judged by anything the case observes.
2. **Register.** Register `manifest.operations` under `conformance`, at `manifest.version`, and each
   entry of `calls` under its own namespace.
3. **Invoke** `conformance.<operation>` with `args`, `invoker`, `invokerDids` where the case gives it, `invocationId`, `invokedAt` and the
   dataset, under the file's policy. The dataset's identity domain is `domain`, and it has none when the
   case gives none. Pass `version` only when the case gives one. When the case has `deniedChosen`,
   the host refuses each entity it lists when a step chooses it (static `notGranted`). When the case has `concurrent`, commit those
   records outside the operation's transaction, as another writer, once the operation's first
   `expect` find has read and before the operation re-reads it.
4. **Outcome.** If the operation succeeds, its result is `{ "result": r }`, with `r` the
   operation's `returns` value and `null` when it returns no value. If it fails with an operation
   error, the outcome is `{ "error": { "class": …, "code": … } }`. Messages and `step` are not
   compared. Any other failure fails the case.
5. **Observe.** Whatever the outcome, for each entry of `observe`, read every record of `entity` in
   the dataset, and for each produce an object holding:
   - `id`;
   - each field in `fields` that has a value (absent, `null` and `''` are left out), `author`
     included;
   - each to-many relation in `relations` that has members, as the list of its members' ids: in the
     order the backend reads them when the schema in `entities` says the relation is `ordered`, and
     sorted by code point when it does not, since a set has no order to compare (a relation with none
     is left out);
   - each to-one relation in `relations` that has a value, as the record reads it without `include`:
     the one id ([Records: fields in a write](../records/writes.md#fields-in-a-write)), so a backend holding it any other way fails
     the comparison.

   Under `records[entity]`, list these sorted by `id`, by code point.

6. **Compare** the outcome with `outcome` and the observations with `records`, as JSON values: equal
   keys, equal values, lists in the same order ([Comparing](#comparing)).

**Ids are compared exactly.** A record the operation creates has an id derived from the invocation
([Ids](execution.md#ids)), so every implementation arrives at the same one, and a `result` naming a
created record names the same id. An id that differs is a failure of the derivation, not a detail.

**Code-point order** compares two strings by their Unicode code points, one at a time, a shorter
string first when it is a prefix of the other: `urn:example:Zed` sorts before `urn:example:alpha`.
Not a locale's collation.

**What is not compared.** When a record was written (`createdAt`, `updatedAt`) is each backend's to
stamp, so no case observes it. Error messages and `step` paths are each implementation's.

### The write check

Every case runs under the file's `policy`: `rules` is a policy document in the [policy spec's
format](../policy/format.md), and `invoker` the facts about the invoker other than who they are. Each
write is judged as a host judges it ([The write check](execution.md#the-write-check)): by the policy
spec's `judge(rules, request, { person, ...invoker })`, whose own vectors are the [policy
suite](../policy/conformance.md). `rules.permissions` is a list of
`{ "action", "by" }`; a write is allowed when a permission governing its action has a `by` that
reaches the writer.

- A write's action is `<Entity>.create`, `<Entity>.edit` or `<Entity>.delete`, or
  `<Entity>.<relation>.add` / `.remove` for a relation write.
- A permission naming the action exactly is the only kind that governs it. When none does, the
  wildcards do: `*` covers every action except the access-control entities'.
- `anyone` reaches every writer; `author` reaches the author of the record written, which for a
  create is the writer, and for a record the operation made earlier is the invoker; `{ "role" }`
  reaches a holder of that role, and `policy.invoker.roles` says which the invoker holds (none).

In the format's file: anyone may make any write, an `Item` may be deleted only by its author, and a
`Label` made only by a curator. WE's file has the same rules over its entities, `CollectionBlock` and
`TagBlock`. A write refused fails the operation with precondition `refused`, and nothing it wrote
lands.

## The cases

### The format's

[`operations.json`](../../../packages/backend-system/conformance/vectors/operations/operations.json),
over the neutral entities. **The runner's own rules**, over a few small operations written for the
suite:

| Case                | What it shows                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `create-and-link`   | Creates and links in a `forEach`; the ids the derivation gives for a board and its columns.              |
| `forEach-keys`      | The same invocation with the list reordered: every record gets the id it got before.                     |
| `upsert-existing`   | A `find` that matches skips a `when`-guarded `create`; `returns` gives what was found.                   |
| `upsert-missing`    | A `find` that matches nothing lets the guarded `create` run; `returns` gives what was made.              |
| `found-carries-id`  | A found record carries its `id`: a step reads it by name, and a `forEach` over found records keys by it. |
| `rollback-on-check` | A failed `check` fails with its named precondition error, and the record made before it does not land.   |
| `second-write`      | An `update` of a record created earlier in the same operation lands on it.                               |
| `strict-link`       | A strict `link` of a member fails as `alreadyLinked` and changes nothing.                                |

**The rules the cases above leave open**, over more of the suite's own operations:

| Case                           | What it shows                                                                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expect-holds`                 | An `expect` find that reads the same at the end lets the operation land.                                                                                               |
| `expect-changed`               | A record another writer commits after the `expect` find read fails the operation as `expectChanged`; nothing lands.                                                    |
| `find-scope-levels`            | A `scope` walk with `levels: [10, 10]` reaches children and grandchildren and stops; the anchor is not in it; `order` sorts across depths.                             |
| `find-scope-transitive`        | A `transitive` walk reaches everything under the anchor.                                                                                                               |
| `not-absent`                   | `NOT` over a comparison matches a record with no value for the field.                                                                                                  |
| `refused-write`                | A write the policy refuses fails as `refused`, and the record made before it does not land.                                                                            |
| `author-deletes-own`           | A record the operation made is the invoker's, so an author-only delete of it is allowed.                                                                               |
| `call-derived-id`              | A record made inside a `call` takes its id from the call's path (`0`, `c=conformance.note`, `0`); its author is the invoker.                                           |
| `when-false-create`            | A create whose `when` is false writes nothing, and its `as` reads as no value afterwards.                                                                              |
| `forEach-replay`               | `create-and-link` replayed onto a dataset holding its done column: the same id for that key, refused as `recordExists`, nothing added.                                 |
| `create-onto-held-id`          | A derived id a record of another entity already holds is refused as `recordExists`.                                                                                    |
| `protected-entity`             | A write to an access-control entity chosen at run time fails as static `protectedEntity`; nothing lands.                                                               |
| `relation-order`               | Four links written in the reverse of code-point order: an ordered relation keeps that order, an unordered one compares as a set, and records list in code-point order. |
| `identity-id`                  | A create keyed by `identity` takes its id from the entity and the slug, not the invocation.                                                                            |
| `identity-id-other-invocation` | Another invocation naming the same identity gets the same id as `identity-id`.                                                                                         |
| `identity-id-in-space`         | In a dataset with an identity domain (a space), the same identity gets another id, derived within it.                                                                  |
| `identity-space-not-ready`     | In a dataset whose identity domain has not arrived, an identity create fails as `spaceNotReady`; nothing lands.                                                        |
| `identity-twice`               | A second create of the same identity is refused as `recordExists`; nothing lands.                                                                                      |
| `identity-not-invocation`      | A record keyed by identity and one keyed by the invocation get different ids.                                                                                          |
| `move-keeps-place`             | An `unlink` with `moveTo` takes the record out of one holder and keeps the place an earlier `setRelation` gave it in the other.                                        |
| `move-links-at-end`            | An `unlink` with `moveTo` into a holder that does not hold the record puts it at the end.                                                                              |
| `move-from-nowhere`            | An `unlink` with `moveTo` and no `id` only puts the record in the holder.                                                                                              |
| `move-to-absent`               | An `unlink` whose `moveTo` gives no value fails as `malformed`, rather than putting the record nowhere; nothing changes.                                               |

**Every error code**, one case each where the cases above do not already end in it:

| Case                 | What it shows                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `update-missing`     | An `update` of a record that is not there fails as `notFound`.                           |
| `find-one-ambiguous` | A `find` with `one` that matches two records fails as `ambiguous`.                       |
| `strict-unlink`      | A strict `unlink` of a record that is not a member fails as `notLinked`.                 |
| `bad-args`           | Args missing a required param fail as `badArgs`.                                         |
| `unbound-name`       | An expression reading a name nothing binds fails as `unboundName` when it runs.          |
| `unknown-entity`     | A create of an entity the dataset has no type for fails as `unknownEntity`.              |
| `outside-one-of`     | A chosen entity its `oneOf` does not admit fails as `outsideOneOf`; nothing lands.       |
| `not-granted`        | A chosen entity the host refuses this caller fails as `notGranted`; nothing lands.       |
| `forEach-no-key`     | A `forEach` item with no key fails as `forEachKey`.                                      |
| `not-a-list`         | A `forEach` over a value that is not a list fails as `notAList`.                         |
| `call-depth`         | Calls nested seventeen deep fail as `callDepth`; the record at the bottom does not land. |
| `malformed-limit`    | A `limit` that is not a whole number fails as `malformed`.                               |
| `unknown-operation`  | A `call` to an operation nobody registered fails as `unknownOperation`.                  |
| `version-mismatch`   | An invocation for another version of the namespace fails as `versionMismatch`.           |

**What undoes a run**, each case asking for its inverse ([Inverses](execution.md#inverses)):

| Case                    | What it shows                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `inverse-update`        | An update records the fields as written and their before; a second edit keeps the first's before. |
| `inverse-clear`         | A field cleared is recorded as `null` written.                                                    |
| `inverse-create-leaf`   | A create with `inverse` records a `remove` expecting the record as the run left it.               |
| `inverse-create-plain`  | A create without `inverse`: the inverse is `null`, and nothing was destroyed.                     |
| `inverse-not-leaf`      | `inverse` on an entity a relation points at fails as `notLeaf`; nothing lands.                    |
| `inverse-delete-leaf`   | A delete with `inverse` records a `make` of the fields it names, with its `unless` evaluated.     |
| `inverse-delete-budget` | Kept fields over 16 KB: no inverse, and the run says it destroyed a record.                       |
| `inverse-delete-plain`  | A delete without `inverse`: no inverse, and destroyed.                                            |
| `inverse-relations`     | A link records an unlink, an unlink a link, a `setRelation` its members before.                   |
| `inverse-move`          | A move records the target taken out of where it went and put back where it was.                   |

**Deletes that destroy nothing**, each checked when it runs:

| Case                  | What it shows                                                                |
| --------------------- | ---------------------------------------------------------------------------- |
| `duplicate-healed`    | A true duplicate is deleted, and the run's inverse has nothing for it.       |
| `duplicate-differs`   | A record differing in a `same` field fails as `notDuplicate`; nothing lands. |
| `duplicate-elsewhere` | A record not under the same parent fails as `notDuplicate`.                  |
| `unanswered-deleted`  | A record holding nothing in the relations named is deleted.                  |
| `unanswered-answered` | A record holding something in one fails as `answered`; nothing lands.        |

**Replaying an inverse**, each case a `revert` ([Replaying an inverse](execution.md#replaying-an-inverse)):

| Case                       | What it shows                                                                                 |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| `revert-update`            | A set whose record still holds what was written puts back what it held, and answers its redo. |
| `revert-peer-change`       | A set a peer's change has broken fails its guard; the set beside it is not written either.    |
| `revert-groups`            | Groups replay last first, each against what the later one left.                               |
| `revert-remove`            | A remove of a record as made deletes it; its redo makes it again.                             |
| `revert-remove-holding`    | A remove of a record that holds something since is not applied.                               |
| `revert-remove-pointed-at` | A remove of a record a relation has come to point at is not applied.                          |
| `revert-make`              | A make writes the record again under a derived id, and answers the old id beside the new.     |
| `revert-make-back`         | A make whose `unless` matches a record is not applied.                                        |
| `revert-move`              | A move's inverse takes the target back to where it was.                                       |
| `revert-relate-changed`    | A relation set whose members changed is not applied, and the link before it is not written.   |

**Run as a workflow's completion**, each case a `completion` ([Run as a workflow's completion](execution.md#run-as-a-workflows-completion)):

| Case                         | What it shows                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `completion-args`            | The args are read from `this` and `receipt`, and the run writes as the completer.                                                |
| `completion-reads-relations` | A find scoped under the record reaches what its relations hold.                                                                  |
| `completion-by-id-in-list`   | A find by an id the record's relations hold reaches it.                                                                          |
| `completion-closed-read`     | A find by an id off the closed list fails as `closedRead` before it reads, and nothing lands.                                    |
| `completion-closed-write`    | A write to a record off the closed list fails as `closedRead`, and nothing lands.                                                |
| `needs-agreement`            | An operation with `agreement`, run straight, fails as `needsAgreement`, and nothing lands.                                       |
| `completion-agreed`          | Run as the completion of its agreement, it runs with the args its run kept (`receipt.params`).                                   |
| `completion-agreed-by-fewer` | Run as the completion of a move whose rule asks for less (`completion.agreed`), it fails as `needsAgreement`, and nothing lands. |
| `completion-params-reach`    | A completion about no record reaches a record its run's params name by id.                                                       |
| `completion-params-only`     | It reaches nothing else: a find by another id fails as `closedRead`.                                                             |

### WE's core operations

[`we-core/operations.json`](../../../packages/backend-system/conformance/vectors/operations/we-core/operations.json)
runs WE's own operations under the suite's namespace, for the shapes a community's data is mostly
made of:

| Case                                                      | Operation                     | What it shows                                                                                                                                                                                                              |
| --------------------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core-upsert-signal`                                      | `upsertSignal`                | With no reaction yet, makes one under the record and answers with its id.                                                                                                                                                  |
| `core-respond-replaces`                                   | `respond`                     | Removes the invoker's earlier answer on this record only, and makes the new one.                                                                                                                                           |
| `core-set-involvement-to-one`                             | `setInvolvement`              | Finds the pair on this record by its to-one in a `where`, and writes the new record's `node` as one id.                                                                                                                    |
| `core-set-involvement-own-off`                            | `setInvolvement`              | Taking the invoker off goes through the `own` delete; taking somebody else off through the plain one.                                                                                                                      |
| `core-set-own-involvement-off`                            | `setOwnInvolvement`           | Removes only the invoker's own involvement of the kind, with an `own` delete, so it is not destructive.                                                                                                                    |
| `core-create-record-relations`                            | `createRecord`                | Makes an inline entry of a to-many inside the operation, between the existing ones, in the order given.                                                                                                                    |
| `core-create-record-placed`                               | `createRecord`                | Writes an inline to-one as an edit of the new record, and places it on a canvas at the point given.                                                                                                                        |
| `core-connect-records-inline`                             | `connectRecords`              | Makes a record filled in inline for one of the connection's relations, and points the connection at it.                                                                                                                    |
| `core-create-post-reply`                                  | `createPost`                  | A reply: in its subject's responses and thread, a child of nothing, its block under it. Calls `core.thread`.                                                                                                               |
| `core-create-post-in-container`                           | `createPost`                  | In a collection: its child after what is there, its blocks in document order, a collection block's own under it.                                                                                                           |
| `core-update-post`                                        | `updatePost`                  | Edits a changed field, makes the new block, orders the blocks with `keep`, and deletes the one taken out (`own`).                                                                                                          |
| `core-update-post-changed-meanwhile`                      | `updatePost`                  | A root whose document somebody else saved since it was loaded still saves, and the result says `changedMeanwhile: true`.                                                                                                   |
| `core-update-post-unchanged-meanwhile`                    | `updatePost`                  | A root whose document is the one loaded says `changedMeanwhile: false`.                                                                                                                                                    |
| `core-update-post-not-asked`                              | `updatePost`                  | With nothing said about what was loaded, the result says `changedMeanwhile: false`.                                                                                                                                        |
| `core-update-post-not-mine-to-remove`                     | `updatePost`                  | Taking out a block somebody else wrote fails as `notOwn`, and nothing is saved.                                                                                                                                            |
| `core-delete-post`                                        | `deletePost`                  | Deletes the invoker's post and its blocks by `own` deletes, and leaves another post.                                                                                                                                       |
| `core-delete-post-replied`                                | `deletePost`                  | A reply by somebody else fails it as `othersBuiltOnIt`, before anything is deleted.                                                                                                                                        |
| `core-delete-post-involved`                               | `deletePost`                  | Somebody else on one of its blocks fails it as `othersBuiltOnIt`.                                                                                                                                                          |
| `core-delete-post-reacted`                                | `deletePost`                  | Somebody else's reaction on one of its blocks fails it as `othersBuiltOnIt`.                                                                                                                                               |
| `core-move-card`                                          | `moveCard`                    | A card leaves one column as a move (`moveTo`), joins another where dropped, and takes the bound column's state.                                                                                                            |
| `core-set-task-state`                                     | `setTaskState`                | Writes the state a move through the workflow left a task in, where there is no board.                                                                                                                                      |
| `core-update-task-state-not-admin`                        | `updateTaskState`             | Changing a state's approvals fails as `notAdmin` for an invoker who holds no admin grant.                                                                                                                                  |
| `core-update-task-state-revoked-admin`                    | `updateTaskState`             | A revoked admin grant does not count: changing an approver kind fails as `notAdmin`.                                                                                                                                       |
| `core-update-task-state-rename`                           | `updateTaskState`             | A rename and a colour need no admin grant.                                                                                                                                                                                 |
| `core-update-task-state-admin`                            | `updateTaskState`             | Changing a state's approvals succeeds for an invoker holding a standing admin grant.                                                                                                                                       |
| `core-add-task-state-evidence-not-admin`                  | `addTaskStateEvidence`        | Adding what a state asks to be there fails as `notAdmin` for an invoker who holds no admin grant.                                                                                                                          |
| `core-remove-board-column`                                | `removeBoardColumn`           | A column's cards go to the board, and the column is deleted, never a card.                                                                                                                                                 |
| `core-make-space-board`                                   | `makeSpaceBoard`              | With no board landmark, a board gathering from the space collection, a column per state, written in order through the board's `children` (a `link` per column, never a create under a parent), and the landmark naming it. |
| `core-make-space-board-existing`                          | `makeSpaceBoard`              | With a board landmark, the board it names, and nothing written.                                                                                                                                                            |
| `core-make-space-board-landmark`                          | `makeSpaceBoard`              | With `landmark` given, a board named by that landmark, beside the space's own board, which is left as it was.                                                                                                              |
| `core-place-card`                                         | `placeCard`                   | Edits the placement a canvas draws, removes the duplicate it outranks, answers with what it held.                                                                                                                          |
| `core-create-task-state-taken`                            | `createTaskState`             | Refuses a name whose slug a retired state still holds (`slugTaken`), and writes nothing.                                                                                                                                   |
| `core-mark-read-heals`                                    | `markRead`                    | Moves the oldest read marker to `invokedAt` and removes a doubled one.                                                                                                                                                     |
| `core-delete-records-any`                                 | `deleteRecords`               | Deletes records of two entities chosen at run time through `{ "category": "any" }`, and leaves the rest.                                                                                                                   |
| `core-move-under`                                         | `moveUnder`                   | Moves a record between holders through a relation named at run time, as one `unlink` with `moveTo`.                                                                                                                        |
| `core-create-task-state-column`                           | `createTaskState`             | With a board landmark, the board it names gains a column bound to the new state, through `core.addStateColumn`.                                                                                                            |
| `core-create-task-state-no-board`                         | `createTaskState`             | With no board landmark, the state and nothing else.                                                                                                                                                                        |
| `core-set-signal-type-retired`                            | `setSignalTypeRetired`        | Retires a reaction by its slug, and leaves every reaction given with it.                                                                                                                                                   |
| `core-set-space-interpretation`                           | `setSpaceInterpretation`      | A model turned on in what new conversations look for, from the fallback, needs no admin grant; answers what the space holds.                                                                                               |
| `core-set-space-interpretation-not-admin`                 | `setSpaceInterpretation`      | Switching interpretation off fails as `notAdmin` for an invoker with no admin grant, and changes nothing.                                                                                                                  |
| `core-set-space-interpretation-admin`                     | `setSpaceInterpretation`      | Switching it off, and a model out, succeeds for an invoker holding a standing admin grant.                                                                                                                                 |
| `core-set-collection-interpretation-root-not-admin`       | `setCollectionInterpretation` | The space's own collection fails as `notAdmin` for an invoker with no admin grant.                                                                                                                                         |
| `core-set-collection-interpretation-call`                 | `setCollectionInterpretation` | Any other collection — a call — needs no admin grant.                                                                                                                                                                      |
| `core-set-thread-mode`                                    | `setThreadMode`               | Writes how deep conversations may go.                                                                                                                                                                                      |
| `core-set-thread-mode-not-a-mode`                         | `setThreadMode`               | Anything but `flat` or `fractal` fails as `notAMode`, and nothing is written.                                                                                                                                              |
| `core-set-task-workflow-rule-not-admin`                   | `setTaskWorkflowRule`         | Fails as `notAdmin` for an invoker with no admin grant, and changes nothing.                                                                                                                                               |
| `core-set-task-workflow-rule`                             | `setTaskWorkflowRule`         | Writes the rule for an invoker holding a standing admin grant.                                                                                                                                                             |
| `core-create-space`                                       | `createSpace`                 | The space's record, its place and its own collection (interpreted as the record says new conversations start) in one, the collection named its `root`.                                                                     |
| `core-inverse-unset-sentinel`                             | `editRecord`                  | A placement field holding the old stored sentinel is recorded raw, as itself, so its undo writes back what the row held.                                                                                                   |
| `core-revert-unset-sentinel`                              | (a replay)                    | A set putting back the old stored sentinel compares and writes it raw.                                                                                                                                                     |
| `core-place-card-drawn`                                   | `placeCard`                   | Finds the placement the canvas draws, deletes the other beside it as a checked duplicate, edits the one drawn, and records an undo of the edit alone.                                                                      |
| `core-place-card-new`                                     | `placeCard`                   | Makes a placement under the canvas for a card with none, which an undo may delete again.                                                                                                                                   |
| `core-clear-placements`                                   | `clearPlacements`             | Takes a card off a canvas, keeping how it looked so an undo puts it back.                                                                                                                                                  |
| `core-connect-records-titled`                             | `connectRecords`              | Keys the connection from the titles it is given and its label.                                                                                                                                                             |
| `core-update-task-state-admin-grant-under-person`         | `updateTaskState`             | An admin grant under the invoker's person, the last of `invokerDids`, lets the invoker change a state's approvals.                                                                                                         |
| `core-update-task-state-admin-grant-under-other-person`   | `updateTaskState`             | A grant under somebody else's person does not: `notAdmin`.                                                                                                                                                                 |
| `core-update-task-state-admin-grant-under-revoked-device` | `updateTaskState`             | Nor does one under another of the invoker's keys, a revoked device's: grants match the person alone.                                                                                                                       |
| `core-update-task-state-admin-grant-under-own-bot`        | `updateTaskState`             | Nor one under a key acting for the invoker's person.                                                                                                                                                                       |
| `core-delete-post-own-from-other-device`                  | `deletePost`                  | A post the invoker wrote on another of their devices is their own, and is deleted with its blocks.                                                                                                                         |
| `core-delete-post-own-reply-from-other-device`            | `deletePost`                  | A reply the invoker wrote on another of their devices is not somebody else's: the post is deleted, and the reply left.                                                                                                     |

`core-place-card` and `core-connect-records-inline` are retired: `placeCard` finds the drawn
placement itself, and `connectRecords` takes the ends' titles, from WE's core manifest 4.

Which placement a canvas draws is one answer for the canvas's reader and the placement operations,
recorded in [`we-core/placement-drawn.json`](../../../packages/backend-system/conformance/vectors/operations/we-core/placement-drawn.json):
rows by `updatedAt` as numbers, ISO text, numeric text, mixed, missing, equal and per width, and the
row drawn. A host's reader and its run of `placeCard` both pass it.

## The core-subset expression vectors

An operation's expressions are the core subset ([Expressions](expressions.md)), which the template
format's expression language contains. Its vectors are the template suite's, in
[`expressions.json`](../../../packages/schema-system/conformance/vectors/expressions.json) and
[`functions.json`](../../../packages/schema-system/conformance/vectors/functions.json), and every case
there says whether it is core: `"core": true` is a case an operations-only host MUST pass, and
`"core": false` one only a template host runs.

A case is core when it is a case of the grammar, of evaluation or of the printer (`op.*`, `eval.*`,
`print.*`), over no env or an env of plain names (one with only `context`), and calls only core
functions; in `functions.json`, a case of a core function with no form `context`. To run a core
expression case, bind each name of the env's `context` to its value, read every other name as no
value, evaluate `source`, and compare with `result` (or, for a case with `error: "syntax"`, refuse it
as not parsing); `print` is the template suite's and MAY be skipped. To run a core function case, call
`fn` with `args` and compare with `result`. A value `{ "$undefined": true }` is no value.

## The static-check vectors

[`static-checks.json`](../../../packages/backend-system/conformance/vectors/operations/static-checks.json)
holds manifests to refuse ([Static checks](format.md#static-checks)):

```json
{ "version": 1, "namespace": "conformance", "protectedEntities": [ … ], "entities": { … }, "cases": [ … ] }
```

Each case is `{ "id", "check", "note", "operations", "refused", "paths" }`. `check` is the number of
the check it shows in the spec's list (`0` for a case that passes them all). Register `operations`,
with the file's `entities` and under its `namespace`, as one manifest: an implementation conforms when
it refuses every case whose `refused` is true and accepts every other. `paths` are the places the
reference reports, sorted by code point; an implementation SHOULD report the same, and the file's
`compare` leaves them out (`"ignore": ["/paths"]`), so a runner reports them without failing on them. A manifest broken
in its structure (check 1) is reported for its structure alone, before the other checks look at it.

## The effect-summary vectors

[`effects.json`](../../../packages/backend-system/conformance/vectors/operations/effects.json) holds
definitions and what they may write ([The effect summary](execution.md#the-effect-summary)), and
[`we-core/effects.json`](../../../packages/backend-system/conformance/vectors/operations/we-core/effects.json)
the same for each of WE's core operations:

```json
{ "version": 1, "groups": { "default", "width", "entities" }, "cases": [ … ] }
```

Each case is `{ "id", "note", "operation", "calls"?, "summary", "permission" }`. Compute the summary
of `operation`, resolving every `call`, at any depth, from `calls` alone, and compare with `summary`. `permission` is what invoking it needs under one host's table, `groups`: an
example host's over the neutral entities in the format's file, WE's in WE's. `group` is
the widest group, in the order `width` lists them, that an entity under `summary.entities` reaches (an
entity the table does not list is in `default`); `chosen` lists the categories under
`summary.categories`, each an entity chosen at call time and judged then ([Permission and
confirmation](execution.md#permission-and-confirmation)), never part of `group`; `destructive` is the
summary's; `writes` is whether the operation writes at all. Every core operation of WE's has a case
in WE's file (`effects.core-*`).

## The id vectors

[`ids.json`](../../../packages/backend-system/conformance/vectors/operations/ids.json) holds the id
derivation on its own ([Ids](execution.md#ids)). Each case is an invocation's,
`{ "kind": "invocation", "invocationId", "path" }`, or an identity's,
`{ "kind": "identity", "entity", "identity", "domain"? }` with `identity` a list of
`[field, value as text]`, and carries `framed`, the text hashed (as its UTF-8 bytes), and `result`,
the id. Derive the id and compare; `framed` says whether a disagreement is in the framing or after it.

## The RDF vectors

[`rdf.json`](../../../packages/backend-system/conformance/vectors/operations/rdf.json) holds the RDF
reading ([RDF reading](rdf.md)). Each case is `{ "id", "note", "document", "calls"?, "nquads", "summaries" }`:
`document` is a manifest's `version` and `operations`; `calls` the operations they call outside it;
`nquads` its triples under the [context](context.jsonld), canonical N-Quads sorted; `summaries`, per
operation, the triples of its effect summary (calls resolved from `calls`) with the operation named
`conformance.<name>`. The file's `context` names the spec's context file; it is the one file outside
the set a case reads, because it is the spec's own. Read `document` and compare with
`nquads`, read `nquads` back and compare with `document` as JSON values, and build each summary's
graph and compare.

## The runner

Each kind of file asks an implementation for one function, and a runner hands it each case and
compares its answer with what the case expects:

| File                                         | The implementation writes                                                                                       | Compared with                                                               |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `operations.json`, `we-core/operations.json` | `run(file, case) → { outcome, records }`: steps 1–5 of [Running a vector](#running-a-vector)                    | `{ outcome, records }`                                                      |
| `static-checks.json`                         | `check(file, case) → paths`: the paths it refuses the case's `operations` at, none when it accepts them         | `{ refused, paths }`, `refused` being whether there are paths               |
| `effects.json`, `we-core/effects.json`       | `summarise(operation, calls) → summary`                                                                         | `{ summary, permission }`, `permission` read from the summary by the runner |
| `ids.json`                                   | `deriveId(case) → id`                                                                                           | `{ result }`                                                                |
| `rdf.json`                                   | `toNQuads(document) → nquads`, `fromNQuads(nquads) → document`, `effectNQuads(name, operation, calls) → nquads` | `{ nquads, document, summaries }`                                           |
| `we-core/placement-drawn.json`               | `drawn(rows) → id or null`                                                                                      | `{ drawn }`                                                                 |

A retired case is not run. A file's kind is the schema it names. An implementation that has no
function for a kind (an operations-only host has no `drawn`) skips that file and says so; it does not
pass it.

[`runners/operations.mjs`](../../../packages/backend-system/conformance/runners/operations.mjs) is
that runner for any implementation callable from JavaScript, with Node and nothing else:

```sh
node runners/operations.mjs --implementation ./my-operations.mjs   # every file of the set
```

WE runs its own cases through the same runner, with its functions bound to the same contract, so
this table and WE's run cannot say different things.

## Comparing

An answer and what a case expects are compared as JSON values: an object's keys in any order, a list
in its order. Each file's `compare` names what is left out (`ignore`) and which lists are sets
(`unordered`), as JSON Pointers in which `*` stands for every key or index. Only `static-checks.json`
leaves anything out (its `paths`). No list is compared as a set: where order means nothing, the run
itself puts it in code-point order ([Running a vector](#running-a-vector), step 5), so the comparison
stays exact.

## Versions

Every file of the set carries the set's version as semver. A major version changes a file's shape or
an answer a case expects; a minor version adds cases; a patch changes only wording. An implementation
states the version of the set it passes, and which files it ran, as in "operations vectors 1.1.0,
without `we-core/`". What each version changed is in the set's
[`CHANGELOG.md`](../../../packages/backend-system/conformance/vectors/operations/CHANGELOG.md).

## Coverage

The suite covers the spec, and a test holds it to that: every verb runs in some vector of the
format's file, every error code in [Errors](execution.md#errors) is the outcome of some vector there,
every static check has a refused static-check vector, and every core function and every comprehension
has a core-subset case. WE's file is not counted, so the format's suite is complete without WE's
domain.

## What a vector does not carry

A vector is meant to run without reading the reference implementation's source. What it still
leaves to the reader in this version:

- **The policy format beyond what the file uses.** The file's policy uses `anyone`, `author` and one
  role, and the rules above are all a runner needs for it. The rest of the format (members, `except`,
  conditions on a record's fields) is the [policy suite](../policy/conformance.md)'s to pin, and no
  operations case exercises it.
- **Which records a `levels` walk keeps when it must drop some.** The walk case stays inside its
  bounds, because the format does not say which members a per-level limit keeps.

---

Implemented by: [`runners/operations.mjs`](../../../packages/backend-system/conformance/runners/operations.mjs)
(the runner, its contract and the permission reading) and
[`runners/compare.mjs`](../../../packages/backend-system/conformance/runners/compare.mjs) (the
comparison); [`operations.ts`](../../../packages/backend-system/conformance/src/operations.ts)
(the cases of both files, `runVector`, `describeOperations`),
[`recordOperationVectors.ts`](../../../packages/backend-system/conformance/scripts/recordOperationVectors.ts)
(recording, on the in-memory backend).
[`suites/`](../../../packages/backend-system/conformance/src/suites) (the static-check, effect, id
and RDF cases, and what records them).
The vectors: [`vectors/operations/`](../../../packages/backend-system/conformance/vectors/operations),
and the core-subset cases of the template suite's
[`expressions.json`](../../../packages/schema-system/conformance/vectors/expressions.json) and
[`functions.json`](../../../packages/schema-system/conformance/vectors/functions.json).
Pinned by: every backend's conformance suite, which runs the vectors —
[`portsConformance.test.ts`](../../../packages/backend-system/inmemory/tests/portsConformance.test.ts)
for the in-memory backend, where a backend holding WE's manifest is given the format's neutral
entities as a module's are installed, and
[`operationVectors.test.ts`](../../../packages/backend-system/inmemory/tests/operationVectors.test.ts),
which runs every vector of both files on a backend built from that file's `entities` alone, with only
each vector's `calls` registered.
[`operationSuites.test.ts`](../../../packages/backend-system/conformance/tests/operationSuites.test.ts)
(every static-check, effect, id and RDF vector run from its file, and every core operation read back
from its triples, e.g. `static.identity`, `effects.per-call-any`, `ids.identity-in-space`,
`rdf.make-board`), [`operationsCoverage.test.ts`](../../../packages/backend-system/conformance/tests/operationsCoverage.test.ts)
(the coverage rule), [`vectorFiles.test.ts`](../../../packages/backend-system/conformance/tests/vectorFiles.test.ts)
(every file valid against its schema, one version across the set, in the changelog), and [`operationGroups.test.ts`](../../../packages/app-shell/tests/operationGroups.test.ts)
(WE's permission table and its reading of every effect vector).
