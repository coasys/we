# WE Electron Development

## Development Workflow

To run in development mode:

```bash
pnpm electron:dev
```

This will:

1. Download the executor WE pins, if it is not cached yet, and build the custody service (needs Rust)
2. Start the Vite dev server on port 3002. The port must be free: Electron loads 3002 whatever is on it
3. Launch Electron, which will:
   - Start the AD4M executor on a free port (12000-13000)
   - Generate a unique credential token
   - Load the Vite dev server in the Electron window

### On the local universe

```bash
pnpm dev:local        # from the repository root
```

The same run with every service on this computer, no network: the identity store, the identity services and
the identity site (`http://127.0.0.1:8082`) of ad4m's `local` universe. ad4m runs that universe, not WE: in the ad4m checkout
(`AD4M_DIR`, default `../ad4m`) start it with `pnpm -C ../ad4m local up` (its `scripts/local-universe/README.md` has the flags),
and stop it with `pnpm -C ../ad4m local down`. `pnpm dev:local` refuses to start, and says so, while
`node <ad4m>/scripts/local-universe/cli.mjs status --json` reports the universe as not running.

What it changes (`scripts/dev-local.mjs`): it loads `<state>/env` that `pnpm -C ../ad4m local up` wrote (`AD4M_IDENTITY_STORE_URL`,
`AD4M_IDENTITY_STORE_KEYS`), sets `WE_EXECUTOR_UNIVERSE=local`, which makes the app start its executor and its custody
service with `--universe local` (`executorUniverse` in `electron/executorProcess.js`; a packaged app ignores the variable), and keeps the executor's data in
`<state>/we-electron` (`WE_AD4M_DATA_PATH` wins), so `pnpm -C ../ad4m local reset` is a first run again and no account of yours is touched.
The executor is `AD4M_EXECUTOR` as always, and it must be a build of an ad4m that has the `local` seed (the one with the launcher);
the custody service is `AD4M_CUSTODY`.

## Building for Production

To build for production:

```bash
pnpm electron:build
```

This will:

1. Build the renderer with Vite
2. Package the app with Electron Builder
3. Include the executor binary and any embedded apps (like Flux)
4. Output to `dist-electron/`

The production build creates:

- AppImage for Linux
- DMG and ZIP for macOS

There is no Windows target.

### Builds from CI

`.github/workflows/electron-package.yaml` runs when a release is tagged (`v0.1.0-alpha.1`, pushed
to `main` after `dev` is merged into it). It builds the executor from the commit the pinned
`@coasys/ad4m` was published from, packages the app, and publishes both as a GitHub release. The tag
must match the `version` in the root `package.json`, or the run stops before building anything.

It does not run on merges or pull requests. To package a branch, run the workflow manually from the
Actions tab: pick the branch, and optionally set `ad4m_ref` to build the executor from another AD4M
branch or commit. A manual run publishes nothing; download its builds from the run's **Artifacts**
section (signed-in GitHub account required). They are kept for 14 days.

Releases are Linux only for now. The executor cannot be compiled on macOS at the moment, because a
dependency downloads a prebuilt ONNX Runtime that is no longer published for macOS. A manual run can
still include macOS (the `mac` input) once that is fixed.

The macOS build is **unsigned**, so a downloaded copy is quarantined and macOS reports it as
damaged. Clear the quarantine flag after moving the app to Applications:

```bash
xattr -cr /Applications/WE.app
```

ad4m builds its own Coasys app from this package too: it pins one WE commit in `we.ref` and builds
it with `seeds/coasys.seed.json` (see [ad4m and Deploys](../../docs/contributing/ad4m-and-deploys.md)).
`electron-builder.config.js` sets `publish: null`, so a packaging run in any CI uploads nothing; the
workflow that owns the release publishes.

### Inputs a build can be handed

Two binaries go into the package, and a build can be handed both:

| Variable        | The binary                           | Without it                                                                          |
| --------------- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| `AD4M_EXECUTOR` | the executor                         | the seed's, or the pinned commit's download                                         |
| `AD4M_CUSTODY`  | the custody service (`ad4m-custody`) | built from `AD4M_CHECKOUT`, or from the pinned commit (`scripts/build-custody.mjs`) |

