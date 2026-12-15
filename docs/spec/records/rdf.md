# Records: RDF reading

Records and record types are JSON. This file gives the RDF graph each one denotes, so that a reader
built on RDF reads them with their meaning, the [query spec's SPARQL annex](../query/sparql.md) has a
graph to state its meaning over, and a record type's rules can be checked with a SHACL processor. It is
a reading, not a storage format: a store holds records however it likes, and conforms as long as what
it reads back denotes this graph.

## Prefixes

| Prefix                  | IRI                                           |
| ----------------------- | --------------------------------------------- |
| `rec:`                  | `https://we.example/ns/records#`              |
| `model:`                | `https://we.example/ns/model#`                |
| `rdf:`, `rdfs:`, `xsd:` | the W3C RDF, RDFS and XML Schema vocabularies |
| `sh:`                   | `http://www.w3.org/ns/shacl#`                 |
| `dcterms:`              | `http://purl.org/dc/terms/`                   |
| `dash:`                 | `http://datashapes.org/dash#`                 |

**The `we.example` IRIs are provisional**, as the template and operations readings' are: placeholders
until the family's shared namespace is decided, when every IRI here moves with it.

## IRIs

- **A record type** is the IRI of its `namespace` (the type's own, else its document's, else its
  author's: see [Choosing a namespace](record-types.md#choosing-a-namespace)) followed by its name. A
  document read with no namespace and no known author is read under `model:`, so a type `Task` is
  `model:Task`.
- **A property or relation** is its `predicate` where it declares one, otherwise the namespace of the
  type that declares it followed by the field's name: `model:title`. A field keeps the IRI of the
  type that declares it in every type extending that one.
- **An interface field** keeps the interface's IRI; a type implementing the interface maps its own
  field onto it ([Interfaces](#interfaces)).

These rules are pinned by the
[record IRI vectors](../../../packages/backend-system/conformance/vectors/records/iris.json): each
manifest, the author's namespace it was declared under, and every IRI it means. An implementation that
stores IRIs MUST name every type and field as they do.

A record-type document reads as JSON-LD through [`context.jsonld`](context.jsonld), so a manifest is
linked data without a separate mapping.

### Ids

A record is the IRI its id names. An id that is not an absolute IRI is read against the dataset's
base IRI: `c1` in a dataset based at `https://example.org/ds/1/` is
`<https://example.org/ds/1/c1>`. A person is the IRI of their identifier (`did:key:z6Mk…` is an
IRI as it stands).

## A record

A record `r` of type `T` denotes:

| Triple                 | When                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `r rdf:type T`         | always: one type, the record's own                                                                            |
| `r dcterms:creator a`  | `a` its author                                                                                                |
| `r dcterms:created t`  | `t` its `createdAt`, an `xsd:dateTime`                                                                        |
| `r dcterms:modified t` | `t` its `updatedAt`, an `xsd:dateTime`                                                                        |
| `r p v`                | for each property `p` with a value `v`, as a literal of the property's datatype (below)                       |
| `r p m`                | for each relation `p` and each member `m`, as an IRI                                                          |
| `r rec:sequence s`     | additionally, for each ordered relation, `s` a node giving its members in order ([below](#ordered-relations)) |

A field with no value denotes no triple. A reverse relation denotes no triple of its own: the triples
are the relation it reads.

That a record is also of every type its type extends follows from the record types' `rdfs:subClassOf`
triples, under RDFS entailment. A reader without entailment reads `?r rdf:type/rdfs:subClassOf* T`.

### Datatypes

| Property type | Literal                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------- |
| `string`      | `xsd:string`                                                                                 |
| `number`      | `xsd:double`                                                                                 |
| `integer`     | `xsd:integer`                                                                                |
| `boolean`     | `xsd:boolean`                                                                                |
| `date`        | `xsd:date`                                                                                   |
| `datetime`    | `xsd:dateTime`                                                                               |
| `json`        | `rdf:JSON`, the value in canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)) |
| `file`        | the IRI the value names, not a literal                                                       |

### Ordered relations

An ordered relation `p` holds its members both ways: a triple `r p m` per member, so a reader that
does not care about order reads it as any relation, and one node giving the sequence:

```turtle
<r> rec:sequence [ rec:of model:subtasks ; rec:members ( <m1> <m2> <m3> ) ] .
```

## A record type

A record type `T` denotes an `rdfs:Class` and a SHACL node shape for it:

| Declaration           | Triples                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| the type              | `T a rdfs:Class, sh:NodeShape` (the class is its own shape)                                                  |
| `description`         | `T rdfs:comment "…"`                                                                                         |
| `extends: S`          | `T rdfs:subClassOf S` and `T sh:node S`                                                                      |
| `abstract: true`      | `T dash:abstract true`                                                                                       |
| `appendOnly: true`    | `T rec:appendOnly true`                                                                                      |
| a property `p`        | `T sh:property [ sh:path p ; sh:datatype d ; sh:maxCount 1 ]`, `d` the property's literal datatype           |
| `required`            | `sh:minCount 1` on the property's shape                                                                      |
| `default: v`          | `sh:defaultValue v`                                                                                          |
| `options: [v, …]`     | `sh:in ( v … )`                                                                                              |
| a `file` property     | `sh:nodeKind sh:IRI` in place of `sh:datatype`                                                               |
| a relation `p` to `S` | `T sh:property [ sh:path p ; sh:class S ; sh:nodeKind sh:IRI ]`; no `sh:class` for a relation with no target |
| `cardinality: one`    | `sh:maxCount 1` on the relation's shape                                                                      |
| `reverseOf: q` on `S` | `sh:path [ sh:inversePath q ]` in place of `sh:path p`, and `p rec:reverseOf q`                              |
| `ordered`             | `p rec:ordered true`                                                                                         |
| `containment`         | `p rdfs:subPropertyOf rec:part`                                                                              |
| `polymorphic`         | `p rec:polymorphic true` (or `false` where an untyped relation says so)                                      |
| `annotations`         | `T rec:annotations "…"^^rdf:JSON` (likewise on a property's or relation's shape)                             |

`dash:abstract` is from DASH, the widely used companion vocabulary to SHACL; no W3C vocabulary has a
term for a class with no members of its own.

The shape is closed over the record's fields, not over its triples: a record of `T` may have triples
this reading does not describe (other applications' statements about it), and is still a record of
`T`.

### Interfaces

_Level: interfaces._ A type `T` implementing interface `I` with field `f` mapped to its own field
`g` denotes:

```turtle
T rec:implements I .
g rdfs:subPropertyOf f .
```

so that, under RDFS entailment, every value of `g` is a value of `f`, and a record of `T` is found by
a query over `I`'s fields. A type implementing `I` is also read as `T rdfs:subClassOf I` for the
purpose of finding its records.

---

Implemented by: nothing yet. WE's production adapter writes record types as SHACL ([`shapeCodec.ts`](../../../packages/backend-system/ad4m/src/shapeCodec.ts)), with predicates and markers of its own; that is a storage binding, not this reading.
Pinned by: nothing yet ([Conformance](conformance.md)).
