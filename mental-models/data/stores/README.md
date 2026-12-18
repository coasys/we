# Stores

A **store** is a framework-neutral factory in `@we/app-shell` (`create<X>Store(deps)`) that holds reactive state and actions for one area: the session, the datasets, the records, the spaces, and so on. It runs on the reactivity port. Stores read the data through the backend ports, and templates read the stores. Two framework-neutral packages hold state rules that several stores share: `@we/history` and `@we/clock`.

**Why:** A template is data, so it cannot hold a connection or call a port. The stores are the one place where backend state becomes reactive values and named actions. `composeStores` builds them once, in dependency order, because each store reads the stores built before it: session, then dataset, then profile is the dependency spine. A store does not depend on a UI framework, so every host and every test composes the same graph.

**Parent:** [Data](../README.md)

## Parts

- [Session store](session.md): `SessionStore`, the connection to the backend and the port bundle.
- [Datasets](datasets.md): `DatasetStore`, the dataset list, the current dataset and the system datasets.
- [Records](records.md): `RecordStore`, what a space can create and how canvases are arranged, and undo through `@we/history`.
- [Clocks](clocks.md): `@we/clock` and `ClockStore`, a shared moment and its playback.

<details><summary>How it works</summary>

1. `composeStores(deps)` builds the stores in this order: Route → Clock → Shell → Layout → Chat → Account → Session → Runtime → ModelAdmin → Identity → Device → Dataset → History → Shape → Record → Profile → Template → Theme → Editor → App → Space → Policy → Assistant → Presence → Interpretation → Workflow → Bundle. It returns the `StoreRegistry`.
2. A store that needs one built after it gets it later through a method, for example `layoutStore.provideTemplateSaver`. `wireHost` makes all these hand-overs, and registers the write check.
3. `composeStores` also makes the composition's [operations](../entities/operations/runner.md) (`createOperations`) and binds its predictions.
4. `BootController` calls `composeStores`. A Solid component reaches a store with `useStore('spaceStore')`.
5. A large store, for example `SpaceStore`, `RecordStore` or `PolicyStore`, is composed of parts, one factory per job.

Other stores that touch data, each in one line:

| Store                 | What it holds                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `ProfileStore`        | the profile cache, and the write path for the agent's own profile; profiles are published to each agent's public dataset |
| `ShapeStore`          | the shapes a space carries, and their editing surfaces ([Shapes](../spaces/shapes.md))                                   |
| `SpaceStore`          | spaces and members ([Spaces](../spaces/README.md))                                                                       |
| `PolicyStore`         | a space's roles and rules, and the write check ([Policy](../spaces/policy.md))                                           |
| `HistoryStore`        | undo by key for templates ([Records](records.md))                                                                        |
| `AssistantStore`      | the app's assistant and its conversations ([In-app AI](../../hosts/ai/in-app.md))                                        |
| `PresenceStore`       | presence for the space on screen and for any space with a live call ([Ephemeral and presence](../backend/ephemeral.md))  |
| `InterpretationStore` | what extraction does in this space ([Interpretation](../../modules/bundled/transcription/interpretation.md))             |
| `WorkflowStore`       | the space's workflows ([Workflows](../backend/workflows.md))                                                             |

How a template reaches the data: `TemplateProvider` calls `backendPorts().dataBindings({...})` with the current dataset handle, the entity entries, the profiles and the ephemeral port ([Data source](../backend/data-source.md)). Which store members a template may name is decided in `templateSurface.ts` ([Template tiers](../../interface/templates/tiers.md)).

</details>

<details><summary>Where in the code</summary>

- [packages/app-shell/src/shared/stores/](../../../packages/app-shell/src/shared/stores): every store; the parts of a store are in a folder with its name, for example `space/` and `records/`.
- [packages/app-shell/src/shared/composeStores.ts](../../../packages/app-shell/src/shared/composeStores.ts): `composeStores`, the order, and `startBoot`; [wireHost.ts](../../../packages/app-shell/src/shared/wireHost.ts): `wireHost`.
- [packages/app-shell/src/shared/stores/storeRegistry.ts](../../../packages/app-shell/src/shared/stores/storeRegistry.ts): `StoreRegistry`.
- [packages/app-shell/src/frameworks/solid/stores/useStore.ts](../../../packages/app-shell/src/frameworks/solid/stores/useStore.ts): `useStore`, the Solid binding.
- [packages/app-shell/src/frameworks/solid/providers/TemplateProvider.tsx](../../../packages/app-shell/src/frameworks/solid/providers/TemplateProvider.tsx): the `dataBindings` call.
- [packages/app-shell/CONVENTIONS.md](../../../packages/app-shell/CONVENTIONS.md): the rules for a store.
- [docs/architecture/performance.md](../../../docs/architecture/performance.md): render cost, including the cost of one store change across many bound nodes.

</details>
