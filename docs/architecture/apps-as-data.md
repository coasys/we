# Apps as data

A **bundle** is a whole app as JSON: the app around every space, the space templates and sections it
renders with, a theme, the kinds of record it is about, and how it wants spaces shown. A deployment
builds bundles in through its seed; a person installs one from a file or from the marketplace. "Cartridge" is the
conversational name — this is the literal one.

**A bundle cannot bring code.** It names modules and cannot ship one; a module this build does not
have is a part of the app that stays empty, and the install prompt says so. Everything else in it is
data the host already understands.

## The format

`readBundle` in `@we/schema-shared` (`src/bundle.ts`) is the reader and the definition:

| Field                                   | What it is                                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `format`, `formatVersion`               | `we-bundle`, `1` to `4`. Checked before anything else. See "Format versions".                               |
| `id`, `version`                         | The app's own. Lowercase with single dashes; an install is recognised by the id.                            |
| `name`, `description`, `icon`, `author` | `author` is a claim — a file attests nothing.                                                               |
| `app`                                   | A template with `meta.role: 'app'`: the chrome around every space (see `chrome-and-panels.md`).             |
| `templates`                             | Space templates (no role) and sections (`meta.role: 'view'`).                                               |
| `pages`                                 | Pages of the app's own (`meta.role: 'page'`) — an About page, a guide. See "Pages".                         |
| `theme`                                 | `{ id, name, icon?, overrides, css? }`, the parameter object a theme is.                                    |
| `themes`                                | The same, for an app offering several looks, its default first. A bundle uses one or the other.             |
| `brand`                                 | `{ name, mark?, wordmark?, about?, aboutPage? }`: what the app calls itself. See "Whitelabelling".          |
| `bootScreen`                            | A node: the app's own sign-in screen, placing WE's sign-in form or the host's `CredentialField`. See below. |
| `base`                                  | A template with `meta.role: 'base'`: the app before a session. See "Before a session".                      |
| `spaceGate`                             | A node: what the app draws at a space's address while the space cannot be drawn. See "A space not held".    |
| `spacePanel`                            | A node: the panel a space's settings open in. See "A space's panel".                                        |
| `createSpace`                           | A node: the dialog a new space is made in. See "Making a space".                                            |
| `recordTypes`                           | `{ name, icon?, description?, manifest }`, one entity each, as the model wizard writes it.                  |
| `operations`                            | Declared operations by bare name, installed as `<bundle id>.<name>`. Format 2 only. See `space-policy.md`.  |
| `workflows`                             | `WorkflowDefinition`s, as `WorkflowPort.install` takes them: what the app's records move through.           |
| `needsRoles`, `needsParts`              | `{ slot, hint }` each: the slots its workflows count people by. Format 3 only. See "Slots".                 |
| `display`                               | `{ spaces: 'ours' \| 'theirs', template? }` — see "How an app shows spaces".                                |
| `starters`                              | Space starters, as a seed's `spaceStarters` are: what a space made in the app begins with. See below.       |
| `assets`                                | The files the rest refers to by hash, by that hash: `{ type, size, data? }`. Format 4 only. See "Files".    |

**Format versions.** A reader refuses a `formatVersion` it does not know rather than reading the
parts it recognises, so a host that predates a field refuses a bundle using it instead of installing
the app without it. Format 2 is format 1 plus `operations`: a host that reads only 1 refuses an app
that brings its own compound writes, and this build reads both. A writer stamps the lowest format that
holds what it carries (`bundleFormatVersionFor`), so a bundle without operations stays a format-1 file
and the older host still reads it; a file claiming format 1 and carrying operations is refused.
Format 3 is format 2 plus slots (`needsRoles`, `needsParts`), stamped only on a bundle that declares
one, and refused in a file claiming 1 or 2.
Format 4 is format 3 plus `assets`, the files below; a bundle with any is format 4 whatever else it
carries, and a file claiming less is refused.

