//! The contract namespaces in the template runtime: `navigation`,
//! `viewState`, `layout`, `presence`, `identity`, `spaceSettings`,
//! `appearance`, bound as roots a template names directly
//! (`{ "$": "navigation.params.id" }`).
//!
//! [`ContractBindings`] wraps the session's existing binding source. Each
//! namespace is a thin face, as WE's own bag builds it
//! (`templateSurface.ts`, `CONTRACT_HOMES`): a member reads the screen's
//! live answer where the screen owns it (the address, the lanes and
//! panels, the theme on screen), and otherwise the same member of the
//! store [`crate::homes`] names, served with that store's own member
//! grant. The renderer's data still arrives in the old store shapes; the
//! namespace is what templates name, so a template written against the
//! contracts needs no store name.
use std::collections::BTreeMap;
use std::sync::Arc;

use we_expr::{MountCx, Namespace, Tier, Value};
use we_template::{
    BindingSource, Bound, DataRevision, Invalidator, MemberRule, MemberTiers, ScreenView,
};

use crate::homes::{contract_home, CONTRACT_HOMES};
use crate::spec;

/// Screen-owned answers: `(namespace, member)` → the `ScreenView` member
/// and key that answers it live.
const SCREEN_OWNED: &[(&str, &str, &str, &str)] = &[
    ("navigation", "currentPath", "nav", "currentPath"),
    ("navigation", "segments", "nav", "segments"),
    ("navigation", "templateSegments", "nav", "templateSegments"),
    ("navigation", "params", "nav", "params"),
    ("navigation", "spacePath", "nav", "spacePath"),
    ("layout", "collapsedLanes", "shell", "collapsedLanes"),
    ("layout", "layoutDirty", "shell", "layoutDirty"),
];

fn read_key(value: &Value, key: &str) -> Value {
    match value {
        Value::Namespace(ns) => ns.get(key),
        Value::Obj(o) => o.get(key).cloned().unwrap_or(Value::Undefined),
        _ => Value::Undefined,
    }
}

/// One contract namespace, as one mount reads it.
#[derive(Debug)]
struct ContractNs {
    namespace: &'static str,
    view: ScreenView,
    /// The home stores' values for this mount, by store name.
    stores: BTreeMap<&'static str, Value>,
    members: Vec<Arc<str>>,
}

impl Namespace for ContractNs {
    fn get(&self, key: &str) -> Value {
        if let Some((_, _, view_member, view_key)) = SCREEN_OWNED
            .iter()
            .find(|(ns, m, _, _)| *ns == self.namespace && *m == key)
        {
            let v = read_key(&self.view.get(view_member), view_key);
            if !matches!(v, Value::Undefined) {
                return v;
            }
        }
        match contract_home(self.namespace, key).and_then(|store| self.stores.get(store)) {
            Some(store) => read_key(store, key),
            None => Value::Undefined,
        }
    }

    fn keys(&self) -> Vec<Arc<str>> {
        self.members.clone()
    }
}

/// The session's binding source with the UI contract namespaces on top.
#[derive(Debug)]
pub struct ContractBindings<S> {
    inner: S,
    view: ScreenView,
    compat: Vec<Arc<str>>,
}

impl<S: BindingSource> ContractBindings<S> {
    /// Wrap `inner`, reading screen-owned members through `view`.
    pub fn new(inner: S, view: &ScreenView) -> Self {
        let mut compat: Vec<Arc<str>> = inner.compat_roots().to_vec();
        compat.extend(spec::provided_namespaces().map(Arc::from));
        Self {
            inner,
            view: view.clone(),
            compat,
        }
    }

    /// The wrapped source.
    pub fn inner(&self) -> &S {
        &self.inner
    }

    fn contract_root(&self, namespace: &'static str, mount: &MountCx) -> Bound {
        let homes = CONTRACT_HOMES
            .iter()
            .find(|(ns, _)| *ns == namespace)
            .map(|(_, h)| *h)
            .unwrap_or(&[]);
        let mut stores = BTreeMap::new();
        let mut rules: BTreeMap<Arc<str>, MemberRule> = BTreeMap::new();
        let contract = spec::contract_by_namespace(namespace);
        for (store, members) in homes {
            let bound = self.inner.root(store, mount);
            for m in *members {
                // The store's own grant for the member where it has one;
                // a member only the screen answers is a space-tier read,
                // like the rest of `screen`.
                let rule = bound
                    .as_ref()
                    .and_then(|b| b.members.as_ref())
                    .and_then(|t| t.rule(m).cloned())
                    .unwrap_or(MemberRule::Member { tier: Tier::Space });
                rules.insert(Arc::from(*m), rule);
            }
            if let Some(b) = bound {
                stores.insert(*store, b.value);
            }
        }
        let members = contract
            .map(|c| c.members.iter().map(|m| Arc::from(m.name())).collect())
            .unwrap_or_default();
        Bound {
            value: Value::namespace(ContractNs {
                namespace,
                view: self.view.clone(),
                stores,
                members,
            }),
            members: Some(MemberTiers::new(rules)),
            domain: None,
        }
    }
}

impl<S: BindingSource> BindingSource for ContractBindings<S> {
    fn root(&self, name: &str, mount: &MountCx) -> Option<Bound> {
        if let Some(ns) = spec::provided_namespaces().find(|ns| *ns == name) {
            return Some(self.contract_root(ns, mount));
        }
        self.inner.root(name, mount)
    }

    fn profile(&self, did: &str, mount: &MountCx) -> Option<Value> {
        self.inner.profile(did, mount)
    }

    fn ready(&self) -> bool {
        self.inner.ready()
    }

    fn compat_roots(&self) -> &[Arc<str>] {
        &self.compat
    }
}

impl<S: BindingSource> DataRevision for ContractBindings<S> {
    fn revision(&self) -> u64 {
        self.inner.revision()
    }

    fn subscribe(&self, invalidator: Invalidator) {
        self.inner.subscribe(invalidator)
    }
}
