# Before a session

The **app before a session** is what WE draws while no backend is connected. `BaseBoot` draws the deployment app's `base` template over one store, `baseStore`. It settles who the person is and where their data is, and then it mounts `App` in the same page with the connector for the place they chose.

**Why:** A session needs a connection, so nothing inside a session can ask which connection to use. A host states what the device can do with no session in one contract, `BaseHost`, so the store names no custody service, no executor and no connect screen. Words, passphrases and keys never cross that contract: a step that needs one opens the host's [identity window](../identity/identity-window.md), and only the outcome comes back.

**Parent:** [Boot](README.md)

<details><summary>How it works</summary>

1. A target renders `BaseBoot` with its `BaseHost`, its platform adapter and the seed. `deploymentBase(seed)` finds the `base` template in the bundle of the app that the seed names.
2. `createBaseStore` holds the stage. It reads `BaseHost.identity` (what this device keeps), `executor` (the backend that this device runs, with its state) and `connections()` (the places where a session can be had).
3. The first run offers three ways in: make an identity, link to another device, or restore with the recovery phrase. A host says for each way which step it opens, or why it has none.
4. A chosen connection goes to `BaseHost.connector(connection)`, and `BaseBoot` mounts `PlatformProvider` and `App` with the answer. The next boot resumes the remembered place.
5. `handBackOnFailure` takes the window back when the place cannot be reached or refuses the sign-in. The base app then shows the reason.
6. With no `base` template, the first connection is taken. WE's own fallback (`baseFallback`) is drawn only while the backend starts or when it fails.

| Host    | Identity           | Own executor                                  | Connections                                         |
| ------- | ------------------ | --------------------------------------------- | --------------------------------------------------- |
| desktop | custody service    | Electron reports one; Tauri's runs in-process | this computer, and the account's servers (Electron) |
| phone   | `DeviceKey` plugin | none                                          | the hosts that the person added                     |
| browser | none               | none                                          | ad4m-connect                                        |

A base template reaches the groups of `BASE_TIER` only ([Template tiers](../../interface/templates/tiers.md)).

</details>

<details><summary>Where in the code</summary>

- [base/BaseApp.tsx](../../../packages/app-shell/src/frameworks/solid/base/BaseApp.tsx): `BaseBoot`, `BaseApp`, `deploymentBase`, `handBackOnFailure`.
- [shared/stores/BaseStore.ts](../../../packages/app-shell/src/shared/stores/BaseStore.ts): `createBaseStore`.
- [shared/platform/baseHost.ts](../../../packages/app-shell/src/shared/platform/baseHost.ts): `BaseHost`, `BaseConnection`; [desktopBaseHost.ts](../../../packages/app-shell/src/shared/platform/desktopBaseHost.ts): the desktop host.
- [we-web/src/platform/](../../../apps/we-web/src/platform/): `chooseBaseHost.ts`, `webBaseHost.ts` and `phoneBaseHost.ts`.
- [docs/architecture/apps-as-data.md](../../../docs/architecture/apps-as-data.md): "Before a session".

</details>
