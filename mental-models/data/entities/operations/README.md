# Declared operations

A **declared operation** is a compound write held as data: a named list of steps in a manifest's `operations`, which one runner in `@we/entities` runs over the record contract inside one transaction. Templates (`ops.<namespace>.<name>`), stores, modules and the agent tools all invoke operations.

**Why:** A write of several records written as code is a store method that only this host can run, and a template or another host cannot inspect it. A closed step set is data. A host can check it, run it on any backend, say what it writes before it runs, and draw it before it lands. The step set is closed, so an operation can do nothing that its invoker cannot do one write at a time.

**Parent:** [Entities](../README.md)

## Parts

- [Runner](runner.md): `runOperation`, one transaction, derived ids, and the host's `invoke`.
- [Agreement](agreement.md): an operation that runs only after the people it names agree.
- [Effects](effects.md): what an operation may write, worked out without running it.
- [Predictions](predictions.md): a speculative run whose writes every read draws before they land.
- [Optimism](optimism.md): `@we/optimism`, the rules for when a drawn value stops being believed.

<details><summary>How it works</summary>

1. An `OperationDefinition` has `description`, `params`, `errors`, `steps`, `returns`, `serial` and `agreement`.
2. The steps are `find`, `create`, `update`, `delete`, `link`, `unlink`, `setRelation`, `forEach`, `check` and `call` (`OPERATION_VERBS`). Any step can carry a `when` guard.
3. A value in a step is an expression in the core subset of the expression language (`CORE_FUNCTIONS`).
4. `validateOperations` checks a set of definitions statically. `PROTECTED_ENTITIES` names the governance entities (`Policy`, `Role`, `RoleGrant`, `RoleRevocation`, `Wiring`), which no operation can write.
5. `registerOperations(namespace, ops, { version, entities })` fills the registry. The host assigns the namespace: `core` for `CORE_MANIFEST`, a module's id for its operations, and a bundle's id for a bundle's operations.

</details>

<details><summary>Where in the code</summary>

- [packages/backend-system/shared/src/manifest.ts](../../../../packages/backend-system/shared/src/manifest.ts): `OperationDefinition`, `OperationStep`, `OPERATION_VERBS`, `operationsSchema`.
- [packages/entities/src/operations/](../../../../packages/entities/src/operations): `registry.ts` (`registerOperations`, `getOperation`, `listOperations`), `validate.ts` (`validateOperations`, `callsOf`), `values.ts` (`PROTECTED_ENTITIES`), `errors.ts` (`OperationError`).
- [packages/entities/src/manifest/operations/](../../../../packages/entities/src/manifest/operations): the `core` operations, for example `core.createPost`, `core.moveCard` and `core.deleteRecords`.
- [packages/app-shell/src/shared/bundles/bundleOperations.ts](../../../../packages/app-shell/src/shared/bundles/bundleOperations.ts): a bundle's namespace.
- [docs/spec/operations/](../../../../docs/spec/operations/README.md): the format, execution, expressions, versioning, RDF and conformance.
- [The decision](../../../../docs/architecture/decisions/2026-11-23-compound-writes-are-declared-operations.md) and [packages/entities/CONVENTIONS.md](../../../../packages/entities/CONVENTIONS.md) ("Declaring an operation").

</details>
