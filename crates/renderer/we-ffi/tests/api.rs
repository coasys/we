//! The Rust-side API tests — the FFI surface is this API plus uniffi's
//! generated wrappers, so everything exercised here is what Swift and
//! Kotlin will hit.
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use we_ffi::{FfiError, FlatNode, SecretFlags, WakeListener, WeSession};

/// A bundle with a boot screen carrying two `CredentialField`s (one behind
/// a `$if`), a gated button, a template and a page — every load mode and
/// the whole secret lifecycle, in one fixture.
const BUNDLE: &str = r#"{
    "format": "we-bundle",
    "formatVersion": 1,
    "id": "test-app",
    "version": "0.1.0",
    "name": "Test App",
    "app": {
        "id": "chrome",
        "meta": {},
        "type": "Column",
        "children": [{ "type": "we-text", "children": ["chrome"] }]
    },
    "templates": [{
        "id": "form",
        "meta": {},
        "type": "Column",
        "children": [
            {
                "type": "we-form-field",
                "props": { "label": "Display name" },
                "children": [{ "type": "we-input", "props": { "placeholder": "name" } }]
            },
            { "type": "CredentialField", "props": { "purpose": "new" } }
        ]
    }],
    "pages": [{
        "id": "about",
        "meta": {},
        "type": "Column",
        "children": [{ "type": "we-text", "children": ["about"] }]
    }],
    "bootScreen": {
        "type": "Column",
        "$localState": {
            "sent": { "type": "boolean", "initial": false },
            "confirm": { "type": "boolean", "initial": false }
        },
        "children": [
            { "type": "we-text", "children": ["Unlock master key"] },
            {
                "type": "CredentialField",
                "props": {
                    "purpose": "unlock",
                    "onSubmit": [{ "$setLocal": "sent", "value": true }]
                }
            },
            {
                "type": "we-button",
                "props": {
                    "text": "Unlock",
                    "disabled": { "$": "!sessionStore.credentialEntered" }
                }
            },
            {
                "type": "we-button",
                "props": {
                    "text": "confirm",
                    "onClick": [{ "$setLocal": "confirm", "value": true }]
                }
            },
            {
                "type": "we-button",
                "props": {
                    "text": "hide",
                    "onClick": [{ "$setLocal": "confirm", "value": false }]
                }
            },
            {
                "type": "$if",
                "props": {
                    "condition": { "$": "local.confirm" },
                    "then": {
                        "type": "CredentialField",
                        "props": { "purpose": "new" }
                    }
                }
            }
        ]
    }
}"#;

fn coasys_bundle() -> String {
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../bundles/coasys.bundle.json");
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path:?}: {e}"))
}

fn find<'a>(flat: &'a [FlatNode], ty: &str) -> Vec<&'a FlatNode> {
    flat.iter().filter(|n| n.ty == ty).collect()
}

fn prop(node: &FlatNode, key: &str) -> Option<serde_json::Value> {
    serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&node.props)
        .unwrap()
        .remove(key)
}

fn prop_str(node: &FlatNode, key: &str) -> Option<String> {
    prop(node, key).and_then(|v| v.as_str().map(str::to_string))
}

fn by_text<'a>(flat: &'a [FlatNode], text: &str) -> &'a FlatNode {
    flat.iter()
        .find(|n| n.ty == "we-button" && prop_str(n, "text").as_deref() == Some(text))
        .unwrap_or_else(|| panic!("no we-button with text {text:?}"))
}

/// The list is one consistent tree: unique ids, every named child present,
/// every parent pointer reciprocal.
fn assert_tree(flat: &[FlatNode]) {
    let ids: HashSet<&str> = flat.iter().map(|n| n.id.as_str()).collect();
    assert_eq!(ids.len(), flat.len(), "duplicate node ids");
    assert_eq!(flat.iter().filter(|n| n.parent.is_none()).count(), 1);
    for node in flat {
        for child in &node.children {
            let child = flat
                .iter()
                .find(|n| &n.id == child)
                .unwrap_or_else(|| panic!("missing child {child}"));
            assert_eq!(child.parent.as_deref(), Some(node.id.as_str()));
        }
    }
}

