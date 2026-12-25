# Builds, deploys and releases

WE depends on two ad4m packages: `@coasys/ad4m` (the SDK) and `@coasys/connect` (the connection
UI, which bundles its own copy of the SDK). This document explains which ad4m each WE build uses,
where each build goes, and how a release is made.

## Two pipelines

**WE releases and deploys WE.** This repository builds WE from its own default seed (`we-seed.json`):
the Netlify previews, `dev` and production sites, the desktop release on a `v*` tag
(`electron-package.yaml`), the phone app's CI (`phone-app.yaml`), the `@we/agent-tools` release
(`agent-tools-release.yaml`), the ad4m pin bot (`bump-ad4m.yaml`) and the live tests
(`ad4m-live.yaml`). Two of these build the Coasys seed instead: the phone app's CI runs `pnpm build:coasys`
(`seeds/coasys.seed.json`), and the live tests' spaces job uses it too. Everything below that does
not say "ad4m builds" describes this pipeline.

**ad4m also builds the Coasys app, and only that.** ad4m pins one WE commit in its `we.ref` file,
fetches WE in the jobs that build it, and builds it with `seeds/coasys.seed.json` against the SDK,
connect, executor and custody service of its own commit: the Coasys desktop app, the Android APK and
the web app on the Coasys app's own Netlify site (not WE's `coasys-we` site). ad4m publishes its own GitHub release. A WE change reaches the Coasys app once
ad4m's bump PR moves `we.ref` to a commit that has it.

