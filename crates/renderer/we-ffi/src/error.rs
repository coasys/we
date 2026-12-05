//! The one error type crossing the FFI boundary.
use thiserror::Error;

/// What a load or a call can fail with — carried to Swift/Kotlin as the
/// thrown error's message. Every variant is a string so the generated
/// exception types stay simple on both sides.
#[derive(Debug, Error, uniffi::Error)]
pub enum FfiError {
    /// The bundle (or the snapshot) JSON did not parse.
    #[error("{0}")]
    Parse(String),
    /// The bundle parsed but is not a format this build reads.
    #[error("unsupported bundle format {0}")]
    Unsupported(String),
    /// A piece the load mode needs is absent from the bundle.
    #[error("the bundle carries no {0}")]
    MissingPiece(String),
    /// `load_template` named a template or page the bundle lacks.
    #[error("no template or page named {0:?} in the bundle")]
    UnknownTemplate(String),
    /// `dispatch`'s event payload was not JSON.
    #[error("event is not JSON: {0}")]
    BadEvent(String),
    /// The thread owning the session is gone — a call after teardown.
    #[error("the session worker is gone")]
    WorkerGone,
    /// The session thread could not be spawned.
    #[error("the session worker could not start: {0}")]
    Spawn(String),
}