fn boot() -> Arc<WeSession> {
    WeSession::load_boot_screen(BUNDLE.to_string(), None).unwrap()
}

fn credential(flat: &[FlatNode]) -> &FlatNode {
    find(flat, "CredentialField").remove(0)
}

#[test]
fn boot_screen_resolves_flat_list() {
    let flat = boot().resolve().unwrap();
    assert_tree(&flat);
    assert_eq!(flat[0].ty, "Column");
    assert!(flat
        .iter()
        .any(|n| n.text.as_deref() == Some("Unlock master key")));
    let field = credential(&flat);
    assert!(field.secret, "CredentialField must mark secret");
    assert_eq!(prop_str(field, "purpose").as_deref(), Some("unlock"));
    assert!(field.handlers.contains(&"onSubmit".to_string()));
    // Nothing typed yet — the button's bound prop reads undefined→true.
    assert_eq!(
        prop(by_text(&flat, "Unlock"), "disabled"),
        Some(serde_json::json!(true))
    );
    // Text runs carry no secret/handlers.
    assert!(flat
        .iter()
        .all(|n| n.ty != "text" || (!n.secret && n.handlers.is_empty())));
}

/// A Rust-side [`WakeListener`] — what the generated callback glue mirrors.
struct WakeCounter(Arc<AtomicUsize>);

