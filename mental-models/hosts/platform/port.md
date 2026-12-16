# Platform port

The **platform port** (`PlatformPort`) is what a store reaches of the place it runs: storage, the address and history, the window's size, media queries and input events, timers and clocks, animation frames, an image codec and the drawn document. `PlatformAdapter` extends it, so the stores take the target's platform adapter as `platform`. A target that renders into a web page spreads `createBrowserPlatform()` into its adapter.

**Why:** A store reads `platform.storage` and never `localStorage`, so the same store runs in a browser, in a test with no DOM, or on a host that draws nothing (`port.ts`). Every member is one that a store under `shared/stores/` uses. Timers and clocks (`timers`, `now`, `elapsed`) are on the port too, so a test or a host decides when time passes.

**Parent:** [Platform](README.md)

<details><summary>How it works</summary>

| Implementation          | Where                                     | What it does                                                                                    |
| ----------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `createBrowserPlatform` | web, Electron, Tauri and preview adapters | answers each member from the window's globals; a refused storage falls back to a map            |
| `createTestPlatform`    | the store tests                           | storage in maps, an address and history in memory, events and frames that a test sends and runs |

1. `composeStores` passes the platform adapter to each store that touches the environment. A store types it as the `Pick<PlatformPort, …>` that it uses.
2. `PlatformDocument` writes on the document's root (custom properties, attributes, a theme, style sheets), measures, reveals and posts to frames. Where nothing is drawn, a lookup answers null.
3. `pnpm check:neutral-stores` refuses a Solid import anywhere under `shared/`, and a browser global under `shared/stores/` and `shared/kernels/`.

</details>

<details><summary>Where in the code</summary>

- [shared/platform/port.ts](../../../packages/app-shell/src/shared/platform/port.ts): `PlatformPort`, `PlatformStorage`, `PlatformAddress`, `PlatformDocument`, `PlatformEvents`, `PlatformTimers`.
- [shared/platform/browser.ts](../../../packages/app-shell/src/shared/platform/browser.ts): `createBrowserPlatform`; [shared/platform/testPlatform.ts](../../../packages/app-shell/src/shared/platform/testPlatform.ts): `createTestPlatform`, `TestPlatform`.
- [scripts/check-neutral-stores.mjs](../../../scripts/check-neutral-stores.mjs): the check.
- The stores that read it: [Stores](../../data/stores/README.md). Depth: [package-conventions.md](../../../docs/architecture/package-conventions.md).

</details>
