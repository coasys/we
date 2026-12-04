# Query: SPARQL annex

_Normative for the core level._ This annex gives the meaning of a core query as a SPARQL 1.1 query
over the records' [RDF reading](../records/rdf.md). A query's answer is the records this SPARQL
selects, in its order, each read as a row ([The answer](core.md#the-answer)).

No implementation has to run SPARQL. One that answers a query otherwise conforms when it selects the
same records in the same order. Where this annex and the chapters disagree, one of them is wrong, and
the fix is a change to whichever it is.

## The translation

A query `q` over record type `T` is:

```sparql
SELECT ?r WHERE {
  ?r rdf:type/rdfs:subClassOf* T .     # a record of T, or of a type extending T
  OPTIONAL { ?r p₁ ?k₁ }               # one per key of q.order (see Order)
  FILTER ( W(q.where, ?r) )
}
ORDER BY …
LIMIT q.limit OFFSET q.offset
```

`W(w, ?x)` is the where-object `w` as a SPARQL expression about the record bound to `?x`, built by the
rules below. `{}` is `true`. Every key of a where-object is one expression, and the expressions are
joined with `&&`.

> **Why each condition is an `EXISTS`.** SPARQL matches a triple pattern only when the triple is
> there, and a field with no value has no triple. Stated as `EXISTS` over the field's triple, every
> condition fails on a field with no value, which is the absent-value rule
> ([No value matches nothing](core.md#no-value-matches-nothing)), with nothing added to say it.

### Field conditions

For a property or relation `f` with IRI `p` and a fresh variable `?v`:

- `v` is the operand as a term: an id as an IRI; text as `xsd:string`, except that for a `date` or
  `datetime` field, text in that type's form is a literal of that type; a number as `xsd:double`; a
  boolean as `xsd:boolean`.
- `K(a, b)` holds when `a` and `b` are of one kind, both numeric, both IRIs, or both literals of one
  datatype: `(isNumeric(a) && isNumeric(b)) || (isIRI(a) && isIRI(b)) || (isLiteral(a) && isLiteral(b) && DATATYPE(a) = DATATYPE(b))`.
- `E(a, b)` is `K(a, b) && a = b`: equal, and never across kinds. This is the where-object's strict
  equality, where SPARQL's own `=` and `!=` raise an error across kinds.
- `T(a)` is the text a [text match](core.md#field-conditions) reads: `STR(a)` for a string, number,
  boolean, date or datetime. A `json` value's text (a list's entries joined by `,`) has no SPARQL
  function and is outside this annex.

| Condition                              | `W`                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| `v` or `{ "eq": v }`                   | `EXISTS { ?x p ?v FILTER(E(?v, v)) }`                                                 |
| `[v₁, …]`                              | `EXISTS { ?x p ?v FILTER(E(?v, v₁) \|\| …) }`; `[]` is `false`                        |
| `{ "not": v }`                         | `EXISTS { ?x p ?v FILTER(!E(?v, v)) }`                                                |
| `{ "not": [v₁, …] }`                   | `EXISTS { ?x p ?v FILTER(!E(?v, v₁) && …) }`                                          |
| `{ "contains": t }`                    | `EXISTS { ?x p ?v FILTER(CONTAINS(LCASE(T(?v)), LCASE(t))) }`                         |
| `{ "startsWith": t }`                  | `EXISTS { ?x p ?v FILTER(STRSTARTS(T(?v), t)) }`                                      |
| `{ "endsWith": t }`                    | `EXISTS { ?x p ?v FILTER(STRENDS(T(?v), t)) }`                                        |
| `{ "gt": v }` (and `gte`, `lt`, `lte`) | `EXISTS { ?x p ?v FILTER(K(?v, v) && ?v > v) }`, one term per bound, joined with `&&` |
| `{ "exists": false }`                  | `NOT EXISTS { ?x p ?v }`                                                              |
| `{ "exists": true }`                   | `EXISTS { ?x p ?v }`                                                                  |

### Relation conditions

For a relation `f` with IRI `p` (or a reverse relation, read as `^q`):

| Condition       | `W`                                       |
| --------------- | ----------------------------------------- |
| `{ "some": w }` | `EXISTS { ?x p ?m FILTER(W(w, ?m)) }`     |
| `{ "none": w }` | `NOT EXISTS { ?x p ?m FILTER(W(w, ?m)) }` |

### Metadata and combinators

| Condition                | `W`                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `id`                     | the field rules with `?x` itself in place of `?v`, with no triple: `v` is `E(?x, <v>)` |
| `type`                   | `EXISTS { ?x rdf:type/rdfs:subClassOf* <v> }`                                          |
| `createdAt`, `updatedAt` | the field rules with `p` as `dcterms:created`, `dcterms:modified`                      |
| `{ "AND": [w, …] }`      | `W(w₁) && …`; `[]` is `true`                                                           |
| `{ "OR": [w, …] }`       | `W(w₁) \|\| …`; `[]` is `false`                                                        |
| `{ "NOT": w }`           | `!W(w)`                                                                                |

`author` is the provenance level, with `p` as `dcterms:creator`.

## Order

Each key `k` of `order`, with IRI `p`, adds `OPTIONAL { ?r p ?k }` to the pattern and two terms to
`ORDER BY`, so that a record with no value comes last in either direction:

```sparql
ORDER BY (!BOUND(?k)) ASC(?k)      # "asc"
ORDER BY (!BOUND(?k)) DESC(?k)     # "desc"
```

SPARQL orders text by code point, and this spec by UTF-16 code units. The two differ only for text
holding characters outside the Basic Multilingual Plane, where this spec's order holds.

Paging by cursor (`after`) is the rows after the cursor's row in this order, with `STR(?r)` as the
last `ORDER BY` key to break ties ([Paging](core.md#paging)).

## Include and select

`select` and `include` decide what each row carries, not which rows the answer holds, so they do not
change the SPARQL above. For each record selected:

- its row holds the fields its RDF reading gives (all of them, or those `select` names);
- an included relation `f` with IRI `p` holds, for that record bound as `?x`, the answer of the
  include's own query, translated by the same rules with `?x p ?r` added to its pattern. Its `limit`
  is applied per record, which is why it is its own query.

## Several record types

A query over types `T₁ … Tₙ` selects the union, each record once: the pattern's first line becomes
`?r rdf:type/rdfs:subClassOf* ?t . VALUES ?t { T₁ … Tₙ }`, with `SELECT DISTINCT ?r`. Which type a
record two of them answer with is listed under is [De-duplication](core.md#de-duplication)'s rule,
not SPARQL's.

## Beyond core

> **Planned.** The other levels' meaning in SPARQL: traversal as property paths (`p+` for a
> transitive walk, `^p` for `direction: "in"`), counts as `COUNT` subqueries, provenance through each
> value's signed statement. Bounded levels and per-anchor limits have no single-query SPARQL form.
