# The Seed System

Every WE deployment starts from a **seed file** — `we-seed.json` at the
workspace root. It declares what this deployment _is_: project metadata, which
feature modules ship, which external apps are embedded, how the bundled AD4M
executor is wired, and the shared spaces a fresh install is offered.
White-labelling a deployment is a matter of swapping the seed.

> **Source of truth:** the seed's shape is
> [`packages/app-shell/src/types/seed.ts`](../../packages/app-shell/src/types/seed.ts)
> (`WeSeedFile`), which is thoroughly commented. This page is the guided tour.
> When they disagree, check the code that reads the key, and fix whichever is wrong in the same PR.

## Validating

```bash
pnpm validate:seed        # checks ./we-seed.json
```

Run it after any seed edit. It reads the bundles and examples the seed names, and WE's own are build
output, so on a fresh clone build them first: `pnpm --filter '@we/template-cartridges...' build`, or
`pnpm setup-workspace`, which builds everything. Setup itself checks only that the seed parses.

## Building another deployment

`we-seed.json` is WE's own seed and the default. Other deployments keep theirs
under `seeds/<name>.seed.json` and choose one with `WE_SEED`, which every
script, generator and app build reads through `scripts/seed.cjs`:

```bash
WE_SEED=seeds/coasys.seed.json pnpm validate:seed
WE_SEED=seeds/coasys.seed.json pnpm build
```

`seeds/coasys.seed.json` is the worked example: it builds in the Coasys cartridge
(`bundles: ["coasys"]`), so the app opens as Coasys, with its own product name, app
id and icon (`desktop`) and its own data folder (`ad4m.dataPath`).

Paths inside any seed (`ad4m.executorPath`, `desktop.icon`, …) are relative to
the repository root, wherever the seed file sits.

## One universe per build

This page owns the model of a build's universe and the app identity and data it
gives. Every build belongs to one universe, fixed when it is built: `WE_UNIVERSE`
is `development`, `staging` or `production`. Unset means `development`, so a
build nobody labelled (`pnpm dev`, `electron:dev`, `tauri:dev`, a package built
locally) is never taken for a release. `scripts/seed.cjs` (`universeOf`) refuses
any other value, and holds the one per-universe table of the suffixes below.
The client gets the same value as `__WE_UNIVERSE__` (`buildUniverse` in
`scripts/seed-vite.mjs`) and reads its universe's entry of the seed's `hostingIndex`
(`{ "production": …, "staging": …, "development": … }`): the index the host choice lists
hosts from and Settings → Hosting lists this computer on. A seed that names none lists no
hosts. There is no switch in the app.

|                                                      | Production                                                         | Staging                                                                                                  | Development                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Name (`desktop.productName`, `mobile.productName`)   | as the seed says                                                   | the seed's name + " Staging"                                                                             | the seed's name + " Dev"                                     |
| App ids (`desktop.appId`, `tauriId`, `mobile.appId`) | as the seed says                                                   | the seed's id + `.staging`                                                                               | the seed's id + `.dev`                                       |
| Executor data (`ad4m.dataPath`)                      | as the seed says                                                   | the seed's path + `-staging`                                                                             | the seed's path + `-dev`                                     |
| Electron app's address (`launcherPort`)              | `http://localhost:9080`                                            | `http://localhost:9081`                                                                                  | `http://localhost:9082`                                      |
| Custody (master key)                                 | `<data dir>/coasys-production/custody`, items named `production:…` | `<data dir>/coasys/custody`, secret-store items as named (the place of the builds made before the split) | `<data dir>/coasys-dev/custody`, items named `development:…` |

