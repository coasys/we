# Spaces

A **space** is a community or a context, backed by one dataset, with a `Space` record in that dataset that describes it. A **personal** space is a local dataset. A **shared** space is a published dataset (a neighbourhood on AD4M), and its `Space` record's `url` is the shared id. `SpaceStore` creates, shares, joins and removes spaces, and holds the members. `ShapeStore` holds a space's shapes, and `PolicyStore` holds its roles and rules.

**Why:** The data of a space lives in the space's own dataset, so a member keeps it, and changing the interface never touches it. The `Space` record lives in the same dataset, so every member reads the same name, sections, modules and defaults. A space's own choices (for example `enabledModules` and `enabledViews`) are facts about the space, so they are on the record; an agent's own choices are in its `SpacePreference` in we-root.

**Parent:** [Data](../README.md)

## Parts

- [Creating and sharing](create.md): `createSpace`, `share`, `listInGlobal`, `removeSpace`.
- [Joining](join.md): `joinSpace`, `finishJoin`, `initializeAsWeSpace`.
- [Shapes](shapes.md): where a space keeps the entities its community defines, and `ShapeStore`.
- [Policy](policy.md): who may write what, judged at the write.

<details><summary>How it works</summary>

1. `prepareSpaceAt` reads the `Space` record of the space that the address names. After the first screen, `loadSpaces` reads the record of every other joined dataset, except the system datasets, into `mySpaces`. A dataset with no `Space` schema gives no row and does not stop the others.
2. `spaceSelfWhere(ds)` finds the record by `url` (the shared id) when the dataset is shared, else by `uuid` (the local dataset id).
3. A listed space also has a copy of its `Space` record in the global dataset (`syncSpaceToParent`, keyed by `uuid`). That copy is only for discovery.
   A space is **inside** another when the other's dataset also holds a `Space` record for it (`putInside`, which is `syncSpaceToParent` into that dataset; `takeOutOf` removes it). The copy carries the name, picture, description and join address the picker names, and no place (`withLocation: false`); a follow of the space's own record (`followInParents`) updates only a copy that is still there when it writes (`createIfMissing: false`), so a take-out finishing during a refresh stays out. A space may be inside any number of others, and the record in a parent's dataset is not the parent's own (`isSpaceSelf`). The copies follow the space's own record: when `core.updateSpaceMeta` or `core.setSpaceHue` lands, `datasetsHoldingSpace` finds the held datasets that hold a non-self record for the space (a one-off read, no live read) and the record is written again into each, whatever the space's `discovery` (inside is separate from listing, so making a space hidden leaves it in its parents); removing the space (`removeSpace`, which is both delete and leave) removes its record from a parent only where the person wrote that copy, as for the global listing, so one member leaving does not take the space out of a parent for everyone; a failure is logged and the rest go on. `shell.holarchy` reads these as the graph of the person's spaces. Following each held space's `Space` records is live but on demand: it starts the first time `shell.holarchy`, `spacesInside` or `spacesInsideOf` is read (or a space is put inside another), so an app that never draws the holarchy opens none of those reads at boot.
4. Members: after the first screen is open, an effect calls `lifecycle.members(dataset)`, adds this agent's DID, and fetches each profile. `members` is the list of cached `AgentProfileSummary` rows for those DIDs.
5. An unset or malformed `enabledModules` or `enabledViews` means "not decided", not "none": the value falls back to the seed's set.

How a space's sections resolve from `enabledViews` belongs to [Views](../../interface/templates/views.md). Which modules a space turns on belongs to [Enablement](../../modules/registry/enablement.md). A module declares the entities it stores in its `entities` contribution ([Contributions](../../modules/contract/contributions.md)).

</details>

<details><summary>Where in the code</summary>

- [packages/app-shell/src/shared/stores/SpaceStore.ts](../../../packages/app-shell/src/shared/stores/SpaceStore.ts): `createSpaceStore`, the one surface over its parts in [space/](../../../packages/app-shell/src/shared/stores/space).
- [space/spaces.ts](../../../packages/app-shell/src/shared/stores/space/spaces.ts): `prepareSpaceAt`, `loadSpaces`. [space/details.ts](../../../packages/app-shell/src/shared/stores/space/details.ts): `members`.
- [packages/entities/src/manifest/Space.ts](../../../packages/entities/src/manifest/Space.ts): the `Space` entity.
- [packages/app-shell/src/shared/spaceSync.ts](../../../packages/app-shell/src/shared/spaceSync.ts): `syncSpaceToParent`, `removeSpaceFromParent`, `spaceSelfWhere`, `isSpaceSelf`.
- [packages/app-shell/src/shared/holarchy.ts](../../../packages/app-shell/src/shared/holarchy.ts): `putInside`, `takeOutOf`, `datasetsHoldingSpace`, `insideLinks`, `layoutHolarchy`. [space/holarchy.ts](../../../packages/app-shell/src/shared/stores/space/holarchy.ts): `shell.holarchy`, `putSpaceInside`, `takeSpaceOut`, `enterSpace`.
- [docs/architecture/views.md](../../../docs/architecture/views.md): `enabledViews` and `SpacePreference.hiddenViews`.

</details>
