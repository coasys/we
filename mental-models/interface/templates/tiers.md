# Template tiers

A **template tier** is a list of **capability groups** that a template gets. The host builds a **template bag** from the stores with only the members of those groups, and the template renders against that bag. A space template gets `SPACE_TIER`. Host chrome (WE's own app template, its pages, settings) gets `CHROME_TIER`, and the app of a bundle gets `APP_TIER`.

**Why:** A group is the unit that a person can read at install time, such as "Install, publish and remove templates and themes on your account". So `templateSurface.ts` classifies each store member into one group, in one file that can be reviewed. A member outside the tier is absent from the bag, not blocked: it resolves to `undefined`, as any unknown path does. `templateSurface.test.ts` fails when a store member has no classification.

**Parent:** [Templates](README.md)

<details><summary>How it works</summary>

| Tier               | Groups                                                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SPACE_TIER`       | `content`, `navigation`, `view-state`, `signals`, `presence`, `identity`, `space-settings`, `appearance`                                           |
| `CHROME_TIER`      | `SPACE_TIER` plus `chrome-only`, `space-admin`, `library`, `agent`, `session`, `runtime-admin`, `editor`, `clipboard`, `keys`, `devices`, `spaces` |
| `APP_TIER`         | `CHROME_TIER` without `chrome-only`, `runtime-admin` and `editor`                                                                                  |
| `PRE_SIGN_IN_TIER` | `session`, `appearance`, `navigation`                                                                                                              |
| `BASE_TIER`        | `PRE_SIGN_IN_TIER` plus `keys`, `devices`                                                                                                          |

1. `TEMPLATE_SURFACE` classifies each member of each store. A `state` member (read in expressions) or an action (called with `$invoke`) is in one group. An action can be `destructive` or `ambient`. A wiring member is in no template bag at any tier.
2. `buildTemplateBag(stores, { grants, gesture, onDestructive, onJoin, owner })` copies the granted members. It tags only `state` members with `markReactive`, so an expression that walks a path calls only state accessors.
3. In `templateBag`, an action that is not `ambient` runs only during a person's gesture (`gesture: 'enforce'`, [Handler tokens](../schema/handlers.md)). `chromeBag` runs it and logs a warning (`gesture: 'report'`). In `templateBag`, the host asks for a confirmation (`onDestructive`) before a `destructive` action runs.
4. `space-settings` actions apply to the space on screen. `appearance` chooses among the templates and themes that the agent already has.
5. `TemplateProvider` provides the bags: `chromeBag` (`CHROME_TIER`) for WE's own chrome, and `templateBag` (`SPACE_TIER`) for the space template. A bundle that the deployment builds in gets all of `APP_TIER` for its app and pages. A signed bundle that a person installed gets the groups of `APP_TIER` that the person agreed to, and any other installed app gets `SPACE_TIER` (`appGrants`). An app's sign-in screen gets `PRE_SIGN_IN_TIER`, and its base screens get `BASE_TIER`.
6. A module's card inside another author's template gets only the groups of `SPACE_TIER` that its manifest asks for in `requires.groups` (`moduleCardGrants`).

**Host contracts.** A **host contract** is a named, versioned set of members that any host can provide: `navigation`, `view-state`, `session`, `layout`, `presence`, `identity`, `space-settings`, `appearance`, `vocabulary`, `record-types`, `workflows`, `history` and `shell`. A template reads a member under the contract's namespace, such as `navigation.params` or `viewState.openPanel`, and never under its store. `CONTRACT_HOMES` names the store members that hold each namespace in WE, and `buildTemplateBag` builds each namespace over them, with the same grant and gesture gate. A contract says what a host provides. The capability group of the member still decides the grant. The members that only WE provides are in WE's own app contracts, read under `weApp.<area>`, such as `weApp.spaces` (`WE_APP_CONTRACTS`).

`meta.requires.contracts` maps each contract id to a version range. A template that lists contracts gets a validation error for a contract it uses but does not list. A **function catalog** is the same idea for expression functions: a named, versioned set such as `calendar`, `reactions` or `boards` (`FUNCTION_CATALOGS`).

**Acceptance.** `acceptTemplate(decoded, { origin, grants })` runs on each template that the host loads:

- A template that fails `validateStructure` is refused, so it is not added to the list ([Validation](../schema/validation.md)).
- With `hasModule`, a template is refused when a module in `meta.requires.modules` is absent (`missingRequiredModules`).
- A reference outside the tier, or an HTML element that a template may not mount, is admitted and reported. `inspectTemplateSurface` finds these references.
- `describeCapabilities`, `describeAcceptance` and `describeRefusal` give the text for an install screen or a log.

</details>

<details><summary>Where in the code</summary>

- [templateSurface.ts](../../../packages/app-shell/src/shared/registries/templateSurface.ts): `CAPABILITY_GROUPS`, the tiers, `TEMPLATE_SURFACE`, `CONTRACT_HOMES`, `contractHome`, `buildTemplateBag`, `inspectTemplateSurface`.
- [contracts/](../../../packages/schema-system/shared/src/contracts): `HOST_CONTRACTS`, `CONTRACT_NAMESPACES`, `contractOf`, `WE_APP_CONTRACTS`, `weAppUses`, `declaredModules`. [generate-contract-spec.ts](../../../packages/schema-system/shared/src/cli/generate-contract-spec.ts) writes `docs/spec/host-contracts/`.
- [catalogs/functions.ts](../../../packages/schema-system/shared/src/catalogs/functions.ts): `FUNCTION_CATALOGS`.
- [grants.ts](../../../packages/app-shell/src/shared/registries/grants.ts): `moduleCardGrants`; [appTier.ts](../../../packages/app-shell/src/shared/bundles/appTier.ts): `appGrants`.
- [templateBag.ts](../../../packages/app-shell/src/shared/registries/templateBag.ts): `provideTemplateBag`, `templateBag`, `provideChromeBag`, `chromeBag`.
- [templateAcceptance.ts](../../../packages/app-shell/src/shared/templateAcceptance.ts): `acceptTemplate`, `missingRequiredModules`, `describeCapabilities`, `describeAcceptance`, `describeRefusal`.
- [TemplateProvider.tsx](../../../packages/app-shell/src/frameworks/solid/providers/TemplateProvider.tsx): where the bags are built.
- [templateSurface.test.ts](../../../packages/app-shell/tests/templateSurface.test.ts), [hostContracts.test.ts](../../../packages/app-shell/tests/hostContracts.test.ts): each member classified, and the contracts against their homes.
- [docs/spec/host-contracts/README.md](../../../docs/spec/host-contracts/README.md): the contracts. [docs/spec/host-functions/catalogs.md](../../../docs/spec/host-functions/catalogs.md): the function catalogs. [docs/spec/template/safety.md](../../../docs/spec/template/safety.md): capability grants.
- [docs/architecture/capabilities-and-surfaces.md](../../../docs/architecture/capabilities-and-surfaces.md), [docs/architecture/module-marketplace.md](../../../docs/architecture/module-marketplace.md).

</details>
