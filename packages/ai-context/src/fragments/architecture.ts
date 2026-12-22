/**
 * Architecture orientation fragments.
 *
 * Like dev-patterns, these are written to agent files and intentionally EXCLUDED from the in-app AI
 * context (schemaContext.ts) — an AI editing JSON templates doesn't need the codebase's
 * project/runtime/package internals.
 *
 * `architecture` is what an agent needs BEFORE working on the codebase (as opposed to authoring
 * schemas), so it is in the root AGENTS.md: what WE is, what it runs on (AD4M) and the core product
 * concepts. `packageArchitecture` is how the packages layer and how a schema becomes DOM, written to
 * packages/AGENTS.md. Keep both concise — a map, not a manual. Deep dives belong in
 * docs/architecture/codebase-map.md.
 *
 * Hand-authored (narrative, slow-changing, not derivable from code). When the
 * product model, runtime, package roles, or render pipeline change, update by hand.
 */

export const architecture = `
## Architecture Orientation (codebase work — not for JSON schema authoring)

### What WE is

WE is **social infrastructure that lets communities own their data and shape their own tools** —
the interface layer of a three-part stack: **WE** (design system + schema-driven UI + module
marketplace) on **AD4M** (data, meaning, agent coordination) on **Holochain** (trust/sync).

The core move: **the app is not the unit.** An experience is not compiled code — it's a
**template**: a JSON schema rendered live against a component registry. Because a template is
data rather than code, it is inspectable, forkable, safe to share from untrusted sources, and
editable by AI in place. Data lives separately, in AD4M perspectives the user owns, so changing
the interface never costs you your history.

Contributions form a ladder: most are **templates and themes** (authored in-browser, often
AI-assisted, no code). **Modules** (tokens → primitives → components → widgets, plus
blocks and feature modules) are the developer layer beneath — lower volume, but they raise the
ceiling on what every template above can express. A deployment is described by a **seed file**
(\`we-seed.json\`): which modules to include, how to arrange/theme them, platform settings.
See VISION.md for the full rationale.

### Runtime: built on AD4M

WE's data layer is **AD4M** — an agent-centric, local-first, peer-to-peer meta-ontology.
Data is yours, stored locally and synced P2P (via Holochain) with no central server. The Solid
app (\`@we/app-shell\`, hosted by the web/electron/tauri targets) talks to an **AD4M executor**
(the ad4m runtime, reached with \`@coasys/ad4m\`; the browser signs in to a remote one through
\`@coasys/connect\`, or by its address with an email and password) that holds perspectives and syncs
neighbourhoods. Stores (\`sessionStore\`, \`datasetStore\`, \`spaceStore\`, …) hold the reactive state. A schema names none of them: it reads the
**host contracts** (\`navigation\`, \`spaceSettings\`, …) that the stores are published through.

AD4M is reached through the **backend contract** rather than directly: \`@we/backend-shared\` declares
the ports (\`DataSource\` + \`QueryAdapter\`, ephemeral, presence, transcription, model manifest) and
\`@we/backend-ad4m\` implements them. The renderer, the design system and the module contract never
import \`@coasys/*\` — which is why a template, a component or a feature module can be reasoned about
without knowing what holds the data.

Glossary (these terms pervade stores, models, and \`$query\`/\`perspective\` in schemas):
- **Agent / DID** — a user identity; addressed by a DID (\`me.did\` in a template).
- **Perspective** — a local knowledge graph (links/triples). Each Space is backed by one;
  \`currentDataset\` is the active one, \`weApp.spaces.rootDataset\` holds we-root (the app's
  configuration), and \`weApp.spaces.personalDataset\` holds we-personal (the agent's notes and Pocket).
- **Neighbourhood** — a *shared* perspective, synced peer-to-peer. A shared Space is a neighbourhood.
- **SDNA (Social DNA)** — SHACL schemas installed into a perspective that define its data model.
  WE's models are SDNA-typed; \`initializeAsWeSpace\` installs WE's Space SDNA into a foreign perspective.
- **Expression / Language** — an AD4M content object addressed by a URL, stored/retrieved via a
  Language plugin (e.g. images go through FILE_STORAGE_LANGUAGE, the alias \`file-storage\` that every AD4M universe resolves to its own file storage language → an expression URL).
- **Model (Ad4mModel)** — WE's ORM over perspective links (\`Space.create\`, \`findAll\`, \`include\`, …);
  SDNA/SHACL-typed classes. See Record CRUD Patterns for conventions.

### Core product concepts

- **Space** — a community/context, backed by an AD4M perspective. *Personal* (local) or *shared*
  (a neighbourhood). Has a default template + theme.
- **Template** — a full UI **schema** (the JSON node tree). A Space renders a Template. Installable/shareable.
- **Theme** — token overrides + CSS layered over a template for visual identity. Installable/shareable.
- **Block** — a composable content unit (TextBlock, ImageBlock, EmbedBlock, …) authored via the block
  composer and stored as models. Blocks compose into posts/pages.
- **Signal** — a per-community reaction/vote. A \`SignalType\` (created per space) defines it; \`Signal\`
  instances attach to any \`WeNode\`.
`;

