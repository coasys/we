//! Account commands.
//!
//! Every mutation is registry-only; nothing takes effect until `restart_app` relaunches, because
//! the executor is configured with one data path at startup and holds it for its lifetime.

use crate::accounts::{Account, AccountRegistry, ExecutorSettings, ExecutorSettingsUpdate};
use crate::app_state::AppState;
use tauri::State;

#[tauri::command]
pub fn list_accounts(state: State<'_, AppState>) -> Vec<Account> {
    registry(&state).list()
}

#[tauri::command]
pub fn create_account(state: State<'_, AppState>) -> Result<Account, String> {
    registry(&state).create()
}

/// What an account is shown as. Both fields optional — an edit to one must not clear the other.
#[derive(serde::Deserialize)]
pub struct AccountDisplay {
    pub name: Option<String>,
    pub avatar: Option<String>,
}

#[tauri::command]
pub fn set_account_display(
    id: String,
    display: AccountDisplay,
    state: State<'_, AppState>,
) -> Result<(), String> {
    registry(&state).set_display(&id, display.name.as_deref(), display.avatar.as_deref())
}

#[tauri::command]
pub fn select_account(id: String, state: State<'_, AppState>) -> Result<(), String> {
    registry(&state).select(&id)
}

#[tauri::command]
pub fn remove_account(id: String, state: State<'_, AppState>) -> Result<(), String> {
    registry(&state).remove(&id)
}

/// Make the selected account take effect.
///
/// A full relaunch, unlike Electron — which respawns just the executor and reloads its window.
/// The executor runs in-process here, and its own graceful shutdown ends in `std::process::exit`,
/// so there is no way to stop it that does not take this app with it. Narrowing this to a reload
/// needs an upstream change: a shutdown that returns instead of exiting, and a `run()` that can be
/// called a second time against fresh global state.
#[tauri::command]
pub fn apply_account_selection(app_handle: tauri::AppHandle) {
    // The executor is configured with one data path at startup and holds it for its lifetime, and
    // here it runs *in* this process — so switching accounts means replacing the process. Electron
    // can respawn a child executor and merely reload its window; this host cannot.
    //
    // A note for anyone debugging this in `pnpm tauri:dev`: restarting exits the binary, and if the
    // vite server is owned by `tauri dev` as a `beforeDevCommand`, the CLI treats that exit as the
    // app closing and shuts the server down with it. The relaunched binary then loads a devUrl that
    // no longer exists and shows "Connection refused" on a white screen. The dev script therefore
    // runs vite alongside rather than under the CLI. Packaged builds serve the bundled frontend and
    // were never affected.
    app_handle.restart();
}

/// Settings the executor reads at startup — see `ExecutorSettings`.
#[tauri::command]
pub fn get_executor_settings(state: State<'_, AppState>) -> ExecutorSettings {
    registry(&state).executor_settings()
}

#[tauri::command]
pub fn set_executor_settings(
    settings: ExecutorSettingsUpdate,
    state: State<'_, AppState>,
) -> Result<ExecutorSettings, String> {
    registry(&state).set_executor_settings(settings)
}

