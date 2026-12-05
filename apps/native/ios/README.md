# WeIdentity — iOS skeleton (unbuilt)

**Not built here** — no Xcode/Swift toolchain on this box. The sources are
a working sketch of the shape: `WeSession` drives the session, the flat
node list renders as native SwiftUI controls.

## What it needs

- An `WeFfi.xcframework` — `libwe_ffi` built per arch (`aarch64-apple-ios`,
  `aarch64-apple-ios-sim`, `x86_64-apple-ios`) and packed with
  `xcodebuild -create-xcframework`, plus the generated Swift
  (`crates/renderer/we-ffi/generated/swift/we_ffi.swift` + FFI header +
  modulemap — regenerate with `uniffi-bindgen`, see the crate README).
- The app bundle JSON as a resource (`bundles/coasys.bundle.json` — copy or
  fetch; `Package.swift` expects it under `Sources/WeIdentity/Resources/`).

## Shape

- `WeIdentityApp` — `@main`, builds the `SessionViewModel`.
- `SessionViewModel` — owns `WeSession`, keeps `nodesById` + the root ids,
  installs a `WakeListener` that hops to `MainActor` → `poll()` →
  `resolve()` when dirty. `dispatch` and `setSecret` wrap the FFI calls.
- `NodeView` — recursive renderer over the flat list.
- `Controls.swift` — the `ty` → SwiftUI mapping (see the we-ffi crate
  README's table). Secret nodes (`node.secret`, `CredentialField`) bind a
  `SecureField` to `set_secret` — the value never becomes a prop or an
  event. `$part` placeholders (`host.signIn.form`,
  `host.signIn.accounts`) are where the app's own native screens mount —
  for the skeleton they render as labelled stand-ins.

Everything else — real navigation, the host parts' own views, themes —
is intentionally absent; this is the render seam, not the app.
