# Records: record types

A **record type** says what its records hold. Record types are declared in a document, as JSON:

```json
{
  "version": "1",
  "namespace": "https://example.org/tasks#",
  "entities": {
    "Task": {
      "description": "Something to do, with a status and someone on it",
      "extends": "Node",
      "properties": {
        "title": { "type": "string", "required": true },
        "status": { "type": "string", "options": ["todo", "doing", "done"], "default": "todo" },
        "dueDate": { "type": "datetime" }
      },
      "relations": {
        "assignee": { "target": "Person", "cardinality": "one" },
        "subtasks": { "target": "Task", "cardinality": "many", "ordered": true },
        "parent": { "target": "Task", "cardinality": "one", "reverseOf": "subtasks" }
      }
    }
  }
}
```

## The document

| Key          | Value                                                                                                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`    | REQUIRED. The document's own version, as text, chosen by its author.                                                                                                                                                 |
| `namespace`  | An IRI prefix for the document's record types and fields. A type `T` declared in it is the class `<namespace>T` ([RDF reading](rdf.md#iris)). Default: its author's ([Choosing a namespace](#choosing-a-namespace)). |
| `entities`   | REQUIRED. An object of record type name to [record type](#a-record-type).                                                                                                                                            |
| `operations` | Declared operations over these types ([Operations](../operations/format.md)).                                                                                                                                        |

A record type's **name** is its key: letters, digits and `_`, not starting with a digit. Names are
for people and for writing queries; a type is identified by its **IRI**, so two documents may each
declare a `Task` and both live in one dataset ([RDF reading](rdf.md#iris)).

### Choosing a namespace

A type is identified by its IRI, so a namespace decides which types are the same type. Two documents
that both declare `Task` under one namespace declare one class; under two, two classes that merely
share a name.

- **A document with no namespace takes its author's.** The host that installs it supplies one from
  whoever published it: a module's or a bundle's id, or the record that keeps a community's own model.
  A default shared by every author would make every space's `Task` one class, which is right only
  where they are meant to be the same, and then the documents say so by naming one namespace.
- **A type's IRI never changes.** Renaming a type means declaring a new one; a field that is renamed
  keeps its IRI by declaring it as its `predicate`.
- **Reusing a vocabulary is how types fit each other.** A field whose `predicate` is an IRI another
  vocabulary defines (`https://schema.org/endDate`) means what that vocabulary says, so two authors'
  types using it agree on it without coordinating.

## A record type

