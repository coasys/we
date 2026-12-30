# End-to-end tests

Most of WE is tested in jsdom, package by package (`pnpm test`). This page covers the tests that
need more than that: a real browser, a real AD4M executor, or both. There are three kinds. Each has
its own place, runner, file suffix and CI job, and `pnpm e2e` runs any of them:

```sh
pnpm e2e                                  # list the suites
pnpm e2e <suite> [--tier stub|real] [--only v2,v4] [--no-build]
pnpm e2e views [--groups a,b] [--sizes desktop,phone] [--update-baseline] [--promote <artifact dir>] [--no-build]
```

`pnpm e2e <suite>` builds what the suite imports, runs `pnpm ad4m:executor` when the suite needs an
executor, then runs the suite through its own package script. It stops at the first step that fails.
`--no-build` skips the build and uses the last one. `--tier` and `--only` apply only to the spaces
suite; `--groups`, `--sizes`, `--update-baseline` and `--promote` only to the views suite. Linux x64 is the one platform ad4m publishes executors for. Set `GITHUB_TOKEN` (for example
`GITHUB_TOKEN=$(gh auth token)`) so the first download is not rate-limited.

## The three kinds

### Browser layout tests

These questions only a browser's layout engine can answer: which CSS rule wins under a pointer, at a
given container width, whether something sits in the top layer, and how wide a panel ends up. They
run in real Chrome against code bundled from source. They use no executor and no built app, so they
are not end to end, and each keeps its own runner.

| Suite                | Where                                                   | Runner · suffix                                                                             | CI                          |
| -------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------- |
| `browser-layout`     | `packages/app-shell/tests/browser/` (cases in `cases/`) | its own `run.mjs`: bundles, serves under the production CSP, sweeps each case across widths | `build.yaml`, `layout` jobs |
| `primitives-browser` | `packages/design-system/3-primitives/src/`              | vitest (`vitest.browser.config.ts`) · `*.browser.test.ts`                                   | `build.yaml`, `browser` job |

Run them with `pnpm e2e browser-layout` and `pnpm e2e primitives-browser`, or with the packages'
`test:browser` scripts. `run.mjs` lists its own diagnostics (`WE_BROWSER_ONLY`, `WE_BROWSER_SHOTS`
and others) in its header.

### Live contract tests

These hold one surface to its contract against a real executor: the AD4M adapter through the
backend ports, and the desktop custody service through its screens. They use no built app.

| Suite          | Where                                      | Runner · suffix                                | CI                           |
| -------------- | ------------------------------------------ | ---------------------------------------------- | ---------------------------- |
| `backend-live` | `packages/backend-system/ad4m/tests/live/` | vitest (`vitest.live.config.ts`) · `*.live.ts` | `ad4m-live.yaml`, `live` job |