/// A path on this machine, for the backend to write to or read from.
///
/// The executor's export and import take a path on its own filesystem, and it runs in this process
/// — so this is the one place that can turn "somewhere to put it" into something it can use. Kept
/// on the Rust side rather than exposed through the dialog plugin's JS bridge, which would mean
/// granting the renderer a capability it has no other use for.
#[tauri::command]
pub async fn choose_file(
    save: bool,
    default_name: Option<String>,
    kind: Option<String>,
    app_handle: tauri::AppHandle,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    // Account JSON by default; certificates/keys for TLS; any file (e.g. a password file).
    let dialog = app_handle.dialog().file();
    let mut builder = match kind.as_deref() {
        Some("tls") => dialog
            .add_filter("Certificates and keys", &["pem", "crt", "cer", "key"])
            .add_filter("All files", &["*"]),
        Some("any") => dialog,
        _ => dialog.add_filter("JSON", &["json"]),
    };
    if let Some(name) = default_name {
        builder = builder.set_file_name(name);
    }

    // The blocking variants must not run on the main thread; a command already runs off it, but
    // saying so here keeps that true if this ever moves.
    let picked = tauri::async_runtime::spawn_blocking(move || {
        if save {
            builder.blocking_save_file()
        } else {
            builder.blocking_pick_file()
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    // A path outside the local filesystem cannot be handed to the executor, and on desktop there is
    // no such thing — `into_path` fails only for the mobile content-URI case.
    Ok(picked
        .and_then(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().to_string()))
}

/// Start the executor over so written settings take effect.
///
/// A full relaunch, for the same reason `apply_account_selection` is one: the executor runs in this
/// process and its shutdown ends in `std::process::exit`.
#[tauri::command]
pub fn restart_executor(app_handle: tauri::AppHandle) {
    app_handle.restart();
}

/// One path a settings form names, for `check_files`.
#[derive(serde::Deserialize)]
pub struct FileCheckRequest {
    path: String,
    /// A PEM marker the file must hold for its role: `certificate` or `private-key`.
    expect: Option<String>,
}

/// What a check of one path on this machine answers.
///
/// Metadata only, plus `content_ok` as a boolean where a marker was asked for: the file's bytes
/// never cross the bridge — a private key stays private even to the window that asked.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCheck {
    path: String,
    exists: bool,
    is_file: bool,
    readable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    content_ok: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

/// The PEM marker is read out of at most this much of the file; a certificate or key file is
/// kilobytes, and a bigger one is not one.
const FILE_CHECK_SCAN_BYTES: u64 = 1024 * 1024;
/// One call checks at most this many paths — the form names three.
const FILE_CHECK_MAX: usize = 16;

/// The PEM marker each `expect` kind looks for.
fn pem_marker(expect: Option<&str>) -> Option<&'static str> {
    match expect {
        Some("certificate") => Some("-----BEGIN CERTIFICATE-----"),
        Some("private-key") => Some("PRIVATE KEY-----"),
        _ => None,
    }
}

/// One path's answers. A missing file is an answer, not an error; `error` is for when looking
/// failed — a permission problem is also the executor's answer, since it runs as this user.
fn check_one(request: &FileCheckRequest) -> FileCheck {
    use std::io::Read;

    let mut check = FileCheck {
        path: request.path.clone(),
        exists: false,
        is_file: false,
        readable: false,
        content_ok: None,
        error: None,
    };
    let metadata = match std::fs::metadata(&request.path) {
        Ok(metadata) => metadata,
        Err(error) => {
            if error.kind() != std::io::ErrorKind::NotFound {
                check.error = Some(error.to_string());
            }
            return check;
        }
    };
    check.exists = true;
    check.is_file = metadata.is_file();
    if !check.is_file {
        return check;
    }
    // Readable is answered by opening it, not by metadata: what the check is for is whether the
    // executor's read will succeed, and the open is the read.
    let file = match std::fs::File::open(&request.path) {
        Ok(file) => file,
        Err(error) => {
            check.error = Some(error.to_string());
            return check;
        }
    };
    check.readable = true;
    if let Some(marker) = pem_marker(request.expect.as_deref()) {
        let mut bytes = Vec::new();
        match file.take(FILE_CHECK_SCAN_BYTES).read_to_end(&mut bytes) {
            Ok(_) => {
                check.content_ok = Some(String::from_utf8_lossy(&bytes).contains(marker));
            }
            // Opened but the read failed: the executor's read would fail too. Say so in both
            // fields, so a caller that only looks at `content_ok` still sees a failure.
            Err(error) => {
                check.content_ok = Some(false);
                check.error = Some(error.to_string());
            }
        }
    }
    check
}

/// Check each path in `files`, one answer per request, in the same order.
///
/// The hosting settings name their TLS and SMTP files here so an unusable one is named beside
/// its field before a save writes it — where the executor would only report it by silently
/// starting without the listener. Kept on the Rust side for the same reason `choose_file` is:
/// a filesystem answer for a filesystem path.
///
/// Async, with the checks on the blocking pool: a sync command runs on the main thread, and a
/// path on a stalled network mount would freeze the window until its metadata or read returns.
#[tauri::command]
pub async fn check_files(files: Vec<FileCheckRequest>) -> Result<Vec<FileCheck>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        files.iter().take(FILE_CHECK_MAX).map(check_one).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

fn registry(state: &State<'_, AppState>) -> AccountRegistry {
    AccountRegistry::new(state.default_data_path.clone())
}

#[cfg(test)]
mod tests {
    use super::{check_one, FileCheckRequest};

    struct TempDir(std::path::PathBuf);
    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!(
                "we-file-check-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            std::fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }
        fn path(&self, name: &str) -> String {
            self.0.join(name).to_string_lossy().to_string()
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn request(path: String, expect: Option<&str>) -> FileCheckRequest {
        FileCheckRequest {
            path,
            expect: expect.map(str::to_string),
        }
    }

    #[test]
    fn a_missing_path_is_an_answer_not_an_error() {
        let dir = TempDir::new();
        let check = check_one(&request(dir.path("none.pem"), None));
        assert!(!check.exists && !check.is_file && !check.readable);
        assert!(check.error.is_none());
    }

    /// `/proc/self/mem` opens as a regular file but reading at offset 0 fails (EIO): the open
    /// succeeds and the read does not, which a check must report as a failure, not as fine.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_read_failing_after_the_open_is_a_failure() {
        let check = check_one(&request("/proc/self/mem".to_string(), Some("certificate")));
        assert!(check.exists && check.is_file && check.readable);
        assert_eq!(check.content_ok, Some(false));
        assert!(check.error.is_some());
    }

    #[test]
    fn a_directory_is_not_a_file() {
        let dir = TempDir::new();
        std::fs::create_dir(dir.0.join("folder")).unwrap();
        let check = check_one(&request(dir.path("folder"), None));
        assert!(check.exists && !check.is_file && !check.readable);
    }

    #[test]
    fn the_pem_marker_is_a_boolean_never_the_bytes() {
        let dir = TempDir::new();
        std::fs::write(
            dir.0.join("cert.pem"),
            "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n",
        )
        .unwrap();
        std::fs::write(
            dir.0.join("key.pem"),
            "-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----\n",
        )
        .unwrap();
        std::fs::write(dir.0.join("notes.txt"), "no pem here").unwrap();

        let cert = check_one(&request(dir.path("cert.pem"), Some("certificate")));
        let key = check_one(&request(dir.path("key.pem"), Some("private-key")));
        let wrong = check_one(&request(dir.path("notes.txt"), Some("certificate")));
        let unknown = check_one(&request(dir.path("cert.pem"), Some("something-else")));

        assert_eq!(cert.content_ok, Some(true));
        // Any "… PRIVATE KEY-----` flavour counts, not only the unencrypted one.
        assert_eq!(key.content_ok, Some(true));
        assert_eq!(wrong.content_ok, Some(false));
        assert!(unknown.content_ok.is_none());
        for check in [cert, key, wrong] {
            assert!(check.exists && check.is_file && check.readable && check.error.is_none());
        }
    }
}
