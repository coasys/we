use std::path::PathBuf;

pub struct AppState {
    /// The executor's port: its WebSocket RPC (`/api/v1/ws`) and `GET /health`.
    pub executor_port: u16,
    pub req_credential: String,
    /// The seed's data path, which the registry seeds itself with on first run.
    pub default_data_path: PathBuf,
}
