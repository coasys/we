# @we/entities

WE's own entities (Space, the blocks such as TextBlock and CollectionBlock, Signal, Template, Theme,
AgentSettings and the rest), declared as plain data that no backend owns, plus the registry that
resolves an entity's name to a backend's implementation at runtime.

Two entry points:

- **`@we/entities/manifest`** is the declaration: `CORE_MANIFEST`, authored one module per entity in
  `src/manifest/`. A backend reads it to make its implementations. The in-memory backend compiles it
  when it starts; `@we/backend-ad4m` generates classes from it.
- **`@we/entities`** is what the rest of WE imports: a typed stand-in for each entity, which looks up
  whatever the connected backend registered. The registry hangs off `globalThis`, so a bundler that
  emits this package twice cannot split it (`src/entityRegistry.ts`).

**Before adding or changing an entity, read [`CONVENTIONS.md`](./CONVENTIONS.md)**: what makes one
blockable, how predicates are named, what `WeNode` gives, and
[every step of adding one](./CONVENTIONS.md#adding-a-new-entity).

`src/manifest/types.ts` is generated (`pnpm --filter @we/entities generate:types`). A build does not
regenerate it, so run the generators yourself after a change; the tests in `@we/backend-ad4m` fail when
the manifest and the generated classes disagree.

Tests: `pnpm --filter @we/entities test`.
