# we-ffi

UniFFI bindings over [`we-session`](../we-session/) — the seam a SwiftUI or
Jetpack Compose front end mounts on. The Rust template engine owns the
session (schema resolve, handlers, stores, screen state); the native side
draws a flat node list with its own controls and sends events back. This is
how WE's identity UI — master key, seed words, unlock, Connect — goes fully
native: seed words and passwords never pass through a WebView.

## The API

```rust
let session = WeSession::load_boot_screen(bundle_json, None)?;
let nodes: Vec<FlatNode> = session.resolve()?;          // the settled tree, flattened
session.dispatch(node.id, "onClick".into(), "{}".into())?;
session.set_waker(my_listener)?;                        // WakeListener::wake() → poll()
let tick = session.poll()?;                             // dirty → resolve() again
```

`WeSession` runs its `Session` on a dedicated thread (a `Session` is not
`Send` — the host and screen backends are boxed traits), so every call is a
message. `wake()` fires once per arrival batch on whatever thread produced
it — hop to the main actor before touching UI state.

Three load modes:

| Constructor | Mounts | Tier |
|---|---|---|
| `load_bundle(json, snapshot)` | The whole app: chrome + space template + pages; the boot screen while the session reports not-ready | bundle |
| `load_boot_screen(json, snapshot)` | The bundle's `bootScreen` alone — what a native identity app mounts | app |
| `load_template(json, id, snapshot)` | One template or page — the panel/test harness | space |

`snapshot` is an optional `StoreBag` snapshot — store contents and
`$invoke` answers, the same file `we-cli --snapshot` reads. The offline
host answers every `$invoke` from it; calls with no recorded answer park.

`dispatch(node_id, handler, event_json)` runs a handler prop on a node —
`event_json` is one JSON value, `{"detail": …}`-shaped as the schema's
`$event` reads expect. `navigate(href, replace)` is `routeStore.navigate`.
`report_viewport(width_px)` reports the content viewport the host surfaces
(E3c-13) measure against.

## Secret inputs

A node with `secret: true` tells the native side to draw its secure control
— SwiftUI `SecureField`, a Compose `OutlinedTextField` with
`PasswordVisualTransformation` — **no autofill, no keyboard learning**. The
flag is set for `CredentialField` (the authored type — see
`docs/architecture/protected-pieces.md`) and for anything the schema marks:
a truthy `secret` prop, `type: "password"`, or an `autocomplete` naming a
password.

The value never enters the node list, `dispatch`, or template state. It
goes straight to Rust through:

| Call | Effect |
|---|---|
| `set_secret(node, value)` | Hold the field's value (per keystroke is fine) |
| `set_secret_confirmation(node, value)` | The repeat half of a `purpose: "new"` field |
| `secret_flags(node)` → `SecretFlags` | `entered` / `confirmed` — what the template sees |
| `clear_secret(node)` | Forget it — the web's `credential.clear()` |
| `take_secret(node)` → `bool` | Consume-and-wipe; the value itself moves Rust-side only (`take_secret_value`) |

Each write publishes `sessionStore.credentialEntered` /
`credentialConfirmed` as host members — the template's `$`-reads of them
update on the next resolve, woken exactly like a store write. Held values
are `zeroize`d on `clear`, on `take`, when the field unmounts (a `secret`
node absent from a fresh `resolve` loses its entry), and on session drop.

## The node list

`resolve()` returns the settled tree flattened: elements in depth-first
order, each naming its children by id; text children as `ty: "text"` rows
keyed `{parent}/text:{n}`. `props` is one JSON object (we-expr's
`to_json` — `undefined` omitted, exotic values marked), `handlers` the
event names to `dispatch` back against.

A `$part` the host does not supply arrives as `ty: "$part"` with the part
id in `props.id` — the placeholder WE's `PartFrame` draws, and the seam a
native app fills with its own implementation. The boot screen's are
`host.signIn.form` and `host.signIn.accounts`; the app chrome's are
`host.sidebar` and `host.rail`; the space gate's are
`host.spaceGate.join` and `host.spaceGate.initialize`.

### Node types the identity/base templates use

From `bundles/coasys.bundle.json`'s `bootScreen` and the host parts it
mounts (`packages/templates/shell/src/BootScreen.schema.ts` —
`signInForm`, `signInAccounts` — plus the first-run AI-setup step in
`AiSettings.schema.ts`). Not the whole catalogue — the identity flow's
actual set.