export const packageArchitecture = `
### Package Map

| Package | Dir | Role | Framework coupling |
|---|---|---|---|
| \`@we/tokens\` | design-system/1-tokens | Design tokens (spacing, color, radius, …) as CSS vars / JS | Agnostic |
| \`@we/themes\` | design-system/2-themes | Theme definitions layered over tokens | Agnostic |
| \`@we/primitives\` | design-system/3-primitives | UI primitives (\`we-button\`, \`we-input\`, …) | **Lit web components — agnostic** |
| \`@we/components\` | design-system/4-components | Layout & composite components (Column, Row, Card, …) | Solid (\`.types.ts\` + \`.solid.tsx\`) |
| \`@we/widgets\` | design-system/5-widgets | Empty by design: a feature's widget lives in its module family, and a shape made of data is a fragment | Solid |
| \`@we/design-utils\` | design-system/utils | Shared DS-props → style computation; token resolvers | Neutral core + \`/solid\` binding |
| \`@we/design-types\` | design-system/types | Shared DS prop/type definitions | Agnostic |
| \`@we/schema-kit\` | schema-system/kit | Portable fragments — authoring-time helpers that expand to plain nodes, naming no store | Agnostic |
| \`@we/template-kit\` | templates/kit | The same, for fragments that read WE's own host contracts (\`identity\`, \`spaceSettings\`) | Agnostic |
| \`@we/template-shell\` · \`@we/template-default\` · \`@we/template-views\` | templates/* | WE's shell surfaces, built-in space templates and built-in space views, as data | Agnostic |
| \`@we/template-showcase\` · \`@we/template-cartridges\` · \`@we/template-fixtures\` | templates/* | Example templates, whole apps as data, and sample content for them | Agnostic |
| \`@we/template-conformance\` | schema-system/conformance | Recorded inputs and expected outputs for the template language, which any other renderer must match | Agnostic |
| \`@we/editor\` | packages/editor | Template/theme editing surface, embeddable via \`EditorHost\` | Solid (mount fn at the boundary) |
| \`@we/expressions\` | schema-system/expressions | The expression language: grammar, checker, evaluator and the core function library, with the subset an operation may call (\`CORE_FUNCTIONS\`); depends only on the query language (\`@we/query\`) | **Agnostic** |
| \`@we/schema-shared\` | schema-system/shared | Schema semantics: prop resolvers, validation, indexer, registry types | **Agnostic** |
| \`@we/schema-solid\` | schema-system/frameworks/solid | The schema renderer (walks the tree, mounts components) | Solid (thin adapter) |
| \`@we/query\` | packages/query | The query language: the IR, the flat syntax and its compiler, capability planning, routing (\`routeQuery\`), \`where\` semantics, the reference engine, live queries. No runtime dependencies, so a graph seed or a store can name a read without the backend contract | **Agnostic** |
| \`@we/backend-shared\` | backend-system/shared | The backend contract: \`DataSource\`, model handles, ephemeral, presence & transcription ports, model manifest; speaks \`@we/query\`, re-exports none of it | **Agnostic** |
| \`@we/backend-ad4m\` | backend-system/ad4m | The AD4M adapter: query adapter, ports, agent identity, SDNA install — and the AD4M model classes, generated from @we/entities' manifest (src/entities) | Agnostic |
| \`@we/backend-inmemory\` | backend-system/inmemory | In-memory adapter — the reference implementation, and how stores test without an executor | Agnostic |
| \`@we/backend-conformance\` | backend-system/conformance | One suite of the contract's behaviour every backend runs, with each backend's known gaps listed and run inverted | Agnostic |
| \`@we/module-shared\` | module-system/shared | The feature-module contract — manifest, contributions, kernels, store markers, \`lintModule\` — what a module author installs | Agnostic |
| \`@we/module-testing\` | module-system/testing | Fakes for testing a module store without a host: \`fakeDeps\`, \`fakeRecords\`, \`fakePresence\`, \`buildStore\` | Agnostic |
| \`@we/messages\` | module-system/messages | What a message is and how one is drawn — the line, threads, how a line arrived — shared by the transcript and the Feed, which may not depend on each other | Agnostic |
| \`@we/module-call\` · \`@we/module-capture\` · \`@we/module-feed\` · \`@we/module-flux\` · \`@we/module-globe\` · \`@we/module-graph\` · \`@we/module-live\` · \`@we/module-notes\` · \`@we/module-pocket\` · \`@we/module-polls\` · \`@we/module-transcribe\` · \`@we/module-vis\` | module-system/* | Bundled feature modules — each exports \`createModule(host)\` and the seed's \`modules\` list generates the registry | Agnostic (components injected) |
| \`@we/globe-protocol\` · \`@we/globe-core\` · \`@we/globe-layers\` · \`@we/globe-widget\` | module-system/globe/* | The rest of the globe module's family: the layer contract, the engine-neutral logic, WE's layers and the widgets | Agnostic (Solid only in the widget) |
| \`@we/graph-protocol\` · \`@we/graph-core\` · \`@we/graph-expanders\` · \`@we/graph-layouts\` · \`@we/graph-solid\` | graph-system/* | The graph engine: expander/layout/renderer contracts, the neutral engine, first-party plugins, and the Solid adapter | **Agnostic** (Solid only in the adapter) |
| \`@we/vis-core\` · \`@we/vis-solid\` | vis-system/* | The chart engine: a declarative spec laid out to a neutral scene, and its Solid renderer | **Agnostic** (Solid only in the adapter) |
| \`@we/block-shared\` | block-system/shared | Block content types + serialization | Agnostic |
| \`@we/block-solid\` | block-system/frameworks/solid | The block composer, renderer and block displays | Solid |
| \`@we/reactivity\` · \`@we/reactivity-solid\` | reactivity-system/* | The reactivity port every store, module store and the prop resolvers take (signal, memo, effect, untrack, batch, root, onCleanup), its three timing guarantees, a second implementation for tests, and Solid's implementation | **Agnostic** (Solid only in \`-solid\`) |
| \`@we/optimism\` | packages/optimism | A write drawn before it has been seen come back — hold, baseline, settle, and when to stop believing it | Agnostic |
| \`@we/clock\` | packages/clock | A moment being looked at, the playback that moves it and the range in view — clocks by name, so a globe, a scrubber, a timeline and a module follow the same one | Agnostic |
| \`@we/calendar\` | packages/calendar | Calendar systems as data: a community's own units of time as a JSON document — where a moment falls, the boundaries over a range, the words for each | Agnostic |
| \`@we/history\` | packages/history | Undo as a stack of this agent's own inverse writes, replayed **forwards** — the only shape that is safe on shared, last-write-wins data | Agnostic (signal injected) |
| \`@we/drag\` | design-system/drag | The drag session and its payload — references, never DOM — plus the ghost, the zone registry and the press-to-drag threshold | Agnostic |
| \`@we/entities\` | packages/entities | WE's domain models: the authored neutral manifest (src/manifest, the source of truth), the neutral type contract, and the entity proxies backends register into | **Agnostic** |
| \`@we/app-shell\` | packages/app-shell | App shell, stores, registries, built-in template schemas | Solid |
| \`@coasys/identity-portal\` | packages/identity-portal | The identity screens (make an identity, add, unlink or revoke a device, link a browser) over an \`IdentityTransport\`; each desktop app supplies the transport to its custody service (ad4m's \`ad4m-custody\`), and the phone app its own; Coasys ID on coasys.id (\`apps/identity-site\`) has screens of its own | Vanilla DOM |
| \`@we/brand\` | packages/brand | WE's mark, and the generator that makes every app icon from it | Build tool |
| \`@we/csp\` | packages/csp | The Content-Security-Policy every host serves | Agnostic |
| \`@we/cli\` | packages/cli | The build and repository command-line tools | Build tool |
| \`@we/ai-context\` | packages/ai-context | Generates the AGENTS.md files and the in-app schema reference from code + fragments | Build tool |
| \`@we/e2e\` | packages/e2e | What every live test shares: a fresh multi-user executor and its accounts, a build served under the production CSP, Chrome, waits and failure artifacts (docs/testing/e2e.md) | Test tool |
| \`@we/agent-tools\` | packages/agent-tools | What a model can do with WE: templates and themes as tools for any host, a space's records and WE's conventions for a conversation WE runs itself, and a single-file bundle for agent hosts | **Agnostic** |

Apps (\`apps/we-web\`, \`apps/we-electron\`, \`apps/we-tauri\`) are thin hosts over \`@we/app-shell\`.
Each supplies two things: a \`PlatformAdapter\` (where am I running) and a \`BackendConnector\`
(how do I reach the data layer). The adapter is also the stores' \`PlatformPort\` — storage, the
address, the window and the document, and their timers, clocks and ids, which they reach through
\`platform\` rather than the browser's or the runtime's globals; a browser host spreads
\`createBrowserPlatform()\` into it.
A host boots with no backend at all: \`BaseBoot\` draws the seed's \`base\` template (first run, where
to connect, offline) against \`baseStore\` alone, then mounts \`App\` in the same page with the
connector for the place chosen. A \`BaseHost\` says, per device, where the identity is and what can be
connected to: the web app's platform layer has the browser's and the phone's, and the desktop entries
use the shell's \`desktopBaseHost\`. No app imports another app. See "Before a session" in
docs/architecture/apps-as-data.md.
The phone app (\`apps/we-mobile\`, Capacitor, \`org.coasys.app\`) is not a fourth host: it ships
\`apps/we-web\`'s build for the Coasys seed unchanged inside a native WebView, with only a page of its own for a WebView too
old to run WE (\`android.minWebViewVersion\`). Its README says how to build it and where the floor came from.
\`apps/identity-site\` (\`@we/identity-site\`) is not a host either: it is the static site behind coasys.id, the Connect
frame an app embeds to sign a person in with one of their own devices. It has no backend and runs no schema; it
verifies the identity's key log and private record with \`@coasys/identity-wasm\` and is deployed by its own tag.

\`apps/we-preview\` runs WE over the in-memory backend, for screenshots and tests.

**Dependency direction** (an arrow means "depends on"):

- \`app-shell → templates → template-kit → schema-kit → schema-shared → backend-shared → query\`
- \`app-shell → modules → module-shared → schema-shared, entities, backend-shared\`; modules also use \`schema-kit\`
- \`backend-ad4m, backend-inmemory → backend-shared, entities, query\`

Dependencies point inward toward the contract packages. A template or a module never imports the
shell, and no module imports another. Who may import \`@coasys/*\` is in
\`docs/architecture/package-conventions.md\`.

### The Three Seams (why the layering holds)

1. **Primitives are the framework-neutral currency.** \`@we/primitives\` are Lit web components, so
   they render as plain custom-element tag strings in any framework. The schema renderer sets their
   props/events generically — no per-framework wrapper is needed for the render path. (Typed
   per-framework *declarations* are generated from the Custom Elements Manifest for hand-authored
   code — a DX layer, not a runtime one.)

2. **Schema semantics live in \`@we/schema-shared\`, parameterized by a reactivity port.** All token
   resolution (\`{ $ }\` expressions, \`$invoke\`, \`$query\`, \`$setLocal\`, …) is in \`propResolvers/\`.
   \`resolveProp(value, stores, context, memo)\` takes the host's \`ReactivityPort\` memo
   (\`@we/reactivity\`), and \`markReactive()\` (from \`@we/expressions\`, whose evaluator reads the tag) tags accessors so a renderer
   knows a prop is reactive. The entire schema engine AND its reactivity wiring are framework-neutral;
   a framework only injects its implementation of the port.

3. **The renderer is a thin per-framework adapter over a component registry.** \`@we/schema-solid\`
   walks the schema tree, resolves props with the Solid port's \`memo\` (\`@we/reactivity-solid\`), maps
   \`$each\`/\`$if\`/\`$routes\` onto \`<For>\`/\`<Show>\`/\`<Dynamic>\`, and mounts each node — a tag string
   for primitives, a registered component for layer-4/5. Adding a framework = a new adapter of this
   shape, NOT re-implementing the semantics.

### Render Pipeline (schema JSON → DOM)

1. A schema node has \`type\` (component/tag name), \`props\`, \`children\`, optional
   \`routes\`/\`slots\`/\`$localState\`/\`$queries\`.
2. Props are resolved by the shared dispatcher (\`propResolvers/dispatcher.ts\`): token objects
   (\`{ $ }\` expressions, \`$query\`, handlers) become values or reactive accessors via the injected \`memo\`;
   event-handler arrays resolve lazily at call time.
3. The renderer looks up \`type\` in the \`ComponentRegistry\` — a custom-element tag for
   \`@we/primitives\`, a framework component for \`@we/components\`/\`@we/widgets\`.
4. It mounts the node, binds resolved accessors as reactive props, wires custom events, and recurses
   into children. Block-level \`$\`-types (\`$each\`, \`$if\`, \`$single\`, \`$animate\`, \`$routes\`) map to the
   framework's control-flow primitives.

### Where to look

- How the code fits together, one concept per page, and what each WE term means →
  \`mental-models/README.md\` and \`mental-models/GLOSSARY.md\`.
- How a theme becomes CSS, where it reaches, and how to extend it → \`docs/architecture/theming.md\`;
  writing one → \`packages/design-system/2-themes/THEME_AUTHORING.md\`.
- Change how a token/operator resolves → \`packages/schema-system/shared/src/propResolvers/\`.
- Change tree-walking / mounting / control flow → \`packages/schema-system/frameworks/solid/src/\`.
- Add/adjust a primitive → \`packages/design-system/3-primitives/src/\` (Lit).
- Add/adjust a layout/composite component → \`packages/design-system/4-components/src/\` (Solid).
- DS-props → CSS logic (shared) → \`packages/design-system/utils/src/index.ts\`; Solid binding → \`.../src/solid/index.ts\`.
- Stores → \`packages/app-shell/src/shared/stores/\`, all on the reactivity and platform ports; SpaceStore, ShellStore,
  LayoutStore, PolicyStore, RecordStore, TemplateStore and RuntimeStore are compositions over one part per job in \`stores/space/\`, \`stores/shell/\`, \`stores/layout/\`, \`stores/policy/\`, \`stores/records/\`, \`stores/template/\`, \`stores/runtime/\`;
  WorkflowStore is composed over \`stores/workflow/\` (one watch per workflow, and the task-state workflow), and
  InterpretationStore over \`stores/interpretation/\` (what a space extracts, and the extraction runtime).
  Composed once by \`composeStores\` (\`shared/composeStores.ts\`, which \`BootController\` calls); components reach them with \`useStore\` (the Solid binding,
  \`frameworks/solid/stores/\`).
- Pure algorithms another host must agree with (board arrangement, tree ranks, connection keys, dock layout,
  vocabulary order, record catalog, workflow lanes, task status writes, unread containers, space order) → \`packages/app-shell/src/shared/kernels/\`, each with recorded vectors; block flattening and
  planning an edit of a post are \`flattenBlocks\` and \`planPostEdit\` in \`@we/block-shared\`.
- App shell / registries → \`packages/app-shell/src/\`.
- Built-in templates (data) → \`packages/templates/\`.
- The editing surface → \`packages/editor/src/\`.
- The query language (IR, compiler, planning, routing, live queries) → \`packages/query/src/\`.
- The backend contract (ports, model handles) → \`packages/backend-system/shared/src/\`.
- AD4M wiring (query adapter, SDNA install, agent identity) → \`packages/backend-system/ad4m/src/\`.
- The feature-module contract → \`packages/module-system/shared/src/module.ts\`; a module → \`packages/module-system/<id>/\`.
- Data models (Space, blocks) → \`packages/entities/src/\` (see packages/entities/CONVENTIONS.md).
- A space's views → \`packages/templates/views/\`; how they resolve →
  \`packages/app-shell/src/shared/viewResolution.ts\` (see docs/architecture/views.md).
- Graph engine (expanders, layouts, expansion state) → \`packages/graph-system/\` (see its README);
  its data binding lives at \`packages/app-shell/src/frameworks/solid/components/GraphHost.tsx\`, and its reads go
  through \`createGraphDataHost\`, routed to the backend like any \`$query\`.
- App chrome and module panels (the sidebar, the module rail, floating vs displacing, who moves for
  whom) → \`packages/app-shell/src/shared/kernels/dockLayout.ts\` (see docs/architecture/chrome-and-panels.md).
- A whole app as data — a bundle's format, building one into a deployment, installing one from a
  file, and which of its pieces belong to a person and which to a space → docs/architecture/apps-as-data.md.
- What no template may replace — the password field, the safety prompts, safe mode — and the one
  place each is enforced → docs/architecture/protected-pieces.md. Read it before touching the boot
  screen, a confirmation the host raises, or how a template becomes the live one.
- What a language model can do with WE — which rules are WE's to ship as tools and which are the
  backend's, where a new template or theme goes, and who runs the conversation →
  docs/architecture/agents.md; the tools themselves → \`packages/agent-tools/\`.

**Where a new thing goes** — module or host store, panel or fragment, who decides placement, and how
two capabilities cooperate without depending on each other — is
docs/architecture/capabilities-and-surfaces.md. Read it before adding a module, a panel or a store:
it is four rules, and half of it is the shapes that are refused on purpose.

For deeper detail (data sync/persistence, block & editor internals, the local dev/test loop),
see docs/architecture/codebase-map.md.
For how reusable template fragments work and where they are going, see
docs/architecture/template-fragments.md.

**A template is one of three things.** A *space template* owns a space's chrome, arrangement and
route table; a *view* is one swappable part inside one; an *app* is WE's own chrome around every space — the
sidebar and the module rail placed as host parts (\`{ type: '$part', props: { id: 'host.sidebar' } }\`)
beside nodes of its own, with the bands that chrome holds declared in \`meta.frame\` (and how its
window edges frame the panels docked there in \`meta.edges\`). An app is
chosen by the agent, never applied as a space's template, and only an app may place a host part.
\`meta.role\` says which (\`'space'\`, \`'view'\`, \`'app'\`), and absent means a space template. A space
template marks where its views go with \`{ path: '$views' }\` and the host expands that per space, from
\`Space.enabledViews\` (the community's list, and its order) minus \`SpacePreference.hiddenViews\`
(each agent's own). Do **not** hardcode a space's views as routes, and do not write a nav strip
from a literal array — read \`navigation.viewNav\`, which is the same resolved list the routes are
built from. See docs/architecture/views.md.

**Before adding a relation between two models, read docs/architecture/relations.md.** A connection
can live in three places — a free-text label, a community-named \`RelationshipType\`, or a relation
declared on the model class — and they are not interchangeable. The short version: a declared
relation gets the full query surface and can carry nothing about itself (no author, no date, nothing
to comment on or rate); a reified one carries all of that and has no query pushdown at all. Declare
what is a fact about the *type*; reify what is a claim about a *pair*.

**Before changing anything about boards, read docs/architecture/boards.md.** A board's columns are
records, and a column is *a saved query with an arrangement*: what is in it comes from each task's
\`status\`, and the column's ordered \`children\` are only where the cards sit. That split is why work an
interpretation pass writes appears on every board without anyone placing it, why deleting a column must
never delete its cards, and why the link state can be inconsistent after a partition and the board
still renders one answer. The same doc records where new per-column state goes, so the entity does
not accrete a scalar per feature.

**Before changing anything about workflows, read docs/architecture/workflows.md.** \`WorkflowPort\` speaks in
rules and moves — a state's \`requires\`, \`move\` answering moved, waiting, refused, stalled or pending —
and never in how a backend enforces them: runs, proposals and an entry state stay in the AD4M
adapter, and where backends differ they say so in \`WorkflowPort.capabilities\`. A workflow is edited as lanes
that are read back out of the stored definition, never stored themselves.

**Before changing who may write what, read docs/architecture/space-policy.md.** A space's policy is an
allow-list held in the space as versioned \`Policy\` records, and every write is judged by it at one
point: the write check in \`@we/entities\`, which every backend asks from its own write path. Never add a
permission check in a store or a template instead — a caller that forgets is a way round every rule.
\`can()\` lets a template decide what to offer. Writes are refused only where the backend enforces a
space's rules, and that doc says which do; elsewhere \`can()\` answers yes to everybody.
`;
