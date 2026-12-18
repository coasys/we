# @we/backend-ad4m

The AD4M implementation of `@we/backend-shared`.

## What belongs here

**Anything that knows what a `PerspectiveProxy` is.**

- **Reading** — `createAd4mQueryAdapter` / `ad4mCapabilities` (`ad4mAdapter.ts`): the query adapter and
  its honest capability inventory
- **The ports** — `createAd4mBackendPorts` (`backendPortsAdapter.ts`) gathers them, one file each:
  datasets and the agent's session (`lifecycleAdapter.ts`), ephemeral signals, identity, persons, the
  signer, calls, transcription, the language model, interpretation, workflows, model and runtime admin
- **Entities** — the generated classes (`entities/`), the compiler for manifests that arrive at runtime
  (`manifestCompiler.ts`), and installing shapes in a dataset (`sdnaEntities.ts`)
- **Other apps' shapes** — `perspectiveHelpers` turns a foreign SHACL shape into a class, and
  `neutralManifest` turns AD4M's entries into the neutral `EntityManifest`
- **Connecting** — `localExecutor.ts` and `keySession.ts`

The registry that maps an entity's name to its class is not here. It is `@we/entities`', and this package
registers its classes in it.

## Dependency direction

**This package is imported by the shell and imports nothing from it.** `installSpaceSdna(p, moduleEntities)` takes the module-owned models as
an argument rather than reading the host's module registry. The caller already holds the registry, so
passing them costs nothing, and the alternative would have been the single edge pointing the wrong
way through the whole tree.

If you find yourself needing something from `@we/app-shell` here, that is the signal the thing belongs
on the other side of the call.

## What the executor could own

Some of this package is logic held here until the executor does it. Each one moving upstream deletes
code on this side, which is the intended direction. (Shape staleness diffing and duplicate-install
remediation were the first to go: `registerShapes` compares each shape with the stored one and writes
only a changed one, so `sdnaEntities.ts` sends one call.)

- Parenting interpreted records and re-keying overlay values from predicates to property names
  (`interpretationAdapter.ts`) — the executor links what a pass creates (the request's parent and
  provenance go to it as `mintScopes`), so only the records a pass matched are filed here, and the
  naming of fields for a reviewer happens here.
- Review lists (`proposals`) read the overlays of their scope from the executor. The scope is the
  provenance link, else the parent link; with neither, the whole perspective is listed. Shapes are
  read only for the classes of the staged records that WE has no model for. Records staged before
  the executor linked new records in their own commit, and never linked since, are not listed in a
  scoped review. There is no migration before the beta.
- The operators and bounds the planner refuses — `exists`, string range bounds, `startsWith` /
  `endsWith` — see the notes beside `ad4mCapabilities` in `ad4mAdapter.ts`, which say what the
  executor does with each and why the planner refuses it rather than sending it.
