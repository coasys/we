# Reactivity port

The **reactivity port** (`ReactivityPort` in `@we/reactivity`) is the set of reactive primitives that framework-neutral code receives: `signal`, `memo`, `effect`, `untrack`, `batch`, `root` and `onCleanup`. The prop resolvers, the host stores and the module stores take it, and a host supplies one implementation. The Solid host supplies `solidReactivity` from `@we/reactivity-solid`.

**Why:** Code written against the port imports no framework, so a host on another framework can run the same stores and the same prop resolvers. The port promises three timing guarantees and nothing else: an effect runs after the update that woke it, `batch` defers effects to its end, and a memo read is always current. A second implementation for tests breaks every other assumption on purpose, so a store that depends on Solid's timing fails its tests. The tag that tells a renderer which values are reactive is `markReactive` in `@we/expressions`, beside the evaluator that reads it, and not part of the port.

**Parent:** [Renderer](README.md)

<details><summary>How it works</summary>

1. `composeStores` receives the port in its `deps.reactivity` and passes it to each host store ([Stores](../../data/stores/README.md)).
2. A module store gets `signal` and the other primitives from the same port in `ModuleStoreDeps` ([Module contract](../../modules/contract/README.md)).
3. `resolveProp` takes `ReactivityPort['memo']`. The Solid renderer passes `solidReactivity.memo`. Without a `memo`, `resolveProp` uses `noMemo`, which evaluates once.
4. A setter takes a value and never an updater, so a function written to a signal stays a value.
5. `root` returns its disposer. `onCleanup` adds teardown to the running effect or memo, else to the root.

`createTestReactivity` in `@we/reactivity/testing` runs each effect at once outside a batch, runs woken effects in a seeded random order (`WE_REACTIVITY_SEED`), and wakes readers on an equal write. `describeReactivityGuarantees` is the test suite that each implementation passes. `pnpm check:neutral-stores` refuses a Solid import under `packages/app-shell/src/shared/` and in a package that declares itself neutral.

</details>

<details><summary>Where in the code</summary>

- [packages/reactivity-system/shared/](../../../packages/reactivity-system/shared): `@we/reactivity`; see its [README.md](../../../packages/reactivity-system/shared/README.md). [src/index.ts](../../../packages/reactivity-system/shared/src/index.ts): `ReactivityPort`, `Accessor`, `Setter`.
- [src/testing/](../../../packages/reactivity-system/shared/src/testing): `createTestReactivity`, `describeReactivityGuarantees`, `reportTestReactivitySeed`.
- [packages/reactivity-system/frameworks/solid/src/index.ts](../../../packages/reactivity-system/frameworks/solid/src/index.ts): `solidReactivity`.
- [propResolvers/types.ts](../../../packages/schema-system/shared/src/propResolvers/types.ts): `noMemo`.
- [composeStores.ts](../../../packages/app-shell/src/shared/composeStores.ts): `composeStores`, which hands the port to the host stores.
- [scripts/check-neutral-stores.mjs](../../../scripts/check-neutral-stores.mjs): the check for framework-neutral code.

</details>