| `ty` | What it is | SwiftUI | Compose |
|---|---|---|---|
| `Column` | Vertical layout (`ax`/`ay`/`gap`) | `VStack` | `Column` |
| `Row` | Horizontal layout | `HStack` | `Row` |
| `we-scroll-area` | Clipped scroller (the AI step) | `ScrollView` | `Column(verticalScroll)` |
| `we-text` | Body/heading text (`variant`, `color`, `truncate`) | `Text` | `Text` |
| `text` | A text run inside any element | `Text` | `Text` |
| `we-code` | Monospaced output (boot error detail) | `Text` monospaced | `Text` `FontFamily.Monospace` |
| `we-icon` | Phosphor icon (`name`, `size`, `color`) | `Image` (icon font/asset) | `Icon`/`Image` |
| `we-animated-icon` | Spinner (`name: "spinner"`) | `ProgressView` | `CircularProgressIndicator` |
| `we-avatar` | Account badge (picture or initials) | `Circle` + `Text`/`AsyncImage` | `Surface` circle + `Text` |
| `we-image` | Brand mark (`src` URL) | `AsyncImage` | `AsyncImage` (coil) |
| `we-button` | Doors, submit, tiles (`text`, `variant`, `disabled`, `loading`, `onClick`) | `Button` | `Button` |
| `we-link` | Inline link (`href`) | `Link`/styled `Button` | `ClickableText`/`TextButton` |
| `we-form-field` | Label + description + error wrapper | `VStack` with `Text` | `Column` with `Text` |
| `we-input` | Text input (`placeholder`, `value`, `onInput`, `disabled`) | `TextField` | `OutlinedTextField` |
| `we-select` | Choice from `options` (`onChange`) | `Picker` | `ExposedDropdownMenuBox` |
| `we-checkbox` | A boolean (`checked`, `onChange`) | `Toggle` | `Checkbox`/`Switch` |
| `Combobox` | Searchable choice (AI model field) | `Menu` + `TextField` | `ExposedDropdownMenuBox` |
| `CredentialField` | **Secret** — password/seed capture (`purpose: unlock/new/change`, `onSubmit`, `confirmation`) | `SecureField` (+ second `SecureField` for `new`) | `OutlinedTextField` + `PasswordVisualTransformation` |
| `EditableImage` | Avatar picker (create account) | `PhotosPicker` + preview | photo picker + preview |
| `we-alert` | Inline banner (`tone`, children) | `Label` + tinted background | `Surface` + `Row`/`Icon` |
| `we-badge` | Small count/status pill | `Text` in `Capsule` | `Badge` |
| `we-tooltip` | Hover/long-press hint | `.help`/overlay | `TooltipBox` |
| `we-modal` | A form in a dialog (AI endpoint/model forms) | `.sheet` | `AlertDialog`/`Dialog` |
| `we-progress-bar` | Install progress (`value`, `max`) | `ProgressView(value:)` | `LinearProgressIndicator` |
| `$part` | Host part placeholder — `props.id` names it | the app's own view | the app's own composable |

Resolved away before the flat list — never a `ty`: `$if`, `$each`,
`$localState`, transitions (`fade`, `slide`), `$routes`/`$views`/`$panels`
in the app chrome. `type: "string"/"password"/"boolean"` rows inside
`$localState` declarations likewise never render.

## Generating the bindings

`generated/` is gitignored — rebuild it on demand:

```sh
cd crates/renderer
cargo build -p we-ffi
cargo run -p we-ffi --features cli --bin uniffi-bindgen -- generate \
    target/debug/libwe_ffi.so --language swift  --out-dir we-ffi/generated/swift
cargo run -p we-ffi --features cli --bin uniffi-bindgen -- generate \
    target/debug/libwe_ffi.so --language kotlin --out-dir we-ffi/generated/kotlin
```

`--crate we-ffi` selects this crate when a library embeds more than one.
The `cli` feature keeps `clap` out of the library's own resolve.

For iOS the cdylib becomes an XCFramework (per-arch builds +
`xcodebuild -create-xcframework`); for Android a per-ABI `.so` under
`jniLibs/` with the generated `.kt` plus `net.java.dev.jna:jna` and the
uniffi Kotlin runtime. Both skeletons under `apps/native/` note where the
pieces land — neither builds here (no Xcode, no Android SDK).

## Scope notes

- `wake()` may fire on any thread — marshal to main before mutating UI.
- `resolve()` returns the whole tree every time; ids are stable, so diffing
  by id is the cheap path.
- `Poll` counts are diagnostics; `dirty` is the only bit a renderer needs.
- wasm32 is out of scope: the crate compiles empty there so the workspace's
  wasm check keeps passing.
