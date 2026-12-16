# Effects

The **effect summary** of a declared operation says what it may write, per entity, worked out from its definition without running it. The host derives from it the capability group that a template needs to invoke the operation, and the words of a destructive confirmation.

**Why:** A hand-written entry beside an operation can say something that the steps do not do. A summary derived from the steps cannot. `@we/entities` knows entities but not the names of a host's permissions, so the host maps entities to its own groups.

**Parent:** [Declared operations](README.md)

<details><summary>How it works</summary>

1. `effectSummary(definition, { operations })` returns `OperationEffects`: verbs per entity, verbs per category, `bulk` and `destructive`.
2. The verbs are `create`, `edit`, `delete`, `deleteOwn`, `deleteRestorable`, `deleteDuplicate`, `detach`, `add:<relation>`, `move:<relation>` and `remove:<relation>`. The summary is the union over every branch and every called operation.
3. `bulk` is true when a write sits in a `forEach`. `destructive` is true when the operation deletes a record (`delete`) or takes one out of a relation (`remove:<relation>`). A delete of the invoker's own record (`deleteOwn`) is deliberately not destructive.
4. A `oneOf` that names a category (`blockable`, `any`) stays as the category. The summary does not change when modules come and go.
5. `operationCatalog()` describes every registered operation: name, description, params, whether it returns a value, and its effects. The template validator and the generated reference read it.
6. `operationSurface` gives an operation the widest group that any of its writes reaches, from `ENTITY_GROUPS`. An entity that is not in that table is content.
7. `describeEffects` puts a summary in words, for the install screen and for the destructive confirmation.

</details>

<details><summary>Where in the code</summary>

- [packages/entities/src/operations/effects.ts](../../../../packages/entities/src/operations/effects.ts): `effectSummary`, `OperationEffects`, `OperationEffectVerb`.
- [packages/entities/src/operations/catalog.ts](../../../../packages/entities/src/operations/catalog.ts): `operationCatalog`, `describeOperation`, `describeEffects`, `operationWrites`.
- [packages/app-shell/src/shared/registries/operationGroups.ts](../../../../packages/app-shell/src/shared/registries/operationGroups.ts): `ENTITY_GROUPS`, `operationSurface`.
- [packages/app-shell/src/shared/destructiveWording.ts](../../../../packages/app-shell/src/shared/destructiveWording.ts): the words of a destructive confirmation.
- [packages/app-shell/src/shared/bundles/judgeBundle.ts](../../../../packages/app-shell/src/shared/bundles/judgeBundle.ts): the groups a bundle's operations need.
- Capability groups: [Template tiers](../../../interface/templates/tiers.md).

</details>
