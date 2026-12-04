//! The host contracts and function catalogs as typed Rust, parsed from the
//! spec's own JSON (`docs/spec/host-contracts/contracts.json`,
//! `docs/spec/host-functions/functions.json`). Both files are generated on
//! the TS side and normative; this crate embeds them at build time, so a
//! contract change on `dev` reaches the renderer as a compile-time input and
//! the tests below say which members the Rust host does not cover yet.
use std::sync::OnceLock;

use serde::Deserialize;

/// The raw `contracts.json`.
pub const CONTRACTS_JSON: &str =
    include_str!("../../../../docs/spec/host-contracts/contracts.json");
/// The raw `functions.json`.
pub const FUNCTIONS_JSON: &str =
    include_str!("../../../../docs/spec/host-functions/functions.json");

/// `contracts.json`.
#[derive(Debug, Clone, Deserialize)]
pub struct ContractSpec {
    /// Every contract, in the spec's order.
    pub contracts: Vec<Contract>,
}

/// One host contract.
#[derive(Debug, Clone, Deserialize)]
pub struct Contract {
    /// `navigation`, `view-state`, …
    pub id: String,
    /// What a template writes: `navigation`, `viewState`, …
    pub namespace: String,
    /// Semantic version, `0.x` while a draft.
    pub version: String,
    /// Human title.
    pub title: String,
    /// What the contract covers.
    pub description: String,
    /// State and actions.
    pub members: Vec<Member>,
    /// The change events and the state members each moves.
    pub events: Vec<Event>,
}

/// State a template reads, or an action it calls.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MemberKind {
    /// Read in expressions.
    State,
    /// Called through `$invoke`.
    Action,
}

/// One member of a contract.
#[derive(Debug, Clone, Deserialize)]
pub struct Member {
    /// `navigation.currentPath`.
    pub path: String,
    /// State or action.
    pub kind: MemberKind,
    /// The capability group that grants it.
    pub group: String,
    /// A state member's shape, as a type expression.
    #[serde(default)]
    pub shape: Option<String>,
    /// An action's arguments, in order.
    #[serde(default)]
    pub args: Vec<Arg>,
    /// What it means (normative).
    pub description: String,
    /// The events that change it (state) or that it may cause (action).
    #[serde(default)]
    pub events: Vec<String>,
    /// An action that may run with nobody asking.
    #[serde(default)]
    pub ambient: bool,
    /// How soon a change reaches it, where it says.
    #[serde(default)]
    pub freshness: Option<Freshness>,
}

impl Member {
    /// The member's name inside its namespace (`currentPath`).
    pub fn name(&self) -> &str {
        self.path
            .split_once('.')
            .map(|(_, m)| m)
            .unwrap_or(&self.path)
    }
}

/// One argument of an action.
#[derive(Debug, Clone, Deserialize)]
pub struct Arg {
    /// Its name.
    pub name: String,
    /// Its type expression.
    #[serde(rename = "type")]
    pub ty: String,
    /// Whether it may be left out.
    #[serde(default)]
    pub optional: bool,
}

/// A state member's freshness floors.
#[derive(Debug, Clone, Deserialize)]
pub struct Freshness {
    /// `held` or `landed`.
    #[serde(default)]
    pub own: Option<String>,
    /// `live` or `on-visit`.
    #[serde(default)]
    pub peers: Option<String>,
}

/// One change event.
#[derive(Debug, Clone, Deserialize)]
pub struct Event {
    /// `address`, `space`, …
    pub name: String,
    /// The state members it moves.
    pub changes: Vec<String>,
    /// What it means.
    pub description: String,
}

/// `functions.json`.
#[derive(Debug, Clone, Deserialize)]
pub struct FunctionSpec {
    /// Every catalog.
    pub catalogs: Vec<Catalog>,
}

/// One function catalog.
#[derive(Debug, Clone, Deserialize)]
pub struct Catalog {
    /// `calendar`, `reactions`, …
    pub id: String,
    /// Semantic version.
    pub version: String,
    /// Human title.
    pub title: String,
    /// What it is for.
    pub description: String,
    /// Its functions.
    pub functions: Vec<Function>,
}

/// One catalog function, called with a single options object.
#[derive(Debug, Clone, Deserialize)]
pub struct Function {
    /// `calendarMonth`.
    pub name: String,
    /// The options object's fields.
    #[serde(default)]
    pub options: Vec<FnOption>,
    /// The answer's shape.
    pub answers: String,
    /// What it does.
    pub doc: String,
    /// An example call.
    #[serde(default)]
    pub example: Option<String>,
}

/// One field of a function's options object.
#[derive(Debug, Clone, Deserialize)]
pub struct FnOption {
    /// Its name.
    pub name: String,
    /// Its type expression.
    #[serde(rename = "type")]
    pub ty: String,
    /// Whether it may be left out.
    #[serde(default)]
    pub optional: bool,
    /// What it means.
    pub doc: String,
}

/// The contracts this renderer provides today: the UI side. The data-layer
/// contracts wait for the AD4M-binding decision; see [`DATA_CONTRACTS`].
pub const UI_CONTRACTS: &[&str] = &[
    "navigation",
    "view-state",
    "layout",
    "presence",
    "identity",
    "space-settings",
    "appearance",
];

/// Contracts not provided yet (TODO, on hold until the AD4M binding is
/// decided): they read and write records, operations, queries, policy and
/// workflows, which the renderer's data layer has to answer first.
pub const DATA_CONTRACTS: &[&str] = &["vocabulary", "entities", "workflows", "history", "shell"];

/// The parsed `contracts.json`.
pub fn contracts() -> &'static ContractSpec {
    static SPEC: OnceLock<ContractSpec> = OnceLock::new();
    SPEC.get_or_init(|| serde_json::from_str(CONTRACTS_JSON).expect("contracts.json parses"))
}

/// The parsed `functions.json`.
pub fn functions() -> &'static FunctionSpec {
    static SPEC: OnceLock<FunctionSpec> = OnceLock::new();
    SPEC.get_or_init(|| serde_json::from_str(FUNCTIONS_JSON).expect("functions.json parses"))
}

/// The contract `id` names.
pub fn contract(id: &str) -> Option<&'static Contract> {
    contracts().contracts.iter().find(|c| c.id == id)
}

/// The contract a namespace belongs to (`viewState` → `view-state`).
pub fn contract_by_namespace(namespace: &str) -> Option<&'static Contract> {
    contracts()
        .contracts
        .iter()
        .find(|c| c.namespace == namespace)
}

/// The member at `path` (`navigation.params`), with its contract.
pub fn member(path: &str) -> Option<(&'static Contract, &'static Member)> {
    let (ns, _) = path.split_once('.')?;
    let c = contract_by_namespace(ns)?;
    c.members.iter().find(|m| m.path == path).map(|m| (c, m))
}

/// Whether this renderer provides the contract `id`.
pub fn provides(id: &str) -> bool {
    UI_CONTRACTS.contains(&id)
}

/// The contract namespaces this renderer binds.
pub fn provided_namespaces() -> impl Iterator<Item = &'static str> {
    contracts()
        .contracts
        .iter()
        .filter(|c| provides(&c.id))
        .map(|c| c.namespace.as_str())
}
