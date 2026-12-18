# @we/block-shared

The block system's contract package: block content types, the registry, and
the serialization pipeline between a composition and the stored block models.

## What belongs here

- `content.ts` / `marks.ts` — the content model: `ContentBlock`, standoff
  marks, and the Portable Text projection both sides speak.
- `links.ts` / `markdown.ts` — what is drawn from text its writer left unmarked:
  bare URLs as links, and a typed line as the blocks its markdown makes.
- `modes.ts` — who owns a collection's children (`document`, `feed`,
  `collaborative`), and so how they may be written.
- `types.ts` — the composer/renderer prop contracts.
- `registry.ts` — node-type → { model class, display/input component }
  registrations; framework packages add their components via
  `updateBlockRegistration`.
- `serialization.ts` — the persistence pipeline: `planPost` / `writePost`
  (a new post, through the `core.createPost` operation),
  `reconcileBlocks` (id-claiming, duplicate detection, orphan deletion —
  tested in `tests/serialization.test.ts`), `loadBlocks`, `deleteBlocks`,
  `resolveExpressionAddresses`, and the text-content extraction that feeds
  the search index.
- `composerSave.ts` — a composer's save, through the operations the host lends it.
- `kernels/` — pure functions pinned by test vectors, so another implementation
  can match them: `planPostEdit` (what an edit changes) and `flattenBlocks`.
- `core-blocks.ts` — the built-in block registrations.

## What does not

- Anything framework-shaped — editor schemas, Solid components, plugins
  live in `../frameworks/solid` (`@we/block-solid`).
- Anything backend-shaped beyond the opaque dataset handle (`BlockDataset`) the
  serialization functions take as a parameter.

Tests: `pnpm --filter @we/block-shared test`.
