# The SPARQL read

A one-shot read of one entity can run as plain SPARQL through `perspective.querySparql`. The model
query (`Model.findAll`) is not used for it. The code is `src/sparqlRead.ts`. The adapter chooses
the path in `toRendererEntity` (`findAll`) and in `createAd4mQueryAdapter` (`plan`).

## What ADAM stores

- A link is a direct triple in the default graph, and a reifier: `?r rdf:reifies <<( s p o )>>`.
- The reifier holds the annotations `ad4m://ontology/author`, `timestamp`, `proofValid` and
  `status`.
- A value is a typed literal: a simple string, `xsd:integer`, `xsd:decimal`, `xsd:double`,
  `xsd:boolean` or `rdf:JSON`. A link to another entity is an IRI.
- The graph `ad4m://derived/all` holds `?s a <ClassIri>` for each entity of a class. The class IRI is
  the `targetClass` of the shape. An abstract class has its own entries, so a read of an abstract
  class is a read of that one type.

## How a read compiles

Two queries answer one read.

1. **The id query.** It selects `?s` from the type index. Then it adds, in this order:
   - the parent: `VALUES ?_a { … }` and one guarded link, or a property path (`+`) for a walk;
   - one `OPTIONAL` guarded link for each field that the `where` or the `order` names;
   - one `FILTER` with the whole `where` as a boolean expression;
   - `GROUP BY ?s`, and `ORDER BY` with `MIN` or `MAX` of the sort field, then `?s` for ties;
   - `LIMIT` and `OFFSET`.
2. **The hydration query.** It reads the links of the selected ids, with the author and time of
   each link. A field has the value of its latest link. A collection has all its values. The row
   has `author`, `createdAt` and `updatedAt` from the reifiers.

An `include` of a relation is one more hydration query, for the targets of that relation. A target
that is not in the type index of the related class is left out.

A guarded link is the triple, its reifier, and `proofValid = "true"`. The guard is on one reifier
variable, as in the model query.

An absent value matches no comparison. Each leaf is `COALESCE(…, false)`, so a `NOT` around an
unbound variable is not an error. `exists` is the one operator that asks about absence.

## What stays on the model path

The compiler returns a reason, and the caller reads through the model. These are the reasons:

| Query                                                                      | Reason                                                         |
| -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `limitPerAnchor`, `levels`                                                 | One window for each anchor does not exist in plain SPARQL 1.1. |
| A `$` projection or a count                                                | The aggregate is attached to each row by the model.            |
| An `include` with its own `where`, `order`, `limit` or a nested `include`  | Not compiled yet.                                              |
| A relation with no single target class (`items`)                           | The class of each member is read from its own type.            |
| `some` or `none` with a nested `where`                                     | Not compiled yet.                                              |
| A sort by a relation path (`writtenBy.name`)                               | Not compiled yet.                                              |
| `author` in a `where` or an `order`                                        | The author of an instance is not defined by one link.          |
| A field that is filled by code: getter, filtered relation, language lookup | There is no link to read.                                      |
| An ordered relation                                                        | The order is kept by the model.                                |
| A read of several entities                                                 | The union has its own handle.                                  |
| A live `query`                                                             | The subscription is the model's. See below.                    |

A parent walk (`transitive`) is a property path. A property path cannot carry the guard, so a step
of the walk can pass through an unverified link. The instance still has to be in the type index.

## Live queries

A live read still goes through `Model.query`. To run the SPARQL read again on a change, the
adapter needs a subscription that tells it when the answer may have changed. `liveSparql` in the SDK
is the nearest thing. The adapter would then run the id query and the hydration query again on each
notice, and give the result to the same snapshot object as now.

## Capabilities

`plan` reports no gap for a one-shot query that compiles. So `exists`, `startsWith`, `endsWith`,
a string range and a sort by several keys are accepted for a one-shot read. A live read keeps the
model's gaps (`ad4mCapabilities`).