So a development copy, the installed staging app and the installed production
app run on one machine at once and share no data: not the executor's folder,
not the webview's, not the master key. The Electron app serves its own UI on
its universe's port, which is also its localStorage origin, so the ports differ
too (production keeps 9080, the origin its storage already has). Two exceptions: the iOS project still states one bundle id
(`org.coasys.app`) for both universes, so only one iOS app installs per device;
and `WE_AD4M_DATA_PATH`, when set, replaces the executor folder of every
universe, so give each universe's app its own value. A desktop app's identity store comes from the
ad4m executor the build bundles; ad4m's `scripts/build-we.sh` sets `WE_UNIVERSE` from that
executor's seed (see [ad4m-and-deploys.md](../contributing/ad4m-and-deploys.md)). The phone app
bundles no executor: its build takes the store from `AD4M_IDENTITY_STORE_URL` and
`AD4M_IDENTITY_STORE_KEYS`, which Gradle writes into `BuildConfig`
(`apps/we-mobile/android/app/build.gradle`).
The Electron app gives the custody sidecar `--universe` and reads its port from the generated
`seed-runtime.json` (`universe`, `launcherPort`); the Tauri app parses `seed_runtime::UNIVERSE`,
which the ad4m crate it is pinned to must know (`development` needs the ad4m revision that adds it).

`desktop.icon` is an SVG of the whole desktop icon, drawn edge to edge: a tile,
its rounded corners and its margin included, as WE's own icon is. `@we/brand`
renders it into every size the desktop apps ship; run
`WE_SEED=… pnpm --filter @we/brand generate-icons` after changing it.

`mobile.icon` is the same kind of SVG for the phone app, and falls back to
`desktop.icon`. `@we/brand` renders it on every build, for every seed, into
`apps/we-mobile/android/app/seed-res/` (ignored by git), which the Android
build reads as the app's launcher icon: the adaptive icon's foreground, with
the tile at 80% of it so every launcher mask shows the tile and not its corners.
The launch screen is Android's own, which draws that icon.

The registries generated from a seed (`*.generated.ts` in the shell) are build output,
ignored by git. The desktop icons are checked in for WE's own seed. For another seed both are
written under a `.seed-build/<name>/` directory beside the package that makes
them, ignored by git, and the apps' Vite plugin (`scripts/seed-vite.mjs`) reads
them from there. Building a second deployment never
changes a tracked file, and nothing from it can be committed as WE's.

## Developer features are the build's, not the seed's

A seed says which deployment this is. Whether a build has **developer features**
is a separate question, and it is the build's: the showcase templates that are
not ready to ship, the pretend people on a canvas, the synthetic participants in
a call, and Settings → Developer. They are in a build Vite serves, and in a build
made with `WE_DEV_FEATURES=true`, which `scripts/web-build.sh` sets for the staging build
(`.github/workflows/web-deploy.yaml`) and leaves off for production. A production build does not contain them at all.

So a seed can list a template marked `dev` and a production build of that seed
still leaves it out. Separate dev and production seeds were considered and
rejected: every deployment needs both kinds of build, so they would double every
seed.

A thing declares that it is not ready where it is registered, and the build
decides what that means:

- **A template:** `dev: true` in the catalogue in
  `packages/app-shell/scripts/generateTemplateRegistry.mjs`. Every showcase
  template except `workshop` is marked, so a production build has `default`, `blank-slate` and
  `workshop`.
  When one is ready to ship, drop the mark, and if it is named after a product it
  imitates (Discord, Twitter, Instagram, YouTube, Trello), give it a descriptive
  name in the picker: that name is fine only while it ships to nobody.
- **A theme:** the showcase templates' two themes are `SHOWCASE_THEME_PRESETS` in
  `@we/themes`, kept apart from the shipped `THEME_PRESETS`, and the shell's
  `themeRegistry` adds them behind `DEV_FEATURES`. They are named Discord and
  Twitter for the same reason as their templates.
- **Anything else:** guard it with `DEV_FEATURES` from `@we/module-shared`, as
  `pretendPeople.ts` and the call module's `devPeers.ts` do. It is a constant the
  build writes, so a production build folds the guarded code away.

Whether developer features are _showing_ is a separate switch, Settings →
Developer, for looking at what a user sees without building for production.

