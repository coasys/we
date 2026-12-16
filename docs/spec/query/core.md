# Query: core

_Level: core._ Every backend that conforms to this spec runs everything in this file, except where a
section says a backend MAY refuse a feature.

## The query object

A query is a JSON object:

| Key         | Value                                                                                                       | Level                       |
| ----------- | ----------------------------------------------------------------------------------------------------------- | --------------------------- |
| `entity`    | REQUIRED. A record type's name or IRI; or a list of them ([Several record types](#several-record-types)).   | core                        |
| `where`     | A [where-object](#the-where-object). Default: every record of the type.                                     | core                        |
| `order`     | An object of field to `"asc"` or `"desc"` ([Order](#order)).                                                | core                        |
| `limit`     | A whole number ≥ 1: at most this many rows.                                                                 | core                        |
| `offset`    | A whole number ≥ 0: skip this many rows first. Only with `limit`.                                           | core                        |
| `after`     | A cursor from an earlier answer's `nextCursor` ([Paging](#paging)). Only with `limit`, never with `offset`. | core                        |
| `count`     | `true`: the answer carries `totalCount` ([The answer](#the-answer)).                                        | core                        |
| `include`   | Related records and projections to carry on each row ([Include](#include)).                                 | core; a count is aggregates |
| `select`    | A list of field names each row carries ([Select](#select)).                                                 | core                        |
| `scope`     | A walk from anchor records ([Traversal](traversal.md)).                                                     | traversal                   |
| `subscribe` | `true` (the default): the answer follows the data. `false`: read once ([Live](live.md)).                    | live                        |

Operands are JSON values. A system that lets a query's author compute an operand (a template
expression, a variable) resolves it before the query is read by this spec; how it does so, and what
it does while an operand has no value yet, is that system's own (for WE's templates,
[Template format: queries](../template/query.md)).

### Unknown keys

A key this spec does not define, at any depth of a query, MUST be refused ([Refusal](#refusal)),
never ignored. So MUST a key whose value has the wrong JSON type.

> **Why refuse.** A query with a key its reader ignores answers a wider question than its writer
> asked, and the answer looks right. A key spelled for another version, or another backend's dialect,
> is the usual cause. Refused, the mistake shows where it was made.

---

Implemented by: [`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts) (`compileQuery`),
[`queryIRSchema.ts`](../../../packages/backend-system/shared/src/queryIRSchema.ts),
[`entities.ts`](../../../packages/backend-system/inmemory/src/entities.ts) (`unreadKeys`).
Pinned by: `query.core.*`; `query-compile.json` family `q`. WE does not refuse every unknown key yet:
`compileQuery` drops one at the top of a query (`after` and `count` among them) or inside `include`
or `scope`, without reporting it.

## The where-object

A where-object selects records. It is the one grammar for doing so in this family: a query's
`where`, an operation's `find` ([Operations](../operations/format.md#find)) and the expression
functions `filter` and `find` ([Operations: expressions](../operations/expressions.md#core-functions))
all read it, and MUST all mean the same by it. A policy's conditions are a smaller grammar of their own
([Policy: conditions](../policy/format.md#conditions)).

Each key of a where-object is a field name or a combinator, and every key must hold for a record to
match. `{}` matches every record.

### Field conditions

For a field `f` holding a condition `c`:

| `c`                               | Matches when the record's `f`…                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| a scalar `v`                      | equals `v` (strict: `3` does not equal `"3"`).                                                                      |
| `{ "eq": v }`                     | the same as `v`; written this way where another key sits beside it ([Provenance](provenance.md#who-wrote-a-value)). |
| a list `[v, …]`                   | equals one of them. `[]` matches nothing.                                                                           |
| `{ "not": v }`                    | does not equal `v`.                                                                                                 |
| `{ "not": [v, …] }`               | equals none of them.                                                                                                |
| `{ "contains": t }`               | contains the text `t`, ignoring case.                                                                               |
| `{ "startsWith": t }`             | starts with `t`, case counting.                                                                                     |
| `{ "endsWith": t }`               | ends with `t`, case counting.                                                                                       |
| `{ "gt": v }`, `gte`, `lt`, `lte` | compares so with `v`. Several bounds on one field all hold.                                                         |
| `{ "exists": false }`             | has no value. `{ "exists": true }`: has a value.                                                                    |

A condition object is read by the first operator it holds, in this order: `some`, `none`,
`contains`, `startsWith`, `endsWith`, `exists`, the range bounds, `not`, `eq`. An object holding none of
them, `{}` included, makes a query invalid ([Refusal](#refusal)); in the expression functions, where
nothing is refused, it matches nothing.

**Comparing.** Numbers compare as numbers. Text compares by UTF-16 code units, so `'B'` comes before
`'a'`, and ISO 8601 dates and times written in one form (`YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`) compare
in time order. A number and text never compare: a range bound of one kind against a field of the
other matches nothing. `contains` ignores case by comparing both texts after Unicode's default
lower-case mapping (SPARQL's `LCASE`).

**Text matches** (`contains`, `startsWith`, `endsWith`) read a field's value as text: text as
written; a number or boolean as its JSON text; a list as its entries' text joined by `,`; an object
as having no text.

**A property holds one value.** A list or object held in a `json` property is one value: equality
with one of its entries does not match it.

> **Open for the shared version.** Multi-valued properties: whether a property may hold several
> values, each matched on its own. If so, a text match would test each value, not the list joined.

### No value matches nothing

A field with no value (never written, or cleared: see [Records: the clearing
rule](../records/README.md#the-clearing-rule)) matches no condition but `exists: false`: not
equality, not `not`, not a list, not a range, not a text match. So `{ "assignee": { "not": "Ann" } }`
does not find a task nobody is assigned to. A query that wants it says so:
`{ "OR": [{ "assignee": { "not": "Ann" } }, { "assignee": { "exists": false } }] }`.

> **Why.** "Not Ann" is a statement about a value. A record without one is neither Ann nor not Ann,
> as in SQL, where no comparison matches NULL. The rule that makes this visible (`exists`) is in the
> grammar, so the wider question can be asked when it is the one meant.

### Relation conditions

For a relation `r`:

| `c`                                  | Matches when `r`…                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `{ "some": w }`                      | holds at least one record matching where-object `w`. `{ "some": {} }`: holds any.                |
| `{ "none": w }`                      | holds no record matching `w`. `{ "none": {} }`: holds none.                                      |
| an id, a list of ids, `{ "not": … }` | is compared as a field holding ids: a to-one by its id, a to-many matching when any member does. |

`some` and `none` nest: `w` may hold relation conditions of its own.

A key is read as a relation condition because its condition holds `some` or `none`, not because the
data model says the field is a relation.

### Record metadata

`id`, `type`, `author`, `createdAt` and `updatedAt` are the record's own ([Records: record
metadata](../records/README.md#record-metadata)), and a where-object may hold a condition on each as
on a field. A condition on `author` is the [provenance level](provenance.md).

> **Planned.** A condition on `type`: no backend runs one yet.

### Combinators

| Key                 | Holds when                                |
| ------------------- | ----------------------------------------- |
| `{ "AND": [w, …] }` | every `w` holds. `[]` always holds.       |
| `{ "OR": [w, …] }`  | at least one `w` holds. `[]` never holds. |
| `{ "NOT": w }`      | `w` does not hold.                        |

`NOT` is a combinator, not a condition: `{ "NOT": { "age": 34 } }` matches a record with no `age`,
where `{ "age": { "not": 34 } }` does not. An `AND` or `OR` that is not a list, or a `NOT` that is
not an object, makes a query invalid ([Refusal](#refusal)); in the expression functions, where
nothing is refused, it matches nothing.

### What a backend runs

A backend MUST run equality, lists, `not`, `contains`, numeric range bounds, `some`, `none`, the
record metadata conditions but `author`, and the combinators.

A backend MAY refuse `exists`, `startsWith`, `endsWith` and text range bounds in a query, and then
MUST refuse the query ([Refusal](#refusal)), never answer it as if the condition were not there. An
implementation of the where-object over values already read (the expression functions `filter` and
`find`) MUST run every operator.

> **Planned.** A later version requires the operators a backend MAY refuse today.

---

Implemented by: [`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts)
(`translateWhere`), [`whereMatch.ts`](../../../packages/query/src/whereMatch.ts),
[`where.ts`](../../../packages/schema-system/expressions/src/where.ts),
[`queryCapabilities.ts`](../../../packages/query/src/queryCapabilities.ts).
Pinned by: `query.core.where-*`; `query-compile.json` (`q.where`, `q.where-in`, `q.where-ops`);
[`whereMatch.test.ts`](../../../packages/query/src/whereMatch.test.ts); the backend
conformance suite's empty-value cases.

**Not yet right in WE.** `{ "eq": v }` compares with the object and matches nothing, as does an
unknown operator, which is not refused. An empty `{}` inside `OR` or `NOT` is dropped rather than
matching every record. A to-many relation compared with an id matches nothing: write
`{ "some": { "id": … } }`.

## Order

`order` is an object of field to `"asc"` or `"desc"`; its keys apply in the order written, the
first deciding first. A key may name a property or record metadata (`createdAt`, `updatedAt`).

Values compare as in [Field conditions](#field-conditions). A record with no value for a key comes
after every record with one, ascending and descending alike. Records the keys do not tell apart come
in no specified order, except when paging by cursor ([Paging](#paging)).

Every backend MUST run an order of one key. A backend MAY refuse an order of several keys, and then
MUST refuse the query, never order it by the first key alone. Ordering by a count or by a related
record's field is the [aggregates level](aggregates.md#ordering-by-a-count-or-a-related-field).

---

Implemented by: [`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts)
(`translateOrder`).
Pinned by: `query.core.order-*`; `query-compile.json` (`q.order-limit`).

## Paging

`limit` keeps the first rows of the order. Two ways to ask for the rows after them:

- **`offset`** skips that many rows first. An `offset` without a `limit` is refused. Offsets page
  by position: a record added before the page moves every later row along, so a list that grows
  while it is paged shows a row twice or skips one.
- **`after`** starts after the row an earlier answer's `nextCursor` names ([The answer](#the-answer)).
  Cursors page by position in the order: a record added before the cursor's row does not move the
  page. The order is the query's `order` with `id` (by code units) breaking ties; with no `order`, it
  is `createdAt` ascending, then `id`. A cursor is opaque text: a reader MUST NOT read meaning into
  it, and a backend MUST accept the cursors it issued for the same query, and MAY refuse any other.
  `after` with `offset`, or without `limit`, is refused.

A backend MUST run `offset`. A backend MAY refuse `after`, and then MUST refuse the query.

> **Planned.** Paging by cursor (`after`, `nextCursor`) and `count` with its `totalCount`. Nothing runs
> them yet and no vector pins them, so a backend MUST refuse a query that uses either.

> **Open for the shared version.** The cursor's order. Paging by timestamp alone is simpler; this draft pages by the query's order, which a feed sorted by anything but time needs.

---

Implemented by: [`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts) (`compileQuery`),
[`queryCapabilities.ts`](../../../packages/query/src/queryCapabilities.ts) (`pagination`).
Pinned by: `query.core.limit*`, `query.core.offset-without-limit`.

## Include

`include` carries related records on each row, in place of their ids. Each key is a relation of the
record type, or a projection name starting with `$`:

| Value                                              | Each row carries                                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `r: true`                                          | Under `r`, the related record (a to-one) or the list of them (a to-many), each a row.                                                    |
| `r: { where, order, limit, select, include }`      | The same, filtered, ordered, limited, narrowed and nested as the keys say, to any depth.                                                 |
| `$name: { from, where?, order?, select?, limit? }` | Under `$name`, the records the relation `from` holds that match `where`; with `limit: 1`, the first such record or no value, not a list. |

A `limit` inside an include applies to each row on its own: `include: { reviews: { limit: 3 } }` on
twenty books carries up to three reviews on each. A projection that counts is the
[aggregates level](aggregates.md).

An included record is the **record**, not its id: a condition comparing an included relation with an
id compares a record with an id, and never matches.

An included to-many relation with no members is `[]`. An included to-one relation with no record,
and a projection with `limit: 1` that matches nothing, is no value.

**A relation with no declared target** is read as each member's own record type: each member carries
its record type under `type`, and its fields as that type declares them. Below such a relation, only
a relation with a declared target may be nested.

**An ordered relation** comes back in its stored order ([Records: order](../records/README.md#order)),
unless the include gives an `order` of its own.

---

Implemented by: [`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts)
(`translateInclude`), [`queryEngine.ts`](../../../packages/query/src/queryEngine.ts)
(`hydrate`).
Pinned by: `query.core.include-*`, `query.core.projection-*`; `query-compile.json` (`q.include`).

## Select

`select` names the fields each row carries: properties, relations (as their members' ids), and
record metadata (`author`, `createdAt`, `updatedAt`). `id` always comes. A field left out reads as no
value. Without `select`, a row carries every field of its record type; whether it carries record
metadata other than `id` is the backend's, so a reader that needs `author` or `createdAt` names it.

---

Implemented by: [`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts)
(`compileQuery`), [`queryEngine.ts`](../../../packages/query/src/queryEngine.ts).
Pinned by: `query.core.select*`, `query.core.include-select`.

## Several record types

`entity` as a list asks the same question of every record type in it, and answers with one list:
a feed of several kinds of post, "everything this call produced", "which kinds are on this canvas".

- Each row carries its record type under `type` (today `__subjectClass`:
  [Pending renames](README.md#pending-renames)).
- `where`, `include` and `select` apply to each type, as far as each type has the fields they name.
  A condition on a field one type lacks matches none of that type's records.
- `order`, `limit`, `after` and `count` apply to the whole list, not to each type. `offset` is
  refused.
- `[]` is a valid list: the answer has no rows.
- A record type that cannot be read (a backend refuses it, or it is not in the dataset) counts as
  having no records, and the answer reports it, so the others still answer.

A host MAY answer such a query by asking its backend once per type and combining the answers by these
rules, so a backend need not run it itself.

### De-duplication

A record two of the listed types both answer with (a type and the type it inherits from, say) is
listed once, under the first of them in the list.

> **Open for the shared version.** Which type a record that two types answer with is listed under.
> This draft takes the first in the list, which the writer controls; the alternative is the most
> specific type, which needs the types' inheritance to decide.

---

Implemented by: [`entityRows.ts`](../../../packages/query/src/entityRows.ts) (`combineEntityRows`),
[`resolveRead.ts`](../../../packages/backend-system/shared/src/resolveRead.ts) (`unionByFanOut`).
Pinned by: `query.core.entities-*`;
[`entityRows.test.ts`](../../../packages/query/src/entityRows.test.ts).

## The answer

An answer is:

| Member       | Holds                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| `rows`       | The rows, in the query's order. Always a list, empty when nothing matches.                                    |
| `totalCount` | With `count: true`: how many records match the query, before `limit`, `offset` and `after`. Otherwise absent. |
| `nextCursor` | With `limit`, when more rows follow: a cursor for `after`. Otherwise absent.                                  |

A row is an object holding the record's `id` and its fields:

- a property's value as its JSON value; a `datetime` as ISO 8601 text;
- a to-one relation's value as the related record's id, or, included, the record as a row;
- a to-many relation's value as a list of ids, or, included, a list of rows;
- a field with no value is absent from the row.

A row carries `type`, its record's type, wherever records of more than one type can appear: in a
query over [several record types](#several-record-types), and among the members of a relation with no declared target.

> **Why the answer is an object.** A count and a cursor belong to the answer, not to any row.
> Bindings that hand back only the rows (a template's `$query`, a JavaScript API returning an array)
> MAY do so where neither was asked for.

---

Implemented by: [`liveQuery.ts`](../../../packages/query/src/liveQuery.ts) (`Page`),
[`queryEngine.ts`](../../../packages/query/src/queryEngine.ts) (`executeQueryIR`).
Pinned by: `query.core.*`.

## Refusal

A query this spec does not allow (an unknown key, a wrong type, `offset` without `limit`) is
**invalid**. A valid query using a level or feature its backend does not run is **unsupported**.
Both MUST be refused: the query is not run, its answer is no rows, and the refusal says which key or
feature, and why.

- A host MUST NOT hand a backend a query the backend has not said it runs.
- Nothing may answer a query with a part of it dropped: not a condition, not an order key, not a
  bound.
- The one exception is a feature a backend declares **degraded**: it runs the query, and every row
  is right except that one named feature is not honoured (an order a known defect drops, say). A
  host MAY run such a query, and MUST report the degradation where the answer is shown.

A backend declares what it runs as its levels, plus the features a level lets it refuse. How it
declares them is a binding's own.

> **Why refuse rather than degrade.** A query answered with a condition dropped shows records the
> writer excluded, and nothing on screen says so. A refusal is visible at once, and is fixed where it
> is made. _Degraded_ exists only so a backend's known defect can be named and tracked, not to make a
> query run.

---

Implemented by: [`queryRouting.ts`](../../../packages/query/src/queryRouting.ts) (`routeQuery`),
[`queryCapabilities.ts`](../../../packages/query/src/queryCapabilities.ts) (`planQuery`).
Pinned by: `query.core.offset-without-limit`, `query.core.entities-offset`;
[`queryRouting.test.ts`](../../../packages/query/src/queryRouting.test.ts),
[`queryCapabilities.test.ts`](../../../packages/query/src/queryCapabilities.test.ts).
