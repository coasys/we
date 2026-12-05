//! [`WeSession`]: the exported object — one session on one thread, driven
//! by messages. `Session` is not `Send` (the host and the screen backends
//! are boxed traits without the bound), so the object holds a channel to
//! the thread that owns it, and every method is a message plus — for the
//! calls that answer — a oneshot reply.
use std::collections::HashSet;
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use we_expr::Value;
use we_screen::{ScreenOp, ScreenSchema, ScreenState};
use we_session::{Session, Tick};
use we_template::{
    AppSpec, Bundle, BundleTemplate, Declared, MountCx, NodeId, RootSpec, StoreBag, Waker,
};
use zeroize::Zeroizing;

use crate::error::FfiError;
use crate::node::{flatten, FlatNode};
use crate::secret::{SecretField, SecretFlags, Secrets};

/// A poll, flattened for the FFI — the frontend reads `dirty` and, when
/// set, calls `resolve` again; the counts are diagnostics.
#[derive(Debug, Clone, Copy, uniffi::Record)]
pub struct FfiTick {
    /// A resolve now would produce a different tree.
    pub dirty: bool,
    /// Query events the drain applied.
    pub query_events: u64,
    /// Pending calls settled this drain.
    pub completions: u64,
    /// Binding-source invalidations drained.
    pub binding_changes: u64,
    /// Screen ops a resolve queued, applied this drain.
    pub screen_ops: u64,
    /// Surface reports the drain applied.
    pub surfaces: u64,
}

impl From<Tick> for FfiTick {
    fn from(tick: Tick) -> Self {
        Self {
            dirty: tick.dirty,
            query_events: tick.query_events as u64,
            completions: tick.completions as u64,
            binding_changes: tick.binding_changes as u64,
            screen_ops: tick.screen_ops as u64,
            surfaces: tick.surfaces as u64,
        }
    }
}

/// The frontend's "call `poll`" hook — egui's `request_repaint`, a TUI's
/// channel send, a Swift `objectWillChange`. Called once per arrival batch
/// on whatever thread produced it: hop to the main actor before touching
/// UI state.
#[uniffi::export(foreign)]
pub trait WakeListener: Send + Sync {
    /// One arrival batch landed — `poll`, and re-`resolve` when the tick
    /// is dirty.
    fn wake(&self);
}

/// What to mount — chosen by the constructor.
enum LoadSpec {
    /// The bundle's app: chrome + space template + pages; the boot screen
    /// mounts instead while the session reports not-ready.
    App,
    /// The bundle's `bootScreen` alone, mounted app-tier — the identity
    /// screen a native app is for.
    Boot,
    /// One template or page, mounted explicitly (space tier — panels and
    /// `meta.role` behave as a template mount does).
    Template(String),
}

/// One message for the session thread — every FFI call lands here.
enum Command {
    /// Resolve to the settled tree; reply the flat list, pruning secrets
    /// whose field left the tree.
    Resolve(mpsc::Sender<Vec<FlatNode>>),
    /// `Session::poll`, replied.
    Poll(mpsc::Sender<FfiTick>),
    /// A widget event — `Session::dispatch`.
    Dispatch {
        node: String,
        handler: String,
        event: Value,
    },
    /// `routeStore.navigate` — the host-side equivalent.
    Navigate { href: String, replace: bool },
    /// The viewport the session paints into, in px (E3c-13 host surfaces).
    Viewport(f32),
    /// Install the wake hook.
    Waker(Waker),
    /// A secret keystroke — straight to Rust, never a prop or an event.
    SetSecret {
        node: String,
        field: SecretField,
        value: Zeroizing<String>,
    },
    /// Forget a field's value — the web's `credential.clear()`.
    ClearSecret(String),
    /// The template-visible booleans for one field, replied.
    SecretFlags {
        node: String,
        reply: mpsc::Sender<SecretFlags>,
    },
    /// Read-and-wipe the value — the host-side consumption seam; the FFI
    /// surface gets only the bool.
    TakeSecret {
        node: String,
        reply: mpsc::Sender<Option<Zeroizing<String>>>,
    },
    /// Worker exit — the session, its secrets, its thread-local state all
    /// drop here.
    Shutdown,
}

