# Devices

Two app-shell stores show the identity in the app. `IdentityStore` reads the identity that this computer's device key speaks for, the person's key log and whether this computer can sign a change. `DeviceStore` reads the device keys that speak for the person, and adds, renames, unlinks or revokes one. `identityRows.ts` turns the key log and the device list into the rows that Settings draws.

**Why:** Both stores are in the chrome tier only (`keys` and `devices` in `templateSurface.ts`), so a space template never sees who the person is beyond their profile, or the person's devices. A schema cannot format text, so the default words of each row are made once in `identityRows.ts`. Each row also keeps the data that its words come from (`op`, `keys`, the sequence numbers), so a template can say it in different words without parsing a sentence.

**Parent:** [Identity](README.md)

<details><summary>How it works</summary>

1. `IdentityStore` reads `IdentityPort`: `status`, `did`, `keyId`, `keyLog` (as `KeyLogRow`s), `fork`, and `custody` (whether this computer can sign a change).
2. A change goes through `open(change)`, `makeIdentity()`, `linkToDevice()` or `restoreIdentity()`. The store gets back only the outcome (`done`, `cancelled` or `failed`) in `lastOutcome`, then reads everything again. Words, passphrases and keys never reach it.
3. First run: on a computer that can sign changes, when the device key speaks for nobody, `needsFirstRun` asks the person to make, link or restore an identity. `startWithoutIdentity()` remembers the other choice for that account on this computer.
4. `DeviceStore` reads `IdentityPort.devices`. `devices` lists valid keys first and this device at the top. `addDevice()`, `rename(keyId)`, `revoke(keyId)` and `rotateMaster()` are changes like any other, and the list is read again when one ends. `servers` lists the hosts that can serve this account, and `serveFrom(id)` chooses one.
5. `keyLogRows(events, thisKeyId)` and `deviceRows(devices)` name this device's key `THIS_COMPUTER` ("This computer") or `THIS_PHONE` ("This phone"). Each other device has the name that the identity's private record gives it, else `UNNAMED_DEVICE`. A key log row's `op` is `incept`, `add`, `revoke` or `rotate`. `shortHash` and `shortDid` shorten what the rows show.

</details>

<details><summary>Where in the code</summary>

- [IdentityStore.ts](../../../packages/app-shell/src/shared/stores/IdentityStore.ts): `IdentityStore`, `startWithoutIdentity`, `needsFirstRun`.
- [DeviceStore.ts](../../../packages/app-shell/src/shared/stores/DeviceStore.ts): `DeviceStore`, `addDevice`, `revoke`.
- [identityRows.ts](../../../packages/app-shell/src/shared/identityRows.ts): `KeyLogRow`, `DeviceRow`, `keyLogRows`, `deviceRows`.
- [templateSurface.ts](../../../packages/app-shell/src/shared/registries/templateSurface.ts): the `keys` and `devices` groups.
- The `IdentityPort` contract: [Backend contract](../../data/backend/README.md).

</details>
