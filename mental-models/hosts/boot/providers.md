# Providers

`PlatformProvider` is the outermost component of a session. [`BaseBoot`](before-session.md) renders it once a connection is chosen. It takes the seed, the platform adapter and the backend connector, registers what the seed names, and gives the platform and the connector to every component below it. `App` then mounts `BootController`, which composes the stores once with `composeStores` and gives them to the components below it.

**Why:** `PlatformProvider` reads its three props once (`untrack`). A target cannot change them after the first render, so every store reads one platform and one connector for the life of the page. `composeStores` is framework-neutral, so a host on another framework calls the same composition and writes its own binding over the result (`BootController.tsx`).

**Parent:** [Boot](README.md)

<details><summary>How it works</summary>

1. `PlatformProvider` calls `initializeIntegrations(platform, seed, …)`, in this order: `installConsoleTrace`, `provideSeed`, `registerCoreSlots`, `validateSeedForLauncher`, the seed's boot screen (`seed.host.ui.bootScreen` replaces the `core:bootScreen` slot), the [embedded apps](../platform/embedded-apps.md), then `activateSeedModules`. It lends the module stores Solid's reactivity port and the [first screen](first-screen.md).
2. It registers the module components (`registerModuleComponents`) and gives `platform.saveFile` to `provideFileSaver`.
3. It provides `PlatformContext` and `BackendContext`. `usePlatform()` and `useBackend()` read them.
4. `App` renders `ErrorBoundary` (fallback `AppFailure`) > `BootController` > `TemplateProvider`, `LiveViewHost`, `ToastContainer`.
5. `BootController` calls `composeStores` with `solidReactivity`, the platform, the connector, the credential, the first screen and the app's host state. It starts the [app bridge](../platform/embedded-apps.md), then provides the stores in `StoreRegistryContext` and wraps the children in `EditorHostAdapter`.
6. A component reads a store with `useStore('sessionStore')`. The store order and the composition: [Stores](../../data/stores/README.md).

</details>

<details><summary>Where in the code</summary>

- [providers/PlatformProvider.tsx](../../../packages/app-shell/src/frameworks/solid/providers/PlatformProvider.tsx): `PlatformProvider`, `usePlatform`, `useBackend`.
- [shared/initializeIntegrations.ts](../../../packages/app-shell/src/shared/initializeIntegrations.ts): `initializeIntegrations`.
- [shared/registries/slotRegistry.ts](../../../packages/app-shell/src/shared/registries/slotRegistry.ts): `registerCoreSlots` (`core:bootScreen`, `core:consentPrompt` and the other host slots).
- [providers/BootController.tsx](../../../packages/app-shell/src/frameworks/solid/providers/BootController.tsx): `BootController`; [shared/composeStores.ts](../../../packages/app-shell/src/shared/composeStores.ts): `composeStores`, `StoreCompositionDeps`.
- [stores/useStore.ts](../../../packages/app-shell/src/frameworks/solid/stores/useStore.ts): `useStore`, `StoreRegistryContext`; [stores/hostState.ts](../../../packages/app-shell/src/frameworks/solid/stores/hostState.ts): the app's host state.
- [App.tsx](../../../packages/app-shell/src/frameworks/solid/App.tsx): `App`; [components/AppFailure.tsx](../../../packages/app-shell/src/frameworks/solid/components/AppFailure.tsx): `AppFailure`.
- The module registry and seed activation: [Modules](../../modules/README.md).

</details>
