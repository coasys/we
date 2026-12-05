# Records: conformance

This draft has no language-neutral vectors of its own yet. Its rules are pinned today by WE's backend
conformance suite, which runs the same TypeScript cases against every WE backend (the in-memory one and the production adapter), and by the operations and query vectors, which write and read records.

| Rule                                           | Pinned by                                                                                                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The clearing rule                              | the backend suite's empty-value cases ([`emptyValues.ts`](../../../packages/backend-system/conformance/src/emptyValues.ts)); `query.core.where-cleared-*`                         |
| `json` values                                  | [`jsonValues.ts`](../../../packages/backend-system/conformance/src/jsonValues.ts)                                                                                                 |
| Writes and their refusals                      | [`writes.ts`](../../../packages/backend-system/conformance/src/writes.ts); the operations vectors                                                                                 |
| To-one and to-many value shapes, ordered reads | `relations.to-one-*`, `relations.ordered-read` in [`conformance/src/index.ts`](../../../packages/backend-system/conformance/src/index.ts); the `relation-order` operations vector |
| Record type declarations                       | [`manifest.test.ts`](../../../packages/backend-system/shared/src/manifest.test.ts)                                                                                                |

> **Planned.** A `records.json` vector file, in the shape of the [query vectors](../query/conformance.md):
> record types, a dataset, and per case a write and either the records after it or the problems it is
> refused with. Cases for every row of [Validation](writes.md#validation), every type of
> [Values](README.md#values), defaults, inheritance, base types, reverse relations and interfaces. And
> an `rdf.json` family: a record or a record type, and the triples it denotes, as canonical N-Quads.
