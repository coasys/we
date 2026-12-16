# JSON as the neutral syntax for the core specs

The shared specs that WE, AD4M and any other implementation could all implement start with two: **Records** (what a piece of data is) and **Query** (how data is asked for). After them come the shared specs: Operations, Policy, Workflows, Bridges and Verifiable authorship. This page proposes one rule for how all of them are written:

> Each spec defines an **abstract model**. It is exchanged in one **syntax**: JSON, as JSON-LD with a fixed `@context`. Its **meaning** is given normatively in RDF: Records through an RDF and SHACL reading, Query through a SPARQL annex.

The rest of this page explains what that rule says, why JSON is the syntax rather than Turtle, SHACL or SPARQL, and what accepting it would mean for AD4M, for RDF-native clients and for backends that are not RDF at all.

## Model, syntax and meaning

Each spec fixes three separate things. The model matters most, but the form it is sent in and what that form means are decisions too:

| Layer       | What it is                                                                                  | Tied to a format?                 |
| ----------- | ------------------------------------------------------------------------------------------- | --------------------------------- |
| **Model**   | The concepts a spec defines and the rules they follow, apart from how they are written down | No. It belongs to no format.      |
| **Syntax**  | The written form those concepts take when one implementation sends them to another          | Yes, one: JSON-LD                 |
| **Meaning** | What that written form says, in terms that line up with anyone else's data                  | Yes: RDF (triples, SHACL, SPARQL) |

For Records and Query, those concepts are record types, records with their fields and relations, writes and why one is refused, and the questions a query can ask.

So the model is format-independent. But "the specs can be written in either JSON or RDF" is not true at the level that matters for interoperability. A spec has to pick **one** form that crosses the boundary, or two implementations cannot talk to each other. RDF is then the _meaning_ of that form, not a second, equal way to send it.

Here is one record type, the same in each layer:

```json
{
  "@context": "https://example.org/ns/records/v1",
  "@id": "https://example.org/tasks#Task",
  "properties": {
    "title": { "type": "string", "required": true },
    "status": { "type": "string", "options": ["todo", "doing", "done"] }
  },
  "relations": {
    "assignee": {
      "to": "https://example.org/people#Person",
      "cardinality": "one"
    }
  }
}
```

and its RDF and SHACL reading, which the spec defines and tests:

```turtle
tasks:Task a rdfs:Class, sh:NodeShape ;
  sh:property
    [ sh:path tasks:title ; sh:datatype xsd:string ; sh:minCount 1 ; sh:maxCount 1 ] ,
    [ sh:path tasks:status ; sh:datatype xsd:string ; sh:maxCount 1 ;
      sh:in ( "todo" "doing" "done" ) ] ,
    [ sh:path tasks:assignee ; sh:class people:Person ; sh:nodeKind sh:IRI ; sh:maxCount 1 ] .
```

## Why the mapping only works one way

If the JSON and RDF forms could be converted freely in both directions, it would not matter which one is the base. They can't.

- **Records to RDF/SHACL works for every record type, but not back.** A record type says things SHACL does not express:
  - which writes are refused, and the reasons, field by field;
  - that an empty string and `null` both mean "no value";
  - that a relation's order matters;
  - the fixed metadata every record carries (`id`, `type`, `author`, `createdAt`, `updatedAt`).

  In the other direction, SHACL allows endless shapes that are not record types at all: property paths, `sh:or`, SPARQL-based constraints. So every record type has a SHACL reading, but most SHACL shapes are not record types.

- **Query to SPARQL works for every query, but not back.** Query is a deliberately smaller language:
  - a query object and a where-object;
  - organised in levels: core, traversal, aggregates, live, provenance;
  - with its meaning defined by compiling each query to SPARQL.

  Every Query becomes SPARQL. Most SPARQL (OPTIONAL patterns, property paths, arbitrary joins, CONSTRUCT) is not a Query.

When one direction works for everything and the other doesn't, the smaller language is the one to standardise. The larger one is where its meaning is grounded. That is the relationship between JSON and RDF here.

## Why JSON as the syntax

**1. Backend neutrality depends on it.** If SHACL and SPARQL were the base syntax, every conforming backend would need an RDF engine. That suits RDF-native systems (AD4M, NextGraph, Solid) and shuts out SQL, Holochain and document stores.

- With JSON as the syntax, a SQL backend accepts a query object and compiles it to SQL, as an RDF backend compiles it to SPARQL. Both are judged by the same test vectors.
- This is already proven, not speculative: a SQL backend and a Holochain backend each pass WE's backend conformance suite without any RDF stack.

**2. Everything that writes these documents already writes JSON.** That includes:

- app templates and their query objects;
- LLM tool calls;
- AD4M's own model query, which is a JSON object today;
- ATProto's Lexicons;
- most of the web's APIs.

A syntax that people and models produce reliably matters more for a spec meant to be adopted than one that is more expressive.

**3. A small, closed language can be tested.**

- Test vectors can say exactly what conforms: this document, this query, this answer.
- RDF's own reading is open-world: inference never concludes that a value is missing, only that it is not known. That is right for merging data from many sources. SHACL adds the closed checks a contract needs (the `sh:minCount 1` above reports a task with no title), but it checks a graph, and many graphs mean the same thing. Two implementations agree most simply on one written form that a test vector can be compared against, and a closed JSON syntax is that form.

**4. JSON-LD keeps what RDF is for.**

- Every document carries an `@context`, and record types and fields are named by IRI.
- So the JSON people write is RDF to any reader that wants it.
- Global names, merging with other vocabularies and SPARQL over the result are all kept. Nothing is translated away.

