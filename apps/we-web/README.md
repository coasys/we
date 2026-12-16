# WE Web App

Browser-based launcher for the WE platform. This web application uses the `@we/app-shell` package to provide a platform-agnostic interface with web-specific authentication via `ad4m-connect`.

## What This App Does

The WE web launcher:

- Runs entirely in the browser (no installation required for the launcher itself)
- Authenticates with AD4M using the `ad4m-connect` desktop application
- Provides the same core functionality as the desktop launchers (Electron, Tauri)
- Shares the same codebase via `@we/app-shell`

## Architecture

- **Frontend** (`src/`): SolidJS app using the shared `@we/app-shell`
- **Platform Adapter** (`src/platform/webAdapter.ts`): Implements AD4M connection using `ad4m-connect`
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
connector for that place. A browser already holding an AD4M Connect session has chosen: it is resumed,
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
browser's connection choice → the hand-off, and a browser's stored session resumed. The phone's native
`DeviceKey` plugin is the one stand-in. `WE_CHROME` names the Chrome to run (`/usr/bin/google-chrome`
by default), and `WE_COASYS_SHOTS=<dir>` keeps a screenshot after each step.

`scripts/seeded.mjs` runs a command for a seed unless `WE_SEED` names another. A seed other than the
default writes its registries to `packages/app-shell/.seed-build/<name>/`, so it never overwrites the
checked-in ones. `dist/` holds whichever seed was built last.

### Paid hosts

The connector in `src/platform/ad4mConnector.ts` marks a session on somebody else's host as `hosted`.
For those, `sessionStore.creditGate` shows the "Add credits to start" screen when the balance is
zero, and `keepCreditsOutOfConnect` drops AD4M Connect's own `creditdepleted` event so its top-up
dashboard never opens behind WE's. Connect's settings button stays hidden for every signed-in session.

### Hosts

`src/platform/` holds the `BaseHost` for each device this page runs on; the desktop shells render the
same `BaseBoot` from their own entries with the shell's `desktopBaseHost`:

| File                                                        | Host                    | Identity                | Places                                              |
| ----------------------------------------------------------- | ----------------------- | ----------------------- | --------------------------------------------------- |
| `webBaseHost.ts`                                            | A browser               | none                    | AD4M Connect                                        |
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

Unlike the desktop apps which embed their own AD4M executor, the web app:

1. Connects to the `ad4m-connect` desktop application running on the user's machine
2. Requests authentication through ad4m-connect
3. Receives an authenticated AD4M client
4. Uses this client to connect to the user's AD4M executor

**Note:** Users must have:

- `ad4m-connect` desktop application installed and running
- AD4M executor running (managed by ad4m-connect)

## Development

To run in development mode:

```bash
pnpm dev
```

This will:

1. Start the Vite dev server (default port: 3000)
2. Open the app in your browser
3. Enable hot module reloading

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
- ❌ Requires ad4m-connect desktop app to be installed

### Electron / Tauri

- ✅ All-in-one installation (includes AD4M executor)
- ✅ Can embed external apps via iframe
- ✅ Direct access to system resources
- ❌ Larger download size (includes executor)
- ❌ Platform-specific builds
- ❌ Manual updates
- ❌ Screen sharing requires polyfill (Electron only)

## Platform Adapter

The web platform adapter uses `ad4m-connect` for authentication:

```typescript
// src/platform/webAdapter.ts
import Ad4mConnect from '@coasys/ad4m-connect';

export const webAdapter: PlatformAdapter = {
  async buildAd4mClient() {
    const connect = Ad4mConnect({
      appName: 'WE',
      appDesc: 'Social media for the new internet',
      appDomain: 'ad4m.weco.io',
      appIconPath: 'https://avatars.githubusercontent.com/u/34165012',
      capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
    });

    return await connect.getAd4mClient();
  },

  isDesktop: false,
  platform: 'web',
};
```

## Embedding External Apps

The web launcher can embed external apps via iframe using the same postMessage protocol as the desktop apps. See [`embedding-external-apps.md`](../../docs/guides/embedding-external-apps.md) for the complete integration guide.

**Advantages in Web:**

- Native `getDisplayMedia()` for screen sharing (no polyfill needed)
- Standard browser security model
- Works with any web-based embedded app

**Note:** The embedded app will receive AD4M credentials the same way as in desktop launchers, but the credentials come from `ad4m-connect` rather than a bundled executor.

## Deployment

### Static Hosting

Build the app and deploy the `dist/` folder to any static host:

```bash
pnpm build
# Upload dist/ to Vercel, Netlify, GitHub Pages, etc.
```

### Environment Variables

No environment variables required - all configuration is in `src/platform/webAdapter.ts`.

### CORS Considerations

The app communicates with the AD4M executor via WebSocket. Ensure your AD4M executor allows connections from your web app's domain.

## Troubleshooting

### "ad4m-connect not found"

Make sure the user has the `ad4m-connect` desktop application installed and running. Download it from the AD4M releases page.

### Connection Failed

1. Check that `ad4m-connect` desktop app is running
2. Verify the AD4M executor is running (managed by ad4m-connect)
3. Check firewall settings allow localhost connections
4. Ensure ad4m-connect is configured correctly

### Build Fails

If the build fails:

- Clear node_modules and reinstall: `rm -rf node_modules && pnpm install`
- Clear Vite cache: `rm -rf node_modules/.vite`
- Check that all workspace dependencies are built: `pnpm build` from root

## Related Apps

- `@we/we-electron` - Electron desktop launcher
- `@we/we-tauri` - Tauri desktop launcher

Both use the same `@we/app-shell` but with different platform adapters.

## License

MIT
