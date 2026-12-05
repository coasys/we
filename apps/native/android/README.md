# WeIdentity — Android skeleton (unbuilt)

**Not built here** — no Android SDK on this box. The sources are a working
sketch of the shape: `WeSession` drives the session, the flat node list
renders as Jetpack Compose controls.

## What it needs

- The generated Kotlin bindings — `crates/renderer/we-ffi/generated/
  kotlin/uniffi/we_ffi/we_ffi.kt` (regenerate with `uniffi-bindgen`, see
  the crate README), added to the app sources, plus
  `net.java.dev.jna:jna` and the uniffi Kotlin runtime as dependencies.
- `libwe_ffi.so` per ABI under `app/src/main/jniLibs/{arm64-v8a,x86_64,…}/`
  — cargo-ndk or a `cargo build --target aarch64-linux-android` per ABI.
- The app bundle JSON in `app/src/main/assets/` (`bundles/coasys.bundle.json`).
- Real Gradle/AGP/Kotlin versions — the two `build.gradle.kts` files carry
  plausible pins, unverified against any SDK.

## Shape

- `MainActivity` — `setContent { IdentityRoot() }`.
- `SessionHolder` — owns `WeSession`, keeps the flat list as Compose
  `State`, installs a `WakeListener` that hops to the main dispatcher →
  `poll()` → `resolve()` when dirty.
- `NodeRenderer.kt` — `FlatNode` → tree + the `ty` → composable mapping
  (see the we-ffi crate README's table). Secret nodes bind an
  `OutlinedTextField` + `PasswordVisualTransformation` to `setSecret` —
  the value never becomes a prop or an event. `$part` placeholders render
  as labelled stand-ins where the app's own screens will mount.
