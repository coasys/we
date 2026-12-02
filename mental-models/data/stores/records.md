# Records

`RecordStore` creates one record of any entity, whatever the entity is, and arranges records on canvases. Its canvas undo is **history** (`@we/history`): a private stack of this agent's own inverse writes, applied as new forward writes.

**Why:** A form over an entity chosen at runtime has field names that no template knows, so `$localState` cannot hold its draft; the store can. Undo on shared, last-write-wins data cannot restore a snapshot, because that discards a peer's change made in between. So undo is "put that back", not "rewind time": it is one more write, on the same terms as every other write.

**Parent:** [Stores](README.md)

<details><summary>How it works</summary>

1. Templates read one `recordStore`. It composes six parts from `records/`: kinds, connections, canvas, tree, forms and drops.
2. `creatableEntities` lists what a person can create in this space, and changes with the shapes the space defines. `openRecordForm`, `setRecordField` and `saveRecord` drive one draft (`recordDraft`). `displays[type]` says which property is the title, the summary and the picture.
3. Canvas actions (`placeOnCanvas`, `dropOnCanvas`, `resizeOnCanvas`, `setCardStyle`, `removeFromCanvas`, …) invoke [declared operations](../entities/operations/README.md), for example `core.placeCard` and `core.composeCard`. The host draws each one before it lands.
4. Each arrangement write pushes a history entry: closures from the store (`undo`, `redo`) with a `scope` and a `label`. `@we/history` owns only the order, the scope and the stale rule.
5. `undoCanvas(canvas)` and `redoCanvas(canvas)` point the stack at the canvas (`scopeTo`). A change of scope clears both stacks. An undo of a move skips a card that a peer has moved since.
6. `canvasHistory` is `{ canUndo, canRedo, undoLabel, redoLabel }`. The stack holds at most 50 entries by default and is never written to the space.
7. `deleteRecords` runs `core.deleteRecords` once, after one host confirmation, and then clears the history. On AD4M a re-create gets a new id, so a delete cannot be undone.
8. `previewCardStyle` draws a style as a [prediction](../entities/operations/predictions.md) and writes nothing.

Defining a shape is `ShapeStore`'s work, not this store's ([Shapes](../spaces/shapes.md)). Posts are composed through the block composer ([Composer](../../modules/blocks/composer.md)).

</details>

<details><summary>Where in the code</summary>

- [packages/app-shell/src/shared/stores/RecordStore.ts](../../../packages/app-shell/src/shared/stores/RecordStore.ts): `createRecordStore`, the one surface over the parts.
- [packages/app-shell/src/shared/stores/records/](../../../packages/app-shell/src/shared/stores/records): the parts; `canvas.ts` holds `canvasHistory`, `undoCanvas`, `redoCanvas` and `deleteRecords`.
- [packages/history/src/index.ts](../../../packages/history/src/index.ts): `createHistory`, `History`, `HistoryEntry`, `HistoryState`, `EMPTY`.

</details>