impl WakeListener for WakeCounter {
    fn wake(&self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

#[test]
fn secret_publishes_flags_and_wakes() {
    let session = boot();
    let wakes = Arc::new(AtomicUsize::new(0));
    session
        .set_waker(Arc::new(WakeCounter(wakes.clone())))
        .unwrap();

    let flat = session.resolve().unwrap();
    let field = credential(&flat);
    assert_eq!(
        session.secret_flags(field.id.clone()).unwrap(),
        SecretFlags {
            entered: false,
            confirmed: false
        }
    );

    session
        .set_secret(field.id.clone(), "hunter2".to_string())
        .unwrap();
    // The write wakes and the next resolve sees the member.
    assert!(wakes.load(Ordering::SeqCst) >= 1, "secret write must wake");
    let flags = session.secret_flags(field.id.clone()).unwrap();
    assert!(flags.entered && !flags.confirmed);
    let flat = session.resolve().unwrap();
    assert_eq!(
        prop(by_text(&flat, "Unlock"), "disabled"),
        Some(serde_json::json!(false))
    );
}

#[test]
fn confirmation_compares_both_halves() {
    let session = boot();
    let flat = session.resolve().unwrap();
    let field = credential(&flat);
    session
        .set_secret(field.id.clone(), "s3cret".to_string())
        .unwrap();
    session
        .set_secret_confirmation(field.id.clone(), "different".to_string())
        .unwrap();
    assert!(!session.secret_flags(field.id.clone()).unwrap().confirmed);
    session
        .set_secret_confirmation(field.id.clone(), "s3cret".to_string())
        .unwrap();
    assert!(session.secret_flags(field.id.clone()).unwrap().confirmed);
}

#[test]
fn clear_and_take_wipe_the_value() {
    let session = boot();
    let flat = session.resolve().unwrap();
    let field = credential(&flat);
    session
        .set_secret(field.id.clone(), "hunter2".to_string())
        .unwrap();
    // The Rust-side consumer reads-and-wipes; the FFI verb reports the bool.
    assert_eq!(
        session
            .take_secret_value(&field.id)
            .unwrap()
            .as_deref()
            .map(|v| &**v),
        Some("hunter2")
    );
    assert!(!session.secret_flags(field.id.clone()).unwrap().entered);
    assert!(!session.take_secret(field.id.clone()).unwrap());
    session
        .set_secret(field.id.clone(), "again".to_string())
        .unwrap();
    assert!(session.take_secret(field.id.clone()).unwrap());
    // clear_secret after is a no-op, not an error.
    session.clear_secret(field.id.clone()).unwrap();
}

#[test]
fn secrets_prune_when_the_field_unmounts() {
    let session = boot();
    let flat = session.resolve().unwrap();
    assert_eq!(find(&flat, "CredentialField").len(), 1);
    // Reveal the second field, hold a value in it, then hide it again.
    session
        .dispatch(
            by_text(&flat, "confirm").id.clone(),
            "onClick".to_string(),
            "{}".to_string(),
        )
        .unwrap();
    let flat = session.resolve().unwrap();
    let fields = find(&flat, "CredentialField");
    assert_eq!(fields.len(), 2);
    let confirm = fields
        .iter()
        .find(|f| prop_str(f, "purpose").as_deref() == Some("new"))
        .unwrap();
    session
        .set_secret(confirm.id.clone(), "tmp".to_string())
        .unwrap();
    session
        .dispatch(
            by_text(&flat, "hide").id.clone(),
            "onClick".to_string(),
            "{}".to_string(),
        )
        .unwrap();
    let flat = session.resolve().unwrap();
    assert_eq!(find(&flat, "CredentialField").len(), 1);
    assert!(!session.secret_flags(confirm.id.clone()).unwrap().entered);
}

#[test]
fn dispatch_runs_handlers_and_rejects_bad_json() {
    let session = boot();
    assert!(matches!(
        session.dispatch(
            "whatever".to_string(),
            "onClick".to_string(),
            "{nope".to_string()
        ),
        Err(FfiError::BadEvent(_))
    ));
    let flat = session.resolve().unwrap();
    session
        .dispatch(
            by_text(&flat, "confirm").id.clone(),
            "onClick".to_string(),
            "{}".to_string(),
        )
        .unwrap();
    let flat = session.resolve().unwrap();
    assert_eq!(find(&flat, "CredentialField").len(), 2);
}

#[test]
fn poll_viewport_and_navigate() {
    let session = boot();
    session.resolve().unwrap();
    let tick = session.poll().unwrap();
    assert!(!tick.dirty, "settled after resolve's own drain loop");
    session.report_viewport(390.0).unwrap();
    session.navigate("/about".to_string(), false).unwrap();
}

#[test]
fn load_template_mounts_the_named_template() {
    let session = WeSession::load_template(BUNDLE.to_string(), "form".to_string(), None).unwrap();
    let flat = session.resolve().unwrap();
    assert_tree(&flat);
    assert_eq!(find(&flat, "we-form-field").len(), 1);
    let field = credential(&flat);
    assert!(field.secret);
    assert_eq!(prop_str(field, "purpose").as_deref(), Some("new"));
}

#[test]
fn load_template_rejects_unknown_id() {
    assert!(matches!(
        WeSession::load_template(BUNDLE.to_string(), "nope".to_string(), None),
        Err(FfiError::UnknownTemplate(id)) if id == "nope"
    ));
    assert!(matches!(
        WeSession::load_template("{nope".to_string(), "form".to_string(), None),
        Err(FfiError::Parse(_))
    ));
}

#[test]
fn load_bundle_mounts_the_app() {
    let session = WeSession::load_bundle(BUNDLE.to_string(), None).unwrap();
    let flat = session.resolve().unwrap();
    assert_tree(&flat);
    assert!(flat.iter().any(|n| n.text.as_deref() == Some("chrome")));
}

/// The real bundle's identity path: the boot screen mounts, the host parts
/// land as `$part` placeholders naming their ids — the seam the native
/// sign-in form fills.
#[test]
fn coasys_boot_screen_mounts_host_parts() {
    let session = WeSession::load_boot_screen(coasys_bundle(), None).unwrap();
    let flat = session.resolve().unwrap();
    assert_tree(&flat);
    let part_ids: HashSet<String> = find(&flat, "$part")
        .iter()
        .filter_map(|n| prop_str(n, "id"))
        .collect();
    assert!(part_ids.contains("host.signIn.form"), "{part_ids:?}");
    assert!(part_ids.contains("host.signIn.accounts"), "{part_ids:?}");
    // The brand row stays gated on `accountStore` — an empty bag, a
    // boot screen skeleton: container plus the part placeholders.
    assert_eq!(flat[0].ty, "Column");
}

/// The full app mount on the real bundle — a smoke test that the whole
/// resolve pipeline survives production schema volume.
#[test]
fn coasys_bundle_app_resolves() {
    let session = WeSession::load_bundle(coasys_bundle(), None).unwrap();
    let flat = session.resolve().unwrap();
    assert!(!flat.is_empty());
    assert_tree(&flat);
}
