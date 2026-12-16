# Query

**Spec version 0.1 (draft).** Offered as the starting point for a shared query spec. Until one is
agreed, this is WE's.

A query asks for records: which record types, which records of them (`where`), in what order, how
many, with which related records alongside, and whether the answer should follow the data as it
changes. It is written as JSON, names record types, fields and relations from the data model
([Records](../records/README.md)), and never names a backend. Every implementation that answers the
same query over the same records answers with the same rows.

This spec defines what a query means. It does not define how a backend stores records or how it
runs a query: a backend may compile a query to SPARQL, to SQL, to its own index lookups, or run it
over rows in memory, and conforms as long as the answer is the one this spec gives.

> **Why a query spec, when SPARQL exists.** SPARQL asks questions of triples. An application asks
> questions of records: "the open tasks on this board, newest first, with who is on each". Written in
> SPARQL that question depends on how records are encoded as triples, which differs between stores,
> and every application writes its own encoding into its queries. A record query states the question
> once, in the data model's terms, and each store answers it. Its meaning is still SPARQL's: the
> [SPARQL annex](sparql.md) gives the SPARQL query each core query means, over the records' RDF form.

## Reuses, restricts, adds

**Reuses:**

| Standard                                                                                                | For                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [SPARQL 1.1 Query](https://www.w3.org/TR/sparql11-query/)                                               | The meaning of a core query: the [annex](sparql.md) translates each one into SPARQL over the records' [RDF form](../records/rdf.md). |
| [JSON](https://www.rfc-editor.org/rfc/rfc8259)                                                          | The syntax.                                                                                                                          |
| [JSON-LD 1.1](https://www.w3.org/TR/json-ld11/)                                                         | A query and its rows can be read as linked data through the records' context.                                                        |
| [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) / [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174) | Requirement keywords.                                                                                                                |

**Restricts:** of SPARQL's meaning, a query can express only what the levels below hold: no
arbitrary graph patterns, no property paths beyond one relation walked, no `OPTIONAL` except through
`include`, no aggregates but those in [Aggregates](aggregates.md).

**Adds:**

- a JSON syntax for record queries, and one condition grammar (the where-object) shared with every
  other spec that selects records;
- the absent-value rule in a query: a field with no value matches no condition but `exists: false`;
- traversal from anchor records: one step, transitive, or by bounded levels;
- **live reads**: what a query that follows the data promises (no standard covers following a
  query's answer; notification protocols such as Solid Notifications and WebSub follow resources);
- capability levels and refusal: a backend says what it runs, and a query it cannot run is refused,
  never answered with part of it dropped.

## Contents

| File                          | What it specifies                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [This file](#levels)          | Levels, terms, conformance classes, what stays open.                                                                      |
| [Core](core.md)               | The query object, the where-object, order, limits and paging, include, select, several record types, the answer, refusal. |
| [Traversal](traversal.md)     | `scope`: reading what is reached from anchor records.                                                                     |
| [Aggregates](aggregates.md)   | Counts over a relation, and ordering by one.                                                                              |
| [Live](live.md)               | A query that follows the data.                                                                                            |
| [Provenance](provenance.md)   | Conditions on who wrote a record or a value.                                                                              |
| [Conformance](conformance.md) | The vectors: their shape, how to run them, how results are compared.                                                      |
| [SPARQL annex](sparql.md)     | What each core query means, as SPARQL.                                                                                    |

## Levels

A backend says which levels it implements. A query using a level its backend lacks is
[refused](core.md#refusal).

| Level          | What it holds                                                                                                                            | Requires |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **core**       | The query object, the where-object, order, limit, offset and cursor paging, include, select, several record types in one query, refusal. | —        |
| **traversal**  | `scope`: anchors, direction, transitive walks, bounded levels, per-anchor limits.                                                        | core     |
| **aggregates** | Count projections, and ordering by a count or a related record's field.                                                                  | core     |
| **live**       | A query that follows the data.                                                                                                           | core     |
| **provenance** | Conditions on who wrote a record, or the value of one field.                                                                             | core     |

Each level is all or nothing: a backend that claims one runs every feature in it, except where this
spec names a feature a backend MAY refuse within its level. A backend MAY declare a feature it runs
but does not honour as _degraded_ ([Refusal](core.md#refusal)).

## Terms

The data model's terms are [Records](../records/README.md)'s: **record type**, **record**,
**field** (a **property** or a **relation**), **dataset**. This spec adds:

| Term         | Meaning                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query**    | A JSON object asking for records ([The query object](core.md#the-query-object)).                                                                    |
| **Row**      | One record in an answer: an object holding the record's `id`, its `type` where the answer asks for it, and its fields.                              |
| **Answer**   | What a query gives: a list of rows, with a total count and a cursor where asked ([The answer](core.md#the-answer)).                                 |
| **No value** | What a field holds when it was never written or was cleared ([Records: the clearing rule](../records/README.md#the-clearing-rule)).                 |
| **Backend**  | The implementation that holds records and answers queries.                                                                                          |
| **Host**     | The implementation that receives a query from its author, checks it, and hands it to a backend. In a system with no such step, the backend is both. |

## Conformance classes

| Class            | Conforms when it                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Backend**      | Answers every [query vector](conformance.md) of each level it claims, and refuses every query using a level or feature it does not claim.            |
| **Host**         | Refuses a query its backend cannot run before handing it on, and never hands a backend a query with part of it dropped ([Refusal](core.md#refusal)). |
| **Query writer** | Writes queries that validate against this spec. A template, a tool or an agent.                                                                      |

## Open for the shared version

The rules below are this draft's answers to questions a shared spec has to settle. Each is marked
where it applies.

1. **The clearing rule.** `''` and `null` are no value ([Records](../records/README.md#the-clearing-rule)).
2. **Union de-duplication.** A record two listed types both answer with is listed once, under the
   first type in the list ([Core: several record types](core.md#de-duplication)). The alternative is the most specific
   type.
3. **Multi-valued properties.** A property holds one value; a list held in a `json` property is one
   value ([Core: where](core.md#field-conditions)).
4. **Case.** `contains` ignores case; `startsWith` and `endsWith` do not ([Core](core.md#field-conditions)).
5. **Order without a limit.** An order by a relation path or a count MAY be ignored without a `limit`
   ([Aggregates](aggregates.md#ordering-by-a-count-or-a-related-field)).
6. **The cursor's order.** A cursor pages by the query's order, with `id` breaking ties
   ([Core: paging](core.md#paging)). Paging by timestamp alone is the alternative.
7. **Live updates on the wire.** This spec defines each result as a whole answer; a binding MAY send
   changes instead ([Live](live.md#on-the-wire)). The change format (the ids that left, the rows upserted, and a revision,
   is the proposed basis) is not settled.

## Pending renames

The prose uses the data model's words. These JSON keys keep the names WE's implementation reads today,
to be renamed once, when the shared syntax is agreed:

| Key today        | Means                                | Proposed           |
| ---------------- | ------------------------------------ | ------------------ |
| `entity`         | the record type, or types, asked for | `type`             |
| `scope.anchor`   | the anchors' record type             | `scope.anchorType` |
| `__subjectClass` | a row's record type, on the row      | `type`             |

## Versioning

A minor version adds to a level, or adds a level, without changing what a valid query already
means. A major version may. A query carries no version of its own: it is read by the version of this
spec its reader implements, and a key that version does not know is [refused](core.md#unknown-keys).

---

Implemented by: [`@we/query`](../../../packages/query/README.md) (the IR, the compiler, planning,
routing, the reference engine, live queries).
Pinned by: [`query.json`](../../../packages/backend-system/conformance/vectors/query/query.json),
run by [`queryVectors.ts`](../../../packages/backend-system/conformance/src/queryVectors.ts).
