# Bridges

**Spec version 0.1 (draft).** Offered as the starting point for a shared bridges spec. Until one is
agreed, this is WE's.

A **bridge** makes one system's own data readable and writable as records: the rows of a database,
the records in people's ATProto repositories, the entries of a Holochain application, the links of
a graph store. It is a Rosetta Stone between that system and every engine that implements the family:
written once, it runs in each of them, so the same system is never connected twice.

A bridge has two parts:

- **a mapping**, as data: which of the system's items are records of which [record
  type](../records/record-types.md), and how each field, id, author, relation and change is read
  from them and written back ([Mapping](mapping.md));
- **a driver**, as code: the small part that talks to the system itself. It presents the system's
  data as plain JSON **items**, hears their changes, applies writes, and says what the system
  guarantees ([Contract](contract.md)).

An engine runs any bridge with one **runner** of its own: the runner reads the mapping, asks the
driver for items, and gives its engine records, query answers and changes as the
[records](../records/README.md) and [query](../query/README.md) specs define them.

```
 the system ──▶ driver ──items──▶ runner (one per engine) ──records──▶ engine
                  ▲                  ▲
            code, per system    mapping, data, per system
```

## Every bridge maps

What differs between bridges is who chose the system's side:

- **Given.** The system has data of its own and a schema of its own (an existing database, ATProto's
  lexicons, an application's entry types), and the mapping is written to fit them.
- **Chosen.** The bridge stores records for itself, and its author chose the layout: one table per
  record type, one predicate per field. Such a bridge's mapping is a **layout**: a rule that gives
  the mapping of any record type, so a record type defined this morning is stored with no mapping
  written for it ([Layouts](mapping.md#layouts)).

## Reuses, restricts, adds

**Reuses:**

| Standard                                                                   | For                                                                                                                                                                                                 |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [R2RML](https://www.w3.org/TR/r2rml/) and [RML](https://rml.io/specs/rml/) | The shape of a mapping: a logical source (here, a container), a subject map (an id template), and one map per predicate (a field). This spec's mapping reads as an RML mapping where it reads data. |
| [RFC 6570 URI Template](https://www.rfc-editor.org/rfc/rfc6570)            | Ids built from an item's parts, and read back into them ([Ids](mapping.md#ids)).                                                                                                                    |
| [RFC 6901 JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901)            | Its reference tokens, as the steps of a path into an item.                                                                                                                                          |
| [Operations: expressions](../operations/expressions.md)                    | Transforms of a value, read and written.                                                                                                                                                            |
| [Records](../records/README.md), [Query](../query/README.md)               | What a runner gives its engine.                                                                                                                                                                     |

**Restricts:** of R2RML and RML, no SQL views, no joins written in the mapping (a relation names the
items it reads instead), no logical sources other than a container.

**Adds:**

- **writing back**: a record write turned into the system's own write, derived from the same mapping
  (R2RML and RML read only);
- **changes**: what a driver says when the system's data changes, and the record changes a runner
  derives;
- **layouts**: a mapping for every record type at once, for a bridge that stores records for itself;
- **declared guarantees**: what the system enforces, how atomic its writes are, how concurrent writes
  merge, whose writes are heard and when ([Guarantees](contract.md#guarantees));
- **driver functions**: the system's own codecs, offered to a mapping's transforms.

## Contents

| File                    | What it specifies                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [This file](#levels)    | What a bridge is, levels, terms.                                                                                                      |
| [Mapping](mapping.md)   | The mapping document: record types from containers, ids, fields, authors, times, relations, order, transforms, layouts, writing back. |
| [Contract](contract.md) | The driver interface, items and their changes, guarantees, and what a runner does with them.                                          |
| [Examples](examples.md) | Informative: an ATProto bridge and a Holochain application (given), a SQL layout (chosen), and a graph store's layout.                |

## Levels

A bridge declares which levels it implements.

| Level            | What it holds                                                                                                                     | Requires |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **read**         | Items, and the records the mapping reads from them.                                                                               | —        |
| **changes**      | The driver hears its system's changes, and the runner derives record changes; what [live queries](../query/live.md) are built on. | read     |
| **write**        | Record writes turned into the system's writes.                                                                                    | read     |
| **native query** | The driver answers a query over items, so a runner can push a record query down to the system.                                    | read     |
| **proofs**       | Each item's native proof of who wrote it, and a way to check one.                                                                 | read     |

A bridge without native query is still queried: the runner (or its engine) answers queries over the
records it has read, keeping an index of them where it needs one.

## Terms

| Term          | Meaning                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **System**    | What a bridge connects: a database, a network, an application's store.                                                                           |
| **Item**      | One unit of the system's data, as the driver presents it: a container, a key, an author, times, and a body of JSON ([Items](contract.md#items)). |
| **Container** | Where an item lives in the system: a table, an ATProto collection, an entry type, a graph.                                                       |
| **Driver**    | The code that talks to the system and presents items.                                                                                            |
| **Mapping**   | The data that turns items into records and records into items.                                                                                   |
| **Runner**    | An engine's code that runs any bridge: reads its mapping, drives its driver.                                                                     |
| **Layout**    | A mapping rule that applies to every record type.                                                                                                |

## Open for the shared version

1. **How driver code is shared between engines.** A JavaScript module behind the driver interface
   (every engine in the family can load one today), or a WebAssembly component behind a WIT interface,
   portable to any host. The interface in [Contract](contract.md) is written so that either works.
2. **Writes the mapping cannot derive.** A system whose writes are not "put this item" (a call with
   side effects, a write needing a server's countersignature) needs its writes declared, as
   [operations](../operations/README.md) whose steps call the driver's actions. Not in this version.
3. **One bridge, several systems.** Whether a mapping may read records whose fields come from items
   in two systems (a profile from one network, its posts from another). Not in this version: a
   record comes from one bridge.

---

Implemented by: nothing yet. WE's backends are written directly against its backend contract
([`backendPorts.ts`](../../../packages/backend-system/shared/src/backendPorts.ts)), not as bridges.
Pinned by: nothing yet.
