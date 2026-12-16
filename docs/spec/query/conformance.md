# Query: conformance

The query semantics as cases: one language-neutral JSON file of queries over a small dataset, each
with the answer a conforming backend gives. The cases are written by hand from this spec, not
recorded from an implementation. Where this prose and a case disagree, one of them is wrong, and the
fix is a change to whichever it is ([Conventions](../README.md#conventions)).

## The file

`query.json` is `{ version, invoker, entities, dataset, cases }`:

| Member     | Holds                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `version`  | The file's own format version, `1`.                                                                                                   |
| `invoker`  | The person who writes the dataset, named wherever a case names an author.                                                             |
| `entities` | The record types the cases read, in the [records](../records/README.md) format: a record type's name to its properties and relations. |
| `dataset`  | The records, each `{ entity, id, fields }`. A runner creates each with its id and fields, then sets its to-many relations.            |
| `cases`    | The cases.                                                                                                                            |

A case is `{ id, level, note, query, expect, pending?, then? }`:

- `id` is unique and stable (**ids are append-only**: a case is never renamed or reused), and starts
  `query.<level>.`.
- `level` is the [level](README.md#levels) the case belongs to: `core`, `traversal`, `aggregates`,
  `live` or `provenance`.
- `note` is one line saying what the case pins.
- `query` is a query, with every operand a value.
- `pending` names an [open question](README.md#open-for-the-shared-version) whose draft answer the
  case records.

## Expectations

`expect` is one of:

| `expect`                                                       | The runner checks                                                                                                                                                                                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ "refused": true }`                                          | the query is refused ([Refusal](core.md#refusal)).                                                                                                                                                                                     |
| `{ "notAsked": true }`                                         | the query is not asked. Only in cases whose query holds `when`, below.                                                                                                                                                                 |
| `{ "count": n, "contains"?: [id, …] }`                         | the answer has `n` rows, among them each id listed.                                                                                                                                                                                    |
| `{ "rows": [row, …], "ordered"?: true, "inOrder"?: [key, …] }` | the rows, matched by `id`: as a set unless `ordered`. Each expected row names only the fields it checks; `null` stands for no value; a nested object is an included record, and a nested list is a set unless its key is in `inOrder`. |

## Live cases

A case at the live level opens `query`, checks its first answer against `expect` (and that it is
flagged initial), makes the writes in `then.writes` in order, and checks the latest answer against
`then.expect` (and that it is not initial), once the answers have [settled](live.md#the-sequence-of-answers).

A write is `{ op, entity, id, fields? }` with `op` one of `create`, `update`, `delete`, as
[Records: writes](../records/writes.md) defines them, or `{ op: "add", entity, id, relation, target }`,
which adds `target` to a to-many relation.

A case with `subscribe: false` checks that the answer after the writes is still the first one.

> **Planned.** A timeline form of `then`: a list of steps, each writes and an expected answer, to pin
> the order of answers ([Live](live.md#the-sequence-of-answers), rule 3) and that no equal answer is
> given twice (rule 2).

## Cases that belong to a host

The cases `query.core.when-*` hold `when`, which is not a key of this spec: it is how a WE template
holds a query back until it can be asked ([Template format: queries](../template/query.md#unresolved-operands-and-when)).
A host that implements WE's templates runs them. A backend skips them.

> **Planned.** These cases move to the template suite, beside `query-compile.json`.

## Running and known gaps

A backend runs the cases of every level it claims, and skips the others, saying so. A case it does
not yet pass SHOULD be listed by id as a **known gap**, with the reason, and run inverted, so a gap
that closes is noticed and a new failure is not hidden among the old ones.

> **Planned.** Cases for cursor paging (`after`, `nextCursor`), `count: true`, the `eq` operator and
> conditions on who wrote a value.

---

Implemented by: [`queryVectors.ts`](../../../packages/backend-system/conformance/src/queryVectors.ts)
(the runner), [`conformance/src/index.ts`](../../../packages/backend-system/conformance/src/index.ts)
(`queryLevels`, known gaps).
Pinned by: [`query.json`](../../../packages/backend-system/conformance/vectors/query/query.json),
run against the in-memory backend in CI and against the production backend at each pin.
