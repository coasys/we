# Identity window

The **identity window** (`@coasys/identity-portal`) is the only page that runs a change to the identity: a separate window on a desktop, and a page of its own on a phone. It draws the custody service's screens and sends back what the person types. Each host gives it an `IdentityTransport` and nothing more. The Tauri app, the Electron app and the phone app use the same package.

**Why:** The window uses plain DOM with `textContent` only, with no template engine and no `innerHTML`. So its Content-Security-Policy can forbid every script except its own, and every string sink (`window.ts`, `csp.txt`). The main window opens the window for one step, and the window cannot choose a different step (`IdentityTransport`).

**Parent:** [Identity](README.md)

<details><summary>How it works</summary>

1. The main window calls `custody.open(change)` (Electron IPC `identity-open`, Tauri `identity_open`). The host opens the window for that step.
2. `runIdentityWindow(transport)` calls `transport.start()` and draws the first `Screen`. Each answer goes back with `transport.step(input)`. The window clears its fields when the call returns.
3. `screens.ts` holds the words that each screen says (`heading`), the time left on a device offer (`remaining`), the word numbers (`wordNumber`) and the last screen of a step (`isLast`). Tests check them without a window.
4. `transport.finish()` closes the window after the last screen. `transport.cancel()` ends the step and closes it. When the window closes before the step ends, the host cancels the step.
5. The main window hears only how the step ended (`done`, `cancelled` or `failed`), then reads the identity again.

The window also draws the guardian, approval and recovery screens (`guardians-choose` to `recover-cancelled` in `screens.ts`). Where the host's custody service runs those steps (the Electron app), it sends its own screens (`choose-guardians`, `guardians-queued` with a handover for each guardian, `approve-recovery`, `recovery-approved`, `recovery-asks`, `recovery-waiting`, `guardian-recovered`), and `withGuardianScreens` (`guardianCustody.ts`) draws them as the window's own and maps the window's inputs back (`guardians` to the people and the number, `approve` to `confirm`, `check-recovery` to `check`). The words, the asks and the approvals are typed and shown in this window and go no further than the custody service. Handover codes are shown as one QR code and a Copy code button for each guardian; the text shows only when the copy fails. The Electron window also has a step of its own, `accept-share`: it takes a code a guardian was handed and gives it to the custody service itself, so the code never reaches the main window. Where there is no custody for them (the Tauri app, the phone, the web), `guardianTransport.notConnected.ts` answers the screens with fixed test data, and `preview/` builds a page that opens the window on one of them. See [Relationships](relationships.md).

The Electron main process allows these step kinds: `choose-guardians`, `approve-recovery`, `recover-with-guardians`, `accept-share` and `cancel-pending` (which needs a string `id`), besides the plain steps before them.

Electron loads the window from the `we-identity://` scheme in its own session partition. Tauri gives the window its own capability file, so the window may call only the `identity_flow_*` commands.

</details>

<details><summary>Where in the code</summary>

- [src/guardianCustody.ts](../../../packages/identity-portal/src/guardianCustody.ts): `withGuardianScreens`; [src/qr.ts](../../../packages/identity-portal/src/qr.ts): the QR code of a handover.
- [src/window.ts](../../../packages/identity-portal/src/window.ts): `runIdentityWindow`, `IdentityTransport`; [src/screens.ts](../../../packages/identity-portal/src/screens.ts): `Screen`, `StepInput`, `heading`; [csp.txt](../../../packages/identity-portal/csp.txt); [vite.js](../../../packages/identity-portal/vite.js): `IDENTITY_CSP` and the theme module.
- Phone: [identity/main.ts](../../../apps/we-mobile/src/identity/main.ts), [identity/transport.ts](../../../apps/we-mobile/src/identity/transport.ts).
- Electron: [identityWindow.js](../../../apps/we-electron/electron/identityWindow.js), [identityPreload.js](../../../apps/we-electron/electron/identityPreload.js), [identity/main.ts](../../../apps/we-electron/identity/main.ts).
- Tauri: [commands/identity.rs](../../../apps/we-tauri/src-tauri/src/commands/identity.rs), [capabilities/identity.json](../../../apps/we-tauri/src-tauri/capabilities/identity.json), [identity/main.ts](../../../apps/we-tauri/identity/main.ts), [src/platform/identityHost.ts](../../../apps/we-tauri/src/platform/identityHost.ts).

</details>