## The sections

### `project` (required)

Name, version, description, author — plus optional `repository` and `license`.
Pure metadata.

### `modules`

The feature modules this deployment ships — e.g.
`["globe", "graph", "notes", "call", "transcribe", { "id": "polls", "enabled": false }]`.
Declaring what the deployment includes is what a seed is _for_, and this list is the
_source_ of the shell's module registry rather than a filter over a hand-written one:
`pnpm --filter @we/app-shell generate-modules` reads it and writes the imports, so a
module nobody listed is not in the build at all. An entry is an id, or an object:

- `id` — the module id. The package is `@we/module-<id>` unless `package` says otherwise.
- `package` — a package outside this repository that exports `createModule`, e.g.
  `"@acme/we-module-polls"`. The deployment adds the dependency and rebuilds; the
  registry trusts it the way it trusts a bundled module.
- `enabled: false` — ship it for communities to opt into rather than switching it on
  in every space that has not decided. The default is on. It is a statement about
  **spaces**: every agent still has the module installed, so a community can switch it
  on from the space's settings without each member installing it first. It applies to
  modules a community decides about — a panel, a section or a block. An agent-scoped
  module (the Pocket, notes) is the person's to turn off in Settings → Modules.

(Per-agent and per-space choices layer on top: `AgentSettings.installedModules` and
`Space.enabledModules`.) `pnpm validate:seed` checks the entries.

**The order is load-bearing.** Modules register in the order listed here, and
the chrome rail renders their launchers in registration order — so this list is
also the top-to-bottom order of the rail. Reordering it for tidiness rearranges
the interface. The rail sorts rather than reshuffling on load order, so the
result is stable; it is simply this list's order.

### `settings`

What this deployment believes each capability's settings should start as, keyed by module id
and then by setting key.

This is the **least specific** of the four levels — a community, and then an agent, can still
decide differently where the module's declaration allows it (see
`docs/architecture/capabilities-and-surfaces.md`). It is the right place for a fact about the
deployment rather than about any one space.

The app in use can carry settings of its own in `meta.settings`, the same shape. While it is the app
in use they are laid over the seed's, key by key, as part of the deployment's level. Coasys's app
uses this to keep cursors off on arrival and without trails in any deployment that builds it in.

A call's relay is not a seed setting. A deployment configures its STUN and TURN servers on the
executor, as `sfu_ice_servers` in `executor-config.json`; with none, calls use public STUN, which
cannot connect two peers behind symmetric NAT.

**`globe.imagery`** chooses what the globe's surface is drawn with: `nasa` (the default, no
account, sharp to about 30 m), or `ion`, `esri` or `mapbox` (street level, each with a key from
your own account). Each provider has its own key setting, `globe.ionAccessToken`,
`globe.esriApiKey` and `globe.mapboxAccessToken`, so a choice never picks up another provider's
key. A provider with no key, or a key it refuses, draws NASA's.

```json
"settings": { "globe": { "imagery": "esri", "esriApiKey": "AAPK…" } }
```

A deployment with its own agreement with a provider sets these here; a person can also set them for
themselves. A space cannot, since a key is somebody's account. Whoever supplies a key accepts that
provider's terms.

### `elements`

Custom elements from libraries the deployment bundles — a chart, a rating, a map — which
templates may then name like any primitive:

```json
"elements": [
  {
    "package": "@shoelace-style/shoelace",
    "define": ["@shoelace-style/shoelace/dist/components/rating/rating.js"],
    "tags": ["sl-rating"]
  }
]
```

A template is data and cannot load code, so a visual element WE does not ship used to mean a
merge into this repository. The renderer already mounts any hyphenated tag; what this adds is
the deployment saying it trusts the code that defines one — the same trust it extends to a
bundled module.

- `package` — the npm package. Add it to `packages/app-shell/package.json`.
- `define` — modules imported for their side effect of defining the elements. Defaults to the
  package itself; name per-component entry points where the library has them, so the build
  carries only what is listed.
