# Specifications

A family of specifications for software where people own their data and shape their own tools: what
a record is, how it is asked for and written, how another system's data becomes records, the rules a
space runs by, and how an interface is described as data. Each spec says what an implementation has
to do to read, validate and run the same data and get the same answer. They describe formats and
behaviour, not this repository's code. Where a spec and the code disagree, one of them is wrong, and
the fix is a change to whichever is.

WE implements the family. The data-layer specs are written to be implemented by other engines too,
and are offered as the starting point for a shared version.

This directory is laid out to move to its own repository whole. Links between its files are
relative and stay inside it. Links out to the implementation in this repository appear only in the
"Implemented by" and "Pinned by" footer at the end of each section, so the specs read on their own
once those footers are dropped or rewritten.

## The family

```
EXISTING STANDARDS (cited, never rewritten)
  RDF · RDFS · OWL · SHACL · JSON-LD · SPARQL · ODRL 2.2 · SCXML · DID Core
        │ profiled by ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ DATA CORE: every engine implements it                                   │
│   records      record types, records, writes, the clearing rule         │
│   query        asking for records; levels; live reads                   │
│   operations   declared compound writes, and the expressions they use   │
│   bridges      one system's own data ⇄ records: a contract + a mapping  │
├─────────────────────────────────────────────────────────────────────────┤
│ BEHAVIOUR: builds on the core                                           │
│   workflows    states, moves, approvals, typed refusals                 │
│   policy       who may write what: a profile of ODRL, and its judgement │
└─────────────────────────────────────────────────────────────────────────┘
        ▲ reads and writes data                ▲ stores and syncs it
┌───────────────────────────────┐   ┌─────────────────────────────────────┐
│ INTERFACE: any renderer       │   │ IDENTITY AND SYNC: specified apart  │
│   template                    │   │   identity, keys, signed links,     │
│   host contracts              │   │   graph stores, peer transport,     │
│   host functions              │   │   shared-graph sync                 │
└───────────────────────────────┘   └─────────────────────────────────────┘
```

- **The data core and behaviour are the shared centre.** They are the specs every engine
  implements: an interface engine and a data engine meet there, and depend on
  each other only through them.
- **The interface and the identity and sync layer never depend on each other**, only on the shared
  centre. A template needs no identity system or network; a data engine needs no renderer. Each can be
  adopted alone.
- **A bridge connects a system that is not an engine**: a database, another network, a peer-to-peer
  application. Written once, as a mapping and a small driver, it runs in every engine that implements
  the family, so the same system is never mapped twice.

## The specs

| Spec                                            | Layer     | What it covers                                                                                                                                                                                                                                                                                                                  | Status                        |
| ----------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| [Query](query/README.md)                        | data core | Asking for records: the where-object, order and paging, include and select, traversal, counts, live reads, provenance conditions, refusal, by level.                                                                                                                                                                            | Draft 0.1                     |
| [Records](records/README.md)                    | data core | Record types (fields, types, relations, inheritance, interfaces), records and their metadata, writes, the clearing rule, order.                                                                                                                                                                                                 | Draft 0.1                     |
| [Operations](operations/README.md)              | data core | Declared operations: named, parameterised compound writes over records, the steps they are built from, how they run, and the expression subset they compute with.                                                                                                                                                               | 1.5                           |
| [Bridges](bridges/README.md)                    | data core | How a system's own data becomes records and back: the contract every bridge meets, and the declarative mapping.                                                                                                                                                                                                                 | Draft 0.1                     |
| [Workflows](workflows/README.md)                | behaviour | States a record moves through, what entering one requires, approvals, and the outcome of a move.                                                                                                                                                                                                                                | Draft 0.1                     |
| [Policy](policy/README.md)                      | behaviour | Who may write what in a space, as a profile of ODRL, and the one judgement every engine makes the same way.                                                                                                                                                                                                                     | Draft 0.1                     |
| [Host contracts](host-contracts/README.md)      | interface | The host state and actions a template relies on beyond records, queries and operations: named, versioned contracts (navigation, view state, session, layout, presence, identity, space settings, appearance, vocabulary, record types, workflows, history, shell), their members and change events, and a host's own contracts. | 1.2                           |
| [Function catalogs](host-functions/catalogs.md) | interface | The computation a host lends to template expressions beyond the core library, in named, versioned catalogs (calendar, reactions, involvements, boards, requirements, permissions, records, messages, places): each function's options and what it answers.                                                                      | Each catalog its own, all 0.x |
| [Templates](template/README.md)                 | interface | The template format's stable core: nodes and their child positions, block types, values, the template expression language, queries, handlers and local state, routing, panels, degradation and versioning, the safety rules, catalogs, and the renderer vectors.                                                                | 1.4                           |

