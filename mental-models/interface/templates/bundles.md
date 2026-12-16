# Bundles

A **bundle** is a whole app as one JSON file of format `we-bundle`. It can hold an app template, space templates and views, app pages, themes, record types, workflows, declared operations, a display policy, a brand, a sign-in screen, space starters and files such as pictures. A deployment builds bundles in through the seed's `bundles` list. A person can also install one from a file. A **cartridge** is the TypeScript source of a bundle that WE ships.

**Why:** A bundle cannot bring code. It names modules, and a module that the build does not have stays empty (`bundle.ts`). The install screen shows what a bundle needs and what it can do. These facts come from a walk of what the bundle's templates reach, not from a list in the file, because a list that an author writes is a claim (`judgeBundle.ts`).

**Parent:** [Templates](README.md)

<details><summary>How it works</summary>

1. `readBundle(input)` checks the format and `formatVersion` first (1 to 4: the lowest format that can carry what the bundle holds, `bundleFormatVersionFor`), then each piece, and returns the problems with their paths.
2. `bundlePieces` puts every id under the bundle id (`field-guide--species`), so a second install writes the same records, and no piece takes the id of a built-in or of the agent's own template.
3. `judgeBundle` gives the facts for the install screen. `consent` compares a later version with what the agent agreed to, and asks only about what is new.
4. The install writes the templates into the agent's library and records each piece in `AgentSettings.installedBundles`. If the bundle has an app, the app becomes the agent's app template.
5. `display.spaces` is `ours` (the bundle's space template renders every space) or `theirs` (each space keeps its own template). The policy belongs to the app in use, so it writes nothing to a space.
6. An app page (`meta.role: 'page'`) opens with `shell.openView('<bundle id>--<page id>')`.
7. `bootScreen` replaces WE's sign-in screen and must place `CredentialField` or the `host.signIn.form` part (`placesCredentialField`, [Protected pieces](../chrome/protected-pieces.md)). `deviceApp` keeps the last app of the device, so the sign-in screen can be that app's before sign-in.
8. `setUpForApp` sets a space up for an app: record types, workflows and views, in that order.
9. `syncBundleOperations` registers the declared operations of each bundle that the agent has under `<bundle id>.<name>`, and withdraws them when the bundle goes. `judgeBundle` refuses a bundle whose operations fail the static checks.

**Cartridges.** `@we/template-cartridges` holds the cartridges, such as `coasys`, `field-guide`, `tool-library` and the examples. `pnpm --filter @we/template-cartridges bundle` writes them to `bundles/<id>.bundle.json` at the repository root, as build output that git ignores. `generate-bundles` writes the bundles that the seed names into `seedBundles.generated.ts`, and its `examples` into `seedExamples.generated.ts`. WE's own seed names two bundles, `coasys` and `project-management`.

A bundle's record types become [shapes](../../data/spaces/shapes.md) of the space (`ShapeStore.addRecordTypes`).

</details>

<details><summary>Where in the code</summary>

- [bundle.ts](../../../packages/schema-system/shared/src/bundle.ts): `Bundle`, `BUNDLE_FORMAT`, `readBundle`, `bundleThemes`, `BundleDisplay`, `BundleBrand`.
- [packages/app-shell/src/shared/bundles/](../../../packages/app-shell/src/shared/bundles): `judgeBundle`, `bundlePieces`, `consent`, `installedBundles`, `display`, `brand`, `bootSnapshot`, `deviceApp`, `bundleStarter`, `installWorkflows`, `setUpForApp`, `syncBundleOperations`.
- [BundleStore.ts](../../../packages/app-shell/src/shared/stores/BundleStore.ts): the install flow.
- [packages/templates/cartridges/src/](../../../packages/templates/cartridges/src): the cartridges; [bundles/](../../../bundles): where the bundle files are written.
- [docs/architecture/apps-as-data.md](../../../docs/architecture/apps-as-data.md): bundles in depth.

</details>