- `tags` — the tags templates may name. Defaults to every element the package's
  custom-elements manifest declares.
- `manifest` — the manifest's path in the package, when its `package.json` has no
  `customElements` field.

`pnpm --filter @we/app-shell generate-elements` writes the imports (the build runs it), and
`pnpm --filter @we/ai-context generate-context` reads each manifest into the reference and the
validator — props, events, description — so the tags validate and an author can see how to use
them. Two things differ from a primitive: a foreign element takes **no design-system props**
(wrap it in a `Column` for spacing and colour), and its events keep their library's names, so a
handler is written with the exact name — `"on:sl-change"` — since `onSlChange` would listen for
`slchange`.

### `templates`

The built-in space templates this deployment ships, by id. `generate-templates` writes the imports from
this list, so a template not named here is not in the build. Each id must be in the catalogue in
`packages/app-shell/scripts/generateTemplateRegistry.mjs`. `default` is always included, listed or not.

### `views`

The built-in views this deployment ships, by id, from the catalogue in
`packages/app-shell/scripts/generateViewRegistry.mjs`. **The order is the default section order**: a
space nobody has configured shows its sections in the order written here. Leave the key out to ship every
view; an empty list gives spaces no sections.

### `bundles`

Apps this deployment builds in, by id. Each names `bundles/<id>.bundle.json` at the repository root,
and `pnpm --filter @we/app-shell generate-bundles` writes them into the build. A bundle's app,
templates, sections and theme join the built-in ones: read-only, forkable, updated by every deploy.
The first bundle bringing an app is the deployment's app unless `host.ui.app` names another. Its
record types are not built in — they belong to spaces, and whoever runs a space sets it up for the app
in Settings. The format and the rest are in `docs/architecture/apps-as-data.md`;
`pnpm validate:seed` checks each id names a bundle file of this format.

A space starter may name a bundle's space template as its `defaultTemplateId`, by the id an install
gives it: `<bundle>--<template>`, so `coasys--space` for the Coasys bundle's.

A bundle can bring starters of its own. While its app is in use, a new space gets the bundle's first
starter rather than the seed's, so the Coasys seed has none: its app is Coasys, and every space made in
it starts with the Coasys bundle's Social DNA, which the create dialog lists as "Discussions". WE's own seed builds Coasys in and names no `host.ui.app`, so everyone who has
not chosen an app opens in Coasys. A deployment that builds an app in but keeps WE's as its default
names `host.ui.app: "we-app"`.

```json
"bundles": ["field-guide"]
```

### `examples`

Finished designs the deployment offers in its library, by id. Each names
`bundles/examples/<id>.example.json`, which `@we/template-cartridges`'s build writes for WE's own.
`pnpm validate:seed` checks each one is there.

### `spaceStarters`

What a new space begins with, beyond the structure every space gets. It's a list, and each entry is
one row of the create dialog's Social DNA list, beside one row for every built-in bundle (see `bundles`
above), unless the app in use came in a built-in bundle that brings a starter of its own, whose starter
is the bundle's row. `name`, `description` and `icon` are what the row shows; what a starter
includes is counted from its records. The app in use is ticked until somebody ticks otherwise, or the
first entry here when it brings none, and each ticked row is installed in the new space: a bundle as
"Set up a space…" would, with its starter. None ticked is an empty space. A space's settings list the
same rows under Vocabulary, with an Add button, for a space that exists. The format is in
`packages/schema-system/shared/src/spaceStarter.ts`, and `pnpm validate:seed` checks every starter.

What it writes:

