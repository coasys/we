# WE Web App

Browser-based launcher for the WE platform. This web application uses the `@we/app-shell` package to provide a platform-agnostic interface. It signs in with Coasys Connect (`@coasys/connect`), or to a host by its address.

## What This App Does

The WE web launcher:

- Runs entirely in the browser (no installation required for the launcher itself)
- Signs in with Coasys Connect: the browser links to an identity that one of the person's own
  devices holds
- Or signs in to a host by its address, with an email and password
- Provides the same core functionality as the desktop launchers (Electron, Tauri)
- Shares the same codebase via `@we/app-shell`

## Architecture

- **Frontend** (`src/`): SolidJS app using the shared `@we/app-shell`
- **Platform Adapter** (`src/platform/webPlatform.ts`): what a browser can do
- **Hosts** (`src/platform/`): the browser's and the phone's `BaseHost`
- **Backend Connectors** (`src/platform/`): `ad4mConnector.ts` connects through Coasys Connect, `hostedConnector.ts` carries a session on a host reached by its address (over `@coasys/ad4m`), `guestConnector.ts` a guest from an invite link (an account the link makes on that host), `bootSession.ts` a session the embedding host hands over, and `deviceKeyConnector.ts` the phone app
- **Endpoints** (`config/<COASYS_ENV>.json`, read by `config/endpoints.mjs`): the identity origin, the platform API origin and the store origin of this build. `COASYS_ENV` picks the file (`production` is the default). `e2e` points at local origins (`localhost:4410` for the app, `127.0.0.1:4400`–`4402` for the Connect site, the registry and the identity store); it is the only environment that may name `http:` origins, and only on `localhost` or `127.0.0.1`. The live Connect suite (`apps/identity-site/e2e-live`) serves this build with `COASYS_ENV=e2e pnpm build:web`.
- **Build Tool**: Vite with SolidJS plugin

## Before a session

This page is what a browser opens, and what the phone app (`apps/we-mobile`) ships inside its WebView.
It boots with **no backend**. Before anything is connected it draws the seed's app before a session
(the bundle's `base` template, the Coasys cartridge's being
`packages/templates/cartridges/src/coasys/base.ts`) against `baseStore` alone:

- the first run, with three doors: make an identity, link this device to one, bring one back from the
  12 words;
- a phone joining an identity;
- where to connect: This computer (Electron), My hosts, Add a host by address, and Find a host (the
  hosting index, with "Try again" when it does not answer);
- in a browser, the host's sign-in and create-account screens;
- offline, with "Try again";
- the identity's devices and security, read only.

When a place is chosen, `BaseBoot` (`@we/app-shell/solid`) mounts WE's `App` in the same page with the
connector for that place. A Coasys Connect session is never stored in the page, so a browser asks
again after a reload; a browser already holding a hosted session has chosen, and resumes it without
being asked. No step of the base takes a secret except a host's own email and password; Connect's
steps open its frame. A guest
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
browser's connection choice → the Connect hand-off, and no Connect session kept in the page across a reload; and its first
run → add a host by address → sign in → resume after a reload → sign out, against a fake
host and a fake hosting index (nothing leaves the machine), and a browser's stored session resumed. The phone's native
`DeviceKey` plugin is the one stand-in. `WE_CHROME` names the Chrome to run (`/usr/bin/google-chrome`
by default), and `WE_COASYS_SHOTS=<dir>` keeps a screenshot after each step.

`scripts/seeded.mjs` runs a command for a seed unless `WE_SEED` names another. A seed other than the
default writes its registries to `packages/app-shell/.seed-build/<name>/`, so it never overwrites the
checked-in ones. `dist/` holds whichever seed was built last.

### Paid hosts

The connector in `src/platform/hostedConnector.ts` marks every session on somebody else's host as
`hosted`. For those, `sessionStore.creditGate` shows the "Add credits to start" screen when the
balance is zero, or when the host refused a call for credits.

### Hosts

`src/platform/` holds the `BaseHost` for each device this page runs on; the desktop shells render the
same `BaseBoot` from their own entries with the shell's `desktopBaseHost`:

