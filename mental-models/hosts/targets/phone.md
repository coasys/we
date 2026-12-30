# Phone

The phone target (`@we/app-mobile`) is a Capacitor shell around WE's web build for the Coasys seed. The build runs in the platform WebView and connects to an executor on a host that the person added. The phone keeps its own device key, and can keep the identity's master key, behind a native plugin (`DeviceKey`).

**Why:** The shell copies `apps/we-web/dist` unchanged, so one web build serves the browser and the phone. The web entry looks for the `DeviceKey` plugin and picks the phone's host when it finds one (`chooseHost`). The key stays in native code: the page asks for a signature, and the person confirms it.

**Parent:** [Targets](README.md)

<details><summary>How it works</summary>

1. The app's id and name come from the seed (`mobile.appId`, `mobile.productName`). `capacitor.config.ts` reads them. WE's phone app installs as `org.we.app` (`.staging` and `.dev` in those universes), and the iOS project sets the same bundle id. The Android code package (`namespace`) stays `org.coasys.app`: `build.gradle` takes the install id from the Capacitor config, not from the namespace.
2. The web entry finds the plugin, and `phoneBaseHost.ts` gives [`BaseBoot`](../boot/before-session.md) the phone's identity and its list of hosts. A host address is `https://` only. ad4m-connect is not used on a phone.
3. `createDeviceKeyConnector` logs in with the device key ([Backend connector](../platform/backend-connector.md)). It stores no session token, so every boot logs in again.
4. A change to the identity opens the phone's identity page, which runs the [identity window](../identity/identity-window.md) over the plugin and then goes back to WE. The page is built apart from WE's own code.
5. The plugin's custody code is AD4M's Rust crate for phones, built through `apps/we-mobile/rust/`.
6. The app shows a page of its own when the WebView is older than the supported version (`webViewFloor.ts`) or the page does not load.

The Android app is built in CI. The iOS project is in the tree and is not built there.

</details>

<details><summary>Where in the code</summary>

- [apps/we-mobile/capacitor.config.ts](../../../apps/we-mobile/capacitor.config.ts): the id, the name and the shell's settings.
- [src/identity/](../../../apps/we-mobile/src/identity/): the identity page and `phoneTransport`; [src/error/](../../../apps/we-mobile/src/error/): the app's own error page.
- [android/](../../../apps/we-mobile/android/), [ios/](../../../apps/we-mobile/ios/), [rust/](../../../apps/we-mobile/rust/): the native projects and the custody library.
- [we-web/src/platform/](../../../apps/we-web/src/platform/): `chooseBaseHost.ts`, `phoneBaseHost.ts`, `deviceKeyConnector.ts`.
- Depth: [README.md](../../../apps/we-mobile/README.md).

</details>