`pnpm e2e backend-live` is `pnpm verify:ad4m`. What it checks, and what a failure means
for an ad4m bump, is in [ad4m and Deploys](../contributing/ad4m-and-deploys.md#what-pnpm-verifyad4m-checks).
Its setup (`tests/live/executor.ts`) starts one multi-user executor and signs up one account for the
whole run. `AD4M_LIVE_URL` with `AD4M_LIVE_TOKEN` (and `AD4M_LIVE_MCP_URL`) point it at an executor
that is already running instead.

The custody service's live test (`ad4m-custody/tests/live.rs`) moved to ad4m with the crate, and runs from
there (`CUSTODY_LIVE=1`, see its header); WE has no suite for it.

### Journeys

These follow a person's path through the built web app: real Chrome, a real executor, and several
people on it. They are the only tests that use the app as it ships, with its CSP, its connect flow and
its bundle.

| Suite        | Where                              | Runner · suffix             | CI                                                                           |
| ------------ | ---------------------------------- | --------------------------- | ---------------------------------------------------------------------------- |
| `calls`      | `apps/we-web/e2e/calls.e2e.mjs`    | `node --test` · `*.e2e.mjs` | `ad4m-live.yaml`, `calls` job                                                |
| `messages`   | `apps/we-web/e2e/messages.e2e.mjs` | `node --test` · `*.e2e.mjs` | none yet: it needs an executor whose seed names a direct-message language    |
| `spaces`     | `apps/we-web/e2e/coasys-spaces/`   | `node --test` · `*.e2e.mjs` | stub tier: `ad4m-live.yaml`, `spaces` job. Real tier: ad4m's nightly (below) |
| `feed-scale` | `apps/we-web/e2e/feed-scale/`      | `node --test` · `*.e2e.mjs` | ad4m's nightly, `scripts/feed-scale.sh` there (below)                        |
| `views`      | `apps/we-web/e2e/views/`           | `node --test` · `*.e2e.mjs` | none yet: run it by hand (below)                                             |

Steps more than one journey takes, such as making a space or reading the call bar, live in
`apps/we-web/e2e/steps/`. A step belongs there once a second journey needs it. The package scripts
run the suites without building anything first: `pnpm --filter @we/app-web test:live` (calls),
`test:messages`, `test:spaces` and `test:feed-scale`. `pnpm e2e calls` builds the default app first; the spaces and
feed-scale suites build the Coasys app (`WE_SEED=seeds/coasys.seed.json`). All of them serve
`apps/we-web/dist`, so after running one, run another without `--no-build`.

To try by hand what more than one person does, `node apps/we-web/e2e/people.mjs [Name ...]` starts an
executor the same way, signs each name up on it, and opens a browser window for each, on WE's own app
with direct messages switched on. It serves the last build, or `WE_APP_URL` (such as `pnpm dev:web`'s
address) when set, and Ctrl-C stops it all. Direct messages are off in the app unless
`localStorage['we:direct-messages']` is `'on'`, because the executors released so far answer the
inbox as if they carried letters and refuse only the send; the journeys and `people.mjs` switch it on.

A shared space syncs through a link server. The picker offers the seed's `ad4m.linkServerUrl` first,
then the server the executor reports for its universe; with neither, the link language's built-in
server for its universe is used. A local run of `calls` or `spaces` needs that host to answer. When it is slow, spaces time out being shared and
people who joined never appear to each other. In CI both jobs run their own server on the runner
(`.github/actions/ad4m-link-server`), built from ad4m's `link-server/` at the executor's commit, and
build the app from a copy of the seed whose `ad4m.linkServerUrl` names it. To do the same locally,
start that server with `--auto-admit` and build with such a seed (`WE_SEED=<file> pnpm build:web`),
then run the suite with `--no-build`.

The spaces suite has two tiers. The **stub** tier uses a scripted model and typed call lines, so its
results are exact. It is the gate for product breaks. The **real** tier uses a model endpoint and a
recorded call through a speech-to-text server (or, when the run names none, the stub server's fixed
transcript). Its README (`apps/we-web/e2e/coasys-spaces/README.md`) covers both
tiers, the verticals, their backlog of `it.todo`, and how to read a red real-tier run.

**The real tier runs in ad4m's nightly**, a CircleCI job in the ad4m repository
(`scripts/coasys-spaces.sh` there). It runs against ad4m `dev` rather than WE's pin: it packs the
client from the commit under test and builds the executor from that same commit. It runs
`pnpm --filter @we/app-web test:spaces` with `AD4M_EXECUTOR`, `COASYS_SPACES_TIER`,
`COASYS_SPACES_LLM_BASE_URL`, `COASYS_SPACES_LLM_MODEL`, `COASYS_SPACES_ARTIFACTS` and, for a
llama.cpp server, `COASYS_SPACES_LLM_ENDPOINT_KIND`, `COASYS_SPACES_LLM_NATIVE_TOOLS`,
`COASYS_SPACES_LLM_REQUEST_TIMEOUT_SECS` and `COASYS_SPACES_LLM_MAX_NUM_CTX`. That script,
its name and those variables are a contract with that repository: keep them working.

**The feed-scale suite runs in ad4m's nightly the same way** (`scripts/feed-scale.sh` there): a
Coasys build, `pnpm --filter @we/app-web test:feed-scale` with `AD4M_EXECUTOR`, `FEED_SCALE_*` for
the run's size and timeouts, `FEED_SCALE_ARTIFACTS` for its results and `PERF_RESULTS_DIR` for the
metrics file ad4m's `scripts/perf/record` reads. That script, its name and those variables are the
same kind of contract. The suite's own README (`apps/we-web/e2e/feed-scale/README.md`) covers what
it measures and how it reads the numbers.

### The views suite: every state of every view

`pnpm e2e views` opens each state that the four view groups declare (`before-session`, `app-settings`, `calls`, `space-pages`; a view or a state not declared there is not run, and the calls group has no live-call state) in the built Coasys app (a real executor, no mock, `WE_SEED=seeds/coasys.seed.json`),
at a desktop and a phone size, and for each state:

1. runs the **common checks**: no `pageerror`; no console error that `allowlist.json` does not allow (each entry says why and whose it is); at
   the phone size, nothing wider than the window;
2. runs the state's **own checks** (`checks`: a check that is not "the page rendered");
3. takes a **picture and the page's text** (the aria snapshot, with times and ports written as placeholders), under `shots/`;
4. compares both with the **baseline**: `same`, `changed`, `changed a lot` (more than 0.5 % of the pixels, or a height that moved more than 16 px),
   `new` or `missing`. A picture never fails the run; a failed check does (after one retry on a fresh page: a state that passes on the retry is
   recorded as `flaky`).

The comparator is `pixelmatch` over `pngjs` (0.1 per pixel), both devDependencies of `@we/e2e`. A state may be set aside in
`quarantine.json` (`key`, `reason`, `owner`); `WE_VIEWS_FORCE=1` runs it anyway.

**The world** is the same each time (`views/world.mjs`, version `world-v1`): the clock is fixed at 2026-01-15T10:00:00Z in every page, and the
people and spaces are made fresh in the run's executor: Alice (admin), Bob (member), Cleo (in no space), Dee (a guest with no account);
the spaces Quiet (just made), Studio (the software-team DNA, 40 messages from 6 authors, ended calls with their interpretation),
Crowded (600 messages from 30 authors) and Closed (an invite whose space was deleted). What the world does not hold yet is listed in the
run's `summary.md` under "Not covered by this world" (`NOT_YET` in `world.mjs`). A change to the world is a new version: baselines of
another version are never compared.

**A group** is one file, `views/groups/<group>.view.mjs`, found by name (a new group edits no list):

```js
export default {
  group: 'space-pages', // the file's name
  needs: ['quiet', 'studio'], // the seeded spaces it opens; the run stops if the world lacks one (the world is always made whole)
  views: [
    {
      view: 'feed',
      component: 'Feed',
      states: [
        {
          state: 'loaded',
          as: 'alice', // alice | bob | cleo | dee
          open: ({ page, world }) => world.spacePath('Studio'), // an address, or do the clicks and return nothing
          ready: (page) => page.getByRole('tree', { name: 'This space' }), // a real signal, never a sleep
          checks: async ({ page, expect, world }) => {}, // required
          masks: ['avatars', 'relative-times'], // names from views/masks.mjs, painted over in the picture
          sizes: ['desktop', 'phone'], // optional
          isolated: true, // optional: a browser context of its own for this state
        },
      ],
    },
  ],
};
```

The shell's overlay pages (Settings) have a router of their own and no address, so a state opens them through their rows, as a person does.
A state that installs something in the page (a phone bridge, a chosen theme) is `isolated`, so it reaches no other state.
Phone size is 390x844 only. The views suite shoots the web build; it does not cover the Electron host.

**Baselines** are files, `<WE_VIEWS_BASELINES>/<world version>/<group>/<view>/<state>@<size>.png` with a `.aria.txt` beside each
(`~/.cache/we/view-baselines` when not set). `--update-baseline` writes the run's shots there; `--promote <artifact dir>` copies a finished run's shots
into them without running anything. Promotion copies only the states the run's `manifest.json` records as `pass` or `flaky`, each picture with its text,
and checks the whole selection (every `--groups` name has a passed state, every file is there) before it copies the first file; a relative path is read
from the directory where you typed the command. It loads no backend package, so it runs on a checkout that is not built.
A state a run could not reach (the world failed to seed), or whose comparison or baseline write failed, is a failed entry in the manifest and in `junit.xml`;
a baseline with no state is a skipped case there. A picture whose page text changed while it was taken, twice, fails the state. In CI the baselines are the orphan branch `we-view-baselines` of coasys/we, checked out as a worktree that
`WE_VIEWS_BASELINES` names; `--promote` writes into that worktree and the branch is committed and pushed by a person or the job that owns it, never by the
suite. A run prints `summary.md` and is done: it opens no issue and sends no notice.

**Results** are in `WE_VIEWS_ARTIFACTS` (a temp folder otherwise; the path is printed): `report.html` (a row for each view, a column for each state,
the picture at each size, diffs linked), `summary.md`, `manifest.json` (every state with its verdict, the commits, the time of each group, the
artifact size and the memory peak), `junit.xml`, `metrics.json` (the file `scripts/perf/record` takes), `shots/`, `diffs/` and, for a failed state,
its screenshot, aria snapshot and the executor log. The groups run one after the other in one world: `WE_VIEWS_WORKERS` is read and recorded,
and the run is one worker.

The unit tests of the runner's parts (`lib.mjs`, `report.mjs`, and the comparer and shot code in `packages/e2e`) need no browser:
`pnpm --filter @we/app-web exec vitest run e2e/views/lib.test.mjs e2e/views/report.test.mjs` and `pnpm --filter @we/e2e test`.

## `@we/e2e`: what the live tests share

`packages/e2e` holds the pieces every live test needs, so that no suite keeps its own copy. It is
plain ES modules with hand-written types and no build step. Import a piece from its own entry
(`@we/e2e/executor`) or import everything from `@we/e2e`.

| Entry            | Exports                                                                                                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `env`            | `ROOT`; `executorBinary()`: the binary `scripts/ad4m-executor.mjs --path` chooses; `chromePath(env?)` and `chromeCandidates()`                                                    |
| `executor`       | `startExecutor(options?)`, `registerLlm(admin, server)`, `registerTranscriber(admin, server)`, `freePort()`, `DATA_PREFIX`                                                        |
| `tenants`        | `mintTenant(executor, label)`: a tenant that joins a multi-user executor with a key and is signed in                                                                              |
| `identity-tools` | `identityProgram(name)`, `startIdentityStore(port)`, `Holder`: ad4m's `identity-store` and test holder, which `mintTenant` stands on                                              |
| `app`            | `serveDist(dir, { seed?, host? })`: a built app served with the production CSP header; `productionCsp()`, `currentSeed()`                                                         |
| `browser`        | `launchBrowser({ fakeAudio?, headless? })`, `device(browser, executor, account, { name?, viewport? })`: a signed-in browser context; `openConnections`, `sentTracks`, `videoFlow` |
| `waits`          | `until(read, accept, { timeout?, interval?, what? })`, `within(promise, ms, what?)`, `sleep(ms)`                                                                                  |
| `artifacts`      | `artifactsDir({ dir?, prefix? })`, `captureFailure({ dir, name, pages, executor? })`, `capturing(capture, fn)`, `saveArtifact`, `slug`                                            |
| `fake-ai`        | `fakeAiAdmin({ unlisted? })`: a stand-in for an admin client's `ai` calls that refuses them as the executor does, for unit tests of model setup                                   |
| `mcp`            | `mcpSession(url, token)`: an MCP client session with `tools()` and `call(name, args)`                                                                                             |

`startExecutor` starts a fresh executor that is **multi-user** by default, the way a hosted node runs.
It has fresh data in a temp directory named `we-live-web-…`, free ports, and no bootstrap, proxy or
mDNS. It runs in ad4m's `local` universe (`init --universe local` and `run --universe local`), whose
seed needs no bootstrap store gateway, so a test reaches no deployed universe. `mcp: true` turns on its MCP endpoint. Its `stop()` can be called more than once: it stops the
process, writes the log to `logFile` when one is given, and removes the data. An exit guard stops an
executor that a crashed run left behind.

A host has no email and password sign-up: `user.create` and `user.login` are gone, and a tenant is a
person's identity that joins with a key. `mintTenant(executor, label)` makes one, ported from ad4m's
`TenantFactory`: it starts the person's own short-lived executor (one agent, no Holochain), makes the
identity on it with ad4m's test holder, joins the host with `host.join`, signs a login with the
person's device key (`loginWithKey`) and stops the person's executor. It returns the tenant's token,
its DID on the host (`did`) and its identity (`didScid`). This is how every live test signs in, so what
passes also passes for a person on a hosted node. A multi-user `startExecutor` starts an
`identity-store` and points the host at it (`tenants: false` skips this); an executor that never
syncs takes `holochain: false`.

That needs ad4m's `identity-store` and the holder example. Set `AD4M_TARGET_DIR` to the `target/debug`
or `target/release` folder of an ad4m build that has both, or `AD4M_IDENTITY_STORE` and `AD4M_HOLDER`
to the programs. Nothing is built or fetched for you, and a live suite fails at start, naming the
variable, when they are missing. In CI, the `tools` job of `ad4m-live.yaml` builds them once from the
pinned ad4m commit (`.github/actions/ad4m-identity-tools`), and every live job restores them from the
cache.

`until` polls until the value is accepted, and on timeout says what it was waiting for and what it
last saw. A wait longer than a minute prints one line each minute, so a CI no-output timeout does not
stop a slow but healthy run.

`captureFailure` writes, for each open page, a full-page screenshot (`<name>-<page>.png`) and an aria
snapshot with the page's URL on the first line (`<name>-<page>.aria.txt`), plus `executor.log`.
`capturing` wraps a `node:test` body so that a step which throws captures before it fails. The calls
journey wraps every step this way, and the spaces suite captures every page of the failing vertical.

`packages/e2e` has unit tests of its own (`pnpm --filter @we/e2e test`).

## Environment

| Variable                                                | Read by                | Use                                                                                                                                                                                      |
| ------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AD4M_EXECUTOR`                                         | every live test        | The executor binary. Without it, the seed's `ad4m.executorPath`, else the pinned download.                                                                                               |
| `AD4M_SEED`, `AD4M_LANGUAGE_SETTINGS`                   | every live test        | A bootstrap seed for `ad4m-executor init`, and settings for its languages by address (a JSON file), written before `run`: how a test runs languages not published yet.                   |
| `WE_CHROME`                                             | every browser test     | The Chrome or Chromium to drive. Without it, Playwright's own, then `google-chrome`, then `chromium`.                                                                                    |
| `WE_E2E_ARTIFACTS`                                      | journeys               | Where failure artifacts go. Without it, a new temp directory, whose path the run prints.                                                                                                 |
| `WE_LIVE_LOG`                                           | `startExecutor`        | A file to write the executor's output to when it stops.                                                                                                                                  |
| `WE_SEED`                                               | the build, `serveDist` | The seed the app is built with and whose CSP it is served under (`we-seed.json` otherwise).                                                                                              |
| `AD4M_LIVE_URL`, `AD4M_LIVE_TOKEN`, `AD4M_LIVE_MCP_URL` | `backend-live`         | An executor already running, instead of a fresh one.                                                                                                                                     |
| `AD4M_LIVE_OPERATOR_TOKEN`                              | `backend-live`         | With `AD4M_LIVE_URL`: the operator's credential, for reading the configuration and registering models. Else the token.                                                                   |
| `COASYS_SPACES_*`                                       | `spaces`               | Tier, verticals, model and artifacts: see the suite's README. `COASYS_SPACES_ARTIFACTS` overrides `WE_E2E_ARTIFACTS`.                                                                    |
| `WE_VIEWS_ARTIFACTS`                                    | `views`                | Where the run's report, pictures and manifest go. Overrides `WE_E2E_ARTIFACTS`.                                                                                                          |
| `WE_VIEWS_GROUPS`, `WE_VIEWS_SIZES`                     | `views`                | Which groups (`--groups`) and sizes (`--sizes`, from `desktop`, `phone`, `wide`) to run. All groups, desktop and phone by default. A state that names no sizes runs at each size chosen. |
| `WE_VIEWS_BASELINES`                                    | `views`                | The folder of accepted pictures (`~/.cache/we/view-baselines` by default).                                                                                                               |
| `WE_VIEWS_UPDATE`, `WE_VIEWS_PROMOTE`                   | `views`                | `--update-baseline` and `--promote <dir>`.                                                                                                                                               |
| `WE_VIEWS_FORCE`, `WE_VIEWS_DEADLINE_MIN`               | `views`                | Run the quarantined states; the minutes the whole run may take (90; 0 for no limit).                                                                                                     |
| `WE_VIEWS_WORKERS`                                      | `views`                | Read for the record. The run is one worker: the groups share one world.                                                                                                                  |
| `GITHUB_TOKEN` / `GH_TOKEN`                             | `pnpm ad4m:executor`   | Raises GitHub's rate limit for the executor download.                                                                                                                                    |

## Connect: signing in to a host (`apps/we-web/e2e-live`)

A Playwright suite (`pnpm --filter @we/app-web test:connect`, CI `ad4m-live.yaml`, `connect` job) for
the whole of Coasys Connect with nothing under test faked. Every service is the real program; the
suite starts and stops them. The first four are started by the launcher of ad4m's local universe
(`scripts/local-universe/stack.mjs` in an ad4m checkout: `AD4M_DIR`, default `../ad4m`; its README has the
services), on free ports and a temporary state folder, through its `start*` functions (`startIdentity` in
`apps/we-web/e2e-live/stack.ts`). WE keeps no copy of how they start:

- the **identity services** (`wrangler dev`, with `EMAIL_SENDER=log` and no captcha) from a
  checkout of `coasys/identity-services` (`IDENTITY_SERVICES_DIR`; pnpm installed in it);
- the **mail catcher**, which reads the codes out of the services' log;
- the **identity store** with `VOUCH_REQUIRED=true`, pointed at those services;
- the **identity site** (`apps/identity-site` in that same `coasys/identity-services` checkout, not in WE), built by the
  launcher for the suite's ports (`COASYS_ENV=e2e` with `COASYS_E2E_ENDPOINTS`, see that README), served with its own
  `_headers`, with `/api` going to the services. CI checks out both at the commit in `.github/identity-services.ref`;
  move that file to move them together;
- a multi-user **host** and a person's own **desktop executor** with its custody channel, and
  `ad4m-custody`, the desktop's custody service, beside it;
- ad4m's **link server** (Docker `ad4m-test-link-server` on `:3456`, or `WE_LINK_SERVER`; the suite
  checks it answers and does not start it) and the **web app** under Vite (`COASYS_ENV=e2e`).

Nothing is a stand-in: the identity site lists the apps it answers in its own build (`apps` in
`config/<env>.json`), and the suite's build (`COASYS_ENV=e2e`) lists the app's origin, so there is no
registry to serve. The first sign-in has a person make the identity on the site's `/create` page, then
connect from the app's popup.

| Scenario | What it proves                                                                                                                                                                                                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| c1       | The desktop person's first run through `ad4m-custody` sends the person to the email check in the browser (the run answers the page with the identity services' calls), and the store admits the log with a vouching note.                                                                                                  |
| a        | A web-only person makes an identity on the site's `/create` page (recovery phrase, confirm, email, code), the store admits the log with a note; the app opens `/connect` in a popup, the host adds a device key it holds, the app is signed in (its socket carries a host session token), and she makes a space and posts. |
| b        | A returning web person signs in again with the sealed master key; no device is added.                                                                                                                                                                                                                                      |
| c2       | The desktop person joins her space; each sees the other's messages.                                                                                                                                                                                                                                                        |
| d        | The store refuses a new log with no token (`403 vouch-required`); the host refuses `user.create` and `user.login`; a native login signed by the master key is refused; a second identity for one email gets `409 already-vouched`. And `/email` brings a native app a token that is good for its ID alone.                 |

Each step leaves a full-page screenshot in `apps/we-web/e2e-live/screenshots/<scenario>/<nn>-<step>.png`
(gitignored; the identity site's window is shot with it as `-popup`) and in the Playwright report
(`apps/we-web/e2e-live/report`). A failed step also keeps what each process said.

| Variable                                                              | Use                                                                                                                                                                  |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AD4M_TARGET_DIR`                                                     | A Cargo `target/<profile>` directory holding `ad4m-executor`, `identity-store`, `ad4m-custody` and `examples/holder`.                                                |
| `AD4M_EXECUTOR`, `AD4M_IDENTITY_STORE`, `AD4M_CUSTODY`, `AD4M_HOLDER` | One program each; they win over `AD4M_TARGET_DIR`.                                                                                                                   |
| `AD4M_DIR`                                                            | The ad4m checkout whose `scripts/local-universe` starts the identity services, store, site and mail (default: a sibling `ad4m`).                                     |
| `IDENTITY_SERVICES_DIR`                                               | The identity services checkout (default: a sibling `identity-services-vouch`).                                                                                       |
| `WE_LINK_SERVER`                                                      | The link server's address (default `http://127.0.0.1:3456`).                                                                                                         |
| `WE_SEED`                                                             | The seed to copy for the app (the suite writes a copy that names the link server).                                                                                   |
| `AD4M_SERVER_LINK_LANGUAGE`                                           | The bundle of ad4m's server link language, built with `AD4M_UNIVERSE=local`. Without it, `c2` is skipped.                                                            |
| `AD4M_IDENTITY_WASM_TEST`                                             | The `pkg-test` folder of ad4m's `identity-wasm`, written there by its `build:test-forgery` script. Without it, the native login by the master key in `d` is skipped. |
| `WE_CHROME`                                                           | The Chrome to drive.                                                                                                                                                 |

The custody service runs with no D-Bus session, so its vault is a file in a temporary folder: a run
neither waits for nor writes to the keyring of whoever runs it.

## Adding a test

- **A question about layout or the cascade** goes in the browser layout tests: a case in
  `app-shell/tests/browser/cases/` for the shell, or a `*.browser.test.ts` beside a primitive.
- **A question about what an executor does with WE's data** goes in a live contract test: a
  `*.live.ts` in `backend-system/ad4m/tests/live/`. It uses the account the setup provides
  (`inject('ad4mExecutor')`) and perspectives of its own.
- **A person's path through the app** is a journey: a `*.e2e.mjs` in `apps/we-web/e2e/`, a vertical in
  `coasys-spaces/` if it belongs to the product film. Use `startExecutor`, `mintTenant`, `serveDist` and
  `device` from `@we/e2e`. Select by role and accessible name. When one is missing, add a `label` to
  the product node rather than reaching for a CSS selector.

Then give the suite a name in `scripts/e2e.mjs`, if it is a new suite, and a CI home in the table
above.
