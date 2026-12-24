# Identity

On the WE side, identity is three things: the **custody service** that keeps the person's master key on a desktop computer, the **identity window** that is the only page that runs a change to it, and the stores that show the identity, its key log and its devices in the app. The identity itself, its key log and the identity store belong to AD4M, and so does the custody service's code.

**Why:** The custody service holds every secret of a change, and the identity window holds only what a screen shows. The main window only opens a change and learns how it ended. So the `IdentityStore` never sees the words, the passphrases or the keys.

**Parent:** [Hosts](../README.md)

## Parts

- [Custody](custody.md): `ad4m-custody`, how each desktop app runs it and what it gives back.
- [Identity window](identity-window.md): `@coasys/identity-portal`, the screens of a change and their transport.
- [Devices](devices.md): `IdentityStore`, `DeviceStore` and the rows that Settings draws.
- [Relationships](relationships.md): `PeopleStore`, `GuardianStore`, the vouches gate and the guardian and recovery screens.

<details><summary>How it works</summary>

```
main window ─ IdentityStore.open(change) ─► IdentityPort.change (backend-ad4m)
   └─ Ad4mCustodyHost.open(change)  (platform: Electron IPC or Tauri invoke)
        └─► host opens the identity window ─ IdentityTransport ─► custody service
                                              custody service ─ executor RPC (custody credential)
   ◄─ outcome only (done, failed or cancelled) ─ IdentityStore reads the identity again
```

The browser passes no custody host, and the port then offers reads only (`createAd4mIdentityPort`). On a phone, the `DeviceKey` plugin is the custody, and a page of the app takes the place of the window ([Phone](../targets/phone.md)).

</details>

<details><summary>Where in the code</summary>

- [packages/identity-portal/](../../../packages/identity-portal/).
- [IdentityStore.ts](../../../packages/app-shell/src/shared/stores/IdentityStore.ts), [DeviceStore.ts](../../../packages/app-shell/src/shared/stores/DeviceStore.ts).
- [identityPort.ts](../../../packages/backend-system/ad4m/src/identityPort.ts): `Ad4mCustodyHost`, `Ad4mCustodyState`; the `IdentityPort` contract: [Backend contract](../../data/backend/README.md).

</details>
