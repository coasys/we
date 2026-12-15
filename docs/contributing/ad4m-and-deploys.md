# How WE builds against ad4m, and how it is released

WE depends on two ad4m packages: `@coasys/ad4m` (the SDK) and `@coasys/ad4m-connect` (the connection
UI, which bundles its own copy of the SDK). This document explains who builds and releases WE, which
ad4m each build uses, and how a WE change reaches a release.

## Who builds what

**ad4m builds, releases and deploys WE.** ad4m pins one WE commit in its `we.ref` file, fetches WE only
in the jobs that build it, and builds it with the SDK, connect, executor and custody service of its own commit. The
desktop app, the Android APK, the iOS TestFlight build, `we-web` on Netlify and `@we/agent-tools` all
come from there.

This repository keeps its fast checks (`build.yaml`: lint, typecheck, unit and browser tests), its
housekeeping workflows, and one Netlify preview of each pull request. It has no other build, release
or deploy step.

## The one rule for this repository

**Every build made from this repository uses the ad4m its root `package.json` pins.** Local
development, CI, the preview and the live tests you run here all come from that one ad4m commit, so
they cannot disagree. A build ad4m makes does not use the pin: it replaces the two packages with the
ones in its own tree.

The pin is a promise: "this WE was built and tested against this ad4m". Merging the PR that set it
is the confirmation.

## What the pin is

The root `pnpm.overrides` entries for `@coasys/ad4m` and `@coasys/ad4m-connect`. Nothing else declares
a version: workspace packages say `"*"`, and the override decides what every one of them installs.
The pin is one of two kinds:

| Kind         | Looks like                                               | Pinned by                                 |
| ------------ | -------------------------------------------------------- | ----------------------------------------- |
| **Snapshot** | `https://pkg.pr.new/coasys/ad4m/@coasys/ad4m@<full sha>` | `dev`, and every feature PR               |
| **Version**  | `0.13.1-staging.2`                                       | `main`, where the gate refuses a snapshot |

ad4m publishes a snapshot of both packages to pkg.pr.new for every commit on its `dev` and every PR
head (not from forks), a few minutes after the push, and keeps them for at least a month. A snapshot's
own `package.json` carries the release's version and no commit, so **the commit is only in the URL**.

`scripts/ad4m-pin.mjs` is the one reader of the pin. Every workflow and script that needs to know
which ad4m WE is on asks it, rather than reading the override: `node scripts/ad4m-pin.mjs` prints the
kind and the commit or version, and `--commit` prints the ad4m commit either way (for a version, the
`gitHead` npm recorded). It refuses a short sha, the two packages on different commits, or anything
that is neither form.

pnpm records no integrity for a tarball URL, so a frozen install would accept whatever bytes the URL
served. `pnpm bump:ad4m` therefore writes each snapshot's `sha512` into `pnpm-lock.yaml`, where pnpm
keeps it and enforces it, and the merge gate fails a lockfile without it. A plain `pnpm install` that
re-resolves the snapshot can drop it: run `pnpm bump:ad4m <commit>` to put it back.

## How a WE change reaches a release

1. The WE PR merges into `dev`.
2. ad4m's bump PR moves the WE pin (`we.ref`) to `dev`'s head. A bot there keeps one such PR open, and
   ad4m's CI builds every target from it and runs WE's live tests against the executor it built.
3. Merging it puts the change on ad4m `dev`, and it ships with ad4m's next **staging release** (a push
   to ad4m's `staging`). A production release follows with ad4m's `main`.

So a WE change is not on any deployed site, or in any app, until ad4m has moved to it.

|                | Built by        | From                  | ad4m used        | Goes to                                     |
| -------------- | --------------- | --------------------- | ---------------- | ------------------------------------------- |
| **Preview**    | this repository | the PR's branch       | the PR's pin     | `deploy-preview-<N>--coasys-we.netlify.app` |
| **Staging**    | ad4m            | `we.ref` on `staging` | that ad4m commit | Netlify staging, and ad4m's staging release |
| **Production** | ad4m            | `we.ref` on `main`    | that ad4m commit | `coasys-we.netlify.app`, and ad4m's release |

`netlify.toml` cancels every Netlify build of this repository but a pull request's preview. The
preview writes `/build-info.json`: the WE version and branch, and which ad4m it was built against —
the kind of pin, and its commit. The page logs the same line to the console.