A relative `AD4M_EXECUTOR` or `AD4M_CUSTODY` is taken from the repository root. `AD4M_CHECKOUT` is
resolved from the working directory, which is `apps/we-electron` during `electron:build`, so give it an
absolute path.

### Another data folder

`WE_AD4M_DATA_PATH=<folder>` starts the app on that data folder instead of the active account's, and
does not register it as an account. Use it to test a first run without touching your own data.

## The executor: how the app runs it

The app starts the person's AD4M executor as a child process and supervises it by the executor's
run contract (ad4m `rust-executor/src/exit.rs`, `docs-src/pages/developer-guides/executor-config.mdx`).
The arguments are `executorArgs` in `electron/executorProcess.js`:

- `--watch-stdin true`: stdin is a pipe the app holds open after writing one line to it, the custody
  credential (below). Closing it stops the
  executor gracefully (exit 0); that is how Quit, an account switch and a restart stop it. If the
  app dies, the OS closes the pipe and the executor stops with it. SIGTERM, then SIGKILL, only if it
  has not gone within 10 s (`stopChild`).
- `--config <data folder>/executor-config.json`: the executor's settings. The app creates the file
  the first time it starts an executor on a data folder, mode 0600, from the MCP and log settings an
  older build kept in the account registry, with `auto_permit_cap_requests: true` (what an executor
  without a config file does). After that the file is the executor's: the settings page writes it
  through `runtime.setConfig`, and a change takes effect at the next start. Port, data folder, log
  folder and the dapp server stay flags, so the executor reports them as pinned.
- `--log-dir <data folder>/logs`: the executor's own log, one file per run, five runs kept
  (`executor-0.log` is this run). `runtime.logTail` reads it. `ad4m.log` (below) keeps this app's
  `HOST` lines and what the executor still prints to stdout.
- `--custody-channel true`: opens `identity.custodyStatus` and `identity.inboxSealed` to the custody
  service beside it, which opens a master key sealed to this computer with its own enc key. That
  service connects with the **custody credential**, which the app makes afresh at every start beside
  the admin credential and which is never the same as it. The executor reads it from the first line
  of its stdin, which the app writes right after the spawn, before waiting for the executor to
  answer (`custodyCredentialLine`). It is never an argument and never in the environment: the window's
  admin credential could read an environment back through the executor (`/proc/<pid>/environ`), and
  the custody guard exists to keep the window away from `identity.inboxSealed`. The executor refuses
  to start (78, not restarted) with `AD4M_CUSTODY_CREDENTIAL` or `AD4M_CUSTODY_CREDENTIAL_FILE` set,
  so the app strips both from every child's environment (`withoutCustodyCredential`). Against an
  executor the app did not start (`WE_EXTERNAL_AD4M_PORT`), pass the credential that executor was given
  in `WE_EXTERNAL_AD4M_CUSTODY_CREDENTIAL`; without it the app runs with identity off.

What the app does when the executor exits (`afterExecutorExit`):

| Code               | Meaning                                | The app                                                                                                                                  |
| ------------------ | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 0                  | stopped on request                     | nothing more when the app asked for it; otherwise the window says it stopped and offers to start it again                                |
| 75                 | `runtime.restart`                      | starts it again at once with the same arguments (port and credential), and reloads the window                                            |
| 78                 | config or a flag refused               | does not restart; shows the executor's last lines and the config file to fix                                                             |
| 79                 | another executor holds the data folder | does not restart; says so                                                                                                                |
| 80                 | port taken                             | starts it again on a new port                                                                                                            |
| other, or a signal | crash                                  | starts it again after 1 s, 2 s, 4 s … up to 30 s; the count starts over after a minute up; after 6 crashes in a row it stops and says so |

A first start that fails with 78 or 79 shows a screen in the window with the reason and "Try again";
80 tries another port, up to three starts.

### An executor already running (external mode)

With `WE_EXTERNAL_AD4M_PORT` and `WE_EXTERNAL_AD4M_TOKEN` set, the app starts no executor and uses
the one on that port with that admin credential. Identity needs a third value,
`WE_EXTERNAL_AD4M_CUSTODY_CREDENTIAL`, the credential that executor's custody channel admits; without
it identity is off. The app reads it once, deletes it from its own environment, strips it from every
child it starts, and hands it to the custody sidecar on the sidecar's stdin only. It never passes it
to the executor: **whoever runs that executor delivers the same value to it**, as the first line of
its stdin, with `--custody-channel true` and with neither `AD4M_CUSTODY_CREDENTIAL` nor
`AD4M_CUSTODY_CREDENTIAL_FILE` in its environment (it refuses to start otherwise). For example, with
a credential different from the admin one:

