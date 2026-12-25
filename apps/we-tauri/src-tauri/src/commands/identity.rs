//! The identity window's commands over the custody service in `ad4m-custody`.
//!
//! The main window may call `identity_open`, `identity_public_state` and
//! `identity_forget_unlinked` and nothing else here; the identity window calls the `identity_flow_*`
//! commands and nothing else at all. The capabilities say so (`capabilities/*.json`), and every handler checks its caller's label too
//! (`ad4m_custody::window::require`), so a capability mistake fails closed.
//!
//! What crosses to the main window: that a step ended, and how (`identity-step-done`). Never a
//! screen — the words and the offer link stay in the identity window.

use std::sync::{Arc, Mutex};

use ad4m_custody::window::{self as rule, IDENTITY, MAIN};
use ad4m_custody::{CustodyHandle, CustodyPublic, IdentityStep, Screen, StepInput, StepOutcome};
use serde_json::{json, Value};
use tauri::{
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent,
};

/// The custody service, the step the main window asked for, and how it ended.
pub struct IdentityState {
    custody: CustodyHandle,
    step: Arc<Mutex<Option<IdentityStep>>>,
    outcome: Arc<Mutex<Option<StepOutcome>>>,
}

impl IdentityState {
    pub fn new(custody: CustodyHandle) -> Self {
        IdentityState {
            custody,
            step: Arc::default(),
            outcome: Arc::default(),
        }
    }
}

fn check(command: &str, window: &Window) -> Result<(), String> {
    rule::require(command, window.label()).map_err(|e| e.to_string())
}

fn step_kind(step: &Option<IdentityStep>) -> &'static str {
    match step {
        Some(IdentityStep::Create) => "create",
        Some(IdentityStep::AddDevice) => "add-device",
        Some(IdentityStep::ScanDevice) => "scan-device",
        Some(IdentityStep::ShowCode) => "show-code",
        Some(IdentityStep::TakeMaster) => "take-master",
        Some(IdentityStep::RetrySend) => "retry-send",
        Some(IdentityStep::AskMaster) => "ask-master",
        Some(IdentityStep::RotateMaster) => "rotate-master",
        Some(IdentityStep::Restore) => "restore",
        Some(IdentityStep::RemoveMaster) => "remove-master",
        Some(IdentityStep::AddBot) => "add-bot",
        Some(IdentityStep::AddCloudDevice { .. }) => "add-cloud-device",
        Some(IdentityStep::AnswerRequest { .. }) => "answer-request",
        Some(IdentityStep::Rename { .. }) => "rename",
        Some(IdentityStep::Unlink { .. }) => "unlink",
        Some(IdentityStep::Revoke { .. }) => "revoke",
        None => "",
    }
}

