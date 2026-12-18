# WE Web App

Browser-based launcher for the WE platform. It uses the `@we/app-shell` package for a platform-agnostic interface, and signs in with Coasys Connect (`@coasys/connect`).

## What This App Does

The WE web launcher:

- Runs entirely in the browser (no installation required for the launcher itself)
- Signs in with Coasys Connect: the browser links to an identity that one of the person's own
  devices holds
- Provides the same core functionality as the desktop launchers (Electron, Tauri)
- Shares the same codebase via `@we/app-shell`

## Architecture

- **Frontend** (`src/`): SolidJS app using the shared `@we/app-shell`
- **Platform Adapter** (`src/platform/webPlatform.ts`): what a browser can do
- **Backend Connectors** (`src/platform/`): `ad4mConnector.ts` connects through Coasys Connect, `guestConnector.ts` a guest from an invite link, `bootSession.ts` a session the embedding host hands over, and `deviceKeyConnector.ts` the phone app
- **Endpoints** (`config/<COASYS_ENV>.json`, read by `config/endpoints.mjs`): the identity origin, the platform API origin and the store origin of this build. `COASYS_ENV` picks the file (`production` is the default).
- **Build Tool**: Vite with SolidJS plugin

## Before a session

This page is what a browser opens, and what the phone app (`apps/we-mobile`) ships inside its WebView.
It boots with **no backend**. Before anything is connected it draws the seed's app before a session
(the bundle's `base` template, the Coasys cartridge's being
`packages/templates/cartridges/src/coasys/base.ts`) against `baseStore` alone:

- the first run, with three doors: make an identity, link this device to one, bring one back from the
  12 words;
- a phone joining an identity;
- where to connect;
- offline, with "Try again";
- the identity's devices and security, read only.

When a place is chosen, `BaseBoot` (`@we/app-shell/solid`) mounts WE's `App` in the same page with the
connector for that place. A session is never stored in the page, so a browser asks again after a
reload. No step of the base takes a secret; each one opens the host's own identity window. A guest
link skips all of this and boots the guest connector. The design is in "Before a session" in
[`apps-as-data.md`](../../docs/architecture/apps-as-data.md).

Which app is drawn is chosen by the seed. `WE_SEED` names it, `we-seed.json` being the default:

```bash
pnpm build:coasys                    # everything, for seeds/coasys.seed.json, from the repository root
pnpm dev:coasys                      # the dev server for that seed
pnpm --filter @we/app-web acceptance # the built page in Chrome, with no executor (after build:coasys)
```

The acceptance test (`acceptance/base.acceptance.mjs`) serves `dist/` and acts as a person does: the
phone's first run and its three doors, "Link to another device" leaving for the phone's identity page,
no "Skip for now" on the phone (a stored skip is ignored), Settings and Devices from the first run, with
an identity where to connect → offline → "Try again" → back online, then the
browser's connection choice → the hand-off, and no session kept in the page across a reload. The phone's native
`DeviceKey` plugin is the one stand-in. `WE_CHROME` names the Chrome to run (`/usr/bin/google-chrome`
by default), and `WE_COASYS_SHOTS=<dir>` keeps a screenshot after each step.

`scripts/seeded.mjs` runs a command for a seed unless `WE_SEED` names another. A seed other than the
default writes its registries to `packages/app-shell/.seed-build/<name>/`, so it never overwrites the
checked-in ones. `dist/` holds whichever seed was built last.

### Hosts

`src/platform/` holds the `BaseHost` for each device this page runs on; the desktop shells render the
same `BaseBoot` from their own entries with the shell's `desktopBaseHost`:

| File                                                        | Host                    | Identity                | Places                                              |
| ----------------------------------------------------------- | ----------------------- | ----------------------- | --------------------------------------------------- |
| `webBaseHost.ts`                                            | A browser               | none                    | Coasys Connect                                      |
| `phoneBaseHost.ts`                                          | The phone app's WebView | the `DeviceKey` plugin  | the hosts the person added in Settings (key login)  |
| `chooseBaseHost.ts`                                         | Picks one of the two    | by the plugin answering |                                                     |
| `packages/app-shell/src/shared/platform/desktopBaseHost.ts` | Electron and Tauri      | the custody service     | this computer, and the account's servers (Electron) |