- **`settings`:** the `Space` record's own fields (template, theme, `extractionTargets`, …).
- **`records`:** written in order, each `{ "$id", "entity", "fields", "in" }`:
  - **`$id`** names the record so the rest of the starter can refer to it before it has a real id.
    Give one only to a record something refers to; `validate:seed` warns about an `$id` nothing uses.
  - **`in`** is the record's container: `"$root"` (the space collection) or an earlier record's
    `$id`. Leave it out for a record nothing contains, such as vocabulary (task states, signal
    types). Every link is written out, so `validate:seed` lists the uncontained records per starter,
    and a forgotten `in` on a post or a channel shows up there.
  - **A field value that is exactly `"$name"`** refers to an earlier record, `$root` or `$space`.
    A list of them is a to-many relation.
- **`landmarks`:** how templates find what the starter made, e.g. `"canvas": "$canvas"`.
- **`input`:** whether messages typed straight into the space are interpreted.
- **`policy`:** the rules a new space starts from, `"community"` or `"open"`. Without it, nothing is
  written and the space is open. See
  [the policy doc](../architecture/space-policy.md).
- **`template`:** a template the deployment bundles, by id, that the new space gets its own copy
  of, as its default. The space can then change the copy, where `settings.defaultTemplateId` would
  point it at the shared one. A space started this way opens on its assistant, which builds the
  space from what people say it is for; while the copy is unchanged the app treats the space as new.
  A starter with a `template` is an entry like any other; tick it alone for a space its assistant builds.

Two further rules:

- **A setting whose value is a reference** is a relation on the space, written once the records
  exist. For example, `"taskStates": ["$todo", "$doing", "$done"]` sets the community's order.
- **`{{space.name}}` and `{{space.description}}`** in any string are filled in from the create form.

Everything a space starts with is records: its vocabulary, its canvas, its board and columns, and
its first posts. A post is a `CollectionBlock` with `"type": "root"` and the blocks inside it; the
stored document it renders from is derived from those blocks. Templates must find starter records
by landmark and cope with one being absent, since a space can switch template. A key a starter does
not have (an old `roles`, say) fails `validate:seed` rather than being ignored.

### `host`

Optional shell white-labelling: `host.ui.bootScreen` (a schema node replacing the default boot screen), `host.ui.spaceGate` (a
schema node replacing what stands at a space's address while the space cannot be drawn, placing
`host.spaceGate.join` and `host.spaceGate.initialize`; see `docs/architecture/apps-as-data.md`, "A
space not held") and `host.ui.app` (the app the deployment opens in, `we-app` for WE's own; without
it, the first built-in bundle bringing an app). `host.ui.assistant: false` keeps the space's
assistant closed, even over a new space, for a deployment that doesn't offer it; it is offered by
default. An app can decide for itself with `meta.offersAssistant`, which wins while it is the app in
use. Colours and fonts come from the theme of the app the deployment opens in, not from the seed.

A replacement boot screen draws everything except the password field. It places
the host's own field, `CredentialField`, which keeps what is typed out of
template state, so a screen cannot keep or forward a password:

```json
{ "type": "CredentialField", "props": { "purpose": "unlock", "onSubmit": { "$invoke": "weApp.session.unlock" } } }
```

Gate the Sign in button on `weApp.session.credentialEntered` and call
`weApp.session.unlock`, which takes no argument. For a new account use
`"purpose": "new"`, which draws the password and its confirmation, and call
`weApp.profile.completeAccountSetup` with the name alone. There is no action a
template can hand a password to, so a field of the screen's own drawing signs
nobody in.

The safety prompts (`consentPrompt`, `consentSecret`, `installPrompt`,
`destructivePrompt`, `leavePrompt`, `screenSource`, `removeAccount`) cannot be replaced: they
are the host asking somebody a question, and a question drawn by anything else
is worth nothing. See `PROTECTED_SLOTS` in the slot registry.

### `contentSecurity`

Sites this deployment lets content load from, beyond its own origin. The app's
Content-Security-Policy names its sources for images (`images`), video and audio
(`media`) and embedded pages (`frames`) instead of allowing every https site,
because a template that could load from anywhere could send whatever it reads
there, in the URL. So a hot-linked image or an embedded page from a site not on
the list does not load.