The same list as data, with what each spec builds on and the standards it reuses, is
[`family.json`](family.json): what a map of the family is drawn from. A test holds it to this table and
to each spec's own "Reuses" section.

## Rules for the family

1. **Reuse before adding.** Where a well-established standard covers a concept, a spec is a profile of
   it, not a rewrite; where one covers a concept completely, the family cites it and has no spec of
   its own. Each spec opens by saying what it **reuses**, what it **restricts** (the subset that
   counts) and what it **adds**.
2. **JSON, readable as linked data.** Every format is JSON, and readable as JSON-LD through a
   context. A system that does not use RDF reads plain JSON. Meaning comes from mapping keys onto
   existing vocabularies; where a context cannot restructure a document, the spec gives a normative
   mapping to RDF.
3. **Nothing from one engine.** A rule belongs in a spec only if it could be implemented with no
   particular store and no particular renderer. How an engine stores or enforces something is that
   engine's mapping, not the spec's.
4. **Levels, and refusal.** A spec divides what not every implementation can do into levels. An
   implementation says which it implements, and refuses what it does not, never answering with a part
   silently dropped.
5. **Two implementations.** A change to a data-layer spec passes its conformance suite on at least
   two very different implementations before it is final.
6. **Extensions are namespaced.** A feature not yet in a spec is named under its own namespace, so no
   implementation can misread it as the spec's, and is proposed to the spec when it ships.

## Terms

The words every spec in the family uses for the same things:

| Term               | Meaning                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| **Record**         | One stored thing: an id, a record type, and fields.                                                         |
| **Record type**    | What kind of thing a record is: the fields it has and the relations it holds.                               |
| **Field**          | A named part of a record: a **property** (a value) or a **relation** (other records).                       |
| **Dataset**        | A set of records read and written together. A shared dataset is held by several people.                     |
| **Person**         | Somebody who writes records, named by an identifier such as a DID, whatever device they write from.         |
| **Agent**          | Software acting for a person, such as an AI agent or a bot. Never the person themself.                      |
| **Engine**         | An implementation of the data core: it holds datasets, answers queries, runs operations, and judges writes. |
| **Backend**        | Whatever holds the records an engine reads: its own store, or a system reached through a bridge.            |
| **Bridge**         | The mapping and driver that make one system's own data readable and writable as records.                    |
| **Host**           | The implementation that loads a document (a template, a query) and decides what it may do.                  |
| **Implementation** | Anything that reads or runs a format in this family.                                                        |

Some systems use other words for these. The specs use only the words above: never perspective,
neighbourhood, subject class, instance, or entity.

## Conventions

**Keywords.** The key words MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, SHOULD NOT,
RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in
[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119) and [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174)
when, and only when, they appear in all capitals. Each is used only where it is meant: a sentence
without one is description, not a requirement.

**Normative and not.** Every section is normative unless it is marked otherwise. Three kinds of text
are set apart and are not:

- _Rationale_, in a block quote starting **Why**, says why a rule is the way it is. Short; the
  rule stands without it.
- _Planned_, in a block quote starting **Planned**, names behaviour the format already leaves room
  for and an implementation does not yet have to provide. A planned item becomes normative only
  when a later version of the spec says so.
- _Examples_ illustrate a rule. Where an example and the rule seem to disagree, the rule wins.

**Versions.** Each spec carries its own version, stated at the top of its README, as
`major.minor`. A minor version adds to the format without changing what a valid document already
means; a major version may. The data a spec describes carries its own format version too (an
operations manifest's `version`, a template's `schemaVersion`, a bundle's `formatVersion`), which is a different number with
its own rules, given in each spec's versioning section.

**Conformance suites.** A spec comes with a suite of language-neutral vectors: inputs and the
outputs a conforming implementation produces from them. The suite is authoritative where the prose
and the suite disagree, and a disagreement is a bug in one of them, to be fixed in whichever is
wrong rather than lived with. An implementation conforms when it passes every vector of the suite
for the spec version it claims, and does what the prose requires where no vector reaches.

**Vector sets.** A suite's files are a versioned set. Each file names the JSON Schema it is valid
against, beside it (`$schema`), and carries the set's version as semver (`version`), the spec version
it pins (`spec`), and how an answer is compared with what the file expects (`compare`: the JSON
Pointers left out of the comparison, and the lists compared as sets). Everything a case needs is in
the file or in a file beside it, never in an implementation's source. A major version changes a file's
shape or an answer a case expects, a minor one adds cases, a patch changes only wording, and the set's
`CHANGELOG.md` says what each version changed. **An implementation states the version of each set it
passes**, as in "policy vectors 1.1.0". A suite's conformance page names the one function an
implementation writes to run it. So far the policy, operations and workflow suites are sets in this
sense.

**Terms.** The words in [Terms](#terms) mean the same in every spec.
