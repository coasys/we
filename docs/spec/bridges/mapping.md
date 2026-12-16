# Bridges: mapping

A **mapping** is a JSON document saying how a system's [items](contract.md#items) are records, and
how records are written back as items. It is data: an engine's runner reads it, so a bridge's mapping
can be read, checked against the record types it serves, and forked like any other document.

```json
{
  "bridge": "1",
  "id": "https://example.org/bridges/microblog",
  "driver": "atproto",
  "functions": ["atproto"],
  "entities": { "Post": { "properties": { "text": { "type": "string", "required": true } }, "relations": {} } },
  "map": [
    {
      "type": "Post",
      "from": { "container": "app.bsky.feed.post" },
      "id": { "template": "at://{author}/{container}/{key}" },
      "createdAt": { "path": ["createdAt"] },
      "fields": { "text": { "path": ["text"] } }
    }
  ]
}
```

## The document

| Key         | Value                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bridge`    | REQUIRED. This spec's mapping format version: `"1"`.                                                                                                                       |
| `id`        | REQUIRED. The mapping's IRI.                                                                                                                                               |
| `driver`    | REQUIRED. The kind of driver the mapping is written for, as the driver names itself ([Describe](contract.md#describe)).                                                    |
| `version`   | The mapping's own version, chosen by its author.                                                                                                                           |
| `functions` | The [driver function](#driver-functions) catalogs its transforms call.                                                                                                     |
| `namespace` | The IRI prefix of the record types `entities` declares, as in a [records document](../records/record-types.md#the-document).                                               |
| `entities`  | The record types the bridge serves, in the [records format](../records/record-types.md). A mapping MAY instead serve types its engine already holds, naming them in `map`. |
| `map`       | REQUIRED. A list of [type maps](#type-maps), in order.                                                                                                                     |
| `layout`    | A [layout](#layouts): the type map for every record type no entry of `map` names.                                                                                          |

## Type maps

A type map says which items are records of one record type, and how to read each part of them.

| Key                      | Value                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `type`                   | REQUIRED. The record type, by name or IRI.                                                                     |
| `from`                   | REQUIRED. Which items are its records ([Selecting items](#selecting-items)).                                   |
| `id`                     | How a record's id is built from its item ([Ids](#ids)). Default: `{ "template": "{key}" }`.                    |
| `author`                 | Where the record's author is read from ([Metadata](#metadata)). Default: the item's author.                    |
| `createdAt`, `updatedAt` | Where the record's times are read from. Default: the item's.                                                   |
| `fields`                 | An object of field name to [field map](#fields) or [relation map](#relations).                                 |
| `writes`                 | Which writes this type allows ([Writing back](#writing-back)). Default: every write the driver's level allows. |

A field of the record type that `fields` does not name has no value on every record the map reads,
and a write giving it a value is refused (`readOnly`). A [reverse relation](../records/record-types.md#reverse-relations)
needs no map: it is read from the relation it reverses, wherever that relation is held.

### Selecting items

`from` is `{ "container": c, "where": w? }`:

- `container` names the container the items are in (a table, a collection, an entry type, a graph),
  or a list of them.
- `where`, a [where-object](../query/core.md#the-where-object) over the item's body, narrows to the
  items that match. Its keys are the body's top-level keys. A condition on a key holding a list
  matches when any entry of the list matches, as a condition on a to-many relation's ids does.

**An item is a record of at most one type**: the first type map in `map`, in order, whose `from` it
matches, and then the layout. A map that should claim a narrower set of items than a later one comes
before it.

> **Why `where` over the body.** Many systems mark an item's kind inside it: a `$type` key, a type
> column, a link to a class. A `where` reads any of them, and the same `where` also says what a
> create must write ([Create](#create)), so recognising a record and making one cannot drift apart.

### Ids

`id` is `{ "template": t }`, in the syntax of an [RFC 6570](https://www.rfc-editor.org/rfc/rfc6570)
URI template of level 1, whose variables are the item's parts: `container`, `key` and `author`. The
record's id is the template with each variable replaced by the part as it stands. Unlike RFC 6570's
expansion, nothing is percent-encoded, so a DID keeps its colons.

The template MUST be reversible: each variable at most once, and each pair of variables separated by
literal text that cannot occur in the first. A runner reads an id back into the item's parts by
matching it against the template; an id that does not match names no record of the type.

A record id SHOULD be an absolute IRI (`at://did:plc:…/app.bsky.feed.post/3k…`,
`urn:example:tasks:42`), so it is the same IRI in every engine the bridge runs in.

