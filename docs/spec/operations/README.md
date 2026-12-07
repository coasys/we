# Declared operations

**Spec version 1.3.** Operations format version: the declaring manifest's `version`
([Versioning](versioning.md)).

A declared operation is a named, parameterised write of several records, declared as JSON data
rather than written as code: a board and its columns, a vote that replaces the voter's last one, a
post and its blocks. It is built from a closed set of steps, computes its values with a small
expression language, and runs inside one transaction with every primitive write judged by the
backend's write check. Because the steps are closed, what an operation may write can be listed
before it runs.

This spec says what an operation is, how one runs, and what an implementation has to do so that the
same operation, run with the same invocation against the same records, writes the same records with
the same ids everywhere.

> **Why.** A compound write written as code exists only in the program that holds it: every other
> host, agent or tool that needs the same write writes it again, and nothing can say what it writes
> before it runs. Named operations with a code body (GraphQL mutations, OData actions, Lexicon
> procedures) make the name portable but not the body. Declared, the body is portable too.

## Contents

| File                          | What it specifies                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [This file](#the-data-model)  | What operations add to the data model in [Records](../records/README.md): categories, ranks, and stored keys.                           |
| [Format](format.md)           | An operation definition: names and namespaces, params, errors, values, every step and its fields, static checks.                        |
| [Execution](execution.md)     | How an operation runs: invocation, names and scope, each step's semantics, ids, atomicity, the write check, errors, the effect summary. |
| [Expressions](expressions.md) | The expression subset: grammar, evaluation, the where-object, and the core function library.                                            |
| [Versioning](versioning.md)   | Compatible and incompatible changes to an operation, and how manifests and bundles signal format.                                       |
| [Conformance](conformance.md) | The vectors: their shape, how to run them, how results are compared, and which cases exist.                                             |
| [RDF reading](rdf.md)         | The JSON-LD [context](context.jsonld), the triples an operation and its effect summary denote, and the way back.                        |

## The data model

Operations write records as [Records](../records/README.md) defines them: record types and their
properties and relations, records and their metadata, what each write does, the clearing rule, and
ordered relations. This section adds only what operations need beyond that.

- **Dataset.** An operation runs against exactly one dataset, chosen by the caller.
- **Record types are entities here.** A manifest declares its record types under `entities`
  ([Records: record types](../records/record-types.md)); this spec calls a record type an _entity_
  where it names that key.
- **Ids.** A record an operation creates has an id derived from the invocation, or from its identity
  where the create declares one ([Ids](execution.md#ids)).
- **Metadata.** `author`, `createdAt`, `updatedAt` and `timestamp` are readable in a `find`'s `where`
  and `order`, and never written by an operation.
- **The relation steps are the relation writes.** `link` is [add](../records/writes.md#add-remove-and-set),
  `unlink` is remove, and `setRelation` is set. A to-one relation is written as a field on `create` or
  `update`, never linked.

**Category.** A closed set of names standing for "every entity of a kind", resolved against the
entities registered when a step runs rather than when the operation was written:

| Category    | Members                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `blockable` | Every registered, non-abstract entity whose schema says `blockable: true`.                                                                                          |
| `any`       | Every non-abstract entity the dataset can read and write, including ones no registered manifest declares (a community's own record types, a foreign application's). |

No other category exists in this version. The access-control entities ([Protected
entities](execution.md#protected-entities)) are members of no category for writing: an operation
can never write them.

### Ranks

An ordered relation is the order of a sequence somebody made ([Records: order](../records/README.md#order)).
Where the position belongs to a record of its own instead, the order is a rank.

**A rank.** Where the position belongs to a record of its own rather than to a list (the place a card
holds on one canvas, which another canvas holding the same card does not share), the order is a
`number` property, its _rank_, and the records are read lowest rank first. One record per position
means a move is one write, and two people moving different cards in one row on two nodes do not
rewrite each other's. The rule, which every host writing ranks MUST follow:

1. **Reading.** Records with a rank come first, lowest first, two with the same rank by `id` in
   code-point order. Records without one come after, in whatever order the view gives them (when
   each was made, say), which a rank does not decide. `0` is not a rank: a rank property reads `0` as
   never set, so a record whose rank is `0` sorts with the unranked ones, and a host MUST NOT write
   `0` as a rank.
2. **Seating one record** at a position in a row (its siblings without it, in the order the reader
   sees them): when every sibling has a rank and the ranks rise strictly along the row, the record
   takes one rank and nothing else is written:
   - between two neighbours, their midpoint, `(before + after) / 2`;
   - after the last, `last + 1024`; before the first, `first − 1024`;
   - into an empty row, `1024`.

   The step, `1024`, is the gap a renumbering leaves, so many seatings into one gap are arithmetic.

3. **Renumbering.** Otherwise (a sibling without a rank, two siblings out of rising order, or a
   rank from step 2 that is `0` or does not land strictly between its neighbours because the gap has
   closed) the whole row, the record included at its new position, is renumbered `1024`, `2048`,
   `3072`, … in the order seen, and only the ranks that change are written, the seated record's
   always. Renumbering in the order the reader sees is what makes the order that persists the one on
   screen: an unranked record's place depends on how the host shows it, and a midpoint computed
   against it would land somewhere the reader did not put it.

> **Why two kinds of order.** An ordered relation is the order of a thing somebody made as a sequence: a post's
> blocks, a board's columns, the cards a column lists. A rank is an order somebody imposed on records
> that belong to something else, per view, where rewriting a shared list on every move would make
> concurrent moves lose each other.

### Stored keys

A key a host derives from records and stores on one, so that another writer can recognise the same
thing by it, is part of the data in the same way: every host writing it MUST derive it the same way.
A connection between two records stores `connection`, its dedup key: the two ends' titles, each
trimmed, joined by `→`, followed by `: ` and the trimmed label when it has one
(`Launch the beta → Write the onboarding guide: depends on`). A writer that spelled it otherwise would
make every connection it draws a second copy of the one another writer, or an interpretation pass,
already stored.

### The absent-value rule

The clearing rule is [Records'](../records/README.md#the-clearing-rule): `''`, `null` and absent are
no value, a value of no value matches no comparison but `exists: false`, and a required field cannot
be cleared.

---

Implemented by: [`manifest.ts`](../../../packages/backend-system/shared/src/manifest.ts) (entity
schema, `OPERATION_CATEGORIES`, `inCategory`), the reference implementations of [Ranks](#ranks):
[`treeRanks.ts`](../../../packages/app-shell/src/shared/kernels/treeRanks.ts) (`seatInRow`,
`rowFor`, `isRank`: ranks) and
[`boardArrangement.ts`](../../../packages/app-shell/src/shared/kernels/boardArrangement.ts)
(`arrangeBoard`: a board read through its ordered `children` and `arranges`),
[`connectionKey.ts`](../../../packages/app-shell/src/shared/kernels/connectionKey.ts) (`connectionKey`: a
connection's stored key),
[`recordContract.ts`](../../../packages/backend-system/shared/src/recordContract.ts) (`WriteValue`,
`json` properties), [`whereMatch.ts`](../../../packages/query/src/whereMatch.ts)
(`isAbsent`), [`registry.ts`](../../../packages/entities/src/operations/registry.ts)
(`categoryMembers`).
Pinned by: [`treeRanks.json`](../../../packages/app-shell/src/shared/kernels/vectors/treeRanks.json)
[`boardArrangement.json`](../../../packages/app-shell/src/shared/kernels/vectors/boardArrangement.json)
and [`connectionKey.json`](../../../packages/app-shell/src/shared/kernels/vectors/connectionKey.json)
(the order rules and the stored key, run by `app-shell/tests/treeRanks.test.ts`,
`boardArrangement.test.ts` and `connectionKey.test.ts`), the
`relations.ordered-read` and `relations.to-one-*` cases in
[`conformance/src/index.ts`](../../../packages/backend-system/conformance/src/index.ts), the
`relation-order` operations vector, [`emptyValues.ts`](../../../packages/backend-system/conformance/src/emptyValues.ts),
[`jsonValues.ts`](../../../packages/backend-system/conformance/src/jsonValues.ts),
[`inmemory/tests/operations.test.ts`](../../../packages/backend-system/inmemory/tests/operations.test.ts)
("a category in oneOf", "any record type").