## What ad4m's build sets

ad4m's build calls the same scripts a person does (`pnpm build:web`, `build:electron`, the Capacitor
sync and Gradle). Everything it supplies comes through the environment:

| Variable                                             | What it replaces                                                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `AD4M_EXECUTOR`                                      | The executor: packaged into the desktop app, and run by the live tests                                       |
| `AD4M_CUSTODY`                                       | A prebuilt `ad4m-custody` for the desktop app, in place of building the pinned commit's                      |
| `AD4M_CHECKOUT`                                      | Build the custody crates from this ad4m checkout (desktop, and Android's `ad4m-phone-custody`)               |
| `CARGO_TARGET_DIR`                                   | Where those crates are compiled                                                                              |
| `WE_SEED`                                            | Which deployment is built (`seeds/coasys.seed.json` for the Coasys apps)                                     |
| `WE_NETWORK`                                         | `staging` (unset too) or `production`: the one network the build belongs to, which names the app (see below) |
| `WE_DEV_FEATURES`                                    | `true` compiles in developer features                                                                        |
| `WE_RELEASE_*`, `WE_VERSION_CODE`, `WE_VERSION_NAME` | The Android release's signing key and version ([we-mobile](../../apps/we-mobile/README.md#build))            |

`WE_NETWORK` is the one input for the app's identity, and ad4m's `scripts/build-we.sh` sets it from the
network of the seed its executor compiles in, so the app and its executor cannot disagree. A production app
keeps the seed's names; a staging app is another app on the same machine: product name + " Staging",
application id + `.staging` (Electron `appId`, Tauri identifier, Android `applicationId`, iOS bundle id),
and its executor's data folder gets `-staging` (`~/.ad4m-staging`). Its `userData` follows the product name,
so it is separate too. So is its desktop custody service (`ad4m-custody --network`, which both desktop apps
pass): a production app keeps its sealed master keys and pending incepts in `coasys-production/custody`
beside staging's `coasys/custody`, and its keychain / Secret Service items start with `production:`.
Staging keeps the folder and names of the builds made before the split, which were staging builds, so a
production app never sees their keys. A direct iOS
build (`cap sync`, `xcodebuild`, no ad4m script) is a staging app: the Xcode project's `APP_BUNDLE_ID` and
`APP_DISPLAY_NAME` default to staging's, and `build-we.sh` overrides them for production. The apps of the two
networks share no data folder, custody folder or secret-store item; they run the same machine's other
services (ports, the OS keychain itself) side by side. There is no switch in the app: a build uses the identity store of its network and
refuses the other's (ad4m `runtime_service::Network`).

Its `link:` overrides for `@coasys/ad4m` and `@coasys/ad4m-connect` change what the lockfile must
record, so its install is not a frozen one.

## A WE change that needs an ad4m change

Pin the ad4m PR's snapshot in the WE PR:

```sh
pnpm bump:ad4m '#<N>'          # or the ad4m PR's URL
```

That PR's head is then what the preview and CI run against — the ordinary path, with nothing paired,
nothing built from source, and nothing to write in the description. Pushing to the ad4m PR does not
move the pin: run the command again to pick up its new head. The gate's summary says on each run when
the ad4m PR has commits the WE PR does not pin yet.

| Step | What you do                                    | What happens                                             |
| ---- | ---------------------------------------------- | -------------------------------------------------------- |
| 1    | `pnpm bump:ad4m '#<N>'` in the WE PR, and push | Every check and the preview run against that ad4m change |
| 2    | Review and test on the preview                 | You see the two halves working together                  |
| 3    | Merge the ad4m PR first, then re-run the gate  | The gate passes, or its summary says what to run         |
| 4    | If asked, `pnpm bump:ad4m dev`, and push       | The WE PR pins ad4m `dev`, which now has the change      |
| 5    | Merge the WE PR                                | `dev` moves to a pin that is on ad4m `dev`               |

**A PR pinning an ad4m change cannot merge until that change is on ad4m `dev`.** The required check
**`PR tasks / Not waiting on ad4m`** reads the pin (`scripts/ad4m-gate.mjs`). For a snapshot it passes
when both hold:

1. **The pinned commit is on ad4m `dev`.** An unmerged ad4m PR's head is not, so a WE PR that needs
   it waits. While it fails, the check names the ad4m PR.
2. **It is the base branch's pinned commit, or a descendant of it.** So a PR started on an older ad4m
   cannot move `dev`'s pin backwards. It fails with `pnpm bump:ad4m dev` as the fix.

ad4m merges PRs with merge commits, so once the ad4m PR merges its head is on `dev` and rule 1 holds
with no change in WE. Nothing here runs when that happens: re-run the job on the WE PR, or push. When
it still refuses a merged ad4m PR (squash-merged, or behind `dev`'s pin), its summary names the command
to run. Pinning an older head of an open ad4m PR never blocks, since it can be deliberate. Nothing
pushes to anyone's branch.

A version pin passes when it contains the base's snapshot, if the base pins one, and otherwise
always. A snapshot passes rule 2 by default when the base pins a version
(versions come from ad4m's `staging` branch, which no `dev` commit descends from). Into `main`, only
a version passes.

**The PR list shows which PRs are waiting.** A PR whose pin is an ad4m commit not on ad4m `dev` yet
carries the **`waiting on ad4m`** label. Nobody sets it by hand: the gate puts it on or takes it off
each time it runs. A PR from a fork gets none, since its run cannot write labels.

**Import the new SDK API directly.** The PR installs the ad4m change it needs, so there is no reason
to declare its types again in WE or check at runtime whether a method exists: the checks run against
the real thing.

To try an ad4m change in WE with no WE change to go with it, open a draft WE PR with
`pnpm bump:ad4m '#<N>'` and nothing else. Close it when you are done. An ad4m change with no PR has
no snapshot unless it is on ad4m `dev`: open a draft ad4m PR to get one. A PR from a fork gets none.

## Moving the pin

ad4m publishes a snapshot of both packages on every push to its `dev`. Nothing moves WE's pin by
itself: move it when WE needs something newer, for local development, CI and the preview. Run
`pnpm bump:ad4m dev`, run `pnpm verify:ad4m` against that commit's executor, check the preview, and
open the change as its own PR, so a breakage points at one cause. A feature that needs a new ad4m
pins it inside its own PR instead, as above: the feature and the ad4m it depends on are one change.

`pnpm-lock.yaml` has no merge driver: resolve a conflict between two pin moves by taking either side
and running `pnpm bump:ad4m <the commit you want>`.

This repository's ad4m pin serves only its own development and CI; it does not decide what ships.
ad4m builds the commit of `we.ref` against its own SDK, so an ad4m change
that breaks WE shows up in ad4m's CI.

### What `pnpm bump:ad4m` does

| Target                        | Pins                                                         |
| ----------------------------- | ------------------------------------------------------------ |
| `dev` (the default)           | the snapshot of ad4m `dev`'s head                            |
| `<sha>`, short or full        | the snapshot of that commit, written as the full sha         |
| `'#<N>'`, or an ad4m PR's URL | the snapshot of that PR's head                               |
| `staging`                     | the newest version published from a commit on ad4m `staging` |
| `<version>`, or an npm tag    | that version                                                 |

It rewrites the root `pnpm.overrides` (and nothing else), runs `pnpm install`, writes a snapshot's
integrity into the lockfile, and prints the ad4m commits since the old pin for the PR description.
It moves the Rust manifests that take ad4m's crates (`ad4m-custody` for the Tauri app, `ad4m-phone-custody` for the
phone app, in `apps/we-tauri/src-tauri/Cargo.toml.template` and `apps/we-mobile/rust/Cargo.toml`) to the same commit,
and updates the phone crate's lockfile while its manifest or lockfile is behind it. Electron has no manifest:
`apps/we-electron/scripts/build-custody.mjs` builds `ad4m-custody` from the pinned commit into
`~/.cache/we/ad4m-custody/<commit>/` (set `AD4M_CHECKOUT` to build from a local ad4m checkout instead).
`--lockfile-only` updates `pnpm-lock.yaml` without installing.

It refuses:

- a target not published for **both** packages: a snapshot not there yet, or a version published for
  one and not the other, or for both from different commits. The app's client is the SDK inside
  ad4m-connect, so an SDK from one commit and a connect from another is a combination nobody tested.
- a target older than the current pin, unless given `--allow-older`: one whose commit adds nothing to
  the pin's, or a version published before the pinned one. The second catches a version from another
  branch, which carries a few commits of its own and so looks newer by commit however old it is.
- a version replacing a snapshot that it does not contain, unless given `--allow-older`: it would
  hold an older ad4m than `dev` was tested against.

When ad4m's CI is still building the executor for the commit, it warns and goes ahead: WE downloads
the executor ad4m publishes, so until that build finishes the executor would have to be compiled.

**Which version is newest is decided by branch, not by npm tag.** ad4m tags a prerelease `next` and a
release `latest`, and either tag can also hold a build somebody published by hand from a feature
branch. So `pnpm bump:ad4m staging` takes the newest version, by publish time, whose recorded commit
(`gitHead`) is on ad4m's `staging`.

### What `pnpm verify:ad4m` checks

It runs WE's live tests (`pnpm --filter @we/backend-ad4m test:live`) against a real executor. There
are three files in `packages/backend-system/ad4m/tests/live/`, and any one failing means do not
merge the bump.

**`capabilities.live.ts`.** WE declares what the ad4m executor can do natively (`ad4mCapabilities`
in `@we/backend-ad4m`), so it can refuse a query ad4m would answer wrongly instead of showing wrong
rows. Nothing else checks that declaration against ad4m. For each claim (each operator, sort,
traversal, and so on), it runs one query against the executor and the same query against WE's
in-memory engine over the same records, then compares, printing a table at the end:

| Result                 | Meaning                                     | Action                                 |
| ---------------------- | ------------------------------------------- | -------------------------------------- |
| **holds**              | The answers match                           | None                                   |
| **claimed but fails**  | The declaration is wrong, or ad4m regressed | Do not merge the bump                  |
| **not claimed, works** | ad4m can do something WE does not use       | Consider claiming it, in a separate PR |

Only "claimed but fails" fails a test; "not claimed, works" is reported, not failed.

**`conformance.live.ts`.** The suite every backend runs (`@we/backend-conformance`): records,
relations and live queries through the backend's ports. The cases ad4m is known to fail are listed
in that file with what is wrong, and run inverted — they pass while the gap is open, and fail when
an ad4m change closes it, which is the cue to delete the entry.

**`mentionWaker.live.ts`.** A bot is woken when a person @mentions it in a WE channel: the bot
configures its waker as the AD4M plugin does (`get_mention_waker_config` over the executor's MCP
endpoint, opened by `@coasys/ad4m`'s `WakerSubscriptionManager`), and what a person writes arrives
signed by a second agent, as sync delivers it. A mention is the `we://mention` link to the bot's
DID, never the name in the text: a post through WE's own `writePost` (the link from its root) and
a feed line written as a module writes one (the link from the line) each wake the bot, labelled by a
name in no profile or by a shortened DID. The bot's own post mentioning itself does not. It never
writes to an agent it did not create: against an executor already running it only reads the agent's
profile, and its last case checks that the profile is as it found it.

They share one executor in a temporary directory, on free ports, with MCP on and no network, removed
afterwards. It runs multi-user, as a hosted node does, and the tests run as an account signed up on
it (`startExecutor` and `signUp` in `@we/e2e`; [End-to-end tests](../testing/e2e.md) has the rest of
WE's live tests). Which binary is chosen as for the app (see
[The executor you run locally](#the-executor-you-run-locally)): the pinned one by default, which
`pnpm ad4m:executor` downloads. `AD4M_LIVE_URL` with `AD4M_LIVE_TOKEN` uses one already running
instead, its agent unlocked, with `AD4M_LIVE_MCP_URL` naming its MCP endpoint for the waker test
and `AD4M_LIVE_OPERATOR_TOKEN` the operator's credential for the calls an account may not make.

It does not run in this repository's CI. ad4m's CI runs WE's live tests against the executor it
built, on a PR that moves `we.ref`. So run it yourself before merging a pin move, or a PR
that touches the backend packages or the entities.

### The executor you run locally

The pin installs the client, and the executor has to come from the same ad4m commit. A binary from
another one starts without complaint, and the mismatch shows up somewhere else: a WS method that
does not exist, a call that hangs, a feature that is in the code and absent at runtime. So
`scripts/ad4m-executor.mjs` chooses the executor for the Electron app, the live tests and
`pnpm setup-workspace` alike, first match wins:

| Source                                 | When                                                  |
| -------------------------------------- | ----------------------------------------------------- |
| `AD4M_EXECUTOR=<path>`                 | ad4m's build, or a one-off run against another binary |
| The seed's `ad4m.executorPath`         | You are changing ad4m and run your own build          |
| The pinned commit's download (default) | Everything else                                       |

```sh
pnpm ad4m:executor                       # make sure it is there, downloading the pinned one if not
node scripts/ad4m-executor.mjs --path    # print which binary would run
```

The pinned one is the executor ad4m's CI built for that commit, which
`scripts/ad4m-executor-download.mjs` fetches from
`https://executor.ad4m.dev/<commit>/manifest.json` with no credentials and checks against the sha256
the manifest records. It is kept in a cache outside the repositories, one directory per commit:
`~/.cache/we/ad4m-executor/<commit>/ad4m-executor` (under `$XDG_CACHE_HOME` when that is set).
A version pin's commit is its npm `gitHead`. With npm out of reach, the resolver runs the commit
that the Rust manifests (`apps/we-mobile/rust/Cargo.toml`, `apps/we-tauri/src-tauri/Cargo.toml.template`) name, which `pnpm bump:ad4m` writes with every pin, so a cached
executor still starts offline. An unknown version still fails.
Keyed by commit, a file there is that commit's executor, so nothing has to be checked: switching to
a branch that pins another commit finds it, or downloads it once, and every WE checkout on the
machine shares the cache. The five most recently used commits are kept. `pnpm dev:electron` runs the
same command first, without failing: it downloads what is missing and otherwise says what is wrong
and starts the app anyway.

Build from source only when you are changing ad4m itself, or where nothing can be downloaded (macOS,
or a commit too old to have a published executor): in the ad4m checkout, check out the commit
`node scripts/ad4m-pin.mjs --commit` prints, or your own branch, run
`cargo build --release --bin ad4m-executor`, and point a seed's `ad4m.executorPath` at
`target/release/ad4m-executor` — for one run, `AD4M_EXECUTOR` does the same without editing the
seed. Nothing checks that build against the pin; the command says so each time it runs one.

## Why this shape

| Decision                                      | Reason                                                                                                                                                                                    |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pin a commit, not "ad4m `dev`"                | A build from a moving branch changes when ad4m changes, with no WE commit. It cannot be reproduced, and CI never tested it. A snapshot is one commit, and the lockfile records its bytes. |
| ad4m builds and releases WE                   | One commit holds the app, the SDK and the executor it ships with, so a release cannot pair a WE with an ad4m it was not built with.                                                       |
| Snapshots for `dev`, versions for `main`      | Every ad4m commit is published, so the pin can move as often as is useful. A snapshot expires and a version does not.                                                                     |
| A PR needing an ad4m change pins its snapshot | The preview and CI then test the change the PR needs, through the ordinary build. There is no paired build, no description block, and no from-source workflow to keep.                    |
| The merge gate reads the pin                  | Whether a PR waits on ad4m can be asked of GitHub — is the pinned commit on ad4m `dev` yet — rather than of the author. A branch in another repo still never decides what WE builds.      |
| The pin cannot move backwards                 | A PR started on an older ad4m would otherwise quietly undo ad4m changes `dev` already has.                                                                                                |
| Core and connect from one commit              | The app's client comes from ad4m-connect's bundled SDK. A connect from another commit leaves the running client different from the SDK WE typechecks against.                             |
| Integrity in the lockfile                     | pnpm records none for a tarball URL. Without it, changed bytes at the same URL would install silently.                                                                                    |
| Bump through a PR                             | CI and a preview check a new ad4m before it reaches `dev`.                                                                                                                                |
| Check capabilities with a script              | WE's declaration of what ad4m can do goes stale silently. One command at each bump catches that, and shows new capabilities too.                                                          |
| Executor chosen by the pin                    | The executor you run locally has to match the SDK you build against.                                                                                                                      |

## Needs from outside WE

| What                                                                                                                                           | Who              |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Keep `https://executor.ad4m.dev/<commit>/` for at least a few days after the commit (the host keeps 35), long enough for WE's first fetch      | ad4m maintainers |
| Point npm's `latest` tag at a real release. It points at `0.13.0-test-interpretation-2` today, so `npm install @coasys/ad4m` gets a test build | ad4m maintainers |
| Make the executor build on macOS again: `ort-sys` downloads an ONNX Runtime that is no longer published for macOS                              | ad4m maintainers |
