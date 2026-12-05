//! The bindgen entry point — `cargo run -p we-ffi --features cli --bin
//! uniffi-bindgen -- generate …` writes the Swift/Kotlin sources into
//! `generated/` (gitignored). The `cli` feature keeps `clap` out of the
//! library's own resolve.
#![cfg(not(target_arch = "wasm32"))]

fn main() {
    uniffi::uniffi_bindgen_main();
}
