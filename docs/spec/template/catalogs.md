# Template format: catalogs

This spec defines the format: how a template is read. What a template names inside the format (its
components, their props, the store members it reads and calls, the host functions it uses) is a
**catalog**: a named, versioned list a host provides. A catalog's contents are listed by reference
here and specified by the catalog itself, so each can move under its own version without changing
the format ([How the format evolves](degradation-and-versioning.md#how-the-format-evolves)).

## The core catalog

The vocabulary every host provides, all of it. A template that names only the core catalog draws the
same on every conforming host.

| Part                          | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout components             | `Column`, `Row`, `Grid`, `Card`, `Canvas` and the other components of the design system's component layer.                                                                                                                                                                                                                                                                                                                                                              |
| Controls and primitives       | `we-button`, `we-input`, `we-select`, `we-text`, `we-icon` and every other `we-` element.                                                                                                                                                                                                                                                                                                                                                                               |
| A record form                 | `RecordForm`: a form for making one record of any kind, drawn by the host from the kind's row of `recordTypes.declared` (the `records` function catalog's `recordForm`) and saved through the template's own `ops.core.createRecord`, or `ops.core.connectRecords` for a connection, under the template's grants. A host provides it where it provides the `record-types` contract and those operations. What is typed into it is the form's own: no contract holds it. |
| Design-system props           | The layout and style props every component and primitive takes (`gap`, `p`, `width`, `tone`, `*UpProps`).                                                                                                                                                                                                                                                                                                                                                               |
| Tokens and colour roles       | The spacing, radius, type, colour and motion scales, and the roles a theme maps colours to.                                                                                                                                                                                                                                                                                                                                                                             |
| Theme parameters and families | What a node's `theme` and a theme may set.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Transitions                   | The effects of `enterTransition` and `exitTransition` ([Transitions](blocks.md#transitions)).                                                                                                                                                                                                                                                                                                                                                                           |

Where each part is listed today is in the footer of this section. The design-system props and the
tokens have vectors of their own (`style.json`, `tokens/*.json`, [Conformance](conformance.md#the-files)).

**The core catalog's names keep `we-`.** `we-button` is the name in the format, not an alias for a
neutral one; another host provides an element of that name. The prefix is the core catalog's
namespace: a `we-` type that neither the catalog nor anything the host has loaded defines is unknown,
and draws the missing marker until something defines it
([Degradation](degradation-and-versioning.md#degradation)).

> **Why keep the prefix.** It is honest about where the vocabulary comes from, it is already in every
> template there is, and renaming it would be a migration of every one of them for no change in
> meaning. The operations spec, which is about data rather than UI, names no WE vocabulary at all.

### The core catalog document

The core catalog is one machine-readable document,
[`catalog/core.json`](../../../packages/schema-system/conformance/catalog/core.json), beside the
vectors, generated from the design system's own declarations and never edited by hand:

| Key               | What it lists                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `version`         | The catalog's semantic version, stepped by what changed ([below](#versioning-the-core-catalog)).                                                                         |
| `elements`        | Every element by name: `kind` (`primitive` for a `we-` element, `component`), the design-system `layers` it takes, its own `props` and the `nodeProps` that hold a node. |
| `universalProps`  | The props every node takes.                                                                                                                                              |
| `designProps`     | The design-system props by layer, each with its type.                                                                                                                    |
| `tokens`          | Token names by category: what a token-valued prop may name.                                                                                                              |
| `colourRoles`     | The roles a theme maps colours to, which a colour prop names.                                                                                                            |
| `themeParameters` | What a node's `theme` and a theme may set.                                                                                                                               |
| `transitions`     | The effect types, slide directions and reveal axes of `enterTransition` and `exitTransition`.                                                                            |

A prop is `{ type, values?, deprecated? }`: its type as the validator reads it (`string`, `number`,
`boolean`, `string|number`, `function`, `unknown`), the closed set of strings it takes where it has
one, and, while it is deprecated, what to use instead. An element may carry `deprecated` too. The
document lists names, not values: what a token resolves to is a theme's, pinned by the token vectors,
and what an element looks like is the host's. A module's components are its module's catalog, not
the core's. [`node-props.json`](../../../packages/schema-system/conformance/catalog/node-props.json)
lists node props for every component, a module's included.

### Versioning the core catalog

The version is derived from the document's own diff with the one committed before it, and the
generator writes it: nothing that changes the catalog can leave the version behind, and nobody picks
one.

- **Minor**: something added (an element, a prop, a value of a closed set, a token, a role, a theme
  parameter, a transition), a prop's type widened so it still takes what it took (`string` to
  `string|boolean`), or something newly deprecated. A prop whose type was `unknown` gaining one is
  minor too: `unknown` records that the declaration could not be read, not that the prop took
  anything, so describing it does not change what it takes. Losing a type to `unknown` is major.
- **Major**: something removed, or a prop's type changed in any other way.
- **Unchanged**: nothing a template can name changed.

The first published version is `1.0.0`. A host advertises the version it provides, and a template's
`requires.catalogs.core` is compared with it at install ([Versions](#versions)).

### Deprecation

An element or prop is removed only after it has been **deprecated for one major**: marked
`@deprecated` in its declaration, with what to use instead, in a minor version, and removed at the
next major. The generator refuses a removal the committed document did not mark, so a removal
cannot happen by accident. While it is deprecated a validator warns wherever a template names it, and
a host still draws it. Where the replacement means the same, a deprecation comes with an up-converter
a host applies to a stored template, so a template written against the older name keeps drawing
after the removal.

---

Implemented by: [`catalogs/core.ts`](../../../packages/schema-system/shared/src/catalogs/core.ts)
(`buildCoreCatalog`, `catalogChange`, `nextCoreCatalog`), written by
[`generate.ts`](../../../packages/ai-context/src/generate.ts) from the declarations in
`packages/design-system/3-primitives/custom-elements.json`, which the build writes (primitives),
each component's `.types.ts` in [`4-components`](../../../packages/design-system/4-components/) (components),
[`design-utils`](../../../packages/design-system/utils/src/index.ts) (design-system props),
[`1-tokens`](../../../packages/design-system/1-tokens/src/) (tokens and roles) and
[`zodSchemas.ts`](../../../packages/schema-system/shared/src/zodSchemas.ts) (`THEME_PARAMETER_NAMES`);
[`semanticValidation.ts`](../../../packages/schema-system/shared/src/semanticValidation.ts) (deprecation warnings).
Pinned by: [`core.test.ts`](../../../packages/schema-system/shared/src/catalogs/core.test.ts) (the
version steps and the refused removal), [`catalog.test.ts`](../../../packages/schema-system/conformance/tests/catalog.test.ts)
(the committed document is what the declarations build, at the version its own diff steps to),
[`coreRequires.test.ts`](../../../packages/schema-system/shared/src/catalogs/coreRequires.test.ts)
(deprecation warnings).

## Extension catalogs

Everything else a template may name belongs to an extension catalog, which a host MAY provide:

- **Modules** — a feature module's store (`modules.<id>.<member>`), its parts (`$part`), its panels
  (`meta.panels` entries naming `module`) and its components. Each module is a catalog of its own.
- **Engines** — a graph's expanders and layouts, a globe's layers: the names a component's
  configuration props accept.
- **Function catalogs** — computation a host lends to expressions, in named, versioned sets
  ([Host functions](expressions.md#host-functions); the catalogs: [Function catalogs](../host-functions/catalogs.md)).
  A module may lend functions of its own, named with its id first.
- **Foreign elements** — custom elements outside `we-` that a deployment names (a library's chart).
- **Block content types** — the kinds of content a composer stores and draws.

Each is named and versioned, and a host implements the extension catalogs it chooses. What a host
does with a template naming one it lacks is [degradation](degradation-and-versioning.md#degradation):
the parts that need it draw the missing marker or no value, and the rest of the template draws.

## Declaring what a template requires

A template MAY declare in `meta.requires` what it needs of a host beyond the core catalog, records
and operations:

```json
"requires": {
  "contracts": { "navigation": "^0.5", "view-state": { "version": "^0.2", "depth": ["whole"] } },
  "optionalContracts": { "shell": "^0.7" },
  "functions": { "calendar": "^0.3" },
  "modules": { "call": "*" },
  "optionalModules": { "flux": "*" },
  "parts": { "host.sidebar": "^1" },
  "recordTypes": { "Sighting": "https://birds.example/#Sighting" }
}
```

| Key                 | Value                                                                                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts`         | The [host contracts](../host-contracts/README.md) whose members it names, by id (`navigation`, `view-state`, `appearance`).                                      |
| `optionalContracts` | The contracts whose members it names and does without where a host does not provide them, gating those parts on the namespace read whole (`{ "$": "shell" }`).   |
| `functions`         | The [function catalogs](../host-functions/catalogs.md) whose functions it calls, by id (`calendar`, `reactions`). A catalog id is written here and nowhere else. |
| `modules`           | The modules whose store (`modules.<id>.<member>`), parts (`$part`), panels (`meta.panels` naming `module`) or functions it names and cannot work without.        |
| `optionalModules`   | The modules it names in the same ways and does without where they are absent: what reads them draws no value, and the rest of the template works.                |
| `parts`             | The host parts (`$part` with a `host.*` id) an app template places and cannot work without.                                                                      |
| `optionalParts`     | The host parts it places and does without where a host does not draw them.                                                                                       |
| `catalogs`          | The element catalogs it draws from: `core`, and an extension's element prefix for any other custom element it mounts (`sl` for `sl-button`).                     |
| `recordTypes`       | Every record type it names, whoever provides it: the name the body uses, to the type's IRI ([Names by IRI](#names-by-iri)).                                      |
| `workflows`         | Every workflow it names: name to IRI.                                                                                                                            |
| `operations`        | Every declared operation it calls: path (`<namespace>.<name>`) to IRI.                                                                                           |

`requires` holds these eleven keys only; any other is an error, since a host cannot tell an extension
it may skip from one the template cannot work without. A module in both lists is required.

### Versions

In format 2 each of `contracts`, `optionalContracts`, `functions`, `modules`, `optionalModules`,
`parts`, `optionalParts` and `catalogs` maps an id to the version range the template was written
against. `recordTypes`, `workflows` and `operations` map names to IRIs and carry no range: a type is
versioned by adding to it ([Records](../records/record-types.md)).

- A range is `*`, a version (`1.2.0`, meaning exactly that), or a version prefixed with `^` (the
  same major, or for `0.x` the same minor: `^0.5` is `0.5.x`), `~` (the same minor) or `>=`. A
  shortened version fills with zeros: `^1` is `^1.0.0`.
- An entry is the range alone, or `{ "version": <range>, "depth": [...] }`. Only a contract takes
  `depth`: the [depths](../host-contracts/README.md) the template needs it met at, from `whole`,
  `steps` and `redraw`. Absent, `redraw` is assumed, the least a host can offer.
- A validator MUST report a range it cannot read, a `depth` on anything but a contract, and a range
  the deployment's own version of a contract, catalog or host part does not satisfy.
- A host MUST refuse at install a template whose required entry it lacks, or has at a version
  outside the range, or offers at none of the depths asked, and say which and why. An optional entry
  it lacks is not a reason to refuse; one it has at a version outside the range is.
- A key a host does not know refuses the install only because it sits under `requires`: a template
  says there what it cannot work without.

Format 1 wrote these keys as lists of ids. A reader of format 2 reads a format 1 template by
converting each list to a map whose ranges are all `*`, so every format 1 template keeps its meaning.

### Names by IRI

A template's body names record types, workflows and operations by short name, as people and language
models write them. What a name means is an IRI ([Records: IRIs](../records/rdf.md#iris)), so the same
template means the same thing in every space it is installed in.

**Once `requires` is written, every name the body uses is listed**, in `recordTypes`, `workflows` or
`operations`, name to IRI, wherever it comes from: the space, another bundle, the template's own
bundle, or the host. The list is the only thing that travels with the template, so a view that leaves
its bundle for another space or another app still says what it needs, and a host finds a name it
cannot satisfy at install rather than when the view is drawn.

- **Something else satisfies an entry; nothing exempts one.** The template's own bundle satisfies an
  entry naming what it declares, at the IRI it gives it. A host satisfies an entry naming its own
  built-ins: a template that lists one of WE's says, in the list, that it needs WE.
- **Declarers' IRIs.** A record type is its namespace followed by its name. An operation and a
  workflow are their declarer's namespace followed by `operations/` or `workflows/` and the bare name.
  WE's namespace is `we://`, a module's `we://module/<id>/` and a bundle's `we://bundle/<id>/`:

  | Name                  | Declared by        | IRI                                        |
  | --------------------- | ------------------ | ------------------------------------------ |
  | `TaskBlock`           | WE                 | `we://TaskBlock`                           |
  | `Poll`                | the `polls` module | `we://module/polls/Poll`                   |
  | `Sighting`            | the bundle `birds` | `we://bundle/birds/Sighting`               |
  | `core.createRecord`   | WE                 | `we://operations/createRecord`             |
  | `polls.vote`          | the `polls` module | `we://module/polls/operations/vote`        |
  | `birds.logSighting`   | the bundle `birds` | `we://bundle/birds/operations/logSighting` |
  | `review` (a workflow) | the bundle `birds` | `we://bundle/birds/workflows/review`       |

  `"recordTypes": { "Sighting": "https://birds.example/#Sighting" }` names a type another vocabulary
  declares. A record type's IRI ends with its name, so an entry's name MUST be its IRI's last segment.
  An entry MUST NOT give one of the host's built-in types, or one the template's own bundle declares,
  another IRI.

- **A name computed at run time** (a query whose `entity` is an expression) is generic over the
  space's types, as an operation's `{ "category": "any" }` is, and needs no entry.
- **Tools write the lists.** The body is where the names come from and the list is what a host
  checks, so an editor, an assistant and anything that saves, forks or exports a template SHOULD fill
  the three lists from the body, at the IRIs the names have where the template is written, rather than
  leave them to the author.

A validator MUST report as an error each record type, workflow and operation the body uses that the
matching list does not list, an entry that is not an absolute IRI, and an entry giving a host built-in
or the bundle's own a different IRI. A host installing a bundle MUST refuse it, saying which and why,
where a template uses a name it does not list, where an entry names what the bundle declares under a
different IRI, and where an operation listed is declared by neither the bundle nor the host. A host
setting a bundle up in a space MUST refuse it, saying which type, where the space holds no type of a
listed IRI under its name and neither the bundle nor the host brings it, or holds a different type
under that name. Two bundles whose types have the same IRI bring one type, whoever brought it first.

**Absent, nothing is promised.** A template with no `requires` is written for one host (in WE, WE's
own), may name whatever that host offers, and is not held to listing what it names.

**Written, it is a promise a host reads before drawing.** A validator MUST then report as an error:

- a module the template names that neither `modules` nor `optionalModules` lists;
- when `contracts` or `functions` is written, a function catalog the template calls that `functions`
  does not list, and an id in `functions` that is not a catalog. A call names a catalog whether it is
  written `f(x)` or `x.f()`; a core function or a renderer's own names none;
- when `contracts` is written, a contract whose namespace the template names that neither `contracts`
  nor `optionalContracts` lists, and an id in `contracts` that is not a contract;
- wherever `optionalContracts` is written, an id in it that is not a contract;
- a host part the template places that neither `parts` nor `optionalParts` lists, and an id in
  either that is not a host part.

**What `contracts` lists is where a template runs.** It runs on any host that provides those
contracts and modules. A template that lists only [neutral contracts](../host-contracts/README.md) runs
on any host providing them; one that lists a [host's own contract](../host-contracts/README.md#a-hosts-own-contracts)
(WE's `we://app/<area>`) needs that host, and a catalog SHOULD label it so ("needs WE"). Which it is
follows from the list: nothing else declares it, and nothing a template writes can name a host member
outside a contract. A deployment MAY require every space and view template it ships to write
`contracts`. `contracts: {}` is a template that needs no contract at all, only records and operations.
`modules` written alone keeps the older meaning — a template for its own host saying which modules it
leans on — and does not hold the template to listing its contracts; nor does `functions` written
alone.

A host that lacks a module a template's `modules` lists:

- at **install** (a person adding the template, alone or in a bundle), MUST refuse it and say which
  module is missing, in words, or offer the module where it has a way to add one;
- when **drawing** a template already installed, MUST still draw it, and MUST tell the person which
  module is missing rather than leave its parts blank;
- MUST NOT let the module be turned off while the template is on screen, where the host lets a
  person turn modules off.

A module in `optionalModules` does none of this. A host MUST install the template without it, MUST
NOT report it as missing, and MUST NOT keep it on for the template's sake. Listing a module there
only tells a validator the template names it knowingly.

A validator that knows the deployment's modules reports as an error a module in `modules` that it
lacks, and a member of a module's store (`modules.<id>.<member>`) that the module does not declare
public; a module's store cannot stand in for a host member. It never reports a module in
`optionalModules` as missing: what a template reads of one draws no value where it is absent.

A contract in `optionalContracts` is the same promise for a contract. A host that does not provide it
MUST still draw the template; reading the contract's namespace whole is then no value, where a host
that provides it reads `true` ([Reach](expressions.md#reach)), so a template draws a button from
`shell` only under `{ "$": "shell" }`. A contract in both lists is required.

> **Why declare.** A host can walk the component types a template mounts, but a module named inside
> an expression or a part is invisible to that walk, and a contract member reads as no value on a host
> without the contract. A template that says what it needs lets a host refuse or warn before anything
> is drawn, instead of degrading part by part, and lets a validator hold a shared template to what it
> claims.

**Element catalogs.** A template that writes `contracts` or `functions` says what it needs of a
host, and MUST then also list in `catalogs` every element catalog it draws from: `core` for any `we-`
element or component, and for any other custom element its author's prefix, which names that
element's extension catalog. A validator MUST report an element catalog the template draws from and
does not list, and an id that is neither `core` nor a prefix in use or known to the deployment. Only
node positions count: a `type` inside a prop's value is not an element.

> **Planned.** `requires` for the engine catalogs (a graph's layouts, a globe's layers).

---

Implemented by: [`types.ts`](../../../packages/schema-system/shared/src/types.ts) (`TemplateMeta.requires`),
[`requiresShape.ts`](../../../packages/schema-system/shared/src/requiresShape.ts) (`normalizeRequires`,
`satisfies`, `requiresProblems`), [`hostProvides.ts`](../../../packages/app-shell/src/shared/hostProvides.ts),
[`semanticValidation.ts`](../../../packages/schema-system/shared/src/semanticValidation.ts) (`checkRequires`,
required modules, `checkRequiredNames`, `hostNames`, `withBundle`),
[`contracts/recordTypes.ts`](../../../packages/schema-system/shared/src/contracts/recordTypes.ts)
(`recordTypesNamedBy`, `unlistedNames`, `withRequiredNames`), [`bundle.ts`](../../../packages/schema-system/shared/src/bundle.ts)
(`bundleNameSources`), [`judgeBundle.ts`](../../../packages/app-shell/src/shared/bundles/judgeBundle.ts)
(`namedThingProblems`, refusal at install), [`requires.ts`](../../../packages/schema-system/shared/src/contracts/requires.ts)
(`catalogsNamedBy`, `elementCatalogsNamedBy`), [`catalogs/functions.ts`](../../../packages/schema-system/shared/src/catalogs/functions.ts)
(`FUNCTION_CATALOGS`), [`templateAcceptance.ts`](../../../packages/app-shell/src/shared/templateAcceptance.ts)
(refusal at install), [`we-validate-schemas.ts`](../../../packages/schema-system/shared/src/cli/we-validate-schemas.ts)
(WE's own templates, which must declare), [`templateElements.ts`](../../../packages/schema-system/shared/src/templateElements.ts)
(`isUndefinedWeElement`).
Pinned by: validate vectors `validate.requires.*` (the `bundle` cases record the filled lists as
`filled`), `validate.portable.*`, `validate.weapp.*` and `validate.builtin.*`;
[`recordTypes.test.ts`](../../../packages/schema-system/shared/src/contracts/recordTypes.test.ts);
[`judgeBundle.test.ts`](../../../packages/app-shell/tests/judgeBundle.test.ts);
[`semanticValidation.test.ts`](../../../packages/schema-system/shared/tests/semanticValidation.test.ts);
[`requiresShape.test.ts`](../../../packages/schema-system/shared/src/requiresShape.test.ts);
[`coreRequires.test.ts`](../../../packages/schema-system/shared/src/catalogs/coreRequires.test.ts) (element catalogs);
[`templateAcceptance.test.ts`](../../../packages/app-shell/tests/templateAcceptance.test.ts).

## Contracts

A **contract** is the part of a host's bag that is neither a store of a module nor the core library:
the host state and actions a template reaches beyond records, queries and operations. Each is a
versioned member list with change events, specified in [Host contracts](../host-contracts/README.md):
`navigation`, `view-state`, `session`, `layout`, `presence`, `identity`, `space-settings`,
`appearance`, `vocabulary`, `record-types`, `workflows`, `history` and `shell`. A template writes each contract's members under the
contract's namespace (`navigation.params`, `viewState.openPanel`, `spaceSettings.currentSpace`), never
under a store. Each member keeps the [capability group](safety.md#capability-grants) that grants it.

Beside them are the host values every host provides by name (`me`, the person viewing;
`currentDataset`, the dataset on screen; the person's profile as `$agent` binds it) and the actions on
records (`record.*`), specified with the format itself. What only one host has is in that host's
[own contracts](../host-contracts/README.md#a-hosts-own-contracts), written under its root
(`weApp.session.bootState`) and listed by id like any contract; a template naming one needs that
host.

---

Implemented by: [`contracts.ts`](../../../packages/schema-system/shared/src/contracts/contracts.ts),
[`weApp.ts`](../../../packages/schema-system/shared/src/contracts/weApp.ts) (WE's own),
[`semanticValidation.ts`](../../../packages/schema-system/shared/src/semanticValidation.ts).
Pinned by: the contract vectors (`navigation.*`, `view-state.*` and the rest, in
[`contracts.json`](../../../packages/schema-system/conformance/vectors/contracts.json)),
[`contractsCoverage.test.ts`](../../../packages/schema-system/conformance/tests/contractsCoverage.test.ts).
