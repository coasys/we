/**
 * Contribution surfaces fragment — the router from an intent to the slot it belongs in.
 *
 * Written to docs/reference/contribution-surfaces.md for codebase agents (see `layout.ts`), like
 * `architecture` and `dev-patterns`, and intentionally EXCLUDED from the in-app AI context
 * (schemaContext.ts): an AI editing JSON templates in the browser is already standing in exactly one
 * of these surfaces and has no use for the other eighteen.
 *
 * ## Keep this a router, not a manual
 *
 * The authoring rules for every surface here already exist, in that package's `CONVENTIONS.md`.
 * Restating any of them would put each rule in two places, and the drift is one-directional: the
 * file beside the code gets updated when the code changes and this one does not, so the copy here
 * would end up teaching a convention the codebase had abandoned. That is the exact failure
 * `mergeStoreEntries` fails the build over, one layer up.
 *
 * So each row earns its place by holding what a `CONVENTIONS.md` cannot: which of nineteen files to
 * open, the registration step (an unregistered view is written, correct, and invisible), and the
 * cheapest check. Everything else is a path.
 *
 * The long-form version — with the reasoning, the reference examples and the distribution status —
 * is docs/contributing/surfaces.md, and `ai-context.test.ts` holds the two in agreement about which
 * surfaces exist.
 *
 * Hand-authored. When a surface is added, moved, or gains a registration step, update by hand.
 */