**5. There is precedent.** W3C's Verifiable Credentials 2.0 works the same way. Its data model is RDF in meaning, but credentials are exchanged as JSON-LD documents with a required `@context`, not in "any RDF syntax". Because the context is fixed, a consumer can process a credential as plain JSON, and run a JSON-LD processor only if it wants the triples.

## What this does not mean

- **It does not demote RDF.** The RDF reading is a normative part of each spec, checked by the same test vectors as the JSON. If it were an informative appendix, "JSON with an RDF meaning" would slide into "JSON, and RDF if you're lucky". It must not.
- **It does not mean storing JSON.** An RDF database stores triples, and a SQL database stores rows. The specs say nothing about the inside of an implementation, only about its boundary.
- **It does not forbid SPARQL, Turtle or SHACL.** An RDF store keeps answering raw SPARQL, exports Turtle and validates with SHACL. Those stay the store's own features, outside the neutral specs. They work only with RDF backends, and that is fine.
- **It is not WE's JSON.** The neutral forms use the family's words and IRIs, not any one project's. For example:
  - `type` rather than WE's `entity`;
  - one record type per document rather than a map of them;
  - IRIs rather than names under a namespace key.

  WE's own formats change to match, as AD4M's do.

## What accepting it means in practice

### For the specs

- Each spec publishes a fixed JSON-LD `@context` and names every term by IRI, in a namespace the family owns (not `example.org`, and not one project's).
- Test vectors are JSON in and JSON out, plus the RDF expected from each JSON document. A JSON answer that is right but whose triples are wrong fails.
- Consumers may treat conforming documents as plain JSON, without a JSON-LD processor, because the context is fixed. Anyone who wants triples gets them from the context.

### For any implementation

It must accept and produce the JSON at its boundary:

- its API or backend contract;
- the bundles it installs;
- the record type documents and saved queries it shares.

Its JSON must also mean, as RDF, what the spec says. Inside, it may store and compute however it likes.

### For an RDF database, with AD4M as the example

AD4M already works this way: its model query is a JSON object compiled to SPARQL, its shapes are registered as SHACL written in JSON, and its instances come back as JSON. Where the JSON appears:

| Moment                   | What crosses the boundary | What the RDF database does inside                                        |
| ------------------------ | ------------------------- | ------------------------------------------------------------------------ |
| Installing a record type | A record type document    | Derives the SHACL shape and stores it                                    |
| A write                  | A record                  | Turns it into triples, or loads the JSON-LD directly through its context |
| A query                  | A query object            | Compiles it to SPARQL and runs it                                        |
| An answer                | Records                   | Builds them from the triples it found                                    |

What would change for AD4M is _which_ JSON, not whether it uses JSON:

1. **The model query becomes a binding of Query.** It would use Query's query object and where-object, plus AD4M's own additions (author, principal, link status). WE's AD4M backend could then hand queries over unchanged, instead of translating them.
2. **Record types become an input.** Registering shapes would also accept a neutral record type document and derive the SHACL itself, as AD4M's model classes already derive it from a class.
3. **Real IRIs and a published context.** Predicates such as `recipe://name` become proper, namespaced IRIs.
4. **AD4M's link encoding must produce Records' triples.** Its encoding (a direct triple, a reifier, metadata) has to yield the triples Records says a record means, including author and timestamps. This is the one real obligation, and AD4M is closer to it than any other backend, because the meaning is native to it.

AD4M's graph stays the source of truth; links, SPARQL and stored SHACL are untouched. If anything the rule favours AD4M, since a SQL backend has to map onto a meaning AD4M already has.

### For a backend that is not RDF

A SQL, Holochain or document backend accepts and produces the same JSON. If its JSON-LD conforms, it is already producing RDF, without running an RDF engine. That is what lets its data meet everyone else's.

### For an RDF-native client, such as a semantic browser

A client that keeps its own graph (Turtle as source, an Oxigraph store) loses nothing.

- **Reading:** records arrive as JSON-LD, which loads into its store as triples through the context, with no converter.
- **Writing:** it keeps its graph internally and sends JSON-LD at the boundary. Compacting its triples with the context gives exactly that.
- **Querying:** it keeps SPARQL locally. To query any conforming backend, including ones that aren't RDF, it sends a Query object. Against an RDF backend it may still send SPARQL directly, outside the neutral specs.

Such a client would also be the clearest proof of the whole arrangement: an app that is neither WE nor built on AD4M, reading and writing the same spaces through Records and Query.

## Open questions

- **Interface formats.** This page covers the data specs. Pages and templates are a separate decision. The same reasoning applies if they become things shared between implementations, which would make their exchange form JSON-LD too. Order is where that is contested:
  - a page is an ordered tree, and RDF keeps no order natively;
  - a JSON-LD page with `@list` children has an exact RDF reading, so it can still be loaded and edited as a graph;
  - but if the graph is the source of truth, keeping the tree well-formed and ordered becomes a rule every editor must follow, rather than something the format guarantees.
- **Ordered relations in Records.** For the same reason they are an optional level, not core: a link store keeps no order without extra links.
- **Who hosts the context and the namespace,** under a change process that every implementing project accepts. A context hosted in one project's repository is that project's spec under a neutral name.
- **How strictly consumers must treat the context.** Fixed and checked by value (as in Verifiable Credentials 2.0), or resolved like any JSON-LD context. Fixed is simpler and safer, and is what this page assumes.