/// The FFI session object — one per mounted bundle or screen. Drop sends
/// `Shutdown` and joins the worker; held secrets wipe on the way out.
#[derive(uniffi::Object)]
pub struct WeSession {
    tx: mpsc::Sender<Command>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

#[uniffi::export]
impl WeSession {
    /// The bundle's app — chrome, the space template, the pages; the boot
    /// screen mounts instead while the session reports not-ready.
    /// `snapshot_json` is an optional `StoreBag` snapshot — store contents
    /// and `$invoke` answers, as `we-cli --snapshot` reads.
    #[uniffi::constructor]
    pub fn load_bundle(
        bundle_json: String,
        snapshot_json: Option<String>,
    ) -> Result<Arc<Self>, FfiError> {
        Self::spawn(LoadSpec::App, bundle_json, snapshot_json)
    }

    /// The bundle's sign-in/identity screen alone — `bootScreen`, mounted
    /// app-tier so `sessionStore` members resolve. The native identity app
    /// mounts this.
    #[uniffi::constructor]
    pub fn load_boot_screen(
        bundle_json: String,
        snapshot_json: Option<String>,
    ) -> Result<Arc<Self>, FfiError> {
        Self::spawn(LoadSpec::Boot, bundle_json, snapshot_json)
    }

    /// One template or page from the bundle, mounted explicitly at space
    /// tier — the panel/test harness.
    #[uniffi::constructor]
    pub fn load_template(
        bundle_json: String,
        template_id: String,
        snapshot_json: Option<String>,
    ) -> Result<Arc<Self>, FfiError> {
        Self::spawn(LoadSpec::Template(template_id), bundle_json, snapshot_json)
    }

    /// The settled resolved tree as a flat list — the session's
    /// `resolve`/`report_host_surfaces`/`poll` frame loop run to quiet,
    /// then flattened.
    pub fn resolve(&self) -> Result<Vec<FlatNode>, FfiError> {
        self.call(Command::Resolve)
    }

    /// Drain the inbox — call it when the [`WakeListener`] fires; a dirty
    /// tick means `resolve` again.
    pub fn poll(&self) -> Result<FfiTick, FfiError> {
        self.call(Command::Poll)
    }

    /// A widget event: `handler` names a handler prop on `node` (`"onClick"`,
    /// `"onSubmit"`, …), `event_json` the payload as one JSON value —
    /// `{"detail": …}`-shaped as the schema's `$event` reads expect.
    pub fn dispatch(
        &self,
        node: String,
        handler: String,
        event_json: String,
    ) -> Result<(), FfiError> {
        let event = Value::from_json(
            &serde_json::from_str(&event_json).map_err(|e| FfiError::BadEvent(e.to_string()))?,
        );
        self.send(Command::Dispatch {
            node,
            handler,
            event,
        })
    }

    /// `routeStore.navigate(href)` — absolute path, `?query`, `#fragment`.
    pub fn navigate(&self, href: String, replace: bool) -> Result<(), FfiError> {
        self.send(Command::Navigate { href, replace })
    }

    /// The viewport the session paints into, in px — host surfaces (the
    /// content viewport a mount is framed by) are reported from it, as the
    /// CLI's `--width` reports.
    pub fn report_viewport(&self, width_px: f32) -> Result<(), FfiError> {
        self.send(Command::Viewport(width_px))
    }

    /// Install the wake hook — the frontend's repaint/refresh trigger.
    pub fn set_waker(&self, listener: Arc<dyn WakeListener>) -> Result<(), FfiError> {
        self.send(Command::Waker(Arc::new(move || listener.wake())))
    }

    /// Report a secret field's value — per keystroke is fine; the flags
    /// publish and wake as a store write would. The value goes to Rust and
    /// nowhere else: not the node list, not `dispatch`, not the template.
    pub fn set_secret(&self, node: String, value: String) -> Result<(), FfiError> {
        self.send(Command::SetSecret {
            node,
            field: SecretField::Value,
            value: Zeroizing::new(value),
        })
    }

    /// The repeat half of a `purpose: "new"` field — only its equality
    /// with the value ever surfaces (`credentialConfirmed`).
    pub fn set_secret_confirmation(&self, node: String, value: String) -> Result<(), FfiError> {
        self.send(Command::SetSecret {
            node,
            field: SecretField::Confirmation,
            value: Zeroizing::new(value),
        })
    }

    /// Forget a field's value — the web's `credential.clear()`.
    pub fn clear_secret(&self, node: String) -> Result<(), FfiError> {
        self.send(Command::ClearSecret(node))
    }

