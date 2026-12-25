# @coasys/identity-portal

The screens that ask a person about their identity: making one, showing and entering the recovery phrase,
linking a device, locking one out, the list of their devices, and "Link this browser". It is a page of its
own, apart from the app, so no template, module or store can read what is typed there. The Electron and
Tauri apps open it as a window, and the phone app as a page. Coasys ID on coasys.id
(`apps/identity-site` in coasys/identity-services) has screens of its own and does not use this package.

The package draws screens and sends back what the person typed. The host's custody service decides every
step, holds every secret and does the signing.

## Using it from a host

A host supplies two things.

**A transport**, at run time. `IdentityTransport` is how the page reaches the custody service: `start`,
`step`, `cancel` and `finish`, plus an optional `scan` for a camera and `deviceNoun` for what to call the
device.

```ts
import { runIdentityWindow } from '@coasys/identity-portal';

runIdentityWindow(transport);
```

**A build**, through `identityWindowConfig` from `@coasys/identity-portal/vite`:

```ts
import { identityWindowConfig } from '@coasys/identity-portal/vite';

export default identityWindowConfig({ root: 'identity', outDir: 'dist/identity', theme, brand });
```

It builds the page in `root` by itself, turns the app's theme into plain CSS, adds the app's name and
mark, and writes the security policy into the page. Without a `theme` the window wears WE's light and dark.
`apps/we-electron/vite.identity.config.ts` is the shortest complete example.

## Devices and Link this browser

`src/devices.ts` is the device list (each device with its kind and last use) and the "Link this browser"
screen, as a pure model (the wording, tested without a page) and a small drawer into a node the caller
owns. A browser is the only kind locked out from the list ("Lock out device"); the other kinds have their
own flows. On the match screen, a link that came from a browser (`Screen.match.browser`) reads "Link this
browser?" and says that the browser never holds the master key.

## The rules

- **No app code.** Import nothing from the shell, a module or a template.
- **No `innerHTML`.** Text goes in through `textContent`. The policy in `csp.txt` refuses string-built HTML
  and any script but the window's own.
- **`csp.txt` is the security boundary.** A change that needs it loosened needs a very good reason.
- **The window cannot choose a step.** It runs the one it was opened for.
- **Do not keep secrets.** Fields are cleared when their call returns. The recovery phrase stays only while the
  person is correcting them.
- **A dev server leaves the policy out**, because Vite needs inline styles. Check a change in a built
  window.

`src/screens.ts` holds the screen types and the logic with no page in it; `src/window.ts` draws them.

## Guardian and recovery screens

The window also draws the screens to choose guardians, approve a recovery and recover an identity
(`guardians-choose` to `recover-cancelled` in `src/screens.ts`). Where the host's custody service runs those
steps (the Electron app), it sends its own screens and `withGuardianScreens` (`src/guardianCustody.ts`) draws them
as these, with one QR code and a Copy code button for each guardian's handover. The phone and the web do not run
them yet, and the preview has no custody: `src/guardianTransport.notConnected.ts` answers them with fixed test data.
The 12 words on its recovery screen are a plain test list.

To see a screen, build the preview and open it with `?screen=<name>`:

```bash
cd packages/identity-portal
WE_SEED=seeds/coasys.seed.json npx vite build -c preview/vite.config.ts
```

The output goes to `.screenshots/identity-preview` (not tracked). `packages/app-shell/tests/browser/identityPreviewShots.mjs`
photographs every screen of it.

## Testing

```bash
pnpm --filter @coasys/identity-portal test
```

All the hosts use these screens, so a changed `Screen` or `IdentityTransport` needs each of them checked:
[Electron](../../apps/we-electron/README.md), [Tauri](../../apps/we-tauri/README.md) and
[phone](../../apps/we-mobile/README.md).
