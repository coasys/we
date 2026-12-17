# WE Web App

Browser-based launcher for the WE platform. This web application uses the `@we/app-shell` package to provide a platform-agnostic interface with web-specific sign-in to a host by its address.

## What This App Does

The WE web launcher:

- Runs entirely in the browser (no installation required for the launcher itself)
- Signs in to a host by its address, with an email and password
- Provides the same core functionality as the desktop launchers (Electron, Tauri)
- Shares the same codebase via `@we/app-shell`

## Architecture

- **Frontend** (`src/`): SolidJS app using the shared `@we/app-shell`
- **Hosts** (`src/platform/`): the browser's and the phone's `BaseHost`, and the hosted connector over `@coasys/ad4m`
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
connector for that place. A browser already holding a hosted session has chosen: it is resumed,
not asked. No step of the base takes a secret; each one opens the host's own identity window. A guest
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
browser's first run → add a host by address → sign in → resume after a reload → sign out, against a fake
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

| File                                                        | Host                    | Identity                                       | Places                                              |
| ----------------------------------------------------------- | ----------------------- | ---------------------------------------------- | --------------------------------------------------- |
| `webBaseHost.ts`                                            | A browser, not linked   | none (`browserBaseHost.ts` says how to link)   | the hosts signed in to, by address (email sign-in)  |
| `browserBaseHost.ts`                                        | A browser, linked       | its device key (`@coasys/browser-custody`)     | the hosts the person added (key login)              |
| `phoneBaseHost.ts`                                          | The phone app's WebView | the `DeviceKey` plugin                         | the hosts the person added (key login)              |
| `chooseBaseHost.ts`                                         | Picks one of the three  | by the key answering, and whether it is linked |                                                     |
| `packages/app-shell/src/shared/platform/desktopBaseHost.ts` | Electron and Tauri      | the custody service                            | this computer, and the account's servers (Electron) |

**The desktop's remote servers** are listed where the shell keeps them (Electron; Tauri keeps none).
Picking a row records it with the shell (a server's address, or none for this computer), and resuming
records nothing, so a server chosen in Settings survives the reload. A row picked offline is still
recorded when it is handed off later. Every row has the one connector: it brings this computer's
executor up, then signs in to the recorded server with this computer's device key. A server that will
not let this computer in leaves the session on this computer, and Settings → Devices says why.

### Linking a browser

A browser is always a **linked device** of an identity made in the Coasys app on a phone or a
computer: it makes none, restores none and keeps no master key. Its device key is
`@coasys/browser-custody` (a wasm module, its seeds sealed in this origin's IndexedDB, so it needs https
or `localhost`), loaded lazily by `src/platform/browserDeviceKey.ts` only where the phone's native
plugin is absent. The first run of an unlinked browser says to make the identity in the app and link
this browser from there; its "Link this browser" door opens `/link/`.

`/link/` (`link/`, built apart from the app by `scripts/build-link.mjs` under its own policy: the
identity window's, plus `'wasm-unsafe-eval'` and the identity store's origin) is the shared identity
window (`@we/identity-window`) over a browser transport (`link/transport.ts`) for the join only: paste
the offer link or scan its code with the camera (where the browser has `BarcodeDetector`), name this
browser, check the match code, wait to be let in. The join itself is `@we/identity-window/join`,
shared with the phone's transport. Once linked, `chooseHost` picks `linkedBrowserHost`, and the host
directory and "Add a host by address" log in with the key (`deviceKeyConnector.ts`). A host that does
not know the identity yet answers `not-known`, which the page says in plain words. Email sign-in
stays for a browser that is not linked.

The identity store comes from the build's network (`scripts/seed-vite.mjs`, `identityStore`): staging
and dev use `https://store.ad4m.dev` with the key from the ad4m repository's `cli/mainnet_seed.json`;
production uses `https://store.coasys.id`, whose keys are not in this repository, so a production
build needs `AD4M_IDENTITY_STORE_KEYS` (comma-separated) or it links no browser and says so.
`AD4M_IDENTITY_STORE_URL` names another store, and then its keys must be named too.

## How it Works

Unlike the desktop apps, which run their own AD4M executor, the web app connects to one that is
already running. WE's own sign-in screens connect to that host with an email and password.
The connection they return is what the rest of WE runs over.

1. Asks for a host's address (typed, or picked from the hosting index)
2. Signs in to it with an email and password, or makes an account there
3. Keeps the session, so a reload resumes it and Sign out ends it on the host and here
4. Opens one AD4M client on that host

**Note:** Users need a host they can reach by its `https://` address.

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
3. The build can be served from any static hosting (Vercel, Netlify, etc.)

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
- ❌ Needs a host to sign in to (its address, or one from the hosting index)

### Electron / Tauri

- ✅ All-in-one installation (includes AD4M executor)
- ✅ Can embed external apps via iframe
- ✅ Direct access to system resources
- ❌ Larger download size (includes executor)
- ❌ Platform-specific builds
- ❌ Manual updates

## Platform Adapter

The web page signs in to a host with an email and password, in the base app's own sign-in screens. No
third-party connect screen is drawn:

- `src/platform/hostedPort.ts` makes the four calls (`user.multiUserEnabled`, `user.create`, `user.login`,
  `user.logout`) over the host's WebSocket, and `agent.status` to ask whether a kept session still works.
- `packages/app-shell/src/shared/connect/hostedSignIn.ts` is the flow (address, email, password or new
  password) and `sessionStore.ts` keeps the one session under one WE-owned key, `we.hosted.session`.
- `src/platform/hostedConnector.ts` opens one `Ad4mClient` from `@coasys/ad4m` with the kept token and
  hands the session to the app. A host that does not answer is "Can't reach" with "Try again" and the
  session is kept. A host that refuses the token ends the session and shows the connection choice.
- `src/platform/guestConnector.ts` makes a throwaway account for a guest link over the same port.

## Embedding External Apps

The web launcher can embed external apps via iframe using the same postMessage protocol as the desktop apps. See [`embedding-external-apps.md`](../../docs/guides/embedding-external-apps.md) for the complete integration guide.

**Advantages in Web:**

- The browser's own `getDisplayMedia()` for screen sharing
- Standard browser security model
- Works with any web-based embedded app

**Note:** The embedded app will receive AD4M credentials the same way as in desktop launchers, but the credentials come from the session the person signed in with on the host rather than a bundled executor.

## Deployment

### Static Hosting

Build the app and deploy the `dist/` folder to any static host:

```bash
pnpm build
# Upload dist/ to Vercel, Netlify, GitHub Pages, etc.
```

The app routes in the browser, so the host must answer every path that is not a file with
`index.html`. `public/_redirects` does this on Netlify; set the same rule on any other host.

### Environment Variables

`WE_NETWORK` (`dev`, `staging` or `production`; staging when unset) names the network the build belongs to, and with it the hosting index: `https://hosting-dev.coasys.app`, `https://hosting-staging.coasys.app` or `https://hosting.coasys.app` (`packages/app-shell/src/shared/hosting/network.ts`). A production deploy sets `WE_NETWORK=production`. Nothing else is required.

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