| Key           | Value                                                                  | Level      |
| ------------- | ---------------------------------------------------------------------- | ---------- |
| `properties`  | REQUIRED. An object of name to [property](#properties). May be `{}`.   | core       |
| `relations`   | REQUIRED. An object of name to [relation](#relations). May be `{}`.    | core       |
| `description` | One line saying what kind of thing a record of this type is.           | core       |
| `namespace`   | An IRI prefix for this type alone, overriding the document's.          | core       |
| `extends`     | The name of the type this one [extends](#inheritance).                 | core       |
| `abstract`    | `true`: a [base type](#base-types).                                    | core       |
| `appendOnly`  | `true`: an [append-only type](#append-only-types).                     | core       |
| `implements`  | [Interfaces](#interfaces) this type fits, each with its field mapping. | interfaces |
| `annotations` | What other specs say about this type ([Annotations](#annotations)).    | core       |

A field's name is unique across a type's properties and relations, its inherited ones included, and
is none of the [record metadata](README.md#record-metadata) names.

## Properties

| Key           | Value                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `type`        | REQUIRED. `string`, `number`, `integer`, `boolean`, `date`, `datetime`, `json` or `file` ([Values](README.md#values)). |
| `required`    | `true`: every record has a value, and no write may clear it.                                                           |
| `default`     | The value a record is created with when a create gives none. Not for `json`.                                           |
| `options`     | A closed list of the values allowed. A write of any other value is refused (`notAllowed`).                             |
| `predicate`   | The property's IRI, where it is not the type's namespace and the property's name ([RDF reading](rdf.md#iris)).         |
| `description` | One line saying what the property holds.                                                                               |
| `annotations` | What other specs say about this property ([Annotations](#annotations)).                                                |

A default is **written**: a create that gives no value for a property with a default writes the
default, so the record holds it as if it had been given, and a query matches it. A default of `''`
writes nothing ([The clearing rule](README.md#the-clearing-rule)). A property added to a type after
records of it exist has no value on those records until one is written; its default is not applied
to them.

> **Why written, not read.** A default only read back would make a query and a read disagree: the
> record would show `todo` and not match `{ status: 'todo' }`. Written, the two agree, and the record
> means the same on a backend that has never seen the type's declaration.

## Relations

| Key           | Value                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| `target`      | REQUIRED. The name of the type of record the relation holds, or `""` for any record.                           |
| `cardinality` | REQUIRED. `one` (a to-one relation) or `many` (a to-many relation).                                            |
| `ordered`     | `true`: the members are a sequence ([Order](README.md#order)). Only with `many`.                               |
| `reverseOf`   | The name of a relation on the target type: this relation reads it backwards ([below](#reverse-relations)).     |
| `containment` | `true`: the members are this record's **parts** (a post's blocks, a board's columns), not things it points at. |
| `polymorphic` | Whether each member is read as its own type ([below](#polymorphic-relations)).                                 |
| `predicate`   | The relation's IRI, as for a property.                                                                         |
| `description` | One line saying what the relation holds.                                                                       |
| `annotations` | What other specs say about this relation ([Annotations](#annotations)).                                        |

A relation's target need not be declared in the same document: it may be a type the dataset already
has.

### Reverse relations

A relation with `reverseOf` stores nothing. It holds the records whose relation `reverseOf` holds
this record: `parent` above holds the task whose `subtasks` include this one. It is read like any
relation and queried like any relation, and a write to it is refused (`readOnly`); to change it, write
the relation it reads.

Its `target` is the type declaring the relation it reads, and its `cardinality` says how many records
can hold this one: `one` where at most one can (a part has one container), `many` where several can.

> **Why one stored link, read from both ends.** Two relations that each hold the other's members
> (OWL's `inverseOf`) can disagree after two people edit them at once. One stored relation with a
> declared reverse cannot.

### Polymorphic relations

A relation's members are read as records of its `target`. Where a relation holds records of several
types (a collection holding text, images and tasks), each member must be read as the type it is, or a
member read as the target alone has only the target's fields.

- A relation with no target (`""`) is polymorphic unless it says `"polymorphic": false`.
- A relation whose target is a [base type](#base-types) or has types extending it says
  `"polymorphic": true` to have its members read as their own types.

A polymorphic relation's members carry their type as `type` wherever they are read.

### Containment

`containment` marks a relation whose members are the record's parts. Every reader can rely on it to
find a record's context: what a part belongs to is the record that holds it through a containment
relation. A record SHOULD be held as a part by at most one record.

> **Open for the shared version.** Whether deleting a record deletes its parts.

## Inheritance

A type that `extends` another has every field of that type, and of every type above it, as its own.
It may declare more fields; it may not redeclare an inherited one. A record of a type is also a record
of every type that type extends: a query for the type above finds it
([Query: the query object](../query/core.md#the-query-object)).

A type extends at most one other, and no type extends itself, directly or through others.

### Base types

A type with `"abstract": true` is a **base type**: no record is ever created as it, and a create
naming it is refused (`abstract`). It exists to be extended, so its fields are declared once for every
type extending it (every kind of content carries the same comments and reactions, say). A query for a
base type finds the records of every type extending it.

### Append-only types

A type with `"appendOnly": true` is **append-only**: once a record of it is written, it is never
updated or deleted, and its relations are never added to, removed from or set. Such a write is refused
(`appendOnly`, [Records: writes](writes.md#validation)). What would change the record is a new record
instead: a grant is taken back by a revocation naming it, never by editing or removing the grant.

For records whose history is what they are worth (who was granted what, who agreed, who held
something when), where a later write erasing an earlier one would rewrite that history. An
implementation holds it as strongly as its storage allows, and says how (a writer's own check, readers
ignoring the change, a server or validators refusing it).

## Interfaces

_Level: interfaces._

An **interface** is a record type that states a shape for others to fit: "has text", "holds parts".
It is declared like any type, usually as a base type, and other types **implement** it by mapping
their own fields onto its fields:

```json
"Message": {
  "properties": { "body": { "type": "string" } },
  "relations": {},
  "implements": { "TextContent": { "text": "body" } }
}
```

`implements` is an object of interface name to field mapping: the interface's field name to the
implementing type's field that holds it. Every required field of the interface is mapped; a mapped
field has the interface field's type and cardinality.

- A query for the interface finds the records of every type implementing it, and reads each mapped
  field under the interface's name: `Message` records come back with their `body` as `text`.
- A write through the interface's names is a write to the mapped fields.
- A type may implement several interfaces; it extends at most one type.

**A mapping may be declared by a third party.** A document may hold only `implements` declarations
for types another document declares (`"Message": { "implements": { … } }` with no fields), so two
applications that never coordinated can be read as one, without either changing its own types.

> **Why declared, not matched by name.** Recognising a type by its field names finds a password's
> `text` as text content, and misses a message whose text is its `body`. A declared mapping is
> precise; finding records that merely look like an interface is a query a reader can ask for on
> purpose, with the rows marked as inferred.

## Annotations

`annotations`, on a document's record type, property or relation, is an object of namespaced key to
any JSON value: what another spec says about the thing it is on. How a form lays a type out, which
field is a record's title, what a language model is told about a field: these are annotations, defined
by the specs that need them ([Template format](../template/README.md) for the interface's).

- A key is an IRI, or a prefix and a name (`ui:title`) whose prefix the document's annotations
  declare.
- An implementation MUST keep annotations it does not know, and give them back unchanged wherever it
  gives the declaration back.
- An annotation never changes what a record holds or what a write does. A rule that does belongs in
  this spec.

> **Why one place.** A declaration that grows a key for every concern that touches a type ends up
> with a store's, a form's and a model's needs mixed into the data model, and every reader has to
> know which keys it may ignore. In one namespaced object, a reader ignores what it does not know,
> and nothing is lost on the way through.

## Adoption

A pass that reads a conversation (a call's transcript, a channel) and finds a record of a subject class
needs a rule for what happens to it. A record type says that rule in one annotation, `adoption`:

| `adoption`      | What the pass does with a record of this subject class it finds                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ask` (default) | Puts it before a person as an **interpretation overlay** to keep or skip. Nothing is written until they keep it.                                    |
| `auto`          | Writes it as a **record** at once, with the same fields a kept interpretation overlay would have.                                                   |
| `never`         | Does **not** look for this subject class: it is left out of what the pass is asked to find, so nothing of the subject class is overlaid or written. |

- A missing `adoption` means `ask`. Any other value than the three words is not a rule: a reader
  treats it as `ask`. A writer leaves the key out for `ask`.
- `adoption` is about what to do with a find, not about whether a subject class may be found. A subject class a pass
  may be asked for is the host's list of targets (WE: `extractable`, and the space's own list of
  subject classes to look for). `auto` on a subject class that is not on that list writes nothing; `never` on one
  that is on it keeps it out.
- The pass, not a client, holds the rule. A client shows and sets `adoption`; the executor that runs
  the pass reads it from the shape and writes a record (`auto`), an interpretation overlay (`ask`) or neither
  (`never`). A host that lists interpretation overlays itself leaves out the subject classes that say `never`.
- A record the pass wrote under `auto` is an ordinary record: it can be edited or deleted like any
  other. The pass still marks where it came from, as it does for a kept interpretation overlay.
- Adding or changing `adoption` is an addition in the sense of [Changing a record type](#changing-a-record-type): it
  never changes what a record holds.

In the RDF reading, `adoption` is a key of the type's `rec:annotations` value
(see [the RDF reading](rdf.md)): `"adoption":"auto"` or `"adoption":"never"`. WE's AD4M backend stores it as
AD4M's own predicate instead: one `ad4m://adoption` link from the class's node shape, whose target is
`literal:string:auto` or `literal:string:never` (no link for `ask`; any other value reads as `ask`; the newest
link wins), and it reads no `adoption` key among the annotations
(`packages/backend-system/ad4m/docs/manifest-to-shacl.md`).

## Changing a record type

A record type with records in a shared dataset changes **only by adding**: a new optional property,
a new relation, a new `annotations` key, a looser `options` list. Records written under the old
declaration stay valid under the new one.

A change that would make existing records invalid or mean something else (a new required field, a
narrower type, a removed field, a changed `extends`) MUST be made as a new record type, with its own
IRI, and the records moved to it by writes. A reader that finds two declarations of one type IRI
that differ other than by adding SHOULD report it.

> **Why only adding.** In a shared dataset, a declaration and the records written under it arrive at
> each replica in no fixed order. A change that only adds is safe whichever arrives first; one that
> takes away would leave some replicas judging old records by new rules.

## A valid document

An implementation MUST refuse a document, writing none of it, that:

- lacks `version` or `entities`, or holds a key outside `annotations` that neither this spec nor
  another spec of the family defines (the [operations](../operations/README.md#the-data-model) spec's
  `blockable`, say);
- declares a field named like record metadata, or one name twice in one type with its inherited
  fields;
- has an `extends` naming a type it cannot find, or a cycle of `extends`;
- has a relation with `ordered` and `cardinality: "one"`, or a `reverseOf` naming no relation of its
  target;
- has a `default` of the wrong type, outside `options`, or on a `json` property;
- has an `implements` mapping an interface field to no field, or to a field of another type or
  cardinality, or leaving a required interface field unmapped.

---

Implemented by: [`manifest.ts`](../../../packages/backend-system/shared/src/manifest.ts)
(`EntitySchema`, `PropertySchema`, `RelationSchema`, `validateManifest`, `resolvesPolymorphically`).
Pinned by: [`manifest.test.ts`](../../../packages/backend-system/shared/src/manifest.test.ts).

**Not yet in WE.** `validateManifest` refuses the types `integer`, `date` and `file`: a file is
`"type": "string"` with `"format": "file"`. It does not read interfaces or `annotations`: it drops
`implements`, `annotations` and any key it does not know, where this spec keeps the annotations and
refuses the rest. It does not yet refuse a cycle of `extends`, a field that repeats an inherited one, a
name used by both a property and a relation, a relation named like record metadata, a field named
`type`, or, where there are no `options`, a `default` of the wrong type.
