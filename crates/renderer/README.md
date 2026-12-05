# `crates/renderer` — the Rust renderer

A second renderer for WE's template language, beside the Solid/TypeScript one.
It runs the same `we-bundle` files (`bundles/coasys.bundle.json`). The
interpreter crates are toolkit-free and build for `wasm32-unknown-unknown`;
renderers sit on top of them.

## Layout

Dependency direction, never the other way:

```
we-expr <- we-screen <- we-template <- we-legacy/we-contracts <- we-session <- we-data
we-expr <- we-style <- we-layout (taffy over we-template's ResolvedNode)
we-layout <- we-egui <- we-app (the only crates that use egui)
we-metrics is a leaf below we-template, we-style and we-layout.
```

| crate          | what it is                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| `we-expr`      | `Value`, `Namespace`, `Env`, `parse`/`eval`: the expression language. No I/O.                         |
| `we-screen`    | `ScreenState`, `Navigator`, the back stack.                                                           |
| `we-metrics`   | Font and root pixel metrics, the one place they are defined.                                          |
| `we-template`  | Bundle and `SchemaNode` types, the resolver (`SchemaNode` → `ResolvedNode`), handlers, queries.       |
| `we-legacy`    | The store members old bundles read, generated from the TS template surface.                           |
| `we-contracts` | The UI host contracts (`docs/spec/host-contracts`) and their vector runner.                           |
| `we-session`   | A session: bundle + bindings + screen, the unit a renderer drives.                                    |
| `we-data`      | The data boundary: store map, offline snapshots, query IR, natives, write planning.                   |
| `we-catalog`   | The widget catalog and the fallback for unknown widgets.                                              |
| `we-cli`       | Prints a bundle's resolved tree as an outline (no renderer needed).                                   |
| `we-style`     | `Style`: design-system props resolved under a theme (the theme CSS from `packages/design-system`).    |
| `we-layout`    | Layout of a `ResolvedNode` tree with taffy, plus the style defaults and prop readers renderers share. |
| `we-tui`       | Terminal renderer (ratatui): paints `ResolvedNode` + `Style` in cells. `cargo run -p we-tui`.         |
| `we-egui`      | egui renderer: widgets, paint and input over `ResolvedNode` + `Style` + `we-layout`'s `Layout`.       |
| `we-app`       | The eframe binary (offline): `cargo run -p we-app -- --coasys index --theme glow`.                    |
| `we-fixtures`  | Test-only: the recorded fixtures, fetched and sha256-checked.                                         |

## Fixtures

Recorded fixtures (the Coasys snapshot and the bundle it was recorded against)
are not in the tree. `scripts/fetch-fixtures.sh` writes them from the tag
`renderer-fixtures-v1`; tests fetch on first use through `we-fixtures`. See
`fixtures/coasys/README.md`.

## Checking

```bash
cargo fmt --all -- --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
cargo check --locked --target wasm32-unknown-unknown
scripts/check-egui-free.sh
```

Tests marked `#[ignore = "pre-existing failure, tracked in coasys/we#682"]`
already failed before the re-slice; #682 lists them.
