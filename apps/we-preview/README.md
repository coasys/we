# we-preview — WE with nothing behind it

The fourth host, beside `we-web` / `we-electron` / `we-tauri`. It runs **the whole application** —
the same `<App/>`, the same stores, the same renderer, the same design system — over
`@we/backend-inmemory` instead of an AD4M executor.

```sh
pnpm --filter @we/app-preview dev      # http://localhost:3100
pnpm --filter @we/app-preview build
```

No executor, no agent setup, no neighbourhood, no network. It boots in a headless browser in a
couple of seconds, which is what makes a render → screenshot → adjust loop possible at all.

## What it is not

It is **not** a stripped-down template preview. The shell is itself templates — `Sidebar`,
`Settings`, `Profile`, `BootScreen`, `TemplateEditor`, the marketplace and spaces
surfaces all live in `@we/template-shell` — so all of it renders here, and you can click around.
The only difference from `we-web` is which `BackendConnector` `PlatformProvider` receives.

That property is the point. A harness with stubbed stores would drift from the real ones, and every
screenshot would then be of a fiction — templates matched against behaviour the application does not
have. Here the stores are the real stores.

## Why it is a separate app rather than a flag on we-web

Apps _are_ deployments in this monorepo, which is what the seed file expresses. A preview
deployment wants modules off and no `ad4m` block, and it must not drag `@we/backend-inmemory` or
fixture data into the production web bundle — which a runtime `?backend=inmemory` flag would, unless
fought. The cost of the split is a small entry and a platform adapter.

## The seed is derived, not declared

There is deliberately no `we-preview.seed.json`. `templates` is not read at runtime:
`pnpm --filter @we/app-shell generate-templates` compiles the **root** seed's list into
`bundledTemplates.generated.ts`, one registry for the whole monorepo. A second seed naming a
different set would declare templates this build cannot import. So `src/index.tsx` spreads the root
seed and overrides only what this host genuinely differs on: no modules unless the fixture names them, `apps: []`, no `ad4m`, and WE's own app rather
than the seed's.

A fixture names the modules it needs in its `modules`. None load by default because the
globe mounts Cesium and the call module wants media devices: neither survives a headless screenshot
usefully, and a spinning globe makes every render of the same template differ from the last.

## Taking a screenshot

With the dev server running, in another terminal:

```sh
pnpm --filter @we/app-preview shoot                        # every bundled fixture
pnpm --filter @we/app-preview shoot --fixture discord      # one
```

It drives the Chrome installed on the machine and writes to `apps/we-preview/shots/`.

| Flag                  | What it does                                                                            |
| --------------------- | --------------------------------------------------------------------------------------- |
| `--fixture <id>`      | The fixture to render. Every bundled one when left out                                  |
| `--width`, `--height` | The viewport, 1440 × 900 by default                                                     |
| `--scale <n>`         | Device pixel ratio, 2 by default                                                        |
| `--full`              | The whole scrollable page                                                               |
| `--clip <selector>`   | Only the first element that matches                                                     |
| `--target <image>`    | Also writes the target and the render side by side, and prints the main colours of each |
| `--wait <ms>`         | Time to settle after boot, 1500 by default                                              |
| `--base <url>`        | The server to use, `http://localhost:3100` by default                                   |

A relative `--target` is taken from this folder, not from where you ran the command.

`node scripts/measure.mjs <image.png>`, run from this folder, reads the colours and column widths of a
reference screenshot.

### Address parameters

| Parameter       | What it does                                                              |
| --------------- | ------------------------------------------------------------------------- |
| `?fixture=<id>` | The bundled fixture to open                                               |
| `?route=<path>` | The route to open instead of the fixture's own                            |
| `?templateUrl=` | A template's JSON to render. It must be on the same origin as the page    |
| `?fixtureUrl=`  | A fixture's JSON, with its content, shapes and templates. Same origin too |
| `?bare=1`       | With `templateUrl`: the template alone, without the app around it         |

### Rendering a template file

`we-render` (`packages/cli/scripts/we-render.ts`) renders a template's JSON, or a fixture file, to a PNG
or SVG. It serves the built preview itself, so build this app first; no dev server is needed. The
options are listed at the top of the script.

## What it cannot show truthfully

Worth knowing before pointing it at shell design work rather than at templates:

- **Backend-specific settings surfaces render degraded.** `createInMemoryBackendPorts` omits the
  optional `runtime` port and this host omits `AccountHost`, so RuntimeSettings, LanguageSettings,
  HostSettings and AccountSettings show their capability-gated empty states. Both omissions are
  supported states, feature-detected member by member — the same shape the web host has.
- **"Earn with it" lists in memory.** `createInMemoryBackendPorts` builds the optional `hosting` port
  only when asked (`hosting: true`), and this host asks. Publishing, updating and withdrawing a listing
  move through the real states, and the listing is gone on reload. Nothing reaches an index.
- **"Find a host" reads a static list.** `previewSeed.platformApiUrl` is this preview's own origin,
  so the host list is read from `public/v1/index/hosts`: three test hosts on `example.org`, in the
  shape the platform's `GET /v1/index/hosts` answers (`readHostEntry` in `@we/app-shell` is the
  parser). Edit that file to show other hosts, or an empty list.
  Both pages are in Settings, which opens as a dialog, so `?route=` does not reach them: open
  Settings, then Devices ("Find a host") and This device ("Earn with it").
- **Join and publish are simulated** against `inmemory://` URIs. Useful rather than limiting: those
  flows become screenshottable.
- **The agent starts unlocked.** A locked agent is the port's honest default and what the
  executor-free boot suite exercises, but here it would put a password prompt in front of every
  screenshot.

## Typecheck

```sh
pnpm --filter @we/app-preview typecheck
```

It typechecks the shell's source along with its own, through the `@shared` and `@solid` path aliases in
its `tsconfig.json`. If you are copying this app as a starting point, copy that file too.