The two share no release, tag or Netlify site. WE only offers the inputs ad4m's build sets
([below](#what-ad4ms-coasys-build-sets)).

## The one rule

**Every WE build made from this repository uses the ad4m its root `package.json` pins.** The preview,
CI, the live tests and the desktop executor all come from that one ad4m commit, so they cannot
disagree. The exception is a manual `electron-package` run with `ad4m_ref` set: it packages the
executor of that ref, which is not compared with the pin, so that artifact was not tested with the
executor it carries. A build ad4m makes of the Coasys app does not use the pin: it replaces the two packages with
the ones in its own tree.

The pin is a promise: "this WE was built and tested against this ad4m". Merging the PR that set it
is the confirmation.

## What the pin is

The root `pnpm.overrides` entries for `@coasys/ad4m` and `@coasys/connect`. Nothing else declares
a version: workspace packages say `"*"`, and the override decides what every one of them installs.
The pin is one of two kinds:

| Kind         | Looks like                                               | Pinned by                                              |
| ------------ | -------------------------------------------------------- | ------------------------------------------------------ |
| **Snapshot** | `https://pkg.pr.new/coasys/ad4m/@coasys/ad4m@<full sha>` | `dev` most of the time, and every feature PR           |
| **Version**  | `0.13.1-staging.2`                                       | `staging`, `main` and releases, since it never expires |

`dev` holds a version for a while around each release, staging or production, until the next bump moves
it back to a snapshot.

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

## Where WE deploys

|                | Built from      | ad4m used                                               | URL                                         | For                                |
| -------------- | --------------- | ------------------------------------------------------- | ------------------------------------------- | ---------------------------------- |
| **Preview**    | the PR's branch | the PR's pin                                            | `deploy-preview-<N>--coasys-we.netlify.app` | reviewing a PR                     |
| **Dev**        | `dev`           | a snapshot of ad4m `dev`, or a version around a release | `dev--coasys-we.netlify.app`                | the team, and invited testers      |
| **Staging**    | `staging`       | the version the staging server runs                     | `staging--coasys-we.netlify.app`            | testing against `staging.ad4m.dev` |
| **Production** | `main`          | a published version                                     | `coasys-we.netlify.app`                     | the public                         |
| **Desktop**    | a release tag   | a published version, and an executor built to match     | GitHub releases                             | people running WE locally          |

Every web build writes `/build-info.json`: the WE version and branch, its universe, and which ad4m it
was built against — the kind of pin, and its commit. The page logs the same line to the console.

`scripts/netlify-build.sh` sets the universe (`WE_UNIVERSE`, below) from the branch: the `staging` build is a
staging build, with the staging hosting index and identity store. Every other web build, `main` included,
is a development build until production's services run.

## How a WE change reaches a release

1. The WE PR merges into `dev`. Its live tests (`ad4m-live.yaml`) run on the PR only when it changes
   a path the workflow lists (`packages/backend-system`, `packages/entities`, `package.json`, the
   executor scripts, and the module, app-shell, web, e2e and Coasys-seed paths for the calls job); a
   change elsewhere, such as `packages/query`, skips them. Run the workflow by hand from the Actions
   tab, or `pnpm verify:ad4m` locally, for such a change.
2. WE's own releases come from here: `dev` deploys to `dev--coasys-we.netlify.app`, `staging` is
   released by hand ([Releasing to staging](#releasing-to-staging)), and a production release is made as
   in [Releasing](#releasing).
3. The Coasys app gets it later: ad4m's bump PR moves `we.ref` to `dev`'s head, ad4m's CI builds every
   target from it and runs WE's live tests against the executor it built, and the change ships with
   ad4m's next staging release (a push to ad4m's `staging`), then production with ad4m's `main`.

| Pipeline | Built by        | From                             | Seed                     | Goes to                                                                         |
| -------- | --------------- | -------------------------------- | ------------------------ | ------------------------------------------------------------------------------- |
| WE       | this repository | the PR, `dev`, `staging`, `main` | `we-seed.json`           | WE's Netlify site (previews, dev, staging, production) and WE's GitHub releases |
| Coasys   | ad4m            | `we.ref`                         | `seeds/coasys.seed.json` | the Coasys app's own Netlify site and ad4m's GitHub release                     |

## What ad4m's Coasys build sets

ad4m's build calls the same scripts a person does (`pnpm build:web`, `build:electron`, the Capacitor
sync and Gradle). Everything it supplies comes through the environment:

| Variable                                             | What it replaces                                                                                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AD4M_EXECUTOR`                                      | The executor: packaged into the desktop app, and run by the live tests                                                                                   |
| `AD4M_CUSTODY`                                       | A prebuilt `ad4m-custody` for the desktop app, in place of building the pinned commit's                                                                  |
| `AD4M_CHECKOUT`                                      | Build the custody crates from this ad4m checkout (desktop, and Android's `ad4m-phone-custody`)                                                           |
| `CARGO_TARGET_DIR`                                   | Where those crates are compiled                                                                                                                          |
| `WE_SEED`                                            | Which deployment is built (`seeds/coasys.seed.json` for the Coasys apps)                                                                                 |
| `WE_UNIVERSE`                                        | `development` (unset too), `staging` or `production`: the one universe the build belongs to, which names the app and picks the hosting index (see below) |
| `WE_DEV_FEATURES`                                    | `true` compiles in developer features                                                                                                                    |
| `WE_RELEASE_*`, `WE_VERSION_CODE`, `WE_VERSION_NAME` | The Android release's signing key and version ([we-mobile](../../apps/we-mobile/README.md#build))                                                        |

`WE_UNIVERSE` is the one input for the app's identity and for the hosting index, and ad4m's `scripts/build-we.sh` sets it from the
universe of the seed its executor compiles in, so the app and its executor cannot disagree. A production app
keeps the seed's names; a staging app is another app on the same machine: product name + " Staging",
application id + `.staging` (Electron `appId`, Tauri identifier, Android `applicationId`),
and its executor's data folder gets `-staging` (`~/.ad4m-staging`); a development build
(`pnpm dev`, `electron:dev`, `tauri:dev`, a package built locally, WE's own CI) is the same with " Dev", `.dev` and
`-dev` (`~/.ad4m-dev`), custody in `coasys-dev/custody` with items named `development:…`. The Electron app also
serves its UI on a port per universe (production 9080, staging 9081, development 9082). Its `userData` follows the product name,
so it is separate too. So is its desktop custody service (`ad4m-custody --universe`, which both desktop apps
pass): a production app keeps its sealed master keys and pending incepts in `coasys-production/custody`
beside staging's `coasys/custody`, and its keychain / Secret Service items start with `production:`.
Staging keeps the folder and names of the builds made before the split, which were staging builds, so a
production app never sees their keys. The apps of the two
universes share no data folder, custody folder or secret-store item; they run the same machine's other
services (ports, the OS keychain itself) side by side. There is no switch in the app: a build uses the identity store of its universe and
refuses the other's (ad4m `runtime_service::Universe`).

Each universe also has its own hosting index, which the seed names (`hostingIndex`). The Coasys app's are
`https://hosting.coasys.app` (production), `https://hosting-staging.coasys.app` (staging) and
`https://hosting-dev.coasys.app` (development).
`scripts/seed.cjs` (`universeOf`) is the one reader of `WE_UNIVERSE`, and `__WE_UNIVERSE__` (`buildUniverse` in
`scripts/seed-vite.mjs`) hands its value to the client, which picks the index
(`packages/app-shell/src/shared/hosting/universe.ts`).

Its `link:` override for `@coasys/ad4m` changes what the lockfile must
record, so its install is not a frozen one.

## Which server each deploy can be used with

A deploy works with a server whose executor keeps data in the form that deploy's ad4m writes. ad4m can
change that form without changing its version number, so compare commits: the deploy's are in its
`/build-info.json`, and the staging server's is at `https://staging.ad4m.dev/status.json`.

WE's `staging` branch deploys to `staging--coasys-we.netlify.app`. It is released by hand
([below](#releasing-to-staging)), pinned to the ad4m version the staging server runs. Use that one with `staging.ad4m.dev`. `dev` and the previews of
pull requests pin ad4m's `dev`, which can be ahead of it.

**WE opens nothing on a server whose store is older than it writes for**, and the boot screen says so
(`packages/backend-system/ad4m/src/storeFormat.ts`). Opening a shared space brings its shapes up to
date, which would change them for everybody still using the older version. This covers the change of
ad4m#2166; a later change of form needs its own check there. A build from before the check is not
covered: a preview gets it once its branch has merged `dev`.

## Releasing to staging

`staging` takes `dev` as it is, pinned to the ad4m version the staging server runs, so the two can be
tested together.

1. In a PR into `dev`, pin that version: `pnpm bump:ad4m staging`, or `pnpm bump:ad4m <version>`.
2. Branch from `dev` as `release/we-staging-<date>`, and merge `staging` into it.
3. Open a PR from that branch into `staging`, and merge it with a merge commit. Netlify deploys it.

The staging server has to be running the same ad4m version. Compare its `status.json` with the deploy's
`/build-info.json`, as above.

## Releasing

Merging `dev` into `main` is a release. A production release does not go through `staging`.

1. On `dev`, pin a published ad4m version: `pnpm bump:ad4m staging` (the newest published from ad4m's
   `staging` branch) or `pnpm bump:ad4m <version>`. A PR into `main` that pins a snapshot cannot
   merge, and a tag that does fails to package: a snapshot expires, and a release must rebuild from
   its tag for as long as anyone needs it. The version must contain the ad4m commit `dev` was
   pinned to, or the release would ship an older ad4m than `dev` was tested against: both the bump
   and the merge gate refuse one that does not. ad4m publishes from `staging` after merging `dev`
   into it, so when no version qualifies yet, wait for the next one.
2. On `dev`, set `version` in the root `package.json` and in each `apps/*/package.json` (while WE is
   pre-1.0: `0.1.0-alpha.1`, `0.1.0-alpha.2`, …).
3. Open a PR from `dev` to `main` titled `Release v<version>`, and merge it with a merge commit.
4. Tag the merge commit and push the tag:
   `git tag -a v<version> origin/main -m "WE <version>" && git push origin v<version>`.

The tag starts `.github/workflows/electron-package.yaml`. It checks that the tag matches
`package.json` and that the pin is a version, fetches the executor ad4m published for the commit that version
was published from, packages the desktop app and publishes it as a GitHub release. When ad4m published
no executor for that commit, the run compiles one, which takes about 45 minutes. Desktop releases are
Linux only until the executor builds on macOS again. The next bump bot run moves `dev` back to a
snapshot.

## A WE change that needs an ad4m change

Pin the ad4m PR's snapshot in the WE PR:

```sh
pnpm bump:ad4m '#<N>'          # or the ad4m PR's URL
```

That PR's head is then what the preview, CI and the live tests all run against — the ordinary path,
with nothing paired, nothing built from source, and nothing to write in the description. Pushing to
the ad4m PR does not move the pin: run the command again to pick up its new head. Within the hour,
a comment on the WE PR says when its ad4m PR has commits it does not pin yet (below).

| Step | What you do                                    | What happens                                                            |
| ---- | ---------------------------------------------- | ----------------------------------------------------------------------- |
| 1    | `pnpm bump:ad4m '#<N>'` in the WE PR, and push | Every check and the preview run against that ad4m change                |
| 2    | Review and test on the preview                 | You see the two halves working together                                 |
| 3    | Merge the ad4m PR first                        | Within the hour the WE PR's gate re-runs, or the PR is told what to run |
| 4    | If asked, `pnpm bump:ad4m dev`, and push       | The WE PR pins ad4m `dev`, which now has the change                     |
| 5    | Merge the WE PR                                | `dev` moves to a pin that is on ad4m `dev`                              |

**A PR pinning an ad4m change cannot merge until that change is on ad4m `dev`.** The required check
**`PR tasks / Not waiting on ad4m`** reads the pin (`scripts/ad4m-gate.mjs`). For a snapshot it passes
when both hold:

1. **The pinned commit is on ad4m `dev`.** An unmerged ad4m PR's head is not, so a WE PR that needs
   it waits. While it fails, the check names the ad4m PR.
2. **It is the base branch's pinned commit, or a descendant of it.** So a PR started on an older ad4m
   cannot move `dev`'s pin backwards. It fails with `pnpm bump:ad4m dev` as the fix.

ad4m merges PRs with merge commits, so once the ad4m PR merges its head is on `dev` and rule 1 holds
with no change in WE. Nothing here runs when that happens, so the bump workflow's hourly `ready` job
asks (`scripts/ad4m-repin.mjs`): it re-runs the gate on a PR it now admits, and comments on one it
still refuses whose ad4m PR has merged — squash-merged, or behind `dev`'s pin — naming the command to
run. While the ad4m PR is still open, it also keeps one comment on a WE PR that pins an older commit
of it, saying how many commits behind its head it is and the command that catches up, and deletes
it once the pin catches up. That never blocks: pinning an older head can be deliberate. The gate's
summary says the same on each push. Nothing pushes to anyone's branch.

A version pin passes when it contains the base's snapshot, if the base pins one (above, under
Releasing), and otherwise always. A snapshot passes rule 2 by default when the base pins a version
(versions come from ad4m's `staging` branch, which no `dev` commit descends from). Into `main`, only
a version passes.

**The PR list shows which PRs are waiting.** A PR whose pin is an ad4m commit not on ad4m `dev` yet
carries the **`waiting on ad4m`** label. Nobody sets it by hand: the gate puts it on or takes it off
on each push, and the hourly job takes it off when the ad4m PR merges (and sets it on PRs from forks,
whose own runs cannot write labels).

**Import the new SDK API directly.** The PR installs the ad4m change it needs, so there is no reason
to declare its types again in WE or check at runtime whether a method exists: the checks run against
the real thing.

To try an ad4m change in WE with no WE change to go with it, open a draft WE PR with
`pnpm bump:ad4m '#<N>'` and nothing else. Close it when you are done. An ad4m change with no PR has
no snapshot unless it is on ad4m `dev`: open a draft ad4m PR to get one. A PR from a fork gets none.

## Keeping the pin current

| Step | Who            | What                                                                                            |
| ---- | -------------- | ----------------------------------------------------------------------------------------------- |
| 1    | ad4m CI        | On every push to ad4m `dev`, publish a snapshot of both packages                                |
| 2    | WE's bump bot  | Once a day, if ad4m `dev` has moved, open a PR pinning its head, listing the ad4m changes since |
| 3    | CI and preview | Build and test WE against the new commit, and run `pnpm verify:ad4m` (the `AD4M live` workflow) |
| 4    | A person       | Read the live tests' result, check the preview, and merge                                       |

**The bump bot** is `.github/workflows/bump-ad4m.yaml`. Once a day it runs `pnpm bump:ad4m dev` from
WE `dev`, and when ad4m `dev` has moved it pushes the result to the branch `bot/bump-ad4m`. So there is
at most one bump PR open, and it always names the newest commit: a later run updates it rather than
opening another. Merging it ends it. To run it now, use "Run workflow" on the workflow's page in the
Actions tab.

It also keeps an open bump PR worth reading. When a feature PR moves `dev`'s pin to the bump's
commit or past it, the bot closes the bump, since there is nothing left in it to merge. When a pin
move on `dev` leaves the bump conflicting but still ahead, the bot rebuilds it on `dev` with the same
commit and runs CI again. Both happen on the daily run, so a bump PR may look stale for up to a day.

Daily rather than on every ad4m push, because each bump is a lockfile change that conflicts with
every open PR that also moves the pin. `pnpm-lock.yaml` has no merge driver: resolve such a conflict
by taking either side and running `pnpm bump:ad4m <the commit you want>`.

It opens the PR as `github-actions`, which needs the repository setting "Allow GitHub Actions to
create and approve pull requests" (Settings → Actions → General). A PR opened that way starts no
workflows by itself, so the bot starts CI, the live tests and the pin gate on the branch, and the
checks appear on the PR as usual. **A workflow with a required check has to be in that list**: a
required check that never reports blocks the bump PR for good.

**A routine bump** (WE catching up, with nothing in WE needing the new commit) is the bot's PR, on
its own, so a breakage points at one cause. **A feature that needs a new ad4m** pins it inside its own
PR instead, as above: the feature and the ad4m it depends on are one change.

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
The bot runs it with `--if-newer` (a target it cannot move to yet ends the run quietly),
`--lockfile-only` (updates `pnpm-lock.yaml` without installing) and `--pr-body <file>`.

It refuses:

- a target not published for **both** packages: a snapshot not there yet, or a version published for
  one and not the other, or for both from different commits. The app's client is the SDK inside
  @coasys/connect, so an SDK from one commit and a connect from another is a combination nobody tested.
- a target older than the current pin, unless given `--allow-older`: one whose commit adds nothing to
  the pin's, or a version published before the pinned one. The second catches a version from another
  branch, which carries a few commits of its own and so looks newer by commit however old it is.
- a version replacing a snapshot that it does not contain, unless given `--allow-older`: a release
  would ship an older ad4m than `dev` was tested against.

And with `--if-newer`, as the bot runs it, it waits for a commit whose executor ad4m's CI is still
building: WE downloads the executor ad4m publishes, so pinning a commit before its build finishes
would mean compiling it instead. A commit whose build has finished goes ahead whether or not it
published one. By hand the same case is a warning, and the bump goes ahead.

**Which version is newest is decided by branch, not by npm tag.** ad4m tags a prerelease `next` and a
release `latest`, and either tag can also hold a build somebody published by hand from a feature
branch. So `pnpm bump:ad4m staging` takes the newest version, by publish time, whose recorded commit
(`gitHead`) is on ad4m's `staging`.

### What `pnpm verify:ad4m` checks

It runs WE's live tests (`pnpm --filter @we/backend-ad4m test:live`) against a real executor. The
files are in `packages/backend-system/ad4m/tests/live/`, and any one failing means do not merge the
bump. Three are described here. Each of the others holds one behaviour or a bug that was fixed, and its
opening comment says which.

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
afterwards. It runs multi-user, as a hosted node does, and the tests run as a tenant that joined it
with a key (`startExecutor` and `mintTenant` in `@we/e2e`, which need ad4m's `identity-store` and holder through `AD4M_TARGET_DIR`; [End-to-end tests](../testing/e2e.md) has the rest of
WE's live tests). Which binary is chosen as for the app (see
[The executor you run locally](#the-executor-you-run-locally)): the pinned one by default, which
`pnpm ad4m:executor` downloads. `AD4M_LIVE_URL` with `AD4M_LIVE_TOKEN` uses one already running
instead, its agent unlocked, with `AD4M_LIVE_MCP_URL` naming its MCP endpoint for the waker test
and `AD4M_LIVE_OPERATOR_TOKEN` the operator's credential for the calls an account may not make.

It also runs in CI, as the `AD4M live` workflow (`.github/workflows/ad4m-live.yaml`): on a PR that
touches the backend packages, the entities or the pin, on `dev` after such a merge, and on the bump
bot's branch. CI runs the suite in three parts at once, each on its own runner with its own executor,
split by test name: the two operation-vector groups of `conformance.live.ts`, and the rest. The
executor comes from the `.github/actions/ad4m-executor` action the desktop package uses too, so the
tests run the binary the app ships. It is cached by commit, and on a miss it is
**downloaded**: ad4m's own CI compiles the executor for every pushed commit and serves it at
`https://executor.ad4m.dev/<commit>/manifest.json`. `scripts/ad4m-executor-download.mjs` fetches
that from the commit alone, with no credentials. ad4m signs each manifest (`manifest.json.sig`,
`ssh-keygen -Y sign`, namespace `ad4m-executor`), and the script verifies that signature against the
key pinned in `.github/executor-signers` before it reads the manifest, then checks the binary
against the sha256 the signed manifest records. A missing or wrong signature, or a binary that does
not match, fails the step; so does a pin that lists no key ("no executor signing key is pinned").
That takes seconds. Only a commit with nothing to download is compiled, which takes the better part
of an hour: one built before ad4m published executors, one whose file has been removed (kept 35
days), or a macOS build, which ad4m does not publish. A commit published before ad4m signed its
executors has a manifest and no signature, so it is refused, not compiled: when the ad4m pin names
such a commit, move the pin to a signed one (`pnpm bump:ad4m`). The key is set and rotated in ad4m
(`.circleci/AGENTS.md`, "Executor signing key"); put the same line in `.github/executor-signers`.

A cache saved on `dev` serves every PR, and one saved on a PR serves only that PR. So when the bump
bot moves to a new commit, it first fetches that commit's executor into `dev`'s cache (the `AD4M
executor` workflow, `.github/workflows/ad4m-executor.yaml`), and only then starts CI on its branch.
Runs on the same commit wait for one another rather than fetch twice, so the bump PR's run, any PR
moving to the same commit, and the push to `dev` after either merges all restore that one copy. A
push never cancels a fetch in progress, only the tests. To fetch by hand, run the `AD4M executor`
workflow on `dev` with the commit `node scripts/ad4m-pin.mjs --commit` prints.

Once cached, nothing depends on ad4m's artifacts lasting: it fetches each commit once, within
minutes of pinning it. A PR pinning an ad4m PR's head fetches that commit's executor for itself on
its first run, and the live tests then run against the ad4m change the PR needs. It is not a required check: read it before merging a
bump, or a PR pinning an ad4m change, the way you would the run here.

### The executor you run locally

The pin installs the client, and the executor has to come from the same ad4m commit. A binary from
another one starts without complaint, and the mismatch shows up somewhere else: a WS method that
does not exist, a call that hangs, a feature that is in the code and absent at runtime. So
`scripts/ad4m-executor.mjs` chooses the executor for the Electron app, the live tests and
`pnpm setup-workspace` alike, first match wins:

| Source                                 | When                                                    |
| -------------------------------------- | ------------------------------------------------------- |
| `AD4M_EXECUTOR=<path>`                 | CI's packaging, or a one-off run against another binary |
| The seed's `ad4m.executorPath`         | You are changing ad4m and run your own build            |
| The pinned commit's download (default) | Everything else                                         |

```sh
pnpm ad4m:executor                       # make sure it is there, downloading the pinned one if not
node scripts/ad4m-executor.mjs --path    # print which binary would run
```

The pinned one is the executor ad4m's CI built for that commit (the same files as above), kept in
a cache outside the repositories, one directory per commit:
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

| Decision                                      | Reason                                                                                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pin a commit, not "ad4m `dev`"                | A build from a moving branch changes when ad4m changes, with no WE commit. It cannot be reproduced, and CI never tested it. A snapshot is one commit, and the lockfile records its bytes.  |
| Snapshots for `dev`, versions for releases    | Every ad4m commit is published, so the pin can move as often as is useful. A snapshot expires and a version does not, so a release pins a version.                                         |
| A PR needing an ad4m change pins its snapshot | The preview, CI and the live tests then all test the change the PR needs, through the ordinary build. There is no paired build, no description block, and no from-source workflow to keep. |
| The merge gate reads the pin                  | Whether a PR waits on ad4m can be asked of GitHub — is the pinned commit on ad4m `dev` yet — rather than of the author. A branch in another repo still never decides what WE builds.       |
| The pin cannot move backwards                 | A PR started on an older ad4m would otherwise quietly undo ad4m changes `dev` already has.                                                                                                 |
| Core and connect from one commit              | The app's client comes from @coasys/connect's bundled SDK. A connect from another commit leaves the running client different from the SDK WE typechecks against.                           |
| Integrity in the lockfile                     | pnpm records none for a tarball URL. Without it, changed bytes at the same URL would install silently.                                                                                     |
| Bump through a PR                             | CI and a preview check every new ad4m before it reaches `dev`.                                                                                                                             |
| Check capabilities with a script              | WE's declaration of what ad4m can do goes stale silently. One command at each bump catches that, and shows new capabilities too.                                                           |
| Desktop executor from the pinned commit       | The executor inside a release has to match the SDK the app was tested against.                                                                                                             |

## Needs from outside WE

| What                                                                                                                                           | Who              |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Keep `https://executor.ad4m.dev/<commit>/` for at least a few days after the commit (the host keeps 35), long enough for WE's first fetch      | ad4m maintainers |
| Point npm's `latest` tag at a real release. It points at `0.13.0-test-interpretation-2` today, so `npm install @coasys/ad4m` gets a test build | ad4m maintainers |
| Make the executor build on macOS again: `ort-sys` downloads an ONNX Runtime that is no longer published for macOS                              | ad4m maintainers |
