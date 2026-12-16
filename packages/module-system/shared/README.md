# @we/module-shared

The feature-module contract, and the package a module author installs.

```ts
import { defineModule, type ModuleHost, type ModuleStoreDeps } from '@we/module-shared';

export const bookmarksModule = defineModule({
  manifest: { id: 'bookmarks', name: 'Bookmarks', icon: 'bookmark' },
  contributes: {
    entities: { manifest: BOOKMARKS_MANIFEST },
    parts: { toggleButton },
    panels: [{ name: 'main', title: 'Bookmarks', icon: 'bookmark', node: panel, bid: { edge: 'right', size: 'md' } }],
  },
});

export const createModule = (_host: ModuleHost) => bookmarksModule;
```

## What belongs here

**Anything about declaring, gating or mounting a module.**

- `module.ts` — `ModuleDefinition` (`manifest`, `contributes`, `createStore`), `PanelContribution`,
  `SlotContribution`, `ModuleSetting`, `ModuleStoreDeps`, `checkModuleCompatibility`,
  `moduleCapabilities`.
- `kernels.ts` — the host capabilities a store asks for by name. The guide
  [lists them](../../../docs/guides/writing-a-module.md#kernels--what-a-store-may-reach).
- `interpretation.ts` — the interpretation kernel's interface.
- `store.ts` — `markState` / `markAction` (handed to a store as `deps.state` / `deps.action`),
  `storeSurface`: how a store says which members are public.
- `lint.ts` — `lintModule`: the pure half of the registry's judgement, for a test.

It also re-exports the module-facing slice of `@we/backend-shared` (`EphemeralPort`, `Peer`,
`Activity`, `planEphemeral`, …) so a module declares **one** dependency rather than three. That is a
deliberate subset, not a passthrough.

## What doesn't

**Anything a single module needs but the others don't.** That belongs in the module. **Anything
that runs.** The registry and the kernels' implementations are the host's (`@we/app-shell`).

## Predicates — mint under your own subtree

A module that owns entities writes them under **`we://module/<your-id>/<property>`** — minted for
you from a declared manifest, whatever the property is called. **Sharing a core word is explicit**: a
`predicates` entry such as `{ 'Bookmark.title': 'we://title' }`, beside the manifest. Of that map
`lintModule` (and so the registry) refuses another module's subtree and unknown schemes. It does not
check that a flat `we://<word>` exists, so copy one from the core entities and never invent one.

## Dependency shape

Depends on both sibling contracts on purpose — slots and parts are `SchemaNode`s so chrome stays
inspectable and themeable, and the kernels hand over ports. The edge is one-way: neither of them
depends on this package.
