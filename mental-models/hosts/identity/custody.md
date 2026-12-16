# Custody

The **custody service** (`ad4m-custody`) keeps the person's master key on a desktop computer and runs the changes to the identity. For example, it makes an identity, links or revokes a device, and restores or rotates the master key. It is a crate of the AD4M repository. The Tauri app links it into its main process (`ad4m_custody::spawn`), and the Electron app runs it as a sidecar process beside the executor.

**Why:** The service holds every secret of a step, and the main window gets only how the step ended and the public state. Both desktop apps use the same crate, so the vault and the flows exist once. The service reaches the executor over the executor's custody channel with a credential of its own, not with the admin credential.

**Parent:** [Identity](README.md)

<details><summary>How it works</summary>

1. The custody service runs an identity step as a series of screens, and the [identity window](identity-window.md) draws them. Each screen comes with an outcome: `done`, `failed`, or none yet.
2. The public state is the only state that goes to the main window. `readCustody` turns it into an `IdentityCustodyView`: `did`, `holdsMaster`, `unlock`, `blocked`, `devices`, `endedHolders` and `requests`.
3. The sidecar is `ad4m-custody --executor-port <port>`. The app writes the custody credential as the first line on its stdin. After that, the two exchange JSON lines on stdin and stdout.
4. Electron: `startCustody` spawns the sidecar after the executor is ready, and `superviseCustody` restarts it, at most 3 times in 60 s. Electron starts no custody service on Windows.
5. `build-custody.mjs` installs the binary from the AD4M commit that WE pins, or takes one from `AD4M_CUSTODY` or `AD4M_CHECKOUT`.
6. Tauri: `start` calls `ad4m_custody::spawn` with a vault and the executor's address.

On a phone, the `DeviceKey` plugin does this work ([Phone](../targets/phone.md)).

</details>

<details><summary>Where in the code</summary>

- [custodySidecar.js](../../../apps/we-electron/electron/custodySidecar.js): `custodySpawn`, `custodyClient`, `startCustody`, `superviseCustody`; [build-custody.mjs](../../../apps/we-electron/scripts/build-custody.mjs): where the binary comes from.
- [lib.rs](../../../apps/we-tauri/src-tauri/src/lib.rs): `ad4m_custody::spawn`; [commands/identity.rs](../../../apps/we-tauri/src-tauri/src/commands/identity.rs).
- [identityPort.ts](../../../packages/backend-system/ad4m/src/identityPort.ts): `readCustody`, `Ad4mCustodyHost`.
- The vault and the flows: the AD4M repository's `ad4m-custody` crate.

</details>