export const contributionSurfaces = `
## Contribution Surfaces (codebase work — not for JSON schema authoring)

Where a change belongs. Work down the routing table and stop at the first row that fits: the earlier
rows are cheaper for everyone, and a contribution one rung too high costs more forever.

The spine of every one of these decisions is a single rule, from \`packages/templates/kit/CONVENTIONS.md\`:

> **Code owns only what data cannot express.** Behaviour and focus management, accessibility
> semantics, browser APIs, measurement, performance-critical rendering — that is the whole list.
> Everything above it is arrangement, and arrangement stays data.

### Routing — intent to surface

| The intent | The surface |
|---|---|
| Change how a space looks | **Theme** |
| Change what one swappable part of a space *is* | **View** |
| Change a space's whole chrome, arrangement and route table | **Space template** |
| Reuse an arrangement across templates | **Fragment** |
| A visual element a library already ships — a chart, a rating, a map | **Foreign element** (seed \`elements\`) |
| Stateless UI needing measurement, focus or a browser API | **Primitive** (Lit) or **component** (Solid) |
| Computation the expression library lacks | **Expression function** |
| A new kind of content composed into a page | **Block type** |
| A stateful capability a community turns on | **Feature module** |
| A new source of nodes, or arrangement, in a graph | **Graph plugin** |
| A new kind of thing that gets stored | **Entity** |
| A write of several records, or a read deciding a write | **Declared operation** (\`operations\` in the declaring manifest) |
| State or an action a template needs to reach | **Store** |
| A whole app — its chrome, templates, theme and record types — to ship or install as one | **Bundle** |
| A differently-shaped deployment | **Seed** (write nothing — select what exists) |

Three distinctions that have each been got wrong at least once:

- **Component vs fragment.** \`AvatarStack\` is a component (overlap maths); the count beside it is a
  fragment. \`we-modal\` is a primitive (focus trap, top layer); the confirm dialog inside it is a
  fragment. The question is never how complicated it is — it is whether it must *do* something or
  merely be *arranged*.
- **Fragment vs operator.** \`field\` stayed a fragment because *which event carries the value* is
  design-system knowledge; an operator would smuggle that table into the schema resolver.
- **Module vs everything else.** A module is **stateful capability** that talks to ports.
  \`@we/module-notes\` and \`@we/module-call\` contain no framework code at all — every piece of their
  UI is a schema fragment. Presentation is not a module.

And overriding all of them: **never extract speculatively.** Three real uses of the same shape, or a
divergence that is already a bug. Two is a coincidence.

**The four reuse units on their axes.** Fragment, primitive, component and widget are all "a reusable
piece of UI"; what separates them is two questions asked in order. *Does it need to do something, or
only be arranged?* Arranged → a **fragment**, whatever the framework, because data is neutral by
construction. Must do something — *can it be neutral?* Focus, top layer, measurement, keyboard →
a **primitive** (Lit). Only what needs the host's reactive framework in its implementation is a
**component** (Solid); a **widget** is a component big enough to own a protocol (\`GraphView\` and its
plugin catalogue) and lives with its feature. Nothing that is arrangement is ever framework-bound;
a "component" that turns out to be arrangement is a fragment in the wrong language. The left side of
that line crosses the trust boundary as data; the right side merges.

### The surfaces

Each row: where it lives → its rules → **what registers it** → what checks it. The registration
column is the one that gets skipped, and its failure is silent — a view that is written but not in
the seed's list is correct code that never appears.

| Surface | Lives in | Rules | Register | Verify |
|---|---|---|---|---|
| Theme | \`design-system/2-themes/src/presets.ts\` (+ \`src/<name>/\` for CSS) | \`THEME_AUTHORING.md\`, \`docs/architecture/theming.md\` | \`themeRegistry.ts\` | \`--filter @we/themes test\` |
| Space template | \`templates/showcase/src/\` | \`docs/architecture/views.md\` | seed \`templates\` + \`--filter @we/app-shell generate-templates\` | \`validate:schemas\`, \`role-audit\` |
| View | \`templates/views/src/views/\` | \`docs/architecture/views.md\` | \`CATALOGUE\` in \`generateViewRegistry.mjs\` + seed \`views\` + \`generate-views\` | \`validate:schemas\` |
| Portable fragment | \`schema-system/kit/src/\` | \`templates/kit/CONVENTIONS.md\` | export from \`index.ts\` | \`--filter @we/template-kit test\` |
| WE-domain fragment | \`templates/kit/src/we/\` | \`templates/kit/CONVENTIONS.md\` | export from \`index.ts\` | \`--filter @we/template-kit test\` |
| Design token | \`design-system/1-tokens/src/\` | its \`CONVENTIONS.md\` | — (generated, snapshot-tested) | \`--filter @we/tokens test\` |
| Foreign element | a package in \`app-shell/package.json\` | its library's docs | seed \`elements\` + \`--filter @we/app-shell generate-elements\` | \`validate:schemas\`, then \`generate-context\` |
| Primitive | \`design-system/3-primitives/src/primitives/\` | its \`CONVENTIONS.md\` | — (CEM generated by its build) | \`--filter @we/primitives test\`, then \`generate-context\` |
| Component | \`design-system/4-components/src/components/\` | \`design-system/CONVENTIONS.md\` | \`componentRegistry.tsx\` | \`--filter @we/components test\`, then \`generate-context\` |
| Block type | \`block-system/shared/\` + \`frameworks/solid/\` | \`block-system/CONVENTIONS.md\` | \`registerBlock()\` in \`core-blocks.ts\` | \`--filter @we/block-shared test\` |
| Expression function | \`schema-system/expressions/src/functions.ts\` | \`schema-system/CONVENTIONS.md\` ("Adding a function") | \`defineFunction()\` — the registry feeds the validator, the evaluator and the generated context | \`--filter @we/expressions test\`, then \`generate-context\` |
| Store | \`app-shell/src/shared/stores/\` (on the reactivity port) | \`app-shell/CONVENTIONS.md\` | classify in \`templateSurface.ts\` **and** describe in \`fragments/stores.ts\` — both fail the build if you don't | \`--filter @we/app-shell test\`, then \`generate-context\` |
| Entity | \`entities/src/manifest/\` | \`entities/CONVENTIONS.md\` + \`docs/architecture/relations.md\` | \`--filter @we/entities generate:types\` **and** \`--filter @we/backend-ad4m generate:classes\` | \`--filter @we/backend-ad4m test\` |
| Feature module | \`module-system/<id>/\` (or any package exporting \`createModule\`) | \`docs/guides/writing-a-module.md\`, then \`module-system/shared/src/module.ts\` | seed \`modules\` — the registry is generated from it by \`--filter @we/app-shell generate-modules\` | \`--filter @we/module-shared test\`, \`validate:schemas\`, then \`generate-context\` |
| Graph plugin | \`graph-system/expanders/src/\`, \`layouts/src/\` | \`graph-system/CONVENTIONS.md\` | package index **and** \`GRAPH_PLUGIN_CATALOG\` in \`module-system/graph/src/catalog.ts\` | \`--filter @we/graph-core test\`, then \`generate-context\` |
| Globe layer | \`module-system/globe/layers/src/\` | its \`README.md\` / \`EXAMPLES.md\` | export from \`index.ts\`, \`layerKinds\` in \`module-system/globe/module/src/layers.ts\`, \`maplibreLayerKinds\` in \`module-system/globe/layers/src/maplibre/index.ts\` **and** \`GLOBE_LAYER_CATALOG\` in \`module-system/globe/module/src/catalog.ts\` | \`--filter @we/app-shell test\` (\`globeModule\`), then \`generate-context\` |
| Bundle | \`bundles/<id>.bundle.json\` | \`docs/architecture/apps-as-data.md\` | seed \`bundles\` + \`--filter @we/app-shell generate-bundles\` to build one in; or installed from a file in Settings | \`pnpm validate:seed\`, \`--filter @we/app-shell test\` (\`realBundles\`) |
| Seed | \`we-seed.json\` | \`docs/getting-started/seed-system.md\` | — | \`pnpm validate:seed\` |
| Backend adapter | \`backend-system/<name>/\` | \`backend-system/shared/README.md\` | entity proxy registry | \`describeBackendConformance\` from \`@we/backend-conformance\` |
| Platform host | \`apps/<name>/\` | — | — | \`--filter <app> build\` |

Widgets (\`design-system/5-widgets\`) are a surface too, and are **currently empty by design**: the one
widget there was retired once template-kit's rail fragments replaced it, and feature widgets live
with their module family. Treat that as a strong prior that what you have is a fragment or a module.

**A store member is public API, and classifying it is a security decision.** Every member is
reachable from any template through an expression or \`$invoke\`, so name it for template authors and treat removal
as breaking. Before \`templateSurface.ts\` existed, all 388 members were in the bag a template rendered
against — including \`weApp.runtime.trustAgent\` and the settings holding the API key — so a template
that merely *painted* could trust an attacker's DID. Put a new member in the narrowest group that
works. Then decide whether another host should provide it: if so it joins a host contract
(\`contracts/contracts.ts\` in \`@we/schema-shared\`, with the same group, and the build regenerates
\`docs/spec/host-contracts/\`) and \`CONTRACT_HOMES\` in \`templateSurface.ts\` names the store holding it —
templates then write it under the contract's namespace (\`navigation.params\`), and it leaves its
store's name in the bag; if not it joins one of WE's own app contracts (\`WE_APP_HOMES\`), and templates
write it as \`weApp.<area>.<member>\`, which ties them to WE. A member whose job a \`$query\`, \`record.*\` or a declared operation already does is not
added at all.

**The graph catalog entry is not bookkeeping.** Props tell an author that \`layout.type\` is a string;
nothing in a prop list says which strings exist, so a plugin nobody can name might as well not be
registered. The globe was the cautionary case — a good layer protocol, no catalog of layer names in
the generated context, and so no LLM could author a globe template until it got one.

### Distribution — what is real

**Templates, themes and whole apps install at runtime**, from a stranger, through a real trust boundary:
\`templateSurface.ts\` allowlists what a template may name (grouped into capabilities written in the
words a person reads at install time; anything not granted is *absent* rather than blocked, leaving
no error channel to probe), and \`templateAcceptance.ts\` refuses structurally broken schemas outright
while admitting-and-reporting references past the tier.

**Every other surface ships by merging into this repo.** Feature modules are bundled rather than
dynamically loaded, and the reason is trust, not reactivity: \`createStore(deps)\` already injects the
reactive primitives, but a store factory is arbitrary code with the host's ports, and the capability
model covers what a schema may *name*, not what code may *do*.

Four surfaces (templates, themes, views, and bundles, which are apps composed of the first three plus
record types) have an out-of-repo path. Do not describe the
marketplace as though it covers the rest. \`docs/architecture/module-marketplace.md\` places every
surface on a **distribution ladder** — pure data, declared data + fragments, sandboxed embed,
host-provided capability kernels, code — and says which rung each can reach. Nothing \`import()\`s a
bundle from an expression, at any rung; a contribution that needs code merges here.

The long-form guide — reference example per surface, the reasoning, the full distribution status —
is \`docs/contributing/surfaces.md\`. \`CONTRIBUTING.md\` covers the workflow.
`;