**Files.** A picture, a recording, a film or a type face may sit anywhere a bundle would hold a
`data:` URL (a template's image, a theme's font, a record's picture) as a reference instead:
`asset:sha256-<64 hex digits>`, the SHA-256 of the file's bytes. The file's type and size are listed
once in `assets`, keyed by the same hash, and its bytes are either there too (`data`, base64) or
served beside the JSON. `assets.ts` in `@we/schema-shared` holds the helpers and the checks:

- Only `image/*`, `audio/*`, `video/*` and `font/*` files. Each is drawn as what it is, so nothing in
  one runs; an SVG's script included.
- At most 25 MiB a file and 100 MiB in all (`MAX_ASSET_BYTES`, `MAX_ASSETS_BYTES`).
- A reference to a file the table does not list is refused, as is a listed size the bytes do not
  match. A bundle read from a file must carry every file's bytes: one somebody shares cannot lean on
  a deployment's copy. Only the deployment's own examples may leave them out (`readBundle(input,
{ servedAssets: true })`).
- A reference is never a URL, so nothing a bundle says points outside it. Where the bytes come from
  is the reader's to settle.

WE's examples ship this way. `pnpm --filter @we/template-cartridges build` takes every file of 4 KB
or more out of an example (a whole `data:` URL, or one inside CSS) and writes it to `bundles/assets/`
as `<hash>.<ext>`, one folder for every example so a file two use is kept once. A theme's own faces
and texture stay inline: a theme takes those only as bytes (`fontFaces.ts`, `texture.ts` in
`@we/themes`), so it never draws something it would have to fetch. The app's seed plugin
(`scripts/seed-vite.mjs`) serves the files the examples refer to under `<base>we-assets/` and copies
them into the build; the catalog stays small, and a picture is fetched when something draws it
(`servedExample`, `app-shell/src/shared/registries/examples.ts`). Whatever keeps a piece of one (an
example installed, a part added to the library) puts every file back in as its `data:` URL first
(`inlineAssets`, `app-shell/src/shared/bundles/assets.ts`): a URL of one deployment's draws nothing
for a member whose app is served from another.

**What a bundle needs and what it can do are not in it.** `judgeBundle`
(`app-shell/src/shared/bundles/judgeBundle.ts`) works both out from its templates — the app and its pages at the app tier, its sign-in screen at the
pre-sign-in tier, its screens before a session at the base tier, everything else at the space tier (see "What an installed app may do") — and validates its record types and its operations (against WE's vocabulary and those record types). A
list an author writes is a claim; an install prompt shows only what the walk found.

`bundles/` at the repository root holds the bundles a seed can build in (Coasys, the field guide,
the tool library and project management), written from the cartridges by `@we/template-cartridges`'s build, which `pnpm build`
runs. They are gitignored build outputs.

## Three routes in, one way to land

`bundlePieces` (`shared/bundles/bundlePieces.ts`) is the one function every route goes through. Every
piece is put under the bundle's id (`field-guide--species`), so a second install updates the same
records and nothing can take a built-in's id; every template is stamped `source: { bundle, version,
piece }`; and references to the bundle's own pieces (`meta.themeId`, `display.template`,
`brand.aboutPage`, a starter's `defaultTemplateId` and `defaultThemeId`) are rewritten.

**Built in, from the seed.** `bundles: ["field-guide"]` in `we-seed.json`, and `generate-bundles`
writes them into the build. Their app, templates, sections and theme join the built-in registries —
read-only, forkable, updated by every deploy, nobody asked. The first one bringing an app is the
deployment's app unless `host.ui.app` names another. Its sections are available but not defaults.
A bundle needs no app: `project-management` is DNA only (shapes, the Work flow and five views of the
`plan` slot, and two pages for one record, a goal and a work item, which the lists open at the record's own address), so listing it beside `coasys` adds planning to a space and leaves the app as it was.

**Installed, from a file.** Settings → Apps & templates. `weApp.bundles.installFromFile` reads and
judges the file and raises the host's prompt (`core:bundlePrompt`, a protected slot): provenance,
what it adds, what it can do, modules it turns on and modules this deployment lacks, its record types
for this space, and how it shows spaces. Confirming writes the app, templates and theme into the
agent's library, turns its modules on, records what it wrote in `AgentSettings.installedBundles`, and
makes its app the one in use. What an app brought is that app's: its templates are read-only, so
editing one forks it, and it is removed with the app.

**Installed, from the marketplace.** The library's Templates shelf lists whole apps as `BundleListing`
records, each carrying the whole file. `weApp.bundles.installFromMarketplace` reads the bundle out and
raises the same prompt, with the same checks and the same writes, so a listing grants nothing a file
would not. `weApp.bundles.publishSpace` signs the space on screen and lists it there as an app. A
bundle that brings only a record type, a flow, rules or a pack is listed on that shelf and installed
the same way. The examples this deployment ships go through the prompt too
(`weApp.bundles.installExample`).

**Installing a newer version** updates in place, and asks first like any install. An update must
not inherit consent it was never given, so the install record keeps what was agreed to — the
capability groups, module ids and record type names the prompt showed (`granted`, see
`shared/bundles/consent.ts`) — and the prompt for a newer version says what it asks for beyond them
first, or says it changes the app and can do nothing more; what was agreed already is folded away
under "What you already agreed to", so it never reads as something the update adds. Both sides come
from walking the templates, never from what a file says about itself, and groups are compared rather
than their wording, so rewording one never makes it look new. An install recorded before grants were
kept has nothing to compare against, and its update shows the full list as before.

**Who made it.** A bundle may carry `authorship`: a hash of its content and its author's signature
over it, by a `did:key` ([the spec](../spec/template/authorship.md)). The host checks it as the file
is read (`checkAuthorship`), the prompt's first sentence says what it found, and the install record
keeps the level and the key beside the digest, as the install lock. What was agreed counts for a
newer version only when it is signed by the same key; an update by another key, or unsigned, is
shown with everything it asks for as new. A space saved or shared as an app is signed with the key
the backend lends (`BackendPorts.signer`) where it lends one.

**The same file again** changes nothing, so its prompt says the app is already installed and offers
only Close. Decided by content, not version — the install record keeps a digest of the file
(`bundleDigest`) — so a file whose author changed it without raising the version is still an update.

## Whose is what

| Piece                             | Belongs to | So                                                                              |
| --------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| App, space templates, theme       | The person | In their library; another member of the same space may be in another app.       |
| Record types, workflows, sections | The space  | Added to the spaces their installer may set up and ticks, for everyone in each. |
| Declared operations               | The person | Registered while the app is installed; what they write is ordinary records.     |

**Setting a space up** adds the app's record types (`shapeStore.addRecordTypes`, recognised by
`shapeId: we://shapes/bundle/<id>/<name>` so it never adds one twice), installs its workflows through
`WorkflowPort` (after the record types they are about; installing one again writes only what
differs), and switches its sections on.
A space that already has a record type of the same name it did not get from this app is not set up
at all — sections reading somebody else's `Species` would draw its records as though they were this
app's — and says so. That is decided per space, never at install: installing writes only to a
person's library, so the install checks a record type's name against WE's own vocabulary alone.
An installed app's sections are first **copied into the space**, because a section switched on is a
section every member is shown, and they live only in one person's library. Which spaces is asked, as
a checklist of the spaces the installer may set up (`weApp.bundles.spaceChoices`), with the one on
screen ticked to start with: the install prompt carries it, and Settings → Apps & templates → "Set up a space…"
opens it on its own for an app already installed. A space's policy says who may set it up, as the
governance action `Bundle.install`: its admins, under
both presets, and no wildcard reaches it. Nobody is offered a space whose rules do not let them, each
space ticked is judged again when the set-up starts, and a space already set up is shown as such
rather than offered again. Taking an app's pieces back out of a space would be `Bundle.uninstall`;
nothing does that yet. On AD4M a space's rules are saved and shown but not enforced yet, so any
member can set a space up ([space-policy.md](./space-policy.md)).

## Slots

An app's workflows cannot name a space's roles: it does not know them. A step that only some people
may agree to names a **slot** instead, `"from": { "slot": "reviewer" }`, and the bundle declares it:
`needsRoles` for a standing in the space ("reviewer", filled by one of its roles), `needsParts` for a
part in the record being moved ("reviewing", filled by one of its kinds of involvement), each with a
`hint` saying what it is for. Slot names are lowercase with dashes, unique across both lists, and a
workflow naming a slot the bundle does not declare is refused.

Each space says what fills an app's slots in a **`Wiring`** record: one per app per space, append-only,
its newest version in force, every write the governance action `Wiring.edit` (see
[space-policy.md](./space-policy.md)). Setting a space up writes it before the workflows go in
(`policyStore.wireApp`): what the space wired before stays; a new slot is filled by the space's role
(or kind of involvement) of the slot's own name, where it has one; anything else is left **unwired**.
No role is ever made for a slot. The install prompt says which slots the app has and that this is the
one guess; the message after setting up names the slots left waiting. A set-up by somebody who may
not take `Wiring.edit` writes nothing, and leaves the slots as the space had them.

The workflows a space holds are the app's with each wired slot replaced by who it is wired to — the
people holding the role (`RoleGrant` by `role`, less the grants a `RoleRevocation` names), or the people holding the part in the record
(`Involvement` by `kind`, on the record) — so no engine needs to know what a slot is. A slot left
unwired stays `{ "slot" }`, which every engine reads as nobody: an ask into its state is refused as
`unwired` ([Moves](../spec/workflows/moves.md#refusals)), and `canAt()` closes it the same way. The
space's People page lists each app's slots, and whoever may take `Wiring.edit` fills or changes one
there (`weApp.policy.rewire`): a new version of the wiring, and the app's workflows installed again.

**Removing an app** removes its app, templates and theme. Never its record types, which hold what
people made with it, in spaces other people share — and never the sections a space was set up with,
which are the space's by then.

## Declared operations

An app's compound writes — logging a sighting with its photo and its place, opening a loan — travel
in the bundle as `operations`, top level rather than inside a record type, since one operation
spans several. Bringing any makes the file format 2.

- **Namespace = bundle id.** An operation the file calls `log` runs as `<bundle id>.log`, and a
  template of the app invokes it as `ops.<bundle id>.log`. The file cannot choose a namespace, so it
  can reach neither WE's `core` operations under another name nor another app's, and a bundle whose
  id is a namespace already taken (`core`, a module's id) has its operations refused.
- **Judged on install.** `judgeBundle` runs the static checks against WE's vocabulary and the
  bundle's own record types, refuses the bundle when they fail, and counts the capability group the
  operations' writes need towards what the person agrees to. Its templates' `ops.<bundle id>.*`
  references are judged against those definitions, before anything is registered.
- **Registered while installed.** The install record keeps the definitions whole, as it keeps record
  types, because the file is gone by the next boot; `bundleOperations.ts` holds exactly the installed
  and built-in apps' operations in the registry, and removing an app withdraws them.

An operation is the person's, like the app: another member of a space set up for the app runs it
only if they have the app too. What it wrote is ordinary records in the space either way.

## How an app shows spaces

The display policy belongs to the app in use, not to a setting. An app whose bundle says
`spaces: 'ours'` opens every space the agent follows with the bundle's space template; `theirs` leaves
each space its own. A template the agent pinned for one space still wins there. Switching back to
WE's app chooses again, falling back to the agent's default template — nothing was written, so
nothing has to be undone (`shared/bundles/display.ts`, used where `TemplateStore` picks a space's
template).

## The first frame after a reload

The app, its templates and its theme live in the agent's library and settings, which answer seconds
after the app starts drawing — so a reload showed WE's chrome and then swapped to the app. A snapshot
of exactly those pieces is kept on the device per agent (`shared/bundles/bootSnapshot.ts`, written by
`BundleStore` once the library and settings have both loaded) and stands in for them until they
answer. Each template in it goes through the same acceptance as the library's, and safe mode ignores
it. When the display policy decides a space's template, that template is shown at once; reading the
space's own templates and the agent's override for it still has the last word.

## Pages

A page is what an app wants to say that is not about a space: its About page, a guide, a changelog.
It is a template with `meta.role: 'page'`, listed in `pages`, and it opens above everything as the
host's own settings and profile do — `shell.openView('<bundle id>--<page id>')`, from any
template — with its own router inside, so one page can hold sub-pages at paths of its own.

- **It is the app's chrome.** Judged and drawn with its bundle's grants, as the app is; never offered
  as a space's template; never drawn in safe mode, where the id opens nothing.
- **Its id carries the bundle's**, so a page can never take one of the host's views.
- **`brand.aboutPage`** names the one the host's "About" opens (`about`), in place of WE's
  About page or the brand's Markdown `about`. Give both and `about` is what a build without pages
  shows.
- A built-in bundle's pages join the registries (`seedBundlePages`); an installed one's are written
  to the library with its other templates and removed with them. `templateStore.bundlePage` finds
  either, and `resolveShellView` asks it first.

## Before a session

An app can also say what a device shows before it has any backend: the first run (make an identity,
link this device to one, bring one back from the recovery phrase), a phone joining an identity, the choice
of where to connect, the offline state, and the identity's devices and security, read only. That is
the bundle's `base`, a template with `meta.role: 'base'`. The Coasys cartridge's is
`packages/templates/cartridges/src/coasys/base.ts`.

- **It reads `baseStore` alone.** No other store exists before a session. `judgeBundle` judges the
  base at `BASE_TIER`, the host draws it with a bag cut to the same tier (`baseBag`), and
  `realBundles.test.ts` fails a checked-in base that names any other store.
- **`pnpm validate:schemas` judges it too**, since a deployment that edits its JSON meets no install
  screen. Every bundle under `bundles/` has its `base` judged at `BASE_TIER` and its `bootScreen` at
  `PRE_SIGN_IN_TIER` by the same code as `judgeBundle` (`preSessionIssues`), and a reference past the
  tier is an error naming the bundle, the screen and the reference. An install only reports it.
- **It never takes a secret.** Every door that needs one (`makeIdentity`, `linkIdentity`, `useWords`)
  opens the host's own identity window: the custody service's window on a computer, the phone's
  identity page on a phone. The base only says how the step ended.
- **A desktop is signed in to first.** The custody service's steps run against the executor's agent,
  which only a session makes or unlocks. Until it is unlocked (`BaseIdentitySource.signInFirst`) the
  doors stay closed, `weApp.start.signInFirst` says which of "Create account" and "Sign in" is due, and
  `weApp.start.signIn` goes there. A phone and a browser need neither.
- **Only a built-in bundle's base is drawn.** An installed bundle is installed into a session, which
  exists by then. The deployment's app (the first built-in bundle with an app, or `host.ui.app`) gives
  the base; `deploymentBase` in `app-shell/src/frameworks/solid/base/BaseApp.tsx` finds it.

**The host.** `BaseBoot` (same file) is what a host renders in place of WE's `App`. It takes a
`BaseHost` (`app-shell/src/shared/platform/baseHost.ts`): what kind of device this is, its identity
source, its own executor if it runs one, the places it can connect to, and the connector for each. Each
host app brings its own, in its platform layer; the one both desktop shells use is the shell's
(`desktopBaseHost`, which is handed its custody service's reader by the app and so names no backend):

| Host    | Where                                              | Identity                                      | Executor                                          | Places                                                                   |
| ------- | -------------------------------------------------- | --------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------ |
| Desktop | `app-shell/src/shared/platform/desktopBaseHost.ts` | the custody service (Electron preload, Tauri) | Electron reports its own; Tauri's runs in-process | this computer, and the account's servers (Electron)                      |
| Phone   | `apps/we-web/src/platform/phoneBaseHost.ts`        | the `DeviceKey` plugin (`phoneCustody.ts`)    | none                                              | the hosts the person added, by address or in Settings; no Coasys Connect |
| Browser | `apps/we-web/src/platform/webBaseHost.ts`          | none: the identity comes with the session     | none                                              | Coasys Connect, and the hosts the person signed in to, by address        |

Every desktop row has the one connector, which brings this computer's executor up and then signs in to
the server the shell records for the account, with this computer's device key and never its admin
credential. Picking a row is what writes that record (`BaseHandOff.chosen`); a resume writes nothing,
so a server chosen in Settings survives the reload. A row picked while it cannot be handed off (the
computer offline, or the hand-off failing) stays a pick, through a reload too, until a hand-off
carries it. A server that will not let this computer in leaves the session on this computer, and
Settings → Devices says why.

**The hand-off.** When a place is chosen, `BaseBoot` mounts WE's `App` in the same page with the
host's connector for it. A place that cannot be reached (`BaseHost.isUnreachable`) comes back to the
base's offline state with "Try again", not to the session's error screen. A deployment whose app has
no `base` hands off at once to the host's first place, so nothing changes for it. Every screen a
person can get stuck on — the offline state, the connection choice with an error, and the session's
"Could not reach your data" (`session.retryBoot`) — also has "Start again" beside "Try again". So has
the wait for another window: a connector that waits on the person in a window of its own (Coasys
Connect's popup on the web, which can sit behind the page or open with no click) says so through
`BackendPortsContext.waitingOnPerson`, the session's step becomes `waitingOnPerson`, and the screen
says "Finish in the Coasys ID window" with "Start again" (`session.changeHost`) instead of a lone
spinner. A remembered Connect choice still starts on load; this only gives the wait a way out. It
forgets the remembered place and any pick (`forgetConnection`) and reloads the page
(`baseStore.startAgain`; on the session's screen it is `session.changeHost`, which also forgets the
place and reloads, even with no session to end). A reload, not an in-page reset, because it ends
every pending request, directory read and hand-off at once (one that settles before the old page
goes chooses nothing); the fresh page boots with nothing remembered and shows the connection choice
once, even in a deployment with no `base` that otherwise takes the first place (and where the
device's own backend failed, shows that failure again). It keeps the identity, the keys and the spaces on the device. A device already signed
in to a place (`BaseHost.signedInTo`; Coasys Connect keeps none in the page, so it asks the Connect frame again after a reload) has chosen it, and is
resumed rather than asked.

**Hosts by address.** The phone and the desktop set `BaseHost.hosted` (`BaseHosted`): `addByAddress` turns an
address into a connection and `directory` reads the hosting index (the build universe's index, `/hosts`, offline
when it does not answer). They sign in to the host with the device key. A browser sets no `hosted`: a tenant signs in only with a key its key log names, through Coasys
Connect, so there is no email and password flow. A host is reached over
`https://`; only a loopback address may use plain `http://`. The connection choice has these groups, in this order: This computer (where the device runs a backend), My hosts, Add a host by address and Find a host.
A browser keeps no spaces, so it has no choice: it shows "Use Coasys in this browser" and one "Link this browser" button (Coasys Connect), and none of these groups.

**Settings before a session, on the phone.** A host that supplies `BaseHost.hosts` (only the phone) gets a
Settings button in the base. Its pages are `settings` (a menu), `devices` (the hosts added, adding one, and the linked devices,
read-only) and the read-only `security`. What needs a session (Profile, Spaces, Appearance, apps) is
drawn disabled with "Connect to a host first."; adding a host and the identity pages work without one.
Adding a host here, including the person's own executor, is the one way in on the phone: with no host
the connect screen says so and offers "Add a host by address". Nothing on the phone path loads Coasys Connect.
A host address is `https://` only (the release build forbids cleartext), kept as origin and path.
On a host that adds hosts the first run has no "Skip for now", and a stored skip is ignored: a phone with no
identity cannot sign in to any host, so it always lands on Create / Link / Restore, with Settings in the header.

**With no base.** The host's own `baseFallback` (`@we/template-shell`) still draws the executor's
failure and the offline state, so those are never a blank page.

`apps/we-web` is the web entry (the browser, and the phone app's WebView). The Electron and Tauri
entries render the same `BaseBoot` with the desktop host. Which app is drawn before a session is the
seed's choice, so no host app depends on any app's content or on another host app. Electron opens its window before its
executor is up and reports the executor's state to it (`executor-state`, `executor-start`), so a
failure to start is a screen with "Try again" rather than a dialog and a quit.

## Whitelabelling

An app can stand in for WE wherever WE names itself. While the app in use came in a bundle with a
`brand`, `appearance.brand` is that brand: the sidebar's mark, the sign-in screen, the window's
title and favicon, the About page, and every sentence in the shell that names the product read it.
Before a session, `BaseBoot` gives the window the title and favicon of the deployment's app when that
app brings a `base`; a session starts from them, so an app without a brand falls back to them too.
WE's own code is untouched — without a brand, everything says WE as before. Code that is not a
template (a toast, the failure screen) reads `currentProductName()` from `shared/bundles/brand.ts`.

- **Marks are SVG source, drawn as images.** Nothing in an image can run or load, and `readBundle`
  still refuses an SVG with script, event handlers, foreign HTML or a reference outside itself.
- **A sign-in screen of the app's own** (`bootScreen`) replaces `core:bootScreen`, in any layout,
  provided it has a way to type the password: the host's `CredentialField`, or WE's sign-in form,
  which holds it (see `protected-pieces.md`). `judgeBundle` judges it at the pre-sign-in tier it is
  drawn with, and refuses one with neither. Like the app's chrome, it can be taken at three depths:
  - **WE's, whole** — bring no `bootScreen`, and the app's theme and brand dress WE's screen.
  - **WE's parts in a frame of the app's own** — place `host.signIn.form` (whoever is signing in and
    the step they are on) and `host.signIn.accounts` (the other accounts on this device), with the
    app's own surface, corner and decoration around them. The form's words change through its inputs
    (`unlockLabel`, `passwordLabel`), each defaulting to WE's. Every step of signing in, and every
    fix to one, arrives in the app's screen as it does in WE's. Coasys's is this (`coasys/boot.ts`).
  - **The app's own entirely** — its own steps, read from `weApp.session.signInStep` (one answer for
    which step is showing), around the host's `CredentialField`. It then keeps up with every new step
    itself, and a step it lacks draws nothing.
- **Before anybody has signed in**, the library is out of reach, so the device keeps the brand, the
  sign-in screen and the themes of the app it last ran (`shared/bundles/deviceApp.ts`), the way it
  keeps the default theme. A fresh install has nothing kept and uses the deployment's own app (the
  seed's). Safe mode ignores both and draws WE's.
- **Its themes.** A template names the themes it is designed for in `meta.themeIds`, its default
  first. Choosing the app makes its first theme the agent's default at that moment; the app's first
  theme also stands in for an agent who has never chosen one. A choice made afterwards wins.

A deployment that builds a bundle in (`seed.bundles`) is whitelabelled by it from the first frame;
what its desktop builds are called and installed as is the seed's `desktop` block, not the bundle's
(see `docs/getting-started/seed-system.md`).

## A space not held

At a space's address the host draws the space's routes only once the space can be drawn. A space
this person has not joined, and a dataset another app made that is not a WE space yet, get the
host's **space gate** instead (`core:spaceGate`, anchor `space-route`): in place of the space's
routes, not over them, so no space template mounts and none of its `$query`s is asked of a dataset
that is not there or not WE's. While neither is settled — a reload, with the dataset list still
arriving — nothing is drawn. The rule is `spaceGateFor` in `@we/schema-shared`, and
`docs/spec/template/routing.md` ("A space not held") specifies it.

The gate WE draws places two of WE's own parts, one for each case: `host.spaceGate.join` (what the
space is, the button that joins it, how a slow join is going and why one failed) and
`host.spaceGate.initialize` (setting up another app's dataset as a WE space). Which case stands is
`weApp.spaces.spaceGate` (`join`, `initialize`, `pending` or nothing). The gate is not a safety prompt,
so it can be redrawn at two levels:

- **A deployment** replaces the slot with `seed.host.ui.spaceGate`, drawn as WE's chrome is.
- **An app** brings `spaceGate` in its bundle, drawn while that app is in use, with the app's own
  bag — judged at the app tier by `judgeBundle`, as the app is, and listed among what the install
  adds. Safe mode draws WE's.

Either places the two parts to keep their steps. The parts are WE's and drawn with WE's own grants
whatever frame is around them, so a press on WE's join button joins at once: the person asked, on
WE's screen. A join a stranger's template asks for itself (`navigation.joinSpace`) is put to the
person first, in the host's own prompt.

## A space's panel

The gear beside a space opens the space-settings dock. What it draws is the app's: a bundle's
`spacePanel`, drawn while that app is in use with the app's own bag, judged at the app tier by
`judgeBundle` and listed among what the install adds. An app that brings none gets WE's panel. The
dock's body is the host's `SpacePanel` component, which picks between the two and switches bags;
safe mode draws WE's.

An app keeps one of WE's panels by placing it as a part. `host.spacePanel.settings` is the tabbed
settings (about, people, appearance, features, words, workflows, status), drawn with WE's grants
whatever is around it. Coasys places it, so its settings stay as they are while WE's own panel
changes.

## Making a space

The dialog a new space is made in works the same way: a bundle's `createSpace`, judged at the app
tier and drawn with the app's bag while somebody is making a space (`shellStore.createSpaceOpen`),
or WE's. The overlay holds the host's `CreateSpaceDialog` component, which picks between them.

`host.createSpace.form` is the single sheet with every setting on it: picture and cover, name,
description, place, who the space is for, how it syncs, the globe, and what it starts with. Coasys
places it.

WE's own (`createSpaceDialog`) asks the name, who the space is for, what it starts as — one of the
social DNAs with `startsAs`, or nothing — and what else it begins with, then says in a line what the
space will have. The cover, the place, the globe and how it syncs wait behind "More options", whose
closed row sums up what they are set to.

## What a space made in the app starts with

A bundle's `starters` are space starters in the format a seed's `spaceStarters` take
(`spaceStarter.ts` in `@we/schema-shared`, which `readBundle` checks them against). A starter names
the bundle's own template and theme by their ids in the bundle (`"defaultTemplateId": "space"`), and
they land on the bundle's pieces (`coasys--space`).

The create dialog lists the **social DNAs** a space can install, from one registry
(`weApp.spaces.socialDna`, built by `socialDnaList` in `packages/app-shell/src/shared/bundles/socialDna.ts`):

1. one entry for every bundle the seed builds in, with the bundle's own name, description and icon.
   Nothing filters the list by what a bundle holds. A bundle's first starter is what a space gets
   from it beside its record types, workflows and sections;
2. one entry for each of the seed's own starters (`spaceStarters`), unless the app in use came in a
   bundle that brings a starter of its own.

Each row has a checkbox and says what it brings, counted from its records and shapes, so the line
cannot drift from what it writes. The app in use is ticked until somebody ticks otherwise
(`weApp.spaces.defaultSocialDna`): a space made inside Coasys is meant to have the Coasys bundle's Social
DNA, listed as "Discussions", but a
space is the community's, so the dialog shows what is ticked rather than applying it silently. None
ticked is an empty space: no task states, reactions, canvas or board, drawn with the agent's own
default template and theme. The ticked ids are the one list `createSpace` takes; an id that is not in
the registry is refused before a space exists. A space's settings list the same entries under
Vocabulary, the ones it already has marked and an Add for the rest.

A marketplace would add entries to the same list, in the same shape; nothing that reads it changes.

**Only a built-in bundle's starters are offered.** One installed from a file is somebody else's, and its
starter would write into the space for everyone in it, so it is left out until choosing it can say
so. A starter applies to new spaces only: changing one never changes a
space made from an earlier version. Where more than one entry with a starter is ticked, each writes
its own records; the space takes one template of its own, one starting policy and the form's input
setting from the first that names one, and the settings of all of them, a later entry's winning.

**A space made with a bundle's social DNA ticked is set up for it.** Ticking it is choosing the
app: the space gets the bundle's record types and workflows and has its sections switched on, as
"Set up a space…" would do, and the dialog's line counts them among what the kit includes. An empty
space gets none of it, and a dataset turned into a space is set up from Settings like any other.

A built-in bundle's record types are not built in, so its starter may only write records of the
space's own schema; the app shell's starter tests check every built-in starter the way `validate:seed` checks
a seed's.

## What an installed app may do

An app somebody installed is drawn around every space, but it is a stranger's work, so it is not drawn
as WE's own chrome. Three tiers, all in `templateSurface.ts`, and the choice between them in
`shared/bundles/appTier.ts`:

- **`APP_TIER`** — WE's chrome less `runtime-admin` (trusting another agent, importing a database, the
  AI endpoint and its key), `editor` and `chrome-only` (the docks' geometry and drags, the host's own
  questions — which screen to share, whether a delete goes ahead — the links into a space, and every
  member a module keeps for its own panel). The most an install can grant. An app, its pages and its space templates are
  judged against it, and the install prompt lists what they reach inside it. What an app's chrome
  needs of the host's — its views, the space's settings, the dialogs for a new space, the module
  launchers — is the `shell` contract; whether a panel covers the window, which an app's rail hides
  for, is `weApp.layout.panelMaximised`, in `view-state`.
- **Which spaces the person is in** — `shell.spaces`, keeping them in order (`shell.reorderSpaces`)
  and the dataset list behind them — is the `spaces` group. An app reaches it when the person agrees
  at install, as any group; a space template never does, so it sees only the space it is in. The
  exception is a few built-ins that ship holding it (`shared/registries/builtInGrants.ts`: the Cards
  and Globe views, and the Default template's home route, which lists your spaces); a fork of one is
  a stranger's work and does not.
- **What was agreed.** A signed installed app is drawn with `APP_TIER` cut to the groups the person
  agreed to at install (`BundleGrant.groups`), so an app that reaches further after a change nobody
  agreed to finds the rest absent. An unsigned one, or one whose signature failed, is unverified and
  drawn at the space tier whatever was agreed: with no key to hold to, nothing agreed for one file can
  follow it to the next. A built-in bundle is drawn at `APP_TIER` whole: the deployment chose it and
  nobody was asked. An installed bundle with no grant on record — an install from before grants were
  kept, or a fork whose bundle has been removed — is drawn at the space tier; installing it again
  records what it reaches.
- **`PRE_SIGN_IN_TIER`** — an app's own sign-in screen: `session`, `appearance` and `navigation`,
  fixed, since what somebody agreed to is in their settings, which open only after sign-in.
- **`BASE_TIER`** — an app's screens before a session (`base`): the sign-in screen's three, and
  `keys` and `devices`, which those screens are for (the identity's recovery words and custody, and
  its devices). Fixed for the same reason, and never `APP_TIER`, which assumes a session and grants
  what such a screen has no business with (a space's administration, the library).

Which tier is chosen by where the app came from, at the render site — never by anything the app says
about itself. The library record it was read from says that: its `origin`. An app template installed from the
marketplace on its own, rather than in a bundle (any origin but made here or `bundle`) is a stranger's, drawn at the space tier, which is
also what its install showed the person. The library marks it so as it reads the record
(`TemplateSchema._fromStranger`) and drops any `source` it carries, so a listing naming a bundle's id
gets nothing of that bundle's; installing one keeps no `source` either, since only a bundle install
writes it. For the rest, the bundle the record says brought it (`TemplateSchema.source.bundle`) picks
between the tiers above. A fork keeps both, so a fork of an installed app is still drawn as that app's,
and a fork of a stranger's is still a stranger's. WE's own apps, and one somebody made here, stay
chrome.

The bag an installed app is drawn with is the one a space template gets, apart from the groups:
actions other than ambient ones run only while somebody is doing something, and a destructive one
waits for the host's own question (`buildStrangerBag`).

**WE's parts inside an app are WE's.** `host.sidebar`, `host.rail`, `host.signIn.form` and
`host.signIn.accounts` are drawn by `HostPartBody` with the chrome bag, not spliced into the app's
tree — grants follow authorship (`capabilities-and-surfaces.md`). So Coasys's sign-in screen, which
places WE's sign-in form, keeps the form's AI setup step though neither the screen nor the app could
name one member of it. A placement's inputs are worked out with the placing tree's bag and reach the
part only as values. An app's own sign-in screen is drawn by `AppSignInScreen`, with the pre-sign-in
bag, in the boot-screen slot.

## Not yet

Updates that reach a subscriber without the bundle being installed again. Subscribed versus forked. A grant per group the person
can refuse at install, rather than all or nothing.
