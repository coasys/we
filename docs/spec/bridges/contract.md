# Bridges: contract

What a **driver** offers its runner, and what a **runner** does with it. A driver is the only part of
a bridge that knows its system; it presents the system's data as items, and its writes, changes and
guarantees as data. It names no engine.

## Items

An **item** is one unit of the system's data:

| Member                   | Holds                                                                          |
| ------------------------ | ------------------------------------------------------------------------------ |
| `container`              | REQUIRED. Where the item lives: a table, a collection, an entry type, a graph. |
| `key`                    | REQUIRED. The item's key, unique in its container.                             |
| `author`                 | The account that wrote it, as the system names it, where the system says.      |
| `createdAt`, `updatedAt` | Its times, as RFC 3339 text, where the system says.                            |
| `body`                   | REQUIRED. Its content, as a JSON object.                                       |
| `proof`                  | Its native proof of authorship, at the [proofs level](#proofs).                |

A driver presents its system's data in the body as plainly as it can: a row as an object of column to
value; a document as itself; a graph node as an object of predicate to the values it holds. Two rules
hold for every driver:

- **Several values for one key** (a node with three links under one predicate, a repeated field) are a
  list, **oldest first** where the system knows the order. A key that can hold several values is a
  list even when it holds one (every predicate of a graph node is); a key that holds one value is
  that value.
- **References are text**: an id, a key or a URI, as the system writes it. The [mapping](mapping.md#relations)
  says which.

A driver never applies a record type to an item. Which items are records, and of what, is the
mapping's.

## The driver interface

| Member                                 | Level        | Does                                                                           |
| -------------------------------------- | ------------ | ------------------------------------------------------------------------------ |
| [`describe()`](#describe)              | read         | Says what the driver is, its levels, its guarantees and its function catalogs. |
| `get(container, key)`                  | read         | The item, or none.                                                             |
| `list(container, { after?, limit })`   | read         | A page of the container's items, with a cursor for the next.                   |
| [`changes(position?)`](#changes)       | changes      | Every change from a position onwards, then each new one as it happens.         |
| [`apply(batch, writer)`](#apply)       | write        | Applies item writes, atomically within the declared unit.                      |
| [`install(types)`](#install)           | write        | Makes the containers a layout needs for new record types.                      |
| [`query(container, q)`](#native-query) | native query | Answers a query over items, or refuses it.                                     |
| `verify(proof)`                        | proofs       | Checks an item's proof.                                                        |

The interface is written as data in and data out: each member takes and gives JSON values, so that a
driver can be a module in the engine's language or a component behind a language-neutral interface.

### Describe

`describe()` gives:

| Member       | Holds                                                                               |
| ------------ | ----------------------------------------------------------------------------------- |
| `driver`     | The driver's kind, as a mapping's `driver` names it, and its version.               |
| `levels`     | The [levels](README.md#levels) it implements.                                       |
| `containers` | The containers it holds, where it can list them.                                    |
| `functions`  | Its [driver function](mapping.md#driver-functions) catalogs, each with its version. |
| `guarantees` | What the system guarantees ([Guarantees](#guarantees)).                             |

### Changes

`changes(position?)` gives every change since `position` (from the start, without one), then each new
change as it happens, until the runner stops it. A change is one of:

- `{ "put": item }`: the item now holds this, created or changed;
- `{ "delete": { "container", "key" } }`: the item is gone;
- `{ "reset": true }`: the driver cannot say what changed, and the runner reads again from the start.

Each change carries a `position`, opaque text the driver accepts back to resume after that change.
Changes to one item come in the order they happened.

### Apply

`apply(batch, writer)` applies a list of item writes as the person `writer`:

- `{ "put": { "container", "key"?, "body" } }` creates an item, or replaces one; without a key, the
  driver chooses one and answers with it;
- `{ "patch": { "container", "key", "set"?: [[path, value], …], "unset"?: [path, …] } }` changes
  part of a body;
- `{ "delete": { "container", "key" } }`.

The batch takes effect whole or not at all, up to the declared [atomicity](#guarantees). A refused
batch answers with each refusal: the write's index, and `refusedBySystem` with the system's reason
(the item belongs to another author, the system's own validation failed, the writer may not write
there).

### Install

`install(types)`, for a driver with a layout, makes the containers the layout needs for each record
type given (a table, a join table, an entry type), and changes nothing that exists. Installing a type
that is already installed changes nothing.

### Native query

`query(container, q)` answers `q`, a query in the shape of the [query spec's core](../query/core.md)
whose field names are paths into the body, over the container's items. A driver refuses, with the
feature named, any part of `q` it cannot run natively; it never answers part of one.

### Proofs

At the proofs level, each item carries `proof`, the system's own evidence of who wrote it (a signed
commit, a source-chain action, a signed link), and `verify(proof)` checks it. A driver never re-signs
what its system has already proved. How proofs from different systems are compared is a provenance
concern beyond this spec.

## Guarantees

A runner plans against what the system guarantees, as the driver declares it; it never finds a
guarantee out by trying. `guarantees` holds:

| Member         | Says                                                                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ownership`    | Who may change or delete an item: `any` (anyone the system lets write), or `author` (only the account that wrote it).                                                                                                                                               |
| `enforcement`  | For each kind of write (`create`, `update`, `delete`) and for reads, where the system's rules are checked: `local` (the writer's own client), `reader` (each reader ignores what breaks them), `server` (an authority refuses it) or `peer` (validators refuse it). |
| `atomicity`    | The largest unit a batch commits in: `item`, `container`, `author` (all one author's writes), `dataset` or `system`.                                                                                                                                                |
| `sequencer`    | `true` where the system puts all writes in one order, so a first-to-claim or a uniqueness rule can hold.                                                                                                                                                            |
| `merge`        | How concurrent writes to one item resolve: `lww` (the last writer wins), `multi` (every value is kept, as a list), `crdt` (merged by type) or `item` (the whole item is replaced).                                                                                  |
| `liveness`     | Whose changes `changes()` gives promptly: `own`, `all`, or `synced` (all, once synced).                                                                                                                                                                             |
| `deletion`     | What a delete is: `removal` (gone for every reader), `request` (honoured by cooperating readers), or `redaction` (the content gone, the item's existence kept).                                                                                                     |
| `visibility`   | Who can read the system's items: `public`, `members` or `encrypted`.                                                                                                                                                                                                |
| `maxBodyBytes` | The largest body the system takes.                                                                                                                                                                                                                                  |

> **Why declared.** Each of these differed between systems that a bridge has been designed against:
> one refuses writes at a server, another leaves every reader to ignore invalid ones; one commits a
> whole database at once, another one author's writes. A runner that assumed one answer would promise
> its engine something the system does not do.

## What a runner does

A runner is an engine's code for running any bridge. Given a mapping and a driver:

1. **Checks** that the mapping is for this driver's kind, that every catalog it calls is one the
   driver offers, that every type it maps is one the engine knows or the mapping declares, and that
   every path and template is well formed. A mapping that fails is refused, whole.
2. **Reads** records by reading items and applying the mapping ([Mapping](mapping.md)), and
   **answers queries** by the [query spec](../query/README.md): it pushes a query down to the driver's
   native query where the mapping's paths allow it (no transform on a field the query names), and
   otherwise answers over the records it has read, keeping an index of them where it needs one.
   Which query levels the bridge then supports, and where each feature runs, is the runner's to
   declare to its engine.
3. **Follows changes**: each item change becomes the record changes it implies, including changes to
   relations held by other items, and [live queries](../query/live.md) follow from them. A runner
   follows only as promptly as `liveness` allows, and says so.
4. **Writes back** each record write as one batch ([Writing back](mapping.md#writing-back)),
   refusing beforehand any write the declared `ownership` or the mapping rules out.
5. **Never invents.** A field the system holds no valid value for is no value; a change the driver
   did not report did not happen; a write the system refused is refused.

---

Implemented by: nothing yet.
Pinned by: nothing yet.
