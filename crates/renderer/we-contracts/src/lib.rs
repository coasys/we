//! `we-contracts` — WE's host contracts in the Rust renderer.
//!
//! - [`spec`]: `contracts.json` and `functions.json` as typed Rust.
//! - [`homes`]: where WE keeps each member (`CONTRACT_HOMES`), so a contract
//!   name reaches the store the renderer's data still arrives in.
//! - [`host`]: [`UiHost`], the UI-side contracts (navigation, view-state,
//!   layout, presence, identity, space-settings, appearance) over plain
//!   state — what the conformance vectors run against.
//! - [`bindings`]: the contract namespaces bound into the template runtime.
//!
//! Data-layer contracts ([`spec::DATA_CONTRACTS`]) are not provided yet.
#![forbid(unsafe_code)]

pub mod bindings;
pub mod homes;
pub mod host;
pub mod spec;
pub mod time;

pub use host::{Invoked, UiHost};
