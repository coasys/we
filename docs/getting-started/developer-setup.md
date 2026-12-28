# Developer Setup

How to get WE running from a clone, and what each target needs. To understand what a deployment
contains once it runs, read [The Seed System](./seed-system.md).

## Prerequisites

Every target needs **Node.js 24** (`.nvmrc` has the exact version), **pnpm**
(`npm install -g pnpm`) and **git**. What else you need depends on what you want to run:

| Target       | Use it to                                              | Also needs                                                                                                                                           |
| ------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Preview**  | Work on the interface, with sample data and no node    | Nothing                                                                                                                                              |
| **Web**      | Run WE in a browser, on real data                      | One of your own devices that holds your identity (a desktop or phone app), to link the browser; and an AD4M node it can reach                        |
| **Electron** | Run the desktop app, which starts its own AD4M node    | Linux x64 with glibc 2.39 or newer (Ubuntu 24.04, Mint 22), or an executor you build yourself. Rust and Cargo, for the service that keeps identities |
| **Tauri**    | Work on the Tauri app (see [Tauri](#tauri) for status) | Rust and Cargo, [Tauri's system libraries](https://v2.tauri.app/start/prerequisites/), and an `ad4m` checkout beside `we`                            |

You do not need to clone AD4M or any other app, except for Tauri or to
[embed an external app](#embedding-an-external-app).

## Set up

```bash
git clone https://github.com/coasys/we.git
cd we
pnpm setup-workspace
```

`setup-workspace` installs dependencies, checks that the seed file parses, downloads the AD4M
executor WE is pinned to, builds every package and writes the Electron and Tauri configuration. The
checked-in `we-seed.json` needs no editing. The first run takes several minutes.

A missing executor is reported and does not stop setup: the preview and the web app work without it.

## Run it

```bash
pnpm --filter @we/app-preview dev   # Preview:  http://localhost:3100
pnpm dev:web                        # Web:      http://localhost:3000
pnpm dev:electron                   # Electron: opens a desktop window
```

### What you will see

- **Preview** opens straight into the app, already signed in, on data held in memory. Nothing is
  saved. It is the quickest way to see a change to a template, a component or the shell. What it
  cannot show is listed in [its README](../../apps/we-preview/README.md).
- **Web** opens on the first-run screens of the Coasys app, which WE's seed builds in, and then asks
  where your data lives. A browser runs no node and holds no master key, so you link it with
  Coasys Connect: **Link this browser** shows a link, you open it in a Coasys app on one of your own
  devices, and the browser signs in to a device of yours that runs an executor. A server has to run a version of AD4M
  that matches this build; see
  [Which server each deploy can be used with](../contributing/ad4m-and-deploys.md#which-server-each-deploy-can-be-used-with).
- **Electron** starts an executor of its own, then asks you to create an account or sign in. Use it
  when you want real data without setting up a node. It keeps that data where the seed's
  `ad4m.dataPath` says, which is `~/.ad4m` for WE's own seed. Without Cargo, the development app
  still starts, with identity turned off.

## Electron

`pnpm dev:electron` downloads the pinned executor when it is missing, so a branch that pins another
AD4M commit fetches its own. To fetch it by hand, run `pnpm ad4m:executor`.

Nothing is published for macOS. There, or when you are changing AD4M itself, build the executor and
point the app at it, as described in
[The executor you run locally](../contributing/ad4m-and-deploys.md#the-executor-you-run-locally).

## Tauri

The Tauri app is maintained, but not fully tested or offered to users; Electron is the supported
desktop app.

It compiles the executor into the app from an `ad4m` checkout beside `we` (the seed's
`ad4m.repoPath`). The checkout must be at the commit WE pins:

```bash
# From the we/ directory
git clone https://github.com/coasys/ad4m.git ../ad4m
git -C ../ad4m checkout "$(node scripts/ad4m-pin.mjs --commit)"
pnpm setup-workspace
pnpm dev:tauri
```

## Embedding an external app

WE's seed embeds no external apps, so most people can skip this. To run one inside WE, build it, then
add an entry to the seed's `apps` list. For Flux:

```bash
# From the we/ directory
git clone https://github.com/coasys/flux.git ../flux
cd ../flux && pnpm install && pnpm build
```

```json
"apps": [
  {
    "id": "flux",
    "name": "Flux",
    "icon": "chat-circle",
    "description": "Social toolkit for communities",
    "capabilities": ["perspectives", "languages", "agents"],
    "commands": { "install": "pnpm install", "build": "pnpm build" },
    "paths": {
      "projectRoot": "../flux/app",
      "dist": "../flux/app/dist",
      "devServer": { "port": 3030, "host": "localhost" }
    }
  }
]
```

`id`, `name`, `icon`, `capabilities`, `paths.projectRoot` and `paths.dist` must all be there. If one
is missing, the app logs the problem to the console and starts without any of its feature modules.
Paths are relative to the `we/` directory. In development WE opens the app at its `devServer`, so
start that too. A production web build needs `paths.webUrl`, the address where the app is deployed.

Run `pnpm setup-workspace` after the change. What the app itself must do to connect is in
[Embedding External Apps](../guides/embedding-external-apps.md). Keep the entry out of your commits,
or put it in a [seed of its own](./seed-system.md#building-another-deployment).

## After pulling changes

```bash
pnpm install
pnpm setup-workspace
```

Run `pnpm install` yourself: setup skips it when `node_modules` already exists. Run
`pnpm setup-workspace` after editing the seed file too.

While you work, rebuild only the packages you touched and the ones that depend on them. Other
packages read each package's built output, so a change you have not built may not show up. See
[the development reference](../reference/development.md).

## Commands

Run these from the `we/` directory.

| Command                       | What it does                                                     |
| ----------------------------- | ---------------------------------------------------------------- |
| `pnpm dev` / `pnpm dev:web`   | Start the web app                                                |
| `pnpm dev:electron`           | Start the Electron app                                           |
| `pnpm dev:local`              | Electron on ad4m's local universe (`pnpm local up` there first)  |
| `pnpm dev:tauri`              | Start the Tauri app                                              |
| `pnpm build`                  | Build every package                                              |
| `pnpm build:web`              | Build the web app into `apps/we-web/dist`                        |
| `pnpm build:electron`         | Build the Linux AppImage into `apps/we-electron/dist-electron`   |
| `pnpm build:tauri`            | Build the Tauri AppImage, under `apps/we-tauri/src-tauri/target` |
| `pnpm build:all`              | Build every package and both desktop apps                        |
| `pnpm test`                   | Run every package's tests                                        |
| `pnpm typecheck`              | Typecheck every package                                          |
| `pnpm lint` / `pnpm lint:css` | Run ESLint / Stylelint                                           |
| `pnpm validate:schemas`       | Check every template schema                                      |
| `pnpm validate:seed`          | Check the seed file (needs a build first)                        |

The checks to run before opening a pull request are in
[CONTRIBUTING.md](../../CONTRIBUTING.md#before-you-open-a-pr).

## Generated configuration

The desktop apps' ports, bundled resources and content security policy are generated from the seed by
`apps/we-electron/scripts/generate-seed-config.cjs` and
`apps/we-tauri/scripts/generate-seed-config.cjs`. Change the seed, not the files they write.

## Troubleshooting

**The AD4M executor is missing.** Run `pnpm ad4m:executor`. It says what is wrong when it cannot
download one.

**An embedded app's `dist` is missing.** Build that app in its own repository, then run setup again.

**`Cargo.toml` is missing (Tauri).** Run `pnpm setup-workspace`, which writes it from the seed.

**`pnpm validate:seed` says a bundle or example names no file.** WE's own are build output. Run
`pnpm --filter '@we/template-cartridges...' build`, or a full `pnpm build`, and check again.

**The build runs out of memory.** Give Node more, as CI does:
`NODE_OPTIONS='--max-old-space-size=8192' pnpm build`.

## Support

For issues or questions, open an issue on GitHub. If you have found a security problem, do not open
an issue: follow [SECURITY.md](../../SECURITY.md).