    /// The field's entered/confirmed booleans — what the template sees as
    /// `sessionStore.credentialEntered`/`credentialConfirmed`.
    pub fn secret_flags(&self, node: String) -> Result<SecretFlags, FfiError> {
        self.call(|reply| Command::SecretFlags { node, reply })
    }

    /// Consume the value — report whether one was held, and wipe either
    /// way. The value itself is not an FFI type: the consuming host reads
    /// it Rust-side through [`WeSession::take_secret_value`].
    pub fn take_secret(&self, node: String) -> Result<bool, FfiError> {
        Ok(self.take_secret_value(&node)?.is_some())
    }
}

/// The Rust-only half of the API — shapes nothing can cross FFI with.
impl WeSession {
    /// Read-and-wipe a field's value — the seam a Rust host consumes a
    /// credential through (`sessionStore.unlock`'s future home). `None`
    /// when the field holds nothing; the moved [`Zeroizing`] wipes on drop.
    pub fn take_secret_value(&self, node: &str) -> Result<Option<Zeroizing<String>>, FfiError> {
        self.call(|reply| Command::TakeSecret {
            node: node.to_string(),
            reply,
        })
    }
}

impl WeSession {
    /// Parse, build the spec and the bag on the caller's thread (all
    /// `Send`), then hand them to a spawned worker that owns the session.
    fn spawn(
        load: LoadSpec,
        bundle_json: String,
        snapshot_json: Option<String>,
    ) -> Result<Arc<Self>, FfiError> {
        let bundle = Bundle::parse(&bundle_json).map_err(|e| FfiError::Parse(e.to_string()))?;
        if !bundle.is_supported() {
            return Err(FfiError::Unsupported(format!(
                "{} v{}",
                bundle.format, bundle.format_version
            )));
        }
        let spec = spec_for(&load, &bundle)?;
        let bag = match &snapshot_json {
            Some(text) => {
                let json: serde_json::Value = serde_json::from_str(text)
                    .map_err(|e| FfiError::Parse(format!("snapshot: {e}")))?;
                StoreBag::from_snapshot(&json).map_err(FfiError::Parse)?
            }
            None => StoreBag::new(),
        };
        let screen_schema = ScreenSchema {
            pages: bundle
                .pages
                .as_deref()
                .unwrap_or_default()
                .iter()
                .map(|page| page.id.clone())
                .collect(),
            ..ScreenSchema::default()
        };
        let (tx, rx) = mpsc::channel::<Command>();
        let worker = std::thread::Builder::new()
            .name("we-ffi-session".to_string())
            .spawn(move || {
                let screen = ScreenState::desktop(screen_schema, "/");
                let session = Session::offline(spec, Arc::new(bag), screen)
                    .with_dollar_types(|ty| we_catalog::entry(ty).is_some());
                Worker {
                    session,
                    secrets: Secrets::default(),
                    viewport: 360.0,
                }
                .run(rx);
            })
            .map_err(|e| FfiError::Spawn(e.to_string()))?;
        Ok(Arc::new(Self {
            tx,
            worker: Mutex::new(Some(worker)),
        }))
    }

    /// A fire-and-forget message — a dead worker is the only failure.
    fn send(&self, cmd: Command) -> Result<(), FfiError> {
        self.tx.send(cmd).map_err(|_| FfiError::WorkerGone)
    }

    /// A message that answers — the reply arrives on a fresh oneshot.
    fn call<T: Send>(&self, cmd: impl FnOnce(mpsc::Sender<T>) -> Command) -> Result<T, FfiError> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.send(cmd(reply_tx))?;
        reply_rx.recv().map_err(|_| FfiError::WorkerGone)
    }
}

impl Drop for WeSession {
    fn drop(&mut self) {
        let _ = self.tx.send(Command::Shutdown);
        if let Some(worker) = self.worker.lock().ok().and_then(|mut w| w.take()) {
            let _ = worker.join();
        }
    }
}

/// What the session thread owns — the session itself, the held secrets,
/// and the last reported viewport for surface reports.
struct Worker {
    session: Session,
    secrets: Secrets,
    viewport: f32,
}

