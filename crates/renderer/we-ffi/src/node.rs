//! The flat node list — the resolved tree as serialisable rows.
//!
//! [`WeSession::resolve`](crate::WeSession) hands the native side one
//! `Vec<FlatNode>`: elements in depth-first order, each element naming its
//! children by id, and text runs as `ty: "text"` leaves keyed
//! `{parent}/text:{n}` — one list is the whole tree.
use we_expr::Value;
use we_template::{NodeId, ResolvedChild, ResolvedNode};

/// A resolved element or text run, as one row of the flat list.
#[derive(Debug, Clone, uniffi::Record)]
pub struct FlatNode {
    /// Stable id — template id + child path + `$each` keys. Text runs key
    /// under their element as `{id}/text:{n}`; they never carry handlers,
    /// so nothing `dispatch` can name is synthetic.
    pub id: String,
    /// The containing element's id — `None` on the root only.
    pub parent: Option<String>,
    /// The resolved type (`"Column"`, `"we-button"`, `"CredentialField"`, …),
    /// or `"text"` for a text run.
    pub ty: String,
    /// The evaluated props as one JSON object — `Value::to_json` marks what
    /// JSON cannot say (`$undefined`, `$nan`, `$number`, `$namespace`, …).
    /// `undefined` props are omitted, as `normal_form` omits them.
    pub props: String,
    /// The handler names on the node (`"onClick"`, `"onSubmit"`), in
    /// authored order. Bodies stay in Rust — `dispatch` calls back in.
    pub handlers: Vec<String>,
    /// The children's node ids in order — elements and text runs alike.
    pub children: Vec<String>,
    /// The slot name, where the node authored one.
    pub slot: Option<String>,
    /// `ty == "text"` content.
    pub text: Option<String>,
    /// A secret input — credential material the template never sees. The
    /// native side draws its secure control (SwiftUI `SecureField`, a
    /// Compose password field — no autofill, no keyboard learning) and
    /// reports the value through `set_secret` — never through `dispatch`,
    /// never as a prop.
    pub secret: bool,
}

/// `root` as a flat list — the shape `resolve` returns.
pub(crate) fn flatten(root: &ResolvedNode) -> Vec<FlatNode> {
    let mut out = Vec::new();
    flatten_into(root, None, &mut out);
    out
}

fn flatten_into(node: &ResolvedNode, parent: Option<&NodeId>, out: &mut Vec<FlatNode>) {
    let id = node.id.as_str().to_string();
    let children: Vec<String> = node
        .children
        .iter()
        .enumerate()
        .map(|(i, child)| match child {
            ResolvedChild::Node(child) => child.id.as_str().to_string(),
            ResolvedChild::Text(_) => text_id(&node.id, i),
        })
        .collect();
    out.push(FlatNode {
        id: id.clone(),
        parent: parent.map(|id| id.as_str().to_string()),
        ty: node.ty.to_string(),
        props: props_json(node),
        handlers: node.handlers.keys().map(|k| k.to_string()).collect(),
        children,
        slot: node.slot.as_ref().map(|slot| slot.to_string()),
        text: None,
        secret: is_secret(node),
    });
    for (i, child) in node.children.iter().enumerate() {
        match child {
            ResolvedChild::Node(child) => flatten_into(child, Some(&node.id), out),
            ResolvedChild::Text(text) => out.push(FlatNode {
                id: text_id(&node.id, i),
                parent: Some(id.clone()),
                ty: "text".to_string(),
                text: Some(text.to_string()),
                ..FlatNode::placeholder()
            }),
        }
    }
}

/// A text run's row id — childless, handlerless, `ty: "text"`.
fn text_id(parent: &NodeId, index: usize) -> String {
    format!("{}/text:{index}", parent.as_str())
}

impl FlatNode {
    /// The all-empty row the two pushes fill in — keeps the field list in
    /// one place.
    fn placeholder() -> Self {
        Self {
            id: String::new(),
            parent: None,
            ty: String::new(),
            props: "{}".to_string(),
            handlers: Vec::new(),
            children: Vec::new(),
            slot: None,
            text: None,
            secret: false,
        }
    }
}

/// The node's props as one JSON object — `undefined` skipped, as
/// `normal_form` skips it.
fn props_json(node: &ResolvedNode) -> String {
    let props: serde_json::Map<String, serde_json::Value> = node
        .props
        .iter()
        .filter(|(_, value)| !matches!(value, Value::Undefined))
        .map(|(key, value)| (key.to_string(), value.to_json()))
        .collect();
    serde_json::Value::Object(props).to_string()
}

/// Whether the native side must draw this node as a secure input.
///
/// `CredentialField` is the authored type (`docs/architecture/
/// protected-pieces.md` — the web renders it as a credential capture that
/// never enters template state). A schema without the component can still
/// mark a field: a truthy `secret` prop, `type: "password"`, or an
/// `autocomplete` naming a password — the same signals a browser keys its
/// password affordances on.
fn is_secret(node: &ResolvedNode) -> bool {
    if &*node.ty == "CredentialField" {
        return true;
    }
    if node.props.get("secret").is_some_and(Value::truthy) {
        return true;
    }
    if let Some(Value::Str(ty)) = node.props.get("type") {
        if &**ty == "password" {
            return true;
        }
    }
    if let Some(Value::Str(autocomplete)) = node.props.get("autocomplete") {
        return autocomplete.ends_with("password");
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use we_screen::{ScreenSchema, ScreenState};
    use we_session::Session;
    use we_template::{ResolvedNode, RootSpec, SchemaNode, StoreBag};

    fn resolved(node: serde_json::Value) -> Arc<ResolvedNode> {
        let schema: SchemaNode = serde_json::from_value(node).unwrap();
        let mut session = Session::offline(
            RootSpec::single(schema, "t"),
            Arc::new(StoreBag::new()),
            ScreenState::desktop(ScreenSchema::default(), "/"),
        );
        session.resolve()
    }

    #[test]
    fn credential_field_is_secret() {
        let root = resolved(serde_json::json!({
            "type": "Column",
            "children": [
                { "type": "CredentialField", "props": { "purpose": "unlock" } },
                { "type": "we-input", "props": { "type": "password" } },
                { "type": "we-input", "props": { "secret": true } },
                { "type": "we-input", "props": { "autocomplete": "new-password" } },
                { "type": "we-input", "props": { "placeholder": "name" } },
            ],
        }));
        let flat = flatten(&root);
        let flags: Vec<bool> = flat
            .iter()
            .filter(|n| n.ty == "we-input" || n.ty == "CredentialField")
            .map(|n| n.secret)
            .collect();
        assert_eq!(flags, [true, true, true, true, false]);
    }

    #[test]
    fn text_runs_flatten_with_parent_keys() {
        let root = resolved(serde_json::json!({
            "type": "Column",
            "children": ["hello", { "type": "we-text", "children": ["world"] }],
        }));
        let flat = flatten(&root);
        assert_eq!(flat[0].ty, "Column");
        assert_eq!(flat[0].children.len(), 2);
        let text = flat.iter().find(|n| n.ty == "text").unwrap();
        assert_eq!(text.text.as_deref(), Some("hello"));
        assert_eq!(text.parent.as_deref(), Some(flat[0].id.as_str()));
        // Every child id resolves to a row in the list.
        for node in &flat {
            for child in &node.children {
                assert!(flat.iter().any(|n| &n.id == child), "missing {child}");
            }
        }
    }
}