| File                                                        | Host                    | Identity                | Places                                               |
| ----------------------------------------------------------- | ----------------------- | ----------------------- | ---------------------------------------------------- |
| `webBaseHost.ts`                                            | A browser               | none                    | Coasys Connect, and hosts by address (email sign-in) |
| `phoneBaseHost.ts`                                          | The phone app's WebView | the `DeviceKey` plugin  | the hosts the person added (key login)               |
| `chooseBaseHost.ts`                                         | Picks one of the two    | by the plugin answering |                                                      |
| `packages/app-shell/src/shared/platform/desktopBaseHost.ts` | Electron and Tauri      | the custody service     | this computer, and the account's servers (Electron)  |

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
3. **The base app's connection choice**, with two kinds of place. **Link this browser** is Coasys
   Connect: it shows a link and a
   QR code. The person opens the link in a Coasys app that holds their identity (the desktop
   identity window, or the phone app), compares the match code on both screens, and confirms. The
   browser then holds a device key of its own. It never holds the master key. Devices lists it as a
   browser with its last use, and **Revoke device key** removes it. The other places are the hosts
   the person reached by their address (typed, or picked from the hosting index) and signed in to
   with an email and a password, or made an account on.

A Connect session's token stays in this page's memory. Nothing in `localStorage` or `sessionStorage`
holds it, so a reload signs in again through Connect (the identity frame renews it). A hosted
session is kept under one WE-owned key (`we.hosted.session`), so a reload resumes it and Sign out
ends it on the host and here. A guest tab also keeps its host address in `sessionStorage`, so a
reloaded guest tab stays a guest; it is gone with the tab. The phone app signs in with its device
key instead (see [Hosts](#hosts)).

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
session wins over a guest link in the same page, and so does a session the person already holds on
a host: the link takes them to the space's join gate instead of swapping their identity for a guest's.

A host's sign-in goes: the host's address (typed, or picked from the hosting index), an email and a
password (or a new account), then one AD4M client on that host.

**Note:** A host is reached by its `https://` address.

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
- ❌ Needs one of the person's own devices to link it, or a host to sign in to (its address, or one from the hosting index)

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
- `src/platform/ad4mConnector.ts` is the `BackendConnector` for Coasys Connect: it opens Connect, waits
  for the person to connect, and builds WE's backend ports over the client it gets (`backendFor`).

A host reached by its address is signed in to with an email and a password, in the base app's own
sign-in screens (Connect draws its own in its frame):

- `src/platform/hostedPort.ts` makes the four calls (`user.multiUserEnabled`, `user.create`, `user.login`,
  `user.logout`) over the host's WebSocket, and `agent.status` to ask whether a kept session still works.
- `packages/app-shell/src/shared/connect/hostedSignIn.ts` is the flow (address, email, password or new
  password) and `sessionStore.ts` keeps the one session under one WE-owned key, `we.hosted.session`.
- `src/platform/hostedConnector.ts` opens one `Ad4mClient` from `@coasys/ad4m` with the kept token and
  hands the session to the app. A host that does not answer is "Can't reach" with "Try again" and the
  session is kept. A host that refuses the token ends the session and shows the connection choice.
- `src/platform/guestConnector.ts` makes a throwaway account for a guest link over the same port, and
  marks the tab (`storedSession.ts`) so a reload comes back to it.

## Embedding External Apps

The web launcher can embed external apps via iframe using the same postMessage protocol as the desktop apps. See [`embedding-external-apps.md`](../../docs/guides/embedding-external-apps.md) for the complete integration guide.

**Advantages in Web:**

- The browser's own `getDisplayMedia()` for screen sharing
- Standard browser security model
- Works with any web-based embedded app

**Note:** The embedded app will receive AD4M credentials the same way as in desktop launchers, but the credentials come from the session the person signed in with (Coasys Connect, a host, or the boot session) rather than a bundled executor.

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

`WE_UNIVERSE` (`development`, `staging` or `production`; development when unset) names the universe the build belongs to, and with it which of the seed's hosting indexes the app reads (`hostingIndex` in the seed; `packages/app-shell/src/shared/hosting/universe.ts`). A production deploy sets `WE_UNIVERSE=production`.

### CORS Considerations

The app communicates with a host over a WebSocket and, for the hosting index, one `fetch`. Ensure each allows connections from your web app's domain.

## Troubleshooting

### "Can't reach host"

The address is right but the host did not answer. Check that the host is up, then choose "Try again". A
host that answered and turned the session down sends the person back to the connection choice to sign in
again.

### Connection Failed

1. Check the address starts with `https://` (only a loopback address may use plain `http://`)
2. Check the host takes email sign-in
3. Check the host allows connections from this page's domain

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