### Metadata

`author`, `createdAt` and `updatedAt` are each a [field map](#fields) over the item, read as the
record's metadata ([Records: record metadata](../records/README.md#record-metadata)). Without one,
the item's own part is used. An author is read as a person's identifier: a transform turns a
system's account id into one where they differ.

## Fields

A field map reads one property from the item, and says how a written value goes back:

| Key      | Value                                                                                                                                                                                                     |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`   | REQUIRED. Where the value is in the item's body: a list of steps, each a key of an object or an index of a list (`["reply", "parent", "uri"]`). The steps are JSON Pointer's reference tokens, unescaped. |
| `single` | Where the system holds several values at `path` for one property: `"first"` or `"last"` of them, in the order the driver gives ([Items](contract.md#items)).                                              |
| `read`   | A [transform](#transforms) from the value at `path` to the property's value.                                                                                                                              |
| `write`  | A transform from the property's value to the value written at `path`.                                                                                                                                     |

The value at `path` is the property's value, read as [Records: values](../records/README.md#values)
says. A path that leads nowhere, or to `null` or `''`, is no value. A value that cannot be read as the
property's type is no value, and the runner reports it: a runner never invents a value the system
does not hold.

A field map with `read` and no `write` is read-only: a write giving that field a value is refused
(`readOnly`). With neither, the value is read and written as it is.

### Transforms

A transform is an expression `{ "$": "…" }` in the [operations expression
subset](../operations/expressions.md), with these names bound:

| Name    | In      | Is                                                                 |
| ------- | ------- | ------------------------------------------------------------------ |
| `value` | `read`  | the value at `path` (no value where there is none)                 |
| `value` | `write` | the property's value being written                                 |
| `item`  | both    | the item: `item.container`, `item.key`, `item.author`, `item.body` |

It may call the core functions, and the [driver functions](#driver-functions) of the catalogs the
mapping lists. A transform is pure: the same inputs give the same value, everywhere.

A pair of `read` and `write` transforms SHOULD be inverses, so that a value written reads back as the
same value.

### Driver functions

A **driver function** is a pure, total function a driver offers to transforms: the system's own
codecs, which the expression subset does not have and should not grow (decoding a graph store's
literal encoding, reading a content id, a system's date format). A driver offers its functions in
named, versioned **catalogs**, as a template host offers its catalogs to templates
([Template format: catalogs](../template/catalogs.md)); a mapping lists the catalogs it calls in
`functions`, and a runner refuses a mapping calling a function no listed catalog has.

## Relations

A relation map reads one relation. Where the relation's members are held says which form it takes:

| Form                                                                   | Members are held                                                                                                                | Example                                                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `{ "path": p, "ref"?, "single"? }`                                     | **here**: in this item's body, at `p`, as one reference (a to-one) or a list (a to-many)                                        | an ATProto reply's `reply.parent.uri`; a foreign-key column; a graph node's links under one predicate |
| `{ "heldBy": { "path": p, "ref"?, "order"? } }`                        | **by the members**: each member item holds a reference to this record at `p`                                                    | a channel's messages, each naming its channel; a reply naming the post it answers                     |
| `{ "join": { "container": c, "from": f, "to": t, "ref"?, "order"? } }` | **in join items** of their own: each item in container `c` holds this record's reference at path `f` and a member's at path `t` | a SQL join table; a membership record somebody else wrote                                             |

`ref` says how a reference in the system becomes a record id:

- `"id"` (the default): the reference is the record's id;
- `"key"`: the reference is the member item's key, in the target type's container, and the record id
  is the target type's id template expanded with it.

A runner reads a reference it cannot resolve to a record it holds as a member it does not hold
([Records](../records/README.md#open-for-the-shared-version), open question 4).

> **Why three forms.** Who holds a relation is a fact about the system, and it decides who may change
> it. A to-many relation held on the container's item can only be changed by whoever may write that
> item; held by the members or in join items, each membership is written by whoever adds it. Systems
> where only an item's author may change it (ATProto, Holochain, a signed log) hold memberships by the
> members or in join items, and a mapping that said otherwise could never write back.

### Order

An [ordered](../records/README.md#order) relation's order is read:

- held **here**, from the order of the list at `path`;
- held **in join items**, from the number at path `order` on each join item, lowest first, then by
  the join items' keys;
- held **by the members**, from a `heldBy.order` path on each member item, likewise.

A relation map for an ordered relation MUST give an order where its form needs one.

## Layouts

A **layout** is a type map for every record type at once: the mapping of a bridge that stores records
for itself, so that a record type defined after the mapping was written is stored with no new
mapping. It is a type map with no `type`, in which these variables may stand inside any text,
written `{name}`:

| Variable     | Is                                                                     |
| ------------ | ---------------------------------------------------------------------- |
| `{type}`     | the record type's name                                                 |
| `{typeIri}`  | the record type's IRI ([Records: RDF reading](../records/rdf.md#iris)) |
| `{field}`    | the field's name                                                       |
| `{fieldIri}` | the field's IRI                                                        |

and `fields` holds three keys in place of field names: `*property`, the field map of every property;
`*one`, the relation map of every to-one relation; `*many`, the relation map of every to-many
relation. An explicit entry in `map` for a type takes precedence over the layout for that type.

```json
"layout": {
  "from": { "container": "{type}" },
  "id": { "template": "urn:example:{container}:{key}" },
  "fields": {
    "*property": { "path": ["{field}"] },
    "*one": { "path": ["{field}"], "ref": "key" },
    "*many": { "join": { "container": "{type}__{field}", "from": ["owner"], "to": ["member"], "ref": "key", "order": ["position"] } }
  }
}
```

A driver with the **write** level and a layout creates whatever containers a new record type needs
([Install](contract.md#install)).

## Writing back

A runner turns each [record write](../records/writes.md) into item writes, from the same mapping, and
hands them to the driver as one batch ([Apply](contract.md#apply)).

### Create

1. The container is `from.container`, which MUST be one container, not a list, for a type that is
   created.
2. The body holds each field given, written at its `path` (through its `write` transform), and each
   equality condition of `from.where`, so that the new item is selected by its own type map.
3. The key and author come from the id given, read back through the id template; where the template
   has no `{key}` or no id is given, the driver chooses the key. The author is the person writing,
   never a value from the fields.
4. A relation held here is written into the body. A relation held by members writes each member
   item; one held in join items creates a join item per member.

### Update, delete and relation writes

- **Update** writes each field given at its path, and leaves the rest of the body as it was.
- **Delete** deletes the record's item, and takes out the references to it in other items, join items
  included, that the writer may change ([Records: delete](../records/writes.md#delete)). A reference in
  an item the writer may not change stays, and does not refuse the delete: a reader leaves it out.
- **Add, remove and set** on a relation held here rewrite the list at its path; held by members,
  write each member item's reference (set or cleared); held in join items, create or delete join
  items.

### What a write cannot do

A record write that needs an item write the system does not allow is refused, writing nothing:

- a field whose map has no inverse (`readOnly`);
- an item the writer may not change, where the system lets only an item's author change it (a
  member item, a join item or a container item somebody else wrote): `refusedBySystem`, naming the
  rule;
- a type whose `writes` excludes the write: `readOnly`.

`writes` is an object of `create`, `update`, `delete` and `relations` to `false`, for a type the
mapping reads and does not write back (a system's own records, mirrored but never authored here).

---

Implemented by: nothing yet.
Pinned by: nothing yet. Planned: a `bridges.json` vector family of items, a mapping, and the records it
reads; and records written, with the item writes they become.
