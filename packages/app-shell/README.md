# @we/app-shell

The application shell every WE host runs: stores, registries, layouts and the
boot sequence. The apps (`@we/app-web`,
`@we/app-electron`, `@we/app-tauri`, `@we/app-preview`) are thin hosts over this package — each
supplies a `PlatformAdapter` (where am I running) and a `BackendConnector`
(how do I reach the data layer) and mounts the shell.

## The two ports a host supplies

**`PlatformAdapter`** ([`src/shared/platform/types.ts`](./src/shared/platform/types.ts)): what the host
machine can do. It extends `PlatformPort` (storage, the address, timers, the window) with the platform's
name, where an embedded app is loaded from, and what only some hosts have: local accounts, control of the
executor, saving a file, and choosing a screen to share. A host leaves out what it cannot do.

Desktop hosts build theirs with `createDesktopPlatform(options)` from
`@we/app-shell/shared`, supplying only the transport (Electron's IPC bridge or
Tauri's command surface).

**`BackendConnector`** (`src/shared/backend/types.ts`) — the backend's entire
connection choreography:

```typescript
interface BackendConnector {
  initialize(ctx: BackendPortsContext): Promise<BackendInitResult>;
}
// BackendInitResult: { client, ports: BackendPorts, connection?, host?, account?, disconnect? }
```

Desktop hosts use `createLocalAd4mConnector(getConnection)` from
`@we/backend-ad4m`; the web host connects through @coasys/connect, or signs in to a host by its
address. The `ports`
bundle is the backend contract declared in `@we/backend-shared` — the shell
never imports `@coasys/*` itself.

## Stores

`src/shared/stores/` — one store per concern, each a `createXStore(deps)` factory
written against the reactivity port (`@we/reactivity`), so none of them imports
Solid. [`src/shared/composeStores.ts`](./src/shared/composeStores.ts) composes them once, passing each the
port and the stores it reads as arguments, and `providers/BootController.tsx` calls it. The order there is
the dependency graph: a store may read the stores built before it.

The larger stores are split by job and composed back into one store each, for example
`SpaceStore.ts` from the parts in `stores/space/`. [CONVENTIONS.md](./CONVENTIONS.md#stores) lists the
part folders and says how to write one. A template
still reads one namespace per store.

Components reach them through one typed hook, `useStore('spaceStore')`, keyed by
the same names templates use (`StoreRegistry`, `shared/stores/storeRegistry.ts`).
`src/frameworks/solid/stores/` is only Solid's binding: that hook, Solid's live
template document, and the app's host state made over Solid's port.

The store surface a schema can reach through expressions and `$invoke` is documented in
the generated [stores reference](./src/shared/stores/AGENTS.md) and kept honest by
`@we/ai-context`'s extractor. The names to know: `sessionStore` (boot, agent
identity — `sessionStore.me`), `datasetStore` (datasets,
`currentDataset`, `rootDataset`), `spaceStore` (spaces, members, modules,
posts), `templateStore` / `themeStore` (what renders and how it looks),
`editorStore` (what a template reaches of the editing session, which is `@we/editor`'s), `presenceStore`, `runtimeStore`
(backend administration), `accountStore` (local accounts on desktop).

## Directory map

```
src/
  frameworks/solid/     The Solid app: App.tsx, stores/, providers/, layouts/,
                        components/ (incl. GraphHost), registries/ (the Solid
                        components a schema may name), services/, dsInterop.ts
  shared/               Framework-neutral: platform/ (adapter types + desktop
                        factory), backend/ (connector types), stores/ and
                        composeStores.ts, registries/ (template, theme, module,
                        view, dock), schemas/ (the shell's test harness),
                        integration loading
  types/                Seed & app config types (types/seed.ts is the seed
                        file's source of truth)
```

## Exports

| Entry                  | What it is                                             |
| ---------------------- | ------------------------------------------------------ |
| `@we/app-shell/solid`  | The Solid app entry — what a host mounts               |
| `@we/app-shell/shared` | Platform/backend contracts, desktop factory, utilities |

Importing the Solid entry pulls in the design system (tokens, themes,
primitives, components, widgets) and the token CSS + hosted webfonts.

Both entries are source, and the package builds no copy of them. The Solid
entry reaches the shared code through the `@shared` alias, so an app that
imports `@we/app-shell/shared` must get the same files: a built copy beside
them would be a second instance of every module that holds state, such as the
seed registry, and the copy app code reads would never be seeded. The package's
build only generates the registries.

## Used by

`apps/we-web` (`@we/app-web`), `apps/we-electron` (`@we/app-electron`),
`apps/we-tauri` (`@we/app-tauri`), `apps/we-preview` (`@we/app-preview`). Embedding hosted apps is documented in
`docs/guides/embedding-external-apps.md`.

## Working here

- Conventions: see `CONVENTIONS.md` in this package.
- Tests: `pnpm --filter @we/app-shell test` — the boot suite runs against
  `@we/backend-inmemory`'s ports, no executor needed.
- Schema validation: `pnpm --filter @we/schema-shared validate` covers the
  built-in templates (`packages/templates/`), the modules' schemas and the bundles.