```bash
#!/usr/bin/env bash
# Run as a script: it exits on a failed step and removes $DIR when it ends.
CUSTODY=$(uuidgen)
DIR=$(mktemp -d) || exit 1                  # 0700: no other user can open the FIFO
trap 'rm -rf "$DIR"' EXIT
mkfifo -m 600 "$DIR/custody-in" || exit 1
( echo "$CUSTODY"; exec sleep infinity ) > "$DIR/custody-in" &   # holds stdin open
AD4M_ADMIN_CREDENTIAL=<admin> ad4m-executor run --custody-channel true --watch-stdin true … < "$DIR/custody-in" &
WE_EXTERNAL_AD4M_PORT=<port> WE_EXTERNAL_AD4M_TOKEN=<admin> WE_EXTERNAL_AD4M_CUSTODY_CREDENTIAL="$CUSTODY" pnpm electron:dev
```

External mode is for development. Its one weakness: the app's own initial environment
(`/proc/<pid>/environ` of the Electron main process) still holds the variable it was started with,
since deleting it changes only what children inherit. A started executor has no such leftover — the
app makes its custody credential itself and never puts it in an environment.

Settings → Devices → This computer → Advanced → **Startup settings** lists the config file's keys,
offers a control for each one the executor lets this machine change, says a change takes effect at
the next start, offers **Restart now** (`runtime.restart`), and shows the log tail. It goes through
`RuntimeAdminPort` (`executorConfig`, `setExecutorConfig`, `restartExecutor`, `executorLogTail`);
the MCP and log-level controls above it write the same file.

### The tray icon and closing the window

Closing the main window hides it; the app and its executor keep running. The tray icon's menu
shows the executor's state and has "Open <product>", items to restart or start and to stop the
executor, "Startup settings…" and "Quit <product>"; Quit stops the executor (stdin closes) and quits. On macOS
the app leaves the Dock while the window is hidden, and a click on the Dock icon opens it again. On
Linux the icon is a StatusNotifierItem and shows only while a tray host owns
`org.kde.StatusNotifierWatcher` on the session bus; without one (GNOME without an AppIndicator
extension, no session bus) closing the window quits the app, as Quit does, and the app logs
`[tray] No tray host …`. See `electron/tray.js`.

## The identity: custody and the identity window

The person's master key never rests in the executor or in a web view. This app runs ad4m's custody
crate (`ad4m-custody`) as the `ad4m-custody` sidecar: where keys rest, the flows, the sidecar's
protocol, the identity store settings and how to test it are in `ad4m-custody/README.md` in the
ad4m repository, shared with the Tauri app, which links the same crate.

- **The sidecar** (`electron/custodySidecar.js`) starts once the executor answers, against its port,
  with the custody credential as the first line of its stdin — never on its command line or in its
  environment, and the admin credential does not reach it at all. It stops with the
  executor (an account switch, a settings restart, quitting), and exits on its own when this process
  goes, because its stdin closes. In development it is `.custody/ad4m-custody`;
  packaged, `resources/ad4m-custody` beside the executor. `pnpm electron:dev` and `pnpm electron:build`
  build it (`scripts/build-custody.mjs`, which needs Rust; in development a failed build only turns
  identity off). It is built from the ad4m commit WE pins (`cargo install --git … --rev <pin>
ad4m-custody --locked`) and cached by commit in `~/.cache/we/ad4m-custody/<commit>/`, as the
  executor is. `AD4M_CHECKOUT=<path to an ad4m checkout>` builds it in that checkout instead.
