# Records

`RecordStore` says what a person can create in a space and how each kind of record is shown, and it arranges records on canvases. Undo is **history** (`@we/history`): a private stack of this agent's own inverse writes, applied as new forward writes.

**Why:** Which entities a space holds is known only at runtime, so a template reads the catalog from the store and does not name each entity. Undo on shared, last-write-wins data cannot restore a snapshot, because that discards a peer's change made in between. So undo is "put that back", not "rewind time": it is one more write, on the same terms as every other write.

**Parent:** [Stores](README.md)

<details><summary>How it works</summary>

1. Templates read one `recordStore`. It composes five parts from `records/`: kinds (with the catalog), connections, canvas, tree and drops.
2. `creatable` lists what a person can create in this space, and changes with the shapes the space defines. `displays[type]` says which property is the title, the summary and the picture.
3. A record form is computed, not stored: `recordForm` gives the rows of a form over any entity, and `recordFormArgs` turns its values into the arguments of a write.
4. Canvas actions (`dropOnCanvas`, `anchorOnCanvas`, `rerouteOnCanvas`, `retargetOnCanvas`, …) and `arrangeOnTree` invoke [declared operations](../entities/operations/README.md), for example `core.placeCard`. The host draws each one before it lands.
5. A template asks for undo when it invokes an operation with `{ history: key }`. `HistoryStore` then keeps the inverse of that run under the key. `undo(key)` and `redo(key)` replay it, all or nothing, through the same operations.
6. A key belongs to one dataset and one template, so a template reaches only its own stacks. A run that deleted something it cannot put back clears its key. Signing out clears every key.
7. When the latest act no longer applies as a whole, for example because a peer moved one of its cards, the store drops it and says so. It undoes nothing older on that press.
8. `RecordStore` keeps one more stack, for drops on a tree: `canvasHistory`, `undoCanvas(canvas)` and `redoCanvas(canvas)`. A change of canvas clears it (`scopeTo`), and so does `core.deleteRecords`.

`@we/history` owns only the order, the scope and the stale rule. No stack is written to the space. Defining a shape is `ShapeStore`'s work, not this store's ([Shapes](../spaces/shapes.md)). Posts are composed through the block composer ([Composer](../../modules/blocks/composer.md)).

</details>

<details><summary>Where in the code</summary>

- [packages/app-shell/src/shared/stores/RecordStore.ts](../../../packages/app-shell/src/shared/stores/RecordStore.ts): `createRecordStore`, the one surface over the parts in [records/](../../../packages/app-shell/src/shared/stores/records).
- [packages/app-shell/src/shared/stores/HistoryStore.ts](../../../packages/app-shell/src/shared/stores/HistoryStore.ts): `HistoryStore`, `createHistoryStore`.
- [packages/app-shell/src/shared/kernels/recordForm.ts](../../../packages/app-shell/src/shared/kernels/recordForm.ts): `recordForm`, `recordFormArgs`, `creationPath`.
- [packages/history/src/index.ts](../../../packages/history/src/index.ts): `createHistory`, `createHistories`, `History`, `HistoryEntry`, `HistoryState`.

</details>
