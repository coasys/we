# Template format: queries

A template reads records with a query: `{ "$query": { … } }` at a position that takes one (`$each`'s
`items`, `$single`'s `item`), or as a named entry of a node's [`$queries`](#hoisted-queries-queries).
What a query means (its keys, the where-object, order, paging, include, traversal, counts, following
the data, refusal) is the [query spec](../query/README.md). This file is what a template adds: how a
template writes one, and how it waits for one.

In a template, a query's result is **the list of rows**: the answer's `rows`
([Query: the answer](../query/core.md#the-answer)). A template does not ask for `count` or `after`.

## The query object in a template

A template's query is a [query object](../query/core.md#the-query-object), with two more keys and one
difference:

| Key       | Value                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------- |
| `when`    | An expression: the query is asked only while it is truthy ([below](#unresolved-operands-and-when)). |
| `dataset` | Which dataset to read, by a host value or store path naming one. Default: the dataset on screen.    |

**Every operand may be an expression**, resolved against the context where the query stands; the
query is asked again when one changes. `entity` may be an expression answering with a record type's
name or a list of them. An `entity` whose expression has not answered yet is a query not yet asked,
not one answered with nothing.

A writer SHOULD name a literal record type wherever the type is known: a validator can check a
literal name and cannot check one known only at run time.

`subscribe` may also be an expression: the query follows the data while it is truthy and is read
once otherwise, and turning falsy stops following.

---

Implemented by: [`types.ts`](../../../packages/schema-system/shared/src/types.ts) (`QueryToken`),
[`zodSchemas.ts`](../../../packages/schema-system/shared/src/zodSchemas.ts) (`zQuery`),
[`query.ts`](../../../packages/schema-system/shared/src/propResolvers/query.ts) (`resolveQueryProp`),
[`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts) (`compileQuery`),
[`queryRouting.ts`](../../../packages/query/src/queryRouting.ts).
Pinned by: `query-compile.json` family `q`; [`query.test.ts`](../../../packages/schema-system/shared/src/propResolvers/query.test.ts).

## Unresolved operands and `when`

An operand whose expression has no value yet (a store not loaded, a local not chosen) is
**pruned**, and pruning widens:

- **In `where`**, a condition whose operand is no value is dropped, and a combinator left with no
  branch is dropped. Only no value is unresolved: `null`, `''`, `false` and `0` are values and stay.
  A `not` holding an empty list excludes nothing and is dropped.
- **In `scope`**, an `anchorId` that is no value, `null` or `''` drops the scope, so the query reads
  the whole dataset. An empty list of anchors is still anchored, and answers with nothing.
- **A bound is the exception.** A `limit` or `offset` whose expression has no value does not widen:
  the query is not asked until it has one.

`when` is how a query waits instead of widening. While `when` is falsy the query is not asked, its
result is `[]`, and its status reads `loading` ([Hoisted queries](#hoisted-queries-queries)).

> **Why widen.** An optional filter that has not resolved means "do not narrow by this yet". A bound
> that widened would ask the backend for everything there is, which is never what anyone meant.

---

Implemented by: [`query.ts`](../../../packages/schema-system/shared/src/propResolvers/query.ts)
(`pruneUnresolvedWhere`, `scopeIsAnchored`),
[`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx)
(`unresolvedBound`, `when`).
Pinned by: `query-compile.json` families `w` and `s`, and `q.when`, `q.when-false`;
`query.core.when-*` ([Query: conformance](../query/conformance.md#cases-that-belong-to-a-host)).

## Hoisted queries: `$queries`

A node MAY declare `$queries`, an object of name to query object. Each runs while the node is
mounted, and its rows are readable in the node's subtree as `local.<name>`, with its **read status**
as `local.<name>Status`: the one shape every read has
([Host contracts: read status](../host-contracts/README.md#read-status)). It reads `loading` until
the first answer, `ready` with it, `stale` while the query is asked again over the rows it holds (an
operand changed; those rows stand until the new ones arrive), and `error`, with `why`, when the first
read of the question asked failed, or the query was refused (over several entities, when every one of
them was). Rows held from the question before it then go, since they answer something else: the result
is `[]`. `answered(local.<name>Status)` is true from the first answer or failure on, which is
when an empty list may say "none". Both are read-only: a handler that writes one does nothing.

`$queries` and `$localState` share the `local` names, and a node MUST NOT declare one name in both.
An entry's operands MAY read a sibling entry on the same node, whatever order they are written in,
and it is asked again when that sibling answers.

A query cannot be read inside an expression. A question for the backend is hoisted here and read
back through `local`.

---

Implemented by: [`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx)
(`$queries`, `createQuerySignal`). One status is not right in WE yet: a
query whose dataset or record type stops resolving keeps its last status over `[]`.
Pinned by: [`semanticValidation.test.ts`](../../../packages/schema-system/shared/tests/semanticValidation.test.ts),
[`queryToken.test.tsx`](../../../packages/schema-system/frameworks/solid/tests/queryToken.test.tsx) (a hoisted
query's read status).

> **Planned.** Render vectors for `$queries` and `$single` with an answer, which need a data source
> in the renderer suite.