impl Worker {
    fn run(&mut self, rx: mpsc::Receiver<Command>) {
        for cmd in rx {
            match cmd {
                Command::Shutdown => break,
                Command::Resolve(reply) => {
                    let _ = reply.send(self.resolve_now());
                }
                Command::Poll(reply) => {
                    let _ = reply.send(self.session.poll().into());
                }
                Command::Dispatch {
                    node,
                    handler,
                    event,
                } => self.session.dispatch(&NodeId::from(node), &handler, event),
                Command::Navigate { href, replace } => {
                    self.session.apply_screen(ScreenOp::Navigate {
                        to: href,
                        query: None,
                        base_depth: None,
                        replace,
                    });
                }
                Command::Viewport(width) => {
                    self.viewport = width;
                    if let Some(root) = self.session.runtime().resolved().cloned() {
                        self.session.report_host_surfaces(&root, width);
                    }
                }
                Command::Waker(waker) => self.session.set_waker(waker),
                Command::SetSecret { node, field, value } => {
                    self.secrets.set(&node, field, value);
                    self.publish_flags();
                }
                Command::ClearSecret(node) => {
                    self.secrets.clear(&node);
                    self.publish_flags();
                }
                Command::SecretFlags { node, reply } => {
                    let _ = reply.send(self.secrets.flags(&node));
                }
                Command::TakeSecret { node, reply } => {
                    let held = self.secrets.take(&node);
                    self.publish_flags();
                    let _ = reply.send(held);
                }
            }
        }
    }

    /// The settled tree, flattened — the CLI's resolve loop: report host
    /// surfaces from the frame, then poll+re-resolve until quiet (bounded
    /// by the same 8 passes).
    fn resolve_now(&mut self) -> Vec<FlatNode> {
        let mut root = self.session.resolve();
        self.session.report_host_surfaces(&root, self.viewport);
        for _ in 0..8 {
            if !self.session.poll().dirty {
                break;
            }
            root = self.session.resolve();
        }
        let flat = flatten(&root);
        self.secrets.retain_live(&live_secret_ids(&flat));
        flat
    }

    /// Write the `credentialEntered`/`credentialConfirmed` host members —
    /// the write bumps the bag revision, so the waker fires and the next
    /// resolve sees it, exactly like a store write.
    fn publish_flags(&self) {
        self.secrets.publish(self.session.runtime().bag());
    }
}

/// The node ids still holding secrets — a field gone from the tree forgets
/// its value, as the web's unmounted `CredentialField` clears.
fn live_secret_ids(flat: &[FlatNode]) -> HashSet<String> {
    flat.iter()
        .filter(|node| node.secret)
        .map(|node| node.id.clone())
        .collect()
}

/// Build the root spec on the caller's thread — everything in it is `Send`
/// even though the `Session` built from it is not.
fn spec_for(load: &LoadSpec, bundle: &Bundle) -> Result<RootSpec, FfiError> {
    match load {
        LoadSpec::App => Ok(RootSpec::App(Box::new(AppSpec {
            bundle: bundle.id.clone().into(),
            app: bundle.app.clone(),
            template: display_template(bundle),
            pages: bundle.pages.clone().unwrap_or_default(),
            boot: bundle.boot_screen.clone(),
        }))),
        LoadSpec::Boot => bundle
            .boot_screen
            .clone()
            .map(|node| RootSpec::Single {
                node: Box::new(node),
                // App tier — `sessionStore`'s credential members are
                // `Tier::App` and refuse a space-tier mount.
                cx: MountCx::explicit_app("boot"),
                declared: Declared::default(),
            })
            .ok_or_else(|| FfiError::MissingPiece("bootScreen".to_string())),
        LoadSpec::Template(id) => bundle_template(bundle, id)
            .map(|template| RootSpec::Single {
                node: Box::new(template.node.clone()),
                cx: MountCx::explicit(template.id.clone()),
                declared: Declared::from_meta(&template.meta),
            })
            .ok_or_else(|| FfiError::UnknownTemplate(id.clone())),
    }
}

/// The space template `display.template` names, else the first — the same
/// pick the loader makes.
fn display_template(bundle: &Bundle) -> Option<BundleTemplate> {
    let wanted = bundle
        .display
        .as_ref()
        .and_then(|display| display.template.as_deref());
    bundle.templates.as_deref().and_then(|templates| {
        templates
            .iter()
            .find(|t| Some(t.id.as_str()) == wanted)
            .or_else(|| templates.first())
            .cloned()
    })
}

/// A template or a page by id — pages mount as templates do.
fn bundle_template<'a>(bundle: &'a Bundle, id: &str) -> Option<&'a BundleTemplate> {
    bundle
        .templates
        .iter()
        .chain(bundle.pages.iter())
        .flatten()
        .find(|template| template.id == id)
}
