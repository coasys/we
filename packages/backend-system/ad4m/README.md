# @we/backend-ad4m

The AD4M implementation of `@we/backend-shared`.

## What belongs here

**Anything that knows what a `PerspectiveProxy` is.**

- `createAd4mQueryAdapter` / `ad4mCapabilities` — the query adapter and its honest capability
  inventory, including the two upstream bugs it degrades around
- `createAd4mEphemeralPort` — the ephemeral port over perspective signals
- `agentHelpers` — agent profiles, the identity surface
- `sdnaEntities` — SDNA install and idempotent registration
- `perspectiveHelpers` — foreign SHACL shapes → synthesised model classes
- `entityRegistry` — the AD4M model class registry
- `neutralManifest` — AD4M manifest entries → the neutral `EntityManifest`

## Dependency direction

**This package is imported by the shell and imports nothing from it.** Where that edge previously ran
backwards it has been inverted: `installSpaceSdna(p, moduleEntities)` takes the module-owned models as
an argument rather than reading the host's module registry. The caller already holds the registry, so
passing them costs nothing, and the alternative would have been the single edge pointing the wrong
way through the whole tree.

If you find yourself needing something from `@we/shell-*` here, that is the signal the thing belongs
on the other side of the call.

## Why it exists

These nine files were scattered through `app-framework/src/shared/`, where AD4M knowledge sat beside
host concerns. Gathered into one package, the AD4M surface is finally something you can read the
shape of — and `@coasys/ad4m` becomes a dependency of one package rather than an ambient fact.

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
