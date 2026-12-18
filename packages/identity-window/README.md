# @we/identity-window

The window that asks a person about their identity: making one, showing and entering the 12 words, linking
a device, revoking one. It is a page of its own, apart from the app, so no template, module or store can
read what is typed there. The Electron and Tauri apps open it as a window, and the phone app as a page.

The window draws screens and sends back what the person typed. The host's custody service decides every
step, holds every secret and does the signing.

## Using it from a host

A host supplies two things.

**A transport**, at run time. `IdentityTransport` is how the page reaches the custody service: `start`,
`step`, `cancel` and `finish`, plus an optional `scan` for a camera and `deviceNoun` for what to call the
device.

```ts
import { runIdentityWindow } from '@we/identity-window';

runIdentityWindow(transport);
```

**A build**, through `identityWindowConfig` from `@we/identity-window/vite`:

```ts
import { identityWindowConfig } from '@we/identity-window/vite';

export default identityWindowConfig({ root: 'identity', outDir: 'dist/identity', theme, brand });
```

It builds the page in `root` by itself, turns the app's theme into plain CSS, adds the app's name and
mark, and writes the security policy into the page. Without a `theme` the window wears WE's light and dark.
`apps/we-electron/vite.identity.config.ts` is the shortest complete example.

## The rules

- **No app code.** Import nothing from the shell, a module or a template.
- **No `innerHTML`.** Text goes in through `textContent`. The policy in `csp.txt` refuses string-built HTML
  and any script but the window's own.
- **`csp.txt` is the security boundary.** A change that needs it loosened needs a very good reason.
- **The window cannot choose a step.** It runs the one it was opened for.
- **Do not keep secrets.** Fields are cleared when their call returns. The 12 words stay only while the
  person is correcting them.
- **A dev server leaves the policy out**, because Vite needs inline styles. Check a change in a built
  window.

`src/screens.ts` holds the screen types and the logic with no page in it; `src/window.ts` draws them.

## Testing

```bash
pnpm --filter @we/identity-window test
```

All three hosts use these screens, so a changed `Screen` or `IdentityTransport` needs each of them checked:
[Electron](../../apps/we-electron/README.md), [Tauri](../../apps/we-tauri/README.md) and
[phone](../../apps/we-mobile/README.md).
