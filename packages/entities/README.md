# @we/entities

WE's domain models — Space, the block models (TextBlock, ImageBlock,
CollectionBlock, …), Signal/SignalType, Template, Theme, AgentSettings —
declared as AD4M (SDNA/SHACL-typed) classes, plus the registry that resolves
a model name to a class at runtime.

Two entry points, one registry: the root exports entity stand-ins that _read_
the registry; `/classes` holds the AD4M implementations a backend adapter
_registers_. The registry hangs off `globalThis` so a bundler emitting the
two entries as separate chunks cannot split it (see `src/entityRegistry.ts`
and `tests/entityRegistry.test.ts` for the precedence rules).

`src/generated/coreManifest.ts` is the neutral model manifest generated from
these classes (`pnpm --filter @we/entities generate:manifest`) — what the
in-memory backend compiles into row-backed entities and the schema validator
reads. Regenerate it when a model changes; CI diffs it.

**Before adding or changing a model, read [`CONVENTIONS.md`](./CONVENTIONS.md)**
— entities vs blocks, predicate naming, the type statement, WeNode, and the
`Model.create()` pattern.

Tests: `pnpm --filter @we/entities test`.
