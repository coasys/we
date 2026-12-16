# Query: provenance

_Level: provenance._ Requires core.

Every record has an **author**: the person whose write created it ([Records: record
metadata](../records/README.md#record-metadata)). A condition on `author` is a condition like any
other: `{ "author": { "not": ["did:example:mallory"] } }` leaves out what one person wrote.

An author is named by the person's identifier (a DID, where the data layer has them), never by a key
or device that signed for them: a condition on a person matches what they wrote from every device
they use.

## Who wrote a value

A record's fields can be written by people other than its author. A condition on who wrote the value
a field holds now is written inside that field's condition:

| Condition                                      | Matches when                                                    |
| ---------------------------------------------- | --------------------------------------------------------------- |
| `{ "author": a }` at the top of a where-object | the record's author matches `a`.                                |
| `{ "f": { "eq": v, "author": a } }`            | `f` holds `v`, and the person who wrote that value matches `a`. |
| `{ "f": { "author": a } }`                     | `f` has a value, written by a person matching `a`.              |

`a` is a person's identifier, a list of them, `{ "not": … }` of either, or `{ "contains": t }`. The
`eq` operator inside a field condition is the same as a bare scalar, and exists so a value and its
author can be stated together.

A top-level `author` condition does not reach into `AND`, `OR` or `NOT`: each holds its own.

A backend claiming provenance MUST run a record's author. It MAY refuse a condition on who wrote a
value, and then MUST refuse a query that uses one.

> **Planned.** A condition on whether a record's or a value's signature has been verified, and on
> writes made by an agent acting for a person (an AI agent or a bot), as distinct from the person.

---

Implemented by: [`whereMatch.ts`](../../../packages/query/src/whereMatch.ts) (a record's `author`).
Pinned by: `query.provenance.*`.
