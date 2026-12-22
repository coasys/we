# Platform

A target fills two contracts. The **platform adapter** (`PlatformAdapter`) says where WE runs and what the host can do there. The **backend connector** (`BackendConnector`) says how WE reaches its data. The platform adapter extends the [platform port](port.md), which the stores read. It has four optional parts: `accounts`, `executor`, `saveFile` and `screenSources`. The web and phone targets omit all four, and the code that uses each part detects whether it is there.

**Why:** `PlatformAdapter` names no data layer, so code that reads `isDesktop` does not import a backend. Electron and Tauri differ only in how a call crosses the process boundary and in their port map, so `createDesktopPlatform` holds the rest once.

**Parent:** [Hosts](../README.md)

## Parts

- [Platform port](port.md): storage, the address, the window and the document, as the stores reach them.
- [Backend connector](backend-connector.md): the one call that connects: Connect in the page (or a host's email sign-in) on web, a local executor on desktop, a device-key login on a phone, a guest link.
- [Accounts](accounts.md): local accounts as data directories, and switching between them.
- [Hosting](hosting.md): the node hosting other people — its administration, wallet and payout control.
- [Embedded apps](embedded-apps.md): seed apps in a `we-iframe`, and the app bridge that gives them the executor.

<details><summary>How it works</summary>

| `PlatformAdapter` member    | Web                                              | Electron, Tauri                                                                  |
| --------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------- |
| the `PlatformPort` members  | `createBrowserPlatform()`                        | `createBrowserPlatform()`, spread by `createDesktopPlatform`                     |
| `platform`, `isDesktop`     | `'web'`, `false`                                 | `'electron'` or `'tauri'`, `true`                                                |
| `resolveAppUrl(app, isDev)` | the dev server, else `webUrl` or `dist`          | the dev server, else `http://localhost:<portMap[app.id]>`                        |
| `accounts: AccountHost`     | absent                                           | list, create, select, remove, `applySelection`                                   |
| `executor: ExecutorHost`    | absent                                           | `restart`, `chooseFile`, `checkFiles`; `getSettings`/`setSettings` on Tauri only |
| `saveFile`                  | absent (the browser's save picker or a download) | the host's save dialog (Electron)                                                |
| `screenSources`             | absent (the browser's picker)                    | a source list where the OS draws no picker (Electron)                            |

`ExecutorHost` holds the arguments of a process that has not started yet, so a change ends with `restart()`. On Electron the settings live in the executor's own config file, and the settings page reaches them through `RuntimeAdminPort.executorConfig`.

`ExecutorHost.checkFiles` lets Settings → Hosting check the TLS certificate, key and SMTP password file before a save writes them and before Verify probes the public URL. A host without it (web) checks nothing. A host with it fails closed: a rejected call, a short answer, an `error`, or a missing `contentOk` for a certificate or key refuses the save or the Verify, with the reason under the field. The public URL is kept in memory while it is typed; only an address Verify's endpoint check accepted goes to storage (`we.hosting.publicUrl`), and a stored value that is not storable (credentials, query) is cleared on load.

The hosting surface itself — the node working for other people, its users, wallet and payout — is [Hosting](hosting.md).

</details>

<details><summary>Where in the code</summary>

- [shared/platform/types.ts](../../../packages/app-shell/src/shared/platform/types.ts): `PlatformAdapter`, `AppConfig`, `AccountHost`, `ExecutorHost`, `ExecutorSettings`, `ScreenSourceHost`.
- [shared/platform/port.ts](../../../packages/app-shell/src/shared/platform/port.ts): `PlatformPort`.
- [shared/platform/desktop.ts](../../../packages/app-shell/src/shared/platform/desktop.ts): `createDesktopPlatform`.
- [shared/backend/types.ts](../../../packages/app-shell/src/shared/backend/types.ts): `BackendConnector`, `BackendInitResult`.
- The adapters: [webPlatform.ts](../../../apps/we-web/src/platform/webPlatform.ts), [electronPlatform.ts](../../../apps/we-electron/src/platform/electronPlatform.ts), [tauriPlatform.ts](../../../apps/we-tauri/src/platform/tauriPlatform.ts), [previewPlatform.ts](../../../apps/we-preview/src/platform/previewPlatform.ts).

</details>
