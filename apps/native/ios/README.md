# WeIdentity — iOS skeleton

Builds and runs in the iOS Simulator (arm64). `WeSession` drives the
session, and the flat node list renders as native SwiftUI controls. On
launch it shows the boot screen, whose two host parts are labelled
stand-ins.

## Build

`scripts/build-ios.sh` builds the XCFramework and the Swift bindings, copies
the bundle, runs `xcodegen generate` (`project.yml`) and builds for the
Simulator. Needs Xcode, `xcodegen` and the `aarch64-apple-ios` /
`aarch64-apple-ios-sim` rustup targets. There is no signing identity yet,
so device builds are not set up. `Package.swift` is not used for the app
build.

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
