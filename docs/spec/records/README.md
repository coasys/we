# Records

**Spec version 0.1 (draft).** Offered as the starting point for a shared records spec. Until one is
agreed, this is WE's.

A **record** is one stored thing: a task, a post, a person's reaction, a place. Every record has an
id, a **record type**, and fields. A record type says what fields its records have: **properties**,
which hold values, and **relations**, which hold other records. This spec defines how a record type is
declared, what a record holds, what each kind of write does to it, and how records and record types
read as RDF. It is the data model the [query](../query/README.md), [operations](../operations/README.md)
and the rest of the family are written against.

It does not define how anything is stored. A backend may keep records as rows, documents, signed
links or entries in a peer-to-peer store, and conforms as long as every read and write means what this
spec says.

## Reuses, restricts, adds

**Reuses:**

| Standard                                                                                        | For                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [RDF 1.1](https://www.w3.org/TR/rdf11-concepts/) and [RDFS](https://www.w3.org/TR/rdf-schema/)  | What a record and a record type mean: a record is a resource with an `rdf:type`; a record type is an `rdfs:Class`; inheritance is `rdfs:subClassOf` ([RDF reading](rdf.md)).                                                                     |
| [SHACL Core](https://www.w3.org/TR/shacl/)                                                      | What a record type says about its records: datatypes, required fields (`sh:minCount`), single values (`sh:maxCount`), closed lists (`sh:in`), defaults (`sh:defaultValue`), relation targets (`sh:class`), reverse relations (`sh:inversePath`). |
| [XML Schema datatypes](https://www.w3.org/TR/xmlschema11-2/)                                    | The value types.                                                                                                                                                                                                                                 |
| [Dublin Core terms](https://www.dublincore.org/specifications/dublin-core/dcmi-terms/)          | Record metadata: `dcterms:creator`, `dcterms:created`, `dcterms:modified`.                                                                                                                                                                       |
| [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339)                                              | Timestamps.                                                                                                                                                                                                                                      |
| [JSON](https://www.rfc-editor.org/rfc/rfc8259), [JSON-LD 1.1](https://www.w3.org/TR/json-ld11/) | The syntax, readable as linked data.                                                                                                                                                                                                             |

**Restricts:** of SHACL, only the constraints above; no SPARQL-based constraints, no property paths
beyond one predicate read forwards or backwards, no logical constraints (`sh:or`, `sh:not`). Of RDFS,
single inheritance only.

**Adds:**

- **writes**: create, update and delete, and adding, removing and setting a relation's members, with
  what each does and refuses (SHACL validates data; it does not say how data is written);
- **the clearing rule**: `''` and `null` are no value, and a required field cannot be cleared;
- **typed write problems**: a refused write says, as data, what was wrong with each field;
- **ordered relations**: the order of a relation's members as part of the data;
- **base types** and **interfaces**: a type no record is ever created as, and a shape other types
  declare they fit, field by field;
- **annotations**: a place for what other specs (interfaces, interpretation) say about a record type,
  kept intact by every implementation.

## Contents

| File                                     | What it specifies                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [This file](#records-and-their-metadata) | Records, their metadata, values, the clearing rule, order, levels, terms.                               |
| [Record types](record-types.md)          | How a record type is declared: properties, relations, inheritance, base types, interfaces, annotations. |
| [Writes](writes.md)                      | Create, update, delete, the relation writes, validation and typed write problems.                       |
| [RDF reading](rdf.md)                    | The triples a record and a record type denote.                                                          |
| [Conformance](conformance.md)            | What pins this spec today, and the vectors still to come.                                               |

## Levels

| Level          | What it holds                                                                                                                                                                 | Requires |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **core**       | Record types with properties, relations and single inheritance; records; every write; the clearing rule; ordered relations.                                                   | —        |
| **interfaces** | `implements`: a record type declaring it fits an interface, field by field, and queries of the interface finding it ([Record types: interfaces](record-types.md#interfaces)). | core     |
| **provenance** | Who wrote each field's current value, beside who created the record.                                                                                                          | core     |

> **Planned.** Computed fields, whose value is derived from other fields or records and never written;
> unique keys, the fields whose values no two records of a type share.

## Records and their metadata

A record is an object holding its metadata and its fields:

```json
{
  "id": "urn:uuid:7b0c…",
  "type": "Task",
  "author": "did:key:z6Mk…",
  "createdAt": "2026-12-01T09:30:00.000Z",
  "updatedAt": "2026-12-01T10:02:11.000Z",
  "title": "Write the onboarding guide",
  "status": "doing",
  "assignee": "urn:uuid:41d2…",
  "subtasks": ["urn:uuid:9a1e…", "urn:uuid:c3f0…"]
}
```

### Record metadata

Five keys are the record's own. No record type may declare a field with one of these names.

| Key         | Holds                                                                                                                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | The record's id: text, unique within its dataset, never reused, never changed.                                                                                                           |
| `type`      | The record's record type, by name or IRI. A record has exactly one type. It is also a record of every type its type extends ([Inheritance](record-types.md#inheritance)).                |
| `author`    | The person whose write created the record, by their identifier (a DID, where the data layer has them). Never a device or a key that signed for them, and never an agent acting for them. |
| `createdAt` | When the record was created, as RFC 3339 text in UTC (`2026-12-01T09:30:00.000Z`).                                                                                                       |
| `updatedAt` | When a field of it was last written, as `createdAt` is.                                                                                                                                  |

`id` and `type` are set when a record is created and never change. `author`, `createdAt` and
`updatedAt` are written by the implementation, never by a write's fields
([Writes](writes.md#metadata-is-not-written)).

An id is any text an implementation can keep unique. Where a record is read as RDF, its id is an IRI:
an id that is not an absolute IRI is read against the dataset's base IRI ([RDF reading](rdf.md#ids)).

> **Why `author` is the person.** A person writes from several devices, and lets agents write for
> them. "Who made this" is a question about the person; which key signed is a question about trust,
> which a data layer that signs answers separately ([Provenance](#levels)).

### Values

Each property holds one value of its declared type ([Record types: properties](record-types.md#properties)):

| Type       | A value is                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `string`   | JSON text.                                                                                                                                 |
| `number`   | A JSON number, read as an IEEE 754 double.                                                                                                 |
| `integer`  | A JSON number with no fractional part, between −2⁵³+1 and 2⁵³−1.                                                                           |
| `boolean`  | `true` or `false`.                                                                                                                         |
| `date`     | Text `YYYY-MM-DD`.                                                                                                                         |
| `datetime` | RFC 3339 text with a time zone.                                                                                                            |
| `json`     | Any JSON value but `null`: an object, a list, a number, text, a boolean. The whole value is the unit of writing.                           |
| `file`     | Text: an IRI naming content stored apart from the record (a content address, a URL). How the content is stored and fetched is a binding's. |

A to-one relation's value is one record's id. A to-many relation's value is a list of ids; for an
[ordered](#order) relation, in its order, otherwise in no order anything may depend on.

### The clearing rule

A field that was never written, and a field that was cleared, has **no value**. Three written values
mean no value:

- **absent**: the field is not given;
- **`null`**;
- **`''`**, the empty string. An implementation MUST NOT store an empty string for a field: writing
  `''` at creation, as a default, or in an update, clears the field, and the record reads exactly as
  if the field had never been written.

A field with no value is absent from the record as read, and matches no condition in a query but
`exists: false` ([Query: no value matches nothing](../query/core.md#no-value-matches-nothing)). A
required field cannot be cleared: a write that would clear one is refused.

An empty list and an empty object are values, not absences, so "none" and "not decided" stay
distinct.

> **Why `''` is no value.** Several stores cannot tell an empty string from no value, and a format
> that let the two differ would make one record mean different things on different backends.

### Order

A to-many relation declared `ordered` holds its members as a sequence: an order somebody chose, part
of the data, not an artefact of when each member was written. The sequence is the value:

- setting the relation writes it whole, in the order given;
- adding a member appends it at the end;
- removing a member leaves the others in their order;
- every read gives the members in that order.

Two implementations reading the same records MUST give the same order. How an implementation keeps
the sequence (positions, a linked list, a sequence CRDT) is its own; what it reads back is not.

A to-many relation that is not ordered is a set: a read MAY give its members in any order, and
nothing may depend on it.

> **Why a fact, not a mechanism.** The blocks of a post are in the order their author dragged them
> into. That is a decision about the data, which every reader needs; how two people moving blocks at
> once are reconciled is the store's problem, and spelled here it would bind every store to one
> answer.

## Terms

The family's terms are in [the family README](../README.md#terms). This spec adds:

| Term          | Meaning                                                                               |
| ------------- | ------------------------------------------------------------------------------------- |
| **Property**  | A field holding a value of one type.                                                  |
| **Relation**  | A field holding other records: one (to-one) or several (to-many).                     |
| **Base type** | A record type no record is ever created as, which others extend.                      |
| **Interface** | A shape record types declare they fit, mapping their own fields onto its fields.      |
| **Write**     | One create, update, delete or relation write, which takes effect whole or not at all. |

## Open for the shared version

1. **Integer, date and file types.** This draft adds `integer`, `date` and `file` beside WE's
   `string`, `number`, `boolean`, `datetime` and `json`. SHACL shapes already use XSD datatypes, `xsd:integer` among them.
2. **How a record names its type.** This draft: explicitly, by its `type`. A graph store may recognise a record by the shape of its links, with no type stated; in this draft that is a query feature
   (finding records shaped like a type), not what makes a record one.
3. **Closed lists are enforced.** A property's `options` refuse any other value
   ([Record types](record-types.md#properties)), as a SHACL processor does with `sh:in`. A list that
   only suggests values is an annotation.
4. **A relation to a record not held.** A relation may name a record the reader does not hold (yet):
   in a shared dataset, the record it names can arrive later. An include leaves such a record out.
   Whether a relation's id list also leaves it out is open.
5. **Deleting a record others point at.** The delete takes the references the writer holds with it, and
   a reader leaves out any written elsewhere ([Writes: delete](writes.md#delete)). Whether deleting a
   record also deletes the records it holds as parts is open.
6. **What `author` holds.** This draft: the person, never a key that signed for them; which key signed
   is the provenance level's. WE's implementation stores the signing key as `author` today, and
   resolves the person where a rule needs one (an operation's `invokerDids`, a policy judging by
   person). One of the two moves.

## Pending renames

The prose uses the family's words. These keys keep the names WE's implementation reads today, to be
renamed once, with the shared syntax:

| Key today        | Means                                  | Proposed           |
| ---------------- | -------------------------------------- | ------------------ |
| `entities`       | the record types a document declares   | `types`            |
| `abstract`       | a base type                            | `base`             |
| `reverseOf`      | a relation read backwards from another | `reverseOf` (kept) |
| `__subjectClass` | the record's type, on a record as read | `type`             |

---

Implemented by: [`manifest.ts`](../../../packages/backend-system/shared/src/manifest.ts)
(`EntitySchema`, `validateManifest`), [`recordContract.ts`](../../../packages/backend-system/shared/src/recordContract.ts)
(`RecordInstance`, `WriteValue`), [`whereMatch.ts`](../../../packages/query/src/whereMatch.ts)
(`isAbsent`), the in-memory backend ([`entities.ts`](../../../packages/backend-system/inmemory/src/entities.ts)).
Pinned by: [Conformance](conformance.md).
