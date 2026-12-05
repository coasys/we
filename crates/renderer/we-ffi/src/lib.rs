//! `we-ffi`: a WE template session over UniFFI.
//!
//! One [`WeSession`] wraps a [`we_session::Session`] on a dedicated thread —
//! the session is not `Send` (its host and screen backends are boxed
//! traits), so every FFI call is a message to the thread that owns it. A
//! SwiftUI or Compose front end drives the same loop the egui frame does:
//! [`WeSession::resolve`] for the flat node list, [`WeSession::dispatch`]
//! for widget events, [`WeSession::poll`] after a [`WakeListener`] wake.
//!
//! Secret inputs never enter the node list: a node marked `secret` tells
//! the native side to draw its secure control and report the value through
//! [`WeSession::set_secret`] — straight to Rust, held [`Zeroizing`] and
//! wiped on clear, on unmount, and on drop (`secret.rs`).
//!
//! Native-only: the workspace checks every member for `wasm32`, and this
//! crate compiles empty there — no bindings exist on a target with no FFI.
#![forbid(unsafe_code)]
#![cfg(not(target_arch = "wasm32"))]

mod error;
mod node;
mod secret;
mod session;

pub use error::FfiError;
pub use node::FlatNode;
pub use secret::SecretFlags;
pub use session::{FfiTick, WakeListener, WeSession};

uniffi::setup_scaffolding!();