```json
"contentSecurity": {
  "images": ["https://upload.wikimedia.org"],
  "media": [],
  "frames": ["https://www.openstreetmap.org"]
}
```

These add to the defaults: map tiles, YouTube and Vimeo, the hosting directory
and the globe's assets (see `DEFAULT_SOURCES` in `packages/csp/src/index.js`).
Each entry is `https://host` or `https://*.host` with no path. A scheme alone
(`https:`) or a bare `*` fails the build. List only hosts where nobody but the
owner can read the request logs: a cloud storage bucket, GitHub Pages or any
domain somebody can register would let them read whatever a template put in a
URL. Embedded apps' `paths.webUrl` are added to `frames` automatically. A change
needs a rebuild, or a restart of the dev server.

### `ad4m`

How the bundled executor is set up:

- `dataPath` — where the executor keeps the agent's keys and data. Defaults to
  `~/.ad4m` (shared with Flux and the ADAM launcher). **Changing it is a data
  migration, not a preference** — an existing agent does not follow the path.
- `executorPath` — an `ad4m-executor` build of your own, to run and bundle instead
  of the one the ad4m pin stands for. Leave it out, as the checked-in seeds do,
  and the pinned commit's executor is downloaded and used (`pnpm ad4m:executor`;
  see "The executor you run locally" in
  [ad4m-and-deploys.md](../contributing/ad4m-and-deploys.md#the-executor-you-run-locally)).
- `repoPath` — an ad4m source checkout, needed by the Tauri build only. `pnpm validate:seed` warns when
  it is not there.
- `linkServerUrl` — the server a new shared space syncs through, offered first, then the server the executor reports for its universe; with neither, the
  link language's built-in server for its universe is used. Every member
  must be able to reach it. Run it with `AUTO_ADMIT=true`, or only the space's creator gets in.
- `ai`, `perspectives`, `languages`, `executor` — optional executor-side setup.

### `globalSpaceUrl` / `marketplaceUrl`

Neighbourhood URLs for the deployment's global discovery space and module
marketplace. When set, a fresh install is prompted to join the global space,
and a marketplace icon appears in the sidebar. Both are optional: leave one out
and everything that reaches it goes with it — the discovery entry in the spaces
list, the "listed" switch when creating a space, the marketplace icon and the
"Browse the marketplace" buttons in space settings.

### `platformApiUrl`

The origin of the platform API this deployment's environment talks to, for
example `https://api.coasys.app` — an `https` address with no path. It is the one
place the app learns it: the host list reads `<platformApiUrl>/v1/index/hosts`
when a person asks for it. Leave it out and the app does not read the hosting
index at all; "Find a host" still takes an address ("Add by its address"). The value is public
(the list needs no sign-in), and the platform must allow the app's origins to
read it. It is not `hostingIndex`: that is a different service (the one a node signs up with and
joins the ledger through, below), read by the host choice; `platformApiUrl` is the platform's
directory where an operator lists a device ("Earn with it"). The app reads that origin only for the
public `GET /v1/index/hosts`; the operator's own listing comes from `index.status` on the executor.

### `hostingIndex`

The hosting index of each universe, `{ "production": …, "staging": …, "development": … }`, each an
`https://` address with no path, credentials, query or fragment (one rule, `hostingIndexProblem` in
`@we/csp`, for the seed check, the CSP and the app; a trailing slash is fine, and `http://` is not, not even on
localhost). An address that breaks it fails `pnpm validate:seed` and the build; if one reaches the app anyway,
the app lists no hosts and still opens. A build reads its own universe's entry (see "One universe per build"):
the host choice lists the hosts that index lists, and Settings → Hosting lists this computer on it.
Each address is also allowed as an image source, for the hosts' pictures. Optional: an app that names
no index, or none for the build's universe, lists no hosts (a host can still be added by its address),
and its operators can host for free but not list their computer.

### `hostingIndexUnit`

The unit the hosting index's prices are in, as written after a number: `"HF"` in the Coasys seeds. The
host choice shows a host's price as "From 0.5 HF". Optional: without it, prices show as bare numbers.

### `desktop`

What a desktop build is called and installed as. Fixed at build time, so it
belongs to the seed rather than to a cartridge, which can rename the window from
inside but not the binary somebody installed.

- `productName` — the name a person reads: window title, menu, installer, the
  `.desktop` `Name=`. Defaults to `WE`. The executable is its lower-case form.
- `appId` — the reverse-domain identifier the OS installs by, without the
  runtime: `io.coasys.app` builds `io.coasys.app.electron` and
  `io.coasys.app.tauri`, so the two hosts install side by side. Defaults to
  `io.weco.we`.
- `tauriId` — the identifier of the Tauri app, when it is not `<appId>.tauri`.
  `seeds/coasys.seed.json` sets `org.coasys.app`: the Coasys desktop app. At its
  first start, an app with a `tauriId` moves the webview's data folder from
  `<appId>.tauri` to the new identifier (Linux), so local settings stay.
- `icon` — an SVG, relative to the repository root, drawn as it is with a margin
  (`@we/brand` makes every size). Defaults to WE's mark on its themed tile.

Give a second deployment its own `ad4m.dataPath` as well: two builds bundle their
own executors, and two executors at different versions must not write one
database. `validate:seed` warns when a seed names a product but not a data path.

### `mobile`

What the Android phone app (`apps/we-mobile`) is called and installed as, fixed
when the app is built.

- `productName` — the name under the icon and on the app's error page. Defaults
  to `desktop.productName`, else `WE`.
- `appId` — the whole Android application id, with no runtime appended. Android
  installs an update only over the same id. Defaults to `io.weco.we`;
  `desktop.appId` is not used.
- `icon` — the launcher icon, an SVG as `desktop.icon` (see above). Defaults to
  `desktop.icon`, else WE's own icon.

A debug build is `<appId>.debug`, named `<productName> Dev`. Build WE for the web
and sync the phone app with the same `WE_SEED`. `we-seed.json` and
`seeds/coasys.seed.json` both set `org.coasys.app` and `Coasys`, and the Coasys
icon (`mobile.icon` in `we-seed.json`, `desktop.icon` in the Coasys seed). The Kotlin
package and Gradle `namespace` stay `org.coasys.app` whatever the seed says.

### `electron`

Desktop packaging knobs: `appDistPath`, and `basePort` for the local HTTP
servers that serve embedded app bundles.

### `tauri`

Optional, for the Tauri build: `appDistPath`, and `basePort` as for `electron`.

### `apps` (required, may be empty)

External applications embedded in the shell sidebar. Each entry carries:

- `id`, `name`, `icon` (Phosphor name), optional `image` / `description`. Without a `name` or an `icon`
  the launcher rejects the seed, and no feature module starts
- `capabilities` — the AD4M permissions the app needs
  (`perspectives` | `languages` | `agents` | `filesystem` | `network`). They describe the app and do not
  limit it: an embedded app gets WE's own connection, so list only apps you trust with all of it
- `commands` — `install`, `build`, `dev`: what to run in the app's project
- `paths` — `projectRoot`, `dist`, optional `devServer` (`port`, `host`) and
  `webUrl` (used on the web platform)

A complete entry is in
[Developer Setup](./developer-setup.md#embedding-an-external-app). How an embedded app receives its AD4M
credentials at runtime, and what it must check, is documented in
[`docs/guides/embedding-external-apps.md`](../guides/embedding-external-apps.md).

## Examples

`seed-examples/` holds starting points:

- `we-native.seed.json` — WE standalone, no embedded apps
- `we-with-apps.seed.json` — WE with an embedded external app (Flux)

Copy one to `seeds/<name>.seed.json`, edit it, and name it in `WE_SEED` as in
[Building another deployment](#building-another-deployment). Do not copy it over `we-seed.json`, which is
WE's own seed. For a larger one, read `seeds/coasys.seed.json`.
