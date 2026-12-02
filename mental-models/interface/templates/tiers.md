# Template tiers

A **template tier** is a list of **capability groups** that a template gets. The host builds a **template bag** from the stores with only the members of those groups, and the template renders against that bag. A space template gets `SPACE_TIER`. Host chrome (the app template, its pages, the boot screen, settings) gets `CHROME_TIER`.

**Why:** A group is the unit that a person can read at install time, such as "Install, publish and remove templates and themes on your account". So `templateSurface.ts` classifies each store member into one group, in one file that can be reviewed. A member outside the tier is absent from the bag, not blocked: it resolves to `undefined`, as any unknown path does. `templateSurface.test.ts` fails when a store member has no classification.

**Parent:** [Templates](README.md)

<details><summary>How it works</summary>

| Tier          | Groups                                                                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `SPACE_TIER`  | `content`, `navigation`, `view-state`, `signals`, `presence`, `identity`, `space-settings`, `appearance`                                 |
| `CHROME_TIER` | `SPACE_TIER` plus `host-layout`, `space-admin`, `library`, `agent`, `session`, `runtime-admin`, `editor`, `clipboard`, `keys`, `devices` |

1. `TEMPLATE_SURFACE` classifies each member of each store. A `state` member (read in expressions) or an action (called with `$invoke`) is in one group. An action can be `destructive` or `ambient`. A wiring member is in no template bag at any tier.
2. `buildTemplateBag(stores, { grants, gesture, onDestructive })` copies the granted members. It tags only `state` members with `markReactive`, so an expression that walks a path calls only state accessors.
3. In `templateBag`, an action that is not `ambient` runs only during a person's gesture (`gesture: 'enforce'`, [Handler tokens](../schema/handlers.md)). `chromeBag` runs it and logs a warning (`gesture: 'report'`). In `templateBag`, the host asks for a confirmation (`onDestructive`) before a `destructive` action runs.
4. `space-settings` actions apply to the space on screen. `appearance` chooses among the templates and themes that the agent already has.
5. `TemplateProvider` provides two bags: `chromeBag` (`CHROME_TIER`) for the app template and shell overlays, and `templateBag` (`SPACE_TIER`) for the space template.

**Capability profiles.** A **capability profile** is a named set of members that any host can provide: `navigation`, `view-state`, `layout`, `presence`, `identity`, `space-settings` and `appearance`. A template reads a profile member under the profile namespace, such as `navigation.params` or `viewState.openPanel`, and never under its store. `PROFILE_HOMES` names the store members that hold each namespace in WE, and `buildTemplateBag` builds each namespace over them, with the same grant and gesture gate. A profile says what a host provides. The capability group of the member still decides the grant. Any other store name in a template is **host-only**: it works only in WE. A template that lists `meta.requires.profiles` gets a validation error for a profile it uses but does not list, and one warning that names the host-only members it uses (`hostOnlyUses`).

**Acceptance.** `acceptTemplate(decoded, { origin, grants })` runs on each template that the host loads:

- A template that fails `validateStructure` is refused, so it is not added to the list ([Validation](../schema/validation.md)).
- With `hasModule`, a template is refused when a module in `meta.requires.modules` is absent (`missingRequiredModules`).
- A reference outside the tier, or an HTML element that a template may not mount, is admitted and reported. `inspectTemplateSurface` finds these references.
- `describeCapabilities`, `describeAcceptance` and `describeRefusal` give the text for an install screen or a log.

</details>

<details><summary>Where in the code</summary>

- [templateSurface.ts](../../../packages/app-shell/src/shared/registries/templateSurface.ts): `CAPABILITY_GROUPS`, `SPACE_TIER`, `CHROME_TIER`, `TEMPLATE_SURFACE`, `PROFILE_HOMES`, `profileHome`, `buildTemplateBag`, `inspectTemplateSurface`.
- [profiles/](../../../packages/schema-system/shared/src/profiles): `CAPABILITY_PROFILES`, `PROFILE_NAMESPACES`, `hostOnlyUses`, `declaredModules`. [generate-profile-spec.ts](../../../packages/schema-system/shared/src/cli/generate-profile-spec.ts) writes `docs/spec/profiles/`.
- [templateBag.ts](../../../packages/app-shell/src/shared/registries/templateBag.ts): `provideTemplateBag`, `templateBag`, `provideChromeBag`, `chromeBag`.
- [templateAcceptance.ts](../../../packages/app-shell/src/shared/templateAcceptance.ts): `acceptTemplate`, `missingRequiredModules`, `describeCapabilities`, `describeAcceptance`, `describeRefusal`.
- [TemplateProvider.tsx](../../../packages/app-shell/src/frameworks/solid/providers/TemplateProvider.tsx): where the bags are built.
- [templateSurface.test.ts](../../../packages/app-shell/tests/templateSurface.test.ts), [capabilityProfiles.test.ts](../../../packages/app-shell/tests/capabilityProfiles.test.ts): each member classified, and each profile member homed once.
- [docs/spec/profiles/README.md](../../../docs/spec/profiles/README.md): the profiles. [docs/spec/template/safety.md](../../../docs/spec/template/safety.md): capability grants.
- [docs/architecture/capabilities-and-surfaces.md](../../../docs/architecture/capabilities-and-surfaces.md), [docs/architecture/module-marketplace.md](../../../docs/architecture/module-marketplace.md).

</details>
