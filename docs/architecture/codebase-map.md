# Codebase map

For somebody about to change WE's code: what each directory holds, which way the dependencies run, and
how the main systems work. Getting it running is
[Developer Setup](../getting-started/developer-setup.md); which slot a contribution belongs in is
[Contribution Surfaces](../contributing/surfaces.md).

## Contents

- [The stack WE sits in](#the-stack-we-sits-in)
- [What is where](#what-is-where)
- [Which way dependencies run](#which-way-dependencies-run)
- [AD4M runtime & data model](#ad4m-runtime--data-model)
- [Schema render pipeline](#schema-render-pipeline)
- [Framework-agnosticism strategy](#framework-agnosticism-strategy)
- [Theming](#theming)
- [Graph system](#graph-system)
- [Visualisation system](#visualisation-system)
- [The two fragment kits](#the-two-fragment-kits)
- [Block & editor system](#block--editor-system)
- [Seeds and bundles](#seeds-and-bundles)
- [Checking a change](#checking-a-change)

---

## The stack WE sits in

WE is the UI layer of a three-part stack for distributed collective intelligence:

1. **WE** — composable design system + module marketplace (what users see and interact with).
2. **AD4M** — ontological layer for data, meaning, and agent coordination (how data flows/connects).
3. **Holochain** — trust, validation, and sync (how agreements are enforced, how peers sync).

People contribute pieces rather than whole apps, at every level: design tokens, primitives,
components, templates (whole interfaces), views (one section of one, see [views.md](views.md)),
blocks, themes, template fragments ([template-fragments.md](template-fragments.md)) and feature
modules (call, notes, transcribe, globe, graph). Those that are data (templates, views, parts, themes,
apps, kinds of record, flows) are shared through the marketplace; those that are code are merged here
or named by a deployment's seed. [Distribution](module-marketplace.md) says which is which.

A finished app is a **bundle** ([apps-as-data.md](apps-as-data.md)); a **seed** says which bundles
and modules a deployment ships. See [VISION.md](../../VISION.md) for the full rationale.

## What is where

One row per directory. The package-by-package table is in
[`packages/AGENTS.md`](../../packages/AGENTS.md).

| Directory                                        | What it holds                                                                                       | Read next                                                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `apps/we-web`                                    | The browser app, whose build the phone app also ships                                               | [README](../../apps/we-web/README.md)                                                                |
| `apps/we-electron`                               | The supported desktop app                                                                           | [README](../../apps/we-electron/README.md)                                                           |
| `apps/we-tauri`                                  | A second desktop app: maintained, but not fully tested or offered to users                          | [README](../../apps/we-tauri/README.md)                                                              |
| `apps/we-mobile`                                 | The phone app, the web build in a Capacitor shell                                                   | [README](../../apps/we-mobile/README.md)                                                             |
| `apps/we-preview`                                | The whole app over an in-memory backend, for looking at a change without a node                     | [README](../../apps/we-preview/README.md)                                                            |
| `apps/playgrounds`                               | Small standalone pages for trying or measuring one thing                                            |                                                                                                      |
| `packages/app-shell`                             | The application: stores, boot, registries, what a template may reach                                | [README](../../packages/app-shell/README.md), [conventions](../../packages/app-shell/CONVENTIONS.md) |
| `packages/design-system`                         | Tokens, themes, primitives, components, widgets, and drag                                           | [README](../../packages/design-system/README.md), [theming](theming.md)                              |
| `packages/schema-system`                         | The template format, its expressions, validation and the Solid renderer                             | [README](../../packages/schema-system/README.md)                                                     |
| `packages/templates`                             | The templates, views, parts and bundles WE ships, and the kit they are written with                 | [README](../../packages/templates/README.md), [fragments](template-fragments.md)                     |
| `packages/editor`                                | The visual template editor                                                                          | [README](../../packages/editor/README.md)                                                            |
| `packages/block-system`                          | Composed content: its model, the composer and the renderer                                          | [README](../../packages/block-system/README.md)                                                      |
| `packages/module-system`                         | The module contract, and the feature modules                                                        | [README](../../packages/module-system/README.md), [writing a module](../guides/writing-a-module.md)  |
| `packages/graph-system`                          | The graph engine                                                                                    | [README](../../packages/graph-system/README.md)                                                      |
| `packages/vis-system`                            | The chart engine                                                                                    | [visualisation](visualisation.md)                                                                    |
| `packages/entities`                              | The kinds of record WE defines, and the operations that write them                                  | [README](../../packages/entities/README.md), [conventions](../../packages/entities/CONVENTIONS.md)   |
| `packages/backend-system`                        | The backend contract, the AD4M and in-memory backends, and the suite both run                       | [README](../../packages/backend-system/README.md)                                                    |
| `packages/query`                                 | The query language, depending on nothing                                                            | [README](../../packages/query/README.md)                                                             |
| `packages/reactivity-system`                     | The reactivity port stores are written against, and Solid's implementation                          | [README](../../packages/reactivity-system/shared/README.md)                                          |
| `packages/agent-tools`                           | The tools an AI agent works WE with, and the assistant built on them                                | [README](../../packages/agent-tools/README.md), [agents](agents.md)                                  |
| `packages/ai-context`                            | Generates the `AGENTS.md` files and the schema reference                                            | [README](../../packages/ai-context/README.md)                                                        |
| `packages/clock`, `packages/calendar`            | The moment being looked at, and calendar systems as data                                            | [time and calendars](time-and-calendars.md)                                                          |
| `packages/optimism`, `packages/history`          | A write drawn before it has come back, and undo                                                     |                                                                                                      |
| `packages/identity-window`                       | The window the desktop apps ask identity questions in, and the screens the phone app shares with it |                                                                                                      |
| `packages/e2e`                                   | What the end-to-end tests stand on                                                                  | [end-to-end tests](../testing/e2e.md)                                                                |
| `packages/brand`, `packages/csp`, `packages/cli` | The mark and its icons, the content security policy, and command-line tools                         |                                                                                                      |

## Which way dependencies run

An arrow means "depends on":

```
app-shell ──▶ templates ──▶ template-kit ──▶ schema-kit ──▶ schema-shared ──▶ backend-shared ──▶ query
app-shell ──▶ modules ──▶ module-shared ──▶ schema-shared, entities, backend-shared

backend-ad4m, backend-inmemory ──▶ backend-shared, entities, query
```

A template or a module never imports the shell. The rules, and who may import `@coasys/*`, are in
[Package Conventions](package-conventions.md#dependency-direction).

## AD4M runtime & data model

WE's data layer is [AD4M](https://ad4m.dev): agent-centric, local-first, peer-to-peer.

- **Agent / DID** — user identity; `sessionStore.me.did` (prefer the `$me` token in schemas).
- **Perspective / dataset** — a local knowledge graph (links/triples). The codebase says
  **dataset** at the contract layer (`DatasetStore`, `currentDataset`) and perspective at the AD4M
  layer; every Space is backed by one. `currentDataset` = the active dataset;
  `weApp.spaces.rootDataset` = we-root, the app's configuration (AgentSettings, Template,
  installed templates/themes); `weApp.spaces.personalDataset` = we-personal, the agent's own things
  (notes, the Pocket) with the ordinary space schema. Both chrome tier. See
  `packages/app-shell/src/shared/systemDatasets.ts`.
- **Neighbourhood** — a _shared_ perspective, synced peer-to-peer via Holochain. A shared Space is
  a neighbourhood.
- **SDNA (Social DNA)** — SHACL schemas installed into a perspective defining its data model. WE's
  models are SDNA-typed. `weApp.spaces.initializeAsWeSpace` installs WE's Space SDNA into a
  foreign/joined perspective (e.g. one synced in from Flux) so WE can read/write it.
- **Expression / Language** — content addressed by a URL, stored/retrieved via a Language plugin
  (e.g. image uploads → FILE_STORAGE_LANGUAGE, the alias `file-storage` that every AD4M universe resolves to its own file storage language → an expression URL published to a perspective).
- **Model (Ad4mModel)** — WE's ORM over perspective links (`Space.create`, `findAll`, `findOne`,
  `include`, relation accessors). CRUD conventions are in the generated **Developer Patterns**
  section; model authoring rules are in `packages/entities/CONVENTIONS.md`.

The Solid app (`@we/app-shell`) reaches AD4M through the **backend contract** rather than
directly: `@we/backend-shared` declares the ports (`DataSource` + `QueryAdapter`, ephemeral,
presence, transcription, model manifest), `@we/backend-ad4m` implements them against the executor,
and `@we/backend-inmemory` is the reference implementation the boot tests run against. The query
language the ports speak (the IR and its compiler, `QueryAdapter` and its planning, routing, live
queries) is `@we/query`, which has no dependencies so a graph seed or a store can describe a read
without the backend contract, and is imported from there by everything that speaks it.
`@we/backend-conformance` holds one suite of the contract's behaviour that every backend runs: the
in-memory one in its ordinary tests, the AD4M one against a real executor (`test:live`).
Stores (`sessionStore`, `datasetStore`, `spaceStore`, …) sit above the ports and expose reactive
state to schemas. Only a few places may import `@coasys/*`: see
[Package Conventions](package-conventions.md#who-may-import-coasys).

The stores are in `app-shell/src/shared/stores/`, every one written against the reactivity port, and
`composeStores` (`shared/composeStores.ts`, called by `BootController`) composes them once, each given
the stores it reads. The largest are an interface and a composition over parts, one part per job, in a
directory of the same name; a template still reads one store. How to write one is "Stores" in
[`app-shell/CONVENTIONS.md`](../../packages/app-shell/CONVENTIONS.md#stores).
What every safety prompt is waiting on is held once, by the host's prompts (`stores/prompts.ts`). Components reach them with
`useStore` (`frameworks/solid/stores/`, the only Solid piece). The pure algorithms a second host has
to agree with — board arrangement, tree ranks, connection keys, the dock layout, block flattening —
are kernels with recorded vectors (`app-shell/src/shared/kernels/`, `flattenBlocks` in
`@we/block-shared`); "Kernels" in `package-conventions.md` lists them.

## Schema render pipeline

A **Template** is a JSON schema (a tree of nodes). Rendering:

1. Each node has `type`, `props`, `children`, and optional `routes` / `slots` / `$localState` /
   `$queries`.
2. Props resolve through the shared dispatcher (`@we/schema-shared` → `propResolvers/dispatcher.ts`).
   Expressions (`{ $: '…' }`) and handler/query tokens (`$invoke`, `$query`, …) become plain values or
   **reactive accessors** via a framework-injected `memo`; `markReactive()` tags accessors.
3. The renderer (`@we/schema-solid`) looks up `type` in the `ComponentRegistry`: a custom-element
   tag string for `@we/primitives`, a framework component for `@we/components` / `@we/widgets`.
4. It mounts the node, binds accessors as reactive props, wires custom events, and recurses. Block
   `$`-types (`$each`, `$if`, `$single`, `$animate`, `$routes`) map to Solid control flow
   (`<For>` / `<Show>` / `<Dynamic>` / router outlet).

The full authoring surface (operators, components, tokens, models, stores) is documented in the
generated schema reference (see the reference index in the root `AGENTS.md`).

## Framework-agnosticism strategy

The seam is drawn so framework choice is isolated to thin adapters:

- **Tokens, themes, primitives** — framework-neutral by construction (CSS vars; Lit web components).
- **`@we/reactivity`** — the one `ReactivityPort` (signal, memo, effect, untrack, batch, root,
  onCleanup) that the prop resolvers, module stores and host stores take, with the three timing
  guarantees a store may rely on. `@we/reactivity-solid` is Solid's implementation; a test-only one
  in `@we/reactivity/testing` is what store tests also run under.
- **`@we/schema-shared`** — all schema semantics, taking the port's `memo`, plus `markReactive`.
  Nothing framework-specific leaks in.
- **`@we/schema-solid`** — a thin renderer that hands the resolvers the Solid port's `memo` and maps
  control flow. A React/Vue/Svelte adapter is a new package of the same shape.
- **`@we/components` / `@we/widgets`** — currently Solid (`.types.ts` + `.solid.tsx`). Layout
  primitives (Row/Column) stay per-framework on purpose (highest cardinality, pure styling, cheap to
  replicate, worst web-component cost); their DS-props → CSS computation is shared in
  `@we/design-utils`'s neutral core, so each binding is a thin reactive wrapper.

Mixed-framework templates cross the **web-component boundary** (a foreign component is rendered as a
custom element, exactly like a primitive), kept as a deliberate island rather than the default.

## Theming

A theme is settings, not a stylesheet: `@we/tokens` turns them into ramps and roles, `@we/themes`
(`applyThemeVars`) writes and corrects them on a root — the document, a space's content, a node — and
the primitives read their family, their type role and their own component keys. Three registries
generate the vocabulary: colour families, theme settings, and components. How it fits together,
where a theme reaches, how to extend it and what it deliberately cannot do is
[`theming.md`](theming.md); writing one is `packages/design-system/2-themes/THEME_AUTHORING.md`.

## Graph system

`packages/graph-system/` is the graph engine behind `GraphView`: `@we/graph-protocol` (the
expander/layout/behaviour contracts and address scheme), `@we/graph-core` (the neutral engine —
store, spatial index, camera, expansion state, pointer behaviours), `@we/graph-expanders` and
`@we/graph-layouts` (first-party plugins), and `@we/graph-solid` (the Solid adapter). Its data
binding into the app lives at `packages/app-shell/src/frameworks/solid/components/GraphHost.tsx`, and
its reads go through `createGraphDataHost` (`app-shell/src/shared/graphDataHost.ts`), routed to the
backend like any `$query`.
See `packages/graph-system/README.md` for the decisions worth knowing before changing anything.

## Visualisation system

`packages/vis-system/` is the chart engine behind `VisChart`: `@we/vis-core` (the spec grammar, scales
and the layout to a neutral scene) and `@we/vis-solid` (the SVG/canvas renderer). The Charts module,
`@we/module-vis`, contributes the component, its catalogue and parts. See
[`visualisation.md`](visualisation.md).

## The two fragment kits

Reusable template fragments — authoring-time helpers that expand to plain schema nodes — live in
**two** packages, split by whether the fragment names a store.

- **`@we/schema-kit`** is the portable tier: `cardShell`, `emptyState`, `confirmModal`, `formModal`,
  `railShell`. It names no store, which `portable.test.ts` enforces by reading the source,
  so a fragment here works on any deployment whose renderer registers the same components.
- **`@we/template-kit`** is the same idea for fragments that read WE's own stores —
  `marketplaceList`, `installedList`, `agentByline`. It re-exports the portable kit, so a caller
  importing from `@we/template-kit` gets both and does not have to know which tier a fragment is in.

What belongs in a kit, the extraction threshold, and the options-object API are documented in
`packages/templates/kit/CONVENTIONS.md` — it governs both; the direction of travel is
`template-fragments.md` in this directory.

## Block & editor system

`@we/block-shared` holds the **content model** and persistence; `@we/block-solid` holds the
composer (ProseMirror), the renderer and every block's display/input components. Blocks
(TextBlock, ImageBlock, EmbedBlock, CodeBlock, …) are models composed into posts.

**The content model** (`block-shared/src/content.ts`). A composition is an ordered list of blocks.
A text block is one canonical `text` string plus standoff `marks` — `{ start, end, type, …data }`
ranges over it in Unicode code points — with `style`, `listItem` and `level` for its role; every
other block is a typed record whose `_type` is its registry key; a collection holds a nested
composition. It is Portable Text with WE extensions: `toPortableText` derives spans and markDefs
beside the canonical fields. Content is data, never evaluated.

**Where the truth is.** The models are canonical — one per block, linked through `children`.
`CollectionBlock.editorState` is a cache: the Portable Text projection of those models, written on
every save because reading a post is one file read rather than a hydration per block, and
regenerable from the models (`loadBlocks`). Nothing is rewritten in place.

**Save.** The composer writes the post itself (`saveComposition`, with what the host lends it as
`BlockHostProvider`'s `writes`): the template says only what it is and where it goes (`kind`,
`container` / `respondsTo`, or `post` for an edit). A new post: `planPost` uploads file assets, plans
each block's id, encodes the blob, the `textContent` search index and the mentions, and the composer
runs `core.createPost`, which writes the root, its blocks and the `we://mention` edges as one
operation. An edit: `preparePostEdit` reads the blocks stored now and the kernel `planPostEdit` works
out what changed, what is new, the order and what the author took out — against `base`, the keys of
the blocks that were loaded, so a block another agent added mid-edit is kept — and `core.updatePost`
writes it as one. An edit of a block the person may not edit is left out, and they are told. It
refuses any collection whose `mode` is not `document`.

**The editor** (`block-solid/src/editor/`). One ProseMirror document per composition, the schema
built from the block registry: text containers are textblocks, registered blocks are atoms with
their fields in a `props` attr (rendered by a Solid root per node view), a collection is a node with
nested content, a mention is an inline atom, the decorators and links are marks. Every block node
carries its model id. Lists are flat items with `listType`/`level` attrs. The chrome — handles,
drag-and-drop, hover/focus decorations, placeholders, slash menu, input rules, the @mention
typeahead, the selection toolbar — is plugins and Solid overlays.

**The renderer** walks the content and serialises text blocks through the same schema's `toDOM`,
so it and the composer cannot draw different DOM (`tests/renderParity.test.tsx`), and no editor is
instantiated to show a post.

## Seeds and bundles

Every deployment starts from a **seed file** (`we-seed.json`): which modules, templates, views and
bundles to ship, which theme, and the platform settings. White-labelling WE is a matter of swapping
the seed. Its sections, and how to check one, are in
[The Seed System](../getting-started/seed-system.md).

A **bundle** is a whole app as JSON: the app around every space, its templates and sections, a theme,
and the kinds of record it is about. A seed can build bundles in, and a person can install one from a
file or the marketplace. See [Apps as data](apps-as-data.md).

## Checking a change

Commands to run and build each app are in
[Developer Setup](../getting-started/developer-setup.md). To check a change:

- **Unit tests** sit in each package: `pnpm --filter <package> test`, or `pnpm test` for all of them.
  Store tests run without a DOM, under several reactivity engines.
- **Types and lint**: `pnpm typecheck` and `pnpm lint`.
- **Template schemas**: `pnpm validate:schemas`.
- **On screen, without a node**: `pnpm --filter @we/app-preview dev` runs the whole app over the
  in-memory backend.
- **Layout in a real browser, the backend contract against a real executor, and whole journeys**:
  [End-to-end tests](../testing/e2e.md).
- **Generated agent context**: `pnpm --filter @we/ai-context generate-context` rebuilds the
  `AGENTS.md` files after a change to what they describe.
