# Runner

`runOperation` runs one declared operation over the record contract, inside one transaction, as one invoker. The host reaches it through `invoke` from `createOperations`, which also draws the operation before it lands and queues it where it says.

**Why:** Every write goes through the connected backend's own write path, and so through its [write check](../writes.md). The runner adds only three things: the writes land together or not at all, each step can use what an earlier step found or made, and the ids of created records derive from the invocation. A derived id makes a replay fail with `recordExists`, so it does not make duplicates.

**Parent:** [Declared operations](README.md)

<details><summary>How it works</summary>

1. `runOperation(name, args, { dataset, invoker, invokedAt?, invocationId?, version?, admitChosen?, domain?, view? })` looks up the definition and refuses a `version` that is not the registered one.
2. The steps run in one `runEntityTransaction`. A `find` reads committed state, never the operation's own pending writes. A later step reaches what an earlier step made by the name that step bound.
3. The runner uses only `findAll`, `create` with `id` and `parent`, an instance's `save(batch)` and `delete(batch)`, and `addRelation`, `removeRelation` and `setRelation`.
4. `deriveRecordId` hashes the invocation id and the step's path to a version-8 UUID. A `forEach` item contributes its key, not its position.
5. `admitChosen` lets the host judge an entity that a step chooses when it runs (`oneOf`).
6. `createOperations(predictions, …)` returns `Operations`: `invoke`, `replay` (undo, through the inverse that a run recorded) and `predictions`. `composeStores` makes it once per composition.
7. `invoke` mints one invocation id and time. It starts the [speculation](predictions.md) and the real run, with the same id, without awaiting the speculation. A speculation that finishes after the real run has settled is dropped.
8. An operation with a `serial` key queues behind other invocations with the same key in the same dataset (`serialKey`).
9. An operation with an `agreement` does not run at once ([Agreement](agreement.md)).
10. With `notify`, a failure reaches the person once, in the words of `operationFailureMessage`. A policy refusal is not repeated, because the write check already says it.

</details>

<details><summary>Where in the code</summary>

- [packages/entities/src/operations/run.ts](../../../../packages/entities/src/operations/run.ts): `runOperation`, `RunOperationOptions`, `OperationView`, `serialKey`.
- [packages/entities/src/operations/ids.ts](../../../../packages/entities/src/operations/ids.ts): `deriveRecordId`, `deriveIdentityId`.
- [packages/app-shell/src/shared/invokeOperation.ts](../../../../packages/app-shell/src/shared/invokeOperation.ts): `createOperations`, `Operations`, `InvokeOptions`.
- [packages/app-shell/src/shared/operationFailure.ts](../../../../packages/app-shell/src/shared/operationFailure.ts): `operationFailureMessage`.
- [packages/app-shell/src/shared/registries/moduleHostServices.ts](../../../../packages/app-shell/src/shared/registries/moduleHostServices.ts): `runOperation` for a module.
- [packages/agent-tools/src/space/dataToolset.ts](../../../../packages/agent-tools/src/space/dataToolset.ts): the agent tools' calls.
- [docs/spec/operations/execution.md](../../../../docs/spec/operations/execution.md): the execution rules.

</details>