**The desktop's remote servers** are listed where the shell keeps them (Electron; Tauri keeps none).
Picking a row records it with the shell (a server's address, or none for this computer), and resuming
records nothing, so a server chosen in Settings survives the reload. A row picked offline is still
recorded when it is handed off later. Every row has the one connector: it brings this computer's
executor up, then signs in to the recorded server with this computer's device key. A server that will
not let this computer in leaves the session on this computer, and Settings → Devices says why.

## How it Works

Unlike the desktop apps, which run their own AD4M executor, the web app has no keys of its own.
At start it takes one of three ways in, in this order:

1. **A boot session**, when the host that serves the page sets `window.__WE_AD4M_SESSION`
   (see below).
2. **A guest session**, when the page was opened from a guest link (`/join/<space>?host=<url>`), or
   when this tab was a guest before a reload.
3. **Coasys Connect**. The signed-out screen offers **Link this browser**: it shows a link and a
   QR code. The person opens the link in a Coasys app that holds their identity (the desktop
   identity window, or the phone app), compares the match code on both screens, and confirms. The
   browser then holds a device key of its own. It never holds the master key. Devices lists it as a
   browser with its last use, and **Revoke device key** removes it.

The session token stays in this page's memory. Nothing in `localStorage` or `sessionStorage` holds
it, so a reload signs in again through Connect (the identity frame renews it). The one thing kept
is a guest tab's host address in `sessionStorage`, so a reloaded guest tab stays a guest; it is
gone with the tab. The phone app signs in with its device key instead (see [Hosts](#hosts)).

### The boot session

A host that already holds a token for an executor (the ad4m Docker entrypoint, the SFU's Electron
client) sets one global before WE's script runs:

```js
window.__WE_AD4M_SESSION = { url: 'http://127.0.0.1:12000', token: '<token>' };
```

- `url` is the executor: an `http(s)` or `ws(s)` address.
- `token` is a token that executor issued: a grant, or its operator credential.

WE reads it once, at start, and removes it from `window`. It writes it nowhere. WE does not renew
the token: the host that issued it owns its lifetime. A value that is not `{ url, token }` is
logged to the console and ignored; the app then starts as if the host had set none. A boot
session wins over a guest link in the same page.

## Development

To run in development mode:

```bash
pnpm dev
```

This will:

1. Start the Vite dev server at `http://localhost:3000`
2. Enable hot module reloading

## Testing

```bash
pnpm test             # unit tests
pnpm acceptance       # the built page in Chrome, with no executor
pnpm test:live        # calls, against a real executor
pnpm test:spaces      # the Coasys app's spaces, against a real executor
pnpm test:feed-scale  # the Feed of a very large space
```

What the last three need, and how to run them with their builds, is in
[`docs/testing/e2e.md`](../../docs/testing/e2e.md).

## Building

To build for production:

```bash
pnpm build
```

This will:

1. Build the app with Vite
2. Output optimized static files to `dist/`
3. The build can be served from any static hosting (Cloudflare Pages, etc.)

## Preview Production Build

To preview the production build locally:

```bash
pnpm serve
```

## Differences from Desktop Apps

### Web (this app)

- ✅ Launcher runs in browser (no launcher installation)
- ✅ Cross-platform (works on any OS with a browser)
- ✅ Auto-updates (just refresh the page)
- ✅ Native browser APIs (screen sharing works out of the box)
- ✅ Can embed external apps via iframe (same postMessage pattern)
- ❌ Needs one of the person's own devices to link it, and an executor to connect to

### Electron / Tauri

- ✅ All-in-one installation (includes AD4M executor)
- ✅ Can embed external apps via iframe
- ✅ Direct access to system resources
- ❌ Larger download size (includes executor)
- ❌ Platform-specific builds
- ❌ Manual updates

## Platform Adapter

- `src/platform/webPlatform.ts` is the `PlatformAdapter`: which platform this is, and where an embedded
  app is loaded from.
- `src/platform/ad4mConnector.ts` is the `BackendConnector`: it opens Coasys Connect, waits for the
  person to connect, and builds WE's backend ports over the client it gets (`backendFor`).

## Embedding External Apps

The web launcher can embed external apps via iframe using the same postMessage protocol as the desktop apps. See [`embedding-external-apps.md`](../../docs/guides/embedding-external-apps.md) for the complete integration guide.

**Advantages in Web:**

- The browser's own `getDisplayMedia()` for screen sharing
- Standard browser security model
- Works with any web-based embedded app

**Note:** The embedded app will receive AD4M credentials the same way as in desktop launchers, but the credentials come from Coasys Connect (or the boot session) rather than a bundled executor.

## Deployment

### Static Hosting

Build the app and deploy the `dist/` folder to any static host:

```bash
pnpm build
# Upload dist/ to Cloudflare Pages, GitHub Pages, etc.
```

The app routes in the browser, so the host must answer every path that is not a file with
`index.html`. `public/_redirects` does this on Cloudflare Pages (the deploy is `.github/workflows/web-deploy.yaml`); set the same rule on any other host.

### Environment Variables

None are required. All of these are read at build time: `COASYS_ENV` (`production` or `staging`)
picks `config/<COASYS_ENV>.json`, the endpoints of the build; `WE_SEED` chooses the seed; and
`WE_DEV_FEATURES=true` includes the developer features, which a production build leaves out.

### CORS Considerations

The app communicates with the AD4M executor via WebSocket. Ensure your AD4M executor allows connections from your web app's domain.

## Troubleshooting

### Connection Failed

1. Connecting to your own computer: check that an AD4M executor is running there, and that the
   firewall allows connections to localhost
2. Connecting to a hosted node: check the node's address, and that it is reachable from this network
3. Open the browser's console for the reason the connection was refused

### Build Fails

If the build fails:

- Clear node_modules and reinstall: `rm -rf node_modules && pnpm install`
- Clear Vite cache: `rm -rf node_modules/.vite`
- Check that all workspace dependencies are built: `pnpm build` from root

## Related Apps

- `@we/app-electron`: the Electron desktop app
- `@we/app-tauri`: the Tauri desktop app, maintained, but not fully tested or offered to users

Both use the same `@we/app-shell` but with different platform adapters.

## License

MIT