- **The identity window** (`electron/identityWindow.js`, opened by `main.js`) is the only page that
  runs a flow. Its page is the shared window (`packages/identity-portal`) built from `identity/` by
  `vite.identity.config.ts` into `dist/identity/`, under the window's strict CSP. It wears the
  deployment's app as the app's screens before a session do — that app's theme, name and mark, read
  from the seed's bundles (`seedBase` in `scripts/seed-vite.mjs`) and worked into static CSS at build
  time, so no theme code runs in it. It is served on its
  own scheme (`we-identity://window/`) in its own in-memory session, from the built bundle in
  development too, so it shares nothing with the app. It is sandboxed, has its own preload
  (`electron/identityPreload.js`) exposing only its four calls, may not navigate or open windows,
  and has no inspector in a packaged build.
- **The main window** may open it on a step (`identity-open`, which resolves with how the step
  ended), read public custody state (`identity-public-state`; what it may change is in ad4m's `ad4m-custody/README.md`) and, around its
  own unlink of this computer, have custody delete the master key kept here
  (`identity-forget-unlinked`; custody deletes only once the identity's key log shows this computer's
  key ended). One identity window at a time: asking again focuses it and starts nothing; closing it
  mid-step cancels the step. `ipcSender.js` answers each channel for its own window only. No word,
  passphrase or key reaches the main window.
- **The steps** it may open are the custody service's (ad4m's `ad4m-custody/README.md`, "Devices and the
  master key"): make the identity, add a server by link, scan or paste a new device's code, show
  this computer's code, take, ask for or send again the master key, answer another device's request,
  name a device, revoke one (and rotate the master key with it), rotate the master key with the 12
  words, restore the identity from them, remove the master key from this computer on log out.
  `identityWindow.js` refuses any other step, and a step that names a device or a request without
  one.

The universe names the identity store, not WE: the executor's bootstrap seed carries it, and the
seed's store serves the app with no configuration. A build belongs to one universe, fixed when it is
built (`WE_UNIVERSE`): staging builds are "WE Staging" (`appId` `.staging`, its own `userData`, and the
executor's `~/.ad4m-staging`: `main.js` passes the universe of `seed-runtime.json` to the sidecar as
`--universe`), a production release has the plain names, and a development build (`WE_UNIVERSE` unset:
`electron:dev`, a package built locally) is "WE Dev" with `.dev` and `~/.ad4m-dev`. The packaged app serves
its UI on `launcherPort` of `seed-runtime.json`: 9080 production, 9081 staging, 9082 development (the
address is also the renderer's localStorage origin; a taken port is logged by name). On Linux
`electron-builder.config.js` sets `desktopName` per universe too (`extraMetadata`), so the launcher entry
and WM_CLASS differ. Custody goes the other way: staging keeps the
custody folder `coasys/custody` and the plain keychain names of the builds made before the split (they
were staging builds), and production has `coasys-production/custody` and `production:`-named items. A production build refuses
another store; a staging build can use one, set in the environment, which this app passes on to the
executor it starts:

```bash
AD4M_IDENTITY_STORE_URL=<store url> AD4M_IDENTITY_STORE_KEYS=<store key> pnpm electron:dev
```

The sidecar reads neither. Which store the executor uses, and whether it trusts it, the sidecar asks
the executor (`identity.status`), as the Tauri app does; with no store, or a store URL without its
key, it reports identity `blocked` and the first-run screen says why (ad4m's `ad4m-custody/README.md`,
"The identity store").

Linux and macOS only. On Windows the app starts without identity: the preload exposes none, so the
shell treats it as an app that keeps no master key, as it does the web. On macOS the sidecar is a separate executable, so a signed build
needs the keychain entitlement on it too; an unsigned one keeps keys in the sealed file.

## Embedding external apps

The apps embedded in WE are the ones listed under `apps` in the seed
([the seed system](../../docs/getting-started/seed-system.md#apps-required-may-be-empty) describes the
fields). How an embedded app receives its AD4M credentials is in
[`embedding-external-apps.md`](../../docs/guides/embedding-external-apps.md).

- **In development** an app loads from the dev server its `paths.devServer` names. Start that server
  yourself. Without `paths.devServer` the app does not load, because the servers for built apps run
  only in a packaged build.
- **In a packaged build** each app's `paths.dist` is bundled and served at `http://localhost:<port>`.
  Ports count up from the seed's `electron.basePort` (8080 by default). WE itself is served at
  `http://localhost:<launcherPort>` (9080 production, 9081 staging, 9082 development).

### Screen sharing

`main.js` answers `getDisplayMedia()` through Electron's display-media handler: the operating system
draws its own picker where it has one, and otherwise WE asks the person which screen or window to
share. When there is only one to choose from, it is shared without asking.

`webSecurity` stays `true` in every window; turning it off lets any page embedded in a post read the
app and call the executor. An app listed in the seed's `apps` may share the screen: WE sets its
iframe's `allow`, and `main.js` grants the permission to the seed apps' own ports. Other embedded
pages are refused.

The permission covers the ports a packaged build gives the apps. In development it also covers each
`paths.devServer` the seed names, and only on `localhost`: an app served from any other address,
`127.0.0.1` included, loads without the camera, the microphone and the screen, and the terminal logs
`[we] refused …`.

## Troubleshooting

### Executor Logs

Every managed executor run records host/startup output in `ad4m.log` in the launch account's data directory — `~/.ad4m/ad4m.log`
for the default account, `~/.ad4m/we-accounts/<slug>/ad4m.log` for one WE created. The path is
printed at startup (`[main] Executor log: …`).

- The last five runs are kept: `ad4m.log` is the current one, `ad4m.1.log` the one before, down to `ad4m.4.log`.
- Lines marked `HOST` come from `electron/main.js` — the path and binary it chose, the stale files it
  cleaned up, the exit code — and sit beside captured stdout/stderr. With `--log-dir`, Rust logger
  records go to `logs/executor-0.log`, not this host file; its first line points there.
- The app's trace lines (`we:trace …`) are copied in as `HOST` lines too. A development build traces
  `interpretation` by default: each auto-processor step and each settled watched pass. A production
  build traces nothing until `localStorage.setItem('we:trace', '<scopes>')` (scopes in
  `installConsoleTrace.ts`). The Electron host copies them; the Tauri host does not yet.
- Each file stops at 50 MB and says so. Raise detail with the per-crate log levels in Settings.
- The executor's own log is in `<data folder>/logs/executor-<n>.log` (see "The executor: how the
  app runs it").

The Tauri host writes the same files by the same rules. See `electron/executorLog.js`.

### Executor Binary Not Found

`pnpm electron:dev` downloads the executor WE pins; if it is missing, run `pnpm ad4m:executor`. On
macOS, where none is published, or to run your own build, see
[The executor you run locally](../../docs/contributing/ad4m-and-deploys.md#the-executor-you-run-locally).

The custody service is built with cargo on the first run. Without Rust the app starts with identity
off.

### Embedded App Not Loading

Check the console for errors. Common causes:

- In development, the app's own dev server is not running, or the seed has no `paths.devServer` for it
- In a packaged build, the app's `paths.dist` was not built before packaging
- The app never asks for its credentials (see
  [`embedding-external-apps.md`](../../docs/guides/embedding-external-apps.md))

### Login Hangs After HMR Update (Dev Mode)

A hot reload can break the WebSocket connection to the executor and leave stale references to it.
Reload the window (Ctrl+R / Cmd+R) after changing code the connection depends on.

### Electron Binary Not Downloading

`scripts/ensure-electron.cjs` runs on `postinstall` and again at the start of `pnpm electron:dev`. It
unpacks Electron from the download cache when Electron's own install script fails silently. To run it
by hand, from this folder:

```bash
node scripts/ensure-electron.cjs
```

### Screen Sharing Not Working

- Look for `[we] refused …` in the terminal: the page asking is not WE or one of the seed's apps, or
  it is an app on a dev server that is not on `localhost` (see [Screen sharing](#screen-sharing))
- Closing the picker without choosing counts as a cancelled share

### Build Fails

If the build fails, check:

- The resources to bundle: `electron-builder.config.js`, and `electron/seed-extra-resources.json`, which
  is generated from the seed
- The executor is there: `node scripts/ad4m-executor.mjs --path`, from the repository root, prints it
- Rust is installed, or `AD4M_CUSTODY` names a built custody service
- Every app in the seed has its `paths.dist` folder

### Executor log diagnostics

Each run starts `ad4m.log` with `executor log: <dataPath>/logs/executor-0.log`.
The host file records startup/custody and captured stdout/stderr; Rust's `--log-dir` writes the
actual executor log in `logs/executor-0.log`, keeping rotated runs 1–4. Runtime's log viewer reads
that Rust log, not `ad4m.log`. Direct stdout/stderr (including dependency prints and early
panics) is only in `ad4m.log`; the ZIP includes both files.

Startup settings can show/hide the live log: 200, 1000 or 2000 lines, text/level filtering and a
follow-tail control. Scrolling up pauses following without stopping collection. Polling is every
two seconds only while the panel is mounted in a visible window; closing it, hiding the app or
leaving settings stops polling. Count changes, polling and panel remounts share one store-owned
single-flight scheduler, retaining only the newest queued count. Late hidden-session results and
errors are discarded; diagnostic errors cannot erase foreground settings failures. Filters are
local, not backend queries: severity comes only from actual Rust record headers, with continuation
lines kept together and a mid-record tail classified as unknown.

**Open log folder** and **Export logs ZIP** are available here, in the Electron app's **Help** menu and on its tray menu.
The main process owns both paths: the account path bound to the managed executor launch supplies regular
`logs/*.log` and `ad4m*.log` files, and a native Save dialog supplies the destination.
Symlink files/directories are not traversed; a file removed by normal rotation is skipped. Export
streams stop at each discovered file size, and a failed archive is closed before its temp file is
removed. Nonempty FileHandle-backed source streams exclusively own their handles and are awaited
to closure before failure cleanup, preserving the original export error. A pending account selection does not redirect diagnostics until a managed launch adopts
that account. External-executor mode advertises no file capability and main-process handlers refuse it. No renderer-supplied path is accepted; IPC remains
restricted to the main app window's top frame. Export cancellation writes nothing. Logs may hold
private data: inspect an archive before sharing it. Tauri/web omit these Electron-only controls;
a remote runtime never opens the local executor's logs.

Startup log presets write `log_config` through the existing runtime config port (or the Tauri
settings adapter). **Default** removes overrides; **Network debug** sets kitsune2 and holochain_p2p
to debug, iroh to info. Default has no bare fallback level, so unlisted targets (including
kitsune2 and iroh) are off at every level. Language `console.log` maps to rust_executor debug
and is hidden by the default rust_executor=info. Network debug enables those network targets
but leaves language `console.log` hidden; **Debug everything** exposes it too. These persistent presets require an executor restart, not an app UI reload;
a remotely served executor must be restarted on its host if runtime restart refuses. An inherited
RUST_LOG environment filter takes precedence over log_config, so restarting alone does not override
that launch environment; remove/change RUST_LOG on the executor host or use the live override.

**Debug everything for 30 minutes** is a separate, immediate operator runtime override, not a
persistent config write. It calls `runtime.setLogFilter('debug', 1800)` through the backend port;
no restart is needed. The runtime automatically restores its startup filter after that TTL. Debug and Revert mutations
are serialized in intent order per backend, so a quick Revert cannot be overtaken by an earlier Debug.
**Revert live filter now** sends an empty filter, restoring the startup filter immediately.
The status reports the startup filter, override and UTC reversion deadline from `runtime.logFilter`.
Status reads are single-flight per backend and never hold up startup-settings discovery or tail
refreshes. Errors are isolated and shown beside these controls even while the viewer is closed;
a missing-method error explains that the executor does not support live filter RPCs. Failed Debug/Revert
actions remain visible through successful background status reads until a new Debug/Revert intent
or a successful mutation; status success clears only a read failure. It refreshes
on settings load, every successful visible log poll, after override/revert and on
**Refresh filter status**; a closed viewer does not poll. It is the last reported status, not a
countdown. Saved startup presets and the running startup filter can differ until the next restart.
The global debug level does not bypass backend privacy guards: rmcp remains warn to protect MCP
session IDs, and a configured startup message regex remains in force. Debug logs can still contain
private data: enable them only for the diagnostic period you need.

Support was checked against `@coasys/ad4m` 0.13.1-staging.28, executor commit
`7f1531c6fe5a926aec7a7ef2ae51df96c2b7b9ce`: SDK `RuntimeClient.setLogFilter`/`logFilter`,
operator-only RPC registration and Rust `log_filter` bare-level parsing. The protocol default TTL
is 1800 seconds, maximum 14400; this UI deliberately uses the bounded 1800-second option.
