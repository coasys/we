# Records: writes

A **write** changes one record. There are six:

| Write                         | Takes                                  | Does                                         |
| ----------------------------- | -------------------------------------- | -------------------------------------------- |
| [create](#create)             | a type, fields, and optionally an id   | makes a record                               |
| [update](#update)             | a type, an id, fields                  | writes the fields given, and leaves the rest |
| [delete](#delete)             | a type, an id                          | removes the record                           |
| [add](#add-remove-and-set)    | a type, an id, a to-many relation, ids | adds members                                 |
| [remove](#add-remove-and-set) | a type, an id, a to-many relation, ids | removes members                              |
| [set](#add-remove-and-set)    | a type, an id, a to-many relation, ids | replaces the members                         |

Each write takes effect **whole or not at all**: a write refused for one field writes none of them.
Several writes that must take effect together are an [operation](../operations/README.md), which runs
them in one transaction.

Each write is checked before anything is written: against the record type ([Validation](#validation)),
and against the dataset's policy, where it has one. A refused write says why
([Write problems](#write-problems)).

## Fields in a write

`fields` is an object of field name to value:

- A **property** takes a value of its type ([Values](README.md#values)). A value that is text in the
  form of the type is read as it: `"3"` for a `number` property is `3`, `"true"` for a `boolean` is
  `true`. Any other value of the wrong type is refused.
- A **to-one relation** takes one id, or a record holding an `id`, which means its id. A list is
  refused, whatever it holds.
- A **to-many relation** takes a list of ids, or of records holding an `id`: on create, its members;
  on update, its new members, replacing the old.
- `''` or `null` **clears** the field ([The clearing rule](README.md#the-clearing-rule)). For a to-many
  relation, `[]` empties it.

A relation's value may name a record the writer does not hold: in a shared dataset it can arrive
later. A value naming a record the writer holds that is not of the relation's target type is refused
(`notAReference`).

### Metadata is not written

`id`, `type`, `author`, `createdAt` and `updatedAt` are not fields. A write whose `fields` hold one of
them is refused (`readOnly`). The implementation sets them: `author` to the person whose write
created the record, `createdAt` when it was created, `updatedAt` when any write changes it.

## Create

`create` makes a record of a type, with the fields given:

1. The type MUST NOT be a [base type](record-types.md#base-types) (`abstract`).
2. The id is the one given, or one the implementation makes, unique in the dataset. An id given that
   a record in the dataset already has is refused (`exists`).
3. Each property the fields do not give, or give as no value, that has a [default](record-types.md#properties)
   gets its default.
4. A required property with no value after that is refused (`missingRequired`).
5. The record is written with its fields and metadata, and the write answers with its id.

## Update

`update` writes the fields given to an existing record of the type, and leaves every other field as it
was. A field given as no value is cleared. A record not in the dataset is refused (`notFound`); so is
one of another type.

Defaults are not applied on update.

## Delete

`delete` removes a record of the type: afterwards no read finds it. A record not in the dataset is
refused (`notFound`).

A delete also takes the record's id out of every relation of other records in the dataset that holds
it, as far as the writer holds them. A property that happens to hold the id as text is a value, not a
reference, and stays.

A reader MUST still leave out a reference to a record it cannot find
([Query: include](../query/core.md#include)).

> **Why readers leave out references too.** In a shared dataset, a record pointing at the deleted one
> may be written on another replica after the delete, where no cleanup at delete time could reach it.

## Add, remove and set

For a to-many relation of an existing record:

- `add` adds each id given that is not a member already. For an [ordered](README.md#order) relation,
  at the end, in the order given.
- `remove` removes each id given that is a member. Others keep their order.
- `set` makes the members exactly the ids given, in the order given.

A to-one relation is written by `update`, never by these three; naming one is refused
(`wrongCardinality`). So is a [reverse relation](record-types.md#reverse-relations) (`readOnly`).

## Validation

Before writing, an implementation checks the write against the record type, and refuses it, writing
nothing, when:

| Problem            | Refused when                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `unknownType`      | the dataset has no record type of the name or IRI given.                                                        |
| `abstract`         | a create names a base type.                                                                                     |
| `appendOnly`       | an update, delete or relation write names a record of an [append-only type](record-types.md#append-only-types). |
| `unknownField`     | a field given is not a property or relation of the type.                                                        |
| `readOnly`         | a field given is record metadata, or a reverse relation.                                                        |
| `wrongType`        | a property's value is not of its type, read as above.                                                           |
| `notAllowed`       | a property's value is not in its `options`.                                                                     |
| `wrongCardinality` | a to-one relation is given a list, a to-many one a single id, or a relation write names a to-one relation.      |
| `notAReference`    | a relation's value names a record held that is not of the relation's target type.                               |
| `missingRequired`  | a create leaves a required property without a value, or a write clears one.                                     |
| `exists`           | a create gives an id a record in the dataset already has.                                                       |
| `notFound`         | an update, delete or relation write names a record not in the dataset, or not of the type.                      |

## Write problems

A refused write answers with every problem found, not only the first, as data:

```json
{
  "refused": true,
  "problems": [
    { "field": "status", "problem": "notAllowed", "allowed": ["todo", "doing", "done"] },
    { "field": "title", "problem": "missingRequired" }
  ]
}
```

Each problem holds `problem`, one of the names above, `refusedByPolicy`, or `refusedBySystem` (the
system a [bridge](../bridges/README.md) writes to refused it, with its reason), and, where it is about one
field, `field`. A problem MAY carry the facts a reader needs to say what to do: `expected` (the type),
`allowed` (the options), `cardinality`. It carries no sentence: each reader writes its own words from
the facts.

A write refused by the dataset's policy answers with `refusedByPolicy` and the policy's reason
([Policy: judgement](../policy/judgement.md)).

---

Implemented by: [`recordContract.ts`](../../../packages/backend-system/shared/src/recordContract.ts)
(`WriteValue`), [`entities.ts`](../../../packages/backend-system/inmemory/src/entities.ts) (the
in-memory backend's writes), the write check in
[`@we/entities`](../../../packages/entities/src/index.ts).
Pinned by: [Conformance](conformance.md).

**Not yet checked by WE's in-memory backend.** It refuses an id already in use, clearing a required
field, a list given to a to-one relation, a write to an append-only record, and a write the policy
does not allow, each naming one problem. It does not yet refuse a value outside `options` or of the
wrong type, an unknown field, a missing required field, a base type or a reference to a record of
another type; it lets a write set `author` and `createdAt`; and a write to a record that is not there
does nothing.
