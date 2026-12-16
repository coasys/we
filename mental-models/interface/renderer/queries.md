# Template queries

A **template query** is a `$query` token: a backend-neutral question for records of an `entity`, with `where`, `order`, `limit`, `offset`, `include`, `select`, `scope`, `subscribe`, `dataset` and `when`. The renderer turns it into a live subscription. A query can be a prop value, the `items` of `$each` or `$single`, or an entry of `$queries` on a node.

**Why:** A backend pays for each live question separately, so the backend's **live pool** keeps one subscription per distinct question, however many nodes and stores ask it. The pool keys a question by the entity names, the dataset and the question as JSON, not by the object that asks (`livePool.ts`). `$queries` hoists a query to a node, so one answer serves the whole subtree as `local.<name>`.

**Parent:** [Renderer](README.md)

<details><summary>How it works</summary>

1. `resolveQueryProp` reads the token into a descriptor. `createQuerySignal` runs it inside an effect.
2. The effect reads `$getEntity` and `$currentDataset` (or the store path in `dataset`) from the template bag. Until they exist, the result is empty. When they arrive, the effect runs again.
3. Expressions inside the question (`where`, `limit`, `scope.anchorId`, a computed `entity`) resolve inside the effect, so a change to one of them asks again. While `when` is falsy, the query is not asked.
4. The pool returns the shared subscription. A subscription that nobody holds stays open for the pool's `releaseGraceMs` (1500 ms on AD4M, 0 in memory), so a question asked again soon reuses it.
5. Rows reconcile by `id` into a Solid store, so a changed row updates in place.
6. Each `$queries` entry gives `local.<name>` and `local.<name>Loaded`. `Loaded` is false until the first result or error. `local.<name>Status` says if the answer is loading, ready, stale or in error. A query can read the result of another query on the same node, in any order. Fields from `$queries` are read-only.

An `entity` list asks the same question of each entity and gives one list, with each row tagged by `__subjectClass`. What the backend does with the question: [Queries](../../data/backend/queries.md).

</details>

<details><summary>Where in the code</summary>

- [SchemaRenderer.tsx](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx): `createQuerySignal`, the `$queries` block.
- [livePool.ts](../../../packages/backend-system/shared/src/livePool.ts): `createLivePool`, one pool for each backend; [livePoolBinding.ts](../../../packages/entities/src/livePoolBinding.ts): `bindLivePool`.
- [readStatus.ts](../../../packages/schema-system/shared/src/contracts/readStatus.ts): `ReadStatus`.
- [propResolvers/query.ts](../../../packages/schema-system/shared/src/propResolvers/query.ts): `resolveQueryProp`.
- [types.ts](../../../packages/schema-system/shared/src/types.ts): `QueryToken`, `QueryStateField`.
- [docs/spec/template/query.md](../../../docs/spec/template/query.md): the `$query` token in full.

</details>
