# Persistence

Persistence writes a composition as records and reads it back. `writePost` saves a new composition through the declared operation `core.createPost`, the composer saves an edit through `core.updatePost`, `reconcileBlocks` applies a whole document to a stored one, and `loadBlocks` rebuilds a composition from its records. A collection's `mode` (`document`, `feed` or `collaborative`) controls which of these may write to it.

**Why:** An edit computes its removals against the keys that the author loaded (`document.base`), so a block that another agent added in the meantime is kept. `reconcileBlocks` refuses a `feed` collection, because in a container that many agents write to, a removal pass would delete every message that the editor's document does not name (`reconcileBlocks` comment).

**Parent:** [Blocks](README.md)

<details><summary>How it works</summary>

**Modes** (`CollectionMode`):

| Mode            | Who writes                                                               | Write path                                                |
| --------------- | ------------------------------------------------------------------------ | --------------------------------------------------------- |
| `document`      | One agent authors one artifact: a post, a reply, a message.              | `writePost`, then `core.updatePost`.                      |
| `feed`          | Many agents append: a channel, a board, a call record. No `editorState`. | Append: one record for each new child.                    |
| `collaborative` | Many agents edit one artifact in one live session.                       | A save writes the merged session document to the records. |

`isReconcilable` is an allow-list: `document`, `collaborative`, and an absent mode. `kind` is a free label with no registry.

**Save** (`writePost(dataset, document, { invoker, kind, mode, fields, container, respondsTo, generatedBy })`):

1. `planPost` uploads file assets first, so the records and the blob agree about each asset.
2. `flattenBlocks` lists the blocks in document order, each with its key and the key of its collection. `postBlockId` derives each block's id from the invocation id and the key, and the block's `_key` gets that id.
3. `planPost` computes the root's fields: the Portable Text blob (`editorState`), the `textContent` search text, `kind` and `mode`. It lists the mentions, and for a reply it reads the thread subject (`threadSubject`).
4. `writePost` runs `core.createPost` with these args, as the invoker. The operation writes the root and every block in one transaction. If it fails, nothing of the post is stored.

`mode` defaults to `document` when a `kind` is given. An operation that writes a post as one of its steps calls `planPost` alone, with `within`, so that the planned ids match.

`flattenBlocks` is a kernel: data in, data out, with recorded vectors (`vectors/flattenBlocks.json`), so another host plans the same ids.

**Edit** (`preparePostEdit`, which calculates the arguments of `core.updatePost` with the kernel `planPostEdit`; `reconcileBlocks` has the same rules for a direct write): updates the blocks whose `_key` is still there, creates the others, and removes only what was in `base` and is now absent.

**Load:** `decodeEditorState(blob)` reads the blob. `loadBlocks(dataset, rootId)` rebuilds the composition from `children` when the root has no blob (for example a call record) or when the blob is behind the records.

Other functions: `createBlock` (one block as its own record, with an optional `anchor`), `deleteBlocks`, `copyableContent` (content to copy into another space), `extractTextContent`, `extractMentions`. The fields that go into the search text are listed for each block type in `TEXT_FIELDS_BY_TYPE`.

</details>

<details><summary>Where in the code</summary>

- [packages/block-system/shared/src/serialization.ts](../../../packages/block-system/shared/src/serialization.ts): `planPost`, `writePost`, `WritePostOptions`, `preparePostEdit`, `reconcileBlocks`, `loadBlocks`, `childrenToBlocks`, `copyableContent`.
- [packages/block-system/shared/src/kernels/flattenBlocks.ts](../../../packages/block-system/shared/src/kernels/flattenBlocks.ts): `flattenBlocks`, with its vectors.
- [packages/entities/src/manifest/operations/content.ts](../../../packages/entities/src/manifest/operations/content.ts): the `createPost` operation. The format: [docs/spec/operations/](../../../docs/spec/operations/README.md).
- [packages/block-system/shared/src/modes.ts](../../../packages/block-system/shared/src/modes.ts): `CollectionMode`, `isCollectionMode`, `isReconcilable`.
- [packages/block-system/shared/src/utils.ts](../../../packages/block-system/shared/src/utils.ts): `decodeEditorState`.
- [packages/block-system/shared/src/content.ts](../../../packages/block-system/shared/src/content.ts): `ContentDocument`, `toPortableText`.

</details>
