# Query: aggregates

_Level: aggregates._ Requires core.

## Counts

A projection in an `include` with `count: true` carries a number on each row:

| Value                                               | Each row carries                                                                                                                                            |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$name: { from, count: true, where?, transitive? }` | Under `$name`, how many records the relation `from` holds that match `where`; with `transitive: true`, at any depth along `from`, each record counted once. |

A count may stand at any depth of an `include`, and is carried by each included record. Below a
relation with no declared target, each member counts for its own record type, and a member whose
type has no relation `from` carries no count, not `0`.

A transitive count needs a backend that walks transitively ([Traversal](traversal.md)). One that
does not MUST refuse it, never answer with the count one step deep.

> **Why refuse a shallow count.** "42 replies" on a collapsed thread is read as everything below it.
> The one-step count says 3, which is a plausible wrong number, and worse than none.

## Ordering by a count or a related field

`order` may name:

- a count projection of the same query: `{ "$replyCount": "desc" }`;
- a field of a related record, as a dotted path `relation.field`: `{ "location.country": "asc" }`.
  Through a to-one relation, the related record's value. Through a to-many relation, the value of
  one of its members, and which one is not specified in this version.

Such a key MUST be the only key of `order`, and the query MUST have a `limit`. A backend MAY ignore
the order of a query without one, and the rows are the same.

> **Open for the shared version.** Ordering without a limit. A backend that orders by a count after
> paging cannot order a query it does not page; this draft lets it ignore the order there, where
> refusing would be the stricter rule.

> **Open for the shared version.** Ordering through a to-many relation: by the least member value
> ascending and the greatest descending, as SQL engines do, is the likely rule.

> **Planned.** `sum`, `min`, `max` and `avg` over a related record's field, beside `count`.

---

Implemented by: [`queryCompiler.ts`](../../../packages/query/src/queryCompiler.ts)
(`translateInclude`, `translateOrder`), [`queryEngine.ts`](../../../packages/query/src/queryEngine.ts)
(`computeAggregate`, `applySort`).
Pinned by: `query.aggregates.*`.