/// Opens the identity window on `step`, or focuses the one already open. The only secret it carries
/// is the `invite` of an `add-cloud-device` step (the secret of an invite link the person pasted),
/// which goes to the custody service and nowhere else.
#[tauri::command]
pub async fn identity_open(
    app: AppHandle,
    window: Window,
    state: State<'_, IdentityState>,
    step: IdentityStep,
) -> Result<Value, String> {
    check("identity_open", &window)?;
    // The step's slot stays locked from the check to the window existing, so two calls racing
    // here cannot both find no window and the second overwrite the first's step. Nothing below
    // awaits while it is held.
    let mut slot = state.step.lock().map_err(|e| e.to_string())?;
    if let Some(open) = app.get_webview_window(IDENTITY) {
        // One identity window at a time: the step already in it goes on.
        let _ = open.set_focus();
        return Ok(json!({ "opened": false }));
    }
    *slot = Some(step);
    *state.outcome.lock().map_err(|e| e.to_string())? = None;

    let built = WebviewWindowBuilder::new(
        &app,
        IDENTITY,
        WebviewUrl::App("identity/index.html".into()),
    )
    // The app's own name, whichever build this is; the page names none.
    .title(format!("{} — Identity", app.package_info().name))
    .inner_size(480.0, 640.0)
    .resizable(false)
    .focused(true)
    .center()
    // Its own bundle only; nothing a template or a post can point it at.
    // `tauri::is_dev()`, not `debug_assertions`: `pnpm tauri:dev` builds `--release` and still
    // serves the bundle from the dev server; a packaged build never does.
    .on_navigation(|url| rule::identity_may_navigate(url.as_str(), tauri::is_dev()))
    .build();
    let identity = match built {
        Ok(identity) => identity,
        Err(e) => {
            *slot = None;
            return Err(format!("could not open the identity window: {e}"));
        }
    };
    drop(slot);

    // Closing the window ends the step: an unfinished one is cancelled and wiped, and the main
    // window hears how it ended either way.
    let (custody, step, outcome, events) = (
        state.custody.clone(),
        state.step.clone(),
        state.outcome.clone(),
        app.clone(),
    );
    identity.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            let ended = outcome
                .lock()
                .ok()
                .and_then(|o| *o)
                .unwrap_or(StepOutcome::Cancelled);
            let kind = step_kind(&step.lock().map(|s| s.clone()).unwrap_or(None));
            if ended == StepOutcome::Cancelled {
                let custody = custody.clone();
                tauri::async_runtime::spawn(async move { custody.cancel().await });
            }
            let _ = events.emit_to(
                MAIN,
                "identity-step-done",
                json!({ "step": kind, "outcome": ended }),
            );
            // The main window can be hidden behind it: the app leaves the Dock now if so.
            #[cfg(target_os = "macos")]
            crate::main_window::leave_dock_if_unseen(&events, IDENTITY);
        }
    });
    Ok(json!({ "opened": true }))
}

#[tauri::command]
pub async fn identity_public_state(
    window: Window,
    state: State<'_, IdentityState>,
) -> Result<CustodyPublic, String> {
    check("identity_public_state", &window)?;
    state
        .custody
        .public_state()
        .await
        .map_err(|e| e.to_string())
}

/// Deletes the master key of an identity this computer unlinked itself from
/// ([`CustodyHandle::forget_unlinked`]).
#[tauri::command]
pub async fn identity_forget_unlinked(
    window: Window,
    state: State<'_, IdentityState>,
) -> Result<(), String> {
    check("identity_forget_unlinked", &window)?;
    state
        .custody
        .forget_unlinked()
        .await
        .map_err(|e| e.to_string())
}

fn remember(state: &IdentityState, screen: &Screen) {
    if let Some(outcome) = screen.outcome() {
        if let Ok(mut slot) = state.outcome.lock() {
            *slot = Some(outcome);
        }
    }
}

/// Starts the step the main window opened this window for. The window cannot choose another.
#[tauri::command]
pub async fn identity_flow_start(
    window: Window,
    state: State<'_, IdentityState>,
) -> Result<Screen, String> {
    check("identity_flow_start", &window)?;
    let step = state
        .step
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or("no step was asked for")?;
    let screen = state.custody.start(step).await.map_err(|e| e.to_string())?;
    remember(&state, &screen);
    Ok(screen)
}

#[tauri::command]
pub async fn identity_flow_step(
    window: Window,
    state: State<'_, IdentityState>,
    input: StepInput,
) -> Result<Screen, String> {
    check("identity_flow_step", &window)?;
    let screen = state.custody.step(input).await.map_err(|e| e.to_string())?;
    remember(&state, &screen);
    Ok(screen)
}

/// Cancels the step and closes the window, once custody says the step ended. A step that could not
/// be ended (a new device that had already joined, a cancel the executor did not confirm) answers
/// the screen to show instead, and the window stays.
#[tauri::command]
pub async fn identity_flow_cancel(
    window: Window,
    state: State<'_, IdentityState>,
) -> Result<Option<Screen>, String> {
    check("identity_flow_cancel", &window)?;
    if let Some(screen) = state.custody.cancel().await {
        remember(&state, &screen);
        return Ok(Some(screen));
    }
    window.close().map_err(|e| e.to_string())?;
    Ok(None)
}

/// Closes the window after the step's last screen.
#[tauri::command]
pub async fn identity_flow_finish(window: Window) -> Result<(), String> {
    check("identity_flow_finish", &window)?;
    window.close().map_err(|e| e.to_string())
}
