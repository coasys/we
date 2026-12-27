# Distribution — how a contribution reaches a stranger

What may arrive from somebody you have never met, and be used, without a merge into this repository?

Every kind of contribution sits on one rung of a ladder, ordered by how much has to be trusted. The
design work is to move kinds down the ladder, so that fewer of them need the rungs that trust code.

## What can be shared today

The marketplace is a shared space of its own, apart from the global space and named by the seed
([`marketplaceUrl`](../getting-started/seed-system.md#globalspaceurl--marketplaceurl)). A template reads
it as `weApp.spaces.marketplaceDataset`. People publish to it from WE, and it has a shelf for each of
these:

| Shelf         | What it is                                                            | How it is put in                                                                  |
| ------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Templates** | A whole interface for a space                                         | Installed from its card                                                           |
| **Views**     | One section of a space: a calendar, a board, a feed                   | Installed from its card                                                           |
| **Themes**    | Fonts, colours and textures                                           | Installed from its card                                                           |
| **Parts**     | A piece of a layout                                                   | Kept in your library, and copied into a template of yours                         |
| **Apps**      | A bundle: layout, look, kinds of record and flows, as one             | Through the install prompt, which shows what it adds and can do                   |
| **Kinds**     | A kind of record: books, events, plots                                | Through the same prompt                                                           |
| **Flows**     | How a record moves from one step to the next, with the kinds it moves | Through the same prompt                                                           |
| **Rules**     | Who may post, and who may change things                               | Listed to look at; the assistant puts them into a space, against the roles it has |

All of them are data. On AD4M a space's rules are saved and shown but not enforced yet; see
[Space policy](space-policy.md). The shelves are defined in
[`sources.ts`](../../packages/templates/shell/src/marketplace/sources.ts), and what installing an app
does is in [Apps as data](apps-as-data.md).

Anything that is code is not in the marketplace. It is merged into this repository or, for a feature
module, published as a package that a deployment names in its seed and rebuilds with.

---

## The ladder

| Rung                                    | What arrives                                                                               | What has to be trusted                                                                                             | Status                                                                                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Pure data**                        | JSON a renderer walks; CSS and token overrides                                             | Nothing. An ungranted reference is absent, and a malformed schema is refused.                                      | **Built.** Templates, views, themes, parts, apps and flows; rules are listed, and applied through the assistant.                                                             |
| **2. Declared data + fragments**        | A manifest stating what a thing _is_, plus schema fragments stating how it is arranged     | Nothing, once the host can _render from a declaration_.                                                            | **Partly built.** Kinds of record are shared. A form and a display both derive from a declaration. The record page draws any kind of record this way; the feed does not yet. |
| **3. Sandboxed embed**                  | An application in an iframe, with declared permissions                                     | The browser's origin isolation. The app reaches the host's agent through the ports it is granted and nothing else. | **Built**, as a module's `contributes.embed`. A deployment chooses which apps it embeds; there is no marketplace shelf.                                                      |
| **4. Host-provided capability kernels** | A module that _declares_ the capabilities it needs and ships no imperative code of its own | The host's implementation of each capability, which is ours.                                                       | **Kernels built; the store factory is still code.** See below.                                                                                                               |
| **5. Code**                             | JavaScript that runs in the host's context                                                 | The author. Entirely.                                                                                              | **Merge, or a deployment's choice.** By decision, not by omission.                                                                                                           |

Rung 5 is not a marketplace rung and will not become one. A `registerBlock` display component is
Solid code running in the host's context; imported from a stranger it is total compromise, and the
capability model ([`templateSurface.ts`](../../packages/app-shell/src/shared/registries/templateSurface.ts))
covers what a schema may name, not what code may do. Review is the trust mechanism there.

---

## Where each surface sits

The surfaces from [Contribution Surfaces](../contributing/surfaces.md), under the same names. "Can
reach" is the lowest rung a surface could move to, and the last column is what moves it.

| Surface              | Today                                          | Can reach | Why, or what moves it                                                                                                                                         |
| -------------------- | ---------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Themes               | 1                                              | —         |                                                                                                                                                               |
| Space templates      | 1                                              | —         |                                                                                                                                                               |
| Views                | 1                                              | —         |                                                                                                                                                               |
| Bundles              | 1, with its kinds of record on 2               | —         | A whole app as data. A bundle names modules and cannot bring one.                                                                                             |
| Portable fragments   | 5 (an export from `@we/schema-kit`)            | 1         | A fragment expands to nodes. Shared, it is the nodes: a **part**, which the marketplace already lists.                                                        |
| WE-domain fragments  | 5 (`@we/template-kit`)                         | 1         | Same.                                                                                                                                                         |
| Design tokens        | 5 (`@we/tokens`)                               | 1         | New values are a theme. New _categories_ of token are code.                                                                                                   |
| Primitives           | 5 (Lit)                                        | 5         | Browser APIs, focus, measurement: what data cannot express.                                                                                                   |
| Components           | 5 (Solid)                                      | 5         | Same.                                                                                                                                                         |
| Widgets              | 5                                              | 5         | Same, and currently empty by design.                                                                                                                          |
| Block types          | 5 (model + display + input)                    | 2         | **Declared rendering**, below. The model half is already a manifest.                                                                                          |
| Expression functions | 5                                              | 5         | A function is code. The grammar itself is closed.                                                                                                             |
| Stores               | 5                                              | 5         | A store is the host's own API, not something to share.                                                                                                        |
| Entities             | 5 for WE's own; **2** for a community's        | —         | A community's record types are shared from the Record types shelf or inside a template. WE's own stay merge-only because its stores are written against them. |
| Feature modules      | 5, as a package a deployment names in its seed | 4         | Running the store factory where it cannot exceed its declaration, below. A module whose whole contribution is an embedded app is on rung 3.                   |
| Graph plugins        | 5                                              | 5         | An expander or a layout is an algorithm over data; it is code.                                                                                                |
| Globe layers         | 5                                              | 5         | Same.                                                                                                                                                         |
| Seeds                | —                                              | —         | A deployment chooses from what exists; not something to install.                                                                                              |
| Backend adapters     | 5                                              | 5         | Not something to install.                                                                                                                                     |
| Platform hosts       | 5                                              | 5         | Not something to install.                                                                                                                                     |

---

## Rung 2 — declared rendering

A content type today is three things: a model (declared — a manifest or a shape), a display
component (Solid code), and an input component (Solid code). The two components are the only reason
a block type cannot arrive from a stranger. If a content type's display and input could be _derived
from its declaration_ — the way the record form (`RecordForm`, over the `records` function catalog)
already derives a working form from a model's own
properties, for a model nobody wrote a form against — then a new content type is manifest +
fragments, and it crosses the trust boundary for free.

What exists:

- **A form from a declaration.** The manifest carries `type`, `required`, `options`, `control` and
  `format: 'file'` per property, and `authoring` names the fields a person fills in. The record form
  reads all of that.
- **A display from a declaration.** `recordDisplay.ts` derives, for any declared model, which
  property is the title, the summary and the media, and the fields to list with a display `kind`
  (text, longText, number, boolean, date, datetime, color, url, image, file, json).
  `recordTypes.displays` publishes one per creatable model, keyed by entity, and the generated
  reference carries the pattern that renders one ("A record of any type").
- **Display hints.** `EntitySchema.display` (`title`, `summary`, `media`, `fields`) is optional and
  overrides the guess where it is wrong, exactly as `control` does on a property.
- **Views that use it.** The record page draws any kind of record from its display, and the list of
  what a call produced uses its icon, label and title.

What does not exist yet is the feed drawing a community's kind of record the same way. The bundled
block types keep their components, because the composer needs editing behaviour a declaration cannot
express.

Not in scope for rung 2: composer editing of a declared type inside a post. That is where a
declaration runs out and a component begins, and it is the honest limit of the rung.

---

## Rung 4 — capability kernels

A feature module is a **manifest** (data) + **contributions** (entities, parts, panels, blocks, views,
functions, settings, activities) + an optional `createStore(deps)`, a factory the host calls with
injected reactivity and with **only the kernels the manifest named**. A store written against
`deps.signal` never imports a framework, so it brings no second reactive runtime with it.

- **Kernels** are the calls into the host's ports: `records`, `media` and `languageModel`, for
  example. `KERNEL_NAMES` in
  [`kernels.ts`](../../packages/module-system/shared/src/kernels.ts) is the whole list. A module
  declares which it reaches (`requires.kernels`); the registry refuses one naming a kernel the host
  lacks, hands the store no other, and the install statement lists them (`moduleCapabilities`).
- **Algorithms** (the call's WebRTC mesh, the transcript assembler) are the module's own code.

`createStore` is JavaScript running in the host's context with the kernels it asked for. That is smaller than "arbitrary code with the host's ports" — a
store that declared only `records` cannot reach a microphone — but it is not a sandbox. **Rung 4
proper** is running that factory somewhere it cannot exceed its declaration: a worker with the
kernels bridged over a message port is the obvious shape, and every kernel is already an interface
of promises and callbacks for that reason. Not started, and not to be started until a module
from outside this repository actually wants to run without a deployment's review.

Until then a module ships as a **package a deployment names in its seed** and rebuilds with — a
rung-5 contribution, distributed by a deployment's choice rather than the marketplace's. The catalogue
(`@we/ai-context`'s `extractModules`) and the validator learn it the same way they learn a bundled
one, so an outside module is a first-class citizen of the tooling before it is of the marketplace.

---

## Rules that follow

- **Nothing `import()`s a bundle from an expression.** Not for blocks, not for components, not as a
  "phase 1". A rung-5 artifact does not become safe by being fetched from a neighbourhood instead of
  npm.
- **A contribution type gets a marketplace category when it reaches rung 3 or lower**, not before.
  A category with no safe path invites code from strangers.
- **Move types down before building rungs up.** Rung 2 for content types comes before any work on
  rung 4 for modules, because it removes the larger number of things that would otherwise need it.
- **An install screen says what is being trusted.** For a template or an app that is what it can read
  and write, in the words of its capability groups.

---

## Not built yet

- **The feed drawing any declared kind of record**, which finishes rung 2 for reading.
- **The rung on a marketplace entry**, so an install screen can state it.
- **A template referring to a published part.** Putting a part in copies its nodes, so a later
  version of the part does not reach the copy.
- **A sandbox for a module's store factory**, which is what rung 4 needs.
